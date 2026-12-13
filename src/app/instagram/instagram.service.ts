import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { apiOrigin } from '../auth/session.interceptor';

export interface InstagramAccount {
  status: 'disconnected' | 'connected' | 'expired';
  instagram_user_id: string | null;
  username: string | null;
  token_expires_at: string | null;
  last_synced_at: string | null;
}
export interface ConnectionInput {
  instagram_user_id: string;
  access_token: string;
  token_expires_at: string | null;
}

const base = apiOrigin + '/api/v1/instagram/';

@Injectable({ providedIn: 'root' })
export class InstagramService {
  private http = inject(HttpClient);
  async status(): Promise<InstagramAccount> {
    return (await firstValueFrom(this.http.get<{ data: InstagramAccount }>(base + 'status'))).data;
  }
  async connect(input: ConnectionInput): Promise<InstagramAccount> {
    await firstValueFrom(this.http.get<void>(apiOrigin + '/sanctum/csrf-cookie'));
    return (await firstValueFrom(this.http.post<{ data: InstagramAccount }>(base + 'connect', input))).data;
  }
}
