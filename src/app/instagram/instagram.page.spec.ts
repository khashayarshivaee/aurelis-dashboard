import { provideHttpClient, withInterceptors, withNoXsrfProtection } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AuthService, type Account } from '../auth/auth.service';
import { apiOrigin, sessionInterceptor } from '../auth/session.interceptor';

import { InstagramPage } from './instagram.page';

describe('Instagram Manager', () => {
  const status = apiOrigin + '/api/v1/instagram/status';
  const connect = apiOrigin + '/api/v1/instagram/connect';
  const disconnected = {
    status: 'disconnected',
    instagram_user_id: null,
    username: null,
    token_expires_at: null,
    last_synced_at: null,
  };
  const user = signal<Account['role']>('administrator');
  let http: HttpTestingController;
  let fixture: ComponentFixture<InstagramPage>;
  let page: InstagramPage;
  let root: HTMLElement;
  beforeEach(() => {
    user.set('administrator');
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withNoXsrfProtection(), withInterceptors([sessionInterceptor])),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: AuthService, useValue: { user: () => ({ role: user() }) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(InstagramPage);
    root = fixture.nativeElement;
    page = fixture.componentInstance;
    fixture.detectChanges();
  });
  afterEach(() => {
    http.verify();
    document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
  });
  async function load(data: object = disconnected): Promise<void> {
    http.expectOne({ method: 'GET', url: status }).flush({ data });
    await vi.waitFor(() => expect(page.account()).toBeTruthy());
    fixture.detectChanges();
  }
  it('renders the authenticated profile photo and falls back on expiry', async () => {
    const url = '/api/v1/instagram/assets/instagram/123/profile/0123456789abcdef';
    await load({ ...disconnected, status: 'connected', profile_picture_url: url });
    const img = root.querySelector('img')!;
    expect(img.src).toBe(apiOrigin + url);
    expect(img.crossOrigin).toBe('use-credentials');
    img.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(root.querySelector('img')).toBeNull();
    expect(root.querySelector('.mark')).toBeTruthy();
  });
  it('shows disconnected state and disabled future destinations', async () => {
    await load();
    expect(root.textContent).toContain('Not connected');
    expect(root.textContent).toContain('Inbox');
    expect(root.querySelectorAll('nav button:disabled')).toHaveLength(2);
    page.select(true);
    page.provider(false);
    fixture.detectChanges();
    expect(root.querySelector('input[type=password]')).toBeTruthy();
    expect(root.querySelector('input[type=datetime-local]')).toBeNull();
    await page.submit();
    http.expectNone(connect);
  });
  it('restricts staff to read-only status, including expired tokens', async () => {
    user.set('staff');
    await load({ ...disconnected, status: 'expired', username: 'atelier', token_expires_at: '2025-01-02T12:00:00Z' });
    page.select(true);
    fixture.detectChanges();
    expect(root.textContent).toContain('Token expired');
    expect(root.textContent).toContain('@atelier');
    expect(root.textContent).not.toContain('Settings');
    expect(root.textContent).not.toContain('Inbox');
    expect(root.querySelector('form')).toBeNull();
  });
  it.each([201, 422])('sends a CSRF-protected POST and clears secrets on %i', async (code) => {
    await load();
    page.select(true);
    page.provider(false);
    fixture.detectChanges();
    const token = crypto.randomUUID();
    const id = '17841401234567890';
    page.form.patchValue({ instagram_user_id: id, access_token: token });
    const submitted = page.submit();
    expect(page.form.controls.access_token.value).toBe('');
    document.cookie = 'XSRF-TOKEN=encoded%3D; Path=/';
    http.expectOne(apiOrigin + '/sanctum/csrf-cookie').flush(null);
    await Promise.resolve();
    const request = http.expectOne({ method: 'POST', url: connect });
    expect(request.request.headers.get('X-XSRF-TOKEN')).toBe('encoded=');
    expect(request.request.body).toEqual({ instagram_user_id: id, access_token: token });
    if (code === 201) {
      request.flush(
        { data: { ...disconnected, status: 'connected', username: 'atelier', instagram_user_id: id } },
        { status: code, statusText: 'Created' },
      );
    } else {
      request.flush({ message: token }, { status: code, statusText: 'Unprocessable' });
    }
    await submitted;
    fixture.detectChanges();
    expect(root.textContent).not.toContain(token);
    expect(page.form.controls.access_token.value).toBe('');
    expect(root.textContent).toContain(code === 201 ? '@atelier' : 'Check the Instagram user ID');
  });
  it.each([
    ['scoped_id', 'app-scoped ID'],
    ['id_mismatch', 'does not match'],
    ['token_rejected', 'rejected the token'],
    ['token_expired', 'has expired'],
    ['permission_denied', 'denied profile access'],
    ['provider_rejected', 'rejected the profile request'],
  ])('explains %s without reflecting raw messages', async (reason, expected) => {
    await load();
    page.select(true);
    page.provider(false);
    const token = crypto.randomUUID();
    page.form.patchValue({ instagram_user_id: '12345', access_token: token });
    const submitted = page.submit();
    http.expectOne(apiOrigin + '/sanctum/csrf-cookie').flush(null);
    await Promise.resolve();
    http
      .expectOne(connect)
      .flush(
        { reason, message: token, verified_profile: { username: 'atelier', instagram_user_id: '67890' } },
        { status: 422, statusText: 'Unprocessable' },
      );
    await submitted;
    expect(page.error()).toContain(expected);
    expect(page.error()).not.toContain(token);
    if (reason === 'scoped_id' || reason === 'id_mismatch')
      expect(page.error()).toContain('@atelier with user ID 67890');
  });

  it('offers retry on status failure without reflecting server details', async () => {
    http.expectOne(status).flush({ message: 'private details' }, { status: 503, statusText: 'Unavailable' });
    await vi.waitFor(() => expect(page.error()).toBeTruthy());
    fixture.detectChanges();
    expect(root.textContent).toContain('Try again');
    expect(root.textContent).not.toContain('private details');
    void page.load();
    await load();
    expect(root.textContent).toContain('Not connected');
    expect(root.textContent).toContain('Inbox');
  });

  async function post(url: string) {
    http.expectOne(apiOrigin + '/sanctum/csrf-cookie').flush(null);
    await Promise.resolve();
    return http.expectOne({ method: 'POST', url: apiOrigin + '/api/v1/instagram/' + url });
  }

  it('discovers and confirms a specific Page then refreshes with no token in the request', async () => {
    await load();
    page.select(true);
    page.provider(true);
    fixture.detectChanges();
    expect(root.textContent).toContain('Discover accounts');
    const token = crypto.randomUUID();
    page.form.controls.access_token.setValue(token);
    const discovery = page.submit();
    const discover = await post('discover');
    expect(discover.request.body).toEqual({ access_token: token });
    const account = {
      facebook_page_id: '111',
      facebook_page_name: 'Studio',
      instagram_user_id: '222',
      username: 'studio',
    };
    discover.flush({ data: [{ ...account, facebook_page_id: '333', instagram_user_id: '444' }, account] });
    await discovery;
    fixture.detectChanges();
    expect(root.querySelector('#ig-token')).toBeNull();
    expect(page.form.controls.access_token.value).toBe('');
    expect(page.selected()).toBe('');
    const select = root.querySelector<HTMLSelectElement>('#linked')!;
    select.value = '111';
    select.dispatchEvent(new Event('change'));
    const connecting = page.submit();
    const request = await post('connect');
    expect(request.request.body).toEqual({
      access_token: token,
      provider: 'facebook',
      facebook_page_id: '111',
      instagram_user_id: '222',
    });
    const data = {
      ...account,
      provider: 'facebook',
      status: 'connected',
      followers_count: 0,
      follows_count: null,
      media_count: 5,
      biography: 'Jewellery studio',
    };
    request.flush({ data });
    await connecting;
    fixture.detectChanges();
    expect(root.textContent).toContain('Jewellery studio');
    expect(root.textContent).toContain('Unknown');
    expect(root.textContent).not.toContain(token);
    expect(Array.from(root.querySelectorAll('.stats dd'), (e) => e.textContent)).toEqual(['0', '—', '5']);
    const refreshing = page.refresh();
    const sync = await post('refresh');
    expect(sync.request.body).toEqual({});
    sync.flush({ data: { ...data, followers_count: 7 } });
    await refreshing;
    fixture.detectChanges();
    expect(root.querySelector('.stats dd')?.textContent).toBe('7');
  });

  it('clears discovery credentials when no linked accounts exist', async () => {
    await load();
    page.select(true);
    page.provider(true);
    page.form.controls.access_token.setValue(crypto.randomUUID());
    const discovery = page.submit();
    (await post('discover')).flush({ data: [] });
    await discovery;
    expect(page.form.controls.access_token.value).toBe('');
    expect(page.error()).toContain('No linked');
  });

  it('reloads status on revocation and removes Refresh', async () => {
    await load({ ...disconnected, status: 'connected', username: 'studio' });
    const refreshing = page.refresh();
    (await post('refresh')).flush({ reason: 'token_rejected' }, { status: 422, statusText: 'Unprocessable' });
    await vi.waitFor(() =>
      expect(
        http.match(status).map((r) => r.flush({ data: { ...disconnected, status: 'revoked', username: 'studio' } })),
      ).toHaveLength(1),
    );
    await refreshing;
    fixture.detectChanges();
    expect(root.textContent).toContain('Reconnect required');
    expect(root.querySelector('.refresh')).toBeNull();
  });
  it('previews feature access before promoting the stored token and confirms disconnect', async () => {
    const account = {
      ...disconnected,
      provider: 'facebook',
      status: 'revoked',
      username: 'studio',
      instagram_user_id: '111',
      epoch: 0,
      can_promote: true,
    };
    await load(account);
    page.select(true);
    fixture.detectChanges();
    expect(root.textContent).toContain('Use existing Unified Login connection');
    expect(root.querySelector('input[type=password]')).toBeNull();
    const preview = page.manage('preview');
    const req = await post('connection/promotion');
    expect(req.request.body).toEqual({ epoch: 0 });
    const capabilities = {
      analytics: 'missing_permission',
      publishing: 'granted',
      inbox: 'available',
      webhooks: 'not_configured',
    };
    req.flush({ data: { confirmation: 'proof', capabilities, username: 'studio' } });
    await preview;
    fixture.detectChanges();
    expect(root.textContent).toContain('Missing permission');
    expect(root.textContent).toContain('Permission granted');
    expect(root.textContent).toContain('Confirm switch');
    const promote = page.manage('promotion');
    const confirm = await post('connection/promotion');
    expect(confirm.request.body).toEqual({ epoch: 0, confirmed: true, confirmation: 'proof' });
    confirm.flush({
      data: { ...account, method: 'unified', status: 'connected', can_promote: false, epoch: 1, capabilities },
    });
    await promote;
    fixture.detectChanges();
    expect(root.textContent).not.toContain('Use existing Unified Login connection');
    page.edit(true);
    fixture.detectChanges();
    expect(root.querySelectorAll('input[type=password]')).toHaveLength(1);
    page.form.controls.access_token.setValue(crypto.randomUUID());
    page.edit(false);
    expect(page.form.controls.access_token.value).toBe('');
    const dialog = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    await page.manage('disconnect');
    const disconnect = page.manage('disconnect');
    const remove = await post('connection/disconnect');
    expect(remove.request.body).toEqual({ epoch: 1, confirmed: true });
    remove.flush({ data: disconnected });
    await disconnect;
    dialog.mockRestore();
  });
  it('defaults to Unified Login and clears the submitted token', async () => {
    await load();
    page.select(true);
    fixture.detectChanges();
    expect(root.textContent).toContain('System User Access Token');
    const token = crypto.randomUUID();
    page.form.patchValue({ instagram_user_id: '11', access_token: token });
    const submit = page.submit();
    expect(page.form.controls.access_token.value).toBe('');
    const req = await post('connection/connect');
    expect(req.request.body).toEqual({ instagram_user_id: '11', access_token: token, epoch: 0 });
    req.flush({ message: token }, { status: 422, statusText: 'Unprocessable' });
    await submit;
    fixture.detectChanges();
    expect(root.textContent).not.toContain(token);
  });
});
