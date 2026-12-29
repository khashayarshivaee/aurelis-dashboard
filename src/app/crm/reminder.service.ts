import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, type Observable } from 'rxjs';
import { apiOrigin } from '../auth/session.interceptor';
import type { Page } from './lead.service';

export const remindersUrl = apiOrigin + '/api/v1/crm/reminders';
export interface Reminder {
  id: number;
  crm_lead_id: number;
  revision: number;
  due_at: string;
  created_at: string;
  read_at: string | null;
  invalidated_at: string | null;
}
export interface RealtimeSettings {
  key: string;
  host: string;
  port: number;
  tls: boolean;
  channel: string;
  lifetime_seconds: number;
}

@Injectable({ providedIn: 'root' })
export class ReminderService {
  private http = inject(HttpClient);

  settings(): Observable<RealtimeSettings | null> {
    return this.http
      .get<{ data: RealtimeSettings | null }>(remindersUrl + '/realtime', { timeout: 10000 })
      .pipe(map((r) => r.data));
  }

  authorize(socketId: string, channelName: string): Observable<{ auth: string }> {
    return this.http.post<{ auth: string }>(
      remindersUrl + '/broadcasting/auth',
      { socket_id: socketId, channel_name: channelName },
      { timeout: 10000 },
    );
  }

  unread(): Observable<number> {
    return this.http.get<{ data: { unread: number } }>(remindersUrl + '/unread-count').pipe(map((r) => r.data.unread));
  }

  directory(page: number): Observable<Page<Reminder>> {
    return this.http.get<Page<Reminder>>(remindersUrl, { params: { page, per_page: 12 } });
  }

  markRead(id: number): Observable<number> {
    return this.http
      .post<{ data: { unread: number } }>(remindersUrl + '/' + id + '/read', {})
      .pipe(map((r) => r.data.unread));
  }

  markPageRead(ids: number[]): Observable<number> {
    return this.http
      .post<{ data: { unread: number } }>(remindersUrl + '/read', { ids: ids.slice(0, 100) })
      .pipe(map((r) => r.data.unread));
  }
}
