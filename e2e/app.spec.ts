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
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
    await page.reload();
    await page.getByRole('button', { name: 'Sign out' }).click();
    await expect(page.locator('#password')).toHaveValue('');
    await expect(page).toHaveURL(/login$/);
  });
}
