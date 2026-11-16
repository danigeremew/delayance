import { test, expect, type Page } from '@playwright/test';

const API = process.env.PLAYWRIGHT_API_URL ?? 'http://localhost:48722';

async function mockGuest(page: Page) {
  await page.route(`${API}/auth/me`, (route) =>
    route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }),
  );
  await page.route(`${API}/auth/refresh`, (route) =>
    route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }),
  );
}

test.describe('Public landing page', () => {
  test('renders every section for a guest', async ({ page }) => {
    await mockGuest(page);
    await page.goto('/welcome');
    await expect(page.getByRole('heading', { level: 1, name: /serious documents/i })).toBeVisible();
    for (const name of [
      /not another editor/i,
      /ai that works inside the document/i,
      /context that stays with the work/i,
      /from blank project to finished document/i,
      /built for documents/i,
      /give your next document a workspace/i,
    ]) {
      await expect(page.getByRole('heading', { level: 2, name })).toBeAttached();
    }
    await expect(page).toHaveURL(/\/welcome$/);
  });

  test('switches AI modes and plays the scripted example', async ({ page }) => {
    await mockGuest(page);
    await page.goto('/welcome');
    const modes = page.getByRole('tablist', { name: 'AI modes' });
    await modes.getByRole('tab', { name: /review/i }).click();
    await expect(modes.getByRole('tab', { name: /review/i })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const demo = page.locator('#wl-mode-panel');
    await demo.getByRole('button', { name: 'Run example' }).click();
    await expect(demo.getByText(/found 3 issues/i)).toBeVisible();
  });

  test('validates the early-access email without sending it anywhere', async ({ page }) => {
    await mockGuest(page);
    const posts: string[] = [];
    page.on('request', (request) => {
      // Session restoration posts to /auth/refresh; anything else would be the form leaking out.
      if (request.method() === 'POST' && !request.url().includes('/auth/'))
        posts.push(request.url());
    });
    await page.goto('/welcome');
    const email = page.getByLabel('Email address');
    await email.scrollIntoViewIfNeeded();
    await page.getByRole('button', { name: /request access/i }).click();
    await expect(page.locator('#wl-early-access-error')).toHaveText('Enter your email address.');
    await email.fill('ava@example.test');
    await page.getByRole('button', { name: /request access/i }).click();
    await expect(page.locator('.wl-cta-thanks')).toContainText('ava@example.test');
    expect(posts).toEqual([]);
  });

  test('forwards a signed-in visitor to their projects', async ({ page }) => {
    const user = {
      id: '00000000-0000-4000-8000-000000000001',
      email: 'writer@example.test',
      name: 'Ava',
    };
    await page.route(`${API}/auth/me`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(user) }),
    );
    await page.route(`${API}/projects`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
    );
    await page.goto('/welcome');
    await expect(page).toHaveURL(/\/projects$/, { timeout: 15_000 });
  });
});
