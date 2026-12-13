// Manual development only. No wildcard forwarding to the live API.
const local = 'http://localhost:8100';
const dashboard = 'https://admin.aurelis.ae';
const endpoints = new Map([
  ['/sanctum/csrf-cookie', 'GET'],
  ['/api/v1/auth/me', 'GET'],
  ['/api/v1/dashboard/overview', 'GET'],
  ['/api/v1/instagram/media/sync-status', 'GET'],
  ['/api/v1/instagram/media/sync', 'POST'],
  ['/api/v1/instagram/status', 'GET'],
  ['/api/v1/instagram/discover', 'POST'],
  ['/api/v1/instagram/connect', 'POST'],
  ['/api/v1/instagram/refresh', 'POST'],
  ['/api/v1/auth/login', 'POST'],
  ['/api/v1/auth/logout', 'POST'],
]);
function mediaRead(url) {
  const path = '/api/v1/instagram/media';
  if (/^\/api\/v1\/instagram\/media\/[1-9][0-9]{0,31}$/.test(url)) return true;
  if (url === path) return true;
  if (!url.startsWith(path + '?') || url.includes('#') || url.length > 2200) return false;
  const query = new URLSearchParams(url.slice(path.length + 1));
  const rules = new Map([
    ['page', /^[1-9]\d{0,6}$/],
    ['type', /^(image|video|reel|carousel)$/],
    ['sort', /^(newest|oldest)$/],
    ['from', /^\d{4}-\d\d-\d\d$/],
    ['to', /^\d{4}-\d\d-\d\d$/],
    ['search', /^.{1,160}$/u],
  ]);
  return (
    query.size > 0 && [...query].every(([key, value]) => query.getAll(key).length === 1 && rules.get(key)?.test(value))
  );
}
const prefix = 'aurelis_remote_';

module.exports = {
  '^/(api|sanctum)/': {
    target: 'https://api.aurelis.ae',
    secure: true,
    changeOrigin: true,
    bypass(req) {
      const { host, origin, referer } = req.headers;
      if (
        host !== 'localhost:8100' ||
        (endpoints.get(req.url) !== req.method && !(req.method === 'GET' && mediaRead(req.url))) ||
        !referer?.startsWith(local + '/') ||
        (origin && origin !== local) ||
        (req.method === 'POST' && (origin !== local || !req.headers['x-xsrf-token']))
      ) {
        return false;
      }
    },
    configure(proxy) {
      proxy.on('proxyReq', (out, req) => {
        out.setHeader('Origin', dashboard);
        out.setHeader('Referer', dashboard + '/');
        // Require Laravel's token check even though the browser sees a same-origin proxy.
        out.removeHeader('sec-fetch-site');
        out.removeHeader('authorization');
        const cookies = (req.headers.cookie || '')
          .split(/;\s*/)
          .filter((c) => c.startsWith(prefix))
          .map((c) => c.slice(prefix.length));
        if (cookies.length) out.setHeader('cookie', cookies.join('; '));
        else out.removeHeader('cookie');
      });
      proxy.on('proxyRes', (response) => {
        const cookies = response.headers['set-cookie'];
        if (!cookies) return;
        // Only the XSRF cookie needs its original name for the Angular interceptor.
        response.headers['set-cookie'] = cookies.map((cookie) => {
          const scoped = cookie.replace(/;\s*domain=[^;]*/i, '');
          return scoped.startsWith('XSRF-TOKEN=') ? scoped : prefix + scoped;
        });
      });
    },
  },
};
