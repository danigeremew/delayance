/**
 * Opt-in startup benchmark against the real local API, worker, PostgreSQL and Redis with
 * disposable synthetic projects. Uses the same instrumentation as the fixture benchmark.
 *
 * WORDCRAFT_REAL_BENCHMARK=1 pnpm --filter @delayance/web test:e2e wordcraft-real-api.spec.ts --workers=1
 */
import { createHash } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, request, test, type APIRequestContext } from '@playwright/test';
import JSZip from 'jszip';
import { instrument, measureOpen, summarize, trackNetwork, type Sample } from './wordcraft-measure';

const enabled = process.env.WORDCRAFT_REAL_BENCHMARK === '1';
const API = process.env.PLAYWRIGHT_API_URL ?? 'http://localhost:48722';
const runs = Number(process.env.WORDCRAFT_BENCHMARK_RUNS ?? '10');
const profiles = [
  { name: 'loopback', latency: 0, throughput: -1 },
  { name: '20Mbps-80ms', latency: 80, throughput: 2_500_000 },
];
const phases = ['cold', 'reopen', 'switch-small', 'switch-large'] as const;
const password = 'Synthetic-benchmark-1234!';

async function largeDocx() {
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
    { length: 1200 },
    (_, i) =>
      `<w:p><w:r><w:t>Fixture paragraph ${i + 1}. ${'Lorem ipsum dolor sit amet. '.repeat(8)}${createHash('sha256').update(String(i)).digest('hex')}</w:t></w:r></w:p>`,
  ).join('');
  zip.file(
    'word/document.xml',
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${body}<w:sectPr/></w:body></w:document>`,
  );
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

async function json<T>(response: Awaited<ReturnType<APIRequestContext['get']>>): Promise<T> {
  expect(response.ok(), `${response.status()} ${new URL(response.url()).pathname}`).toBe(true);
  return (await response.json()) as T;
}

for (const profile of profiles) {
  test(`real API Wordcraft benchmark ${profile.name}`, async ({ baseURL }) => {
    test.skip(
      !enabled ||
        (!!process.env.WORDCRAFT_BENCHMARK_PROFILE &&
          process.env.WORDCRAFT_BENCHMARK_PROFILE !== profile.name),
      'Opt-in benchmark against the real local API',
    );
    test.setTimeout(runs * 300_000);
    for (const url of [API, baseURL!])
      if (!['localhost', '127.0.0.1'].includes(new URL(url).hostname))
        throw new Error('Benchmark services must be local');
    const origin = new URL(baseURL!).origin;
    const api = await request.newContext({ baseURL: API, extraHTTPHeaders: { Origin: origin } });
    const email = `bench-${crypto.randomUUID()}@example.test`;
    const { accessToken } = await json<{ accessToken: string }>(
      await api.post('/auth/register', {
        data: {
          email,
          firstName: 'Bench',
          lastName: 'Fixture',
          password,
          confirmPassword: password,
        },
      }),
    );
    const headers = { Authorization: `Bearer ${accessToken}` };
    const large = await largeDocx();
    const samples: Record<string, Sample[]> = {};
    const created: string[] = [];
    try {
      for (let run = 0; run < runs; run += 1) {
        const name = `Bench ${profile.name} ${run}`;
        const project = await json<{ id: string }>(
          await api.post('/projects', { headers, data: { name } }),
        );
        created.push(project.id);
        const base = `/projects/${project.id}/documents`;
        const c = await json<{ id: string }>(
          await api.post(`${base}/office-import`, {
            headers,
            multipart: {
              file: {
                name: 'Large fixture.docx',
                mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
                buffer: large,
              },
            },
          }),
        );
        const b = await json<{ id: string }>(
          await api.post(base, { headers, data: { title: 'Second small fixture' } }),
        );
        // Created last, so it is the most recently updated document and opens by default.
        const a = await json<{ id: string }>(
          await api.post(base, { headers, data: { title: 'Small fixture' } }),
        );
        const documents = [
          { id: a.id, title: 'Small fixture' },
          { id: b.id, title: 'Second small fixture' },
          { id: c.id, title: 'Large fixture' },
        ];

        const profilePath = await mkdtemp(join(tmpdir(), 'delayance-wordcraft-real-'));
        const context = await chromium.launchPersistentContext(profilePath, {
          baseURL,
          viewport: { width: 1440, height: 900 },
          args: ['--enable-unsafe-swiftshader'],
        });
        try {
          await instrument(context);
          await json(
            await context.request.post(`${API}/auth/login`, {
              headers: { Origin: origin },
              data: { email, password },
            }),
          );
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
            const index = phase === 'switch-small' ? 1 : phase === 'switch-large' ? 2 : 0;
            const target = documents[index]!;
            const dashboard = phase === 'cold' || phase === 'reopen';
            const projectLink = page.getByRole('link', { name: new RegExp(`${name}\\b`) });
            const documentLink = page.getByRole('link', { name: target.title, exact: true });
            if (dashboard) {
              await page.goto('/projects');
              await expect(projectLink).toBeVisible();
            } else {
              if (!(await documentLink.isVisible()))
                await page.getByRole('button', { name: 'Documents', exact: true }).click();
              await expect(documentLink).toBeVisible();
            }
            await page.waitForTimeout(5_500);
            const token = `real${run}x${index}${phase.replace('-', '')}`;
            const sample = await measureOpen(
              page,
              network,
              () => (dashboard ? projectLink : documentLink).click(),
              new RegExp(`/documents/${target.id}$`),
              token[0]!,
            );
            await page.keyboard.type(token.slice(1));
            await page.getByRole('button', { name: 'Save', exact: true }).click();
            await expect(page.locator('.dl-app-topbar-status')).toHaveText('saved');
            // The text must be in the opened document's saved file and nowhere else.
            for (const document of documents) {
              const response = await api.get(`${base}/${document.id}/office/download`, { headers });
              expect(response.ok()).toBe(true);
              const xml = await (
                await JSZip.loadAsync(await response.body())
              )
                .file('word/document.xml')!
                .async('string');
              expect(xml.includes(token), `${phase} ${document.title}`).toBe(
                document.id === target.id,
              );
            }
            (samples[phase] ??= []).push(sample);
            console.log(JSON.stringify({ run, profile: profile.name, phase, ...sample }));
          }
        } finally {
          await context.close();
          await rm(profilePath, { recursive: true, force: true });
        }
      }
    } finally {
      for (const id of created) await api.delete(`/projects/${id}`, { headers });
      await api.dispose();
    }
    const summary = Object.fromEntries(phases.map((p) => [p, summarize(samples[p] ?? [])]));
    console.log(JSON.stringify({ profile: profile.name, summary }));
    for (const phase of phases) expect(samples[phase]).toHaveLength(runs);
  });
}
