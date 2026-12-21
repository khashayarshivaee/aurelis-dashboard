import { HttpClient, HttpErrorResponse, HttpEventType } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { firstValueFrom, filter, tap } from 'rxjs';

import { errorMessage } from '../../auth/auth.service';
import { apiOrigin } from '../../auth/session.interceptor';

export interface Contact {
  id: number;
  name: string | null;
  username: string | null;
  avatar_available: boolean;
  synced_at: string;
}
export interface Attachment {
  id: number;
  message_id: number;
  kind: 'image' | 'video' | 'file';
  width: number | null;
  height: number | null;
  preview_available: boolean;
}
export interface Eligibility {
  generation: string;
  can_reply: boolean;
  reply_disabled_reason: 'closed' | 'unknown' | 'connection' | 'permission' | 'participant' | null;
  reply_window_expires_at: string | null;
  supported_attachment_types: string[];
  max_text_length: number;
}
export interface Receipt {
  client_id: string;
  status: 'pending' | 'sending' | 'sent' | 'failed' | 'unknown';
  attempt: number;
  reason?: string;
  message_id?: number;
  created_at: string;
  connection_changed?: boolean;
}
export interface HistoryPage extends Page<Message> {
  eligibility?: Eligibility;
  replies?: Receipt[];
}
export interface Message {
  historical?: boolean;
  id: number;
  direction: 'incoming' | 'outgoing';
  sent_at: string;
  content_kind?: 'text' | 'attachment' | 'share' | 'story' | 'unsupported' | 'unknown' | null;
  body: string | null;
  attachments: Attachment[];
}
export type InboxFilter = 'all' | 'unread' | 'new_requests' | 'unanswered';
export type Counts = Record<InboxFilter, number>;
export interface Conversation {
  new_request?: boolean;
  unanswered?: boolean;
  id: number;
  contact: Contact;
  activity_at: string;
  synced_at: string;
  unread_count: number;
  last_message: (Pick<Message, 'id' | 'direction' | 'sent_at'> & { preview: string }) | null;
}
export interface LiveConfig {
  account_id: number;
  channel: string;
  key: string;
  host: string;
  port: number;
  tls: boolean;
  lifetime_seconds: number;
}
export interface Page<T> {
  realtime?: LiveConfig | null;
  data: T[];
  meta: { page: number; per_page: number; has_more: boolean };
}
export interface SyncStatus {
  mode?: 'individual' | 'full' | 'incremental';
  pages?: number;
  discovered?: number;
  skipped?: number;
  failed?: number;
  messages_stored?: number;
  retry_at?: string;
  synced_at?: string | null;
  state:
    | 'idle'
    | 'queued'
    | 'running'
    | 'success'
    | 'failed'
    | 'partial'
    | 'account_mismatch'
    | 'rate_limited'
    | 'permission_denied'
    | 'token_rejected'
    | 'provider_rejected';
  processed?: number;
  finished_at?: string;
}
export const inboxRoot = apiOrigin + '/api/v1/instagram/inbox/';
export const threadUrl = (id: number): string => inboxRoot + 'conversations/' + id;
export function failure(e: unknown): string {
  if (e instanceof HttpErrorResponse) {
    if (e.status === 409) return 'Check the Instagram connection in Settings.';
    if (e.status === 404) return 'This conversation is unavailable.';
    if (e.status === 422) return 'Check your request and try again.';
  }
  return errorMessage(e);
}
export const customerName = (c: Contact): string => c.name?.trim() || c.username?.trim() || 'Instagram User';
export function mergeRows<T extends { id: number }>(previous: T[], next: T[]): T[] {
  return Array.from(new Map([...previous, ...next].map((row) => [row.id, row])).values());
}
@Injectable({ providedIn: 'root' })
export class InboxService {
  private http = inject(HttpClient);
  private async one<T>(url: string, body?: object) {
    const response = body ? this.http.post<{ data: T }>(url, body) : this.http.get<{ data: T }>(url);
    return (await firstValueFrom(response)).data;
  }
  accept(id: number): Promise<Conversation> {
    return this.one<Conversation>(threadUrl(id) + '/accept', {});
  }
  list(page: number, search: string, filter: InboxFilter): Promise<Page<Conversation> & { counts?: Counts }> {
    return firstValueFrom(
      this.http.get<Page<Conversation>>(inboxRoot + 'conversations', {
        params: { page, ...(search ? { search } : {}), ...(filter === 'all' ? {} : { filter }) },
      }),
    );
  }
  detail(id: number): Promise<Conversation> {
    return this.one<Conversation>(threadUrl(id));
  }
  contact(id: number): Promise<Contact> {
    return this.one<Contact>(threadUrl(id) + '/contact');
  }
  async send(id: number, body: FormData, progress: (value: number) => void): Promise<Receipt> {
    const response = await firstValueFrom(
      this.http
        .post<{ data: Receipt }>(threadUrl(id) + '/messages', body, { observe: 'events', reportProgress: true })
        .pipe(
          tap((event) => {
            if (event.type === HttpEventType.UploadProgress && event.total)
              progress(Math.round((100 * event.loaded) / event.total));
          }),
          filter((event) => event.type === HttpEventType.Response),
        ),
    );
    if (!response.body?.data) throw new Error();
    return response.body.data;
  }
  messages(id: number, page: number, after?: number): Promise<HistoryPage> {
    return firstValueFrom(
      this.http.get<HistoryPage>(threadUrl(id) + '/messages', { params: after ? { page, after_id: after } : { page } }),
    );
  }
  media(id: number, page: number): Promise<Page<Attachment>> {
    return firstValueFrom(this.http.get<Page<Attachment>>(threadUrl(id) + '/media', { params: { page } }));
  }
  read(id: number, through_id: number): Promise<{ through_id: number }> {
    return this.one<{ through_id: number }>(threadUrl(id) + '/read', { through_id });
  }
  status(): Promise<SyncStatus> {
    return this.one<SyncStatus>(inboxRoot + 'sync-status');
  }
  sync(conversationId?: number): Promise<SyncStatus> {
    return this.one<SyncStatus>(
      inboxRoot + 'sync',
      conversationId ? { conversation_id: conversationId } : { mode: 'incremental' },
    );
  }
}
