import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import type { ComponentFixture } from '@angular/core/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { apiOrigin } from '../auth/session.interceptor';

import { HomePage } from './home.page';

describe('HomePage', () => {
  let fixture: ComponentFixture<HomePage>;
  let http: HttpTestingController;
  let root: HTMLElement;
  const endpoint = apiOrigin + '/api/v1/dashboard/overview';
  const data = {
    current_login_at: '2026-03-20T13:00:00Z',
    previous_login_at: null,
    website: { available: false, visitors: null, traffic: null },
  };

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(HomePage);
    root = fixture.nativeElement;
    fixture.detectChanges();
  });
  afterEach(() => http.verify());

  it('distinguishes loading, first login and unavailable analytics', () => {
    expect(root.textContent).toContain('Loading…');
    http.expectOne({ method: 'GET', url: endpoint }).flush({ data });
    fixture.detectChanges();
    expect(root.textContent).toContain('First recorded login');
    expect(root.textContent).toContain('Traffic data unavailable');
    expect(root.textContent).toContain('Website Visitors');
    expect(root.querySelector('time')).toBeNull();
  });
  it('displays the previous login in browser local time', () => {
    const previous = '2026-02-01T23:45:00.000000Z';
    http.expectOne(endpoint).flush({ data: { ...data, previous_login_at: previous } });
    fixture.detectChanges();
    const time = root.querySelector('time');
    expect(time?.dateTime).toBe(previous);
    expect(time?.textContent).toBe(
      new Date(previous).toLocaleString('en', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
      }),
    );
  });
  it('retries an API error and handles a session created before tracking', () => {
    http.expectOne(endpoint).flush({}, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Unable to load');
    root.querySelector<HTMLButtonElement>('app-overview-statistics button')?.click();
    http.expectOne(endpoint).flush({ data: { ...data, current_login_at: null } });
    fixture.detectChanges();
    expect(root.textContent).toContain('Login history unavailable');
    expect(root.querySelector('[role=alert]')).toBeNull();
  });
});
