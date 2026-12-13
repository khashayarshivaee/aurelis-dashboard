import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { IonIcon } from '@ionic/angular';
import { logoInstagram, lockClosedOutline, shieldCheckmarkOutline } from 'ionicons/icons';

import { AuthService, errorMessage } from '../auth/auth.service';

import { InstagramService, type InstagramAccount } from './instagram.service';

@Component({
  selector: 'app-instagram',
  imports: [DatePipe, IonIcon, ReactiveFormsModule],
  templateUrl: 'instagram.page.html',
  styleUrl: 'instagram.page.scss',
})
export class InstagramPage {
  private api = inject(InstagramService);
  private auth = inject(AuthService);
  readonly admin = computed(() => this.auth.user()?.role === 'administrator');
  readonly unavailable = ['Content', 'Calendar', 'Media'];
  readonly icons = { logoInstagram, lockClosedOutline, shieldCheckmarkOutline };
  readonly account = signal<InstagramAccount | null>(null);
  readonly settings = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly confirmed = signal(false);
  readonly form = inject(FormBuilder).nonNullable.group({
    instagram_user_id: ['', [Validators.required, Validators.pattern(/^[1-9][0-9]{0,31}$/)]],
    access_token: ['', [Validators.required, Validators.maxLength(4096), Validators.pattern(/^[A-Za-z0-9._~+/=-]+$/)]],
    expiration: [''],
  });

  constructor() {
    void this.load();
  }

  async load(): Promise<void> {
    this.error.set('');
    try {
      this.account.set(await this.api.status());
    } catch (error) {
      this.error.set(this.message(error));
    }
  }

  select(settings: boolean): void {
    if (this.busy() || !this.account() || (settings && !this.admin())) return;
    this.form.reset({ instagram_user_id: this.account()?.instagram_user_id ?? '' });
    this.error.set('');
    this.confirmed.set(false);
    this.settings.set(settings);
  }

  async submit(): Promise<void> {
    if (!this.admin() || this.busy() || !this.settings()) return;
    this.form.markAllAsTouched();
    this.error.set('');
    if (this.form.invalid) return;
    const { instagram_user_id, access_token, expiration } = this.form.getRawValue();
    const expires = expiration ? new Date(expiration) : null;
    if (expires && !(expires.getTime() > Date.now())) {
      this.error.set('Choose a future expiry date or leave it blank.');
      return;
    }
    this.busy.set(true);
    this.form.controls.access_token.reset();
    try {
      this.account.set(
        await this.api.connect({ instagram_user_id, access_token, token_expires_at: expires?.toISOString() ?? null }),
      );
      this.settings.set(false);
      this.confirmed.set(true);
    } catch (error) {
      this.error.set(this.message(error));
    } finally {
      this.form.controls.access_token.reset();
      this.busy.set(false);
    }
  }

  private message(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      if ([401, 403, 419, 429].includes(error.status)) return errorMessage(error);
      if (error.status === 422)
        return 'Check the Instagram user ID, token and expiry date. Enter the token again to retry.';
    }
    return this.settings()
      ? 'Unable to verify the account. Enter the token again to retry.'
      : 'Unable to load Instagram account details.';
  }
}
