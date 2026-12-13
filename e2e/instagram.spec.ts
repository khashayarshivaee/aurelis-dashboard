import { expect, test } from '@playwright/test';

for (const width of [390, 820, 1440]) {
  test('content gallery and carousel at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const post = {
      media_id: '123',
      kind: 'carousel',
      caption: 'Studio collection',
      children: [{ media_id: '234' }, { media_id: '345' }],
    };
    await page.route('**/api/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/auth/me'))
        return route.fulfill({ json: { data: { name: 'Example', role: 'administrator' } } });
      if (path.endsWith('/media'))
        return route.fulfill({ json: { data: [post], meta: { current_page: 1, last_page: 1, total: 1 } } });
      if (path.endsWith('/media/123')) return route.fulfill({ json: { data: post } });
      if (path.endsWith('/sync-status'))
        return route.fulfill({ json: { data: { state: 'idle', connection: 'connected', total: 1 } } });
      return route.fulfill({ json: { data: { status: 'connected', username: 'studio' } } });
    });
    await page.goto('/home/instagram');
    await page.getByRole('button', { name: 'Content', exact: true }).click();
    await expect(page.getByText('Studio collection')).toBeVisible();
    const gallery = page.locator('app-content-gallery');
    expect(await gallery.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
    await page.getByText('Studio collection').click();
    const dialog = page.getByRole('dialog', { name: 'Instagram post' });
    await dialog.getByRole('button', { name: 'Next' }).click();
    await expect(dialog.getByText('2 / 2')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
  });
}
