import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { FollowUpService } from './follow-up.service';
import { leadsUrl } from './lead.service';
import { NotificationCenter } from './notification-center';
import { remindersUrl } from './reminder.service';

describe('Notification center', () => {
  const user = signal<{ id: number; role: string } | null>(null);
  const reminder = {
    id: 1,
    crm_lead_id: 7,
    revision: 3,
    created_at: '2026-03-01T10:00:00Z',
    due_at: '2026-03-01T10:00:00Z',
    read_at: null,
    invalidated_at: null,
  };
  const list = {
    data: [
      reminder,
      { ...reminder, id: 2 },
      { ...reminder, id: 3, invalidated_at: reminder.due_at },
      { ...reminder, id: 4, read_at: reminder.due_at },
    ],
    meta: { page: 1, per_page: 12, total: 13 },
  };
  it('loads history only on opening, marks unread rows and fetches only the selected lead', () => {
    user.set({ id: 5, role: 'administrator' });
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: AuthService, useValue: { user } }],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(NotificationCenter);
    fixture.detectChanges();
    const center = fixture.componentInstance;
    const host: HTMLElement = fixture.nativeElement;
    const modal = center.modal().nativeElement;
    modal.showModal = () => (modal.open = true);
    modal.close = () => (modal.open = false);
    const detail = host.querySelector<HTMLDialogElement>('app-lead-dialog dialog')!;
    detail.showModal = vi.fn();
    detail.close = vi.fn();
    const count = () => http.expectOne(remindersUrl + '/unread-count').flush({ data: { unread: 2 } });
    const load = () => http.expectOne(remindersUrl + '?page=1&per_page=12').flush(list);
    http.expectOne(remindersUrl + '/realtime').flush({ data: null });
    count();
    http.expectNone((r) => r.url === remindersUrl || r.url.startsWith(leadsUrl));
    center.show();
    count();
    load();
    fixture.detectChanges();
    expect(host.textContent).toContain('Invalidated');
    expect(host.textContent).toContain('Read');
    expect(host.textContent).toContain('Unread');
    expect(host.textContent).toContain('14:00');
    center.mark(reminder);
    center.mark(reminder);
    http.expectOne(remindersUrl + '/1/read').flush({ data: { unread: 1 } });
    load();
    center.mark();
    const bulk = http.expectOne(remindersUrl + '/read');
    expect(bulk.request.body).toEqual({ ids: [1, 2] });
    bulk.flush({ data: { unread: 0 } });
    load();
    expect(center.unread()).toBe(0);
    TestBed.inject(FollowUpService).changes.next();
    count();
    load();
    http.expectNone((r) => r.url.startsWith(leadsUrl));
    center.select(reminder);
    http.expectOne(leadsUrl + '/7').flush({ data: { id: 7 } });
    user.set(null);
    fixture.detectChanges();
    expect(center.unread()).toBeNull();
    http.verify();
  });
});
