import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';

import { InboxRealtime, type Change } from './inbox-realtime';
import {
  InboxService,
  type LiveConfig,
  type Counts,
  type InboxFilter,
  failure,
  mergeRows,
  type Conversation,
  type SyncStatus,
} from './inbox.service';
import { Replies } from './replies';

@Injectable()
export class InboxState {
  private api = inject(InboxService);
  private destroy = inject(DestroyRef);
  private listVersion = 0;
  private detailVersion = 0;
  private searchTimer?: ReturnType<typeof setTimeout>;
  private pollTimer?: ReturnType<typeof setTimeout>;
  private cooldownTimer?: ReturnType<typeof setTimeout>;
  private syncVersion = 0;
  private pollFailures = 0;
  private page = 0;
  private query = '';
  readonly rows = signal<Conversation[]>([]);
  readonly filter = signal<InboxFilter>('all');
  readonly counts = signal<Counts | null>(null);
  readonly accepting = signal<number | null>(null);
  readonly acceptError = signal('');
  readonly visible = computed(() =>
    this.rows().filter((row) => {
      switch (this.filter()) {
        case 'unread':
          return row.unread_count > 0;
        case 'new_requests':
          return row.new_request;
        case 'unanswered':
          return row.unanswered;
        default:
          return true;
      }
    }),
  );
  changeFilter(filter: InboxFilter): void {
    if (filter === this.filter()) return;
    this.filter.set(filter);
    this.backfill = 0;
    this.rows.set([]);
    this.more.set(false);
    void this.load();
  }
  async accept(id: number): Promise<void> {
    if (this.accepting() !== null) return;
    this.accepting.set(id);
    this.acceptError.set('');
    try {
      const row = await this.api.accept(id);
      this.localVersion++;
      const update = (c: Conversation) => (c.id === id ? { ...c, new_request: row.new_request } : c);
      this.rows.update((rows) => rows.map(update));
      this.selected.update((c) => (c ? update(c) : null));
      this.invalidate({ type: 'summary', conversation_id: id });
    } catch (e) {
      if (id === this.active()) this.acceptError.set(failure(e));
    } finally {
      this.accepting.set(null);
    }
  }
  readonly loading = signal(false);
  readonly more = signal(false);
  readonly error = signal('');
  readonly selected = signal<Conversation | null>(null);
  readonly detailError = signal('');
  readonly active = signal<number | null>(null);
  readonly syncBusy = signal(false);
  readonly cooling = signal(false);
  readonly progress = signal('');
  readonly revision = signal(0);
  readonly total = computed(() => this.counts()?.unread ?? null);
  readonly replies = new Replies((id, message) => {
    this.localVersion++;
    const update = (c: Conversation): Conversation =>
      c.id !== id || Date.parse(c.activity_at) > Date.parse(message.sent_at)
        ? c
        : {
            ...c,
            new_request: false,
            unanswered: false,
            activity_at: message.sent_at,
            last_message: {
              id: message.id,
              direction: 'outgoing',
              sent_at: message.sent_at,
              preview: message.body?.slice(0, 120) ?? 'Attachment',
            },
          };
    this.rows.update((rows) => rows.map(update).sort((a, b) => Date.parse(b.activity_at) - Date.parse(a.activity_at)));
    this.selected.update((row) => (row ? update(row) : null));
    this.invalidate();
  });
  readonly live = inject(InboxRealtime);
  readonly liveRevision = signal(0);
  readonly viewing = signal(true);
  private settings?: LiveConfig;
  private refreshTimer?: ReturnType<typeof setTimeout>;
  private refreshing = false;
  private refreshAgain = false;
  private threadDirty = false;
  private nextRefresh = 0;
  private refreshFailures = 0;
  private localVersion = 0;
  private backfill = 0;
  private backfillTimer?: ReturnType<typeof setTimeout>;
  private ordered(rows: Conversation[]) {
    return rows.sort((a, b) => Date.parse(b.activity_at) - Date.parse(a.activity_at) || b.id - a.id);
  }
  // Recover loaded pages in small steps. A new notification always takes priority.
  private scheduleBackfill() {
    if (!this.backfill || this.backfillTimer || this.refreshTimer || !this.viewing()) return;
    this.backfillTimer = setTimeout(() => {
      this.backfillTimer = undefined;
      if (this.backfill && !this.refreshing && !this.refreshTimer) void this.reconcile(this.backfill);
    }, 3000);
  }
  private configure(settings?: LiveConfig | null) {
    const changed = this.settings && this.settings.channel !== settings?.channel;
    this.settings = settings ?? undefined;
    if (changed) {
      this.rows.set([]);
      this.replies.reset();
      void this.select(null);
      this.page = 1;
    }
    if (this.viewing()) this.live.start(settings, this.invalidate);
  }
  pause(): void {
    this.viewing.set(false);
    clearTimeout(this.backfillTimer);
    this.backfillTimer = undefined;
    this.live.stop(this.invalidate);
    clearTimeout(this.refreshTimer);
    this.refreshTimer = undefined;
  }
  resume(): void {
    if (this.viewing()) return;
    this.viewing.set(true);
    this.invalidate();
  }
  // Serialize all summary refreshes and coalesce the active thread into a single catch-up.
  readonly invalidate = (change?: Change | Pick<Change, 'type' | 'conversation_id'>): void => {
    if (!this.viewing() || this.destroy.destroyed) return;
    if (this.page > 1) this.backfill = 2;
    if (!change || change.type === 'recovery' || (change.conversation_id === this.active() && change.type !== 'read'))
      this.threadDirty = true;
    if (this.refreshTimer) return;
    if (this.refreshing) {
      this.refreshAgain = true;
      return;
    }
    this.refreshTimer = setTimeout(
      () => {
        this.refreshTimer = undefined;
        void this.reconcile();
      },
      Math.max(180, this.nextRefresh - Date.now()),
    );
  };
  private async reconcile(page = 1) {
    if (!this.viewing() || this.destroy.destroyed || document.hidden) return;
    this.nextRefresh = Date.now() + 3000;
    if (this.loading()) {
      this.invalidate();
      return;
    }
    this.refreshing = true;
    const dirty = this.threadDirty;
    const local = this.localVersion;
    this.threadDirty = false;
    const version = this.listVersion;
    const detail = this.detailVersion;
    const active = this.active();
    try {
      const result = await this.api.list(page, this.query, this.filter());
      if (local !== this.localVersion) {
        this.refreshAgain = true;
        return;
      }
      if (!this.viewing() || version !== this.listVersion) {
        this.refreshAgain = true;
        return;
      }
      this.configure(result.realtime);
      this.counts.set(result.counts ?? null);
      const start = (page - 1) * result.meta.per_page;
      const current = this.rows();
      const tail = result.meta.has_more ? current.slice(start + result.meta.per_page) : [];
      this.rows.set(this.ordered(mergeRows([...current.slice(0, start), ...tail], result.data)));
      if (!result.meta.has_more) {
        this.page = page;
        this.backfill = 0;
      }
      if (page === this.page) this.more.set(result.meta.has_more);
      if (page > 1) this.backfill = page < this.page && result.meta.has_more ? page + 1 : 0;
      if (page === 1 && active && detail === this.detailVersion) {
        const row = result.data.find((c) => c.id === active) ?? (await this.api.detail(active));
        if (detail !== this.detailVersion || version !== this.listVersion || !this.viewing()) return;
        if (local !== this.localVersion) {
          this.refreshAgain = true;
          return;
        }
        this.selected.set(row);
        this.rows.update((rows) => this.ordered(rows.map((r) => (r.id === active ? row : r))));
        if (dirty) this.liveRevision.update((n) => n + 1);
      }
      this.refreshFailures = 0;
    } catch (error) {
      if (error instanceof HttpErrorResponse && [401, 403, 409, 419].includes(error.status)) {
        this.backfill = 0;
        this.refreshAgain = false;
        this.configure(null);
        return;
      }
      if (error instanceof HttpErrorResponse && error.status === 429) this.nextRefresh = Date.now() + 60000;
      this.refreshAgain = ++this.refreshFailures <= 3;
      if (!this.refreshAgain) this.backfill = 0;
      this.nextRefresh = Math.max(this.nextRefresh, Date.now() + 15000);
    } finally {
      this.refreshing = false;
      if (this.refreshAgain) {
        this.refreshAgain = false;
        this.invalidate();
      } else this.scheduleBackfill();
    }
  }
  constructor() {
    this.destroy.onDestroy(() => {
      this.pause();
      clearTimeout(this.searchTimer);
      clearTimeout(this.pollTimer);
      clearTimeout(this.cooldownTimer);
      this.listVersion++;
      this.detailVersion++;
    });
    void this.load();
    void this.check();
  }
  search(value: string): void {
    clearTimeout(this.searchTimer);
    this.backfill = 0;
    this.query = value.trim();
    this.listVersion++;
    this.loading.set(true);
    this.error.set('');
    this.more.set(false);
    this.rows.set([]);
    this.searchTimer = setTimeout(() => void this.load(), 300);
  }
  async load(append = false): Promise<void> {
    clearTimeout(this.searchTimer);
    const version = ++this.listVersion;
    this.loading.set(true);
    this.error.set('');
    try {
      const result = await this.api.list(append ? this.page + 1 : 1, this.query, this.filter());
      if (version !== this.listVersion) return;
      this.configure(result.realtime);
      this.counts.set(result.counts ?? null);
      this.rows.set(append ? mergeRows(this.rows(), result.data) : result.data);
      this.page = result.meta.page;
      this.more.set(result.meta.has_more);
    } catch (e) {
      if (version === this.listVersion) this.error.set(failure(e));
    } finally {
      if (version === this.listVersion) this.loading.set(false);
    }
  }
  async select(id: number | null): Promise<void> {
    const version = ++this.detailVersion;
    this.active.set(id);
    this.acceptError.set('');
    this.detailError.set('');
    if (this.selected()?.id !== id) this.selected.set(null);
    if (!id) return;
    try {
      const row = await this.api.detail(id);
      if (version !== this.detailVersion) return;
      if (row.id !== id) throw new Error();
      this.selected.set(row);
    } catch (e) {
      if (version === this.detailVersion) {
        this.selected.set(null);
        this.detailError.set(failure(e));
      }
    }
  }
  markRead(id: number, through: number): void {
    this.localVersion++;
    const update = (c: Conversation) =>
      c.id === id && (c.last_message?.id ?? 0) <= through ? { ...c, unread_count: 0 } : c;
    this.rows.update((rows) => rows.map(update));
    this.selected.update((c) => (c ? update(c) : null));
    this.invalidate({ type: 'read', conversation_id: id });
  }
  private coolingDown() {
    this.cooling.set(true);
    clearTimeout(this.cooldownTimer);
    this.cooldownTimer = setTimeout(() => this.cooling.set(false), 60000);
  }
  async check(start = false, conversationId?: number): Promise<void> {
    if (this.destroy.destroyed || (start && (this.syncBusy() || this.cooling()))) return;
    const check = ++this.syncVersion;
    const wasRunning = this.syncBusy() || start;
    if (start) {
      this.syncBusy.set(true);
      this.progress.set('Starting sync…');
    }
    try {
      let result: SyncStatus;
      try {
        result = await (start ? this.api.sync(conversationId) : this.api.status());
      } catch (e) {
        if (start && e instanceof HttpErrorResponse && e.status === 409) result = await this.api.status();
        else throw e;
      }
      if (this.destroy.destroyed || check !== this.syncVersion) return;
      this.pollFailures = 0;
      const running = ['queued', 'running'].includes(result.state);
      this.syncBusy.set(running);
      if (running) {
        const summary = [(result.processed ?? 0) + ' processed', (result.discovered ?? 0) + ' discovered'];
        if (result.skipped) summary.push(result.skipped + ' unchanged');
        if (result.failed) summary.push(result.failed + ' failed');
        this.progress.set(
          result.state === 'queued'
            ? result.mode === 'full'
              ? 'Full sync queued'
              : 'Sync queued'
            : (result.retry_at ? 'Retry pending · ' : '') + summary.join(' · '),
        );
        clearTimeout(this.pollTimer);
        this.pollTimer = setTimeout(() => void this.check(), 6000);
        return;
      }
      if (result.state === 'partial')
        this.progress.set('Partial sync · ' + result.processed + ' processed · ' + result.failed + ' failed');
      else if (result.state === 'success' && wasRunning)
        this.progress.set('Synced · ' + (result.messages_stored ?? 0) + ' new messages');
      if (wasRunning && (result.state === 'success' || (result.processed ?? 0) > 0)) {
        void this.load();
        if (this.active()) {
          const active = this.active();
          await this.select(active);
          if (this.active() === active) this.revision.update((n) => n + 1);
        }
      }
      if (result.state === 'rate_limited') {
        if (wasRunning) this.coolingDown();
        this.progress.set('Sync limited. Try again later.');
      } else if (['permission_denied', 'token_rejected', 'account_mismatch'].includes(result.state))
        this.progress.set('Check Instagram access in Settings.');
      else if (
        result.state === 'failed' ||
        result.state === 'provider_rejected' ||
        (result.state === 'idle' && wasRunning)
      )
        this.progress.set('Sync unavailable. Try again.');
    } catch (e) {
      if (this.destroy.destroyed || check !== this.syncVersion) return;
      if (
        !start &&
        wasRunning &&
        e instanceof HttpErrorResponse &&
        (e.status === 0 || e.status >= 500 || e.status === 429) &&
        ++this.pollFailures <= 3
      ) {
        this.progress.set('Rechecking sync status…');
        this.pollTimer = setTimeout(() => void this.check(), e.status === 429 ? 60000 : 6000 * this.pollFailures);
        return;
      }
      this.syncBusy.set(false);
      this.progress.set(failure(e));
      if (e instanceof HttpErrorResponse && e.status === 429) this.coolingDown();
    }
  }
}
