import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { customersUrl } from '../../crm/customer.service';
import { AuthService } from '../../auth/auth.service';

import { CommentsPage } from './comments.page';
import { commentsRoot } from './comments.service';

const root = {
  id: 1,
  username: 'sample',
  text: 'Pearl <b>earrings</b>',
  hidden: false,
  business: false,
  unread: true,
  like_count: 3,
  published_at: '2026-01-01T10:00:00Z',
  actions: ['reply', 'hide', 'delete'],
  replies_count: 1,
  media: {
    id: 42,
    kind: 'image',
    media_url: 'https://example.invalid/photo',
    caption: 'Pearl collection',
    comments_count: 2,
    like_count: 8,
  },
};
const child = { ...root, id: 2, business: true, text: 'Thank you', actions: ['delete'] };
const meta = { page: 1, has_more: false };
const snapshot = {
  data: [root],
  counts: { all: 50, unread: 2, unanswered: 3, replied: 12, hidden: 1 },
  generation: 'epoch',
  can_manage: true,
  sync: 'idle',
  realtime: null,
  meta,
};
const detail = { data: root, replies: [child], meta, review: null };
describe('Instagram Comments', () => {
  let fixture: ComponentFixture<CommentsPage>;
  let http: HttpTestingController;
  let role: string;
  let host: HTMLElement;
  const req = (url: string) => http.expectOne(commentsRoot + url);
  const settle = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
    fixture.detectChanges();
  };
  beforeEach(() => {
    role = 'administrator';
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: { user: () => ({ id: 7, role }) } },
      ],
    });
    fixture = TestBed.createComponent(CommentsPage);
    host = fixture.nativeElement;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });
  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });
  function start() {
    req('?page=1&filter=all').flush(snapshot);
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('.row')!.click();
    req('/1?page=1').flush(detail);
    fixture.detectChanges();
  }
  it('shows local counts, escaped text, business replies and private media fallback', () => {
    start();
    expect(host.textContent).toContain('50');
    expect(host.querySelectorAll('article')).toHaveLength(2);
    expect(host.querySelectorAll('app-customer-action .trigger')).toHaveLength(1);
    expect(host.querySelector('article.own app-customer-action')).toBeNull();
    expect(host.querySelector('article.own')?.textContent).toContain('Business');
    expect(host.querySelector('article b')).toBeNull();
    expect(host.querySelector('img')).toBeNull();
    expect(host.textContent).toContain('Public reply on Instagram');
    host.querySelector<HTMLButtonElement>('.back')!.click();
    expect(fixture.componentInstance.state.selected()).toBeNull();
  });
  it('creates a customer only after explicit confirmation with the local comment ID', () => {
    start();
    const modal = host.querySelector<HTMLDialogElement>('app-customer-action dialog')!;
    modal.showModal = vi.fn();
    host.querySelector<HTMLButtonElement>('app-customer-action .trigger')!.click();
    fixture.detectChanges();
    expect(modal.textContent).toContain('Link Existing Customer');
    modal.querySelector<HTMLButtonElement>('.choice')!.click();
    fixture.detectChanges();
    http.expectNone(customersUrl);
    const name = modal.querySelector<HTMLInputElement>('input')!;
    name.value = 'New Customer';
    name.dispatchEvent(new Event('input'));
    modal.querySelector('form')!.dispatchEvent(new Event('submit'));
    const request = http.expectOne({ method: 'POST', url: customersUrl });
    expect(request.request.body.source).toEqual({ source_type: 'instagram_comment', source_id: root.id });
    request.flush({ data: { id: 12, display_name: 'New Customer' } });
    fixture.detectChanges();
    expect(modal.textContent).toContain('Customer linked');
  });
  it('debounces search and keeps filters through pagination', () => {
    vi.useFakeTimers();
    start();
    const state = fixture.componentInstance.state;
    state.query('pear');
    state.query('pearl');
    vi.advanceTimersByTime(300);
    const search = (page: number, filter: string) => {
      const request = req('/search');
      expect(request.request.method).toBe('POST');
      expect(request.request.body).toEqual({ page, filter, search: 'pearl' });
      return request;
    };
    search(1, 'all').flush(snapshot);
    state.choose('hidden');
    search(1, 'hidden').flush({ ...snapshot, meta: { page: 1, has_more: true } });
    fixture.detectChanges();
    host.querySelector<HTMLButtonElement>('app-comment-list footer button:last-child')!.click();
    search(2, 'hidden').flush({ ...snapshot, meta: { page: 2, has_more: false } });
    expect(state.selected()).toBe(1);
  });
  it('sends one public reply, then refreshes via REST', async () => {
    start();
    const state = fixture.componentInstance.state;
    state.write('Thank you 💎');
    fixture.detectChanges();
    const button = host.querySelector<HTMLButtonElement>('[aria-label="Post public reply"]')!;
    button.click();
    button.click();
    const action = req('/1/reply');
    expect(action.request.body.message).toBe('Thank you 💎');
    action.flush({ data: { status: 'successful' } });
    await settle();
    req('?page=1&filter=all').flush(snapshot);
    req('/1?page=1').flush(detail);
    expect(state.draft()).toBe('');
  });
  it('blocks duplicate attempts after an ambiguous response', async () => {
    start();
    const state = fixture.componentInstance.state;
    state.write('A reply');
    const pending = state.act(state.thread()!.data, 'reply');
    req('/1/reply').flush(null, { status: 504, statusText: 'Timeout' });
    await pending;
    req('?page=1&filter=all').flush(snapshot);
    req('/1?page=1').flush(detail);
    await state.act(state.thread()!.data, 'reply');
    fixture.detectChanges();
    expect(host.textContent).toContain('Action unconfirmed');
  });
  it('requires confirmation before deletion and supports hide and unhide', async () => {
    start();
    const state = fixture.componentInstance.state;
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    await state.act(state.thread()!.data, 'delete');
    confirm.mockReturnValue(true);
    for (const action of ['hide', 'unhide', 'delete'] as const) {
      const pending = state.act({ ...state.thread()!.data, actions: [action] }, action);
      const request = req('/1/' + action);
      if (action === 'delete') expect(request.request.body.confirmed).toBe(true);
      request.flush({ data: { status: 'successful' } });
      await pending;
      req('?page=1&filter=all').flush(snapshot);
      if (action !== 'delete') req('/1?page=1').flush(detail);
    }
    expect(state.selected()).toBeNull();
  });
  it('keeps staff read only', () => {
    role = 'staff';
    start();
    expect(host.querySelector('app-customer-action')).toBeNull();
    expect(host.querySelector('textarea')).toBeNull();
    expect(host.querySelector('.sync')).toBeNull();
    expect(host.querySelector('.actions button')).toBeNull();
  });
  it('handles denied access without provider information', () => {
    req('?page=1&filter=all').flush({ message: 'private' }, { status: 403, statusText: 'Forbidden' });
    fixture.detectChanges();
    expect(host.textContent).toContain('Access denied');
    expect(host.textContent).not.toContain('private');
  });

  it('coalesces invalidations, updates counts and discards stale reply pages', () => {
    vi.useFakeTimers();
    start();
    const state = fixture.componentInstance.state;
    state.open(1, 2);
    req('/1?page=2').flush({ ...detail, replies: [{ ...child, id: 3 }], meta: { page: 2, has_more: false } });
    expect(state.thread()?.replies.length).toBe(2);
    state.refresh();
    state.refresh();
    vi.advanceTimersByTime(250);
    req('?page=1&filter=all').flush({ ...snapshot, counts: { ...snapshot.counts, unread: 5 } });
    req('/1?page=1').flush(detail);
    expect(state.snapshot()?.counts.unread).toBe(5);
    expect(state.selected()).toBe(1);
    expect(state.thread()?.replies.length).toBe(1);
  });
});
