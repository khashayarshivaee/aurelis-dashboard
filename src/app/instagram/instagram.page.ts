import { DatePipe } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { IonIcon } from '@ionic/angular';
import { logoInstagram, lockClosedOutline, shieldCheckmarkOutline } from 'ionicons/icons';

import { AuthService, errorMessage } from '../auth/auth.service';

import { AnalyticsComponent } from './analytics';
import { ContentGalleryComponent } from './content-gallery';
import { FeatureAccessComponent } from './feature-access';
import { InstagramAssetPipe } from './instagram-asset.pipe';
import { InstagramService, type InstagramAccount, type Promotion, type LinkedAccount } from './instagram.service';
import { StudioComponent } from './studio/studio';

@Component({
  selector: 'app-instagram',
  imports: [
    RouterLink,
    FeatureAccessComponent,
    StudioComponent,
    InstagramAssetPipe,
    AnalyticsComponent,
    ContentGalleryComponent,
    DatePipe,
    IonIcon,
    ReactiveFormsModule,
  ],
  templateUrl: 'instagram.page.html',
  styleUrl: 'instagram.page.scss',
})
export class InstagramPage {
  private destroyRef = inject(DestroyRef);
  private api = inject(InstagramService);
  private auth = inject(AuthService);
  readonly admin = computed(() => this.auth.user()?.role === 'administrator');
  readonly studio = signal(false);
  readonly unavailable = ['Media'];
  readonly icons = { logoInstagram, lockClosedOutline, shieldCheckmarkOutline };
  readonly failedAvatar = signal<string | null>(null);
  readonly account = signal<InstagramAccount | null>(null);
  readonly analytics = signal(false);
  readonly content = signal(false);
  readonly settings = signal(false);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly confirmed = signal(false);
  readonly unified = signal(true);
  readonly facebook = signal(false);
  readonly editing = signal(false);
  readonly preview = signal<Promotion | null>(null);
  readonly notice = signal('');
  readonly pages = signal<LinkedAccount[]>([]);
  readonly selected = signal('');
  #pendingToken = '';
  readonly form = inject(FormBuilder).nonNullable.group({
    instagram_user_id: ['', [Validators.required, Validators.pattern(/^[1-9][0-9]{0,31}$/)]],
    access_token: ['', [Validators.required, Validators.maxLength(4096), Validators.pattern(/^[A-Za-z0-9._~+/=-]+$/)]],
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.#pendingToken = '';
      this.form.controls.access_token.reset();
    });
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

  select(settings: boolean, content = false, analytics = false, studio = false): void {
    if (this.busy() || !this.account() || (settings && !this.admin())) return;
    this.edit(!this.account()?.instagram_user_id);
    this.error.set('');
    this.confirmed.set(false);
    this.settings.set(settings);
    this.content.set(content);
    this.analytics.set(analytics);
    this.studio.set(studio);
  }

  provider(facebook: boolean, unified = false): void {
    this.unified.set(unified);
    this.preview.set(null);
    this.notice.set('');
    this.facebook.set(facebook);
    this.error.set('');
    this.#pendingToken = '';
    this.pages.set([]);
    this.selected.set('');
    this.form.reset({ instagram_user_id: facebook ? '' : (this.account()?.instagram_user_id ?? '') });
  }

  edit(open: boolean): void {
    this.provider(false, true);
    this.editing.set(open);
  }
  async manage(action: 'preview' | 'promotion' | 'verify' | 'disconnect'): Promise<void> {
    const account = this.account();
    if (!this.admin() || this.busy() || !account) return;
    const epoch = account.epoch ?? 0;
    const preview = this.preview();
    if (action === 'promotion' && !preview) return;
    if (
      action === 'disconnect' &&
      !window.confirm(
        'Disconnect Instagram? Profile updates, media sync, publishing, Inbox sync and analytics refresh will stop. Scheduled posts cannot run while disconnected. Saved history will remain.',
      )
    )
      return;
    this.busy.set(true);
    this.error.set('');
    this.notice.set('');
    try {
      if (action === 'preview') {
        this.preview.set(await this.api.preview(epoch));
        return;
      }
      const payload =
        action === 'disconnect'
          ? { confirmed: true }
          : action === 'promotion'
            ? { confirmed: true, confirmation: preview?.confirmation }
            : {};
      const data =
        action === 'verify' && account.method !== 'unified'
          ? await this.api.refresh()
          : await this.api.manage(action, epoch, payload);
      this.account.set(data);
      this.edit(false);
      this.notice.set(
        action === 'disconnect'
          ? 'Instagram disconnected.'
          : action === 'verify'
            ? 'Connection verified.'
            : 'Unified Login is active.',
      );
    } catch (error) {
      this.preview.set(null);
      if (error instanceof HttpErrorResponse && (error.status === 409 || action === 'verify')) await this.load();
      this.error.set(this.message(error));
    } finally {
      this.busy.set(false);
    }
  }
  async refresh(): Promise<void> {
    if (!this.admin() || this.busy() || this.account()?.status !== 'connected') return;
    this.busy.set(true);
    this.confirmed.set(false);
    this.error.set('');
    try {
      this.account.set(await this.api.refresh());
    } catch (error) {
      if (error instanceof HttpErrorResponse && [409, 422].includes(error.status)) await this.load();
      this.error.set(this.message(error));
    } finally {
      this.busy.set(false);
    }
  }

