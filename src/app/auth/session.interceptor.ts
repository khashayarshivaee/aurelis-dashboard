import { HttpEventType, type HttpInterceptorFn } from '@angular/common/http';
import { Subject, tap } from 'rxjs';

import { environment } from '../../environments/environment';

// Report session lifecycle only. No request or response content leaves the interceptor.
export const sessionActivity = new Subject<'active' | 'denied'>();
export const sessionExpired = new Subject<void>();
export const apiOrigin = environment.apiOrigin || location.origin;
export const sessionInterceptor: HttpInterceptorFn = (request, next) => {
  const url = new URL(request.url, document.baseURI);
  const trusted =
    url.origin === apiOrigin && (url.pathname.startsWith('/api/') || url.pathname === '/sanctum/csrf-cookie');
  let headers = request.headers.delete('X-XSRF-TOKEN');
  if (trusted) {
    headers = headers.set('Accept', 'application/json');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(request.method)) {
      const cookie = document.cookie
        .split(';')
        .map((part) => part.trim())
        .find((part) => part.startsWith('XSRF-TOKEN='));
      if (cookie) {
        try {
          headers = headers.set('X-XSRF-TOKEN', decodeURIComponent(cookie.slice('XSRF-TOKEN='.length)));
        } catch {
          /* A malformed cookie must never be forwarded. */
        }
      }
    }
  }
  const response = next(
    request.clone({ headers, withCredentials: trusted, credentials: trusted ? 'include' : 'omit', redirect: 'error' }),
  );
  return trusted
    ? response.pipe(
        tap({
          next: (event) => {
            if (event.type === HttpEventType.Response) sessionActivity.next('active');
          },
          error: (e) => {
            if (e.status === 401 || e.status === 419) sessionExpired.next();
            if (
              e.status === 401 ||
              e.status === 419 ||
              (url.pathname.startsWith('/api/v1/instagram/inbox/') && e.status === 403)
            )
              sessionActivity.next('denied');
          },
        }),
      )
    : response;
};
