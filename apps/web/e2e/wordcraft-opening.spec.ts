/**
 * Contract tests for the faster open path, against the real local API, PostgreSQL and Redis.
 */
import { createHash } from 'node:crypto';
import { expect, request, test, type APIRequestContext } from '@playwright/test';

const API = process.env.PLAYWRIGHT_API_URL ?? 'http://localhost:48722';
const WEB = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:48721';
const origin = new URL(WEB).origin;
const password = 'Synthetic-opening-1234!';

async function account(api: APIRequestContext) {
  const response = await api.post('/auth/register', {
    data: {
      email: `opening-${crypto.randomUUID()}@example.test`,
      firstName: 'Opening',
      lastName: 'Fixture',
      password,
      confirmPassword: password,
    },
  });
  expect(response.status()).toBe(201);
  const { accessToken } = (await response.json()) as { accessToken: string };
  return { Authorization: `Bearer ${accessToken}` };
}

interface Summary {
  id: string;
  defaultDocumentId: string | null;
}

test('project defaults, saved versions and preflights honour authorization', async () => {
  const api = await request.newContext({ baseURL: API, extraHTTPHeaders: { Origin: origin } });
  let projectId: string | undefined;
  let headers: { Authorization: string } | undefined;
  try {
    headers = await account(api);
    const outsider = await account(api);
    const project = await api.post('/projects', { headers, data: { name: 'Opening fixture' } });
    projectId = ((await project.json()) as { id: string }).id;
    const summary = async (who = headers!) =>
      ((await (await api.get('/projects', { headers: who })).json()) as Summary[]).find(
        (row) => row.id === projectId,
      );
    expect((await summary())!.defaultDocumentId).toBeNull();

    const base = `/projects/${projectId}/documents`;
    const create = async (title: string) =>
      ((await (await api.post(base, { headers, data: { title } })).json()) as { id: string }).id;
    const first = await create('First');
    const second = await create('Second');
    // Background analysis also touches updatedAt, so let it finish before asserting an order.
    for (const id of [first, second])
      await expect
        .poll(
          async () =>
            (
              (await (
                await api.get(`${base}/${id}/office/analysis`, { headers: headers! })
              ).json()) as {
                analysisStatus: string;
              }
            ).analysisStatus,
          { timeout: 30_000 },
        )
        .not.toMatch(/pending|processing/);
    const listed = async () =>
      ((await (await api.get(base, { headers })).json()) as { id: string }[])[0]!.id;
    expect((await summary())!.defaultDocumentId).toBe(await listed());
    const renamed = await api.patch(`${base}/${first}`, {
      headers,
      data: { title: 'First renamed' },
    });
    expect(renamed.status(), await renamed.text()).toBe(200);
    expect((await summary())!.defaultDocumentId).toBe(first);
    expect(await listed()).toBe(first);

    // Another account learns nothing about the project or its default document.
    expect(await summary(outsider)).toBeUndefined();
    expect((await api.get(`${base}/${first}`, { headers: outsider })).status()).toBe(403);
    expect(
      (
        await api.post(`${base}/${first}/office/session`, {
          headers: outsider,
          data: { editor: 'wordcraft' },
        })
      ).status(),
    ).toBe(403);

    const session = (await (
      await api.post(`${base}/${first}/office/session`, { headers, data: { editor: 'wordcraft' } })
    ).json()) as { wopiSource: string; accessToken: string };
    const query = `access_token=${session.accessToken}`;
    const wopi = new URL(session.wopiSource).pathname;
    const info = (await (await api.get(`${wopi}?${query}`)).json()) as { Version: string };
    const contents = await api.get(`${wopi}/contents?${query}`);
    const reported = contents.headers()['x-delayance-file-version']!;
    expect(reported).toBe(info.Version);
    expect(reported.split(':')[1]).toBe(
      createHash('sha256')
        .update(await contents.body())
        .digest('hex'),
    );
    expect(contents.headers()['access-control-expose-headers']).toContain(
      'X-Delayance-File-Version',
    );

    const lock = (value: string) =>
      api.post(`${wopi}?${query}`, {
        headers: { 'X-WOPI-Override': 'LOCK', 'X-WOPI-Lock': value },
      });
    const locked = await lock('first-editor');
    expect(locked.status()).toBe(200);
    expect(locked.headers()['x-delayance-file-version']).toBe(info.Version);
    const refused = await lock('second-editor');
    expect(refused.status()).toBe(409);
    expect(refused.headers()['x-delayance-file-version']).toBeUndefined();
    await api.post(`${wopi}?${query}`, {
      headers: { 'X-WOPI-Override': 'UNLOCK', 'X-WOPI-Lock': 'first-editor' },
    });
    const denied = await api.get(`${wopi}/contents?access_token=invalid`);
    expect(denied.status()).toBe(403);
    expect(denied.headers()['x-delayance-file-version']).toBeUndefined();

    const preflight = await api.fetch(`${base}/${first}/office/session`, {
      method: 'OPTIONS',
      headers: {
        'Access-Control-Request-Method': 'POST',
        'Access-Control-Request-Headers': 'authorization,content-type',
      },
    });
    expect(preflight.headers()['access-control-max-age']).toBe('600');
    expect(preflight.headers()['access-control-allow-origin']).toBe(origin);
    expect(preflight.headers()['access-control-allow-credentials']).toBe('true');
  } finally {
    if (projectId && headers) await api.delete(`/projects/${projectId}`, { headers });
    await api.dispose();
  }
});

test('the dashboard opens the default document directly and loads the list once', async ({
  page,
}) => {
  const api = await request.newContext({ baseURL: API, extraHTTPHeaders: { Origin: origin } });
  const email = `dashboard-${crypto.randomUUID()}@example.test`;
  const registered = await api.post('/auth/register', {
    data: {
      email,
      firstName: 'Dashboard',
      lastName: 'Fixture',
      password,
      confirmPassword: password,
    },
  });
  const headers = {
    Authorization: `Bearer ${((await registered.json()) as { accessToken: string }).accessToken}`,
  };
  const ids: string[] = [];
  try {
    for (const name of ['Has a document', 'Empty project']) {
      const project = await api.post('/projects', { headers, data: { name } });
      ids.push(((await project.json()) as { id: string }).id);
    }
    const created = await api.post(`/projects/${ids[0]}/documents`, {
      headers,
      data: { title: 'Only document' },
    });
    const documentId = ((await created.json()) as { id: string }).id;
    await page.context().request.post(`${API}/auth/login`, {
      headers: { Origin: origin },
      data: { email, password },
    });
    const lists: string[] = [];
    page.on('request', (sent) => {
      if (sent.method() === 'GET' && new URL(sent.url()).pathname.endsWith('/documents'))
        lists.push(sent.url());
    });
    await page.goto('/projects');
    const link = page.getByRole('link', { name: /Has a document/ });
    await expect(link).toHaveAttribute('href', `/projects/${ids[0]}/documents/${documentId}`);
    await link.click();
    await expect(page.getByRole('button', { name: 'Documents', exact: true })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/documents/${documentId}$`));
    await page.waitForLoadState('networkidle');
    expect(lists).toHaveLength(1);

    await page.goto('/projects');
    await page.getByRole('link', { name: /Empty project/ }).click();
    await expect(page.getByText('Create or import a document to start writing.')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/projects/${ids[1]}$`));
  } finally {
    for (const id of ids) await api.delete(`/projects/${id}`, { headers });
    await api.dispose();
  }
});
