import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, inject, signal } from '@angular/core';

import { failure, InboxService, type InboxConnection } from './inbox.service';

@Component({
  selector: 'app-inbox-connection',
  imports: [DatePipe],
  templateUrl: 'inbox-connection.html',
  styleUrl: 'inbox-connection.scss',
})
export class InboxConnectionComponent {
  private api = inject(InboxService);
  readonly connection = signal<InboxConnection | null>(null);
  readonly busy = signal(false);
  readonly editing = signal(false);
  readonly notice = signal('');
  readonly error = signal('');

  constructor() {
    void this.request();
  }

  submit(event: Event, input: HTMLInputElement): void {
    event.preventDefault();
    const token = input.value.trim();
    this.cancel(input);
    if (token) void this.request('connect', token);
    else this.error.set('Enter a Unified Login token.');
  }

  cancel(input: HTMLInputElement): void {
    input.value = '';
    this.editing.set(false);
  }

  async request(action?: 'connect' | 'verify' | 'disconnect', token?: string): Promise<void> {
    if (this.busy()) return;
    if (
      action === 'disconnect' &&
      !window.confirm(
        'Disconnect Unified Login? Inbox sync will use the existing Facebook Page connection. Saved messages will remain.',
      )
    )
      return;
    this.busy.set(true);
    this.notice.set('');
    this.error.set('');
    try {
      const current = this.connection();
      const data =
        action && current ? await this.api.changeConnection(action, current.epoch, token) : await this.api.connection();
      this.connection.set(data);
      if (action)
        this.notice.set(
          action === 'disconnect'
            ? 'Facebook Page is active. The next sync will check every conversation.'
            : action === 'verify'
              ? 'Inbox access verified.'
              : 'Unified Login connected. Start Sync in Inbox to import all available conversations.',
        );
    } catch (e) {
      if (e instanceof HttpErrorResponse && e.status === 409) this.connection.set(null);
      if (action === 'verify' && e instanceof HttpErrorResponse && e.status === 422) {
        this.connection.update((c) => (c ? { ...c, status: 'attention' } : null));
      }
      this.error.set(
        e instanceof HttpErrorResponse && e.status === 422
          ? 'Verification failed. Check the token, Instagram account and messaging access.'
          : failure(e),
      );
    } finally {
      this.busy.set(false);
    }
  }
}
