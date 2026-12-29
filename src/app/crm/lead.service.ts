import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, type Observable } from 'rxjs';
import { apiOrigin } from '../auth/session.interceptor';
import { errorMessage } from '../auth/auth.service';
import type { sources } from './customer.service';

export const leadsUrl = apiOrigin + '/api/v1/crm/leads';
export const stages = {
  new: 'New Lead',
  contacted: 'Contacted',
  qualified: 'Qualified',
  quotation: 'Quotation',
  negotiation: 'Negotiation',
  won: 'Won',
  lost: 'Lost',
};
export type Stage = keyof typeof stages;
export const stageKeys = Object.keys(stages) as Stage[];
export const priorities = ['low', 'normal', 'high', 'urgent'] as const;
export type Priority = (typeof priorities)[number];
export type Source = keyof typeof sources;
export interface Person {
  id: number;
  display_name: string;
}
export interface LeadFields {
  title: string;
  assigned_to: number;
  lead_source: Source;
  priority: Priority;
  estimated_value: string | null;
  expected_closing_date: string | null;
  next_follow_up_at: string | null;
  product_interest: string | null;
  internal_notes: string | null;
}
export interface Lead extends Omit<LeadFields, 'internal_notes' | 'product_interest'> {
  id: number;
  crm_customer_id: number;
  customer: Person;
  assignee: Person;
  currency: 'AED';
  status: Stage;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  archived_at: string | null;
}
export interface Detail extends Lead {
  follow_up_revision: number;
  customer: Person & { archived_at: string | null };
  product_interest: string | null;
  internal_notes: string | null;
  lost_reason: string | null;
  instagram_media_id: number | null;
  created_by: number;
  updated_by: number;
  archived_by: number | null;
}
export interface History {
  id: number;
  crm_lead_id: number;
  administrator_id: number;
  previous_status: Stage | null;
  new_status: Stage;
  reason: string | null;
  created_at: string;
}
export interface Page<T> {
  data: T[];
  meta: { page: number; per_page: number; total: number };
}
export interface Pipeline {
  currency: 'AED';
  stages: Record<Stage, { count: number; estimated_value: string }>;
  open_estimated_value: string;
  won_estimated_value: string;
}
export interface Filters {
  archive: 'active' | 'archived' | 'all';
  status?: Stage;
  assigned_to?: number;
  crm_customer_id?: number;
  priority?: Priority;
  lead_source?: Source;
  overdue?: 1;
}
export function closed(status: Stage): boolean {
  return status === 'won' || status === 'lost';
}
export function aed(value: string): string {
  const [whole, fraction] = value.split('.');
  return 'AED ' + whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction && fraction !== '00' ? '.' + fraction : '');
}
export function leadError(error: unknown): string {
  if (error instanceof HttpErrorResponse) {
    if (error.status === 409)
      return 'Conflict. The lead or customer has changed. Check the latest details before trying again.';
    if (error.status === 422) return 'Check the lead details, active administrator and customer.';
    if (error.status === 404) return 'This lead is unavailable.';
    if ([401, 403, 419, 429].includes(error.status)) return errorMessage(error);
  }
  return 'Unable to reach the sales pipeline. Please try again.';
}

@Injectable({ providedIn: 'root' })
export class LeadService {
  private http = inject(HttpClient);

  directory(filters: Filters, page: number, query: string): Observable<Page<Lead>> {
    const params = { ...filters, page, per_page: 10 };
    const q = query.trim();
    return q
      ? this.http.post<Page<Lead>>(leadsUrl + '/search', { ...params, q })
      : this.http.get<Page<Lead>>(leadsUrl, { params });
  }

  pipeline(filters: Filters): Observable<Pipeline> {
    return this.http
      .get<{ data: Pipeline }>(leadsUrl + '/pipeline', { params: { ...filters } })
      .pipe(map((r) => r.data));
  }

  assignees(page: number): Observable<Page<Person>> {
    return this.http.get<Page<Person>>(leadsUrl + '/assignees', { params: { page, per_page: 25 } });
  }

  detail(id: number): Observable<Detail> {
    return this.http.get<{ data: Detail }>(leadsUrl + '/' + id).pipe(map((r) => r.data));
  }

  history(id: number, page: number): Observable<Page<History>> {
    return this.http.get<Page<History>>(leadsUrl + '/' + id + '/history', { params: { page, per_page: 10 } });
  }

  create(body: LeadFields & { crm_customer_id: number; client_id: string }): Observable<Lead> {
    return this.http.post<{ data: Lead }>(leadsUrl, body).pipe(map((r) => r.data));
  }

  update(id: number, body: LeadFields): Observable<Lead> {
    return this.http.patch<{ data: Lead }>(leadsUrl + '/' + id, body).pipe(map((r) => r.data));
  }

  move(lead: Lead, status: Stage, reason: string): Observable<Lead> {
    const path = closed(lead.status) ? '/reopen' : '/stage';
    return this.http
      .post<{ data: Lead }>(leadsUrl + '/' + lead.id + path, {
        status,
        expected_status: lead.status,
        reason: reason.trim() || null,
      })
      .pipe(map((r) => r.data));
  }

  archive(lead: Lead): Observable<Lead> {
    const path = lead.archived_at ? '/restore' : '/archive';
    return this.http.post<{ data: Lead }>(leadsUrl + '/' + lead.id + path, {}).pipe(map((r) => r.data));
  }
}
