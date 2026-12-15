import { HttpClient, HttpEventType, HttpXhrBackend } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, lastValueFrom, tap } from 'rxjs';

import { apiOrigin, sessionInterceptor } from '../../auth/session.interceptor';

export type Format = 'post' | 'story' | 'reel' | 'carousel';
export type View = 'overview' | 'draft' | 'scheduled' | 'published' | 'failed' | 'calendar';
export type Action = 'publish' | 'schedule' | 'edit' | 'save' | 'cancel' | 'retry' | 'remove' | 'order' | 'delete';
export interface Asset {
  id: number;
  kind: 'image' | 'video';
}
export interface Publication {
  id: number;
  revision: number;
  type: Format;
  status: 'draft' | 'scheduled' | 'queued' | 'processing' | 'published' | 'failed' | 'cancelled' | 'needs_review';
  caption: string | null;
  error: string | null;
  scheduled_at: string | null;
  published_at: string | null;
  created_at: string;
  assets: Asset[];
  events?: { action: string; created_at: string; attempt: number; error: string | null }[];
}
export interface Capabilities {
  username: string;
  identity: string;
  types: Format[];
  used: number;
  total: number;
  image_mb: number;
  video_mb: number;
}
interface Result<T> {
  data: T;
}
export const studioRoot = apiOrigin + '/api/v1/instagram/publishing/';
@Injectable({ providedIn: 'root' })
export class PublishingService {
  private http = inject(HttpClient);
  private xhr = inject(HttpXhrBackend);
  // Only multipart requests need XHR upload events. Reuse the trusted-origin cookie interceptor.
  private uploads = new HttpClient({ handle: (req) => sessionInterceptor(req, (r) => this.xhr.handle(r)) });
  async capabilities(): Promise<Capabilities> {
    return (await firstValueFrom(this.http.get<Result<Capabilities>>(studioRoot + 'capabilities'))).data;
  }
  list(params: Record<string, string | number>): Promise<Result<Publication[]> & { meta: { last_page: number } }> {
    return firstValueFrom(
      this.http.get<Result<Publication[]> & { meta: { last_page: number } }>(studioRoot + 'posts', { params }),
    );
  }
  async show(id: number): Promise<Publication> {
    return (await firstValueFrom(this.http.get<Result<Publication>>(studioRoot + 'posts/' + id))).data;
  }
  async create(type: Format, identity: string): Promise<Publication> {
    return (await firstValueFrom(this.http.post<Result<Publication>>(studioRoot + 'posts', { type, identity }))).data;
  }
  async change(p: Publication, action: Action, data: object): Promise<Publication> {
    return (
      await firstValueFrom(
        this.http.post<Result<Publication>>(studioRoot + 'posts/' + p.id + '/' + action, {
          ...data,
          revision: p.revision,
        }),
      )
    ).data;
  }
  async upload(p: Publication, file: File, progress: (value: number) => void): Promise<Publication> {
    const form = new FormData();
    form.append('file', file);
    form.append('revision', String(p.revision));
    const result = await lastValueFrom(
      this.uploads
        .post<Result<Publication>>(studioRoot + 'posts/' + p.id + '/upload', form, {
          observe: 'events',
          reportProgress: true,
        })
        .pipe(
          tap((e) => {
            if (e.type === HttpEventType.UploadProgress && e.total) progress(Math.round((e.loaded * 100) / e.total));
          }),
        ),
    );
    if (result.type !== HttpEventType.Response || !result.body) throw new Error('Upload interrupted');
    return result.body.data;
  }
}
