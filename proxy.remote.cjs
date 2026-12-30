// Manual development only. No wildcard forwarding to the live API.
const local = 'http://localhost:8100';
const dashboard = 'https://admin.aurelis.ae';
const endpoints = new Map([
  ['/api/v1/instagram/analytics/sync', 'POST'],
  ['/api/v1/instagram/analytics/sync-status', 'GET'],
  ['/api/v1/instagram/analytics/audience', 'GET'],
  ['/sanctum/csrf-cookie', 'GET'],
  ['/api/v1/auth/me', 'GET'],
  ['/api/v1/dashboard/overview', 'GET'],
  ['/api/v1/instagram/media/sync-status', 'GET'],
  ['/api/v1/instagram/media/sync', 'POST'],
  ['/api/v1/instagram/status', 'GET'],
  ['/api/v1/instagram/discover', 'POST'],
  ['/api/v1/instagram/connect', 'POST'],
  ['/api/v1/instagram/connection/connect', 'POST'],
  ['/api/v1/instagram/connection/promotion', 'POST'],
  ['/api/v1/instagram/connection/verify', 'POST'],
  ['/api/v1/instagram/connection/disconnect', 'POST'],
  ['/api/v1/instagram/refresh', 'POST'],
  ['/api/v1/auth/login', 'POST'],
  ['/api/v1/auth/logout', 'POST'],
]);
function jewellery(method, url) {
  const match = /^\/api\/v1\/jewellery\/diamond-(shapes|weights)(?:\/([1-9]\d{0,17})(\/weights)?)?$/.exec(url);
  if (!match) return false;
  const [, resource, id, related] = match;
  if (related) return resource === 'shapes' && ['GET', 'PUT'].includes(method);
  return id ? method === 'PATCH' : ['GET', 'POST'].includes(method);
}

