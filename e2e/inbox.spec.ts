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

for (const width of [390, 1440]) {
  test('Inbox replies at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const contact = { id: 1, name: 'Customer', avatar_available: false };
    const row = { id: 2, contact, activity_at: '2026-03-01T10:00:00Z', unread_count: 0, last_message: null };
    const meta = { page: 1, has_more: false };
    let sent = 0;
    await page.route('**/api/**', (route) => {
      const req = route.request();
      const path = new URL(req.url()).pathname;
      if (path.endsWith('/auth/me'))
        return route.fulfill({ json: { data: { id: 5, name: 'Example', role: 'administrator' } } });
      if (path.endsWith('/sync-status')) return route.fulfill({ json: { data: { state: 'idle' } } });
      if (path.endsWith('/conversations')) return route.fulfill({ json: { data: [row], meta } });
      if (path.endsWith('/conversations/2')) return route.fulfill({ json: { data: row } });
      if (path.endsWith('/contact')) return route.fulfill({ json: { data: contact } });
      if (path.endsWith('/messages') && req.method() === 'POST') {
        sent++;
        const client_id = req.postData()?.match(/name="client_id"\r?\n\r?\n([a-f0-9-]+)/)?.[1];
        return route.fulfill({
          json: { data: { client_id, status: 'sent', message_id: 7, created_at: '2026-03-01T11:00:00Z' } },
        });
      }
      return route.fulfill({
        json: {
          data: [],
          meta,
          eligibility: {
            generation: 'a'.repeat(64),
            can_reply: true,
            reply_window_expires_at: '2099-01-01T00:00:00Z',
            supported_attachment_types: ['image/jpeg'],
            max_text_length: 1000,
          },
        },
      });
    });
    await page.goto('/home/instagram/inbox?thread=2&details=0');
    const field = page.getByLabel('Write a reply');
    await field.fill('سلام\nExample 💎');
    await page.getByLabel('Send reply').click();
    await expect(page.locator('article.out')).toContainText('Sent');
    await expect(field).toHaveValue('');
    expect(sent).toBe(1);
    if (width === 390) {
      await page.getByLabel('Back to conversations').click();
      await expect(page.locator('.row')).toContainText('Example');
    }
  });
}
