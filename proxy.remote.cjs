// Manual development only. No wildcard forwarding to the live API.
const local = 'http://localhost:8100';
const dashboard = 'https://admin.aurelis.ae';
const endpoints = new Map([
  ['/sanctum/csrf-cookie', 'GET'],
  ['/api/v1/auth/me', 'GET'],
  ['/api/v1/dashboard/overview', 'GET'],
  ['/api/v1/instagram/status', 'GET'],
  ['/api/v1/instagram/discover', 'POST'],
  ['/api/v1/instagram/connect', 'POST'],
  ['/api/v1/instagram/refresh', 'POST'],
  ['/api/v1/auth/login', 'POST'],
  ['/api/v1/auth/logout', 'POST'],
]);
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
        endpoints.get(req.url) !== req.method ||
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
