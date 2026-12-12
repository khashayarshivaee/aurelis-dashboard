import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { apiOrigin } from './session.interceptor';

export interface Account {
  id: number;
  name: string;
  email: string;
  role: 'administrator' | 'staff';
}
export interface Credentials {
  email: string;
  password: string;
}
interface AccountResponse {
  data: Account;
}
const base = apiOrigin + '/api/v1/auth/';
export function errorMessage(error: unknown): string {
  switch (error instanceof HttpErrorResponse ? error.status : 0) {
    case 401:
      return 'Your session has ended. Please sign in again.';
    case 403:
      return 'Access denied. Contact your administrator.';
    case 419:
      return 'Your security session expired. Please try again.';
    case 422:
      return 'Check your email address and password.';
    case 429:
      return 'Too many attempts. Please wait a minute and try again.';
    default:
      return 'Unable to reach AURELIS. Please try again.';
  }
}

@Injectable({ providedIn: 'root' })
export class AuthService {
  private http = inject(HttpClient);
  private account = signal<Account | null>(null);
  readonly user = this.account.asReadonly();
  readonly notice = signal('');
  private pending?: Promise<boolean>;

  restore(): Promise<boolean> {
    if (this.user()) return Promise.resolve(true);
    return (this.pending ??= this.loadSession().finally(() => {
      this.pending = undefined;
    }));
  }
  private async loadSession(): Promise<boolean> {
    try {
      const result = await firstValueFrom(this.http.get<AccountResponse>(base + 'me'));
      this.account.set(result.data);
      return true;
    } catch (error) {
      if (!(error instanceof HttpErrorResponse && error.status === 401)) this.notice.set(errorMessage(error));
      return false;
    }
  }
  private async csrf() {
    await firstValueFrom(this.http.get<void>(apiOrigin + '/sanctum/csrf-cookie'));
  }
  async login(credentials: Credentials): Promise<void> {
    await this.csrf();
    const result = await firstValueFrom(this.http.post<AccountResponse>(base + 'login', credentials));
    this.account.set(result.data);
    this.notice.set('');
  }
  async logout(): Promise<void> {
    try {
      await this.csrf();
      await firstValueFrom(this.http.post(base + 'logout', {}));
    } catch (error) {
      if (!(error instanceof HttpErrorResponse && [401, 403].includes(error.status))) throw error;
      this.notice.set(errorMessage(error));
    }
    this.account.set(null);
  }
}
