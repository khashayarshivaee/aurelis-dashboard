import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import {
  closeOutline,
  gridOutline,
  lockClosedOutline,
  chevronBackOutline,
  chevronForwardOutline,
} from 'ionicons/icons';

import { AuthService } from '../auth/auth.service';

import { administration, workspace } from './navigation';

@Component({
  selector: 'app-sidebar',
  imports: [RouterLink, RouterLinkActive, IonIcon],
  templateUrl: 'sidebar.component.html',
  styleUrl: 'sidebar.component.scss',
})
export class SidebarComponent {
  readonly compact = input(false);
  readonly drawer = input(false);
  readonly collapseChange = output<void>();
  readonly dismiss = output<void>();
  readonly icons = { closeOutline, gridOutline, lockClosedOutline, chevronBackOutline, chevronForwardOutline };
  private auth = inject(AuthService);
  readonly groups = computed(() => [
    { title: 'Workspace', items: workspace },
    { title: 'Administration', items: administration(this.auth.user()?.role) },
  ]);
}
