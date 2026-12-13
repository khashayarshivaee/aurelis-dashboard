import { test, expect } from '@playwright/test';

for (const width of [390, 820, 1440]) {
  test('analytics charts and table at ' + width, async ({ page }) => {
    await page.setViewportSize({ width, height: 844 });
    await page.route('**/api/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      const period = { range: ['2026-01-01', '2026-01-30'], values: { views: 120, reach: 60 }, observed: {} };
      const series = Array.from({ length: 30 }, (_, i) => ({
        date: '2026-01-' + String(i + 1).padStart(2, '0'),
        views: i,
        reach: i,
        followers: null,
        total_interactions: i,
        follows: null,
        unfollows: null,
      }));
      if (path.endsWith('/auth/me')) return route.fulfill({ json: { data: { name: 'Example', role: 'staff' } } });
      if (path.endsWith('/overview'))
        return route.fulfill({
          json: { data: { username: 'studio', current: period, prior: period, series, followers: null } },
        });
      if (path.endsWith('/content')) return route.fulfill({ json: { formats: [], data: [], pages: 1, page: 1 } });
      if (path.endsWith('/audience'))
        return route.fulfill({ json: { data: { country: { day: '2026-01-30', buckets: { AA: 40, BB: 20 } } } } });
      if (path.endsWith('/sync-status'))
        return route.fulfill({ json: { data: { connection: 'connected', state: 'idle' } } });
      return route.fulfill({ json: { data: { username: 'studio', status: 'connected' } } });
    });
    await page.goto('/home/instagram');
    await page.getByRole('button', { name: 'Analytics', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Views and reach' })).toBeVisible();
    const charts = page.locator('app-insight-chart');
    expect(await charts.evaluateAll((all) => all.every((e) => e.scrollWidth <= e.clientWidth + 1))).toBeTruthy();
    const chart = charts.filter({ has: page.getByRole('heading', { name: 'Views and reach' }) });
    await chart.getByText('View values').click();
    await expect(chart.getByRole('table')).toBeVisible();
    await expect(chart.locator('tbody tr')).toHaveCount(30);
    await expect(page.getByRole('button', { name: 'Sync Analytics' })).toHaveCount(0);
  });
}
