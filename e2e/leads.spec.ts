import { expect, test, type Page } from '@playwright/test';

const root = '/api/v1/crm/leads';
const customer = {
  id: 42,
  display_name: 'Amira Hassan',
  creation_source: 'manual',
  created_at: '2026-03-01',
  archived_at: null,
  sources: [],
};
const assignee = { id: 5, display_name: 'Test Admin' };
const lead = {
  id: 7,
  title: 'Pearl earrings',
  customer,
  assignee,
  priority: 'high',
  lead_source: 'manual',
  estimated_value: '1000.20',
  status: 'new',
  archived_at: null,
  next_follow_up_at: '2020-03-01T10:00:00Z',
  internal_notes: 'Private notes',
};
const stages = ['new', 'contacted', 'qualified', 'quotation', 'negotiation', 'won', 'lost'];

async function mock(page: Page, role = 'administrator') {
  let record = { ...lead, archived_at: null as string | null };
  let conflict = true;
  const requests: string[] = [];
  const writes: unknown[] = [];
  await page.route('**/api/**', (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname;
    const packet = (data: unknown[], total = data.length) => ({ data, meta: { page: 1, per_page: 10, total } });
    if (path.endsWith('/auth/me')) return route.fulfill({ json: { data: { id: 5, name: 'Test Admin', role } } });
    if (path.endsWith('/customers') || path.endsWith('/customers/search'))
      return route.fulfill({ json: packet([customer]) });
    if (path.endsWith('/customers/42')) return route.fulfill({ json: { data: customer } });
    if (path.endsWith('/reminders/realtime')) return route.fulfill({ json: { data: null } });
    if (path.endsWith('/reminders/unread-count')) return route.fulfill({ json: { data: { unread: 0 } } });
    if (!path.startsWith(root)) return route.abort();
    requests.push(path);
    if (path === root + '/pipeline')
      return route.fulfill({
        json: {
          data: {
            stages: Object.fromEntries(
              stages.map((status) => [status, { count: status === record.status ? 1 : 0, estimated_value: '1000.20' }]),
            ),
            open_estimated_value: '1000.20',
            won_estimated_value: '0.00',
          },
        },
      });
    if (path === root + '/assignees') return route.fulfill({ json: packet([assignee]) });
    if (path === root + '/7/history')
      return route.fulfill({
        json: packet([
          {
            id: 1,
            previous_status: null,
            new_status: 'new',
            administrator_id: 5,
            created_at: '2026-03-01',
            reason: 'Initial entry',
          },
        ]),
      });
    if (path === root + '/7' && req.method() === 'GET') return route.fulfill({ json: { data: record } });
    if (path === root + '/search' || (path === root && req.method() === 'GET')) {
      const filters = req.method() === 'POST' ? req.postDataJSON() : Object.fromEntries(url.searchParams);
      if (path.endsWith('/search')) {
        expect(url.search).toBe('');
        expect(filters.q).toBe('Pearl');
      }
      const match = filters.status === record.status && (filters.archive === 'archived') === !!record.archived_at;
      return route.fulfill({ json: packet(match ? [record] : []) });
    }
    const body = req.postDataJSON();
    writes.push(body);
    if (path.endsWith('/stage') && conflict) {
      conflict = false;
      record.status = 'contacted';
      return route.fulfill({ status: 409, json: {} });
    }
    if (path.endsWith('/stage') || path.endsWith('/reopen')) record.status = body.status;
    if (path.endsWith('/archive')) record.archived_at = '2026-03-01';
    if (path.endsWith('/restore')) record.archived_at = null;
    return route.fulfill({ json: { data: record } });
  });
  return { requests, writes };
}

