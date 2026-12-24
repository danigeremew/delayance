import { extractDocumentAnalysis } from '@delayance/docx-engine';
import { expect, test, type Page } from '@playwright/test';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import type { WordcraftLayout } from '../src/editor/workspace-layout';

declare global {
  interface Window {
    wordcraftTestLayout?: WordcraftLayout;
  }
}

const API = process.env.PLAYWRIGHT_API_URL ?? 'http://localhost:48722';
const projectId = '00000000-0000-4000-8000-000000000012';
const documentId = '00000000-0000-4000-8000-000000000013';
const user = {
  id: '00000000-0000-4000-8000-000000000011',
  email: 'writer@example.test',
  name: 'Test Writer',
};
const candidateAssets = process.env.PLAYWRIGHT_WORDCRAFT_ASSETS_DIR || undefined;
const assets = path.resolve(candidateAssets ?? 'public/wordcraft');
const manifestPath = path.join(assets, 'build.json');
const release: unknown = existsSync(manifestPath)
  ? JSON.parse(readFileSync(manifestPath, 'utf8')).release
  : undefined;
const versionedAssets =
  typeof release === 'string' && /^[0-9a-f]{64}$/.test(release)
    ? path.join(assets, 'releases', release)
    : assets;
const built = existsSync(path.join(versionedAssets, 'wordcraft_bg.wasm'));
if (candidateAssets && !built) {
  throw new Error(`Build candidate assets before testing: ${candidateAssets}`);
}

test.use({
  viewport: { width: 1440, height: 900 },
  launchOptions: { args: ['--enable-unsafe-swiftshader'] },
});

test.beforeEach(async ({ page }) => {
  // Exercise a staged upgrade without replacing the editor used by the running app.
  if (candidateAssets) {
    await page.route('**/wordcraft/**', async (route) => {
      const pathname = new URL(route.request().url()).pathname;
      const prefix = `/wordcraft/assets/${release}/`;
      const versioned = pathname.startsWith(prefix);
      const relative = pathname.slice(versioned ? prefix.length : '/wordcraft/'.length);
      const parts = relative.split('/');
      if (!parts.every((segment) => /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*$/.test(segment)))
        return route.abort();
      const file = path.join(versioned ? versionedAssets : assets, ...parts);
      if (!existsSync(file)) return route.fulfill({ status: 404 });
      await route.fulfill({
        path: file,
        ...(relative.endsWith('.wasm') ? { contentType: 'application/wasm' } : {}),
      });
    });
  }
});

