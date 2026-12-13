import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { arrowForwardOutline, timeOutline, lockClosedOutline } from 'ionicons/icons';

import { AuthService } from '../auth/auth.service';
import { workspace } from '../layout/navigation';

import { OverviewStatisticsComponent } from './overview-statistics.component';

@Component({
  selector: 'app-home',
  templateUrl: 'home.page.html',
  styleUrls: ['home.page.scss'],
  imports: [RouterLink, IonIcon, OverviewStatisticsComponent],
})
export class HomePage {
  readonly auth = inject(AuthService);
  readonly modules = workspace;
  readonly icons = { arrowForwardOutline, timeOutline, lockClosedOutline };
}
