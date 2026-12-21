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
        return route.fulfill({
          json: {
            data: [],
            counts: { all: 0, unread: 0, new_requests: 0, unanswered: 0 },
            meta: { page: 1, has_more: false },
          },
        });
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
    await page.getByRole('button', { name: /New Requests/ }).click();
    await expect(page.getByText('No new requests.')).toBeVisible();
    expect(await page.locator('.filters').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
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

for (const width of [390, 820, 1440]) {
  test('private Inbox notification and REST refresh at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    const realtime = {
      account_id: 1,
      channel: 'instagram.inbox.1.active',
      key: 'local',
      host: 'localhost',
      port: 8080,
      tls: false,
      lifetime_seconds: 1200,
    };
    const meta = { page: 1, has_more: false };
    const row = {
      id: 2,
      contact: { id: 2, name: 'Aurelis test', avatar_available: false },
      unread_count: 0,
      activity_at: '2026-01-02T10:00:00Z',
      last_message: null,
    };
    const message = {
      id: 4,
      direction: 'incoming',
      body: 'Incoming example',
      sent_at: row.activity_at,
      attachments: [],
    };
    let received = false;
    let syncs = 0;
    await page.routeWebSocket('ws://localhost:8080/app/**', (socket) => {
      socket.send(
        JSON.stringify({
          event: 'pusher:connection_established',
          data: JSON.stringify({ socket_id: '11.22', activity_timeout: 60 }),
        }),
      );
      socket.onMessage((raw) => {
        const packet = JSON.parse(raw.toString());
        if (packet.event !== 'pusher:subscribe') return;
        const channel = packet.data.channel;
        expect(channel).toBe('private-' + realtime.channel);
        socket.send(JSON.stringify({ channel, event: 'pusher_internal:subscription_succeeded', data: '{}' }));
        received = true;
        const update = JSON.stringify({
          channel,
          event: 'inbox.changed',
          data: JSON.stringify({ account_id: 1, type: 'message', event_id: 'abc', conversation_id: 2, message_id: 4 }),
        });
        socket.send(update);
        socket.send(update);
      });
    });
    await page.route('**/api/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/auth/me'))
        return route.fulfill({ json: { data: { id: 1, name: 'Admin', role: 'administrator' } } });
      if (path.endsWith('/broadcasting/auth')) return route.fulfill({ json: { auth: 'local:mock' } });
      if (path.endsWith('/sync-status')) return route.fulfill({ json: { data: { state: 'idle' } } });
      if (path.endsWith('/conversations')) return route.fulfill({ json: { data: [row], meta, realtime } });
      if (path.endsWith('/conversations/2')) return route.fulfill({ json: { data: row } });
      if (path.endsWith('/sync')) syncs++;
      return route.fulfill({ json: { data: received ? [message] : [], meta } });
    });
    await page.goto('/home/instagram/inbox?thread=2&details=0');
    await expect(page.locator('app-inbox .top i')).toHaveText('Live');
    await expect(page.locator('article.incoming, article[aria-label=incoming]')).toHaveCount(1);
    expect(await page.locator('app-inbox .top').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
    expect(syncs).toBe(0);
  });
}
