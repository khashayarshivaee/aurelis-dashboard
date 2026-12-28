import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { sessionInterceptor } from '../auth/session.interceptor';
import { CustomerService, customersUrl, type Profile } from './customer.service';

describe('Customer API', () => {
  let api: CustomerService;
  let http: HttpTestingController;
  const profile: Profile = {
    display_name: 'Sample',
    email: 'a@example.test',
    phone: null,
    country: null,
    preferred_language: null,
  };
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([sessionInterceptor])), provideHttpClientTesting()],
    });
    api = TestBed.inject(CustomerService);
    http = TestBed.inject(HttpTestingController);
    document.cookie = 'XSRF-TOKEN=testing%3D; Path=/';
  });
  afterEach(() => {
    document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
    http.verify();
  });
  it('uses only pagination and status in GET, with private searches in a JSON POST', () => {
    api.directory('archived', 2, ' ').subscribe();
    http.expectOne(customersUrl + '?status=archived&page=2&per_page=12').flush({ data: [] });
    api.directory('active', 1, ' Sample ').subscribe();
    const search = http.expectOne({ method: 'POST', url: customersUrl + '/search' });
    expect(search.request.body).toEqual({ status: 'active', page: 1, per_page: 12, q: 'Sample' });
    expect(search.request.withCredentials).toBe(true);
    expect(search.request.headers.get('X-XSRF-TOKEN')).toBe('testing=');
    search.flush({ data: [] });
  });
  it('uses the exact customer routes with CSRF on writes', () => {
    api.detail(4).subscribe();
    http.expectOne({ method: 'GET', url: customersUrl + '/4' }).flush({ data: profile });
    api.update(4, profile).subscribe();
    const patch = http.expectOne({ method: 'PATCH', url: customersUrl + '/4' });
    expect(patch.request.body).toEqual(profile);
    expect(patch.request.headers.get('X-XSRF-TOKEN')).toBe('testing=');
    patch.flush({ data: profile });
    for (const archive of [true, false]) {
      api.archive(4, archive).subscribe();
      http
        .expectOne({ method: 'POST', url: customersUrl + '/4/' + (archive ? 'archive' : 'restore') })
        .flush({ data: profile });
    }
    const source = { source_type: 'instagram_comment', source_id: 27 } as const;
    api.link(4, source).subscribe();
    const link = http.expectOne({ method: 'POST', url: customersUrl + '/4/sources' });
    expect(link.request.body).toEqual(source);
    link.flush({ data: profile });
  });
});
