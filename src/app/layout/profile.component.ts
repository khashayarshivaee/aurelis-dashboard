import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { chevronDownOutline, logOutOutline } from 'ionicons/icons';

import { AuthService, errorMessage } from '../auth/auth.service';

@Component({
  selector: 'app-profile',
  imports: [IonIcon],
  templateUrl: 'profile.component.html',
  styleUrl: 'profile.component.scss',
})
export class ProfileComponent {
  readonly auth = inject(AuthService);
  private router = inject(Router);
  readonly icons = { chevronDownOutline, logOutOutline };
  readonly initials = computed(() =>
    this.auth
      .user()
      ?.name.trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((word) => word.charAt(0))
      .join('')
      .toUpperCase(),
  );
  readonly busy = signal(false);
  readonly error = signal('');
  async logout(): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await this.auth.logout();
      await this.router.navigateByUrl('/login', { replaceUrl: true });
    } catch (error) {
      this.error.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
