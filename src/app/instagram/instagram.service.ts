import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { apiOrigin } from '../auth/session.interceptor';

export type Capabilities = Record<
  'profile' | 'media' | 'publishing' | 'inbox' | 'comments' | 'analytics' | 'webhooks',
  string
>;
export interface Promotion {
  confirmation: string;
  capabilities: Capabilities;
  username: string;
}
export interface InstagramAccount {
  method?: 'unified' | 'facebook' | 'instagram' | null;
  epoch?: number;
  verified_at?: string | null;
  can_promote?: boolean;
  capabilities?: Capabilities;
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

export interface Asset {
  media_id: string;
  media_type: 'IMAGE' | 'VIDEO' | 'CAROUSEL_ALBUM' | null;
  media_url: string | null;
  thumbnail_url: string | null;
}
export interface Post extends Asset {
  kind: 'image' | 'video' | 'reel' | 'carousel' | null;
  media_product_type: string | null;
  like_count: number | null;
  comments_count: number | null;
  caption: string | null;
  published_at: string | null;
  permalink: string | null;
  children?: Asset[];
}
export interface GalleryPage {
  data: Post[];
  meta: { current_page: number; last_page: number; total: number };
}
export interface SyncStatus {
  refresh_allowed?: boolean;
  state: 'idle' | 'queued' | 'running' | 'success' | 'failed' | 'rate_limited' | 'expired' | 'revoked';
  total: number;
  processed: number;
  connection: InstagramAccount['status'];
  last_synced_at: string | null;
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
  preview(epoch: number): Promise<Promotion> {
    return this.post('connection/promotion', { epoch });
  }
  manage(
    action: 'connect' | 'promotion' | 'disconnect' | 'verify',
    epoch: number,
    input: object = {},
  ): Promise<InstagramAccount> {
    return this.post(`connection/${action}`, { epoch, ...input });
  }
  refresh(): Promise<InstagramAccount> {
    return this.post('refresh', {});
  }
  media(params: Record<string, string>): Promise<GalleryPage> {
    return firstValueFrom(this.http.get<GalleryPage>(base + 'media', { params }));
  }
  async detail(id: string): Promise<Post> {
    if (!/^[1-9][0-9]{0,31}$/.test(id)) throw new Error('Invalid media identifier');
    return (await firstValueFrom(this.http.get<{ data: Post }>(base + 'media/' + id))).data;
  }
  async syncStatus(): Promise<SyncStatus> {
    return (await firstValueFrom(this.http.get<{ data: SyncStatus }>(base + 'media/sync-status'))).data;
  }
  sync(mode: string): Promise<SyncStatus> {
    return this.post('media/sync', { mode });
  }
  private async post<T>(
    action:
      | 'connect'
      | 'discover'
      | 'refresh'
      | 'media/sync'
      | 'connection/promotion'
      | 'connection/disconnect'
      | 'connection/verify'
      | 'connection/connect',
    input: object,
  ): Promise<T> {
    await firstValueFrom(this.http.get<void>(apiOrigin + '/sanctum/csrf-cookie'));
    return (await firstValueFrom(this.http.post<{ data: T }>(base + action, input))).data;
  }
}
