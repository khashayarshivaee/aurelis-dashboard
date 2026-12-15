import {
  HttpBackend,
  HttpEventType,
  HttpXhrBackend,
  provideHttpClient,
  withInterceptors,
  withNoXsrfProtection,
} from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed, type ComponentFixture } from '@angular/core/testing';

import { sessionInterceptor } from '../../auth/session.interceptor';

import { dubai, period } from './calendar';
import { PublishingService, studioRoot, type Publication } from './publishing.service';
import { StudioComponent } from './studio';

describe('Publishing Studio', () => {
  let http: HttpTestingController;
  let fixture: ComponentFixture<StudioComponent>;
  let page: StudioComponent;
  let root: HTMLElement;
  const draft: Publication = {
    id: 1,
    revision: 1,
    type: 'carousel',
    status: 'draft',
    assets: [],
    caption: null,
    created_at: '2026-01-31T21:00:00Z',
    error: null,
    scheduled_at: null,
    published_at: null,
  };
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withNoXsrfProtection(), withInterceptors([sessionInterceptor])),
        provideHttpClientTesting(),
        { provide: HttpXhrBackend, useExisting: HttpBackend },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(StudioComponent);
    page = fixture.componentInstance;
    root = fixture.nativeElement;
  });
  afterEach(() => {
    http.verify();
    vi.restoreAllMocks();
    document.cookie = 'XSRF-TOKEN=; Max-Age=0; Path=/';
  });
  async function init(admin = true, stories = false): Promise<void> {
    fixture.componentRef.setInput('admin', admin);
    fixture.componentRef.setInput('username', 'studio');
    fixture.detectChanges();
    http.expectOne(studioRoot + 'posts?page=1').flush({ data: [draft], meta: { last_page: 1 } });
    if (admin) {
      await vi.waitFor(() => expect(page.posts()).toHaveLength(1));
      http.expectOne(studioRoot + 'capabilities').flush({
        data: {
          identity: 'facebook:123:0',
          types: stories ? ['carousel', 'post', 'reel', 'story'] : ['carousel', 'post', 'reel'],
          video_mb: 500,
          image_mb: 8,
          used: 1,
          total: 8,
        },
      });
    }
    await vi.waitFor(() => expect(page.busy()).toBe(false));
    fixture.detectChanges();
  }
  it('shows history only for staff', async () => {
    await init(false);
    await page.create('post');
    expect(root.textContent).not.toContain('Create a draft');
    expect(root.textContent).toContain('carousel');
  });
  it('creates eligible formats and uploads with CSRF, progress and private preview', async () => {
    await init();
    await page.create('story');
    const creating = page.create('carousel');
    const req = http.expectOne(studioRoot + 'posts');
    expect(req.request.body).toEqual({ type: 'carousel', identity: 'facebook:123:0' });
    req.flush({ data: draft });
    await creating;
    document.cookie = 'XSRF-TOKEN=sample; Path=/';
    const files = [new File(['test'], 'test.jpg')] as unknown as FileList;
    const upload = page.files(files);
    const request = http.expectOne(studioRoot + 'posts/1/upload');
    expect(request.request.withCredentials).toBe(true);
    expect(request.request.headers.get('X-XSRF-TOKEN')).toBe('sample');
    expect(request.request.body.get('revision')).toBe('1');
    request.event({ type: HttpEventType.UploadProgress, loaded: 40, total: 100 });
    expect(page.progress()).toBe(40);
    request.flush({ data: { ...draft, revision: 2, assets: [{ id: 7, kind: 'image' }] } });
    await upload;
    fixture.detectChanges();
    expect(root.querySelector('img')?.src).toBe(studioRoot + 'assets/7');
    expect(root.querySelector('img')?.crossOrigin).toBe('use-credentials');
  });
  it.each([
    ['photo.jpg', 'image/jpeg', 'image'],
    ['video.mp4', 'video/mp4', 'video'],
    ['video.mov', 'video/quicktime', 'video'],
  ])('creates, previews and schedules a Facebook Story with %s', async (name, mime, kind) => {
    await init(true, true);
    expect(root.textContent).toContain('+ story');
    const creating = page.create('story');
    const create = http.expectOne(studioRoot + 'posts');
    expect(create.request.body).toEqual({ type: 'story', identity: 'facebook:123:0' });
    const story = { ...draft, type: 'story' };
    create.flush({ data: story });
    await creating;
    fixture.detectChanges();
    expect(root.querySelector('textarea')).toBeNull();
    expect(root.querySelector<HTMLInputElement>('input[type=file]')?.accept).toContain(mime);
    const file = new File(['original'], name, { type: mime });
    const upload = page.files([file] as unknown as FileList);
    const request = http.expectOne(studioRoot + 'posts/1/upload');
    expect(request.request.body.get('file')).toBe(file);
    const attached = { ...story, revision: 2, assets: [{ id: 7, kind }] };
    request.flush({ data: attached });
    await upload;
    fixture.detectChanges();
    expect(root.querySelector<HTMLMediaElement>(kind === 'image' ? 'img' : 'video')?.src).toBe(studioRoot + 'assets/7');
    expect(root.querySelector('input[type=file]')).toBeNull();
    page.schedule = '2030-01-01T10:00';
    const scheduling = page.command('schedule');
    const schedule = http.expectOne(studioRoot + 'posts/1/schedule');
    expect(schedule.request.body.scheduled_at).toBe(page.schedule);
    schedule.flush({ data: { ...attached, status: 'scheduled', scheduled_at: '2030-01-01T06:00:00Z' } });
    await scheduling;
    expect(page.selected()?.status).toBe('scheduled');
  });
  it('offers original MOV and MP4 files and displays a safe rejection', async () => {
    await init();
    page.selected.set({ ...draft, type: 'reel' });
    fixture.detectChanges();
    const picker = root.querySelector<HTMLInputElement>('input[type=file]')!;
    expect(picker.accept).toContain('video/quicktime');
    expect(picker.accept).toContain('video/mp4');
    expect(root.textContent).toContain('500 MiB');
    const file = new File(['original bytes'], 'original.mov', { type: 'video/quicktime' });
    const upload = page.files([file] as unknown as FileList);
    const req = http.expectOne(studioRoot + 'posts/1/upload');
    expect(req.request.body.get('file')).toBe(file);
    req.flush({ data: { ...draft, type: 'reel', assets: [{ id: 7, kind: 'video' }] } });
    await upload;
    fixture.detectChanges();
    expect(root.querySelector('video')?.src).toBe(studioRoot + 'assets/7');
    page.selected.set({ ...draft, status: 'failed', error: 'Instagram could not process this media.' });
    fixture.detectChanges();
    expect(root.querySelector('[role=alert]')?.textContent).toContain('Instagram could not process');
  });
  it('orders media, preserves caption and confirms immediate publication', async () => {
    await init();
    const assets: Publication['assets'] = [
      { id: 1, kind: 'image' },
      { id: 2, kind: 'video' },
    ];
    page.selected.set({ ...draft, assets });
    page.caption = 'Pearls #editorial';
    const move = page.move(1);
    const req = http.expectOne(studioRoot + 'posts/1/order');
    expect(req.request.body.ids).toEqual([2, 1]);
    req.flush({ data: { ...draft, assets: assets.reverse(), revision: 2 } });
    await move;
    expect(page.caption).toContain('#editorial');
    vi.spyOn(window, 'confirm').mockReturnValue(false);
    await page.command('publish');
    const saving = page.command('save');
    const save = http.expectOne(studioRoot + 'posts/1/save');
    expect(save.request.body.revision).toBe(2);
    save.flush({ message: 'This publication changed.' }, { status: 409, statusText: 'Conflict' });
    await saving;
    expect(page.error()).toContain('changed');
    expect(page.busy()).toBe(false);
  });
  it('uses the Dubai date across a UTC day boundary and renders week and month', async () => {
    await init();
    expect(dubai('2026-01-31T21:00:00Z')).toBe('2026-02-01T01:00');
    expect(period('2026-02-01', true)).toEqual({ from: '2026-01-26', to: '2026-02-02' });
    page.date.set('2026-02-01');
    for (const week of [true, false]) {
      const nav = page.navigate(0, week);
      const req = http.expectOne((r) => r.params.get('from') === '2026-01-26');
      req.flush({ data: [{ ...draft, status: 'scheduled', scheduled_at: draft.created_at }], meta: { last_page: 1 } });
      await nav;
      fixture.detectChanges();
      expect(root.querySelectorAll('app-studio-calendar time')).toHaveLength(week ? 7 : 42);
      expect(root.textContent).toContain('01:00');
    }
    page.selected.set(draft);
    page.schedule = '2026-02-01T01:00';
    const send = page.command('schedule');
    const request = http.expectOne(studioRoot + 'posts/1/schedule');
    expect(request.request.body.scheduled_at).toBe(page.schedule);
    request.flush({ data: { ...draft, status: 'scheduled', scheduled_at: draft.created_at } });
    await send;
    expect(page.schedule).toBe('2026-02-01T01:00');
  });
});
it('resolves the studio upload backend with application HTTP providers', () => {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(withNoXsrfProtection(), withInterceptors([sessionInterceptor]))],
  });
  expect(TestBed.inject(PublishingService)).toBeTruthy();
});
