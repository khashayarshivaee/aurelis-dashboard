import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';

import { errorMessage } from '../../auth/auth.service';
import { apiOrigin } from '../../auth/session.interceptor';
import type { LiveConfig } from '../inbox/inbox.service';

export const commentsRoot = apiOrigin + '/api/v1/instagram/comments';
export const filters = ['all', 'unread', 'unanswered', 'replied', 'hidden'] as const;
export type Filter = (typeof filters)[number];
export type Action = 'reply' | 'hide' | 'unhide' | 'delete';
export interface Post {
  id: number;
  kind: string | null;
  media_url: string | null;
  thumbnail_url: string | null;
  caption: string | null;
  permalink: string | null;
  published_at: string | null;
  comments_count: number | null;
  like_count: number | null;
}
export interface Entry {
  id: number;
  username: string | null;
  text: string | null;
  published_at: string | null;
  business: boolean;
  hidden: boolean | null;
  like_count: number | null;
  actions: Action[];
}
export interface Root extends Entry {
  unread: boolean;
  media: Post;
  replies_count: number;
}
interface Meta {
  page: number;
  has_more: boolean;
}
export interface Snapshot {
  data: Root[];
  meta: Meta;
  counts: Record<Filter, number>;
  generation: string;
  realtime: LiveConfig | null;
  can_manage: boolean;
  sync: string;
}
export interface Thread {
  data: Root;
  meta: Meta;
  replies: Entry[];
  review: 'pending' | 'unknown' | null;
}
export function problem(e: unknown): string {
  if (e instanceof HttpErrorResponse) {
    if (e.status === 409) return 'Check the Instagram connection and refresh before continuing.';
    if (e.status === 422) return 'Check your comment or search and try again.';
    if (e.status === 404) return 'This comment or post is unavailable.';
  }
  return errorMessage(e);
}
@Injectable({ providedIn: 'root' })
export class CommentsService {
  private http = inject(HttpClient);
  list(page: number, filter: Filter, search: string, media: number | null): Observable<Snapshot> {
    const params = { page, filter, ...(media ? { media_id: media } : {}) };
    return search
      ? this.http.post<Snapshot>(commentsRoot + '/search', { ...params, search })
      : this.http.get<Snapshot>(commentsRoot, { params });
  }
  thread(id: number, page: number): Observable<Thread> {
    return this.http.get<Thread>(commentsRoot + '/' + id, { params: { page } });
  }
  sync(media: number | null): Promise<unknown> {
    return firstValueFrom(this.http.post(commentsRoot + '/sync', media ? { media_id: media } : {}));
  }
  read(id: number): Promise<unknown> {
    return firstValueFrom(this.http.post(commentsRoot + '/' + id + '/read', {}));
  }
  async act(
    id: number,
    action: Action,
    generation: string,
    text: string,
  ): Promise<{ status: 'pending' | 'successful' | 'failed' | 'unknown'; reason?: string }> {
    return (
      await firstValueFrom(
        this.http.post<{ data: { status: 'pending' | 'successful' | 'failed' | 'unknown'; reason?: string } }>(
          commentsRoot + '/' + id + '/' + action,
          {
            generation,
            client_id: crypto.randomUUID(),
            ...(action === 'reply' ? { message: text } : {}),
            ...(action === 'delete' ? { confirmed: true } : {}),
          },
          { timeout: 20000 },
        ),
      )
    ).data;
  }
}
