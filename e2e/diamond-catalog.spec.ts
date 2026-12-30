import { expect, test, type Page } from '@playwright/test';

const root = '/api/v1/jewellery/diamond-';
const url = '/home/jewellery/diamonds';
async function mock(page: Page, role = 'administrator') {
  const shapes = ['Round', 'Pear', 'Marquise', 'Oval', 'Cushion', 'Emerald'].map((name, i) => ({
    name,
    slug: name.toLowerCase(),
    id: i + 1,
    is_active: true,
    sort_order: i + 1,
    icon_key: null as string | null,
  }));
  const weights = [10, 15, 20, 25, 30, 40, 50, 70, 80, 90, 100].map((carat_hundredths, i) => ({
    id: i + 1,
    carat_hundredths,
    carat: (carat_hundredths / 100).toFixed(2),
    is_active: i !== 1,
    sort_order: i + 1,
  }));
  const links = new Map<number, number[]>();
  const writes: { path: string; method: string; body: unknown }[] = [];
  await page.route('**/api/**', (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const method = request.method();
    const reply = (data: unknown) => route.fulfill({ json: { data } });
    if (path.endsWith('/auth/me')) return reply({ id: 1, name: 'Test Admin', role });
    if (path.endsWith('/reminders/realtime')) return reply(null);
    if (path.endsWith('/reminders/unread-count')) return reply({ unread: 0 });
    if (!path.startsWith(root)) return route.abort();
    const suffix = path.slice(root.length);
    const [resource, id, related] = suffix.split('/');
    const body = method === 'GET' ? null : request.postDataJSON();
    if (body) writes.push({ path: suffix, method, body });
    if (related) {
      if (body) links.set(+id, body.weight_ids);
      return reply(
        weights.map((item) => ({ ...item, combination_active: links.get(+id)?.includes(item.id) ?? item.id <= 11 })),
      );
    }
    const list = resource === 'shapes' ? shapes : weights;
    if (method === 'GET') return reply(list);
    if (method === 'POST') {
      const item = { ...body, id: list.length + 1 };
      if (resource === 'weights') item.carat = (item.carat_hundredths / 100).toFixed(2);
      list.push(item);
      return reply(item);
    }
    return reply(Object.assign(list[+id - 1], body));
  });
  await page.goto(url);
  return writes;
}

for (const width of [390, 820, 1440]) {
  test('catalog geometry, preview and layout at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 950 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    const writes = await mock(page);
    const selector = page.locator('app-shape-selector');
    await expect(selector.locator('svg')).toHaveCount(6);
    const geometry = await selector.locator('svg').evaluateAll((icons) => icons.map((icon) => icon.innerHTML));
    expect(new Set(geometry).size).toBe(6);
    await expect(selector.locator('svg').last().locator('polygon')).toHaveCount(25);
    await selector.getByRole('button', { name: /Pear/ }).click();
    const preview = page.locator('app-diamond-preview');
    await expect(preview.locator('svg')).toHaveAttribute('aria-label', 'pear cut');
    const icon = preview.locator('app-diamond-icon');
    const first = await icon.boundingBox();
    await page.getByRole('button', { name: '1.00 ct', exact: true }).click();
    await expect(preview).toContainText('1.00 ct');
    const last = await icon.boundingBox();
    expect(first!.width / last!.width).toBeCloseTo(Math.cbrt(0.1), 2);
    expect(writes).toHaveLength(0);
    expect(await page.locator('main').evaluate((main) => main.scrollWidth <= main.clientWidth)).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const check = page.getByRole('checkbox', { name: 'Enable 0.10 ct for shape' });
    await check.uncheck();
    expect(writes).toHaveLength(0);
    await page.getByRole('button', { name: 'Save configuration' }).click();
    await expect(page.getByRole('status')).toHaveText('Weight configuration saved.');
    expect(writes).toEqual([
      { path: 'shapes/2/weights', method: 'PUT', body: { weight_ids: [2, 3, 4, 5, 6, 7, 8, 9, 10, 11] } },
    ]);
    await expect(check).not.toBeChecked();
  });
}
test('admin creates a custom shape and exact weight, then deactivates them', async ({ page }) => {
  const writes = await mock(page);
  await page.getByRole('button', { name: 'New shape' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Heart');
  await page.getByLabel('Slug').fill('heart');
  await page.getByRole('button', { name: 'Save shape' }).click();
  await expect(page.locator('app-diamond-preview svg')).toHaveAttribute('aria-label', /Custom shape/);
  await page.getByRole('button', { name: 'New weight' }).click();
  await page.getByLabel('Carat weight (ct)').fill('0.29');
  await page.getByRole('button', { name: 'Save weight' }).click();
  await expect(page.locator('app-diamond-preview')).toContainText('0.29 ct');
  expect(writes[1].body).toEqual({ carat_hundredths: 29, sort_order: 0, is_active: true });
  page.on('dialog', (dialog) => dialog.accept());
  for (const kind of ['shape', 'weight']) {
    await page.getByRole('button', { name: kind === 'shape' ? 'Edit shape' : 'Edit 0.29 ct' }).click();
    if (kind === 'shape') await expect(page.getByLabel('Slug')).toHaveAttribute('readonly', '');
    await page.getByLabel('Active in catalog').uncheck();
    await page.getByRole('button', { name: 'Save ' + kind }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  expect(writes[2].body).toEqual({ name: 'Heart', icon_key: null, is_active: false, sort_order: 0 });
  expect(writes[3].body).toEqual({ carat_hundredths: 29, is_active: false, sort_order: 0 });
});
test('staff cannot open the catalog', async ({ page }) => {
  await mock(page, 'staff');
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.getByRole('link', { name: 'Diamond Catalog' })).toHaveCount(0);
});
