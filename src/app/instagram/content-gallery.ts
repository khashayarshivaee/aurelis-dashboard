import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, input, output, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { IonIcon } from '@ionic/angular';
import { heartOutline, chatbubbleOutline } from 'ionicons/icons';

import { InstagramAssetPipe } from './instagram-asset.pipe';
import { InstagramService, type GalleryPage, type Post, type SyncStatus } from './instagram.service';
import { MediaDetailComponent } from './media-detail';

@Component({
  selector: 'app-content-gallery',
  imports: [InstagramAssetPipe, DatePipe, ReactiveFormsModule, IonIcon, MediaDetailComponent],
  templateUrl: 'content-gallery.html',
  styleUrl: 'content-gallery.scss',
})
export class ContentGalleryComponent {
  private api = inject(InstagramService);
  private destroy = inject(DestroyRef);
  private timer?: ReturnType<typeof setTimeout>;
  private generation = 0;
  private applied: Record<string, string> = {};
  readonly admin = input.required<boolean>();
  readonly connectionChanged = output<void>();
  readonly icons = { heartOutline, chatbubbleOutline };
  readonly status = signal<SyncStatus | null>(null);
  readonly result = signal<GalleryPage | null>(null);
  readonly loading = signal(true);
  readonly starting = signal(false);
  readonly opening = signal(false);
  readonly selected = signal<Post | null>(null);
  readonly error = signal('');
  readonly broken = signal(new Set<string>());
  readonly syncing = computed(() => this.starting() || ['queued', 'running'].includes(this.status()?.state ?? ''));
  readonly filters = inject(FormBuilder).nonNullable.group({ search: '', type: '', from: '', to: '', sort: 'newest' });
  readonly mode = inject(FormBuilder).nonNullable.control('full');
  constructor() {
    this.destroy.onDestroy(() => clearTimeout(this.timer));
    void this.check(true);
  }
  async check(initial = false): Promise<void> {
    clearTimeout(this.timer);
    try {
      const status = await this.api.syncStatus();
      if (this.destroy.destroyed) return;
      const wasRunning = this.syncing();
      this.status.set(status);
      if (this.syncing()) this.poll();
      if (status.connection === 'disconnected') {
        this.result.set(null);
        this.loading.set(false);
        return;
      }
      if (wasRunning && !this.syncing()) await this.afterSync(status);
      else if (initial) await this.load();
    } catch {
      this.error.set('Unable to check synchronization. Try again.');
      this.loading.set(false);
    }
  }
  private async afterSync(status: SyncStatus): Promise<void> {
    this.connectionChanged.emit();
    if (status.state === 'success') {
      this.selected.set(null);
      this.result.set(null);
      this.mode.reset('full');
    }
    await this.load(1);
  }
  private poll(): void {
    clearTimeout(this.timer);
    if (!this.destroy.destroyed) this.timer = setTimeout(() => void this.check(), 2500);
  }
  async sync(): Promise<void> {
    if (
      !this.admin() ||
      this.syncing() ||
      this.status()?.refresh_allowed === false ||
      this.status()?.connection !== 'connected'
    )
      return;
    this.starting.set(true);
    this.error.set('');
    try {
      const status = await this.api.sync(this.mode.value);
      this.status.set(status);
      if (['queued', 'running'].includes(status.state)) this.poll();
      else await this.afterSync(status);
    } catch (error) {
      if (error instanceof HttpErrorResponse && error.status === 409) {
        await this.check(true);
      } else {
        this.error.set(
          error instanceof HttpErrorResponse && error.status === 429
            ? 'Too many sync requests. Wait a minute before retrying.'
            : 'Unable to start synchronization. Try again.',
        );
      }
    } finally {
      this.starting.set(false);
    }
  }
  apply(): void {
    const filters = this.filters.getRawValue();
    if (filters.from && filters.to && filters.from > filters.to) {
      this.error.set('Choose an end date on or after the start date.');
      return;
    }
    this.applied = Object.fromEntries(Object.entries(filters).filter(([, value]) => value));
    void this.load();
  }
  async load(page = 1): Promise<void> {
    const request = ++this.generation;
    this.loading.set(true);
    this.error.set('');
    try {
      const result = await this.api.media({ ...this.applied, page: String(page) });
      if (request === this.generation) {
        this.broken.set(new Set());
        this.result.set(result);
      }
    } catch {
      if (request === this.generation) this.error.set('Unable to load content. Try again.');
    } finally {
      if (request === this.generation) this.loading.set(false);
    }
  }
  async open(post: Post): Promise<void> {
    if (this.opening()) return;
    const request = this.generation;
    this.opening.set(true);
    this.error.set('');
    try {
      const detail = await this.api.detail(post.media_id);
      if (request === this.generation) this.selected.set(detail);
    } catch {
      if (request === this.generation) this.error.set('Post unavailable. Refresh the gallery and try again.');
    } finally {
      this.opening.set(false);
    }
  }
  unavailable(id: string): void {
    this.broken.update((items) => new Set(items).add(id));
  }
}
