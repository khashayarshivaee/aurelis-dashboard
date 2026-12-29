import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { sessionInterceptor } from '../auth/session.interceptor';
import { customersUrl } from './customer.service';
import { leadsUrl, stageKeys, type Detail } from './lead.service';
import { LeadsPage } from './leads.page';

const customer = {
  id: 42,
  display_name: 'Customer',
  archived_at: null,
  creation_source: 'manual',
  created_at: '2026-03-01',
};
const assignee = { id: 7, display_name: 'Administrator' };
const lead: Detail = {
  id: 8,
  title: 'Pearl earrings',
  status: 'new',
  priority: 'high',
  customer,
  assignee,
  crm_customer_id: 42,
  assigned_to: 7,
  currency: 'AED',
  estimated_value: '2100.50',
  lead_source: 'telephone',
  next_follow_up_at: '2020-03-01T10:00:00Z',
  expected_closing_date: '2027-01-02',
  created_at: '2026-03-01',
  updated_at: '2026-03-01',
  closed_at: null,
  archived_at: null,
  product_interest: 'Pearls',
  internal_notes: 'Private notes',
  lost_reason: null,
  instagram_media_id: null,
  created_by: 7,
  updated_by: 7,
  archived_by: null,
};
const packet = (data: unknown[], total = data.length, page = 1) => ({ data, meta: { page, per_page: 10, total } });
const pipeline = {
  data: {
    open_estimated_value: '2100.50',
    won_estimated_value: '0.00',
    stages: Object.fromEntries(
      stageKeys.map((status) => [status, { count: status === 'new' ? 1 : 0, estimated_value: '0.00' }]),
    ),
  },
};
describe('Sales pipeline', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<LeadsPage>;
  let host: HTMLElement;
  let page: LeadsPage;
  const request = (path: string, method = 'GET') => http.expectOne({ url: leadsUrl + path, method });
  const board = (row: Detail = lead, total = 1) => {
    http.expectOne((r) => r.url === leadsUrl + '/pipeline').flush(pipeline);
    for (const stage of page.columns()) {
      const req = http.expectOne((r) => r.url === leadsUrl && r.params.get('status') === stage);
      expect(req.request.params.get('per_page')).toBe('10');
      req.flush(stage === row.status ? packet([row], total) : packet([]));
    }
    fixture.detectChanges();
  };
  const open = (row: Detail = lead) => {
    host.querySelector<HTMLButtonElement>('.card')!.click();
    request('/8').flush({ data: row });
    fixture.detectChanges();
  };
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(withInterceptors([sessionInterceptor])), provideHttpClientTesting()],
    });
    document.cookie = 'XSRF-TOKEN=testing; Path=/';
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(LeadsPage);
    page = fixture.componentInstance;
    host = fixture.nativeElement;
    fixture.detectChanges();
    const modal = host.querySelector<HTMLDialogElement>('app-lead-dialog dialog')!;
    modal.showModal = vi.fn();
    modal.close = vi.fn();
  });
  afterEach(() => {
    document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
    vi.useRealTimers();
    http.verify();
  });
  it('loads one bounded page per stage, with no person lookups and no private card details', () => {
    board(lead, 11);
    expect(host.querySelectorAll('app-lead-column')).toHaveLength(7);
    expect(host.textContent).toContain('AED 2,100.50');
    expect(host.textContent).toContain('Overdue');
    expect(host.textContent).toContain(assignee.display_name);
    expect(host.textContent).not.toContain('Private notes');
    host.querySelector<HTMLButtonElement>('[aria-label="Next New Lead page"]')!.click();
    request('?archive=active&status=new&page=2&per_page=10').flush(packet([], 11, 2));
    fixture.detectChanges();
    http.expectNone((r) => r.url.includes('/customers') || r.url.endsWith('/assignees'));
  });
  it('uses filtered POST search and hides aggregate estimates during search', () => {
    vi.useFakeTimers();
    board();
    page.filter({
      priority: 'high',
      assigned_to: 7,
      crm_customer_id: 42,
      lead_source: 'telephone',
      overdue: 1,
      status: 'new',
    });
    fixture.detectChanges();
    board();
    page.search('Pearl');
    vi.advanceTimersByTime(300);
    fixture.detectChanges();
    const search = request('/search', 'POST');
    expect(search.request.headers.get('X-XSRF-TOKEN')).toBe('testing');
    expect(search.request.body).toEqual({ ...page.filters(), q: 'Pearl', page: 1, per_page: 10 });
    search.flush(packet([lead]));
    fixture.detectChanges();
    expect(host.textContent).not.toContain('Open estimate');
    expect(host.textContent).toContain('Search matches');
  });
  it('selects a customer, validates fields and reuses a UUID for unchanged retries', () => {
    board();
    const editor = page.editor();
    editor.create();
    editor.go('customer');
    fixture.detectChanges();
    http.expectOne(customersUrl + '?status=active&page=1&per_page=12').flush(packet([customer]));
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-customer-list .row')!.click();
    fixture.detectChanges();
    request('/assignees?page=1&per_page=25').flush(packet([assignee]));
    fixture.detectChanges();
    const select = host.querySelector<HTMLSelectElement>('app-lead-assignee select')!;
    select.value = '7';
    select.dispatchEvent(new Event('change'));
    editor.form.patchValue({ title: 'Ring', estimated_value: '1.234' });
    editor.save();
    http.expectNone(leadsUrl);
    editor.form.patchValue({
      estimated_value: '100.01',
      expected_closing_date: '2027-05-01',
      next_follow_up_at: '2027-05-01T10:30',
      internal_notes: 'Private',
    });
    const attempt = () => {
      editor.save();
      editor.save();
      const req = request('', 'POST');
      expect(req.request.body).toMatchObject({
        crm_customer_id: 42,
        assigned_to: 7,
        estimated_value: '100.01',
        expected_closing_date: '2027-05-01',
        next_follow_up_at: new Date('2027-05-01T10:30').toISOString().replace('.000Z', 'Z'),
        internal_notes: 'Private',
      });
      req.flush({}, { status: 503, statusText: 'Unavailable' });
      return req.request.body.client_id;
    };
    const first = attempt();
    expect(first).toMatch(/^[a-f0-9-]{36}$/);
    expect(attempt()).toBe(first);
    editor.form.patchValue({ title: 'New ring' });
    expect(attempt()).not.toBe(first);
  });
  it('requires a lost reason and reloads the board and detail after a conflict', () => {
    board();
    open();
    const editor = page.editor();
    editor.changeStage('lost');
    editor.move(lead);
    http.expectNone(leadsUrl + '/8/stage');
    editor.reason.set('Customer declined');
    editor.move(lead);
    const change = request('/8/stage', 'POST');
    expect(change.request.body).toEqual({ status: 'lost', expected_status: 'new', reason: 'Customer declined' });
    change.flush({}, { status: 409, statusText: 'Conflict' });
    request('/8').flush({ data: { ...lead, status: 'won' } });
    fixture.detectChanges();
    board({ ...lead, status: 'won' });
    expect(editor.error()).toContain('Conflict');
    expect(host.textContent).toContain('Reopen lead');
    expect(host.querySelector('app-lead-dialog')!.textContent).not.toContain('Edit');
    editor.changeStage('qualified');
    editor.move(editor.detail()!);
    const reopen = request('/8/reopen', 'POST');
    expect(reopen.request.body).toEqual({ status: 'qualified', expected_status: 'won', reason: null });
    reopen.flush({ data: { ...lead, status: 'qualified' } });
    fixture.detectChanges();
    board({ ...lead, status: 'qualified' });
  });
  it('loads private notes and history on demand and confirms archive and restore', () => {
    board();
    open();
    const editor = page.editor();
    expect(host.textContent).toContain('Private notes');
    editor.loadHistory(8, 2);
    request('/8/history?page=2&per_page=10').flush(
      packet(
        [
          {
            id: 1,
            previous_status: null,
            new_status: 'new',
            administrator_id: 7,
            created_at: '2026-03-01',
            reason: 'Initial',
          },
        ],
        11,
        2,
      ),
    );
    fixture.detectChanges();
    expect(host.textContent).toContain('Initial');
    editor.go('archive');
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-lead-dialog .primary')!.click();
    const archived = { ...lead, archived_at: '2026-03-02' };
    request('/8/archive', 'POST').flush({ data: archived });
    fixture.detectChanges();
    board();
    page.filter({ archive: 'archived' });
    fixture.detectChanges();
    board(archived);
    open(archived);
    expect(host.querySelector('app-lead-dialog')!.textContent).not.toContain('Edit');
    editor.go('archive');
    editor.archive(archived);
    request('/8/restore', 'POST').flush({ data: lead });
    fixture.detectChanges();
    board();
  });
  it('edits fields without changing the customer or sending status', () => {
    board();
    open();
    const editor = page.editor();
    editor.edit(lead);
    fixture.detectChanges();
    request('/assignees?page=1&per_page=25').flush(packet([assignee]));
    editor.form.patchValue({ internal_notes: 'Revised' });
    editor.save();
    const update = request('/8', 'PATCH');
    expect(update.request.body.internal_notes).toBe('Revised');
    expect(update.request.body.next_follow_up_at).toBe(lead.next_follow_up_at);
    expect(update.request.body.crm_customer_id).toBeUndefined();
    expect(update.request.body.status).toBeUndefined();
    update.flush({ data: lead });
    fixture.detectChanges();
    board();
  });
});
