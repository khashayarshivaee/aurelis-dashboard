import { provideHttpClient, withInterceptors, withNoXsrfProtection } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { apiOrigin, sessionInterceptor } from '../auth/session.interceptor';

import { AnalyticsComponent } from './analytics';

describe('Instagram analytics', () => {
  const base = apiOrigin + '/api/v1/instagram/analytics/';
  const stamp = new Date().toISOString();
  const data = {
    username: 'studio',
    followers: 0,
    snapshot_date: stamp.slice(0, 10),
    current: {
      values: { views: 25, reach: 0, net_growth: null },
      range: ['2026-03-08', '2026-03-14'],
      observed: { views: stamp, reach: stamp },
    },
    prior: {
      values: { views: 20, reach: 0 },
      range: ['2026-03-01', '2026-03-07'],
      observed: { views: stamp, reach: stamp },
    },
    series: [
      {
        date: '2026-03-08',
        views: 3,
        reach: 0,
        total_interactions: null,
        followers: null,
        follows: null,
        unfollows: null,
      },
    ],
  };
  const progress = { state: 'idle', connection: 'connected', permission: 'instagram_manage_insights', unavailable: [] };
  const ranking = { data: [], formats: [], page: 1, pages: 1 };
  let fixture: ComponentFixture<AnalyticsComponent>;
  let page: AnalyticsComponent;
  let root: HTMLElement;
  let http: HttpTestingController;
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withNoXsrfProtection(), withInterceptors([sessionInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(AnalyticsComponent);
    fixture.componentRef.setInput('admin', true);
    page = fixture.componentInstance;
    root = fixture.nativeElement;
    fixture.detectChanges();
  });
  afterEach(() => {
    http.verify();
    document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
  });
  async function load(state = progress, overview: object = data) {
    http.expectOne(base + 'sync-status').flush({ data: state });
    http.expectOne(base + 'overview?days=7').flush({ data: overview });
    http.expectOne(base + 'audience').flush({ data: { age: { day: '2026-03-01', buckets: { '25-34': 4 } } } });
    await vi.waitFor(() => expect(page.overview()).toBeTruthy());
    http.expectOne(base + 'content?sort=views&page=1').flush(ranking);
    await vi.waitFor(() => expect(page.loading()).toBe(false));
    fixture.detectChanges();
  }
  it('renders only authenticated AURELIS thumbnails in the ranking', async () => {
    await load();
    const thumbnail = '/api/v1/instagram/assets/instagram/123/456/thumbnail/0123456789abcdef';
    const request = page.rank('reach');
    http
      .expectOne(base + 'content?sort=reach&page=1')
      .flush({ ...ranking, data: [{ media_id: '456', thumbnail_url: thumbnail, metrics: {} }] });
    await request;
    fixture.detectChanges();
    const image = root.querySelector('article img')!;
    expect(image.getAttribute('src')).toBe(apiOrigin + thumbnail);
    expect(image.getAttribute('crossorigin')).toBe('use-credentials');
  });
  it('compares valid denominators, preserves zero and provides accessible daily values', async () => {
    expect(root.textContent).toContain('Loading analytics');
    await load();
    expect(page.change('views')).toBe(25);
    expect(page.change('reach')).toBeNull();
    expect(page.change('followers')).toBeNull();
    expect(root.textContent).toContain('25% vs previous');
    expect(root.querySelector('table caption')?.textContent).toContain('Views and reach');
    expect(root.querySelectorAll('details table').length).toBeGreaterThan(1);
    expect(root.textContent).toContain('25-34');
    expect(root.textContent).toContain('Insufficient data');
  });
  it('keeps unsynced data empty and restricts staff', async () => {
    fixture.componentRef.setInput('admin', false);
    await load(progress, { ...data, current: { ...data.current, values: {} }, followers: null, series: [] });
    expect(root.textContent).toContain('No account analytics');
    expect(root.textContent).not.toContain('Sync Analytics');
    await page.poll(true);
    http.expectNone(base + 'sync');
  });
  it('rejects invalid custom periods and sorts content separately', async () => {
    await load();
    page.range.setValue({ days: 'custom', from: '2026-02-02', to: '2026-01-01' });
    page.apply();
    expect(page.error()).toContain('1–30');
    const request = page.rank('saved', 2);
    http.expectOne(base + 'content?sort=saved&page=2').flush({ ...ranking, page: 2, pages: 2 });
    await request;
    expect(page.sort()).toBe('saved');
  });
  it('uses the trusted CSRF session for a single background job', async () => {
    await load();
    document.cookie = 'XSRF-TOKEN=example; Path=/';
    const call = page.poll(true);
    await page.poll(true);
    http.expectOne(apiOrigin + '/sanctum/csrf-cookie').flush(null);
    await Promise.resolve();
    const req = http.expectOne({ method: 'POST', url: base + 'sync' });
    expect(req.request.headers.get('X-XSRF-TOKEN')).toBe('example');
    expect(req.request.body).toEqual({ days: '7' });
    req.flush({ data: { ...progress, state: 'queued', processed: 0, total: 10 } });
    await call;
    expect(page.active()).toBe(true);
  });
  it.each([
    ['rate_limited', 'rate limit'],
    ['permission_denied', 'instagram_manage_insights'],
    ['partial', 'Partial sync'],
    ['failed', 'interrupted'],
  ])('reports %s and retains previous metrics', async (state, text) => {
    await load({ ...progress, state });
    expect(root.textContent).toContain(text);
    expect(page.overview()?.current.values['views']).toBe(25);
  });
  it('retains historical analytics when Insights access is missing', async () => {
    const status = { ...progress, access: 'missing_permission', last_synced_at: stamp };
    await load(status);
    expect(root.textContent).toContain('Instagram Insights permission is required');
    expect(page.change('views')).toBe(25);
    expect(root.querySelector<HTMLButtonElement>('header button')!.disabled).toBe(true);
    await page.poll(true);
    http.expectNone(base + 'sync');
  });
});