  async submit(): Promise<void> {
    if (!this.admin() || this.busy() || !this.settings()) return;
    this.error.set('');
    const token = this.form.controls.access_token;
    const page = this.pages().find((item) => item.facebook_page_id === this.selected());
    if (this.pages().length && !page) return;
    if (!page) {
      token.markAsTouched();
      if (!this.facebook()) this.form.markAllAsTouched();
      if (token.invalid || (!this.facebook() && this.form.invalid)) return;
    }
    const access_token = this.#pendingToken || token.value;
    token.reset();
    this.#pendingToken = '';
    this.busy.set(true);
    try {
      if (this.unified()) {
        this.account.set(
          await this.api.manage('connect', this.account()?.epoch ?? 0, {
            instagram_user_id: this.form.controls.instagram_user_id.value,
            access_token,
          }),
        );
        this.edit(false);
        this.notice.set('Unified Login connected.');
        return;
      }
      if (this.facebook() && !page) {
        const pages = await this.api.discover(access_token);
        if (this.destroyRef.destroyed) return;
        if (!pages.length) {
          this.error.set('No linked professional accounts found. Check Page access and the Instagram connection.');
          return;
        }
        this.#pendingToken = access_token;
        this.pages.set(pages);
        if (pages.length === 1) this.selected.set(pages[0].facebook_page_id);
        return;
      }
      this.account.set(
        await this.api.connect(
          page
            ? {
                provider: 'facebook',
                facebook_page_id: page.facebook_page_id,
                instagram_user_id: page.instagram_user_id,
                access_token,
              }
            : { instagram_user_id: this.form.controls.instagram_user_id.value, access_token },
        ),
      );
      this.settings.set(false);
      this.confirmed.set(true);
    } catch (error) {
      this.error.set(this.message(error));
    } finally {
      if (!this.#pendingToken) {
        this.pages.set([]);
        this.selected.set('');
      }
      this.busy.set(false);
    }
  }

  private message(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      if ([401, 403, 419, 429].includes(error.status)) return errorMessage(error);
      if (error.status === 409) return 'The connection changed. Reload Settings and try again.';
      if (error.error?.reason === 'network') return 'Unable to reach Instagram. Please try again.';
      if (error.status >= 500) return 'Instagram verification is temporarily unavailable. Try again later.';
      if (error.status === 422) {
        const response = error.error;
        switch (response?.reason) {
          case 'missing_basic':
            return 'Grant instagram_basic to connect this account.';
          case 'missing_permissions':
            return 'Grant pages_show_list, pages_read_engagement and instagram_basic to the app.';
          case 'page_mismatch':
            return 'The linked account changed. Discover accounts again to reconnect.';
          case 'token_expired':
            return 'The access token has expired. Enter a new token.';
          case 'token_rejected':
            return 'Meta rejected the token. Reconnect with a valid token for the selected login method.';
          case 'permission_denied':
            return 'Instagram denied profile access. Check the permissions granted to the app.';
          case 'provider_rejected':
            return 'Instagram rejected the profile request. Check the app configuration.';
          case 'scoped_id':
          case 'id_mismatch': {
            const profile = response.verified_profile;
            const reason =
              response.reason === 'scoped_id'
                ? 'You entered the app-scoped ID.'
                : 'The Instagram user ID does not match.';
            if (
              /^[1-9][0-9]{0,31}$/.test(profile?.instagram_user_id ?? '') &&
              /^[A-Za-z0-9._]{1,30}$/.test(profile?.username ?? '')
            ) {
              return (
                reason +
                ' Instagram returned @' +
                profile.username +
                ' with user ID ' +
                profile.instagram_user_id +
                '. Confirm this account before re-entering the ID and token.'
              );
            }
            return reason;
          }
        }
        if (response?.errors?.access_token)
          return 'Check the access token format and enter the token without a Bearer prefix.';
        if (response?.errors?.instagram_user_id) return 'Check the Instagram user ID and enter the token again.';
        if (response?.errors?.account) return 'Instagram could not verify these credentials.';
        return 'Check the Instagram user ID and token. Enter the token again to retry.';
      }
    }
    if (!this.settings() && this.account()) return 'Refresh failed. Showing the last saved profile.';
    return this.settings()
      ? 'Unable to verify the account. Enter the token again to retry.'
      : 'Unable to load Instagram account details.';
  }
}
