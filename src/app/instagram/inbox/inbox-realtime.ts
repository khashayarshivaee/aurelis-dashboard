import { HttpClient } from '@angular/common/http';
import { DestroyRef, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import type Echo from 'laravel-echo';
import { fromEvent, merge } from 'rxjs';

import { AuthService } from '../../auth/auth.service';
import { sessionActivity, apiOrigin } from '../../auth/session.interceptor';

import { inboxRoot, type LiveConfig } from './inbox.service';

export interface Change {
  event_id: string;
  type: 'recovery' | 'read' | 'summary' | 'message';
  account_id: number;
  conversation_id: number;
}
type Refresh = (change?: Change) => void;
type Status = 'Live' | 'Connecting' | 'Reconnecting' | 'Offline';

@Injectable({ providedIn: 'root' })
export class InboxRealtime {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private socket?: Echo<'reverb'>;
  private epoch = 0;
  private config?: LiveConfig;
  private refresh?: Refresh;
  private owner?: number;
  private expires?: ReturnType<typeof setTimeout>;
  private retry?: ReturnType<typeof setTimeout>;
  private delay = 2000;
  private seen = new Set<string>();
  readonly status = signal<Status>('Offline');

  constructor() {
    effect(() => {
      const user = this.auth.user();
      if (
        !user ||
        (user.role !== 'administrator' && !this.config?.channel.startsWith('instagram.comments.')) ||
        user.id !== this.owner
      )
        untracked(() => this.stop());
    });
    sessionActivity.pipe(takeUntilDestroyed()).subscribe((state) => {
      if (state === 'denied') this.stop();
      else if (this.config) this.renew();
    });
    fromEvent(window, 'offline')
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.disconnect());
    merge(fromEvent(window, 'online'), fromEvent(window, 'pageshow'), fromEvent(document, 'visibilitychange'))
      .pipe(takeUntilDestroyed())
      .subscribe(() => {
        if (!this.config || document.hidden || !navigator.onLine) return;
        if (!this.socket && !this.retry) void this.connect();
        this.refresh?.();
      });
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  start(config: LiveConfig | null | undefined, refresh: Refresh): void {
    const user = this.auth.user();
    if (!config || !user || (user.role !== 'administrator' && !config.channel.startsWith('instagram.comments.'))) {
      this.stop(refresh);
      return;
    }
    if (this.refresh === refresh && JSON.stringify(this.config) === JSON.stringify(config)) return;
    this.stop();
    this.config = config;
    this.owner = user.id;
    this.refresh = refresh;
    this.renew();
    void this.connect();
  }

  private renew() {
    clearTimeout(this.expires);
    this.expires = setTimeout(() => this.stop(), Math.max(1, this.config!.lifetime_seconds) * 1000);
  }

  private disconnect() {
    ++this.epoch;
    clearTimeout(this.retry);
    this.retry = undefined;
    this.socket?.disconnect();
    this.socket = undefined;
    this.status.set('Offline');
  }

  stop(refresh?: Refresh): void {
    if (refresh && refresh !== this.refresh) return;
    this.disconnect();
    clearTimeout(this.expires);
    this.refresh = undefined;
    this.config = undefined;
    this.owner = undefined;
    this.seen.clear();
    this.delay = 2000;
  }

  private reconnect() {
    this.disconnect();
    if (!this.config || !navigator.onLine) return;
    this.status.set('Reconnecting');
    this.retry = setTimeout(() => {
      this.retry = undefined;
      void this.connect();
    }, this.delay);
    this.delay = Math.min(60000, this.delay * 2);
  }

  private async connect() {
    const config = this.config;
    if (!config || !navigator.onLine) return;
    const comments = config.channel.startsWith('instagram.comments.');
    const epoch = ++this.epoch;
    const valid = () => epoch === this.epoch;
    this.status.set(this.delay === 2000 ? 'Connecting' : 'Reconnecting');
    try {
      const [{ default: Echo }, { default: Pusher }] = await Promise.all([import('laravel-echo'), import('pusher-js')]);
      if (!valid()) return;
      const socket = new Echo<'reverb'>({
        broadcaster: 'reverb',
        Pusher,
        key: config.key,
        wsHost: config.host,
        wsPort: config.port,
        wssPort: config.port,
        forceTLS: config.tls,
        enabledTransports: ['ws', 'wss'],
        disableStats: true,
        withoutInterceptors: true,
        channelAuthorization: {
          customHandler: ({ socketId, channelName }, done) => {
            if (!valid() || channelName !== 'private-' + config.channel) return;
            this.http
              .post<{ auth: string }>(
                (comments ? apiOrigin + '/api/v1/instagram/comments/' : inboxRoot) + 'broadcasting/auth',
                { socket_id: socketId, channel_name: channelName },
                { timeout: 10000 },
              )
              .subscribe({
                next: (result) => {
                  if (valid()) done(null, result);
                },
                error: (error) => {
                  if (!valid()) return;
                  if ([401, 403, 409, 419].includes(error.status)) this.stop();
                  else this.reconnect();
                },
              });
          },
        },
      });
      this.socket = socket;
      socket.connector.pusher.connection.bind('state_change', ({ current }: { current: string }) => {
        if (!valid()) return;
        if (current === 'failed' || current === 'disconnected') this.reconnect();
        else if (current === 'unavailable') this.status.set('Offline');
        else if (current === 'connecting') this.status.set('Reconnecting');
      });
      socket
        .private(config.channel)
        .listen(comments ? '.comments.changed' : '.inbox.changed', (event: Change) => {
          if (
            !valid() ||
            !event ||
            event.account_id !== config.account_id ||
            (!comments && (!Number.isSafeInteger(event.conversation_id) || event.conversation_id < 1)) ||
            !event.event_id ||
            this.seen.has(event.event_id)
          )
            return;
          this.seen.add(event.event_id);
          if (this.seen.size > 512) this.seen.delete(this.seen.values().next().value!);
          if (!document.hidden) this.refresh?.(comments ? undefined : event);
        })
        .subscribed(() => {
          if (!valid()) return;
          this.delay = 2000;
          this.status.set('Live');
          if (!document.hidden) this.refresh?.();
        })
        .error(() => {
          if (valid()) this.reconnect();
        });
    } catch {
      if (valid()) this.reconnect();
    }
  }
}
