import { expect, test } from '@playwright/test';

for (const width of [390, 820, 1440]) {
  test('Inbox settings and sync status at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.route('**/api/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/auth/me'))
        return route.fulfill({ json: { data: { name: 'Example', role: 'administrator' } } });
      if (path.endsWith('/sync-status'))
        return route.fulfill({ json: { data: { state: 'running', processed: 12, discovered: 50, skipped: 2 } } });
      if (path.endsWith('/conversations'))
        return route.fulfill({ json: { data: [], meta: { page: 1, has_more: false } } });
      return route.fulfill({
        json: {
          data: {
            status: 'connected',
            username: 'studio',
            provider: 'facebook',
            method: 'unified',
            instagram_user_id: '11',
            capabilities: { analytics: 'missing_permission' },
            epoch: 0,
          },
        },
      });
    });
    await page.goto('/home/instagram/inbox');
    await expect(page.getByRole('button', { name: 'Sync inbox' })).toBeDisabled();
    await expect(page.getByText(/12 processed/)).toBeVisible();
    await expect(
      page.locator('app-inbox .top').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).resolves.toBeTruthy();
    await page.getByRole('link', { name: 'Back to Instagram' }).click();
    await page.locator('app-instagram nav').getByRole('button', { name: 'Settings' }).click();
    const settings = page.locator('app-instagram .panel');
    await settings.getByRole('button', { name: 'Replace Token' }).click();
    await expect(settings.locator('input[type=password]')).toHaveAttribute('type', 'password');
    expect(await settings.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
    await settings.getByRole('button', { name: 'Cancel' }).click();
    await expect(settings.locator('input[type=password]')).toHaveCount(0);
  });
}
