import { HttpClient } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Subject, type Observable } from 'rxjs';
import { apiOrigin } from '../auth/session.interceptor';
import { leadsUrl, type Page, type Person, type Stage } from './lead.service';

export const followUpsUrl = apiOrigin + '/api/v1/crm/follow-ups';
export const views = ['overdue', 'today', 'upcoming', 'completed'] as const;
export type View = (typeof views)[number];
export type Action = 'schedule' | 'reschedule' | 'complete';
export interface FollowUpFilters {
  crm_customer_id?: number;
  assigned_to?: number;
  lead_id?: number;
}
export interface Schedule {
  id: number;
  follow_up_revision: number;
  next_follow_up_at: string | null;
}
export interface FollowUp extends Schedule {
  title: string;
  customer: Person;
  assignee: Person;
  status: Stage;
  crm_customer_id: number;
  assigned_to: number;
}
export interface FollowUpEntry {
  id: number;
  crm_lead_id: number;
  administrator_id: number;
  revision: number;
  action: 'scheduled' | 'rescheduled' | 'completed' | 'cleared';
  previous_schedule: string | null;
  new_schedule: string | null;
  note: string | null;
  created_at: string;
}
export interface FollowUpRequest {
  expected_revision: number;
  client_id: string;
  next_follow_up_at: string | null;
  note: string | null;
}

export function dubaiInput(value: string | null): string {
  return value ? new Date(Date.parse(value) + 4 * 3600000).toISOString().slice(0, 19) : '';
}

export function dubaiToUtc(value: string): string | null {
  if (!value) return null;
  const date = new Date(value + '+04:00');
  return Number.isFinite(date.getTime()) ? date.toISOString().replace('.000Z', 'Z') : null;
}

@Injectable({ providedIn: 'root' })
export class FollowUpService {
  private http = inject(HttpClient);
  readonly changes = new Subject<void>();

  counters(filters: FollowUpFilters): Observable<Record<View, number>> {
    return this.http
      .get<{ data: Record<View, number> }>(followUpsUrl + '/counters', { params: { ...filters } })
      .pipe(map((r) => r.data));
  }

  directory(view: View, filters: FollowUpFilters, page: number): Observable<Page<FollowUp | FollowUpEntry>> {
    return this.http.get<Page<FollowUp | FollowUpEntry>>(followUpsUrl, {
      params: { ...filters, view, page, per_page: 12 },
    });
  }

  history(id: number, page: number): Observable<Page<FollowUpEntry>> {
    return this.http.get<Page<FollowUpEntry>>(leadsUrl + '/' + id + '/follow-ups/history', {
      params: { page, per_page: 10 },
    });
  }

  change(id: number, action: Action, body: FollowUpRequest): Observable<Schedule> {
    return this.http
      .post<{ data: Schedule }>(leadsUrl + '/' + id + '/follow-ups/' + action, body)
      .pipe(map((r) => r.data));
  }
}
