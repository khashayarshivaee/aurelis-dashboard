import { DatePipe } from '@angular/common';
import {
  Component,
  computed,
  type ElementRef,
  input,
  output,
  signal,
  viewChild,
  type AfterViewInit,
} from '@angular/core';

import { InstagramAssetPipe } from './instagram-asset.pipe';
import type { Post } from './instagram.service';
import { MediaInsightsComponent } from './media-insights';

@Component({
  selector: 'app-media-detail',
  imports: [InstagramAssetPipe, DatePipe, MediaInsightsComponent],
  templateUrl: 'media-detail.html',
  styleUrl: 'media-detail.scss',
})
export class MediaDetailComponent implements AfterViewInit {
  readonly post = input.required<Post>();
  readonly dismiss = output<void>();
  readonly index = signal(0);
  readonly broken = signal(false);
  readonly slides = computed(() => (this.post().children?.length ? this.post().children! : [this.post()]));
  readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  ngAfterViewInit(): void {
    this.dialog().nativeElement.showModal();
  }
  move(delta: number): void {
    this.broken.set(false);
    this.index.update((i) => (i + delta + this.slides().length) % this.slides().length);
  }
}
