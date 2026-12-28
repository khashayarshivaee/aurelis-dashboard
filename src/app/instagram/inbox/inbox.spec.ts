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
import { customersUrl } from '../../crm/customer.service';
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
  it('uses global counts and moves requests locally without discarding the open draft', async () => {
    await start();
    await compose();
    write('Keep draft');
    const request = { ...second, new_request: true, unanswered: true };
    page.state.selected.set(request);
    const filters = root.querySelectorAll<HTMLButtonElement>('.tabs button');
    expect(filters).toHaveLength(4);
    filters[2].click();
    req('conversations?page=1&filter=new_requests').flush({
      ...packet([request]),
      counts: { all: 100, unread: 7, new_requests: 5, unanswered: 15 },
    });
    await settle();
    expect(filters[0].textContent).toContain('100');
    expect(root.textContent).toContain('New contacts with no recorded business reply.');
    root.querySelector<HTMLButtonElement>('.request button')!.click();
    const accept = req('conversations/2/accept');
    expect(accept.request.method).toBe('POST');
    accept.flush({ data: { ...request, new_request: false } });
    await settle();
    expect(root.textContent).toContain('No new requests.');
    expect(field().value).toBe('Keep draft');
    expect(page.state.selected()?.unanswered).toBe(true);
    filters[3].click();
    req('conversations?page=1&filter=unanswered').flush(null, { status: 500, statusText: 'Unavailable' });
    await settle();
    expect(root.querySelector('.list [role=alert]')).toBeTruthy();
  });
  it('filters unread rows without suggesting a partial total', async () => {
    await start([row, second], true);
    expect(page.state.total()).toBeNull();
    page.state.changeFilter('unread');
    req('conversations?page=1&filter=unread').flush(packet([row], 1, true));
    await settle();
    expect(root.textContent).toContain('Sara Example');
    expect(root.textContent).not.toContain('Amira Sample');
    const more = page.state.load(true);
    req('conversations?page=2&filter=unread').flush({
      ...packet([{ ...row, id: 4 }], 2),
      counts: { all: 98, unread: 2, new_requests: 4, unanswered: 5 },
    });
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
    page.state.filter.set('unread');
    page.state.search('studio');
    vi.advanceTimersByTime(300);
    req('conversations?page=1&search=studio&filter=unread').flush(packet([]));
    await settle();
    vi.advanceTimersByTime(5700);
    req('sync-status').flush({ data: { state: 'partial', processed: 49, discovered: 50, failed: 1 } });
    await settle();
    req('conversations?page=1&search=studio&filter=unread').flush(packet([row]));
    await settle();
    expect(page.state.filter()).toBe('unread');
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
  it('links the local contact rather than the conversation through an explicit customer choice', async () => {
    const conversation = { ...row, contact: { ...contact, id: 74 } };
    await start([conversation]);
    query.next(convertToParamMap({ thread: '1', details: '1' }));
    req('conversations/1').flush({ data: conversation });
    await settle();
    req('conversations/1/messages?page=1').flush(packet([]));
    req('conversations/1/contact').flush({ data: conversation.contact });
    req('conversations/1/media?page=1').flush(packet([]));
    await settle();
    const modal = root.querySelector<HTMLDialogElement>('app-customer-action dialog')!;
    modal.showModal = vi.fn();
    root.querySelector<HTMLButtonElement>('app-customer-action .trigger')!.click();
    fixture.detectChanges();
    modal.querySelectorAll<HTMLButtonElement>('.choice')[1].click();
    fixture.detectChanges();
    const customer = { id: 8, display_name: 'Customer', creation_source: 'manual', created_at: '2026-03-01' };
    http.expectOne(customersUrl + '?status=active&page=1&per_page=12').flush({
      data: [customer],
      meta: { total: 1, page: 1, per_page: 12 },
    });
    fixture.detectChanges();
    modal.querySelector<HTMLButtonElement>('.row')!.click();
    fixture.detectChanges();
    http.expectNone(customersUrl + '/8/sources');
    modal.querySelector<HTMLButtonElement>('.primary')!.click();
    const link = http.expectOne({ method: 'POST', url: customersUrl + '/8/sources' });
    expect(link.request.body).toEqual({ source_type: 'instagram_contact', source_id: 74 });
    link.flush({ data: customer });
    fixture.detectChanges();
    expect(modal.textContent).toContain('Instagram source linked');
  });
  it('scopes a customer details sync to the selected local conversation', async () => {
    await start();
    await open(2, true);
    req('conversations/2/messages?page=1').flush(packet([]));
    req('conversations/2/contact').flush({ data: second.contact });
    req('conversations/2/media?page=1').flush(packet([]));
    await settle();
    expect(root.querySelector('app-customer-details .trigger')?.textContent).toContain('Add to CRM');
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

  const eligibility = {
    generation: 'a'.repeat(64),
    can_reply: true,
    reply_disabled_reason: null,
    reply_window_expires_at: '2099-01-01T10:00:00Z',
    supported_attachment_types: ['image/jpeg', 'image/png', 'video/mp4'],
    max_text_length: 1000,
  };
  const sendButton = () => root.querySelector<HTMLButtonElement>('[aria-label="Send reply"]')!;
  const field = () => root.querySelector<HTMLTextAreaElement>('footer textarea')!;
  async function compose(id = 2, allowed = true) {
    await open(id);
    req('conversations/' + id + '/messages?page=1').flush({
      ...packet([]),
      eligibility: allowed ? eligibility : { ...eligibility, can_reply: false, reply_disabled_reason: 'closed' },
    });
    await settle();
  }
  function write(value: string) {
    field().value = value;
    field().dispatchEvent(new Event('input'));
    fixture.detectChanges();
  }
  function sent() {
    const request = req('conversations/2/messages');
    const body = request.request.body as FormData;
    request.flush({
      data: { client_id: body.get('client_id'), status: 'sent', message_id: 7, created_at: '2026-03-01T12:00:00Z' },
    });
    return body;
  }
  it('keeps a thread open when a successful reply clears both classifications', async () => {
    await start();
    await compose();
    const request = { ...second, new_request: true, unanswered: true };
    page.state.rows.set([request]);
    page.state.selected.set(request);
    page.state.filter.set('new_requests');
    write('Answer');
    sendButton().click();
    sent();
    await settle();
    expect(page.state.visible()).toHaveLength(0);
    expect(page.state.selected()?.unanswered).toBe(false);
    expect(page.state.active()).toBe(2);
  });
  it('refreshes an active request removed by another admin without losing the draft', async () => {
    await start();
    await compose();
    write('Draft');
    const request = { ...second, new_request: true };
    page.state.rows.set([request]);
    page.state.selected.set(request);
    page.state.filter.set('new_requests');
    page.state.invalidate({ type: 'recovery', conversation_id: 9 });
    await new Promise((resolve) => setTimeout(resolve, 230));
    req('conversations?page=1&filter=new_requests').flush({
      ...packet([]),
      counts: { all: 20, unread: 3, new_requests: 0, unanswered: 2 },
    });
    await settle();
    req('conversations/2').flush({ data: { ...second, new_request: false } });
    await settle();
    req('conversations/2/messages?page=1').flush({ ...packet([]), eligibility });
    await settle();
    expect(page.state.visible()).toHaveLength(0);
    expect(page.state.counts()?.new_requests).toBe(0);
    expect(field().value).toBe('Draft');
    expect(page.state.active()).toBe(2);
  });
  it('explains a closed window and disables both controls', async () => {
    await start();
    await compose(2, false);
    expect(field().disabled).toBe(true);
    expect(root.textContent).toContain('Reply window closed');
    expect(sendButton().disabled).toBe(true);
  });
  it('sends multiline Unicode once on desktop Enter, preserving Shift and IME', async () => {
    await start();
    await compose();
    expect(field().disabled).toBe(false);
    write(' ');
    expect(sendButton().disabled).toBe(true);
    write('💎'.repeat(251));
    expect(sendButton().disabled).toBe(true);
    write('سلام\n💎');
    for (const options of [{ shiftKey: true }, { isComposing: true }])
      field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', ...options }));
    http.expectNone(inboxRoot + 'conversations/2/messages');
    field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    sendButton().click();
    fixture.detectChanges();
    expect(root.textContent).toContain('Sending');
    expect(sent().get('text')).toBe('سلام\n💎');
    await settle();
    expect(field().value).toBe('');
    expect(root.querySelectorAll('article.out')).toHaveLength(1);
    expect(root.textContent).toContain('Sent');
    page.state.revision.update((n) => n + 1);
    await settle();
    req('conversations/2/messages?page=1').flush({
      ...packet([{ ...message, direction: 'outgoing', id: 7 }]),
      eligibility,
    });
    await settle();
    expect(root.querySelectorAll('article.out')).toHaveLength(1);
  });
  it('keeps drafts and late send responses in the original conversation', async () => {
    await start();
    await compose(1);
    write('My draft');
    await compose();
    expect(field().value).toBe('');
    write('Another thread');
    sendButton().click();
    await compose(1);
    sent();
    await settle();
    expect(field().value).toBe('My draft');
    expect(root.querySelector('app-message-thread')?.textContent).not.toContain('Another thread');
    expect(page.state.rows()[0].id).toBe(2);
    await compose();
    expect(field().value).toBe('');
    expect(root.querySelector('article.out')?.textContent).toContain('Another thread');
  });
  it('retries only a rejected attempt with its original UUID and preserves ambiguous results', async () => {
    await start();
    await compose();
    write('Test');
    sendButton().click();
    const post = req('conversations/2/messages');
    const key = post.request.body.get('client_id');
    post.flush({ data: { client_id: key, status: 'failed', attempt: 1, reason: 'rejected' } });
    await settle();
    expect(field().value).toBe('Test');
    expect(root.textContent).toContain('Failed');
    root.querySelector<HTMLButtonElement>('article .more')!.click();
    const retry = req('conversations/2/messages');
    expect(retry.request.body.get('retry_attempt')).toBe('1');
    expect(retry.request.body.get('client_id')).toBe(key);
    retry.flush({ data: { client_id: key, status: 'unknown' } });
    await settle();
    expect(root.textContent).toContain('Status unknown');
    expect(root.textContent).not.toContain('Retry reply');
    expect(sendButton().disabled).toBe(true);
  });
  it('previews, removes and sends a file without text', async () => {
    await start();
    await compose();
    const input = root.querySelector<HTMLInputElement>('footer input')!;
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    try {
      Object.defineProperty(input, 'files', { value: [new File(['test'], 'photo.jpg', { type: 'image/jpeg' })] });
      input.dispatchEvent(new Event('change'));
      await settle();
      expect(root.querySelector('img[alt="Attachment preview"]')).toBeTruthy();
      root.querySelector<HTMLButtonElement>('.preview button')!.click();
      await settle();
      expect(revoke).toHaveBeenCalledWith('blob:mock');
      expect(sendButton().disabled).toBe(true);
      input.dispatchEvent(new Event('change'));
      await settle();
      sendButton().click();
      const body = sent();
      expect(body.has('attachment')).toBe(true);
      expect(body.has('text')).toBe(false);
      await settle();
      expect(root.querySelector('.preview')).toBeNull();
    } finally {
      create.mockRestore();
      revoke.mockRestore();
    }
  });
  it('drops drafts on credential generation change', async () => {
    await start();
    await compose();
    write('Private');
    page.state.replies.restore(1, { ...eligibility, generation: 'b'.repeat(64) }, [], []);
    expect(page.state.replies.draft(2).text).toBe('');
  });

  it('clears private text on session expiration', async () => {
    await start();
    await compose();
    write('Private');
    sendButton().click();
    req('conversations/2/messages').flush({}, { status: 401, statusText: 'Unauthorized' });
    await settle();
    expect(field().value).toBe('');
    expect(field().disabled).toBe(true);
  });
  it('treats a lost browser response as unknown until sync confirms its id', async () => {
    await start();
    await compose();
    write('Pending');
    sendButton().click();
    const pending = req('conversations/2/messages');
    const client_id = pending.request.body.get('client_id');
    pending.error(new ProgressEvent('error'));
    await settle();
    expect(root.textContent).toContain('Status unknown');
    expect(sendButton().disabled).toBe(true);
    page.state.revision.update((n) => n + 1);
    await settle();
    req('conversations/2/messages?page=1').flush({
      ...packet([{ ...message, direction: 'outgoing', id: 7, body: 'Pending' }]),
      eligibility,
      replies: [{ client_id, status: 'sent', message_id: 7 }],
    });
    await settle();
    expect(root.textContent).not.toContain('Status unknown');
    expect(root.querySelectorAll('article.out')).toHaveLength(1);
    expect(field().value).toBe('');
  });
  it('coalesces out of order changes and restores summaries without syncing Meta', async () => {
    await start();
    await compose();
    write('Draft stays');
    const change = { account_id: 1, conversation_id: 1, type: 'message' as const, event_id: 'late' };
    page.state.invalidate(change);
    page.state.invalidate({ ...change, event_id: 'earlier' });
    page.state.invalidate({ ...change, conversation_id: 3 });
    await new Promise((resolve) => setTimeout(resolve, 240));
    req('conversations?page=1').flush({
      ...packet([
        { ...row, id: 3, new_request: true, unread_count: 1, activity_at: '2026-02-01T10:00:00Z' },
        { ...row, unread_count: 4 },
        second,
      ]),
      counts: { all: 80, unread: 2, new_requests: 1, unanswered: 2 },
    });
    await settle();
    expect(page.state.rows()[0].id).toBe(3);
    expect(page.state.total()).toBe(2);
    expect(page.state.active()).toBe(2);
    expect(field().value).toBe('Draft stays');
    page.state.filter.set('unread');
    expect(page.state.visible().map((r) => r.id)).toEqual([3, 1]);
    http.expectNone(inboxRoot + 'sync');
  });
  it('recovers missed messages by local ID and preserves older reading position and draft', async () => {
    await start();
    await open(2);
    req('conversations/2/messages?page=1').flush({ ...packet([message], 1, true), eligibility });
    await settle();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    write('Keep me');
    const history = root.querySelector<HTMLElement>('.history')!;
    Object.defineProperties(history, { scrollHeight: { value: 950 }, clientHeight: { value: 250 } });
    history.scrollTop = 100;
    history.dispatchEvent(new Event('scroll'));
    page.state.invalidate();
    await new Promise((resolve) => setTimeout(resolve, 240));
    req('conversations?page=1').flush(packet([{ ...second, unread_count: 1 }, row]));
    await settle();
    req('conversations/2/messages?page=1&after_id=3').flush({
      ...packet([{ ...message, id: 4, body: 'Live message' }]),
      eligibility,
    });
    await settle();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    expect(history.scrollTop).toBe(100);
    expect(root.querySelector('.jump')?.textContent).toContain('New messages');
    expect(history.querySelectorAll('article')).toHaveLength(2);
    expect(field().value).toBe('Keep me');
    http.expectNone(inboxRoot + 'conversations/2/read');
    http.expectNone(inboxRoot + 'sync');
    root.querySelector<HTMLButtonElement>('.jump')!.click();
    expect(history.scrollTop).toBe(950);
    req('conversations/2/read').flush({ data: { through_id: 4 } });
    await settle();
  });
  it('preserves selected attachments and pending submissions through recovery', async () => {
    await start();
    await compose();
    const replies = page.state.replies;
    const file = new File(['photo'], 'sample.jpg', { type: 'image/jpeg' });
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:mock');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    try {
      replies.edit(2, '', file);
      page.state.liveRevision.update((n) => n + 1);
      await settle();
      req('conversations/2/messages?page=1').flush({ ...packet([message]), eligibility });
      await settle();
      expect(replies.draft(2).file).toBe(file);
      sendButton().click();
      page.state.liveRevision.update((n) => n + 1);
      await settle();
      req('conversations/2/messages?page=1&after_id=3').flush({ ...packet([]), eligibility });
      await settle();
      expect(replies.busy(2)).toBe(true);
      expect(replies.draft(2).file).toBe(file);
      sent();
      await settle();
      expect(replies.draft(2).file).toBeUndefined();
    } finally {
      create.mockRestore();
      revoke.mockRestore();
    }
  });
});
