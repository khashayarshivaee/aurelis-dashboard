const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { test } = require('node:test');
const [proxy] = Object.values(require('./proxy.remote.cjs'));
const local = 'http://localhost:8100';
const headers = {
  host: 'localhost:8100',
  referer: local + '/login',
  origin: local,
  'x-xsrf-token': 'test-token',
};

test('remote proxy restricts the host, origin, methods, routes and CSRF header', () => {
  const request = { method: 'POST', url: '/api/v1/auth/login', headers };
  assert.equal(proxy.bypass(request), undefined);
  const overview = { ...request, url: '/api/v1/dashboard/overview' };
  assert.equal(proxy.bypass({ ...overview, method: 'GET' }), undefined);
  assert.equal(proxy.bypass(overview), false);
  for (const change of [
    { host: 'localhost:4200' },
    { origin: 'https://other.invalid' },
    { referer: 'http://localhost:8100.other.invalid/' },
    { 'x-xsrf-token': undefined },
  ]) {
    assert.equal(proxy.bypass({ ...request, headers: { ...headers, ...change } }), false);
  }
  assert.equal(proxy.bypass({ ...request, method: 'GET' }), false);
  assert.equal(proxy.bypass({ ...request, url: '/api/other' }), false);
});

test('scopes secure cookies and forwards only the remote session with its CSRF header', () => {
  const events = new EventEmitter();
  proxy.configure(events);
  const response = {
    headers: {
      'set-cookie': [
        'session=test; Domain=.aurelis.ae; Secure; HttpOnly; SameSite=Lax',
        'XSRF-TOKEN=token; Domain=.aurelis.ae; Secure',
      ],
    },
  };
  events.emit('proxyRes', response);
  assert.deepEqual(response.headers['set-cookie'], [
    'aurelis_remote_session=test; Secure; HttpOnly; SameSite=Lax',
    'XSRF-TOKEN=token; Secure',
  ]);
  const out = new Headers({ ...headers, 'sec-fetch-site': 'same-origin', authorization: 'unused' });
  events.emit(
    'proxyReq',
    { setHeader: out.set.bind(out), removeHeader: out.delete.bind(out) },
    {
      headers: { cookie: 'other=local; aurelis_remote_session=test' },
    },
  );
  assert.equal(out.get('cookie'), 'session=test');
  assert.equal(out.get('origin'), 'https://admin.aurelis.ae');
  assert.equal(out.get('x-xsrf-token'), 'test-token');
  assert.equal(out.has('sec-fetch-site'), false);
  assert.equal(out.has('authorization'), false);
  assert.equal(proxy.secure, true);
});

test('Instagram proxy permits only status GET and discovery, connection and refresh POST', () => {
  for (const [path, method] of [
    ['status', 'GET'],
    ['discover', 'POST'],
    ['connect', 'POST'],
    ['refresh', 'POST'],
  ]) {
    const url = '/api/v1/instagram/' + path;
    assert.equal(proxy.bypass({ url, method, headers }), undefined);
    assert.equal(proxy.bypass({ url, method: method === 'GET' ? 'POST' : 'GET', headers }), false);
    assert.equal(proxy.bypass({ url: url + '?extra=1', method, headers }), false);
  }
  assert.equal(proxy.bypass({ url: '/api/v1/instagram/publish', method: 'POST', headers }), false);
});

