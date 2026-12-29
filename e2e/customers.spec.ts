import { expect, test } from '@playwright/test';

const root = '/api/v1/crm/customers';
const names = [
  'Amira Hassan',
  'Camille Laurent',
  'Daniel Cho',
  'Elena Rossi',
  'Farah Al Mansouri',
  'Leila Rahimi',
  'Maya Nasser',
  'Nina Patel',
];
const sources = [
  'instagram_contact',
  'whatsapp',
  'in_store',
  'telephone',
  'instagram_comment',
  'manual',
  'whatsapp',
  'in_store',
];
const data = names.map((display_name, i) => ({
  id: i + 1,
  display_name,
  creation_source: sources[i],
  created_at: '2026-03-' + (24 - i) + 'T10:00:00Z',
  archived_at: null,
}));
const profile = {
  ...data[0],
  phone: '+971555010123',
  email: 'amira@example.test',
  country: 'AE',
  preferred_language: 'ar',
  sources: [{ source_type: 'instagram_contact', source_id: 41, created_at: '2026-03-24T10:00:00Z' }],
};

for (const width of [1440, 820, 390]) {
  test('Customer directory and detail at ' + width, async ({ page }, info) => {
    await page.setViewportSize({ width, height: width === 820 ? 1180 : 900 });
    await page.route('**/api/**', (route) => {
      const req = route.request();
      const url = new URL(req.url());
      if (url.pathname.endsWith('/auth/me'))
        return route.fulfill({ json: { data: { id: 1, name: 'Test Admin', role: 'administrator' } } });
      if (url.pathname.endsWith('/reminders/realtime')) return route.fulfill({ json: { data: null } });
      if (url.pathname.endsWith('/reminders/unread-count')) return route.fulfill({ json: { data: { unread: 0 } } });
      if (url.pathname === root + '/1') return route.fulfill({ json: { data: profile } });
      if (url.pathname === root || url.pathname === root + '/search') {
        const search = url.pathname.endsWith('/search');
        if (search) {
          expect(req.method()).toBe('POST');
          expect(req.postDataJSON().q).toBe('Amira');
          expect(url.search).toBe('');
        }
        return route.fulfill({
          json: { data: search ? [data[0]] : data, meta: { page: 1, per_page: 12, total: search ? 1 : data.length } },
        });
      }
      return route.abort();
    });
    await page.goto('/home/crm/customers');
    await expect(page.getByRole('heading', { name: 'Customers' })).toBeVisible();
    const list = page.locator('app-customer-list');
    const detail = page.getByRole('region', { name: 'Customer profile' });
    await expect(list.locator('.row')).toHaveCount(data.length);
    if (width === 1440) await expect(detail).toContainText('Instagram Direct');
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: info.outputPath('customers-' + width + '.png') });
    expect(await list.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBeTruthy();
    if (width < 1100) {
      await list.locator('.row').first().click();
      await expect(detail).toContainText('Instagram Direct');
      await expect(list).toBeHidden();
      await page.screenshot({ path: info.outputPath('profile-' + width + '.png') });
      await page.getByRole('button', { name: 'Back to customers' }).click();
    }
    await page.getByLabel('Search customers').fill('Amira');
    await expect(list.locator('.row')).toHaveCount(1);
    expect(page.url()).not.toContain('Amira');
    await list.locator('.row').first().click();
    await expect(detail).toContainText('amira@example.test');
    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await expect(page.getByLabel('Phone')).toHaveValue(profile.phone);
    await page.getByRole('button', { name: 'Close', exact: true }).click();
  });
}

test('Staff cannot open the CRM directory', async ({ page }) => {
  await page.route('**/api/**', (route) => {
    if (route.request().url().endsWith('/auth/me'))
      return route.fulfill({ json: { data: { id: 1, name: 'Staff', role: 'staff' } } });
    return route.abort();
  });
  await page.goto('/home/crm/customers');
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.locator('app-customers')).toHaveCount(0);
});