async function fixture(
  page: Page,
  permission: 'read' | 'write' = 'write',
  initialLock: string | null = null,
  releaseDuringContention = false,
  // Current servers report the saved version with the contents and lock responses. Without it the
  // editor must keep working through the metadata request.
  contract: {
    versionHeaders?: boolean;
    savedElsewhereAtLock?: string;
    savedElsewhereAfterRead?: string;
    deleted?: Set<string>;
    otherDocuments?: { id: string; title: string }[];
    aiText?: string;
  } = {},
) {
  await page.addInitScript(() => {
    window.addEventListener('message', (event) => {
      const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Wordcraft"]');
      if (
        event.source !== frame?.contentWindow ||
        event.origin !== location.origin ||
        typeof event.data !== 'string'
      )
        return;
      const message = JSON.parse(event.data);
      if (message.MessageId === 'Delayance_Layout') window.wordcraftTestLayout = message.Values;
    });
  });
  let sessions = 0;
  let navigations = 0;
  page.on('framenavigated', (frame) => {
    if (frame.url().includes('/wordcraft/index.html')) navigations += 1;
  });
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  zip.file(
    '_rels/.rels',
    '<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  zip.file(
    'word/document.xml',
    '<?xml version="1.0"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Original text</w:t></w:r></w:p><w:sectPr/></w:body></w:document>',
  );
  let bytes = await zip.generateAsync({ type: 'nodebuffer' });
  let version = 1;
  let lock: string | null = initialLock;
  let releases = 0;
  let saves = 0;
  let failSave = false;
  let metadataReads = 0;
  let contentsReads = 0;
  const versionHeaders = (): Record<string, string> =>
    contract.versionHeaders
      ? {
          'Access-Control-Expose-Headers': 'X-Delayance-File-Version',
          'X-Delayance-File-Version': `${version}:${hash()}`,
        }
      : {};
  let proposal: Record<string, unknown> | null = null;
  const hash = () => createHash('sha256').update(bytes).digest('hex');
  const saveElsewhere = async (text: string) => {
    const other = await JSZip.loadAsync(bytes);
    const xml = await other.file('word/document.xml')!.async('string');
    other.file('word/document.xml', xml.replace('Original text', text));
    bytes = await other.generateAsync({ type: 'nodebuffer' });
    version += 1;
  };
  const web = new URL(test.info().project.use.baseURL ?? 'http://localhost:48721').origin;
  await page.route(`${API}/**`, async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const pathname = url.pathname;
    const json = (value: unknown, status = 200) =>
      route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) });
    if (pathname === '/auth/refresh') return json({ accessToken: 'test-token', user });
    if (pathname === '/auth/me') return json(user);
    if (pathname === `/projects/${projectId}`)
      return json({
        id: projectId,
        name: 'Wordcraft project',
        role: permission === 'write' ? 'owner' : 'viewer',
      });
    if (pathname.endsWith('/office/ai')) {
      const input = request.postDataJSON() as { selectedText: string; instruction: string };
      expect(input.selectedText).toBe('Original text');
      proposal = {
        id: 'proposal',
        mode: 'edit',
        status: 'pending',
        answer: 'Proposed rewrite',
        promptSummary: input.instruction,
        ops: [
          {
            type: 'office-text',
            action: 'replace',
            originalText: input.selectedText,
            text: contract.aiText ?? 'AI proposal accepted in Wordcraft',
            fileHash: hash(),
            version,
          },
        ],
        findings: [],
        citedSourceIds: [],
      };
      return json({
        proposal,
        chatId: 'chat',
        validation: { ok: true, errors: [] },
        externalProviderWarning: null,
      });
    }
    if (pathname.endsWith('/office-accept')) {
      expect(request.postDataJSON().accessToken).toBe('wopi-token');
      return json({});
    }
    if (pathname.endsWith('/office-complete')) {
      expect(saves).toBe(1);
      // The same extraction the API uses to confirm the change and to brief the next request.
      expect((await extractDocumentAnalysis(bytes)).plainText).toContain(
        contract.aiText ?? 'AI proposal accepted in Wordcraft',
      );
      if (proposal) proposal.status = 'accepted';
      return json({ ok: true });
    }
    if (pathname.endsWith('/ai/proposals/proposal/reject')) {
      if (proposal) proposal.status = 'rejected';
      return json({});
    }
    if (pathname.endsWith('/ai/proposals')) return json(proposal ? [proposal] : []);
    if (pathname.endsWith('/office/session')) {
      if (contract.deleted?.has(pathname.split('/')[4]!))
        return json({ message: 'Document not found' }, 404);
      sessions += 1;
      return json({
        actionUrl: `${web}/wordcraft/index.html`,
        wopiSource: `${API}/wopi/files/${documentId}`,
        accessToken: 'wopi-token',
        permission,
      });
    }
    if (pathname.startsWith('/wopi/files/')) {
      expect(url.searchParams.get('access_token')).toBe('wopi-token');
      if (pathname.endsWith('/release')) {
        const body = new URLSearchParams(request.postData() ?? '');
        const released = body.get('lock') === lock;
        if (released) {
          lock = null;
          releases += 1;
        }
        return json({ released });
      }
      const operation = request.headers()['x-wopi-override'];
      const incomingLock = request.headers()['x-wopi-lock'];
      if (operation === 'UNLOCK') {
        if (incomingLock === lock) lock = null;
        return json({});
      }
      if (operation) {
        if (lock && incomingLock !== lock) {
          if (releaseDuringContention) lock = null;
          return json({}, 409);
        }
        lock = incomingLock ?? null;
        if (operation === 'LOCK' && contract.savedElsewhereAtLock) {
          // Another editor's save lands after this editor prefetched and before it locked.
          await saveElsewhere(contract.savedElsewhereAtLock);
          contract.savedElsewhereAtLock = undefined;
        }
        return route.fulfill({
          contentType: 'application/json',
          headers: operation === 'LOCK' ? versionHeaders() : {},
          body: '{}',
        });
      }
      if (pathname.endsWith('/contents')) {
        if (request.method() === 'POST') {
          if (failSave) {
            failSave = false;
            return json({}, 500);
          }
          expect(incomingLock).toBe(lock);
          expect(request.headers()['x-delayance-file-version']).toBe(`${version}:${hash()}`);
          bytes = request.postDataBuffer() ?? Buffer.alloc(0);
          version += 1;
          saves += 1;
          return json({ version });
        }
        contentsReads += 1;
        const response = {
          contentType: 'application/octet-stream',
          headers: versionHeaders(),
          body: bytes,
        };
        if (contract.savedElsewhereAfterRead) {
          await saveElsewhere(contract.savedElsewhereAfterRead);
          contract.savedElsewhereAfterRead = undefined;
        }
        return route.fulfill(response);
      }
      metadataReads += 1;
      return json({ Version: `${version}:${hash()}` });
    }
    if (pathname.endsWith('/ai-settings'))
      return json({
        provider: 'gemini',
        model: 'gemini-3.8-flash',
        policy: 'any',
        hasApiKey: false,
      });
    if (pathname.endsWith('/ai/chats'))
      return json(
        request.method() === 'POST'
          ? { id: 'chat', title: 'Test chat' }
          : [{ id: 'chat', title: 'Test chat' }],
      );
    if (pathname.endsWith('/documents'))
      return json([
        { id: documentId, title: 'Wordcraft test' },
        ...(contract.otherDocuments ?? []),
      ]);
    if (pathname.endsWith(`/documents/${documentId}`))
      return json({ id: documentId, title: 'Wordcraft test' });
    return json([]);
  });
  await page.goto(`/projects/${projectId}/documents/${documentId}`);
  await expect(page.getByText('Loading document…', { exact: true })).toHaveCount(0);
  return {
    failNextSave: () => {
      failSave = true;
    },
    saves: () => saves,
    metadataReads: () => metadataReads,
    contentsReads: () => contentsReads,
    bytes: () => bytes,
    lock: () => lock,
    releases: () => releases,
    closeOtherEditor: () => {
      if (lock === initialLock) lock = null;
    },
    sessions: () => sessions,
    navigations: () => navigations,
  };
}

