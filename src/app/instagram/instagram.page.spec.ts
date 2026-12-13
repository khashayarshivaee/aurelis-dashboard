import { provideHttpClient, withInterceptors, withNoXsrfProtection } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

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
  it('shows disconnected state and disabled future destinations', async () => {
    await load();
    expect(root.textContent).toContain('Not connected');
    expect(root.querySelectorAll('nav button:disabled')).toHaveLength(3);
    page.select(true);
    fixture.detectChanges();
    expect(root.querySelector('input[type=password]')).toBeTruthy();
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
    expect(root.querySelector('form')).toBeNull();
  });
  it.each([201, 422])('sends a CSRF-protected POST and clears secrets on %i', async (code) => {
    await load();
    page.select(true);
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
    expect(request.request.body).toEqual({ instagram_user_id: id, access_token: token, token_expires_at: null });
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
  it('offers retry on status failure without reflecting server details', async () => {
    http.expectOne(status).flush({ message: 'private details' }, { status: 503, statusText: 'Unavailable' });
    await vi.waitFor(() => expect(page.error()).toBeTruthy());
    fixture.detectChanges();
    expect(root.textContent).toContain('Try again');
    expect(root.textContent).not.toContain('private details');
    void page.load();
    await load();
    expect(root.textContent).toContain('Not connected');
  });
});
