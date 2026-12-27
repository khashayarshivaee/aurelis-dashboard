import { provideHttpClient, withInterceptors, withNoXsrfProtection } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { AuthService } from '../../auth/auth.service';
import { sessionInterceptor } from '../../auth/session.interceptor';

import { InboxRealtime } from './inbox-realtime';
import { inboxRoot } from './inbox.service';

const config = {
  account_id: 1,
  channel: 'instagram.inbox.1.active',
  key: 'test',
  host: 'localhost',
  port: 8080,
  tls: false,
  lifetime_seconds: 1200,
};
const mocks = vi.hoisted(() => ({
  open: vi.fn(),
  disconnect: vi.fn(),
  subscribe: vi.fn(),
  listen: vi.fn(),
  bind: vi.fn(),
}));
vi.mock('laravel-echo', () => ({
  default: class {
    connector = { pusher: { connection: { bind: mocks.bind } } };
    constructor(options: unknown) {
      mocks.open(options);
    }
    private() {
      return this;
    }
    listen(name: string, listener: unknown) {
      mocks.listen(name, listener);
      return this;
    }
    subscribed(callback: unknown) {
      mocks.subscribe(callback);
      return this;
    }
    error() {
      return this;
    }
    disconnect() {
      mocks.disconnect();
    }
  },
}));
vi.mock('pusher-js', () => ({ default: class {} }));

describe('Private Inbox connection', () => {
  let live: InboxRealtime;
  let http: HttpTestingController;
  const user = signal<{ id: number; role: string } | null>(null);
  const refresh = vi.fn();
  beforeEach(() => {
    vi.clearAllMocks();
    user.set({ id: 7, role: 'administrator' });
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user } },
        provideHttpClient(withNoXsrfProtection(), withInterceptors([sessionInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    live = TestBed.inject(InboxRealtime);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    live.stop();
  });
  async function connect() {
    live.start(config, refresh);
    await vi.waitFor(() => expect(mocks.subscribe).toHaveBeenCalled());
    mocks.subscribe.mock.calls[0][0]();
  }
  it('allows staff on comments only and reconnects with deduplicated invalidations', async () => {
    user.set({ id: 7, role: 'staff' });
    const channel = 'instagram.comments.1.epoch';
    live.start({ ...config, channel }, refresh);
    await vi.waitFor(() => expect(mocks.subscribe).toHaveBeenCalled());
    mocks.subscribe.mock.calls[0][0]();
    expect(mocks.listen.mock.calls[0][0]).toBe('.comments.changed');
    const event = { event_id: 'one', account_id: 1, type: 'incoming' };
    const listener = mocks.listen.mock.calls[0][1];
    listener(event);
    listener(event);
    expect(refresh).toHaveBeenCalledTimes(2);
    mocks.subscribe.mock.calls[0][0]();
    expect(refresh).toHaveBeenCalledTimes(3);
    live.stop(refresh);
    listener({ ...event, event_id: 'two' });
    expect(refresh).toHaveBeenCalledTimes(3);
  });
  it('does not open a disabled or unauthorized socket', async () => {
    live.start(null, refresh);
    user.set({ id: 7, role: 'staff' });
    live.start(config, refresh);
    await Promise.resolve();
    expect(mocks.open).not.toHaveBeenCalled();
    expect(live.status()).toBe('Offline');
  });
  it('shares one private listener and deduplicates events across reconnects', async () => {
    await connect();
    live.start({ ...config }, refresh);
    expect(mocks.open).toHaveBeenCalledTimes(1);
    expect(live.status()).toBe('Live');
    const listener = mocks.listen.mock.calls[0][1];
    const change = { event_id: 'one', account_id: 1, conversation_id: 9, type: 'message' };
    listener(change);
    listener(change);
    listener({ ...change, account_id: 2, event_id: 'foreign' });
    expect(refresh).toHaveBeenCalledTimes(2);
    mocks.bind.mock.calls[0][1]({ current: 'connecting' });
    expect(live.status()).toBe('Reconnecting');
    mocks.subscribe.mock.calls[0][0]();
    expect(refresh).toHaveBeenCalledTimes(3);
    live.start({ ...config, account_id: 2, channel: 'instagram.inbox.2.new' }, refresh);
    expect(mocks.disconnect).toHaveBeenCalledTimes(1);
    listener({ ...change, event_id: 'late' });
    expect(refresh).toHaveBeenCalledTimes(3);
    await vi.waitFor(() => expect(mocks.open).toHaveBeenCalledTimes(2));
    user.set(null);
    TestBed.tick();
    expect(mocks.disconnect).toHaveBeenCalledTimes(2);
  });
  it('authorizes through the credentialed REST client and closes on denial', async () => {
    await connect();
    const handler = mocks.open.mock.calls[0][0].channelAuthorization.customHandler;
    const channelName = 'private-' + config.channel;
    handler({ socketId: '2.3', channelName }, vi.fn());
    const req = http.expectOne(inboxRoot + 'broadcasting/auth');
    expect(req.request.withCredentials).toBe(true);
    expect(req.request.body).toEqual({ channel_name: channelName, socket_id: '2.3' });
    req.flush({}, { status: 403, statusText: 'Forbidden' });
    expect(live.status()).toBe('Offline');
    expect(mocks.disconnect).toHaveBeenCalledTimes(1);
  });
  it('reconciles on browser resume and ignores callbacks after leaving', async () => {
    await connect();
    window.dispatchEvent(new Event('pageshow'));
    expect(refresh).toHaveBeenCalledTimes(2);
    live.stop(refresh);
    window.dispatchEvent(new Event('online'));
    mocks.subscribe.mock.calls[0][0]();
    expect(refresh).toHaveBeenCalledTimes(2);
  });
});