async function command(page: Page, method: string, params: Record<string, unknown> = {}) {
  return page.evaluate(
    async ({ method, params }) => {
      const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Wordcraft"]');
      if (!frame?.contentWindow) throw new Error('Wordcraft frame unavailable');
      const requestId = crypto.randomUUID();
      return new Promise<{
        ok: boolean;
        result?: { handle: string; text: string };
        error?: string;
      }>((resolve, reject) => {
        const timer = setTimeout(() => {
          window.removeEventListener('message', listener);
          reject(new Error('Bridge timed out'));
        }, 15000);
        const listener = (event: MessageEvent) => {
          if (event.source !== frame.contentWindow || event.origin !== location.origin) return;
          let data: unknown;
          try {
            data = JSON.parse(event.data);
          } catch {
            return;
          }
          const message = data as {
            MessageId?: string;
            Values?: {
              requestId?: string;
              ok: boolean;
              result?: { handle: string; text: string };
              error?: string;
            };
          };
          if (message.MessageId === 'Delayance_Reply' && message.Values?.requestId === requestId) {
            clearTimeout(timer);
            window.removeEventListener('message', listener);
            resolve(message.Values);
          }
        };
        window.addEventListener('message', listener);
        frame.contentWindow?.postMessage(
          JSON.stringify({ MessageId: 'Delayance_Request', Values: { requestId, method, params } }),
          location.origin,
        );
      });
    },
    { method, params },
  );
}

test('reports a missing launcher after one navigation and retries with a fresh session', async ({
  page,
}) => {
  let requests = 0;
  const launcher = '**/wordcraft/index.html*';
  const missing = (route: import('@playwright/test').Route) => {
    requests += 1;
    return route.fulfill({ status: 404, contentType: 'text/html', body: 'Missing build' });
  };
  await page.route(launcher, missing);
  const data = await fixture(page);
  await expect(page.getByRole('alert').filter({ hasText: 'Wordcraft is not built' })).toBeVisible();
  expect(requests).toBe(1);
  expect(data.lock()).toBe(null);
  if (built) {
    await page.unroute(launcher, missing);
    await page.getByRole('button', { name: 'Retry opening', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled({
      timeout: 90000,
    });
    expect(data.sessions()).toBe(2);
  }
});

test('restoring a page after a failed startup replaces the aborted editor session', async ({
  page,
}) => {
  let requests = 0;
  let healthy = false;
  await page.route('**/wordcraft/index.html*', (route) => {
    requests += 1;
    if (!healthy)
      return route.fulfill({ status: 404, contentType: 'text/html', body: 'Missing build' });
    return route.fulfill({
      contentType: 'text/html',
      body: '<canvas id="wordcraft_canvas"></canvas>',
    });
  });
  const data = await fixture(page);
  await expect(page.getByRole('alert').filter({ hasText: 'Wordcraft is not built' })).toBeVisible();
  expect(data.sessions()).toBe(1);
  // Chromium's headless test profile disables the real back/forward cache, so replay its events.
  const restore = () =>
    page.evaluate(() => {
      window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
      window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
    });
  await restore();
  await expect.poll(() => data.sessions()).toBe(2);
  await expect.poll(() => requests).toBe(2);
  await expect(page.getByRole('alert').filter({ hasText: 'Wordcraft is not built' })).toBeVisible();
  // A second restore after another failure must also recover instead of staying aborted.
  await restore();
  await expect.poll(() => data.sessions()).toBe(3);
  healthy = true;
  await page.getByRole('button', { name: 'Retry opening', exact: true }).click();
  await expect.poll(() => data.sessions()).toBe(4);
  await expect(page.locator('iframe[title="Wordcraft"]')).toHaveAttribute('src', /delayance=1/);
  expect(data.lock()).toBe(null);
});

test('restoring a page that has not failed keeps its session and requests no new one', async ({
  page,
}) => {
  await page.route('**/wordcraft/index.html*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<canvas id="wordcraft_canvas"></canvas>' }),
  );
  const data = await fixture(page);
  await expect(page.locator('iframe[title="Wordcraft"]')).toHaveAttribute('src', /delayance=1/);
  await page.evaluate(() => {
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true }));
  });
  await page.waitForTimeout(500);
  expect(data.sessions()).toBe(1);
});

test('reports an unavailable WASM asset from inside the launcher', async ({ page }) => {
  test.skip(!built || typeof release !== 'string', 'Requires the versioned launcher.');
  await page.route('**/wordcraft/**/wordcraft_bg.wasm', (route) => route.fulfill({ status: 404 }));
  const data = await fixture(page);
  await expect(
    page.getByRole('alert').filter({ hasText: 'Wordcraft could not start' }),
  ).toBeVisible();
  expect(data.lock()).toBe(null);
});

