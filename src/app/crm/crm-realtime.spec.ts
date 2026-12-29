import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { AuthService } from '../auth/auth.service';
import { sessionInterceptor, sessionExpired } from '../auth/session.interceptor';
import { CrmRealtime } from './crm-realtime';
import { FollowUpService } from './follow-up.service';
import { remindersUrl } from './reminder.service';

const mocks = vi.hoisted(() => ({
  connect: vi.fn(),
  disconnect: vi.fn(),
  channel: vi.fn(),
  bind: vi.fn(),
  listen: vi.fn(),
  subscribed: vi.fn(),
}));
vi.mock('laravel-echo', () => ({
  default: class {
    connector = { pusher: { connection: { bind: mocks.bind } } };
    constructor(options: unknown) {
      mocks.connect(options);
    }
    private(channel: string) {
      mocks.channel(channel);
      return this;
    }
    listen(name: string, listener: unknown) {
      mocks.listen(name, listener);
      return this;
    }
    subscribed(fn: unknown) {
      mocks.subscribed(fn);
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

describe('CRM realtime', () => {
  const user = signal<{ id: number; role: string } | null>(null);
  const settings = {
    key: 'test',
    host: 'ws.example.test',
    port: 443,
    tls: true,
    channel: 'crm.reminders.5',
    lifetime_seconds: 120,
  };
  const event = { reminder_id: 9, lead_id: 8, revision: 1 };
  const refresh = vi.fn();
  let http: HttpTestingController;
  const config = () => http.expectOne(remindersUrl + '/realtime');
  beforeEach(() => {
    vi.clearAllMocks();
    user.set({ id: 5, role: 'administrator' });
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: { user } },
        provideHttpClient(withInterceptors([sessionInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    TestBed.inject(FollowUpService).changes.subscribe(refresh);
    TestBed.inject(CrmRealtime);
    TestBed.tick();
  });
  afterEach(() => {
    vi.useRealTimers();
    http.verify();
    document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
  });
  async function connect() {
    const count = mocks.subscribed.mock.calls.length;
    config().flush({ data: settings });
    await vi.waitFor(() => expect(mocks.subscribed).toHaveBeenCalledTimes(count + 1));
    mocks.subscribed.mock.lastCall![0]();
  }
  it('uses the authorized channel once and deduplicates valid events and reconnects', async () => {
    await connect();
    expect(mocks.channel).toHaveBeenCalledWith(settings.channel);
    expect(mocks.listen.mock.calls[0][0]).toBe('.reminder.created');
    expect(mocks.connect).toHaveBeenCalledOnce();
    const listener = mocks.listen.mock.calls[0][1];
    listener(event);
    listener(event);
    listener({ ...event, lead_id: 0, reminder_id: 10 });
    expect(refresh).toHaveBeenCalledTimes(2);
    window.dispatchEvent(new Event('focus'));
    expect(refresh).toHaveBeenCalledTimes(3);
    vi.useFakeTimers();
    mocks.bind.mock.calls[0][1]({ current: 'disconnected' });
    expect(mocks.disconnect).toHaveBeenCalledOnce();
    listener({ ...event, reminder_id: 11 });
    expect(refresh).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(1999);
    http.expectNone(remindersUrl + '/realtime');
    vi.advanceTimersByTime(1);
    vi.useRealTimers();
    await connect();
    mocks.listen.mock.lastCall![1](event);
    expect(refresh).toHaveBeenCalledTimes(4);
    user.set(null);
    TestBed.tick();
    expect(mocks.disconnect).toHaveBeenCalledTimes(2);
  });
  it('sends CSRF through the trusted interceptor and disconnects on authorization failure', async () => {
    await connect();
    document.cookie = 'XSRF-TOKEN=token; Path=/';
    const authorize = mocks.connect.mock.calls[0][0].channelAuthorization.customHandler;
    const done = vi.fn();
    authorize({ socketId: '1.2', channelName: 'private-crm.reminders.8' }, done);
    http.expectNone(remindersUrl + '/broadcasting/auth');
    authorize({ socketId: '1.2', channelName: 'private-crm.reminders.5' }, done);
    const req = http.expectOne(remindersUrl + '/broadcasting/auth');
    expect(req.request.headers.get('X-XSRF-TOKEN')).toBe('token');
    expect(req.request.body).toEqual({ socket_id: '1.2', channel_name: 'private-crm.reminders.5' });
    req.flush({}, { status: 403, statusText: 'Forbidden' });
    expect(mocks.disconnect).toHaveBeenCalledOnce();
    expect(done).not.toHaveBeenCalled();
    window.dispatchEvent(new Event('focus'));
    http.expectNone(remindersUrl + '/realtime');
  });
  it('stops at session expiry and never accepts another user’s channel', async () => {
    await connect();
    sessionExpired.next();
    expect(mocks.disconnect).toHaveBeenCalledOnce();
    user.set({ id: 6, role: 'administrator' });
    TestBed.tick();
    config().flush({ data: settings });
    user.set({ id: 6, role: 'staff' });
    TestBed.tick();
    expect(mocks.connect).toHaveBeenCalledOnce();
  });
  it('recovers REST on focus when realtime is disabled', () => {
    config().flush({ data: null });
    window.dispatchEvent(new Event('focus'));
    expect(refresh).toHaveBeenCalledOnce();
    config().flush({ data: null });
    expect(mocks.connect).not.toHaveBeenCalled();
  });
});