test('media paths require precise methods, numeric ids and known filters', () => {
  const path = '/api/v1/instagram/media';
  const allowed = (suffix, method = 'GET') => proxy.bypass({ url: path + suffix, method, headers });
  for (const suffix of ['', '?search=gold%20ring&page=2&type=reel&sort=newest', '/123', '/sync-status']) {
    assert.equal(allowed(suffix), undefined);
    assert.equal(allowed(suffix, 'POST'), false);
  }
  assert.equal(allowed('/sync', 'POST'), undefined);
  for (const suffix of [
    '/sync',
    '/01',
    '/123?x=1',
    '/../auth/me',
    '?page=2&page=1',
    '?access_token=x',
    '?search=x&unknown=y',
    '?type=bad',
  ])
    assert.equal(allowed(suffix), false);
});
test('analytics reads and administrator sync have separate allowlists', () => {
  const read = (suffix, method = 'GET') =>
    proxy.bypass({ url: '/api/v1/instagram/analytics/' + suffix, method, headers });
  for (const path of [
    'overview?days=14',
    'overview?from=2026-01-01&to=2026-01-14',
    'content?sort=saved&page=2',
    'audience',
    'media/123',
    'sync-status',
  ]) {
    assert.equal(read(path), undefined);
    assert.equal(read(path, 'POST'), false);
  }
  for (const path of [
    'overview?days=3',
    'overview?days=7&days=14',
    'overview?from=2026-01-01&to=2026-03-01',
    'content?sort=bad',
    'media/12?x=y',
    'media/../1',
    'audience?token=x',
    'sync',
  ])
    assert.equal(read(path), false);
  assert.equal(read('sync', 'POST'), undefined);
});
test('media proxy forwards credentialed asset reads only for constrained identifiers', () => {
  const asset = (suffix, method = 'GET', h = headers) =>
    proxy.bypass({ url: '/api/v1/instagram/assets/' + suffix, method, headers: h });
  const version = 'abcdef0123456789';
  for (const path of [
    'facebook/123/profile/',
    'instagram/123/456/original/',
    'facebook/123/456/children/789/thumbnail/',
  ]) {
    assert.equal(asset(path + version), undefined);
    assert.equal(asset(path + version, 'HEAD'), undefined);
    assert.equal(asset(path + version, 'POST'), false);
    assert.equal(asset(path + version, 'GET', { ...headers, referer: undefined }), false);
    assert.equal(asset(path + version + '?url=https://example.invalid'), false);
  }
  for (const path of [
    'facebook/0/profile/',
    'instagram/1/../thumbnail/',
    'facebook/1/2/children/3/profile/',
    'facebook/1/%2f/original/',
    'other/1/profile/',
  ])
    assert.equal(asset(path + version), false);
});
test('studio permits only typed reads and protected publication commands', () => {
  const send = (method, path, h = headers) => proxy.bypass({ method, url: '/api/v1/instagram/' + path, headers: h });
  for (const path of ['posts', 'posts/3/upload', 'posts/2/publish', 'posts/9/order']) {
    assert.equal(send('POST', 'publishing/' + path), undefined);
    assert.equal(send('POST', 'publishing/' + path, { ...headers, 'x-xsrf-token': '' }), false);
  }
  assert.equal(send('GET', 'publishing/posts?page=1&from=2026-01-01&to=2026-02-01'), undefined);
  for (const path of [
    'delivery/1/1',
    'publishing/posts/1/publish',
    'publishing/posts?url=x',
    'publishing/posts?page=1&page=2',
    'publishing/assets/../1',
  ]) {
    assert.equal(send('GET', path), false);
  }
});

test('Inbox forwards only scoped reads, dashboard read state, replies and sync', () => {
  const send = (method, path, h = headers) =>
    proxy.bypass({ method, headers: h, url: '/api/v1/instagram/inbox/' + path });
  for (const path of [
    'conversations?page=1&search=Test',
    'conversations?page=2&search=Test&filter=new_requests',
    'conversations/2',
    'conversations/2/contact',
    'conversations/2/media?page=2',
    'conversations/2/messages?page=1',
    'conversations/2/messages?page=1&after_id=13',
    'conversations/2/avatar',
    'conversations/2/attachments/5',
    'connection',
    'sync-status',
  ])
    assert.equal(send('GET', path), undefined);
  for (const path of [
    'sync',
    'connection/connect',
    'connection/verify',
    'connection/disconnect',
    'conversations/2/read',
    'conversations/2/accept',
    'broadcasting/auth',
    'conversations/2/messages',
  ]) {
    assert.equal(send('POST', path), undefined);
    assert.equal(send('POST', path, { ...headers, 'x-xsrf-token': '' }), false);
  }
  for (const path of [
    'conversations/2/messages?recipient=1',
    'broadcasting/auth?token=x',
    'conversations/0/messages',
    'conversations/1/seen',
    'conversations/1/send',
  ])
    assert.equal(send('POST', path), false);
  for (const path of [
    'connection/connect',
    'connection?access_token=x',
    'conversations/2/avatar?url=x',
    'conversations?page=1&page=2',
    'conversations?filter=hidden',
    'conversations?filter=all&filter=unread',
    'conversations/2/messages?filter=all',
    'conversations/../3',
    'conversations/2/messages?access_token=x',
    'conversations/2/messages?after_id=-1',
    'broadcasting/auth',
  ])
    assert.equal(send('GET', path), false);
});
test('Unified Login requires exact paths and protected POST requests', () => {
  for (const action of ['connect', 'promotion', 'disconnect', 'verify']) {
    const url = '/api/v1/instagram/connection/' + action;
    assert.equal(proxy.bypass({ method: 'POST', url, headers }), undefined);
    assert.equal(proxy.bypass({ method: 'GET', url, headers }), false);
    assert.equal(proxy.bypass({ method: 'POST', url, headers: { ...headers, 'x-xsrf-token': '' } }), false);
    assert.equal(proxy.bypass({ method: 'POST', url: url + '?access_token=x', headers }), false);
  }
});