test('times out a stalled editor and ignores a late ready message', async ({ page }) => {
  await page.clock.install();
  const launcher = '**/wordcraft/index.html*';
  await page.route(launcher, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<canvas id="wordcraft_canvas"></canvas><script>
        window.addEventListener('message', (event) => {
          if (event.data !== 'late ready') return;
          parent.postMessage(JSON.stringify({
            MessageId: 'App_LoadingStatus', Values: { Status: 'Frame_Ready', embeddedLayout: 1 }
          }), location.origin);
        });
      </script>`,
    }),
  );
  const data = await fixture(page);
  const frame = page.locator('iframe[title="Wordcraft"]');
  await expect(frame).toHaveAttribute('src', /delayance=1/);
  await expect(page.frameLocator('iframe[title="Wordcraft"]').locator('canvas')).toHaveCount(1);
  await page.clock.fastForward(90001);
  await expect(
    page.getByRole('alert').filter({ hasText: 'Wordcraft has not loaded' }),
  ).toBeVisible();
  await frame.evaluate((element: HTMLIFrameElement) =>
    element.contentWindow?.postMessage('late ready', location.origin),
  );
  await expect(page.getByRole('button', { name: 'Retry opening' })).toBeVisible();
  expect(data.lock()).toBe(null);
});

test('serves the immutable release with negotiated encodings and a mutable launcher', async ({
  request,
}) => {
  test.skip(
    !built || !!candidateAssets || typeof release !== 'string',
    'Requires published versioned assets.',
  );
  const launcher = await request.get('/wordcraft/index.html');
  const manifest = await request.get('/wordcraft/build.json');
  for (const response of [launcher, manifest]) {
    expect(response.ok()).toBe(true);
    expect(response.headers()['cache-control']).toBe('private, no-cache');
  }
  const url = `/wordcraft/assets/${release}/wordcraft_bg.wasm`;
  expect(await launcher.text()).toContain(url.slice('/wordcraft'.length));
  const raw = readFileSync(path.join(versionedAssets, 'wordcraft_bg.wasm'));
  const digest = (bytes: Buffer) => createHash('sha256').update(bytes).digest('hex');
  const expected = digest(raw);
  for (const [accept, encoding] of [
    ['br, gzip', 'br'],
    ['br;q=0, gzip', 'gzip'],
    ['identity', undefined],
  ] as const) {
    const response = await request.get(url, { headers: { 'Accept-Encoding': accept } });
    expect(response.ok()).toBe(true);
    expect(response.headers()['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(response.headers()['content-type']).toBe('application/wasm');
    expect(response.headers()['content-encoding']).toBe(encoding);
    expect(response.headers().vary).toContain('Accept-Encoding');
    expect(digest(await response.body())).toBe(expected);
    await response.dispose();
  }
  const missing = await request.get(url.replace(String(release), '0'.repeat(64)));
  expect(missing.status()).toBe(404);
  expect(missing.headers()['cache-control']).toBe('no-store');
});

test('real Wordcraft rejects stale ranges, preserves bold text in DOCX, saves through WOPI, and releases its lock on navigation', async ({
  page,
}) => {
  test.skip(!built, 'Run pnpm wordcraft:build to exercise the real Rust/WASM editor.');
  const data = await fixture(page);
  await expect(page.getByText('Loading Wordcraft…', { exact: true })).toHaveCount(0, {
    timeout: 90000,
  });
  await expect(page.frameLocator('iframe[title="Wordcraft"]').locator('canvas')).toBeVisible();
  expect((await command(page, 'command', { command: 'select.all' })).ok).toBe(true);
  const old = await command(page, 'selection');
  expect(old.result?.text).toBe('Original text');
  expect((await command(page, 'command', { command: 'format.bold' })).ok).toBe(true);
  const stale = await command(page, 'replace', {
    handle: old.result?.handle,
    text: 'Wrong replacement',
  });
  expect(stale.ok).toBe(false);
  expect(stale.error).toContain('document changed');
  const current = await command(page, 'selection');
  expect(
    (
      await command(page, 'replace', {
        handle: current.result?.handle,
        text: 'Wordcraft replacement',
      })
    ).ok,
  ).toBe(true);
  await expect(page.locator('.dl-app-brand img')).toBeVisible();
  await expect(page.locator('.dl-app-brand')).toHaveText('');
  await expect(page.locator('.dl-app-topbar-back, .dl-doc-icon')).toHaveCount(0);
  await expect(page.locator('.dl-app-topbar-status')).toHaveCount(0);
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(data.saves).toBe(1);
  await expect(page.locator('.dl-app-topbar-status')).toHaveText('saved');
  const saved = await JSZip.loadAsync(data.bytes());
  const xml = await saved.file('word/document.xml')?.async('string');
  expect(xml).toContain('Wordcraft replacement');
  expect(xml).toMatch(/<w:b(?:\s|\/|>)/);
  await expect(page.getByLabel('Document editor')).toHaveCount(0);
  await page.getByRole('link', { name: 'Delayance', exact: true }).click();
  await expect.poll(data.lock).toBe(null);
});

for (const decision of ['accept', 'reject'] as const) {
  test(`real Wordcraft handles AI preview and ${decision}`, async ({ page }) => {
    test.skip(!built, 'Run pnpm wordcraft:build to exercise the real Rust/WASM editor.');
    const data = await fixture(page);
    await expect(page.getByText('Loading Wordcraft…', { exact: true })).toHaveCount(0, {
      timeout: 90000,
    });
    expect((await command(page, 'command', { command: 'select.all' })).ok).toBe(true);
    await page.locator('.dl-ai-composer-pills button').first().click();
    await page
      .getByRole('option')
      .filter({ has: page.locator('.dl-ai-menu-label', { hasText: 'Edit' }) })
      .click();
    await page.locator('.dl-ai-composer-input').fill('Rewrite selected text');
    await page.getByRole('button', { name: 'Send', exact: true }).click();
    await expect(
      page.getByText('Preview highlighted in the document.', { exact: false }),
    ).toBeVisible();
    expect(data.saves()).toBe(0);
    const saved = await JSZip.loadAsync(data.bytes());
    expect(await saved.file('word/document.xml')!.async('string')).toContain('Original text');
    const controls = await page.evaluate(() => window.wordcraftTestLayout?.preview);
    expect(controls?.id).toBe('proposal');
    expect((await command(page, 'command', { command: 'edit.undo' })).ok).toBe(false);
    await page.screenshot({ path: '../../output/playwright/inline-ai-preview.png' });
    const box = await page.locator('iframe[title="Wordcraft"]').boundingBox();
    const button = decision === 'accept' ? controls!.accept : controls!.discard;
    await page.mouse.click(
      box!.x + button.x + button.width / 2,
      box!.y + button.y + button.height / 2,
    );
    if (decision === 'accept') {
      await expect(page.getByText('Applied to document', { exact: true })).toBeVisible();
      expect(data.saves()).toBe(1);
    } else {
      await expect.poll(() => page.evaluate(() => window.wordcraftTestLayout?.preview)).toBeFalsy();
      expect(data.saves()).toBe(0);
      expect((await command(page, 'command', { command: 'select.all' })).ok).toBe(true);
      expect((await command(page, 'selection')).result?.text).toBe('Original text');
    }
  });
}

test('real Wordcraft saves AI paragraphs as paragraphs that can be read back', async ({ page }) => {
  test.skip(!built, 'Run pnpm wordcraft:build to exercise the real Rust/WASM editor.');
  const aiText = 'First AI paragraph\nSecond AI paragraph\nThird AI paragraph';
  const data = await fixture(page, 'write', null, false, { aiText });
  await expect(page.getByText('Loading Wordcraft…', { exact: true })).toHaveCount(0, {
    timeout: 90000,
  });
  expect((await command(page, 'command', { command: 'select.all' })).ok).toBe(true);
  await page.locator('.dl-ai-composer-pills button').first().click();
  await page
    .getByRole('option')
    .filter({ has: page.locator('.dl-ai-menu-label', { hasText: 'Edit' }) })
    .click();
  await page.locator('.dl-ai-composer-input').fill('Rewrite as three paragraphs');
  await page.getByRole('button', { name: 'Send', exact: true }).click();
  await page.getByRole('button', { name: 'Accept preview', exact: true }).click();
  await expect(page.getByText('Applied to document', { exact: true })).toBeVisible();
  expect(data.saves()).toBe(1);
  const saved = await JSZip.loadAsync(data.bytes());
  const xml = await saved.file('word/document.xml')!.async('string');
  expect(xml.match(/<w:p[ >]/g)).toHaveLength(3);
  expect(xml).not.toContain('<w:br');
  expect((await extractDocumentAnalysis(data.bytes())).plainText).toBe(aiText);
});

test('rejects an outdated editor before acquiring a WOPI lock', async ({ page }) => {
  await page.route('**/wordcraft/index.html*', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<canvas id="wordcraft_canvas"></canvas><script>parent.postMessage(JSON.stringify({MessageId:'App_LoadingStatus',Values:{Status:'Frame_Ready'}}),location.origin)</script>`,
    }),
  );
  const data = await fixture(page);
  await expect(page.getByRole('alert').filter({ hasText: 'needs rebuilding' })).toBeVisible();
  expect(data.lock()).toBe(null);
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
});

