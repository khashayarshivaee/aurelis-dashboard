import { expect, test } from '@playwright/test';

for (const width of [390, 820, 1440]) {
  test('session lifecycle at width ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    let signedIn = false;
    const data = { id: 1, name: 'Team member', email: 'team@example.test', role: 'staff' };
    await page.route('**/sanctum/csrf-cookie', (route) =>
      route.fulfill({ status: 204, headers: { 'Set-Cookie': 'XSRF-TOKEN=encoded%3D; Path=/' } }),
    );
    await page.route('**/api/**', async (route) => {
      const request = route.request();
      if (signedIn && request.url().endsWith('/dashboard/overview')) {
        return route.fulfill({
          json: {
            data: {
              current_login_at: '2026-02-01T10:00:00Z',
              previous_login_at: null,
              website: { available: false, visitors: null, traffic: null },
            },
          },
        });
      }
      if (request.method() === 'POST') {
        expect(request.headers()['x-xsrf-token']).toBe('encoded=');
        signedIn = request.url().endsWith('/login');
        return route.fulfill({ json: { data } });
      }
      return route.fulfill({ status: signedIn ? 200 : 401, json: { data } });
    });
    await page.goto('/');
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByText('Enter a valid email address.')).toBeVisible();
    await page.getByLabel('Email address').fill(data.email);
    await page.locator('#password').fill('example');
    await page.getByRole('button', { name: 'Show' }).click();
    await expect(page.locator('#password')).toHaveAttribute('type', 'text');
    await page.getByRole('button', { name: 'Sign in' }).click();
    const welcome = page.getByRole('heading', { name: 'Welcome back, Team member' });
    await expect(welcome).toBeVisible();
    await expect(page.getByText('First recorded login')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Website Traffic' })).toBeVisible();
    await expect(page.getByText('Coming soon')).toHaveCount(3);
    await expect(page.getByRole('link', { name: /Instagram Account connection/ })).toBeVisible();
    if (width < 1024) {
      await page.getByRole('button', { name: 'Open navigation' }).click();
      const drawer = page.getByRole('dialog', { name: 'Navigation' });
      await expect(drawer.getByRole('button', { name: /Jewellery/ })).toBeDisabled();
      await drawer.getByRole('button', { name: 'Close navigation' }).click();
    } else {
      await page.getByRole('button', { name: 'Collapse navigation' }).click();
      await page.getByRole('button', { name: 'Expand navigation' }).click();
    }
    await page.getByRole('button', { name: 'View profile' }).click();
    await expect(page.getByText(data.email)).toBeVisible();
    await page.reload();
    await expect(welcome).toBeVisible();
    await page.getByRole('button', { name: /Profile menu/ }).click();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.locator('#password')).toHaveValue('');
    await expect(page).toHaveURL(/login$/);
    await page.goto('/home');
    await expect(page).toHaveURL(/login$/);
  });
}