test('comments routes require exact paths, verbs, parameters and CSRF', () => {
  const gate = (method, suffix, h = headers) =>
    proxy.bypass({ method, url: '/api/v1/instagram/comments' + suffix, headers: h });
  for (const path of ['?page=2&filter=unread&media_id=2', '/2?page=1', '/sync-status'])
    assert.equal(gate('GET', path), undefined);
  for (const path of [
    '/search',
    '/2/read',
    '/2/hide',
    '/2/unhide',
    '/2/delete',
    '/2/reply',
    '/sync',
    '/broadcasting/auth',
  ]) {
    assert.equal(gate('POST', path), undefined);
    assert.equal(gate('GET', path), false);
    assert.equal(gate('POST', path, { ...headers, 'x-xsrf-token': '' }), false);
  }
  for (const path of [
    '?search=gold',
    '?filter=wrong',
    '?page=1&page=2',
    '/1?search=test',
    '?url=evil',
    '/2/delete',
    '/0',
  ])
    assert.equal(gate('GET', path), false);
  assert.equal(gate('POST', '/2/pin'), false);
});

test('CRM proxy allows only the customer contract and protects both write methods', () => {
  const root = '/api/v1/crm/customers';
  const check = (method, path, changes = {}) =>
    proxy.bypass({ method, url: root + path, headers: { ...headers, ...changes } });
  for (const path of ['', '/1', '?status=active&page=1&per_page=12', '?status=archived']) {
    assert.equal(check('GET', path), undefined);
  }
  for (const path of [
    '?q=test',
    '?page=1&page=2',
    '?page=0',
    '?per_page=101',
    '/0',
    '/1?email=x',
    '/1/../2',
    '/search',
    '/1/sources',
    '/1%2Farchive',
    '/1/',
  ]) {
    assert.equal(check('GET', path), false);
  }
  for (const [method, path] of [
    ['POST', ''],
    ['POST', '/search'],
    ['POST', '/2/archive'],
    ['POST', '/2/restore'],
    ['POST', '/2/sources'],
    ['PATCH', '/2'],
  ]) {
    assert.equal(check(method, path), undefined);
    assert.equal(check(method, path, { origin: undefined }), false);
    assert.equal(check(method, path, { origin: 'https://other.invalid' }), false);
    assert.equal(check(method, path, { 'x-xsrf-token': undefined }), false);
    assert.equal(check(method, path + '?q=test'), false);
  }
  for (const [method, path] of [
    ['PATCH', ''],
    ['PATCH', '/search'],
    ['POST', '/1'],
    ['POST', '/2/delete'],
    ['DELETE', '/1'],
    ['GET', '/1#test'],
  ]) {
    assert.equal(check(method, path), false);
  }
});

test('lead proxy restricts routes, filters, pagination and write credentials', () => {
  const root = '/api/v1/crm/leads';
  const check = (method, path, changes = {}) =>
    proxy.bypass({ method, url: root + path, headers: { ...headers, ...changes } });
  for (const path of [
    '',
    '/1',
    '/assignees?page=2&per_page=25',
    '/pipeline?archive=active&overdue=1',
    '/3/history?page=1&per_page=10',
    '?archive=active&status=new&priority=urgent&lead_source=manual&assigned_to=2&crm_customer_id=3&page=1&per_page=10',
  ]) {
    assert.equal(check('GET', path), undefined);
  }
  for (const path of [
    '/search',
    '/pipeline?q=test',
    '?q=test',
    '?page=10001',
    '?status=lost&status=won',
    '?priority=private',
    '/4/history?status=new',
    '/assignees?per_page=101',
    '/1?archive=all',
    '/1/../2',
    '/0',
    '/1%2Fhistory',
    '/pipeline?page=1',
    '/',
  ]) {
    assert.equal(check('GET', path), false);
  }
  for (const [method, path] of [
    ['POST', ''],
    ['POST', '/search'],
    ['POST', '/1/stage'],
    ['POST', '/1/reopen'],
    ['POST', '/1/archive'],
    ['POST', '/1/restore'],
    ['PATCH', '/1'],
  ]) {
    assert.equal(check(method, path), undefined);
    assert.equal(check(method, path, { origin: undefined }), false);
    assert.equal(check(method, path, { 'x-xsrf-token': undefined }), false);
    assert.equal(check(method, path, { origin: 'https://other.invalid' }), false);
    assert.equal(check(method, path + '?q=test'), false);
  }
  for (const [method, path] of [
    ['POST', '/assignees'],
    ['POST', '/1/history'],
    ['PATCH', '/1/stage'],
    ['DELETE', '/1'],
    ['POST', '/1/sources'],
  ]) {
    assert.equal(check(method, path), false);
  }
});

