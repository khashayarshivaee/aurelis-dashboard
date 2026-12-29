import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { followUpsUrl } from './follow-up.service';
import { FollowUpsPage } from './follow-ups.page';
import { leadsUrl } from './lead.service';

const lead = {
  estimated_value: null,
  lead_source: 'manual',
  priority: 'normal',
  id: 7,
  title: 'Pearl earrings',
  status: 'new',
  follow_up_revision: 2,
  next_follow_up_at: '2026-03-01T10:00:00Z',
  customer: { id: 42, display_name: 'Customer' },
  assignee: { id: 5, display_name: 'Admin' },
  archived_at: null,
};
const completed = {
  id: 2,
  crm_lead_id: 7,
  administrator_id: 5,
  created_at: '2026-03-01T10:00:00Z',
  action: 'completed',
  previous_schedule: lead.next_follow_up_at,
  note: 'Private note',
};
const packet = (data: unknown[], page = 1, total = data.length) => ({ data, meta: { page, total, per_page: 12 } });

describe('Follow-up dashboard', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<FollowUpsPage>;
  let page: FollowUpsPage;
  let host: HTMLElement;
  const counters = () =>
    http
      .expectOne((r) => r.url === followUpsUrl + '/counters')
      .flush({ data: { overdue: 1, today: 13, upcoming: 2, completed: 3 } });
  const directory = (view = 'today', index = 1) =>
    http.expectOne(
      (r) => r.url === followUpsUrl && r.params.get('view') === view && r.params.get('page') === String(index),
    );
  const load = () => {
    counters();
    directory().flush(packet([lead], 1, 13));
    fixture.detectChanges();
  };
  const open = (row = lead) => {
    host.querySelector<HTMLButtonElement>('.row')!.click();
    http.expectOne(leadsUrl + '/7').flush({ data: row });
    fixture.detectChanges();
  };
  const action = (mode: 'schedule' | 'reschedule' | 'complete') => {
    page.editor().followUp(mode);
    fixture.detectChanges();
    return page.editor().followUpEditor()!;
  };
  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(FollowUpsPage);
    page = fixture.componentInstance;
    host = fixture.nativeElement;
    fixture.detectChanges();
    const modal = host.querySelector<HTMLDialogElement>('app-lead-dialog dialog')!;
    modal.showModal = vi.fn();
    modal.close = vi.fn();
    http.expectOne(leadsUrl + '/assignees?page=1&per_page=25').flush(packet([lead.assignee]));
    load();
  });
  afterEach(() => http.verify());
  it('uses Dubai time, applies filters and pages completed history without detail fan-out', () => {
    expect(host.textContent).toContain('14:00');
    expect(host.textContent).toContain('Customer');
    expect(host.textContent).toContain('Admin');
    expect(host.querySelectorAll('.counters button')).toHaveLength(4);
    page.customer.set(lead.customer);
    page.assignee.set(lead.assignee);
    page.leadId.set('7');
    page.apply();
    counters();
    const filtered = directory();
    expect(filtered.request.params.get('crm_customer_id')).toBe('42');
    expect(filtered.request.params.get('assigned_to')).toBe('5');
    expect(filtered.request.params.get('lead_id')).toBe('7');
    filtered.flush(packet([lead], 1, 13));
    fixture.detectChanges();
    host.querySelectorAll<HTMLButtonElement>('footer button')[1].click();
    counters();
    directory('today', 2).flush(packet([lead], 2, 13));
    fixture.detectChanges();
    host.querySelectorAll<HTMLButtonElement>('.counters button')[3].click();
    counters();
    directory('completed').flush(packet([completed]));
    fixture.detectChanges();
    expect(host.textContent).toContain('Lead #7');
    expect(host.textContent).not.toContain('Private note');
    http.expectNone(leadsUrl + '/7');
    open();
  });
  it('uses the current revision, guards duplicate submissions and reuses the UUID on retry', () => {
    open();
    const editor = action('reschedule');
    expect(editor.form.controls.next.value).toBe('2026-03-01T14:00:00');
    editor.form.patchValue({ next: '2026-03-02T00:15', note: 'Private outcome' });
    editor.save();
    editor.save();
    const path = leadsUrl + '/7/follow-ups/reschedule';
    const first = http.expectOne(path);
    expect(first.request.body).toMatchObject({
      expected_revision: 2,
      next_follow_up_at: '2026-03-01T20:15:00Z',
      note: 'Private outcome',
    });
    first.flush({}, { status: 503, statusText: 'Unavailable' });
    editor.save();
    const retry = http.expectOne(path);
    expect(retry.request.body.client_id).toBe(first.request.body.client_id);
    retry.flush({}, { status: 409, statusText: 'Conflict' });
    http.expectOne(leadsUrl + '/7').flush({ data: { ...lead, follow_up_revision: 3 } });
    load();
    expect(page.editor().error()).toContain('Conflict');
    const next = action('complete');
    next.save();
    const completion = http.expectOne(leadsUrl + '/7/follow-ups/complete');
    expect(completion.request.body).toMatchObject({ expected_revision: 3, next_follow_up_at: null });
    completion.flush({ data: { id: 7, follow_up_revision: 4, next_follow_up_at: null } });
    load();
    expect(page.editor().detail()?.next_follow_up_at).toBeNull();
    const schedule = action('schedule');
    schedule.save();
    http.expectNone(leadsUrl + '/7/follow-ups/schedule');
    schedule.form.controls.next.setValue('2026-03-03T11:00');
    schedule.save();
    const request = http.expectOne(leadsUrl + '/7/follow-ups/schedule');
    expect(request.request.body.expected_revision).toBe(4);
    request.flush({ data: { id: 7, follow_up_revision: 5, next_follow_up_at: '2026-03-03T07:00:00Z' } });
    load();
  });
  it('completes and schedules another follow-up in one request and paginates history', () => {
    open();
    const editor = action('complete');
    editor.form.patchValue({ replacement: true, next: '2026-03-03T12:30', note: 'Outcome' });
    editor.save();
    const req = http.expectOne(leadsUrl + '/7/follow-ups/complete');
    expect(req.request.body.next_follow_up_at).toBe('2026-03-03T08:30:00Z');
    req.flush({ data: { id: 7, follow_up_revision: 3, next_follow_up_at: req.request.body.next_follow_up_at } });
    load();
    page.editor().followUp('history');
    fixture.detectChanges();
    http.expectOne(leadsUrl + '/7/follow-ups/history?page=1&per_page=10').flush(packet([completed], 1, 14));
    fixture.detectChanges();
    expect(host.textContent).toContain('Private note');
    host.querySelectorAll<HTMLButtonElement>('app-follow-up-editor footer button')[2].click();
    http.expectOne(leadsUrl + '/7/follow-ups/history?page=2&per_page=10').flush(packet([completed], 2, 14));
  });
});
