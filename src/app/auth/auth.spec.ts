import {
  HttpClient,
  HttpErrorResponse,
  provideHttpClient,
  withInterceptors,
  withNoXsrfProtection,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, type ActivatedRouteSnapshot, type RouterStateSnapshot } from '@angular/router';

import { authGuard, guestGuard } from './auth.guards';
import { AuthService, errorMessage } from './auth.service';
import { LoginPage } from './login.page';
import { sessionInterceptor, apiOrigin } from './session.interceptor';

describe('Dashboard authentication', () => {
  let requests: HttpTestingController;
  let service: AuthService;
  const base = apiOrigin + '/api/v1/auth/';
  const account = { id: 1, name: 'Test', email: 'team@example.test', role: 'staff' };
  const guard = (fn: typeof authGuard) =>
    TestBed.runInInjectionContext(() => fn({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot));
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(withNoXsrfProtection(), withInterceptors([sessionInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    requests = TestBed.inject(HttpTestingController);
    service = TestBed.inject(AuthService);
  });
  afterEach(() => {
    requests.verify();
    document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
  });
  it('restores a session once for concurrent guards', async () => {
    const home = guard(authGuard);
    const login = guard(guestGuard);
    requests.expectOne(base + 'me').flush({ data: account });
    expect(await home).toBe(true);
    expect(String(await login)).toBe('/home');
    expect(service.user()).toEqual(account);
  });
  it('redirects guests to login', async () => {
    const home = guard(authGuard);
    requests.expectOne(base + 'me').flush({}, { status: 401, statusText: 'Unauthorized' });
    expect(String(await home)).toBe('/login');
  });
  it('bootstraps CSRF before login and logout', async () => {
    const login = service.login({ email: account.email, password: 'example' });
    document.cookie = 'XSRF-TOKEN=first%3D; Path=/';
    requests.expectOne(apiOrigin + '/sanctum/csrf-cookie').flush(null);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const post = requests.expectOne(base + 'login');
    expect(post.request.withCredentials).toBe(true);
    expect(post.request.headers.get('X-XSRF-TOKEN')).toBe('first=');
    post.flush({ data: account });
    await login;
    expect(service.user()).toEqual(account);
    const logout = service.logout();
    document.cookie = 'XSRF-TOKEN=second; Path=/';
    requests.expectOne(apiOrigin + '/sanctum/csrf-cookie').flush(null);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const end = requests.expectOne(base + 'logout');
    expect(end.request.headers.get('X-XSRF-TOKEN')).toBe('second');
    end.flush({});
    await logout;
    expect(service.user()).toBeNull();
  });
  it('strips credentials and CSRF on unrelated destinations', () => {
    const url = 'https://other.invalid/api/test';
    TestBed.inject(HttpClient)
      .post(url, {}, { withCredentials: true, headers: { 'X-XSRF-TOKEN': 'private' } })
      .subscribe();
    const { request } = requests.expectOne(url);
    expect(request.withCredentials).toBe(false);
    expect(request.credentials).toBe('omit');
    expect(request.headers.has('X-XSRF-TOKEN')).toBe(false);
  });
  it('validates email and password before submitting', async () => {
    const page = TestBed.createComponent(LoginPage).componentInstance;
    page.form.setValue({ email: 'invalid', password: '' });
    await page.submit();
    expect(page.fields.email.invalid).toBe(true);
    expect(page.fields.password.invalid).toBe(true);
    expect(page.form.touched).toBe(true);
  });
  it.each([401, 403, 419, 422, 429])('handles HTTP %i', (status) => {
    expect(errorMessage(new HttpErrorResponse({ status }))).not.toEqual(errorMessage(null));
  });
});
