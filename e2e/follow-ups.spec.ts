import { expect, test, type Page, type WebSocketRoute } from '@playwright/test';

const root = '/api/v1/crm/';
const channel = 'private-crm.reminders.5';
const lead = {
  id: 7,
  title: 'Pearl earrings',
  customer: { id: 2, display_name: 'Amira Hassan' },
  assignee: { id: 5, display_name: 'Test Admin' },
  status: 'qualified',
  follow_up_revision: 2,
  next_follow_up_at: '2026-03-01T10:00:00Z',
  lead_source: 'manual',
  priority: 'normal',
  estimated_value: null,
  archived_at: null,
};
const reminder = {
  id: 3,
  crm_lead_id: 7,
  revision: 2,
  due_at: lead.next_follow_up_at,
  created_at: lead.next_follow_up_at,
  invalidated_at: null,
  read_at: null,
};
const packet = (data: unknown[], page = 1, total = data.length) => ({ data, meta: { page, total, per_page: 12 } });

async function mock(page: Page, role = 'administrator', live = false) {
  const calls: string[] = [];
  let unread = 1;
  let revision = 2;
  let conflict = true;
  const sockets: WebSocketRoute[] = [];
  const subscriptions: string[] = [];
  await page.routeWebSocket(/^wss:\/\/ws\.example\.test(?::443)?\/app\//, (socket) => {
    sockets.push(socket);
    socket.onMessage((raw) => {
      const message = JSON.parse(String(raw));
      if (message.event === 'pusher:subscribe') {
        expect(message.data.channel).toBe(channel);
        subscriptions.push(message.data.channel);
        socket.send(JSON.stringify({ event: 'pusher_internal:subscription_succeeded', channel, data: '{}' }));
      }
    });
    socket.send(
      JSON.stringify({
        event: 'pusher:connection_established',
        data: JSON.stringify({ socket_id: '12.34', activity_timeout: 120 }),
      }),
    );
  });
  await page.route('**/api/**', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.pathname.endsWith('/auth/me'))
      return route.fulfill({ json: { data: { id: 5, name: 'Test Admin', role } } });
    if (!url.pathname.startsWith(root)) return route.abort();
    const path = url.pathname.slice(root.length);
    calls.push(path);
    if (path === 'reminders/realtime')
      return route.fulfill({
        json: {
          data: live
            ? {
                key: 'test',
                host: 'ws.example.test',
                port: 443,
                tls: true,
                channel: channel.slice(8),
                lifetime_seconds: 120,
              }
            : null,
        },
      });
    if (path === 'reminders/broadcasting/auth') {
      expect(req.postDataJSON()).toEqual({ channel_name: channel, socket_id: '12.34' });
      return route.fulfill({ json: { auth: 'test:signature' } });
    }
    if (path === 'reminders/unread-count') return route.fulfill({ json: { data: { unread } } });
    if (path === 'reminders')
      return route.fulfill({
        json: packet([
          { ...reminder, read_at: unread ? null : lead.next_follow_up_at },
          { ...reminder, id: 4, invalidated_at: lead.next_follow_up_at },
        ]),
      });
    if (path === 'reminders/3/read' || path === 'reminders/read') {
      unread = 0;
      return route.fulfill({ json: { data: { unread } } });
    }
    if (path === 'leads/assignees') return route.fulfill({ json: packet([lead.assignee]) });
    if (path === 'follow-ups/counters')
      return route.fulfill({ json: { data: { today: 13, overdue: 0, upcoming: 0, completed: 1 } } });
    if (path === 'follow-ups') {
      const completed = url.searchParams.get('view') === 'completed';
      const history = {
        id: 1,
        crm_lead_id: 7,
        administrator_id: 5,
        action: 'completed',
        created_at: lead.next_follow_up_at,
        previous_schedule: lead.next_follow_up_at,
      };
      return route.fulfill({
        json: completed ? packet([history]) : packet([lead], Number(url.searchParams.get('page')), 13),
      });
    }
    if (path === 'leads/7') return route.fulfill({ json: { data: { ...lead, follow_up_revision: revision } } });
    if (path === 'leads/7/follow-ups/complete') {
      expect(req.postDataJSON().expected_revision).toBe(revision);
      revision++;
      if (conflict) {
        conflict = false;
        return route.fulfill({ status: 409, json: {} });
      }
      return route.fulfill({ json: { data: { id: 7, follow_up_revision: revision, next_follow_up_at: null } } });
    }
    return route.abort();
  });
  return { calls, sockets, subscriptions };
}

for (const width of [390, 820, 1440]) {
  test('Follow-up directory and notifications at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const { calls } = await mock(page);
    await page.goto('/home/crm/follow-ups');
    await expect(page.getByRole('button', { name: /Today 13/ })).toBeVisible();
    await expect(page.getByRole('button', { name: /Pearl earrings/ })).toContainText('14:00');
    expect(await page.locator('app-follow-ups').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
    await page.getByRole('button', { name: 'Next' }).click();
    await expect(page.getByText('Page 2')).toBeVisible();
    await page.getByRole('button', { name: /Completed 1/ }).click();
    await expect(page.getByRole('button', { name: /Lead #7/ })).toBeVisible();
    await page.getByRole('button', { name: /Notifications, 1 unread/ }).click();
    const panel = page.getByRole('dialog', { name: 'Notifications' });
    await expect(panel).toContainText('Invalidated');
    expect(calls).not.toContain('leads/7');
    await panel.getByRole('button', { name: 'Mark reminder 3 as read' }).click();
    await expect(panel).toContainText('0 unread');
    await panel
      .getByRole('button', { name: /Lead #7/ })
      .first()
      .click();
    await expect(page.getByRole('dialog', { name: 'Lead details' })).toContainText('Pearl earrings');
    expect(calls.filter((path) => path === 'leads/7')).toHaveLength(1);
  });
}

test('Staff cannot access follow-ups or notifications', async ({ page }) => {
  const { calls } = await mock(page, 'staff');
  await page.goto('/home/crm/follow-ups');
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.locator('app-notification-center')).toHaveCount(0);
  expect(calls).toEqual([]);
});

test('Complete a follow-up after an authoritative revision refresh', async ({ page }) => {
  await mock(page);
  await page.goto('/home/crm/follow-ups');
  await page.getByRole('button', { name: /Pearl earrings/ }).click();
  const complete = page.getByRole('button', { name: 'Complete follow-up', exact: true });
  await complete.click();
  await page.getByLabel('Private outcome note').fill('Discussed options');
  await complete.click();
  await expect(page.getByRole('alert')).toContainText('Conflict');
  await complete.click();
  await complete.click();
  await expect(page.getByText('Follow-up saved.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Schedule follow-up' })).toBeVisible();
});

test('A duplicated private reminder event triggers one refresh', async ({ page }) => {
  const { calls, sockets, subscriptions } = await mock(page, 'administrator', true);
  await page.goto('/home/crm/follow-ups');
  const count = () => calls.filter((path) => path === 'reminders/unread-count').length;
  await expect.poll(() => subscriptions.length).toBe(1);
  await expect.poll(count).toBeGreaterThanOrEqual(2);
  const initial = count();
  const event = JSON.stringify({
    event: 'reminder.created',
    channel,
    data: JSON.stringify({ reminder_id: 3, lead_id: 7, revision: 2 }),
  });
  sockets[0].send(event);
  sockets[0].send(event);
  await expect.poll(count).toBe(initial + 1);
  expect(sockets).toHaveLength(1);
});
