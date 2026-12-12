import type { HttpInterceptorFn } from '@angular/common/http';

import { environment } from '../../environments/environment';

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
  return next(
    request.clone({ headers, withCredentials: trusted, credentials: trusted ? 'include' : 'omit', redirect: 'error' }),
  );
};
