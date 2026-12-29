import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { customersUrl } from './customer.service';
import { CustomersPage } from './customers.page';

describe('Customer directory', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<CustomersPage>;
  let host: HTMLElement;
  const summary = {
    id: 42,
    display_name: 'Example',
    created_at: '2026-03-24T11:00:00Z',
    creation_source: 'telephone',
    archived_at: null,
  };
  const page = (status = 'active', index = 1) =>
    http.expectOne(customersUrl + '?status=' + status + '&page=' + index + '&per_page=12');
  const response = { data: [summary], meta: { page: 1, per_page: 12, total: 13 } };
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { user: () => ({ role: 'administrator' }) } },
      ],
    });
    fixture = TestBed.createComponent(CustomersPage);
    host = fixture.nativeElement;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });
  afterEach(() => {
    http.verify();
    vi.useRealTimers();
  });
  it('paginates, cancels outdated searches and recovers from directory errors', () => {
    vi.useFakeTimers();
    page().flush(response);
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('[aria-label="Next page"]')!.click();
    page('active', 2).flush({}, { status: 503, statusText: 'Unavailable' });
    fixture.detectChanges();
    expect(host.querySelector('[role=alert]')).toBeTruthy();
    host.querySelector<HTMLButtonElement>('[role=alert] button')!.click();
    page('active', 2).flush(response);
    fixture.detectChanges();
    const search = host.querySelector<HTMLInputElement>('input[type=search]')!;
    const query = (value: string) => {
      search.value = value;
      search.dispatchEvent(new Event('input'));
      vi.advanceTimersByTime(300);
      return http.expectOne(customersUrl + '/search');
    };
    const first = query('Example');
    const latest = query('Another');
    expect(first.cancelled).toBe(true);
    expect(latest.request.body.q).toBe('Another');
    latest.flush({ data: [], meta: { page: 1, per_page: 12, total: 0 } });
    fixture.detectChanges();
    expect(host.textContent).toContain('No matching customers.');
  });
  it('preselects an active customer for a new lead without creating anything', () => {
    page().flush(response);
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('.row')!.click();
    http.expectOne(customersUrl + '/42').flush({ data: { ...summary, sources: [] } });
    fixture.detectChanges();
    const modal = host.querySelector<HTMLDialogElement>('app-lead-dialog dialog')!;
    modal.showModal = vi.fn();
    host.querySelector<HTMLButtonElement>('.create-lead')!.click();
    fixture.detectChanges();
    http
      .expectOne((r) => r.url.endsWith('/leads/assignees'))
      .flush({ data: [], meta: { page: 1, per_page: 25, total: 0 } });
    expect(modal.textContent).toContain(summary.display_name);
    expect(fixture.componentInstance.lead().customer()?.id).toBe(42);
    http.expectNone((r) => r.method === 'POST');
  });
  it('shows private data only in the profile and confirms archive and restore', () => {
    page().flush(response);
    fixture.detectChanges();
    const open = (archived_at: string | null) => {
      host.querySelector<HTMLButtonElement>('.row')!.click();
      http
        .expectOne(customersUrl + '/42')
        .flush({ data: { ...summary, archived_at, phone: '+971555010123', sources: [] } });
      fixture.detectChanges();
      expect(host.querySelector('app-customer-list')!.textContent).not.toContain('971555');
      expect(host.querySelector('.profile')!.textContent).toContain('971555');
    };
    const confirm = (action: string) => {
      const dialog = host.querySelector<HTMLDialogElement>('.profile > dialog')!;
      dialog.close = vi.fn();
      dialog.showModal = vi.fn();
      host.querySelector<HTMLButtonElement>('.archive')!.click();
      expect(dialog.showModal).toHaveBeenCalled();
      expect(dialog.textContent).toContain('Confirm ' + action);
      dialog.querySelector<HTMLButtonElement>('.primary')!.click();
      const request = http.expectOne(customersUrl + '/42/' + action);
      expect(request.request.method).toBe('POST');
      request.flush({ data: summary });
    };
    open(null);
    confirm('archive');
    page().flush({ ...response, data: [] });
    fixture.detectChanges();
    host.querySelectorAll<HTMLButtonElement>('.filter button')[1].click();
    const archived_at = '2026-03-26T11:00:00Z';
    page('archived').flush({ ...response, data: [{ ...summary, archived_at }] });
    fixture.detectChanges();
    open(archived_at);
    expect(host.querySelector('.profile app-customer-action')).toBeNull();
    expect(host.querySelector('.create-lead')).toBeNull();
    confirm('restore');
    page('archived').flush({ ...response, data: [] });
  });
});
