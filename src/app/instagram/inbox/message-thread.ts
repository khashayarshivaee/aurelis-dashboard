import { DatePipe } from '@angular/common';
import type { ElementRef } from '@angular/core';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { chevronBackOutline, informationCircleOutline } from 'ionicons/icons';

import { AttachmentComponent } from './attachment';
import { AvatarComponent } from './avatar';
import { ComposerComponent } from './composer';
import { InboxService, customerName, mergeRows, failure, type Conversation, type Message } from './inbox.service';
import { InboxState } from './inbox.state';

function day(time: number) {
  return Math.floor((time + 14400000) / 86400000);
}
@Component({
  selector: 'app-message-thread',
  imports: [IonIcon, AvatarComponent, AttachmentComponent, ComposerComponent, DatePipe],
  templateUrl: 'message-thread.html',
  styleUrls: ['message-thread.scss', 'inbox-request.scss'],
})
export class MessageThreadComponent {
  readonly row = input.required<Conversation>();
  readonly expanded = input(false);
  readonly detailsToggle = output<void>();
  readonly back = output<void>();
  readonly icons = { chevronBackOutline, informationCircleOutline };
  readonly name = customerName;
  readonly history = viewChild.required<ElementRef<HTMLElement>>('history');
  readonly items = signal<Message[]>([]);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly readError = signal(false);
  readonly more = signal(false);
  readonly waiting = signal(false);
  readonly grouped = computed(() =>
    mergeRows(this.replies.messages(this.row().id), this.items())
      .sort((a, b) => Date.parse(a.sent_at) - Date.parse(b.sent_at) || a.id - b.id)
      .map((m, index, items) => {
        const date = day(Date.parse(m.sent_at));
        const separator = !index || day(Date.parse(items[index - 1].sent_at)) !== date;
        const age = day(Date.now()) - date;
        return { m, format: separator ? (age === 0 ? "'Today'" : age === 1 ? "'Yesterday'" : 'd MMMM y') : '' };
      }),
  );
  private api = inject(InboxService);
  readonly state = inject(InboxState);
  readonly replies = this.state.replies;
  readonly draft = computed(() => this.replies.draft(this.row().id));
  private destroy = inject(DestroyRef);
  private version = 0;
  private page = 0;
  private pendingLive = false;
  private catchupTimer?: ReturnType<typeof setTimeout>;
  private scheduleLive() {
    if (this.catchupTimer || this.destroy.destroyed) return;
    this.catchupTimer = setTimeout(() => {
      this.catchupTimer = undefined;
      if (!this.destroy.destroyed && this.state.viewing() && !document.hidden) void this.load(false, true);
    }, 2000);
  }
  private atBottom = true;
  private lastRead = 0;
  private retryOlder = false;
  constructor() {
    this.destroy.onDestroy(() => clearTimeout(this.catchupTimer));
    let observed = this.state.liveRevision();
    effect(() => {
      const revision = this.state.liveRevision();
      if (revision === observed) return;
      observed = revision;
      if (revision) untracked(() => void this.load(false, true));
    });
    effect(() => {
      if (this.replies.submitted()?.id === untracked(() => this.row().id))
        requestAnimationFrame(() => {
          if (!this.destroy.destroyed) this.latest();
        });
    });
    effect(() => {
      this.state.revision();
      untracked(() => void this.load());
    });
  }
  retry(): void {
    void this.load(this.retryOlder);
  }
  async load(older = false, live = false): Promise<void> {
    if (live && this.busy()) {
      this.pendingLive = true;
      return;
    }
    clearTimeout(this.catchupTimer);
    this.catchupTimer = undefined;
    const version = ++this.version;
    const id = this.row().id;
    const current = () => !this.destroy.destroyed && version === this.version && this.state.active() === id;
    const page = older ? this.page + 1 : 1;
    this.busy.set(true);
    this.error.set('');
    try {
      const after = live ? this.items().reduce((max, row) => Math.max(max, row.id), 0) : 0;
      const response = await this.api.messages(id, page, after || undefined);
      if (!current()) return;
      const node = this.history().nativeElement;
      const height = node.scrollHeight;
      const anchor = older
        ? node.querySelector('article')
        : live && !this.atBottom
          ? Array.from(node.querySelectorAll('article')).find(
              (article) => article.getBoundingClientRect().bottom >= node.getBoundingClientRect().top,
            )
          : null;
      const before = anchor?.getBoundingClientRect().top;
      const existing = this.items();
      const latest = existing.at(-1)?.id;
      const incoming = response.data.slice().reverse();
      const follow = !older && (!existing.length || this.atBottom);
      // Refresh the newest page without discarding history or duplicating overlapping rows.
      const all = mergeRows(existing, incoming).sort(
        (a, b) => Date.parse(a.sent_at) - Date.parse(b.sent_at) || a.id - b.id,
      );
      if (!older) this.replies.restore(id, response.eligibility, response.replies ?? [], all);
      this.items.set(all);
      if (!after) {
        this.page = page;
        this.more.set(response.meta.has_more);
      } else if (response.meta.has_more && incoming.length) this.scheduleLive();
      if (!older && !follow && latest !== all.at(-1)?.id && !all.at(-1)?.historical) this.waiting.set(true);
      requestAnimationFrame(() => {
        if (!current()) return;
        if (older || (anchor && !follow)) {
          node.scrollTop +=
            anchor && before !== undefined ? anchor.getBoundingClientRect().top - before : node.scrollHeight - height;
        } else if (follow) this.latest();
      });
    } catch (e) {
      if (current()) {
        this.retryOlder = older;
        this.error.set(failure(e));
      }
    } finally {
      if (current()) {
        this.busy.set(false);
        if (this.pendingLive) {
          this.pendingLive = false;
          this.scheduleLive();
        }
      }
    }
  }
  scrolled(): void {
    const n = this.history().nativeElement;
    this.atBottom = n.scrollHeight - n.clientHeight - n.scrollTop < 35;
    if (this.atBottom && !this.busy()) {
      this.waiting.set(false);
      void this.read();
    }
  }
  latest(): void {
    const n = this.history().nativeElement;
    n.scrollTop = n.scrollHeight;
    this.atBottom = true;
    this.waiting.set(false);
    void this.read();
  }
  async read(): Promise<void> {
    if (
      document.hidden ||
      !this.state.viewing() ||
      !this.atBottom ||
      getComputedStyle(this.history().nativeElement).visibility === 'hidden'
    )
      return;
    const through = this.items().reduce((max, row) => (row.historical ? max : Math.max(max, row.id)), 0);
    if (this.state.active() !== this.row().id || !through || this.lastRead >= through || !this.row().unread_count)
      return;
    this.lastRead = through;
    this.readError.set(false);
    const id = this.row().id;
    try {
      const result = await this.api.read(id, through);
      if (!this.destroy.destroyed) this.state.markRead(id, result.through_id);
    } catch {
      if (!this.destroy.destroyed && this.lastRead === through) {
        this.lastRead = 0;
        this.readError.set(true);
      }
    }
  }
}
