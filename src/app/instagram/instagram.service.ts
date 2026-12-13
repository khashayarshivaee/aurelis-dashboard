import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { apiOrigin } from '../auth/session.interceptor';

export interface InstagramAccount {
  status: 'disconnected' | 'connected' | 'expired' | 'revoked';
  provider: 'facebook' | 'instagram' | null;
  facebook_page_name: string | null;
  facebook_page_id: string | null;
  profile_picture_url: string | null;
  biography: string | null;
  followers_count: number | null;
  follows_count: number | null;
  media_count: number | null;
  instagram_user_id: string | null;
  username: string | null;
  token_expires_at: string | null;
  last_synced_at: string | null;
}
export interface LinkedAccount {
  facebook_page_id: string;
  facebook_page_name: string;
  instagram_user_id: string;
  username: string;
}
export interface ConnectionInput {
  provider?: 'facebook' | 'instagram';
  facebook_page_id?: string;
  instagram_user_id: string;
  access_token: string;
}

const base = apiOrigin + '/api/v1/instagram/';

@Injectable({ providedIn: 'root' })
export class InstagramService {
  private http = inject(HttpClient);
  async status(): Promise<InstagramAccount> {
    return (await firstValueFrom(this.http.get<{ data: InstagramAccount }>(base + 'status'))).data;
  }
  discover(access_token: string): Promise<LinkedAccount[]> {
    return this.post('discover', { access_token });
  }
  connect(input: ConnectionInput): Promise<InstagramAccount> {
    return this.post('connect', input);
  }
  refresh(): Promise<InstagramAccount> {
    return this.post('refresh', {});
  }
  private async post<T>(action: 'connect' | 'discover' | 'refresh', input: object): Promise<T> {
    await firstValueFrom(this.http.get<void>(apiOrigin + '/sanctum/csrf-cookie'));
    return (await firstValueFrom(this.http.post<{ data: T }>(base + action, input))).data;
  }
}
