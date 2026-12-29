import { DestroyRef, effect, inject, Injectable, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type Echo from 'laravel-echo';
import { fromEvent, merge, Subscription } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { sessionActivity, sessionExpired } from '../auth/session.interceptor';
import { FollowUpService } from './follow-up.service';
import { ReminderService, type RealtimeSettings } from './reminder.service';

interface ReminderEvent {
  reminder_id: number;
  lead_id: number;
  revision: number;
}

@Injectable({ providedIn: 'root' })
export class CrmRealtime {
  private auth = inject(AuthService);
  private api = inject(ReminderService);
  private updates = inject(FollowUpService);
  private socket?: Echo<'reverb'>;
  private owner?: number;
  private epoch = 0;
  private requests = new Subscription();
  private retry?: ReturnType<typeof setTimeout>;
  private expires?: ReturnType<typeof setTimeout>;
  private delay = 2000;
  private lifetime = 0;
  private seen = new Set<number>();
  private connecting = false;
  private denied = false;

  constructor() {
    effect(() => {
      const user = this.auth.user();
      const id = user?.role === 'administrator' ? user.id : undefined;
      untracked(() => {
        if (id === this.owner) return;
        this.stop();
        if (id && Number.isSafeInteger(id) && id > 0) {
          this.owner = id;
          this.connect();
        }
      });
    });
    sessionExpired.pipe(takeUntilDestroyed()).subscribe(() => this.stop());
    sessionActivity.pipe(takeUntilDestroyed()).subscribe((state) => {
      if (state === 'active' && this.lifetime) this.renew();
    });
    fromEvent(window, 'offline')
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.disconnect());
    merge(
      fromEvent(window, 'focus'),
      fromEvent(window, 'online'),
      fromEvent(window, 'pageshow'),
      fromEvent(document, 'visibilitychange'),
    )
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        if (!this.owner || document.hidden || !navigator.onLine) return;
        this.updates.changes.next();
        if (!this.socket && !this.connecting && !this.retry && !this.denied) this.connect();
      });
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  private renew(): void {
    clearTimeout(this.expires);
    this.expires = setTimeout(() => this.stop(), this.lifetime * 1000);
  }

  private disconnect(): void {
    ++this.epoch;
    clearTimeout(this.retry);
    this.retry = undefined;
    this.requests.unsubscribe();
    this.requests = new Subscription();
    this.socket?.disconnect();
    this.socket = undefined;
    this.connecting = false;
  }

  private stop(): void {
    this.disconnect();
    clearTimeout(this.expires);
    this.owner = undefined;
    this.lifetime = 0;
    this.delay = 2000;
    this.denied = false;
    this.seen.clear();
  }

  private reconnect(): void {
    this.disconnect();
    if (!this.owner || !navigator.onLine) return;
    this.retry = setTimeout(() => {
      this.retry = undefined;
      this.connect();
    }, this.delay);
    this.delay = Math.min(60000, this.delay * 2);
  }

  private failed(status: number): void {
    if ([401, 403, 419].includes(status)) {
      this.disconnect();
      this.denied = true;
    } else this.reconnect();
  }

  private connect(): void {
    if (!this.owner || !navigator.onLine || this.connecting || this.socket || this.denied) return;
    this.connecting = true;
    const epoch = ++this.epoch;
    this.requests.add(
      this.api.settings().subscribe({
        next: (settings) => {
          if (
            !settings ||
            settings.channel !== 'crm.reminders.' + this.owner ||
            !settings.key ||
            !settings.host ||
            !Number.isInteger(settings.port) ||
            settings.port < 1 ||
            settings.port > 65535 ||
            typeof settings.tls !== 'boolean' ||
            !Number.isSafeInteger(settings.lifetime_seconds) ||
            settings.lifetime_seconds < 1
          ) {
            this.connecting = false;
            return;
          }
          this.lifetime = settings.lifetime_seconds;
          this.renew();
          void this.subscribe(settings, epoch);
        },
        error: (error) => this.failed(error.status),
      }),
    );
  }

  private async subscribe(settings: RealtimeSettings, epoch: number): Promise<void> {
    const valid = () =>
      epoch === this.epoch && this.auth.user()?.id === this.owner && this.auth.user()?.role === 'administrator';
    try {
      const [{ default: Echo }, { default: Pusher }] = await Promise.all([import('laravel-echo'), import('pusher-js')]);
      if (!valid()) return;
      const socket = new Echo<'reverb'>({
        broadcaster: 'reverb',
        Pusher,
        key: settings.key,
        wsHost: settings.host,
        wsPort: settings.port,
        wssPort: settings.port,
        forceTLS: settings.tls,
        enabledTransports: ['ws', 'wss'],
        disableStats: true,
        withoutInterceptors: true,
        channelAuthorization: {
          customHandler: ({ socketId, channelName }, done) => {
            if (!valid() || channelName !== 'private-' + settings.channel) return;
            this.requests.add(
              this.api.authorize(socketId, channelName).subscribe({
                next: (result) => {
                  if (valid()) done(null, result);
                },
                error: (error) => {
                  if (valid()) this.failed(error.status);
                },
              }),
            );
          },
        },
      });
      this.socket = socket;
      this.connecting = false;
      socket.connector.pusher.connection.bind('state_change', ({ current }: { current: string }) => {
        if (valid() && ['unavailable', 'failed', 'disconnected'].includes(current)) this.reconnect();
      });
      socket
        .private(settings.channel)
        .listen('.reminder.created', (event: ReminderEvent) => {
          if (
            !valid() ||
            !event ||
            ![event.reminder_id, event.lead_id, event.revision].every((id) => Number.isSafeInteger(id) && id > 0) ||
            this.seen.has(event.reminder_id)
          )
            return;
          this.seen.add(event.reminder_id);
          if (this.seen.size > 512) this.seen.delete(this.seen.values().next().value!);
          if (!document.hidden) this.updates.changes.next();
        })
        .subscribed(() => {
          if (!valid()) return;
          this.delay = 2000;
          this.updates.changes.next();
        })
        .error(() => {
          if (valid()) this.reconnect();
        });
    } catch {
      if (valid()) this.reconnect();
    }
  }
}
