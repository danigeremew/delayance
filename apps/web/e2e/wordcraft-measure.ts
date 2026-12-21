/**
 * Shared startup instrumentation for the fixture benchmark and the real-API benchmark, so that
 * before/after and fixture/real results are measured identically. Output contains only timings,
 * counts and paths with identifiers replaced; never query strings, headers or document content.
 */
import { expect, type BrowserContext, type CDPSession, type Page } from '@playwright/test';

export async function instrument(context: BrowserContext) {
  await context.addInitScript(() => {
    const once = (name: string) => performance.mark(name);
    // Runs in the editor frame: the document handoff and the first real keydown.
    window.addEventListener(
      'message',
      (event) => {
        if (event.data?.MessageId === 'Delayance_LoadDocument') once('handoff');
      },
      true,
    );
    window.addEventListener('keydown', () => once('keydown'), true);
    if (window !== window.top) return;
    window.addEventListener(
      'click',
      (event) => {
        if (
          event.isTrusted &&
          event.target instanceof Element &&
          event.target.closest('a[href^="/projects/"]')
        )
          once('open-click');
      },
      true,
    );
    // Stamp the header's disabled -> enabled transitions in the page itself, so that readiness and
    // edit acceptance do not include the time Playwright takes to notice them.
    const enabledNow: Record<string, boolean> = {};
    new MutationObserver(() => {
      for (const [name, selector] of [
        ['editor-ready', '.dl-app-topbar-actions button'],
        ['edit-accepted', '.dl-app-topbar-actions button[aria-label="Undo"]'],
      ] as const) {
        const button = [...document.querySelectorAll<HTMLButtonElement>(selector)].find(
          (item) => name !== 'editor-ready' || item.textContent === 'Save',
        );
        const enabled = Boolean(button && !button.disabled);
        if (enabled && !enabledNow[name]) once(name);
        enabledNow[name] = enabled;
      }
    }).observe(document, { subtree: true, childList: true, attributeFilter: ['disabled'] });
    window.addEventListener('message', (event) => {
      const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Wordcraft"]');
      if (event.source !== frame?.contentWindow || typeof event.data !== 'string') return;
      const data = JSON.parse(event.data);
      const status = data?.Values?.Status;
      if (status === 'Frame_Ready' || status === 'Document_Loaded') once(status);
    });
  });
}

interface Entry {
  method: string;
  path: string;
  url: string;
  operation: string;
  start: number;
  end: number;
  stamp: number;
  preflight: boolean;
  cached: boolean;
  bytes: number;
}