test('follow-up and reminder routes allow only contract filters and protected writes', () => {
  const root = '/api/v1/crm/';
  const check = (method, path, changes = {}) =>
    proxy.bypass({ method, url: root + path, headers: { ...headers, ...changes } });
  for (const path of [
    'follow-ups?view=today&lead_id=7&assigned_to=5&crm_customer_id=2&page=1&per_page=12',
    'follow-ups/counters?lead_id=1',
    'leads/3/follow-ups/history?page=2&per_page=10',
    'reminders?state=invalidated&page=1',
    'reminders/unread-count',
    'reminders/realtime',
  ]) {
    assert.equal(check('GET', path), undefined);
  }
  for (const path of [
    'follow-ups?view=invalid',
    'follow-ups?lead_id=0',
    'follow-ups?lead_id=2&lead_id=3',
    'follow-ups?note=private',
    'follow-ups/counters?page=1',
    'follow-ups/counters?view=today',
    'leads/1/follow-ups/history?view=today',
    'reminders?state=other',
    'reminders?per_page=101',
    'reminders/realtime?user_id=4',
    'reminders/unread-count?page=1',
    'reminders/1',
    'reminders/1/read',
    'reminders/broadcasting/auth',
    'follow-ups/../reminders',
  ]) {
    assert.equal(check('GET', path), false);
  }
  for (const path of [
    'leads/1/follow-ups/schedule',
    'leads/1/follow-ups/reschedule',
    'leads/1/follow-ups/complete',
    'reminders/1/read',
    'reminders/read',
    'reminders/broadcasting/auth',
  ]) {
    assert.equal(check('POST', path), undefined);
    assert.equal(check('POST', path, { origin: 'https://other.invalid' }), false);
    assert.equal(check('POST', path, { 'x-xsrf-token': undefined }), false);
    assert.equal(check('POST', path + '?q=private'), false);
    assert.equal(check('PATCH', path), false);
  }
  for (const path of [
    'reminders/0/read',
    'reminders/1/delete',
    'leads/1/follow-ups/history',
    'leads/1/follow-ups/clear',
    'reminders/realtime',
    'follow-ups',
  ])
    assert.equal(check('POST', path), false);
});

test('diamond catalog allows only exact routes and protects every write', () => {
  const check = (method, path, h = headers) => proxy.bypass({ method, url: '/api/v1/jewellery/diamond-' + path, headers: h });
  for (const resource of ['shapes', 'weights']) {
    assert.equal(check('GET', resource), undefined);
    for (const [method, path] of [['POST', resource], ['PATCH', resource + '/1'], ['PUT', 'shapes/1/weights']]) {
      assert.equal(check(method, path), undefined);
      assert.equal(check(method, path, { ...headers, 'x-xsrf-token': undefined }), false);
      assert.equal(check(method, path, { ...headers, origin: undefined }), false);
    }
    assert.equal(check('DELETE', resource + '/1'), false);
    assert.equal(check('PUT', resource + '/1'), false);
    assert.equal(check('GET', resource + '/1'), false);
  }
  assert.equal(check('GET', 'shapes/1/weights'), undefined);
  for (const path of ['shapes/0/weights', 'shapes/01/weights', 'weights/1/weights', 'shapes/1/weights?q=1', 'shapes/1/weights/', 'shapes/1%2Fweights', 'shapes/1234567890123456789/weights']) {
    assert.equal(check('GET', path), false);
    assert.equal(check('PUT', path), false);
  }
  assert.equal(check('POST', 'shapes/1/weights'), false);
});
