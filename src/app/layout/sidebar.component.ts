import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import {
  closeOutline,
  gridOutline,
  lockClosedOutline,
  peopleOutline,
  layersOutline,
  calendarOutline,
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
  readonly groups = computed(() => {
    const admin = this.auth.user()?.role === 'administrator';
    const jewellery = workspace.find((item) => item.label === 'Jewellery')!;
    const modules = workspace.filter((item) => item !== jewellery);
    return [
      {
        title: 'Workspace',
        items:
          this.auth.user()?.role === 'administrator'
            ? [
                { label: 'Customers', icon: peopleOutline, route: '/home/crm/customers' },
                { label: 'Sales Pipeline', icon: layersOutline, route: '/home/crm/leads' },
                { label: 'Follow-ups', icon: calendarOutline, route: '/home/crm/follow-ups' },
                ...modules,
              ]
            : modules,
      },
      ...(admin
        ? [
            {
              title: jewellery.label,
              items: [{ label: 'Diamond Catalog', icon: jewellery.icon, route: '/home/jewellery/diamonds' }],
            },
          ]
        : []),
      { title: 'Administration', items: administration(this.auth.user()?.role) },
    ];
  });
}
