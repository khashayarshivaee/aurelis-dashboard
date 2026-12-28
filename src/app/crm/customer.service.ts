import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, type Observable } from 'rxjs';
import { apiOrigin } from '../auth/session.interceptor';
import { errorMessage } from '../auth/auth.service';

export const customersUrl = apiOrigin + '/api/v1/crm/customers';
export const sources = {
  manual: 'Manual',
  whatsapp: 'WhatsApp',
  telephone: 'Telephone',
  in_store: 'In store',
  instagram_contact: 'Instagram Direct',
  instagram_comment: 'Instagram comment',
};
export type Acquisition = 'manual' | 'whatsapp' | 'telephone' | 'in_store';
export interface SocialSource {
  source_type: 'instagram_contact' | 'instagram_comment';
  source_id: number;
}
export interface Profile {
  display_name: string;
  phone: string | null;
  email: string | null;
  country: string | null;
  preferred_language: string | null;
}
export interface Summary {
  id: number;
  display_name: string;
  creation_source: keyof typeof sources;
  created_at: string;
  archived_at: string | null;
}
export interface Customer extends Summary, Profile {
  sources: (SocialSource & { created_at: string })[];
}
export interface Directory {
  data: Summary[];
  meta: { page: number; per_page: number; total: number };
}
export type Creation = Profile & ({ client_id: string; creation_source: Acquisition } | { source: SocialSource });

export function problem(error: unknown, source = false): string {
  if (error instanceof HttpErrorResponse) {
    switch (error.status) {
      case 404:
        return source
          ? 'This Instagram source or customer is unavailable. Refresh and try again.'
          : 'This customer is unavailable.';
      case 409:
        return source
          ? 'This source may already be linked, or the customer is archived. Check the customer before trying again.'
          : 'The customer or request has changed. Refresh and try again.';
      case 422:
        return 'Check the customer details and try again.';
      case 401:
      case 403:
      case 419:
      case 429:
        return errorMessage(error);
    }
  }
  return 'Unable to reach the customer directory. Please try again.';
}

@Injectable({ providedIn: 'root' })
export class CustomerService {
  private http = inject(HttpClient);

  directory(status: 'active' | 'archived', page: number, query: string): Observable<Directory> {
    const params = { status, page, per_page: 12 };
    const q = query.trim();
    return q
      ? this.http.post<Directory>(customersUrl + '/search', { ...params, q })
      : this.http.get<Directory>(customersUrl, { params });
  }

  detail(id: number): Observable<Customer> {
    return this.http.get<{ data: Customer }>(customersUrl + '/' + id).pipe(map((r) => r.data));
  }

  create(body: Creation): Observable<Summary> {
    return this.http.post<{ data: Summary }>(customersUrl, body).pipe(map((r) => r.data));
  }

  update(id: number, body: Profile): Observable<Summary> {
    return this.http.patch<{ data: Summary }>(customersUrl + '/' + id, body).pipe(map((r) => r.data));
  }

  archive(id: number, archived: boolean): Observable<Summary> {
    return this.http
      .post<{ data: Summary }>(customersUrl + '/' + id + (archived ? '/archive' : '/restore'), {})
      .pipe(map((r) => r.data));
  }

  link(id: number, source: SocialSource): Observable<Summary> {
    return this.http.post<{ data: Summary }>(customersUrl + '/' + id + '/sources', source).pipe(map((r) => r.data));
  }
}