const tracked = /^\/(projects|wopi|auth|wordcraft)(\/|$)/;
const normalize = (path: string) =>
  path.replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g, ':id').replace(/\/[0-9a-f]{64}\//g, '/:release/');

export async function trackNetwork(page: Page) {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  await cdp.send('Network.enable');
  const entries = new Map<string, Entry>();
  cdp.on('Network.requestWillBeSent', ({ requestId, request, wallTime, timestamp, type }) => {
    const url = new URL(request.url);
    if (!tracked.test(url.pathname)) return;
    // Next.js page requests share the /projects prefix; only API and editor assets matter.
    if (url.origin === new URL(page.url()).origin && !url.pathname.startsWith('/wordcraft/'))
      return;
    const headers = Object.fromEntries(
      Object.entries(request.headers).map(([key, value]) => [key.toLowerCase(), value]),
    );
    entries.set(requestId, {
      method: request.method,
      path: url.pathname,
      url: url.origin + url.pathname,
      operation: headers['x-wopi-override'] ?? '',
      start: wallTime * 1000,
      end: wallTime * 1000,
      stamp: timestamp,
      preflight: request.method === 'OPTIONS' || type === 'Preflight',
      cached: false,
      bytes: 0,
    });
  });
  const touch = (requestId: string, timestamp: number) => {
    const entry = entries.get(requestId);
    if (entry) entry.end = entry.start + (timestamp - entry.stamp) * 1000;
    return entry;
  };
  cdp.on('Network.requestServedFromCache', ({ requestId }) => {
    const entry = entries.get(requestId);
    if (entry) entry.cached = true;
  });
  cdp.on('Network.responseReceived', ({ requestId, response, timestamp }) => {
    const entry = touch(requestId, timestamp);
    if (entry) entry.cached ||= Boolean(response.fromDiskCache);
  });
  cdp.on('Network.loadingFinished', ({ requestId, timestamp, encodedDataLength }) => {
    const entry = touch(requestId, timestamp);
    if (entry) entry.bytes = encodedDataLength;
  });
  return {
    reset: () => entries.clear(),
    entries: () => [...entries.values()],
  };
}

export type Network = Awaited<ReturnType<typeof trackNetwork>>;

export interface Sample {
  /** Click to the last Playwright assertion passing; includes harness overhead. */
  firstEdit: number;
  /** Click to the header enabling Save, as seen by the page. */
  ready: number | null;
  /** First keydown in the editor to the header enabling Undo, as seen by the page. */
  editLatency: number | null;
  /** The part of firstEdit spent between readiness and typing, and after acceptance. */
  harnessOverhead: number | null;
  keydown: number | null;
  stages: Record<string, number | null>;
  marks: Record<string, number | null>;
  requests: { name: string; start: number; end: number }[];
  preflights: number;
  duplicates: string[];
  apiRequests: number;
  wasmRequests: number;
  wasmBytes: number;
}

/** Click a document-opening link, wait until the editor accepts one typed character, and report. */
export async function measureOpen(
  page: Page,
  network: Network,
  click: () => Promise<void>,
  documentUrl: RegExp,
  character: string,
): Promise<Sample> {
  network.reset();
  await click();
  await expect(page).toHaveURL(documentUrl, { timeout: 90_000 });
  await expect(page.getByRole('button', { name: 'Save', exact: true })).toBeEnabled({
    timeout: 92_000,
  });
  const iframe = page.locator('iframe[title="Wordcraft"]');
  await expect(iframe).toBeVisible();
  const bounds = (await iframe.boundingBox())!;
  await page.mouse.click(bounds.x + 710, bounds.y + 240);
  await page.keyboard.type(character);
  await expect(page.getByRole('button', { name: 'Undo', exact: true })).toBeEnabled({
    timeout: 10_000,
  });
  const clock = await page.evaluate(() => {
    const click = performance.getEntriesByName('open-click').at(-1)!.startTime;
    const openAt = performance.timeOrigin + click;
    const editor = document.querySelector<HTMLIFrameElement>('iframe[title="Wordcraft"]')!
      .contentWindow!.performance;
    const mark = (source: Performance, name: string) => {
      const found = source
        .getEntriesByName(name)
        .find((entry) => source.timeOrigin + entry.startTime >= openAt);
      return found ? source.timeOrigin + found.startTime - openAt : null;
    };
    return {
      openAt,
      firstEdit: performance.now() - click,
      marks: {
        iframeStart: editor.timeOrigin - openAt,
        frameReady: mark(performance, 'Frame_Ready'),
        handoff: mark(editor, 'handoff'),
        documentLoaded: mark(performance, 'Document_Loaded'),
        keydown: mark(editor, 'keydown'),
        ready: mark(performance, 'editor-ready'),
        editAccepted: mark(performance, 'edit-accepted'),
      },
    };
  });
  const entries = network.entries();
  const name = (entry: Entry) => {
    if (entry.path.endsWith('wordcraft_bg.wasm')) return 'wasm';
    const base = `${entry.preflight ? 'OPTIONS' : entry.method} ${normalize(entry.path)}`;
    return entry.operation && !entry.preflight ? `${base} ${entry.operation}` : base;
  };
  const relative = (value: number) => Math.round(value - clock.openAt);
  const requests = entries
    .map((entry) => ({ name: name(entry), start: relative(entry.start), end: relative(entry.end) }))
    .sort((a, b) => a.start - b.start);
  const api = entries.filter((entry) => !entry.path.startsWith('/wordcraft/'));
  const seen = new Map<string, number>();
  for (const entry of api.filter((item) => !item.preflight))
    seen.set(
      `${entry.method} ${entry.url} ${entry.operation}`,
      (seen.get(`${entry.method} ${entry.url} ${entry.operation}`) ?? 0) + 1,
    );
  const duplicates = [...seen]
    .filter(([, count]) => count > 1)
    .map(([key, count]) => {
      const [method, url, operation] = key.split(' ');
      return `${method} ${normalize(new URL(url!).pathname)} ${operation} x${count}`.trim();
    });
  const find = (pattern: RegExp) => requests.find((request) => pattern.test(request.name));
  const session = find(/^POST .*\/office\/session$/);
  const contents = find(/^GET \/wopi\/files\/:id\/contents$/);
  const lock = find(/^POST \/wopi\/files\/:id LOCK$/);
  const round = (value: number | null) => (value === null ? null : Math.round(value));
  const span = (from?: number | null, to?: number | null) =>
    from == null || to == null ? null : Math.round(to - from);
  const { marks } = clock;
  const wasm = entries.filter((entry) => entry.path.endsWith('wordcraft_bg.wasm'));
  const editLatency = span(marks.keydown, marks.editAccepted);
  return {
    firstEdit: Math.round(clock.firstEdit),
    ready: round(marks.ready),
    editLatency,
    harnessOverhead:
      marks.ready == null || editLatency == null
        ? null
        : Math.round(clock.firstEdit - marks.ready - editLatency),
    keydown: round(marks.keydown),
    marks: Object.fromEntries(Object.entries(marks).map(([key, value]) => [key, round(value)])),
    stages: {
      clickToSession: session?.start ?? null,
      sessionToIframe: span(session?.start, marks.iframeStart),
      iframeToReady: span(marks.iframeStart, marks.frameReady),
      remainingPreparation:
        contents && marks.frameReady != null
          ? Math.max(0, Math.round(contents.end - marks.frameReady))
          : null,
      lock: span(lock?.start, lock?.end),
      recheckAndHandoff: span(lock?.end, marks.handoff),
      handoffToLoaded: span(marks.handoff, marks.documentLoaded),
      loadedToEdit: span(marks.documentLoaded, clock.firstEdit),
    },
    requests,
    preflights: api.filter((entry) => entry.preflight).length,
    duplicates,
    apiRequests: api.filter((entry) => !entry.preflight).length,
    wasmRequests: wasm.length,
    wasmBytes: wasm.reduce((sum, entry) => sum + (entry.cached ? 0 : entry.bytes), 0),
  };
}

export function summarize(samples: Sample[]) {
  const stats = (values: number[]) => {
    const ordered = [...values].sort((a, b) => a - b);
    const middle = Math.floor(ordered.length / 2);
    return ordered.length
      ? {
          mean: Math.round(ordered.reduce((a, b) => a + b, 0) / ordered.length),
          median: (ordered[middle]! + ordered[Math.floor((ordered.length - 1) / 2)]!) / 2,
          slowest: ordered.at(-1)!,
        }
      : null;
  };
  const stages = Object.keys(samples[0]?.stages ?? {});
  return {
    runs: samples.length,
    firstEdit: stats(samples.map((sample) => sample.firstEdit)),
    ...Object.fromEntries(
      (['ready', 'editLatency', 'harnessOverhead'] as const).map((key) => [
        key,
        stats(samples.map((s) => s[key]).filter((v): v is number => v != null)),
      ]),
    ),
    stageMeans: Object.fromEntries(
      stages.map((stage) => [
        stage,
        stats(samples.map((s) => s.stages[stage]).filter((v): v is number => v != null))?.mean ??
          null,
      ]),
    ),
    preflights: stats(samples.map((sample) => sample.preflights)),
    apiRequests: stats(samples.map((sample) => sample.apiRequests)),
    duplicates: [...new Set(samples.flatMap((sample) => sample.duplicates))],
    wasmRequestsMax: Math.max(0, ...samples.map((sample) => sample.wasmRequests)),
    wasmBytes: [...new Set(samples.map((sample) => sample.wasmBytes))],
  };
}
