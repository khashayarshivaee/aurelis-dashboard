import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';
import type { Subscription } from 'rxjs';

import { AuthService } from '../../auth/auth.service';
import { InboxRealtime } from '../inbox/inbox-realtime';

import {
  CommentsService,
  problem,
  type Action,
  type Entry,
  type Filter,
  type Snapshot,
  type Thread,
} from './comments.service';

@Injectable()
export class CommentsState {
  private api = inject(CommentsService);
  private destroy = inject(DestroyRef);
  private auth = inject(AuthService);
  readonly live = inject(InboxRealtime);
  readonly snapshot = signal<Snapshot | null>(null);
  readonly thread = signal<Thread | null>(null);
  readonly selected = signal<number | null>(null);
  readonly details = signal(false);
  readonly filter = signal<Filter>('all');
  readonly media = signal<number | null>(null);
  readonly loading = signal(false);
  readonly reading = signal(false);
  readonly fault = signal('');
  readonly detailFault = signal('');
  readonly feedback = signal('');
  readonly sending = signal(false);
  readonly managing = computed(() => this.auth.user()?.role === 'administrator' && !!this.snapshot()?.can_manage);
  readonly draft = signal('');
  readonly blocked = computed(
    () => this.sending() || !!this.thread()?.review || this.uncertain().has(this.selected() ?? 0),
  );
  readonly uncertain = signal(new Set<number>());
  private drafts = new Map<number, string>();
  private listSub?: Subscription;
  private detailSub?: Subscription;
  private searchTimer?: ReturnType<typeof setTimeout>;
  private timer?: ReturnType<typeof setTimeout>;
  private active = true;
  private search = '';
  private page = 1;
  private next = 0;
  constructor() {
    this.destroy.onDestroy(() => this.pause());
    this.load();
  }
  pause(): void {
    this.active = false;
    this.listSub?.unsubscribe();
    this.detailSub?.unsubscribe();
    clearTimeout(this.searchTimer);
    clearTimeout(this.timer);
    this.timer = undefined;
    this.live.stop(this.refresh);
  }
  resume(): void {
    if (this.active) return;
    this.active = true;
    this.reload();
  }
  readonly refresh = (): void => {
    if (!this.active || this.timer) return;
    this.timer = setTimeout(
      () => {
        this.timer = undefined;
        this.next = Date.now() + 1500;
        this.reload();
      },
      Math.max(200, this.next - Date.now()),
    );
  };
  reload(): void {
    this.load(this.page);
    if (this.selected()) this.open(this.selected()!, 1, true);
  }
  query(value: string): void {
    clearTimeout(this.searchTimer);
    this.listSub?.unsubscribe();
    this.search = value.trim();
    this.page = 1;
    this.loading.set(true);
    this.searchTimer = setTimeout(() => this.load(), 300);
  }
  choose(filter: Filter): void {
    this.filter.set(filter);
    this.load();
  }
  scope(id: number | null): void {
    this.media.set(id);
    this.back();
    this.choose('all');
  }
  load(page = 1): void {
    if (!this.active) return;
    clearTimeout(this.searchTimer);
    this.listSub?.unsubscribe();
    this.loading.set(true);
    this.fault.set('');
    this.page = page;
    this.listSub = this.api.list(page, this.filter(), this.search, this.media()).subscribe({
      next: (result) => {
        if (this.snapshot() && this.snapshot()?.generation !== result.generation) {
          this.back();
          this.drafts.clear();
          this.uncertain.set(new Set());
          this.media.set(null);
        }
        this.snapshot.set(result);
        this.loading.set(false);
        this.live.start(result.realtime, this.refresh);
        if (!result.data.length && page > 1) this.load(page - 1);
      },
      error: (e) => {
        this.fault.set(problem(e));
        this.loading.set(false);
        if ([401, 403, 409, 419].includes(e.status)) {
          this.live.stop(this.refresh);
          this.snapshot.set(null);
          this.drafts.clear();
          this.draft.set('');
          this.back();
        }
      },
    });
  }
  back(): void {
    this.detailSub?.unsubscribe();
    this.selected.set(null);
    this.thread.set(null);
    this.details.set(false);
    this.reading.set(false);
    this.feedback.set('');
    this.detailFault.set('');
  }
  open(id: number, page = 1, refresh = false): void {
    if (!this.active) return;
    this.detailSub?.unsubscribe();
    const old = this.thread();
    if (id !== this.selected()) {
      this.back();
      this.selected.set(id);
      this.draft.set(this.drafts.get(id) ?? '');
    }
    this.reading.set(true);
    this.detailFault.set('');
    this.detailSub = this.api.thread(id, page).subscribe({
      next: (result) => {
        this.reading.set(false);
        if (result.data.id !== this.selected()) return;
        if (page > 1 && old?.data.id === id) {
          const previous = old.replies.slice(0, (page - 1) * 25);
          result.replies = Array.from(new Map([...previous, ...result.replies].map((r) => [r.id, r])).values());
        }
        this.thread.set(result);
        if (!refresh) this.details.set(false);
      },
      error: (e) => {
        this.reading.set(false);
        this.detailFault.set(problem(e));
        if ([401, 403, 404, 409].includes(e.status)) this.thread.set(null);
      },
    });
  }
  write(value: string): void {
    this.draft.set(value);
    if (this.selected()) this.drafts.set(this.selected()!, value);
  }
  async read(): Promise<void> {
    const id = this.selected();
    if (!id || !this.managing()) return;
    try {
      await this.api.read(id);
      this.reload();
    } catch (e) {
      this.feedback.set(problem(e));
    }
  }
  async sync(): Promise<void> {
    const s = this.snapshot();
    if (!s || !this.managing() || ['queued', 'running'].includes(s.sync)) return;
    this.snapshot.set({ ...s, sync: 'queued' });
    this.fault.set('');
    try {
      await this.api.sync(this.media());
    } catch (e) {
      this.fault.set(problem(e));
      this.snapshot.update((v) => (v ? { ...v, sync: 'unavailable' } : null));
    }
  }
  async act(entry: Entry, action: Action): Promise<void> {
    const id = this.selected();
    const snap = this.snapshot();
    const text = this.draft().trim();
    if (
      !id ||
      !snap ||
      !this.managing() ||
      this.blocked() ||
      !entry.actions.includes(action) ||
      (action === 'reply' && !text)
    )
      return;
    if (action === 'delete' && !window.confirm('Delete this comment on Instagram? This cannot be undone.')) return;
    if (action === 'hide' && !window.confirm('Hide this comment on Instagram?')) return;
    this.sending.set(true);
    this.feedback.set('');
    try {
      const result = await this.api.act(entry.id, action, snap.generation, text);
      if (result.status === 'successful') {
        if (action === 'reply') {
          this.drafts.delete(id);
          if (this.selected() === id) this.write('');
        }
        if (this.selected() === id) {
          if (action === 'delete' && entry.id === id) this.back();
          else this.feedback.set(action === 'reply' ? 'Public reply posted.' : 'Comment updated.');
        }
      } else if (result.status === 'failed') {
        if (this.selected() === id)
          this.feedback.set(
            result.reason === 'rate_limited'
              ? 'Instagram is limiting requests. Try later.'
              : 'Instagram did not accept the action. Check access and try again.',
          );
      } else this.uncertain.update((set) => new Set(set).add(id));
    } catch (e) {
      if (e instanceof HttpErrorResponse && e.status >= 400 && e.status < 500 && e.status !== 408) {
        if (this.selected() === id) this.feedback.set(problem(e));
      } else this.uncertain.update((set) => new Set(set).add(id));
    } finally {
      this.sending.set(false);
      if (this.active) this.reload();
    }
  }
}