function crm(method, url) {
  const root = '/api/v1/crm/customers';
  if (!url.startsWith(root) || url.length > 128) return false;
  const path = url.slice(root.length);
  if (method === 'POST') return path === '' || /^\/(?:search|[1-9]\d{0,17}\/(?:archive|restore|sources))$/.test(path);
  if (method === 'PATCH') return /^\/[1-9]\d{0,17}$/.test(path);
  if (method !== 'GET') return false;
  if (path === '' || /^\/[1-9]\d{0,17}$/.test(path)) return true;
  if (!/^\?[a-z0-9_=&]+$/.test(path)) return false;
  const params = new URLSearchParams(path.slice(1));
  const rules = new Map([
    ['status', /^(active|archived|all)$/],
    ['page', /^(?:[1-9]\d{0,3}|10000)$/],
    ['per_page', /^(?:[1-9]\d?|100)$/],
  ]);
  return (
    params.size > 0 &&
    [...params].every(([key, value]) => params.getAll(key).length === 1 && rules.get(key)?.test(value))
  );
}
function followUps(method, url) {
  const root = '/api/v1/crm/';
  if (!url.startsWith(root) || url.length > 256) return false;
  const path = url.slice(root.length);
  if (method === 'POST') {
    return /^(?:leads\/[1-9]\d{0,17}\/follow-ups\/(?:schedule|reschedule|complete)|reminders\/(?:read|broadcasting\/auth|[1-9]\d{0,17}\/read))$/.test(
      path,
    );
  }
  if (method !== 'GET') return false;
  if (path === 'reminders/realtime' || path === 'reminders/unread-count') return true;
  const match =
    /^(follow-ups(?:\/counters)?|leads\/[1-9]\d{0,17}\/follow-ups\/history|reminders)(?:\?([a-z0-9_=&]+))?$/.exec(path);
  if (!match) return false;
  if (!match[2]) return true;
  const params = new URLSearchParams(match[2]);
  const rules = new Map();
  if (match[1] !== 'follow-ups/counters') {
    rules.set('page', /^(?:[1-9]\d{0,3}|10000)$/);
    rules.set('per_page', /^(?:[1-9]\d?|100)$/);
  }
  if (match[1].startsWith('follow-ups')) {
    for (const key of ['crm_customer_id', 'lead_id', 'assigned_to']) rules.set(key, /^[1-9]\d{0,17}$/);
  }
  if (match[1] === 'follow-ups') rules.set('view', /^(overdue|today|upcoming|completed)$/);
  if (match[1] === 'reminders') rules.set('state', /^(all|read|unread|invalidated)$/);
  return (
    params.size > 0 &&
    [...params].every(([key, value]) => params.getAll(key).length === 1 && rules.get(key)?.test(value))
  );
}
function leads(method, url) {
  const root = '/api/v1/crm/leads';
  if (!url.startsWith(root) || url.length > 256) return false;
  const path = url.slice(root.length);
  if (method === 'POST')
    return path === '' || /^\/(?:search|[1-9]\d{0,17}\/(?:stage|reopen|archive|restore))$/.test(path);
  if (method === 'PATCH') return /^\/[1-9]\d{0,17}$/.test(path);
  if (method !== 'GET') return false;
  const match = /^(\/(?:assignees|pipeline|[1-9]\d{0,17}(?:\/history)?)?)?(?:\?([a-z0-9_=&]+))?$/.exec(path);
  if (!match || match[1] === '/') return false;
  if (!match[2]) return true;
  const params = new URLSearchParams(match[2]);
  const rules = new Map();
  if (match[1] !== '/pipeline') {
    rules.set('page', /^(?:[1-9]\d{0,3}|10000)$/);
    rules.set('per_page', /^(?:[1-9]\d?|100)$/);
  }
  if (!match[1] || match[1] === '/pipeline') {
    rules.set('status', /^(new|contacted|qualified|quotation|negotiation|won|lost)$/);
    rules.set('priority', /^(low|normal|high|urgent)$/);
    rules.set('lead_source', /^(manual|whatsapp|telephone|in_store|instagram_contact|instagram_comment)$/);
    rules.set('archive', /^(active|archived|all)$/);
    rules.set('overdue', /^[01]$/);
    rules.set('assigned_to', /^[1-9]\d{0,17}$/);
    rules.set('crm_customer_id', /^[1-9]\d{0,17}$/);
  }
  if (!match[1]) {
    rules.set('sort', /^(created_at|updated_at|title|next_follow_up_at|expected_closing_date)$/);
    rules.set('direction', /^(asc|desc)$/);
  }
  return (
    params.size > 0 &&
    [...params].every(([key, value]) => params.getAll(key).length === 1 && rules.get(key)?.test(value))
  );
}
function comments(method, url) {
  const root = '/api/v1/instagram/comments';
  if (!url.startsWith(root) || url.length > 1500 || url.includes('#')) return false;
  const path = url.slice(root.length);
  if (method === 'POST')
    return /^\/(?:search|sync|broadcasting\/auth|[1-9]\d{0,17}\/(?:reply|read|hide|unhide|delete))$/.test(path);
  if (method !== 'GET') return false;
  if (path === '/sync-status') return true;
  const match = /^(\/[1-9]\d{0,17})?(?:\?([^?]+))?$/.exec(path);
  if (!match) return false;
  if (!match[2]) return true;
  const params = new URLSearchParams(match[2]);
  return (
    params.size > 0 &&
    [...params].every(
      ([k, v]) =>
        params.getAll(k).length === 1 &&
        ((k === 'page' && /^[1-9]\d{0,4}$/.test(v)) ||
          (!match[1] &&
            ((k === 'media_id' && /^[1-9]\d{0,17}$/.test(v)) ||
              (k === 'filter' && /^(all|unread|unanswered|replied|hidden)$/.test(v))))),
    )
  );
}
function inbox(method, url) {
  const root = '/api/v1/instagram/inbox/';
  if (!url.startsWith(root) || url.length > 1500 || url.includes('#')) return false;
  const path = url.slice(root.length);
  if (method === 'POST')
    return /^(sync|broadcasting\/auth|connection\/(?:connect|verify|disconnect)|conversations\/[1-9]\d{0,15}\/(?:read|messages|accept))$/.test(
      path,
    );
  if (method !== 'GET') return false;
  if (
    /^(connection|sync-status|conversations\/[1-9]\d{0,15}(?:\/(?:avatar|contact|attachments\/[1-9]\d{0,15}))?)$/.test(
      path,
    )
  )
    return true;
  const match = /^conversations(\/[1-9]\d{0,15}\/(?:messages|media))?(?:\?([^#]+))?$/.exec(path);
  if (!match) return false;
  if (!match[2]) return true;
  const query = new URLSearchParams(match[2]);
  return (
    query.size > 0 &&
    [...query].every(
      ([key, v]) =>
        query.getAll(key).length === 1 &&
        ((key === 'page' && /^[1-9]\d{0,4}$/.test(v)) ||
          (match[1]?.endsWith('/messages') && key === 'after_id' && /^[1-9]\d{0,15}$/.test(v)) ||
          (!match[1] && key === 'filter' && /^(all|unread|new_requests|unanswered)$/.test(v)) ||
          (!match[1] && key === 'search' && /^.{1,100}$/u.test(v))),
    )
  );
}
function studio(method, url) {
  const root = '/api/v1/instagram/publishing/';
  if (!url.startsWith(root) || url.length > 160) return false;
  const path = url.slice(root.length);
  if (method === 'POST')
    return /^posts(?:\/[1-9]\d{0,15}\/(?:save|upload|order|remove|delete|schedule|publish|cancel|retry|edit))?$/.test(
      path,
    );
  if (method !== 'GET') return false;
  if (/^(?:capabilities|(?:assets|posts)\/[1-9]\d{0,15}|posts)$/.test(path)) return true;
  if (!path.startsWith('posts?') || path.includes('#')) return false;
  const params = new URLSearchParams(path.slice(6));
  const rules = new Map([
    ['status', /^(draft|scheduled|published|failed)$/],
    ['page', /^[1-9]\d{0,5}$/],
    ['from', /^\d{4}-\d\d-\d\d$/],
    ['to', /^\d{4}-\d\d-\d\d$/],
  ]);
  return (
    params.size > 0 &&
    params.has('from') === params.has('to') &&
    [...params].every(([key, v]) => params.getAll(key).length === 1 && rules.get(key)?.test(v))
  );
}
function analyticsRead(url) {
  if (/^\/api\/v1\/instagram\/analytics\/media\/[1-9][0-9]{0,31}$/.test(url)) return true;
  const match = /^\/api\/v1\/instagram\/analytics\/(overview|content)(?:\?([^#?]+))?$/.exec(url);
  if (!match || url.length > 200) return false;
  if (!match[2]) return true;
  const query = new URLSearchParams(match[2]);
  if (match[1] === 'overview') {
    if (query.size === 1) return /^(7|14|30)$/.test(query.get('days'));
    const start = query.get('from'),
      end = query.get('to');
    if (
      query.size !== 2 ||
      ![start, end].every(
        (d) =>
          /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().slice(0, 10) === d,
      )
    )
      return false;
    const days = (Date.parse(end) - Date.parse(start)) / 86400000;
    return days >= 0 && days < 30;
  }
  const rules = new Map([
    ['type', /^(image|video|reel|carousel)$/],
    ['page', /^[1-9]\d{0,5}$/],
    ['sort', /^(views|reach|shares|saved|total_interactions)$/],
  ]);
  return query.size > 0 && [...query].every(([k, v]) => query.getAll(k).length === 1 && rules.get(k)?.test(v));
}
function assetRead(url) {
  return /^\/api\/v1\/instagram\/assets\/(?:instagram|facebook)\/[1-9]\d{0,31}\/(?:profile|[1-9]\d{0,31}\/(?:children\/[1-9]\d{0,31}\/)?(?:original|thumbnail))\/[a-f0-9]{16}$/.test(
    url,
  );
}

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
        (endpoints.get(req.url) !== req.method &&
          !jewellery(req.method, req.url) &&
          !crm(req.method, req.url) &&
          !leads(req.method, req.url) &&
          !followUps(req.method, req.url) &&
          !studio(req.method, req.url) &&
          !comments(req.method, req.url) &&
          !inbox(req.method, req.url) &&
          !(['GET', 'HEAD'].includes(req.method) && assetRead(req.url)) &&
          !(req.method === 'GET' && (mediaRead(req.url) || analyticsRead(req.url)))) ||
        !referer?.startsWith(local + '/') ||
        (origin && origin !== local) ||
        (['POST', 'PATCH', 'PUT'].includes(req.method) && (origin !== local || !req.headers['x-xsrf-token']))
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
