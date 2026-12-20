import { test, expect } from '@playwright/test';

const API = process.env.PLAYWRIGHT_API_URL ?? 'http://localhost:48722';

test.describe('Dedicated authentication pages', () => {
  test('opens the public landing page from the root when there is no session', async ({ page }) => {
    await page.route(`${API}/auth/me`, (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }),
    );
    await page.route(`${API}/auth/refresh`, (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }),
    );
    await page.goto('/');
    await expect(page).toHaveURL(/\/welcome$/, { timeout: 15_000 });
    await expect(page.getByRole('heading', { level: 1, name: /serious documents/i })).toBeVisible();
    await page.getByRole('link', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Welcome Back' })).toBeVisible();
  });
  test('opens projects from the root after refreshing a valid session', async ({ page }) => {
    const user = {
      id: '00000000-0000-4000-8000-000000000001',
      email: 'writer@example.test',
      name: 'Ava Writer',
    };
    await page.route(`${API}/auth/me`, (route) => {
      if (route.request().headers().authorization === 'Bearer refreshed-access-token')
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(user),
        });
      return route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
    });
    await page.route(`${API}/auth/refresh`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ accessToken: 'refreshed-access-token', expiresIn: 300, user }),
      }),
    );
    await page.route(`${API}/projects`, (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: '[]' }),
    );
    await page.goto('/');
    await expect(page).toHaveURL(/\/projects$/, { timeout: 15_000 });
    await expect(page.getByText('AI document workspace')).toHaveCount(0);
  });
  test('redirects an unauthenticated user to login', async ({ page }) => {
    await page.goto('/account');
    await expect(page).toHaveURL(/\/login/);
  });
  test('waits for session restoration before loading the dashboard projects', async ({ page }) => {
    const user = {
      id: '00000000-0000-4000-8000-000000000001',
      email: 'writer@example.test',
      name: 'Ava Writer',
    };
    let releaseRefresh: () => void = () => {};
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    let projectRequests = 0;
    await page.route(`${API}/auth/me`, (route) =>
      route.fulfill({
        status: route.request().headers().authorization === 'Bearer restored-token' ? 200 : 401,
        contentType: 'application/json',
        body: JSON.stringify(user),
      }),
    );
    await page.route(`${API}/auth/refresh`, async (route) => {
      await refreshGate;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ accessToken: 'restored-token' }),
      });
    });
    await page.route(`${API}/projects`, (route) => {
      projectRequests += 1;
      expect(route.request().headers().authorization).toBe('Bearer restored-token');
      return route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    });
    await page.goto('/projects');
    await expect(page.getByRole('status')).toHaveText('Loading your workspace…');
    expect(projectRequests).toBe(0);
    releaseRefresh();
    await expect(page.getByRole('heading', { name: 'No projects yet', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Account', exact: true })).toBeVisible();
    await expect(page.locator('.dl-dashboard-error')).toHaveCount(0);
    expect(projectRequests).toBeGreaterThan(0);
  });
  test('shows the shared branded design and submits login credentials to the API', async ({
    page,
  }) => {
    let submitted = false;
    await page.route(`${API}/auth/login`, async (route) => {
      const body = route.request().postDataJSON() as { email: string; password: string };
      expect(body).toEqual({ email: 'writer@example.test', password: 'Example-1234!' });
      submitted = true;
      await route.fulfill({
        status: 401,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Invalid email or password' }),
      });
    });
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: /Everything you need/ })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Welcome Back' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Sign In', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await page.getByRole('textbox', { name: 'Work Email' }).fill('writer@example.test');
    await page.getByRole('textbox', { name: 'Password' }).fill('Example-1234!');
    await page.getByRole('button', { name: 'Sign In to Workspace' }).click();
    await expect(page.locator('.auth-message[role=alert]')).toHaveText('Invalid email or password');
    expect(submitted).toBe(true);
  });
  test('validates the signup form and posts the full name, email and password', async ({
    page,
  }) => {
    let submitted = false;
    await page.route(`${API}/auth/register`, async (route) => {
      const body = route.request().postDataJSON() as Record<string, string>;
      expect(body).toEqual({
        name: 'Ava Writer',
        email: 'writer@example.test',
        password: 'Example-1234!',
      });
      submitted = true;
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'An account with this email already exists' }),
      });
    });
    await page.goto('/register');
    await expect(
      page.getByRole('heading', { level: 1, name: 'Create your account' }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Create Account' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await page.getByRole('textbox', { name: 'Full Name' }).fill('  Ava Writer ');
    await page.getByRole('textbox', { name: 'Work Email' }).fill('writer@example.test');
    const password = page.getByRole('textbox', { name: 'Set Password' });
    await password.fill('short');
    await expect(page.locator('.au-strength-label')).toHaveText('Too short');
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.locator('.auth-message[role=alert]')).toHaveText(
      'Use at least 8 characters for your password',
    );
    expect(submitted).toBe(false);
    await password.fill('Example-1234!');
    await expect(page.locator('.au-strength-label')).toHaveText('Strong');
    await page.getByRole('button', { name: 'Show password' }).click();
    await expect(password).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Hide password' }).click();
    await expect(password).toHaveAttribute('type', 'password');
    await page.getByRole('button', { name: 'Create Account' }).click();
    await expect(page.locator('.auth-message[role=alert]')).toContainText('already exists');
    expect(submitted).toBe(true);
  });
  test('explains that single sign-on is not available yet without sending anything', async ({
    page,
  }) => {
    const authRequests: string[] = [];
    page.on('request', (request) => {
      if (request.url().startsWith(`${API}/auth/`) && request.method() === 'POST')
        authRequests.push(request.url());
    });
    // Page load restores a session with GET /auth/me and, on 401, POST /auth/refresh. That
    // request can race the click and be mistaken for an SSO request, so make both
    // deterministic and settle them before asserting that the buttons send nothing.
    await page.route(`${API}/auth/me`, (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }),
    );
    await page.route(`${API}/auth/refresh`, (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: '{}' }),
    );
    const restored = page.waitForResponse(`${API}/auth/refresh`);
    await page.goto('/login');
    await restored;
    expect(authRequests).toEqual([`${API}/auth/refresh`]);
    authRequests.length = 0;
    await page.getByRole('button', { name: 'Google' }).click();
    await expect(page.getByRole('status')).toHaveText(
      'Google sign-in isn’t available yet. Use your work email below.',
    );
    await page.getByRole('button', { name: 'Microsoft' }).click();
    await expect(page.getByRole('status')).toContainText('Microsoft sign-in isn’t available yet');
    await expect(page).toHaveURL(/\/login$/);
    expect(authRequests).toEqual([]);
  });
  test('switches between sign in and create account, and re-stacks the feature tiles', async ({
    page,
  }) => {
    await page.goto('/login');
    await page.getByRole('link', { name: 'Create Account' }).click();
    await expect(page).toHaveURL(/\/register$/);
    await page.getByRole('link', { name: 'Sign In', exact: true }).click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('link', { name: 'Forgot password?' })).toHaveAttribute(
      'href',
      '/forgot-password',
    );

    const tile = page.locator('.au-tile', { hasText: 'Citations' });
    const before = await tile.boundingBox();
    expect(before).not.toBeNull();
    await page.mouse.move(before!.x + before!.width / 2, before!.y + before!.height / 2);
    await page.mouse.down();
    await page.mouse.move(before!.x - 120, before!.y - 60, { steps: 8 });
    await page.mouse.up();
    await expect.poll(async () => (await tile.boundingBox())?.x ?? 0).toBeLessThan(before!.x - 40);
    await page.getByRole('button', { name: 'Re-stack' }).click();
    await expect
      .poll(async () => Math.round((await tile.boundingBox())?.x ?? 0))
      .toBe(Math.round(before!.x));
  });
  test('requests recovery and submits a fragment token from the reset page', async ({ page }) => {
    await page.route(`${API}/auth/forgot-password`, async (route) => {
      expect((route.request().postDataJSON() as { email: string }).email).toBe(
        'writer@example.test',
      );
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'If an account exists, a reset link will be sent.' }),
      });
    });
    await page.route(`${API}/auth/reset-password`, async (route) => {
      const body = route.request().postDataJSON() as { token: string; password: string };
      expect(body.token).toBe('test-token');
      expect(body.password).toBe('New-Example-1234!');
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ message: 'Password updated.' }),
      });
    });
    await page.goto('/forgot-password');
    await page.getByRole('textbox', { name: 'Work Email' }).fill('writer@example.test');
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByRole('status')).toContainText('If an account exists');
    await page.goto('/reset-password#token=test-token');
    await expect(page).not.toHaveURL(/token=/);
    await page.getByRole('textbox', { name: 'New password' }).fill('New-Example-1234!');
    await page.getByRole('textbox', { name: 'Confirm password' }).fill('New-Example-1234!');
    await page.getByRole('button', { name: 'Update password' }).click();
    await expect(page.getByRole('status')).toContainText('Password updated');
  });
  test('establishes an in-memory session after a successful API response', async ({ page }) => {
    const user = {
      id: '00000000-0000-4000-8000-000000000001',
      email: 'writer@example.test',
      name: 'Ava Writer',
    };
    await page.route(`${API}/auth/login`, async (route) => {
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ accessToken: 'test-access-token', expiresIn: 300, user }),
      });
    });
    await page.route(`${API}/projects`, async (route) => {
      expect(route.request().headers().authorization).toBe('Bearer test-access-token');
      await route.fulfill({ status: 200, contentType: 'application/json', body: '[]' });
    });
    await page.goto('/login');
    await page.getByRole('textbox', { name: 'Work Email' }).fill('writer@example.test');
    await page.getByRole('textbox', { name: 'Password' }).fill('Example-1234!');
    await page.getByRole('button', { name: 'Sign In to Workspace' }).click();
    await expect(page).toHaveURL(/\/projects/);
  });
  test('keeps the form usable on a narrow viewport', async ({ page }) => {
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto('/login');
    await expect(page.getByRole('button', { name: 'Sign In to Workspace' })).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Work Email' })).toBeVisible();
    await expect(page.getByRole('heading', { name: /Everything you need/ })).toBeHidden();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });
});
