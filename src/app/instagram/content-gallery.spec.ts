import { provideHttpClient, withInterceptors, withNoXsrfProtection } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { apiOrigin, sessionInterceptor } from '../auth/session.interceptor';

import { ContentGalleryComponent } from './content-gallery';

describe('Instagram content', () => {
  const base = apiOrigin + '/api/v1/instagram/media';
  const state = { state: 'idle', connection: 'connected', total: 1, processed: 0, last_synced_at: null };
  const post = {
    media_id: '123',
    kind: 'carousel',
    media_type: 'CAROUSEL_ALBUM',
    caption: '<b>Gold</b>',
    like_count: 0,
    comments_count: null,
    published_at: '2026-03-01T10:00:00Z',
    permalink: 'https://www.instagram.com/p/demo/',
  };
  let fixture: ComponentFixture<ContentGalleryComponent>;
  let gallery: ContentGalleryComponent;
  let http: HttpTestingController;
  let root: HTMLElement;
  beforeEach(() => {
    // jsdom does not implement native dialog activation.
    if (!HTMLDialogElement.prototype.showModal) {
      HTMLDialogElement.prototype.showModal = function () {
        this.open = true;
      };
    }
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withNoXsrfProtection(), withInterceptors([sessionInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(ContentGalleryComponent);
    fixture.componentRef.setInput('admin', true);
    gallery = fixture.componentInstance;
    root = fixture.nativeElement;
    fixture.detectChanges();
  });
  afterEach(() => {
    http.verify();
    document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
  });
  async function load(data: object = state, items: object[] = [post]) {
    http.expectOne(base + '/sync-status').flush({ data });
    await vi.waitFor(() => expect(gallery.status()).toBeTruthy());
    http
      .expectOne(base + '?page=1')
      .flush({ data: items, meta: { current_page: 1, last_page: 2, total: items.length } });
    await vi.waitFor(() => expect(gallery.loading()).toBeFalsy());
    fixture.detectChanges();
  }
  it('shows loading and empty states, restricts staff', async () => {
    expect(root.querySelector('[aria-label="Loading content"]')).toBeTruthy();
    fixture.componentRef.setInput('admin', false);
    await load({ ...state, total: 0 }, []);
    expect(root.textContent).toContain('No posts yet');
    expect(root.textContent).not.toContain('Sync Content');
    await gallery.sync();
  });
  it('handles disconnected accounts without requesting media', async () => {
    http.expectOne(base + '/sync-status').flush({ data: { ...state, connection: 'disconnected' } });
    await vi.waitFor(() => expect(gallery.loading()).toBeFalsy());
    fixture.detectChanges();
    expect(root.textContent).toContain('Connect Instagram');
  });
  it('renders plain captions and unavailable previews, pages and filters on the server', async () => {
    await load();
    expect(root.querySelector('.card b')).toBeNull();
    expect(root.textContent).toContain(post.caption);
    expect(root.textContent).toContain('Preview unavailable');
    const next = gallery.load(2);
    http.expectOne(base + '?page=2').flush({ data: [], meta: { current_page: 2, last_page: 2 } });
    await next;
    gallery.filters.patchValue({ type: 'image', search: 'ring', from: '2026-01-01', to: '2026-03-02', sort: 'oldest' });
    gallery.apply();
    const req = http.expectOne((r) => r.url === base);
    expect(req.request.params.toString()).toBe(
      'search=ring&type=image&from=2026-01-01&to=2026-03-02&sort=oldest&page=1',
    );
    req.flush({ data: [], meta: { current_page: 1, last_page: 1 } });
    await vi.waitFor(() => expect(gallery.loading()).toBeFalsy());
    fixture.detectChanges();
    expect(root.textContent).toContain('No matching posts');
  });
  it('uses the credentialed API preview and never renders a raw CDN source', async () => {
    const thumbnail = '/api/v1/instagram/assets/facebook/123/123/thumbnail/0123456789abcdef';
    await load(state, [
      { ...post, thumbnail_url: thumbnail },
      { ...post, media_id: '234', media_url: 'https://example.invalid/photo' },
    ]);
    const image = root.querySelector('img')!;
    expect(root.querySelectorAll('img')).toHaveLength(1);
    expect(image.src).toBe(apiOrigin + thumbnail);
    expect(image.crossOrigin).toBe('use-credentials');
    expect(image.getAttribute('referrerpolicy')).toBe('origin');
    image.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(root.querySelector('img')).toBeNull();
  });
  it('opens the detail dialog, navigates slides and never autoplays', async () => {
    await load();
    root.querySelector<HTMLButtonElement>('.card')!.click();
    http.expectOne(base + '/123').flush({
      data: {
        ...post,
        children: [
          {
            media_id: '4',
            media_type: 'IMAGE',
            media_url: '/api/v1/instagram/assets/facebook/123/123/children/4/original/0123456789abcdef',
          },
          {
            media_id: '5',
            media_type: 'VIDEO',
            media_url: '/api/v1/instagram/assets/facebook/123/123/children/5/original/0123456789abcdef',
            thumbnail_url: '/api/v1/instagram/assets/facebook/123/123/children/5/thumbnail/0123456789abcdef',
          },
        ],
      },
    });
    await vi.waitFor(() => expect(gallery.selected()).toBeTruthy());
    fixture.detectChanges();
    http.expectOne(apiOrigin + '/api/v1/instagram/analytics/media/123').flush({ data: { metrics: { views: 0 } } });
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(root.textContent).toContain('Lifetime insights');
    });
    expect(root.querySelector('dialog[open]')).toBeTruthy();
    expect(root.querySelector('dialog a')?.getAttribute('href')).toBe(post.permalink);
    expect(root.querySelector<HTMLImageElement>('dialog img')?.src).toBe(
      apiOrigin + '/api/v1/instagram/assets/facebook/123/123/children/4/original/0123456789abcdef',
    );
    expect(root.querySelector<HTMLImageElement>('dialog img')?.crossOrigin).toBe('use-credentials');
    root.querySelector<HTMLButtonElement>('dialog nav button:last-child')!.click();
    fixture.detectChanges();
    const video = root.querySelector('video')!;
    expect(video.src).toBe(
      apiOrigin + '/api/v1/instagram/assets/facebook/123/123/children/5/original/0123456789abcdef',
    );
    expect(video.poster).toBe(
      apiOrigin + '/api/v1/instagram/assets/facebook/123/123/children/5/thumbnail/0123456789abcdef',
    );
    expect(video.crossOrigin).toBe('use-credentials');
    expect(root.querySelector('video')?.autoplay).toBe(false);
    root.querySelector('video')!.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(root.querySelector('dialog')?.textContent).toContain('Preview unavailable');
  });
  it('submits one CSRF protected sync and tracks progress to completion', async () => {
    await load();
    document.cookie = 'XSRF-TOKEN=example; Path=/';
    const second = gallery.load(2);
    http.expectOne(base + '?page=2').flush({ data: [post], meta: { current_page: 2, last_page: 2, total: 13 } });
    await second;
    const start = gallery.sync();
    await gallery.sync();
    http.expectOne(apiOrigin + '/sanctum/csrf-cookie').flush(null);
    await Promise.resolve();
    const req = http.expectOne({ method: 'POST', url: base + '/sync' });
    expect(req.request.headers.get('X-XSRF-TOKEN')).toBe('example');
    expect(req.request.body).toEqual({ mode: 'full' });
    req.flush({ data: { ...state, state: 'queued' } });
    await start;
    expect(gallery.syncing()).toBe(true);
    const pending = gallery.open(gallery.result()!.data[0]);
    const stale = http.expectOne(base + '/123');
    const check = gallery.check();
    http.expectOne(base + '/sync-status').flush({ data: { ...state, state: 'success', processed: 0, total: 0 } });
    await vi.waitFor(() => expect(gallery.syncing()).toBe(false));
    http.expectOne(base + '?page=1').flush({ data: [], meta: { current_page: 1, last_page: 1, total: 0 } });
    stale.flush({ data: post });
    await pending;
    await check;
    fixture.detectChanges();
    expect(root.textContent).toContain('Sync complete');
    expect(gallery.selected()).toBeNull();
    expect(gallery.result()?.meta).toEqual({ current_page: 1, last_page: 1, total: 0 });
    expect(root.querySelector('.card')).toBeNull();
    expect(root.textContent).not.toContain('Next');
  });
  it.each([
    ['failed', 'No changes were saved'],
    ['rate_limited', 'limiting requests'],
    ['expired', 'must reconnect'],
    ['revoked', 'must reconnect'],
  ])('reports %s and keeps saved cards', async (status, message) => {
    await load({ ...state, state: status, connection: ['expired', 'revoked'].includes(status) ? status : 'connected' });
    expect(root.textContent).toContain(message);
    expect(root.querySelector('.card')).toBeTruthy();
  });
  it('sanitizes status errors', async () => {
    http.expectOne(base + '/sync-status').flush({ message: 'private' }, { status: 503, statusText: 'Unavailable' });
    await vi.waitFor(() => expect(gallery.error()).toBeTruthy());
    fixture.detectChanges();
    expect(root.textContent).not.toContain('private');
    expect(root.textContent).toContain('Retry');
  });
});
