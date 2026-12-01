// Google Calendar event building, diffing, OAuth, and cleanup. No network.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}

(async function () {
  const gcal = await import('../supabase/functions/_shared/gcal.mjs');
  const handlers = await import('../supabase/functions/_shared/gcal-handlers.mjs');

  assert.strictEqual(gcal.SCOPE, 'https://www.googleapis.com/auth/calendar.app.created');
  assert.ok(!gcal.SCOPE.includes('calendar.events'));
  assert.ok(gcal.SCOPE !== 'https://www.googleapis.com/auth/calendar');
  const url = gcal.authUrl('abc123state', 'client-id');
  assert.strictEqual(gcal.scopeIsAppCreatedOnly(url), true);
  const params = new URL(url).searchParams;
  assert.strictEqual(params.get('client_id'), 'client-id');
  assert.strictEqual(params.get('redirect_uri'), 'https://thyrgloermygnezfareg.supabase.co/functions/v1/gcal-oauth');
  assert.strictEqual(params.get('response_type'), 'code');
  assert.strictEqual(params.get('access_type'), 'offline');
  assert.strictEqual(params.get('prompt'), 'consent');
  assert.strictEqual(params.get('state'), 'abc123state');
  assert.ok(url.indexOf('https://accounts.google.com/o/oauth2/v2/auth?') === 0);
  assert.strictEqual(gcal.safeOrigin('https://evil.example'), 'https://coachtrainerapp.com');
  assert.strictEqual(gcal.safeOrigin('http://127.0.0.1:8787'), 'http://127.0.0.1:8787');
  assert.strictEqual(gcal.safeOrigin('http://localhost:3000'), 'http://localhost:3000');
  assert.strictEqual(gcal.returnUrl('https://coachtrainerapp.com', 'connected'), 'https://coachtrainerapp.com/#/programs?gcal=connected');
  assert.strictEqual(gcal.returnUrl('https://evil.example', 'nope'), 'https://coachtrainerapp.com/#/programs?gcal=error');

  assert.strictEqual(gcal.safeTitle('Morning lift – ada@example.com'), 'Morning lift – Client');
  assert.strictEqual(gcal.safeTitle('ada@example.com'), 'Client');
  assert.strictEqual(gcal.safeTitle('Coach day'), 'Coach day');
  assert.strictEqual(gcal.safeTitle(''), 'Workout');

  const zone = 'America/Guayaquil';
  const free = [
    { id: '11111111-1111-4111-8111-111111111111', title: 'Morning lift', day: '2026-11-12', start: '09:00', end: '10:30' },
    { id: 'guest-aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', title: 'Saturday circuit', day: '2026-11-14', start: '08:00', end: '09:00' }
  ];
  const enthusiast = [
    { id: '22222222-2222-4222-8222-222222222222', title: 'Fan lift', day: '2026-11-13', start: '06:00', end: '07:00' },
    { id: 'guest-bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', title: 'Saturday circuit', day: '2026-11-14', start: null, end: null }
  ];
  const trainer = [
    { id: '33333333-3333-4333-8333-333333333333', title: 'Coach day', day: '2026-11-12', start: '07:00', end: '08:00' },
    { id: '44444444-4444-4444-8444-444444444444', title: 'Morning lift – Jane', day: '2026-11-12', start: '09:00', end: '10:30' }
  ];
  const master = [
    { id: '55555555-5555-4555-8555-555555555555', title: 'Master day', day: '2026-11-15', start: '05:00', end: '06:00' },
    { id: '66666666-6666-4666-8666-666666666666', title: 'Free lift – Client', day: '2026-11-14', start: '11:00', end: '12:00' }
  ];
  assert.ok(!master[1].title.includes('@'));
  assert.ok(trainer[1].title.indexOf('Jane') > 0);
  assert.ok(free.some(function (row) { return row.id.indexOf('guest-') === 0; }));
  assert.ok(enthusiast.some(function (row) { return row.id.indexOf('guest-') === 0; }));

  const timed = gcal.googleEvent(free[0], zone);
  assert.strictEqual(timed.summary, 'Morning lift');
  assert.strictEqual(timed.description, 'https://coachtrainerapp.com');
  assert.strictEqual(timed.start.dateTime, '2026-11-12T09:00:00');
  assert.strictEqual(timed.start.timeZone, zone);
  assert.strictEqual(timed.end.dateTime, '2026-11-12T10:30:00');
  const allday = gcal.googleEvent(enthusiast[1], zone);
  assert.strictEqual(allday.start.date, '2026-11-14');
  assert.strictEqual(allday.end.date, '2026-11-15');
  const named = gcal.googleEvent({ title: 'Morning lift – ada@example.com', day: '2026-11-12', start: '09:00', end: '10:00' }, zone);
  assert.strictEqual(named.summary, 'Morning lift – Client');
  assert.ok(JSON.stringify(named).indexOf('@') === -1);

  const hashA = await gcal.payloadHash(trainer[1], zone);
  const hashB = await gcal.payloadHash(Object.assign({}, trainer[1], { title: 'Morning lift – Janet' }), zone);
  assert.notStrictEqual(hashA, hashB);
  const same = await gcal.payloadHash(trainer[1], zone);
  assert.strictEqual(hashA, same);

  const prepared = await gcal.prepareEvents(trainer, zone);
  const plan = gcal.planDiff(prepared, [
    { source_key: trainer[0].id, google_event_id: 'g1', payload_hash: prepared[0].hash },
    { source_key: trainer[1].id, google_event_id: 'g2', payload_hash: 'stale' },
    { source_key: 'gone', google_event_id: 'g3', payload_hash: 'old' }
  ]);
  assert.deepStrictEqual(plan.insert.map(function (row) { return row.source_key; }), []);
  assert.deepStrictEqual(plan.unchanged.map(function (row) { return row.source_key; }), [trainer[0].id]);
  assert.deepStrictEqual(plan.patch.map(function (row) { return row.google_event_id; }), ['g2']);
  assert.deepStrictEqual(plan.remove.map(function (row) { return row.google_event_id; }), ['g3']);

  const fresh = gcal.planDiff(prepared, []);
  assert.strictEqual(fresh.insert.length, 2);
  assert.strictEqual(fresh.patch.length, 0);
  assert.strictEqual(fresh.remove.length, 0);

  assert.strictEqual(gcal.isInvalidGrant({ error: 'invalid_grant' }), true);
  assert.strictEqual(gcal.isNotFound(404), true);
  assert.strictEqual(gcal.isNotFound(200), false);

  const material = 'test-token-key';
  const secret = await gcal.encryptSecret('refresh-1', material);
  assert.ok(secret.indexOf('refresh-1') === -1);
  assert.strictEqual(await gcal.decryptSecret(secret, material), 'refresh-1');
  await assert.rejects(function () { return gcal.decryptSecret(secret, 'other'); });

  function memory() {
    const bag = { connections: {}, map: [], states: [], approved: {}, events: {}, queue: [] };
    return {
      bag: bag,
      async insertState(row) { bag.states.push(Object.assign({ used_at: null }, row)); },
      async consumeState(state) {
        const row = bag.states.filter(function (item) {
          return item.state === state && !item.used_at && Date.parse(item.expires_at) > Date.now();
        })[0];
        if (!row) return null;
        row.used_at = new Date().toISOString();
        return { user_id: row.user_id, return_origin: row.return_origin };
      },
      async approved(id) { return bag.approved[id] !== false; },
      async getConnection(id) { return bag.connections[id] || null; },
      async saveConnection(row) { bag.connections[row.user_id] = Object.assign({}, bag.connections[row.user_id] || {}, row); },
      async saveTokens(id, fields) { bag.connections[id] = Object.assign({}, bag.connections[id], fields); },
      async saveCalendar(id, calendarId, summary) {
        bag.connections[id].calendar_id = calendarId;
        bag.connections[id].calendar_summary = summary;
        bag.connections[id].status = 'connected';
      },
      async listEvents(id) { return bag.events[id] || { timezone: 'UTC', events: [] }; },
      async listMap(id) { return bag.map.filter(function (row) { return row.user_id === id; }); },
      async upsertMap(row) {
        bag.map = bag.map.filter(function (item) { return !(item.user_id === row.user_id && item.source_key === row.source_key); });
        bag.map.push(row);
      },
      async deleteMap(id, key) {
        bag.map = bag.map.filter(function (item) { return !(item.user_id === id && item.source_key === key); });
      },
      async clearMap(id) { bag.map = bag.map.filter(function (item) { return item.user_id !== id; }); },
      async markReconnect(id, message) {
        if (bag.connections[id]) {
          bag.connections[id].status = 'needs_reconnect';
          bag.connections[id].last_error = message;
          bag.connections[id].access_token = null;
        }
        bag.queue = bag.queue.filter(function (row) { return row.user_id !== id; });
      },
      async markSynced(id) {
        bag.connections[id].status = 'connected';
        bag.connections[id].last_error = null;
        bag.queue = bag.queue.filter(function (row) { return row.user_id !== id; });
      },
      async failQueue(id, message) { bag.queue.push({ user_id: id, last_error: message }); },
      async deleteUserRows(id) {
        delete bag.connections[id];
        bag.map = bag.map.filter(function (item) { return item.user_id !== id; });
        bag.states = bag.states.filter(function (item) { return item.user_id !== id; });
        bag.queue = bag.queue.filter(function (item) { return item.user_id !== id; });
      },
      async dueUsers() { return bag.queue.map(function (row) { return row.user_id; }); },
      async status(id) {
        const row = bag.connections[id];
        if (!row) return { connected: false, calendar_summary: 'Coach Trainer', needs_reconnect: false };
        return {
          connected: row.status === 'connected' && !!row.calendar_id,
          calendar_summary: row.calendar_summary || 'Coach Trainer',
          needs_reconnect: row.status === 'needs_reconnect'
        };
      }
    };
  }

  const env = { GOOGLE_CLIENT_ID: 'client-id', GOOGLE_CLIENT_SECRET: 'client-secret', GCAL_TOKEN_KEY: material };
  const db = memory();
  const user = '77777777-7777-4777-8777-777777777777';
  db.bag.approved[user] = true;
  db.bag.events[user] = { timezone: zone, events: free };
  const started = await handlers.startOauth({ db: db, env: env, userId: user, origin: 'https://coachtrainerapp.com' });
  assert.strictEqual(started.status, 200);
  const startedBody = JSON.parse(await started.text());
  assert.strictEqual(gcal.scopeIsAppCreatedOnly(startedBody.url), true);
  const state = new URL(startedBody.url).searchParams.get('state');
  assert.strictEqual(db.bag.states.length, 1);
  assert.strictEqual(db.bag.states[0].user_id, user);

  const calls = [];
  function fakeFetch(target, init) {
    const href = String(target);
    calls.push(init && init.method ? init.method + ' ' + href : href);
    if (href.indexOf('oauth2.googleapis.com/token') !== -1) {
      return jsonResponse(200, { access_token: 'access-1', refresh_token: 'refresh-1', expires_in: 3600 });
    }
    if (href.indexOf('/calendars') !== -1 && init && init.method === 'POST' && href.indexOf('/events') === -1) {
      const body = JSON.parse(init.body);
      assert.strictEqual(body.summary, 'Coach Trainer');
      return jsonResponse(200, { id: 'cal-1', summary: 'Coach Trainer' });
    }
    if (href.indexOf('/events') !== -1 && init && init.method === 'POST') {
      const body = JSON.parse(init.body);
      assert.ok(body.summary.indexOf('@') === -1);
      return jsonResponse(200, { id: 'ev-' + calls.length });
    }
    return jsonResponse(200, {});
  }
  const finished = await handlers.finishOauth({
    db: db,
    env: env,
    fetchImpl: fakeFetch,
    url: 'https://thyrgloermygnezfareg.supabase.co/functions/v1/gcal-oauth?code=the-code&state=' + state
  });
  assert.strictEqual(finished.status, 302);
  assert.strictEqual(finished.headers.get('location'), 'https://coachtrainerapp.com/#/programs?gcal=connected');
  assert.strictEqual(db.bag.connections[user].calendar_id, 'cal-1');
  assert.ok(db.bag.connections[user].refresh_token.indexOf('refresh-1') === -1);
  assert.strictEqual(db.bag.map.length, 2);
  const again = await handlers.finishOauth({
    db: db,
    env: env,
    fetchImpl: fakeFetch,
    url: 'https://thyrgloermygnezfareg.supabase.co/functions/v1/gcal-oauth?code=the-code&state=' + state
  });
  assert.strictEqual(again.headers.get('location'), 'https://coachtrainerapp.com/#/programs?gcal=error');

  const status = await db.status(user);
  assert.deepStrictEqual(status, { connected: true, calendar_summary: 'Coach Trainer', needs_reconnect: false });
  assert.ok(!Object.prototype.hasOwnProperty.call(status, 'refresh_token'));

  const changed = Object.assign({}, free[0], { title: 'Morning lift updated' });
  db.bag.events[user] = { timezone: zone, events: [changed] };
  const patchCalls = [];
  const patchFetch = function (target, init) {
    patchCalls.push((init && init.method) + ' ' + String(target));
    if (String(target).indexOf('/token') !== -1) return jsonResponse(200, { access_token: 'access-2', expires_in: 3600 });
    if (init && init.method === 'PATCH') return jsonResponse(200, { id: 'kept' });
    if (init && init.method === 'DELETE') return jsonResponse(204, {});
    return jsonResponse(500, { error: 'unexpected' });
  };
  db.bag.connections[user].token_expires_at = new Date(Date.now() - 1000).toISOString();
  const patched = await gcal.runSync({ db: db, google: gcal.googleClient({ fetch: patchFetch, clientId: 'client-id', clientSecret: 'client-secret' }), userId: user, material: material });
  assert.strictEqual(patched.ok, true);
  assert.ok(patchCalls.some(function (line) { return line.indexOf('PATCH') === 0; }));
  assert.ok(patchCalls.some(function (line) { return line.indexOf('DELETE') === 0; }));
  assert.strictEqual(db.bag.map.filter(function (row) { return row.user_id === user; }).length, 1);

  const lost = memory();
  lost.bag.approved[user] = true;
  lost.bag.events[user] = { timezone: 'UTC', events: master };
  lost.bag.connections[user] = {
    user_id: user,
    refresh_token: await gcal.encryptSecret('refresh-lost', material),
    access_token: null,
    token_expires_at: null,
    calendar_id: 'missing-cal',
    calendar_summary: 'Coach Trainer',
    status: 'connected'
  };
  lost.bag.map.push({ user_id: user, source_key: 'stale', google_event_id: 'old', payload_hash: 'x' });
  const lostCalls = [];
  const lostFetch = function (target, init) {
    const href = String(target);
    const method = init && init.method;
    lostCalls.push(method + ' ' + href);
    if (href.indexOf('/token') !== -1) return jsonResponse(200, { access_token: 'access-lost', expires_in: 3600 });
    if (method === 'POST' && href.indexOf('/events') === -1) return jsonResponse(200, { id: 'cal-new', summary: 'Coach Trainer' });
    if (method === 'GET') return jsonResponse(404, { error: { errors: [{ reason: 'notFound' }] } });
    if (method === 'POST' && href.indexOf('/events') !== -1) return jsonResponse(200, { id: 'new-' + lostCalls.length });
    if (method === 'PATCH' || method === 'DELETE') return jsonResponse(404, { error: { code: 404 } });
    return jsonResponse(500, {});
  };
  const healed = await gcal.runSync({
    db: lost,
    google: gcal.googleClient({ fetch: lostFetch, clientId: 'client-id', clientSecret: 'client-secret' }),
    userId: user,
    material: material
  });
  assert.strictEqual(healed.ok, true);
  assert.strictEqual(healed.recreated, true);
  assert.strictEqual(lost.bag.connections[user].calendar_id, 'cal-new');
  assert.ok(lost.bag.map.every(function (row) { return row.source_key !== 'stale'; }));
  assert.strictEqual(lost.bag.map.length, 2);
  assert.ok(lostCalls.some(function (line) { return line.indexOf('POST') === 0 && line.indexOf('/calendars') !== -1 && line.indexOf('/events') === -1; }));

  const revoked = memory();
  revoked.bag.connections[user] = {
    user_id: user,
    refresh_token: await gcal.encryptSecret('revoked', material),
    calendar_id: 'cal-1',
    status: 'connected',
    calendar_summary: 'Coach Trainer'
  };
  const grantFetch = function (target) {
    if (String(target).indexOf('/token') !== -1) return jsonResponse(400, { error: 'invalid_grant', error_description: 'Token has been expired or revoked.' });
    throw new Error('events should not be called');
  };
  const broken = await gcal.runSync({
    db: revoked,
    google: gcal.googleClient({ fetch: grantFetch, clientId: 'client-id', clientSecret: 'client-secret' }),
    userId: user,
    material: material
  });
  assert.strictEqual(broken.needsReconnect, true);
  assert.strictEqual(revoked.bag.connections[user].status, 'needs_reconnect');
  const reconnect = await revoked.status(user);
  assert.strictEqual(reconnect.connected, false);
  assert.strictEqual(reconnect.needs_reconnect, true);

  const goneCalls = [];
  const goneFetch = function (target, init) {
    goneCalls.push((init && init.method) + ' ' + String(target));
    if (String(target).indexOf('/token') !== -1) return jsonResponse(200, { access_token: 'access-gone', expires_in: 60 });
    if (String(target).indexOf('/revoke') !== -1) return jsonResponse(200, {});
    if (init && init.method === 'DELETE') return jsonResponse(404, {});
    return jsonResponse(500, {});
  };
  await gcal.disconnectUser({
    db: db,
    google: gcal.googleClient({ fetch: goneFetch, clientId: 'client-id', clientSecret: 'client-secret' }),
    userId: user,
    material: material
  });
  assert.strictEqual(db.bag.connections[user], undefined);
  assert.strictEqual(db.bag.map.filter(function (row) { return row.user_id === user; }).length, 0);
  assert.ok(goneCalls.some(function (line) { return line.indexOf('DELETE') === 0; }));
  assert.ok(goneCalls.some(function (line) { return line.indexOf('/revoke') !== -1; }));

  const sql = read('supabase/migrations/20261201193000_gcal_sync.sql');
  [
    'gcal_oauth_states',
    'gcal_connections',
    'gcal_event_map',
    'gcal_sync_queue',
    'gcal_connection_status',
    'gcal_events_for_user',
    'calendar_feed_for_token',
    'guest-',
    'circuit_placement_invites',
    'share_with_trainer',
    'enable row level security',
    'revoke all on public.gcal_connections from public, anon, authenticated',
    'grant execute on function public.gcal_connection_status() to authenticated',
    'revoke all on function public.gcal_events_for_user(uuid) from public, anon, authenticated',
    'pg_cron',
    'exception when others then'
  ].forEach(function (bit) {
    assert.ok(sql.indexOf(bit) !== -1, bit);
  });
  assert.ok(sql.indexOf('grant select') === -1 || sql.indexOf('grant select, insert, update, delete on public.gcal_connections to service_role') !== -1);
  assert.ok(sql.indexOf('to authenticated') === -1 || sql.indexOf('gcal_connections to authenticated') === -1);

  const config = read('supabase/config.toml');
  assert.ok(config.indexOf('[functions.gcal-oauth]') !== -1);
  assert.ok(config.indexOf('[functions.gcal-sync]') !== -1);
  assert.ok(/\[functions\.gcal-oauth\]\s*verify_jwt = false/.test(config));
  assert.ok(/\[functions\.gcal-sync\]\s*verify_jwt = false/.test(config));
  const oauthFn = read('supabase/functions/gcal-oauth/index.ts');
  const syncFn = read('supabase/functions/gcal-sync/index.ts');
  assert.ok(oauthFn.indexOf('supabase.auth.getUser(jwt)') !== -1);
  assert.ok(syncFn.indexOf('supabase.auth.getUser(jwt)') !== -1);
  assert.ok(oauthFn.indexOf("auth: 'none'") !== -1);
  assert.ok(read('supabase/functions/delete-account/index.ts').indexOf('disconnectUser') !== -1);
  const app = read('app.js');
  assert.ok(app.indexOf('settings-google') === -1);
  assert.ok(app.indexOf('loadGoogle') !== -1);
  assert.ok(app.indexOf("invoke('gcal-sync'") !== -1 || read('auth.js').indexOf("invoke('gcal-sync'") !== -1);

  console.log('gcal ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});

function jsonResponse(status, body) {
  return {
    status: status,
    ok: status >= 200 && status < 300,
    text: async function () { return JSON.stringify(body); }
  };
}