test('prefetches during editor startup and rechecks the saved version before opening', async ({
  page,
}) => {
  test.skip(!built, 'Run pnpm wordcraft:build to exercise the real Rust/WASM editor.');
  let releaseWasm: () => void = () => {};
  const wasmGate = new Promise<void>((resolve) => {
    releaseWasm = resolve;
  });
  let initialBytes: Buffer | undefined;
  page.on('requestfinished', async (request) => {
    if (
      request.method() === 'GET' &&
      new URL(request.url()).pathname === `/wopi/files/${documentId}/contents`
    )
      initialBytes = await (await request.response())?.body();
  });
  await page.route('**/wordcraft/**/wordcraft_bg.wasm', async (route) => {
    await wasmGate;
    await route.fallback();
  });
  const opening = fixture(page);
  try {
    await expect.poll(() => initialBytes !== undefined).toBe(true);
    await expect(page.getByText('Loading Wordcraft…', { exact: true })).toBeVisible();
    const shell = page.getByTestId('editor-loading-shell');
    await expect(shell).toBeVisible();
    await expect(page.locator('iframe[title="Wordcraft"]')).toHaveAttribute('inert', '');
    await expect(shell.getByRole('button', { name: 'Home', exact: true })).toBeDisabled();
    await expect(shell.getByLabel('Font', { exact: true })).toBeDisabled();
    await expect(shell.locator('.dl-editor-startup-page')).toBeVisible();
    await page.screenshot({ path: '../../output/playwright/editor-startup-shell.png' });
    const updated = await JSZip.loadAsync(initialBytes!);
    const xml = await updated.file('word/document.xml')!.async('string');
    updated.file('word/document.xml', xml.replace('Original text', 'Latest saved text'));
    const bytes = await updated.generateAsync({ type: 'nodebuffer' });
    await page.route(`${API}/wopi/files/${documentId}*`, (route) => {
      if (route.request().method() !== 'GET') return route.fallback();
      return route.fulfill({
        contentType: 'application/json',
        body: JSON.stringify({ Version: `2:${createHash('sha256').update(bytes).digest('hex')}` }),
      });
    });
    await page.route(`${API}/wopi/files/${documentId}/contents*`, (route) =>
      route.fulfill({ contentType: 'application/octet-stream', body: bytes }),
    );
  } finally {
    releaseWasm();
    await opening;
  }
  await expect(page.getByText('Loading Wordcraft…', { exact: true })).toHaveCount(0, {
    timeout: 90000,
  });
  expect((await command(page, 'command', { command: 'select.all' })).ok).toBe(true);
  expect((await command(page, 'selection')).result?.text).toBe('Latest saved text');
  await expect(page.getByTestId('editor-loading-shell')).toHaveCount(0);
  await expect(page.locator('iframe[title="Wordcraft"]')).not.toHaveAttribute('inert');
});

