import { expect, test } from '@playwright/test';

for (const [width, height] of [
  [390, 844],
  [820, 1180],
  [1440, 900],
]) {
  test('Comments navigation and public moderation at ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    const meta = { page: 1, has_more: false };
    const root = {
      id: 1,
      username: 'sample',
      text: 'Is this available in rose gold?',
      published_at: '2026-01-02T15:22:00Z',
      unread: true,
      hidden: false,
      like_count: 2,
      replies_count: 1,
      actions: ['hide', 'delete', 'reply'],
      media: {
        id: 5,
        kind: 'image',
        published_at: '2026-01-01T10:00:00Z',
        caption: 'The signature collection',
        comments_count: 2,
        like_count: 6,
      },
    };
    let writes = 0;
    await page.route('**/api/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/auth/me'))
        return route.fulfill({ json: { data: { id: 1, name: 'Test Admin', role: 'administrator' } } });
      if (path.endsWith('/comments'))
        return route.fulfill({
          json: {
            meta,
            data: [root],
            counts: { all: 1, unread: 1, unanswered: 0, replied: 1, hidden: 0 },
            sync: 'idle',
            generation: 'epoch',
            can_manage: true,
          },
        });
      if (path.endsWith('/comments/1'))
        return route.fulfill({
          json: {
            meta,
            data: root,
            replies: [
              { ...root, id: 2, business: true, username: 'atelier', text: 'Yes, it is.', actions: ['delete'] },
            ],
          },
        });
      if (path.endsWith('/comments/1/reply')) {
        writes++;
        return route.fulfill({ json: { data: { status: 'successful' } } });
      }
      return route.abort();
    });
    await page.goto('/home/instagram/comments');
    await expect(page.getByRole('heading', { name: 'Comments' })).toBeVisible();
    const list = page.locator('app-comment-list');
    await expect(list).toBeVisible();
    await list.locator('.row').click();
    await expect(page.locator('.own')).toContainText('Yes, it is.');
    await expect(page.getByLabel('Public reply on Instagram', { exact: false })).toBeVisible();
    expect(await page.locator('app-comments').evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBeTruthy();
    await page.screenshot({ path: info.outputPath('comments-' + width + '.png') });
    if (width < 1250) {
      await page.getByLabel('Associated post').click();
      await expect(page.getByText('The signature collection')).toBeVisible();
      await page.getByLabel('Close post details').click();
    }
    await page.locator('textarea').fill('Thank you 💎');
    await page.getByRole('button', { name: 'Post public reply' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Public reply posted' })).toBeVisible();
    expect(writes).toBe(1);
    if (width === 390) {
      await page.getByLabel('Back to comments').click();
      await expect(list).toBeVisible();
    }
  });
}
