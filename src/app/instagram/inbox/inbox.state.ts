import { HttpErrorResponse } from '@angular/common/http';
import { computed, DestroyRef, inject, Injectable, signal } from '@angular/core';

import { InboxService, failure, mergeRows, type Conversation, type SyncStatus } from './inbox.service';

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
  private page = 0;
  private query = '';
  readonly rows = signal<Conversation[]>([]);
  readonly unread = signal(false);
  readonly visible = computed(() => this.rows().filter((row) => !this.unread() || row.unread_count > 0));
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
  readonly total = computed(() =>
    this.more() || this.loading() || this.error() || this.query
      ? null
      : this.rows().filter((c) => c.unread_count > 0).length,
  );
  constructor() {
    this.destroy.onDestroy(() => {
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
      const result = await this.api.list(append ? this.page + 1 : 1, this.query);
      if (version !== this.listVersion) return;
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
    const update = (c: Conversation) =>
      c.id === id && (c.last_message?.id ?? 0) <= through ? { ...c, unread_count: 0 } : c;
    this.rows.update((rows) => rows.map(update));
    this.selected.update((c) => (c ? update(c) : null));
  }
  private coolingDown() {
    this.cooling.set(true);
    clearTimeout(this.cooldownTimer);
    this.cooldownTimer = setTimeout(() => this.cooling.set(false), 60000);
  }
  async check(start = false): Promise<void> {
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
        result = await (start ? this.api.sync() : this.api.status());
      } catch (e) {
        if (start && e instanceof HttpErrorResponse && e.status === 409) result = await this.api.status();
        else throw e;
      }
      if (this.destroy.destroyed || check !== this.syncVersion) return;
      const running = ['queued', 'running'].includes(result.state);
      this.syncBusy.set(running);
      if (running) {
        this.progress.set(result.state === 'queued' ? 'Sync queued' : 'Syncing · ' + (result.processed ?? 0));
        clearTimeout(this.pollTimer);
        this.pollTimer = setTimeout(() => void this.check(), 6000);
        return;
      }
      if (result.state === 'success' && wasRunning) {
        this.progress.set('Synced');
        void this.load();
        if (this.active()) {
          const active = this.active();
          await this.select(active);
          if (this.active() === active) this.revision.update((n) => n + 1);
        }
      } else if (result.state === 'rate_limited') {
        if (wasRunning) this.coolingDown();
        this.progress.set('Sync limited. Try again later.');
      } else if (['permission_denied', 'token_rejected'].includes(result.state))
        this.progress.set('Check Instagram access in Settings.');
      else if (
        result.state === 'failed' ||
        result.state === 'provider_rejected' ||
        (result.state === 'idle' && wasRunning)
      )
        this.progress.set('Sync unavailable. Try again.');
    } catch (e) {
      if (this.destroy.destroyed || check !== this.syncVersion) return;
      this.syncBusy.set(false);
      this.progress.set(failure(e));
      if (e instanceof HttpErrorResponse && e.status === 429) this.coolingDown();
    }
  }
}