for (const width of [390, 820, 1440]) {
  test('Responsive pipeline at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await mock(page);
    await page.goto('/home/crm/leads');
    const card = page.getByRole('button', { name: /Pearl earrings/ });
    await expect(card).toContainText('Overdue');
    await expect(page.locator('app-lead-column')).toHaveCount(width === 1440 ? 7 : 1);
    expect(await page.locator('app-leads').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
    await page.getByLabel('Search leads').fill('Pearl');
    await expect(page.getByText('Search matches').first()).toBeVisible();
    await expect(page.getByText('Open estimate')).toHaveCount(0);
    await card.click();
    await expect(page.getByText('Private notes')).toBeVisible();
    await page.getByRole('button', { name: 'Stage history' }).click();
    await expect(page.getByText('Initial entry')).toBeVisible();
  });
}

test('Staff cannot access the pipeline', async ({ page }) => {
  const { requests } = await mock(page, 'staff');
  await page.goto('/home/crm/leads');
  await expect(page).toHaveURL(/\/home$/);
  expect(requests).toEqual([]);
});

test('Explicit creation through customer selection and customer profile', async ({ page }) => {
  const { writes } = await mock(page);
  await page.goto('/home/crm/leads');
  await page.getByRole('button', { name: 'Create Lead' }).click();
  await page.getByRole('button', { name: 'Select customer' }).click();
  await page.getByLabel('Search customers').fill('Amira');
  await page.getByRole('button', { name: /Amira Hassan Manual/ }).click();
  await page.getByLabel('Lead title').fill('Pearl earrings');
  await page.getByLabel('Assigned administrator').selectOption('5');
  await page.getByLabel('Estimated value (AED)').fill('1000.20');
  await page.getByRole('dialog').getByRole('button', { name: 'Create lead' }).click();
  await expect(page.getByText('Lead saved.')).toBeVisible();
  expect(writes[0]).toMatchObject({ crm_customer_id: 42, assigned_to: 5, estimated_value: '1000.20' });
  await page.goto('/home/crm/customers');
  await page.locator('app-customer-list .row').first().click();
  await page.getByRole('button', { name: 'Create Lead' }).click();
  await expect(page.getByRole('dialog')).toContainText('Amira Hassan');
  expect(writes).toHaveLength(1);
});

test('Conflict, lost reason, reopening and archive controls', async ({ page }) => {
  const { writes } = await mock(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/home/crm/leads');
  const button = (name: string) => page.getByRole('button', { name, exact: true });
  const card = page.getByRole('button', { name: /Pearl earrings/ });
  await card.click();
  await button('Change stage').click();
  await page.getByLabel('Destination stage').selectOption('qualified');
  await button('Move lead').click();
  await expect(page.getByRole('dialog')).toContainText('Conflict');
  await button('Change stage').click();
  await page.getByLabel('Destination stage').selectOption('lost');
  await expect(button('Confirm Lost')).toBeDisabled();
  await page.getByLabel('Lost reason').fill('Customer declined');
  await button('Confirm Lost').click();
  await card.click();
  await expect(button('Edit')).toHaveCount(0);
  await button('Reopen lead').click();
  await button('Confirm reopen').click();
  await card.click();
  await button('Archive').click();
  await button('Confirm archive').click();
  await page.getByLabel('Archive state').selectOption('archived');
  await card.click();
  await button('Restore').click();
  await button('Confirm restore').click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(writes[1]).toMatchObject({ status: 'lost', expected_status: 'contacted', reason: 'Customer declined' });
  expect(writes[2]).toMatchObject({ status: 'new', expected_status: 'lost' });
});

test('Native drag events preserve the lead ID', async ({ page }) => {
  const { requests } = await mock(page);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/home/crm/leads');

  const card = page.getByRole('button', { name: /Pearl earrings/ });
  const target = page.locator('app-lead-column section[aria-label="Qualified"]');
  const dataTransfer = await page.evaluateHandle(() => new DataTransfer());

  await card.dispatchEvent('dragstart', { dataTransfer });
  await card.dispatchEvent('drag', { dataTransfer });
  await target.dispatchEvent('dragover', { dataTransfer });
  await target.dispatchEvent('drop', { dataTransfer });

  await expect(page.getByRole('dialog')).toContainText('Change stage');
  expect(requests).toContain(root + '/7');
  expect(requests).not.toContain(root + '/undefined');
});
