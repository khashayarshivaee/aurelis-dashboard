import { Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { IonContent } from '@ionic/angular';

import { AuthService, errorMessage } from './auth.service';

@Component({
  selector: 'app-login',
  imports: [IonContent, ReactiveFormsModule],
  templateUrl: 'login.page.html',
  styleUrl: 'login.page.scss',
})
export class LoginPage {
  readonly angles = Array.from({ length: 31 }, (_, i) => (i - 15) * 3);
  private auth = inject(AuthService);
  private router = inject(Router);
  readonly message = this.auth.notice;
  readonly visible = signal(false);
  readonly busy = signal(false);
  readonly form = inject(FormBuilder).nonNullable.group({
    email: ['', [Validators.required, Validators.email, Validators.maxLength(255)]],
    password: ['', [Validators.required, Validators.maxLength(1024)]],
  });
  readonly fields = this.form.controls;
  async submit(): Promise<void> {
    if (this.busy()) return;
    this.form.markAllAsTouched();
    this.message.set('');
    if (this.form.invalid) return;
    this.busy.set(true);
    try {
      await this.auth.login(this.form.getRawValue());
      this.form.reset();
      this.visible.set(false);
      await this.router.navigateByUrl('/home', { replaceUrl: true });
    } catch (error) {
      this.message.set(errorMessage(error));
    } finally {
      this.busy.set(false);
    }
  }
}
