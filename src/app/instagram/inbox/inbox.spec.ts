import { provideHttpClient, withInterceptors, withNoXsrfProtection } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import {
  ActivatedRoute,
  Router,
  convertToParamMap,
  provideRouter,
  type ActivatedRouteSnapshot,
  type RouterStateSnapshot,
} from '@angular/router';
import { BehaviorSubject } from 'rxjs';

import { inboxGuard } from '../../auth/auth.guards';
import { AuthService } from '../../auth/auth.service';
import { sessionInterceptor } from '../../auth/session.interceptor';

import { InboxPage } from './inbox.page';
import { inboxRoot, type Conversation } from './inbox.service';

const contact = {
  id: 1,
  name: 'Sara Example',
  username: 'sara',
  synced_at: '2026-01-01T10:00:00Z',
  avatar_available: false,
};
const row: Conversation = {
  id: 1,
  contact,
  activity_at: contact.synced_at,
  synced_at: contact.synced_at,
  unread_count: 2,
  last_message: { id: 3, direction: 'incoming', sent_at: contact.synced_at, preview: 'سلام' },
};
const second = { ...row, id: 2, unread_count: 0, contact: { ...contact, id: 2, name: 'Amira Sample' } };
const message = { id: 3, direction: 'incoming', sent_at: contact.synced_at, body: 'سلام مرحبا 💎', attachments: [] };
const packet = (data: unknown[], page = 1, has_more = false) => ({ data, meta: { page, has_more, per_page: 25 } });
describe('Instagram Inbox', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<InboxPage>;
  let page: InboxPage;
  let root: HTMLElement;
  let query: BehaviorSubject<ReturnType<typeof convertToParamMap>>;
  let role: string;
  const req = (url: string) => http.expectOne(inboxRoot + url);
  async function settle() {
    for (let i = 0; i < 5; i++) await Promise.resolve();
    fixture.detectChanges();
  }
  async function start(rows: Conversation[] = [row, second], more = false) {
    req('conversations?page=1').flush(packet(rows, 1, more));
    req('sync-status').flush({ data: { state: 'idle' } });
    await settle();
  }
  async function open(id = 1, details = false) {
    query.next(convertToParamMap({ thread: id, details: details ? '1' : '0' }));
    req('conversations/' + id).flush({ data: id === 1 ? row : second });
    await settle();
  }
  beforeEach(() => {
    role = 'administrator';
    query = new BehaviorSubject(convertToParamMap({}));
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ActivatedRoute, useValue: { queryParamMap: query } },
        { provide: AuthService, useValue: { user: () => ({ role }) } },
        provideHttpClient(withNoXsrfProtection(), withInterceptors([sessionInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    fixture = TestBed.createComponent(InboxPage);
    http = TestBed.inject(HttpTestingController);
    page = fixture.componentInstance;
    root = fixture.nativeElement;
    fixture.detectChanges();
  });
  afterEach(() => {
    http.verify();
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  it('links directly to Instagram without relying on browser history or the current thread', async () => {
    await start();
    const link = root.querySelector<HTMLAnchorElement>('a[aria-label="Back to Instagram"]')!;
    expect(link.getAttribute('href')).toBe('/home/instagram');
    await open(2);
    req('conversations/2/messages?page=1').flush(packet([]));
    await settle();
    expect(link.getAttribute('href')).toBe('/home/instagram');
    expect(root.querySelector('button[aria-label="Back to conversations"]')).toBeTruthy();
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    link.click();
    expect(navigate.mock.calls[0][0].toString()).toBe('/home/instagram');
  });
  it('requires an administrator even on a deep link', async () => {
    await start();
    const guard = () =>
      TestBed.runInInjectionContext(() => inboxGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot));
    expect(guard()).toBe(true);
    role = 'staff';
    expect(guard()?.toString()).toBe('/home/instagram');
  });
  it('filters unread rows without suggesting a partial total', async () => {
    await start([row, second], true);
    expect(page.state.total()).toBeNull();
    page.state.unread.set(true);
    fixture.detectChanges();
    expect(root.textContent).toContain('Sara Example');
    expect(root.textContent).not.toContain('Amira Sample');
    const more = page.state.load(true);
    req('conversations?page=2').flush(packet([{ ...row, id: 4 }], 2));
    await more;
    expect(page.state.total()).toBe(2);
  });
  it('debounces search and rejects stale list responses', async () => {
    vi.useFakeTimers();
    const old = req('conversations?page=1');
    req('sync-status').flush({ data: { state: 'idle' } });
    page.state.search('Sa');
    page.state.search('Sara');
    vi.advanceTimersByTime(299);
    http.expectNone((r) => r.url.includes('conversations'));
    vi.advanceTimersByTime(1);
    req('conversations?page=1&search=Sara').flush(packet([row]));
    old.flush(packet([second]));
    await settle();
    expect(page.state.rows()).toEqual([row]);
    expect(page.state.total()).toBeNull();
  });
  it('renders empty and sanitized failure states', async () => {
    await start([]);
    expect(root.textContent).toContain('No conversations yet');
    const retry = page.state.load();
    req('conversations?page=1').flush('private error', { status: 503, statusText: 'Unavailable' });
    await retry;
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')).toBeTruthy();
    expect(root.textContent).not.toContain('private error');
  });
  it('uses the participant username or Instagram User when profile consent is unavailable', async () => {
    await start([
      { ...row, contact: { ...contact, name: null } },
      { ...second, contact: { ...second.contact, name: ' ', username: null } },
    ]);
    const contacts = root.querySelectorAll('.row');
    expect(contacts[0].querySelector('strong')?.textContent).toBe('sara');
    expect(contacts[1].querySelector('strong')?.textContent).toBe('Instagram User');
    expect(contacts[1].querySelector('app-inbox-avatar')?.textContent).toContain('IU');
    expect(root.querySelector('.row img')).toBeNull();
  });
  it('falls back to initials if a private avatar expires', async () => {
    await start([{ ...row, contact: { ...contact, avatar_available: true } }]);
    const avatar = root.querySelector<HTMLImageElement>('.row img')!;
    expect(avatar.src).toBe(inboxRoot + 'conversations/1/avatar');
    avatar.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(root.querySelector('.row app-inbox-avatar')?.textContent).toContain('SE');
  });
  it('ignores a stale conversation detail response', async () => {
    await start();
    const first = page.state.select(1);
    const last = page.state.select(2);
    req('conversations/2').flush({ data: second });
    await last;
    req('conversations/1').flush({ data: row });
    await first;
    expect(page.state.selected()?.id).toBe(2);
    http.match(inboxRoot + 'conversations/2/messages?page=1').forEach((r) => r.flush(packet([])));
  });
  it('keeps the active conversation isolated during late requests', async () => {
    await start();
    await open(1, true);
    const stale = ['messages?page=1', 'contact', 'media?page=1'].map((p) => req('conversations/1/' + p));
    await open(2);
    req('conversations/2/messages?page=1').flush(packet([{ ...message, body: 'Second conversation' }]));
    stale[0].flush(packet([{ ...message, body: 'Private first conversation' }]));
    stale[1].flush({ data: contact });
    stale[2].flush(packet([]));
    await settle();
    expect(root.querySelector('app-message-thread')?.textContent).toContain('Second conversation');
    expect(root.textContent).not.toContain('Private first conversation');
  });
  it('paginates bilingual history, displays Dubai time and records local read state only', async () => {
    await start();
    await open();
    req('conversations/1/messages?page=1').flush(packet([message], 1, true));
    await settle();
    await vi.waitFor(() =>
      expect(
        http
          .match((r) => r.url.endsWith('/read'))
          .map((r) => {
            expect(r.request.body).toEqual({ through_id: 3 });
            r.flush({ data: { through_id: 3 } });
            return true;
          }),
      ).toHaveLength(1),
    );
    await settle();
    expect(page.state.rows()[0].unread_count).toBe(0);
    root.querySelector<HTMLButtonElement>('.history .more')!.click();
    req('conversations/1/messages?page=2').flush(
      packet([{ ...message, id: 2, body: 'Thank you\nExample', direction: 'outgoing' }], 2),
    );
    await settle();
    const texts = root.querySelectorAll('article p[dir=auto]');
    expect(texts[0].textContent).toContain('Thank you');
    expect(texts[1].textContent).toContain('سلام مرحبا 💎');
    expect(root.querySelector('article time')?.textContent).toBe('14:00');
    expect(root.querySelector('footer input:disabled')).toBeTruthy();
    expect(root.querySelector('footer button:disabled')).toBeTruthy();
  });
  it('uses initials and authenticated previews with attachment fallbacks', async () => {
    await start();
    await open(2, true);
    const files = ['image', 'video', 'file'].map((kind, i) => ({
      kind,
      id: i + 1,
      message_id: 3,
      preview_available: kind !== 'file',
    }));
    req('conversations/2/contact').flush({ data: second.contact });
    req('conversations/2/media?page=1').flush(packet(files));
    req('conversations/2/messages?page=1').flush(packet([{ ...message, attachments: files }]));
    await settle();
    expect(root.querySelector('app-customer-details app-inbox-avatar')?.textContent).toContain('AS');
    const img = root.querySelector<HTMLImageElement>('article img')!;
    expect(img.src).toBe(inboxRoot + 'conversations/2/attachments/1');
    expect(img.crossOrigin).toBe('use-credentials');
    expect(root.querySelector('article video')).toBeTruthy();
    expect(root.textContent).toMatch(/File\s+attachment/);
    img.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(root.textContent).toContain('Unavailable');
  });
  it('prevents duplicate sync, polls only during a job and refreshes the list', async () => {
    await start();
    vi.useFakeTimers();
    void page.state.check(true);
    void page.state.check(true);
    const sync = req('sync');
    expect(sync.request.method).toBe('POST');
    sync.flush({ data: { state: 'queued' } });
    await settle();
    expect(page.state.syncBusy()).toBe(true);
    vi.advanceTimersByTime(6000);
    req('sync-status').flush({ data: { state: 'success' } });
    await settle();
    req('conversations?page=1').flush(packet([]));
    await settle();
    expect(page.state.syncBusy()).toBe(false);
    expect(page.state.rows()).toHaveLength(0);
  });
  it('observes rate-limit cooldown', async () => {
    await start();
    vi.useFakeTimers();
    void page.state.check(true);
    req('sync').flush({}, { status: 429, statusText: 'Limited' });
    await settle();
    expect(page.state.cooling()).toBe(true);
    vi.advanceTimersByTime(60000);
    expect(page.state.cooling()).toBe(false);
  });
  it('keeps the list mounted across mobile thread and detail navigation', async () => {
    await start();
    const list = root.querySelector('.list')!;
    const navigation = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    root.querySelector<HTMLButtonElement>('.row')!.click();
    expect(navigation).toHaveBeenCalled();
    await open(2);
    req('conversations/2/messages?page=1').flush(packet([]));
    await settle();
    root.querySelector<HTMLButtonElement>('.back')!.click();
    expect(navigation).toHaveBeenCalledTimes(2);
    query.next(convertToParamMap({}));
    await settle();
    expect(root.querySelector('.list')).toBe(list);
    expect(root.querySelector('app-message-thread')).toBeNull();
  });
  it('recovers progress on load, keeps filters and stops polling after partial imports', async () => {
    vi.useFakeTimers();
    req('conversations?page=1').flush(packet([]));
    req('sync-status').flush({ data: { state: 'running', processed: 12, discovered: 50, skipped: 2 } });
    await settle();
    expect(root.textContent).toContain('12 processed · 50 discovered · 2 unchanged');
    expect(root.querySelector<HTMLButtonElement>('[aria-label="Sync inbox"]')!.disabled).toBe(true);
    page.state.unread.set(true);
    page.state.search('studio');
    vi.advanceTimersByTime(300);
    req('conversations?page=1&search=studio').flush(packet([]));
    await settle();
    vi.advanceTimersByTime(5700);
    req('sync-status').flush({ data: { state: 'partial', processed: 49, discovered: 50, failed: 1 } });
    await settle();
    req('conversations?page=1&search=studio').flush(packet([row]));
    await settle();
    expect(page.state.unread()).toBe(true);
    expect(page.state.visible()).toHaveLength(1);
    expect(root.textContent).toContain('1 failed');
    vi.advanceTimersByTime(12000);
    http.expectNone(inboxRoot + 'sync-status');
  });
  it('keeps Sync disabled through a transient status failure and resumes polling', async () => {
    vi.useFakeTimers();
    req('conversations?page=1').flush(packet([]));
    req('sync-status').flush({ data: { state: 'running', processed: 1, discovered: 10 } });
    await settle();
    vi.advanceTimersByTime(6000);
    req('sync-status').flush({}, { status: 503, statusText: 'Unavailable' });
    await settle();
    expect(page.state.syncBusy()).toBe(true);
    vi.advanceTimersByTime(6000);
    req('sync-status').flush({ data: { state: 'permission_denied' } });
    await settle();
    expect(page.state.syncBusy()).toBe(false);
    expect(page.state.progress()).toContain('Settings');
  });
  it('scopes a customer details sync to the selected local conversation', async () => {
    await start();
    await open(2, true);
    req('conversations/2/messages?page=1').flush(packet([]));
    req('conversations/2/contact').flush({ data: second.contact });
    req('conversations/2/media?page=1').flush(packet([]));
    await settle();
    const button = Array.from(root.querySelectorAll('app-customer-details button')).find(
      (b) => b.textContent?.trim() === 'Sync conversation',
    ) as HTMLButtonElement;
    button.click();
    const request = req('sync');
    expect(request.request.body).toEqual({ conversation_id: 2 });
    request.flush({ data: { state: 'queued', mode: 'individual' } });
    await settle();
    expect(button.disabled).toBe(true);
    expect(page.state.active()).toBe(2);
  });
});