test('keeps the ribbon light when the operating system switches to dark mode', async ({ page }) => {
  test.skip(!built, 'Run pnpm wordcraft:build to exercise the real Rust/WASM editor.');
  await page.emulateMedia({ colorScheme: 'light' });
  await fixture(page);
  await expect(page.getByText('Loading Wordcraft…', { exact: true })).toHaveCount(0, {
    timeout: 90000,
  });
  await expect.poll(() => page.evaluate(() => window.wordcraftTestLayout?.center.x)).toBe(380);
  const frame = page.locator('iframe[title="Wordcraft"]');
  const bounds = (await frame.boundingBox())!;
  const layout = await page.evaluate(() => window.wordcraftTestLayout!);
  const clip = { x: bounds.x, y: bounds.y, width: bounds.width, height: layout.top };
  const toolbarHash = async () =>
    createHash('sha256')
      .update(await page.screenshot({ clip }))
      .digest('hex');
  await page.screenshot({ path: '../../output/playwright/toolbar-light-system.png' });
  const light = await toolbarHash();
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.screenshot({ path: '../../output/playwright/toolbar-dark-system.png' });
  await expect.poll(toolbarHash).toBe(light);
  await page.reload();
  await expect(page.getByText('Loading Wordcraft…', { exact: true })).toHaveCount(0, {
    timeout: 90000,
  });
  await expect.poll(() => page.evaluate(() => window.wordcraftTestLayout?.center.x)).toBe(380);
  await expect.poll(toolbarHash).toBe(light);
  await page.screenshot({ path: '../../output/playwright/toolbar-dark-system.png' });
});

test('real integrated chrome preserves the editor across resizing and layers File/search above panels', async ({
  page,
}) => {
  test.skip(!built, 'Run pnpm wordcraft:build to exercise the real Rust/WASM editor.');
  const data = await fixture(page);
  await expect(page.getByText('Loading Wordcraft…', { exact: true })).toHaveCount(0, {
    timeout: 90000,
  });
  await expect.poll(() => page.evaluate(() => window.wordcraftTestLayout?.center.x)).toBe(380);
  const original = await page.evaluate(() => window.wordcraftTestLayout!);
  expect(original.width).toBe(1440);
  expect(original.center.width).toBe(660);
  const tools = page.getByRole('complementary', { name: 'Document tools', exact: true });
  const assistant = page.getByRole('complementary', { name: 'AI assistant', exact: true });
  const frame = page.locator('iframe[title="Wordcraft"]');
  const bounds = (await frame.boundingBox())!;
  expect((await tools.boundingBox())!.y).toBeCloseTo(bounds.y + original.top, 0);
  expect((await assistant.boundingBox())!.y).toBeCloseTo(bounds.y + original.top, 0);
  await page.screenshot({ path: path.resolve('../../output/playwright/integrated-workspace.png') });

  expect((await command(page, 'command', { command: 'select.all' })).ok).toBe(true);
  const selection = await command(page, 'selection');
  const lock = data.lock();
  await page.getByRole('button', { name: 'Hide tools panel', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.wordcraftTestLayout?.center.x)).toBe(0);
  await page.getByRole('button', { name: 'Show tools panel', exact: true }).click();
  await expect.poll(() => page.evaluate(() => window.wordcraftTestLayout?.center.x)).toBe(380);
  const resize = page.getByRole('separator', { name: 'Resize left sidebar' });
  await resize.hover({ position: { x: 2, y: 100 } });
  const handle = (await resize.boundingBox())!;
  await page.mouse.move(handle.x + 2, handle.y + 100);
  await page.mouse.down();
  await page.mouse.move(handle.x + 42, handle.y + 100, { steps: 4 });
  await page.mouse.up();
  await expect.poll(() => page.evaluate(() => window.wordcraftTestLayout?.center.x)).toBe(420);
  await page.setViewportSize({ width: 900, height: 900 });
  await expect(assistant).toHaveCount(0);
  await expect.poll(() => page.evaluate(() => window.wordcraftTestLayout?.center.width)).toBe(480);
  await page.screenshot({
    path: path.resolve('../../output/playwright/integrated-workspace-narrow.png'),
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(assistant).toBeVisible();
  await expect.poll(() => page.evaluate(() => window.wordcraftTestLayout?.center.width)).toBe(620);
  expect(data.sessions()).toBe(1);
  expect(data.navigations()).toBe(1);
  expect(data.lock()).toBe(lock);
  expect((await command(page, 'selection')).result?.text).toBe(selection.result?.text);

  // The font-family menu extends into the host's left sidebar below the ribbon.
  await page.mouse.click(bounds.x + 285, bounds.y + 46);
  await expect
    .poll(() =>
      page.evaluate(() => {
        const layout = window.wordcraftTestLayout;
        return layout?.overlays.some(
          (rect) =>
            rect.x < layout.center.x && rect.y + rect.height > layout.top + 100 && rect.width > 100,
        );
      }),
    )
    .toBe(true);
  const menuAbovePanel = await page.evaluate(() => {
    const layout = window.wordcraftTestLayout!;
    const menu = layout.overlays.find(
      (rect) =>
        rect.x < layout.center.x && rect.y + rect.height > layout.top + 100 && rect.width > 100,
    )!;
    const frame = document.querySelector('iframe[title="Wordcraft"]')!.getBoundingClientRect();
    return document.elementFromPoint(
      frame.x + menu.x + 30,
      frame.y + Math.max(layout.top + 20, menu.y + 20),
    )?.tagName;
  });
  expect(menuAbovePanel).toBe('IFRAME');
  await page.screenshot({
    path: path.resolve('../../output/playwright/integrated-workspace-menu.png'),
  });
  await page.keyboard.press('Escape');

  await page.getByRole('button', { name: 'Search commands', exact: true }).click();
  await expect(page.locator('.dl-app-topbar-actions')).toHaveAttribute('aria-busy', 'false');
  await expect.poll(() => page.evaluate(() => window.wordcraftTestLayout?.blocking)).toBe(true);
  await expect(tools).toHaveAttribute('inert', '');
  await page.screenshot({
    path: path.resolve('../../output/playwright/integrated-workspace-search.png'),
  });
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => window.wordcraftTestLayout?.blocking)).toBe(false);
  // File is the first native ribbon tab; its position follows the measured full-width surface.
  await page.mouse.click(bounds.x + 24, bounds.y + 15);
  await expect.poll(() => page.evaluate(() => window.wordcraftTestLayout?.blocking)).toBe(true);
  await page.keyboard.press('Escape');
  await expect.poll(() => page.evaluate(() => window.wordcraftTestLayout?.blocking)).toBe(false);
});

