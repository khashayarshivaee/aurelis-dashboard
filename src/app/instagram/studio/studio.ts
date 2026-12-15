import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import type { OnInit } from '@angular/core';
import { Component, computed, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { CalendarComponent, dubai, period, shift } from './calendar';
import {
  PublishingService,
  studioRoot,
  type Action,
  type Publication,
  type Capabilities,
  type Format,
  type View,
} from './publishing.service';

@Component({
  selector: 'app-studio',
  imports: [DatePipe, FormsModule, CalendarComponent],
  templateUrl: 'studio.html',
  styleUrl: 'studio.scss',
})
export class StudioComponent implements OnInit {
  private api = inject(PublishingService);
  readonly admin = input.required<boolean>();
  readonly username = input.required<string>();
  readonly views: View[] = ['overview', 'draft', 'scheduled', 'published', 'failed', 'calendar'];
  readonly view = signal<View>('overview');
  readonly caps = signal<Capabilities | null>(null);
  readonly handle = computed(() => this.caps()?.username || this.username());
  readonly eligible = computed(() => this.admin() && this.caps()?.types.includes(this.selected()?.type as Format));
  readonly posts = signal<Publication[]>([]);
  readonly selected = signal<Publication | null>(null);
  readonly error = signal('');
  readonly busy = signal(false);
  readonly message = signal('');
  readonly progress = signal<number | null>(null);
  readonly active = signal(0);
  readonly weekly = signal(false);
  readonly date = signal(dubai(new Date().toISOString()).slice(0, 10));
  readonly range = computed(() => period(this.date(), this.weekly()));
  readonly page = signal(1);
  readonly pages = signal(1);
  readonly asset = computed(() => this.selected()?.assets[this.active()]);
  readonly preview = computed(() => {
    const id = this.asset()?.id;
    return id && Number.isSafeInteger(id) && id > 0 ? studioRoot + 'assets/' + id : null;
  });
  caption = '';
  schedule = '';
  async ngOnInit(): Promise<void> {
    await this.load();
    if (this.admin() && !this.error()) await this.checkAccess();
  }
  async checkAccess(): Promise<void> {
    if (this.admin()) await this.run(async () => this.caps.set(await this.api.capabilities()));
  }
  private async run(task: () => Promise<void>) {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    this.message.set('');
    try {
      await task();
    } catch (e) {
      if (e instanceof HttpErrorResponse && e.status === 413) {
        this.error.set('File too large. Check the upload limit.');
        return;
      }
      const detail = e instanceof HttpErrorResponse && [409, 422].includes(e.status) ? e.error?.message : null;
      this.error.set(
        detail ||
          (e instanceof HttpErrorResponse && e.status === 429
            ? 'Too many requests. Wait a minute before retrying.'
            : 'Unable to complete this request. Refresh the studio and check the connection.'),
      );
    } finally {
      this.busy.set(false);
      this.progress.set(null);
    }
  }
  async load(view = this.view(), page = 1): Promise<void> {
    await this.run(async () => {
      const params: Record<string, string | number> = { page };
      if (view === 'calendar') Object.assign(params, this.range());
      else if (view !== 'overview') params['status'] = view;
      const result = await this.api.list(params);
      this.posts.set(result.data);
      this.page.set(page);
      this.pages.set(result.meta.last_page);
      this.view.set(view);
      this.selected.set(null);
    });
  }
  async navigate(offset: number, weekly = this.weekly()): Promise<void> {
    if (this.busy()) return;
    this.weekly.set(weekly);
    const date = this.date();
    if (weekly) this.date.set(shift(date, offset * 7));
    else if (offset) {
      const d = new Date(date.slice(0, 8) + '01');
      d.setUTCMonth(d.getUTCMonth() + offset);
      this.date.set(d.toISOString().slice(0, 10));
    }
    this.posts.set([]);
    await this.load('calendar');
  }
  private select(p: Publication) {
    this.selected.set(p);
    this.active.set(0);
    this.caption = p.caption ?? '';
    this.schedule = p.scheduled_at ? dubai(p.scheduled_at) : '';
  }
  async open(id: number): Promise<void> {
    await this.run(async () => this.select(await this.api.show(id)));
  }
  async create(type: Format): Promise<void> {
    const caps = this.caps();
    if (!this.admin() || !caps?.types.includes(type)) return;
    await this.run(async () => this.select(await this.api.create(type, caps.identity)));
  }
  async files(files: FileList | null): Promise<void> {
    const draft = this.selected();
    if (!this.admin() || !files?.length || draft?.status !== 'draft') return;
    await this.run(async () => {
      let p = draft;
      for (const file of Array.from(files)) {
        this.progress.set(0);
        p = await this.api.upload(p, file, (n) => this.progress.set(n));
        this.selected.set(p);
        this.active.set(p.assets.length - 1);
      }
      this.message.set('Media saved.');
    });
  }
  async move(direction: number): Promise<void> {
    const ids = this.selected()?.assets.map((a) => a.id) ?? [];
    const i = this.active(),
      j = i + direction;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    await this.command('order', { ids }, j);
  }
  async command(action: Action, fields: object = {}, index = 0): Promise<void> {
    const p = this.selected();
    if (!this.admin() || !p || this.busy()) return;
    if (['publish', 'retry', 'schedule'].includes(action) && !this.eligible()) return;
    if (
      ['publish', 'retry'].includes(action) &&
      !window.confirm('Publish this ' + p.type + ' to @' + this.handle() + ' now?')
    )
      return;
    if (
      ['cancel', 'delete', 'edit'].includes(action) &&
      !window.confirm(action === 'edit' ? 'Return to drafts and remove any schedule?' : 'Confirm ' + action + '?')
    )
      return;
    const data = ['schedule', 'publish', 'save'].includes(action)
      ? { caption: this.caption, ...(action === 'schedule' ? { scheduled_at: this.schedule } : {}) }
      : fields;
    let close = false;
    await this.run(async () => {
      const next = await this.api.change(p, action, data);
      if (['delete', 'cancel'].includes(action)) {
        this.selected.set(null);
        close = true;
        return;
      }
      if (['order', 'remove'].includes(action)) {
        this.selected.set(next);
        this.active.set(index);
      } else {
        this.select(next);
        this.message.set('Saved · ' + next.status);
      }
    });
    if (close) await this.load();
  }
}
