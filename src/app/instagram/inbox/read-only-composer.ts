import { Component } from '@angular/core';
import { IonIcon } from '@ionic/angular';
import { attachOutline, paperPlaneOutline } from 'ionicons/icons';

@Component({
  selector: 'app-read-only-composer',
  imports: [IonIcon],
  styleUrl: 'read-only-composer.scss',
  template: `<footer aria-label="Read-only conversation">
    <ion-icon [icon]="icons.attachOutline" />
    <input disabled placeholder="Write a reply…" aria-label="Write a reply" />
    <small>Read only</small>
    <button disabled aria-label="Sending unavailable"><ion-icon [icon]="icons.paperPlaneOutline" /></button>
  </footer> `,
})
export class ReadOnlyComposerComponent {
  readonly icons = { attachOutline, paperPlaneOutline };
}