test('read-only integrated header disables writes and the native bridge rejects formatting', async ({
  page,
}) => {
  test.skip(!built, 'Run pnpm wordcraft:build to exercise the real Rust/WASM editor.');
  const data = await fixture(page, 'read');
  await expect(page.getByText('Loading Wordcraft…', { exact: true })).toHaveCount(0, {
    timeout: 90000,
  });
  await expect.poll(() => page.evaluate(() => window.wordcraftTestLayout?.writable)).toBe(false);
  for (const name of ['Save', 'Undo', 'Redo'])
    await expect(page.getByRole('button', { name, exact: true })).toBeDisabled();
  expect((await command(page, 'command', { command: 'format.bold' })).ok).toBe(false);
  expect(data.lock()).toBe(null);
});

test('real ribbon formatting retains typing focus and shared header history saves formatted DOCX', async ({
  page,
}) => {
  test.skip(!built, 'Run pnpm wordcraft:build to exercise the real Rust/WASM editor.');
  const data = await fixture(page);
  await expect(page.getByText('Loading Wordcraft…', { exact: true })).toHaveCount(0, {
    timeout: 90000,
  });
  await expect.poll(() => page.evaluate(() => window.wordcraftTestLayout?.center.x)).toBe(380);
  expect((await command(page, 'command', { command: 'select.all' })).ok).toBe(true);
  const bounds = (await page.locator('iframe[title="Wordcraft"]').boundingBox())!;
  // Native Home ribbon's Bold button, verified in the desktop screenshot.
  await page.mouse.click(bounds.x + 155, bounds.y + 72);
  await page.keyboard.type('Integrated writing');
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.locator('.dl-app-topbar-actions')).toHaveAttribute('aria-busy', 'false');
  await expect(page.getByRole('button', { name: 'Redo', exact: true })).toBeEnabled();
  await page.getByRole('button', { name: 'Redo', exact: true }).click();
  await expect(page.locator('.dl-app-topbar-actions')).toHaveAttribute('aria-busy', 'false');
  await page.keyboard.type(' continued');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(data.saves).toBe(1);
  const zip = await JSZip.loadAsync(data.bytes());
  const xml = await zip.file('word/document.xml')?.async('string');
  expect(xml).toContain('Integrated writing continued');
  expect(xml).toMatch(/<w:b(?:\s|\/|>)/);
});

test('a failed WOPI save keeps the document available for retry', async ({ page }) => {
  test.skip(!built, 'Run pnpm wordcraft:build to exercise the real Rust/WASM editor.');
  const data = await fixture(page);
  await expect(page.getByText('Loading Wordcraft…', { exact: true })).toHaveCount(0, {
    timeout: 90000,
  });
  await command(page, 'command', { command: 'select.all' });
  const range = await command(page, 'selection');
  expect(
    (
      await command(page, 'replace', {
        handle: range.result?.handle,
        text: 'Retained after save failure',
      })
    ).ok,
  ).toBe(true);
  data.failNextSave();
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await save.click();
  await expect(
    page.getByRole('alert').filter({ hasText: /save|access the document/ }),
  ).toBeVisible();
  await expect(page.locator('iframe[title="Wordcraft"]')).toBeVisible();
  expect(data.saves()).toBe(0);
  await expect(save).toBeEnabled();
  await save.click();
  await expect.poll(data.saves).toBe(1);
  await expect(page.locator('.dl-app-topbar-status')).toHaveText('saved');
  await expect(page.getByRole('alert').filter({ hasText: /save|access the document/ })).toHaveCount(
    0,
  );
  const zip = await JSZip.loadAsync(data.bytes());
  expect(await zip.file('word/document.xml')?.async('string')).toContain(
    'Retained after save failure',
  );
});

test('becomes writable when a previous editor releases its lock during a fast reopen', async ({
  page,
}) => {
  test.skip(!built, 'Run pnpm wordcraft:build to exercise the real Rust/WASM editor.');
  const data = await fixture(page, 'write', 'closing-editor-lock', true);
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled({
    timeout: 90000,
  });
  await expect(page.getByRole('button', { name: 'Retry editing', exact: true })).toHaveCount(0);
  expect(data.lock()).not.toBe(null);
  expect(data.lock()).not.toBe('closing-editor-lock');
  expect(data.releases()).toBe(0);
});

