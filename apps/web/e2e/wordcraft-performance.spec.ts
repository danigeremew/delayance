import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { createServer } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, test, type Page } from '@playwright/test';
import JSZip from 'jszip';
import { instrument, measureOpen, summarize, trackNetwork, type Sample } from './wordcraft-measure';

const enabled = process.env.WORDCRAFT_BENCHMARK === '1';
const apiUrl = new URL(process.env.PLAYWRIGHT_API_URL ?? 'http://localhost:48722');
const projectId = '00000000-0000-4000-8000-000000000012';
const documents = [
  { id: '00000000-0000-4000-8000-000000000013', title: 'Small fixture' },
  { id: '00000000-0000-4000-8000-000000000015', title: 'Second small fixture' },
  { id: '00000000-0000-4000-8000-000000000014', title: 'Large fixture' },
];

async function docx(paragraphs: number) {
  const zip = new JSZip();
  zip.file(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  );
  zip.file(
    '_rels/.rels',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  );
  const body = Array.from(
    { length: paragraphs },
    (_, i) =>
      `<w:p><w:r><w:t>Fixture paragraph ${i + 1}. ${'Lorem ipsum dolor sit amet. '.repeat(8) + (paragraphs > 1 ? createHash('sha256').update(String(i)).digest('hex') : '')}</w:t></w:r></w:p>`,
  ).join('');
  zip.file(
    'word/document.xml',
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`,
  );
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

async function benchmarkApi(web: string) {
  if (!['localhost', '127.0.0.1'].includes(apiUrl.hostname))
    throw new Error('Benchmark API must be local');
  const fixtures = await Promise.all([docx(1), docx(1), docx(1200)]);
  const versions = fixtures.map((bytes) => '1:' + createHash('sha256').update(bytes).digest('hex'));
  const project = {
    id: projectId,
    name: 'Wordcraft benchmark',
    description: '',
    documentCount: documents.length,
    defaultDocumentId: documents[0]!.id,
    role: 'owner',
    updatedAt: '2026-01-01T00:00:00Z',
  };
  const user = { id: projectId, name: 'Benchmark', email: 'benchmark@example.test' };
  const locks: { startTime: number; endTime: number }[] = [];
  // Per-document state lets tests prove that typed text reaches the intended document and that
  // only the editor currently on screen holds a lock.
  const saved = new Map<string, Buffer>();
  const held = new Map<string, string>();
  const requested: string[] = [];
  // Real loopback HTTP keeps Chromium's cache active. Playwright route interception disables it.
  const server = createServer(async (request, response) => {
    const path = new URL(request.url ?? '/', apiUrl).pathname;
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    const body = Buffer.concat(chunks);
    const index = documents.findIndex(({ id }) => path.split('/').includes(id));
    response.setHeader('Access-Control-Allow-Origin', web);
    response.setHeader('Access-Control-Allow-Credentials', 'true');
    response.setHeader(
      'Access-Control-Allow-Headers',
      request.headers['access-control-request-headers'] ?? '',
    );
    response.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    // Mirror the API's CORS policy (apps/api/src/common/cors.ts).
    response.setHeader('Access-Control-Max-Age', '600');
    response.setHeader('Access-Control-Expose-Headers', 'X-Delayance-File-Version');
    response.setHeader('Cache-Control', 'no-store');
    requested.push(path);
    const json = (value: unknown) => {
      response.setHeader('Content-Type', 'application/json');
      response.end(JSON.stringify(value));
    };
    if (request.method === 'OPTIONS') return response.writeHead(204).end();
    if (path === '/auth/refresh') return json({ accessToken: 'fixture-auth', user });
    if (path === '/auth/me') return json(user);
    if (path === '/projects') return json([project]);
    if (path === `/projects/${projectId}`) return json(project);
    if (path.endsWith('/documents')) return json(documents);
    if (path.endsWith('/office/session') && index >= 0)
      return json({
        actionUrl: `${web}/wordcraft/index.html`,
        wopiSource: `${apiUrl.origin}/wopi/files/${documents[index]!.id}`,
        accessToken: 'fixture-wopi',
        permission: 'write',
      });
    if (path.startsWith('/wopi/files/') && index >= 0) {
      const id = documents[index]!.id;
      if (request.method === 'POST') {
        const override = request.headers['x-wopi-override'];
        if (path.endsWith('/release')) {
          const lock = new URLSearchParams(body.toString()).get('lock');
          if (held.get(id) === lock) held.delete(id);
          return json({ released: true });
        }
        if (path.endsWith('/contents')) {
          saved.set(id, body);
          return json({ version: 2 });
        }
        if (override === 'LOCK') {
          const startTime = Date.now();
          held.set(id, String(request.headers['x-wopi-lock']));
          response.setHeader('X-Delayance-File-Version', versions[index]!);
          response.once('finish', () => locks.push({ startTime, endTime: Date.now() }));
        }
        if (override === 'UNLOCK' && held.get(id) === request.headers['x-wopi-lock'])
          held.delete(id);
        return json({ released: true, version: 2 });
      }
      if (path.endsWith('/contents')) {
        response.setHeader('Content-Type', 'application/octet-stream');
        response.setHeader('X-Delayance-File-Version', versions[index]!);
        return response.end(fixtures[index]);
      }
      return json({ Version: versions[index] });
    }
    if (index >= 0 && path.endsWith(documents[index]!.id)) return json(documents[index]);
    return json([]);
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(Number(apiUrl.port), '127.0.0.1', resolve);
  });
  return {
    server,
    fixtureBytes: fixtures.map((bytes) => bytes.length),
    locks,
    saved,
    held,
    requested,
  };
}

const runs = Number(process.env.WORDCRAFT_BENCHMARK_RUNS ?? '10');
const profiles = [
  { name: 'loopback', latency: 0, throughput: -1 },
  { name: '20Mbps-80ms', latency: 80, throughput: 2_500_000 },
];
// cold and reopen open the project from the dashboard; the switches use the sidebar.
const phases = ['cold', 'reopen', 'switch-small', 'switch-large'] as const;

for (const profile of profiles) {
  test(`Wordcraft startup benchmark ${profile.name}`, async ({ baseURL }) => {
    test.skip(
      !enabled ||
        (!!process.env.WORDCRAFT_BENCHMARK_PROFILE &&
          process.env.WORDCRAFT_BENCHMARK_PROFILE !== profile.name),
      'Opt-in local benchmark',
    );
    test.setTimeout(runs * 300_000);
    const target = new URL(baseURL!);
    if (!['localhost', '127.0.0.1'].includes(target.hostname))
      throw new Error('Benchmark web server must be local');
    const { server, fixtureBytes, saved } = await benchmarkApi(target.origin);
    const samples: Record<string, Sample[]> = {};
    const misdirected: string[] = [];
    try {
      for (let run = 0; run < runs; run += 1) {
        const profilePath = await mkdtemp(join(tmpdir(), 'delayance-wordcraft-browser-'));
        const context = await chromium.launchPersistentContext(profilePath, {
          baseURL,
          viewport: { width: 1440, height: 900 },
          args: ['--enable-unsafe-swiftshader'],
        });
        try {
          await instrument(context);
          const page = context.pages()[0] ?? (await context.newPage());
          const cdp = await context.newCDPSession(page);
          await cdp.send('Network.enable');
          if (profile.latency)
            await cdp.send('Network.emulateNetworkConditions', {
              offline: false,
              latency: profile.latency,
              downloadThroughput: profile.throughput,
              uploadThroughput: profile.throughput,
            });
          const network = await trackNetwork(page);
          for (const phase of phases) {
            saved.clear();
            const index = phase === 'switch-small' ? 1 : phase === 'switch-large' ? 2 : 0;
            const target = documents[index]!;
            if (phase === 'cold' || phase === 'reopen') {
              await page.goto('/projects');
              await expect(page.getByRole('link', { name: /Wordcraft benchmark/ })).toBeVisible();
            } else {
              const toggle = page.getByRole('button', { name: 'Documents', exact: true });
              const link = page.getByRole('link', { name: target.title, exact: true });
              if (!(await link.isVisible())) await toggle.click();
              await expect(link).toBeVisible();
            }
            // Real reopens are further apart than Chromium's 5 s default preflight cache.
            await page.waitForTimeout(5_500);
            const token = `bench${run}x${index}${phase.replace('-', '')}`;
            const sample = await measureOpen(
              page,
              network,
              () =>
                phase === 'cold' || phase === 'reopen'
                  ? page.getByRole('link', { name: /Wordcraft benchmark/ }).click()
                  : page.getByRole('link', { name: target.title, exact: true }).click(),
              new RegExp(`/documents/${target.id}$`),
              token[0]!,
            );
            await page.keyboard.type(token.slice(1));
            // The typed text must be saved into the document that was opened, and only there.
            await page.getByRole('button', { name: 'Save', exact: true }).click();
            await expect.poll(() => saved.has(target.id), { timeout: 10_000 }).toBe(true);
            const xml = await (
              await JSZip.loadAsync(saved.get(target.id)!)
            )
              .file('word/document.xml')!
              .async('string');
            if (!xml.includes(token)) misdirected.push(`${run}:${phase}:missing`);
            if (saved.size !== 1) misdirected.push(`${run}:${phase}:extra-save`);
            await expect(page.locator('.dl-app-topbar-status')).toHaveText('saved');
            (samples[phase] ??= []).push(sample);
            console.log(JSON.stringify({ run, profile: profile.name, phase, ...sample }));
          }
        } finally {
          await context.close();
          await rm(profilePath, { recursive: true, force: true });
        }
      }
    } finally {
      const closed = new Promise<void>((resolve) => server.close(() => resolve()));
      server.closeAllConnections();
      await closed;
    }
    const summary = Object.fromEntries(phases.map((p) => [p, summarize(samples[p] ?? [])]));
    console.log(JSON.stringify({ profile: profile.name, fixtureBytes, summary }));
    expect(misdirected).toEqual([]);
    for (const phase of phases) {
      expect(samples[phase]).toHaveLength(runs);
      expect(Math.max(...samples[phase]!.map((sample) => sample.wasmRequests))).toBeLessThanOrEqual(
        1,
      );
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Behavioural regression tests for the startup optimizations. They run by default when the real
// editor is built, and use real pointer and keyboard input against a loopback API.
// ---------------------------------------------------------------------------------------------
test.use({
  viewport: { width: 1440, height: 900 },
  launchOptions: { args: ['--enable-unsafe-swiftshader'] },
});
const built = existsSync(join(process.cwd(), 'public/wordcraft/build.json'));

// Incognito contexts do not keep an 11 MB response in Chromium's cache, so use a persistent
// profile like a real browser. Each test gets a fresh disposable profile.
const profileTest = test.extend<{ page: Page }>({
  page: async ({ baseURL }, use) => {
    const profilePath = await mkdtemp(join(tmpdir(), 'delayance-wordcraft-browser-'));
    const context = await chromium.launchPersistentContext(profilePath, {
      baseURL,
      viewport: { width: 1440, height: 900 },
      args: ['--enable-unsafe-swiftshader'],
    });
    try {
      await use(context.pages()[0] ?? (await context.newPage()));
    } finally {
      await context.close();
      await rm(profilePath, { recursive: true, force: true });
    }
  },
});

test.describe('Wordcraft startup behaviour', () => {
  test.skip(!built || enabled, 'Needs the built editor; the benchmark owns the loopback port.');
  test.setTimeout(240_000);

  type Api = Awaited<ReturnType<typeof benchmarkApi>>;
  let api!: Api;
  let live: Api | undefined;
  profileTest.beforeEach(async ({ baseURL }) => {
    try {
      live = undefined;
      api = live = await benchmarkApi(new URL(baseURL!).origin);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE') throw error;
      // The loopback fixture needs the API port. Run these with the real API stopped.
      profileTest.skip(true, `Stop the service on ${apiUrl.origin} to run the loopback tests.`);
    }
  });
  profileTest.afterEach(async () => {
    if (!live) return;
    const server = live.server;
    live = undefined;
    const closed = new Promise<void>((resolve) => server.close(() => resolve()));
    server.closeAllConnections();
    await closed;
  });

  /** Count WASM requests that used the network (not the HTTP cache) for the page. */
  async function trackWasm(page: Page) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Network.enable');
    const requests = new Map<string, { cached: boolean }>();
    cdp.on('Network.requestWillBeSent', ({ requestId, request }) => {
      if (new URL(request.url).pathname.endsWith('/wordcraft_bg.wasm'))
        requests.set(requestId, { cached: false });
    });
    cdp.on('Network.requestServedFromCache', ({ requestId }) => {
      const item = requests.get(requestId);
      if (item) item.cached = true;
    });
    cdp.on('Network.responseReceived', ({ requestId, response }) => {
      const item = requests.get(requestId);
      if (item) item.cached ||= Boolean(response.fromDiskCache || response.fromPrefetchCache);
    });
    return {
      network: () => [...requests.values()].filter((item) => !item.cached).length,
      all: () => requests.size,
    };
  }

  const ready = (page: Page) =>
    expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled({
      timeout: 90_000,
    });

  async function typeAndSave(page: Page, text: string) {
    const bounds = (await page.locator('iframe[title="Wordcraft"]').boundingBox())!;
    await page.mouse.click(bounds.x + 710, bounds.y + 240);
    await page.keyboard.type(text);
    await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled();
    await page.getByRole('button', { name: 'Save', exact: true }).click();
  }
  const documentXml = async (id: string) =>
    (await JSZip.loadAsync(api.saved.get(id)!)).file('word/document.xml')!.async('string');

  profileTest(
    'typed text reaches the opened document and the WASM downloads once',
    async ({ page }) => {
      const wasm = await trackWasm(page);
      await page.goto('/projects');
      await page.getByRole('link', { name: /Wordcraft benchmark/ }).click();
      await ready(page);
      await typeAndSave(page, 'alphaToken');
      await expect.poll(() => api.saved.has(documents[0]!.id)).toBe(true);
      expect(await documentXml(documents[0]!.id)).toContain('alphaToken');
      expect(wasm.network()).toBe(1);

      await page.getByRole('button', { name: 'Documents', exact: true }).click();
      await page.locator(`a[href="/projects/${projectId}/documents/${documents[1]!.id}"]`).click();
      await expect(page).toHaveURL(new RegExp(`${documents[1]!.id}$`));
      await ready(page);
      await typeAndSave(page, 'betaToken');
      await expect.poll(() => api.saved.has(documents[1]!.id)).toBe(true);
      const second = await documentXml(documents[1]!.id);
      expect(second).toContain('betaToken');
      expect(second).not.toContain('alphaToken');
      expect(await documentXml(documents[0]!.id)).not.toContain('betaToken');
      // Switching documents reuses the cached release instead of downloading it again.
      expect(wasm.network()).toBe(1);
      expect(api.held.has(documents[0]!.id)).toBe(false);
    },
  );

  profileTest('a cached reopen does not download the WASM again', async ({ page }) => {
    const wasm = await trackWasm(page);
    await page.goto('/projects');
    await page.getByRole('link', { name: /Wordcraft benchmark/ }).click();
    await ready(page);
    expect(wasm.network()).toBe(1);
    await page.goto('/projects');
    await page.getByRole('link', { name: /Wordcraft benchmark/ }).click();
    await ready(page);
    expect(wasm.network()).toBe(1);
  });

  profileTest(
    'data-saving preferences skip the early warm-up but still open the editor',
    async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator, 'connection', { value: { saveData: true } });
      });
      const manifests: string[] = [];
      page.on('request', (request) => {
        if (new URL(request.url()).pathname === '/wordcraft/build.json')
          manifests.push(request.url());
      });
      const wasm = await trackWasm(page);
      await page.goto('/projects');
      await page.getByRole('link', { name: /Wordcraft benchmark/ }).click();
      await ready(page);
      expect(manifests).toEqual([]);
      expect(wasm.network()).toBe(1);
    },
  );

  profileTest(
    'without a data-saving preference the host warms the release once',
    async ({ page }) => {
      const manifests: string[] = [];
      page.on('request', (request) => {
        if (new URL(request.url()).pathname === '/wordcraft/build.json')
          manifests.push(request.url());
      });
      await page.goto('/projects');
      await page.getByRole('link', { name: /Wordcraft benchmark/ }).click();
      await ready(page);
      expect(manifests).toHaveLength(1);
    },
  );

  profileTest('a failed warm-up download falls back to one normal download', async ({ page }) => {
    let attempts = 0;
    await page.route('**/wordcraft/assets/*/wordcraft_bg.wasm', (route) => {
      attempts += 1;
      return attempts === 1 ? route.abort('connectionreset') : route.continue();
    });
    await page.goto('/projects');
    await page.getByRole('link', { name: /Wordcraft benchmark/ }).click();
    await ready(page);
    expect(attempts).toBe(2);
    await expect(page.getByRole('alert').filter({ hasText: /\S/ })).toHaveCount(0);
  });

  profileTest(
    'a persistent download failure shows an error and retry recovers',
    async ({ page }) => {
      const block = (route: import('@playwright/test').Route) => route.abort('connectionreset');
      await page.route('**/wordcraft/assets/*/wordcraft_bg.wasm', block);
      await page.goto('/projects');
      await page.getByRole('link', { name: /Wordcraft benchmark/ }).click();
      await expect(
        page.getByRole('alert').filter({ hasText: 'Wordcraft could not start' }),
      ).toBeVisible({
        timeout: 60_000,
      });
      expect(api.held.size).toBe(0);
      await page.unroute('**/wordcraft/assets/*/wordcraft_bg.wasm', block);
      await page.getByRole('button', { name: 'Retry opening', exact: true }).click();
      await ready(page);
    },
  );

  profileTest(
    'rapid navigation leaves only the visible document locked and usable',
    async ({ page }) => {
      await page.goto('/projects');
      await page.getByRole('link', { name: /Wordcraft benchmark/ }).click();
      const first = `/projects/${projectId}/documents/${documents[0]!.id}`;
      const second = `/projects/${projectId}/documents/${documents[1]!.id}`;
      await page.getByRole('button', { name: 'Documents', exact: true }).click();
      for (const href of [second, first, second, first, second]) {
        await page.locator(`a[href="${href}"]`).click();
        if (!(await page.getByRole('button', { name: 'Documents', exact: true }).isVisible()))
          break;
      }
      await expect(page).toHaveURL(new RegExp(`${documents[1]!.id}$`));
      await ready(page);
      await expect.poll(() => api.held.has(documents[1]!.id)).toBe(true);
      await expect.poll(() => api.held.has(documents[0]!.id)).toBe(false);
      await typeAndSave(page, 'finalToken');
      await expect.poll(() => api.saved.has(documents[1]!.id)).toBe(true);
      expect(await documentXml(documents[1]!.id)).toContain('finalToken');
      expect(api.saved.has(documents[0]!.id)).toBe(false);
    },
  );
});
