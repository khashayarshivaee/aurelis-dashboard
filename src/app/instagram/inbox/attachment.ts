import { Component, computed, effect, input, signal } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { documentOutline, closeOutline, imageOutline, playCircleOutline } from 'ionicons/icons';

import { threadUrl, type Attachment } from './inbox.service';

@Component({
  selector: 'app-inbox-attachment',
  imports: [IonIcon],
  templateUrl: 'attachment.html',
  styleUrl: 'attachment.scss',
})
export class AttachmentComponent {
  readonly asset = input.required<Attachment>();
  readonly thread = input.required<number>();
  readonly icons = { documentOutline, closeOutline, imageOutline, playCircleOutline };
  readonly failed = signal(false);
  readonly opened = signal(false);
  constructor() {
    effect(() => {
      this.asset();
      this.failed.set(false);
    });
  }
  readonly url = computed(() => threadUrl(this.thread()) + '/attachments/' + this.asset().id);
}