test('a locked existing document opens read-only and retries without taking the other editor’s lock', async ({
  page,
}) => {
  test.skip(!built, 'Run pnpm wordcraft:build to exercise the real Rust/WASM editor.');
  const data = await fixture(page, 'write', 'another-editor-lock');
  await expect(page.getByText('Loading Wordcraft…', { exact: true })).toHaveCount(0, {
    timeout: 90000,
  });
  await expect(page.getByText(/Showing the last saved copy read-only/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeDisabled();
  expect(data.lock()).toBe('another-editor-lock');
  expect(data.releases()).toBe(0);
  await command(page, 'command', { command: 'select.all' });
  expect((await command(page, 'selection')).result?.text).toBe('Original text');
  expect((await command(page, 'command', { command: 'format.bold' })).ok).toBe(false);
  data.closeOtherEditor();
  await page.getByRole('button', { name: 'Retry editing', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled({
    timeout: 90000,
  });
  await expect(page.getByText(/Showing the last saved copy read-only/)).toHaveCount(0);
  expect(data.lock()).not.toBe(null);
  expect((await command(page, 'command', { command: 'format.bold' })).ok).toBe(true);
});

test('page exit releases the exact lock, and a reload can reopen the existing document', async ({
  page,
}) => {
  test.skip(!built, 'Run pnpm wordcraft:build to exercise the real Rust/WASM editor.');
  const data = await fixture(page);
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled({
    timeout: 90000,
  });
  const previous = data.lock();
  expect(previous).not.toBe(null);
  // Exercise the real page-exit handler while keeping route interception alive to observe its beacon.
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide')));
  await expect.poll(data.lock).toBe(null);
  expect(data.releases()).toBe(1);
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  );
  await expect.poll(data.lock).toBe(previous);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled({
    timeout: 90000,
  });
  expect(data.lock()).not.toBe(previous);
  await expect(page.getByText(/Showing the last saved copy read-only/)).toHaveCount(0);
});

test('opens and saves with reported versions, without any metadata request', async ({ page }) => {
  test.skip(!built, 'Run pnpm wordcraft:build to exercise the real Rust/WASM editor.');
  const data = await fixture(page, 'write', null, false, { versionHeaders: true });
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeEnabled({ timeout: 90000 });
  expect(data.metadataReads()).toBe(0);
  expect(data.contentsReads()).toBe(1);
  await command(page, 'command', { command: 'select.all' });
  const range = await command(page, 'selection');
  await command(page, 'replace', { handle: range.result?.handle, text: 'Saved with headers' });
  await save.click();
  await expect.poll(data.saves).toBe(1);
});

test('refetches when the version reported with the lock is newer than the prefetch', async ({
  page,
}) => {
  test.skip(!built, 'Run pnpm wordcraft:build to exercise the real Rust/WASM editor.');
  const data = await fixture(page, 'write', null, false, {
    versionHeaders: true,
    savedElsewhereAtLock: 'Saved by another editor',
  });
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled({
    timeout: 90000,
  });
  expect(data.contentsReads()).toBe(2);
  expect(data.metadataReads()).toBe(0);
  await command(page, 'command', { command: 'select.all' });
  expect((await command(page, 'selection')).result?.text).toContain('Saved by another editor');
});

test('without reported versions the DOCX is downloaded once', async ({ page }) => {
  test.skip(!built, 'Run pnpm wordcraft:build to exercise the real Rust/WASM editor.');
  const data = await fixture(page);
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await expect(save).toBeEnabled({ timeout: 90000 });
  expect(data.contentsReads()).toBe(1);
  // Once to identify the prefetched bytes, once more after the lock is held.
  expect(data.metadataReads()).toBe(2);
  await command(page, 'command', { command: 'select.all' });
  const range = await command(page, 'selection');
  await command(page, 'replace', { handle: range.result?.handle, text: 'Saved without headers' });
  await save.click();
  await expect.poll(data.saves).toBe(1);
});

test('without reported versions a save during the download fetches the newer file', async ({
  page,
}) => {
  test.skip(!built, 'Run pnpm wordcraft:build to exercise the real Rust/WASM editor.');
  const data = await fixture(page, 'write', null, false, {
    savedElsewhereAfterRead: 'Saved by another editor',
  });
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled({
    timeout: 90000,
  });
  expect(data.contentsReads()).toBe(2);
  await command(page, 'command', { command: 'select.all' });
  expect((await command(page, 'selection')).result?.text).toContain('Saved by another editor');
});

test('opening a document deleted since it was listed leaves it and refreshes the list', async ({
  page,
}) => {
  await page.route('**/wordcraft/index.html*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<canvas id="wordcraft_canvas"></canvas>' }),
  );
  const removed = { id: '00000000-0000-4000-8000-0000000000fe', title: 'Removed elsewhere' };
  const deleted = new Set<string>();
  const otherDocuments = [removed];
  await fixture(page, 'write', null, false, { deleted, otherDocuments });
  const row = page.getByRole('link', { name: removed.title, exact: true });
  const toggle = page.getByRole('button', { name: 'Documents', exact: true });
  if (!(await row.isVisible())) await toggle.click();
  await expect(row).toBeVisible();
  // Another tab deletes the document while this workspace still lists it.
  deleted.add(removed.id);
  otherDocuments.length = 0;
  await row.click();
  await expect(page).toHaveURL(new RegExp(`/documents/${documentId}$`));
  await expect(row).toHaveCount(0);
});

test('a link to a deleted document lands on a current one without looping', async ({ page }) => {
  await page.route('**/wordcraft/index.html*', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<canvas id="wordcraft_canvas"></canvas>' }),
  );
  const missing = '00000000-0000-4000-8000-0000000000ff';
  await fixture(page, 'write', null, false, { deleted: new Set([missing]) });
  const visited: string[] = [];
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) visited.push(new URL(frame.url()).pathname);
  });
  await page.goto(`/projects/${projectId}/documents/${missing}`);
  await expect(page).toHaveURL(new RegExp(`/documents/${documentId}$`));
  await page.waitForTimeout(1000);
  // Next can report the same URL twice while hydrating. A loop would return to it afterwards.
  const landed = visited.findIndex((path) => path.endsWith(documentId));
  expect(landed).toBeGreaterThan(0);
  expect(visited.slice(landed).filter((path) => path.endsWith(missing))).toEqual([]);
});
