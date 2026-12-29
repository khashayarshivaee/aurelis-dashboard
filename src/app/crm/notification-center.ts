import { DatePipe } from '@angular/common';
import {
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  signal,
  untracked,
  viewChild,
  type ElementRef,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { IonIcon } from '@ionic/angular';
import { closeOutline, notificationsOutline } from 'ionicons/icons';
import type { Observable, Subscription } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { sessionExpired } from '../auth/session.interceptor';
import { CrmRealtime } from './crm-realtime';
import { FollowUpService } from './follow-up.service';
import { LeadDialog } from './lead-dialog';
import { leadError, type Page } from './lead.service';
import { ReminderService, type Reminder } from './reminder.service';

@Component({
  selector: 'app-notification-center',
  imports: [IonIcon, DatePipe, LeadDialog],
  templateUrl: 'notification-center.html',
  styleUrl: 'notification-center.scss',
})
export class NotificationCenter {
  readonly icons = { notificationsOutline, closeOutline };
  readonly unread = signal<number | null>(null);
  readonly result = signal<Page<Reminder> | null>(null);
  readonly hasUnread = computed(() => this.result()?.data.some((item) => !item.read_at && !item.invalidated_at));
  readonly error = signal('');
  readonly busy = signal(false);
  readonly modal = viewChild.required<ElementRef<HTMLDialogElement>>('panel');
  readonly editor = viewChild.required(LeadDialog);
  private api = inject(ReminderService);
  private auth = inject(AuthService);
  private destroy = inject(DestroyRef);
  private countRequest?: Subscription;
  private listRequest?: Subscription;
  private readRequest?: Subscription;
  private owner?: number;
  private page = 1;

  constructor() {
    inject(CrmRealtime);
    effect(() => {
      const user = this.auth.user();
      const id = user?.role === 'administrator' ? user.id : undefined;
      untracked(() => {
        if (this.owner === id) return;
        this.clear();
        this.owner = id;
        this.refresh();
      });
    });
    inject(FollowUpService)
      .changes.pipe(takeUntilDestroyed())
      .subscribe(() => this.refresh());
    sessionExpired.pipe(takeUntilDestroyed()).subscribe(() => this.clear());
    this.destroy.onDestroy(() => {
      this.countRequest?.unsubscribe();
      this.listRequest?.unsubscribe();
      this.readRequest?.unsubscribe();
    });
  }

  private clear(): void {
    this.owner = undefined;
    this.countRequest?.unsubscribe();
    this.listRequest?.unsubscribe();
    this.readRequest?.unsubscribe();
    this.busy.set(false);
    this.unread.set(null);
    this.result.set(null);
    this.error.set('');
    this.page = 1;
    if (this.modal().nativeElement.open) this.modal().nativeElement.close();
    if (this.editor().detail()) this.editor().close();
  }

  refresh(): void {
    if (!this.owner) return;
    this.countRequest?.unsubscribe();
    this.countRequest = this.api.unread().subscribe({
      next: (count) => this.unread.set(count),
      error: () => this.unread.set(null),
    });
    if (this.modal().nativeElement.open) this.load(this.page);
  }

  show(): void {
    if (!this.owner) return;
    this.modal().nativeElement.showModal();
    this.refresh();
  }

  load(page: number): void {
    this.page = page;
    this.listRequest?.unsubscribe();
    this.result.set(null);
    this.error.set('');
    this.listRequest = this.api.directory(page).subscribe({
      next: (result) => this.result.set(result),
      error: (error) => this.error.set(leadError(error)),
    });
  }

  close(): void {
    this.modal().nativeElement.close();
    this.listRequest?.unsubscribe();
    this.result.set(null);
    this.page = 1;
  }

  select(reminder: Reminder): void {
    this.close();
    this.editor().openId(reminder.crm_lead_id);
  }

  mark(reminder?: Reminder): void {
    if (this.busy()) return;
    const ids =
      this.result()
        ?.data.filter((item) => !item.invalidated_at && !item.read_at)
        .map((item) => item.id) ?? [];
    if (!ids.length || (reminder && !ids.includes(reminder.id))) return;
    const request: Observable<number> = reminder ? this.api.markRead(reminder.id) : this.api.markPageRead(ids);
    this.busy.set(true);
    this.error.set('');
    this.readRequest = request.subscribe({
      next: (count) => {
        this.busy.set(false);
        this.countRequest?.unsubscribe();
        this.unread.set(count);
        if (this.modal().nativeElement.open) this.load(this.page);
      },
      error: (error) => {
        this.busy.set(false);
        this.error.set(leadError(error));
      },
    });
  }
}
