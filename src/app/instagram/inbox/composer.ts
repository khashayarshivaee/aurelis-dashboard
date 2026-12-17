import {
  afterRenderEffect,
  Component,
  DestroyRef,
  ElementRef,
  viewChild,
  computed,
  effect,
  inject,
  input,
  signal,
} from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { attachOutline, paperPlaneOutline } from 'ionicons/icons';

import { InboxState } from './inbox.state';
import { invalidText } from './replies';

@Component({
  selector: 'app-inbox-composer',
  imports: [IonIcon],
  styleUrl: 'composer.scss',
  templateUrl: 'composer.html',
})
export class ComposerComponent {
  readonly thread = input.required<number>();
  readonly icons = { attachOutline, paperPlaneOutline };
  readonly replies = inject(InboxState).replies;
  readonly draft = computed(() => this.replies.draft(this.thread()));
  readonly types = computed(() => this.replies.eligibility(this.thread())?.supported_attachment_types ?? []);
  readonly limit = computed(() => this.replies.eligibility(this.thread())?.max_text_length ?? 1000);
  readonly disabled = computed(() => !!this.replies.reason(this.thread()) || this.replies.busy(this.thread()));
  readonly preview = signal('');
  readonly file = computed(() => this.draft().file);
  readonly invalid = computed(() => !this.file() && invalidText(this.draft().text, this.limit()));
  readonly field = viewChild<ElementRef<HTMLTextAreaElement>>('field');
  constructor() {
    // Mobile browsers can shrink the visual viewport without resizing the page.
    const viewport = window.visualViewport;
    const host = inject(ElementRef<HTMLElement>).nativeElement;
    const fitKeyboard = () => {
      const field = this.field()?.nativeElement;
      const bottom = host.parentElement?.getBoundingClientRect().bottom;
      if (!viewport || !bottom || viewport.scale !== 1) return;
      const overlap = Math.max(0, bottom - viewport.offsetTop - viewport.height);
      if (field === document.activeElement || overlap === 0) host.style.marginBottom = overlap + 'px';
    };
    viewport?.addEventListener('resize', fitKeyboard);
    viewport?.addEventListener('scroll', fitKeyboard);
    inject(DestroyRef).onDestroy(() => {
      viewport?.removeEventListener('resize', fitKeyboard);
      viewport?.removeEventListener('scroll', fitKeyboard);
    });
    afterRenderEffect(() => {
      this.draft();
      const input = this.field()?.nativeElement;
      if (input) {
        input.style.height = 'auto';
        input.style.height = input.scrollHeight + 'px';
      }
    });

    effect((cleanup) => {
      const file = this.file();
      const url = file ? URL.createObjectURL(file) : '';
      this.preview.set(url);
      if (url) cleanup(() => URL.revokeObjectURL(url));
    });
  }
  choose(input: HTMLInputElement): void {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const valid =
      this.types().includes(file.type) &&
      file.size > 0 &&
      file.size <= (file.type.startsWith('image/') ? 8000000 : 25000000);
    this.replies.edit(
      this.thread(),
      '',
      valid ? file : undefined,
      valid ? undefined : 'Choose a JPEG or PNG up to 8 MB, or a supported video up to 25 MB.',
    );
  }
  key(event: KeyboardEvent): void {
    if (
      event.key !== 'Enter' ||
      event.shiftKey ||
      event.isComposing ||
      event.keyCode === 229 ||
      window.matchMedia?.('(pointer: coarse)').matches
    )
      return;
    event.preventDefault();
    void this.replies.submit(this.thread());
  }
}
