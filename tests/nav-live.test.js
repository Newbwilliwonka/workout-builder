// Source checks for live nav dots, red unread badges, and the empty title.
// No network and no database. node tests/nav-live.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const css = fs.readFileSync(path.join(root, 'style.css'), 'utf8');
const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
const auth = fs.readFileSync(path.join(root, 'auth.js'), 'utf8');
const hub = fs.readFileSync(path.join(root, 'hub.js'), 'utf8');
const sends = fs.readFileSync(path.join(root, 'sends.js'), 'utf8');
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261202190000_nav_live_badges.sql'), 'utf8');

assert.ok(html.indexOf('<h1 id="title"></h1>') !== -1);
assert.strictEqual(html.indexOf('<h1 id="title">Workouts</h1>'), -1);
assert.strictEqual(html.indexOf('id="title">Workouts'), -1);

assert.ok(css.indexOf('#thread-list .count{background:var(--danger)}') !== -1);
assert.ok(css.indexOf('#admin-count{background:var(--danger)}') !== -1);
assert.strictEqual(css.indexOf('#admin-count{background:var(--pri)}'), -1);
assert.ok(css.indexOf('button.hub-card .hub-by .hub-reply-meta{') !== -1);

assert.strictEqual(app.indexOf('wb.receivedSeen'), -1);
assert.strictEqual(app.indexOf('paintReceivedDot'), -1);
assert.strictEqual(app.indexOf('markReceivedSeen'), -1);
assert.strictEqual(app.indexOf('unseenReceivedCount'), -1);
assert.strictEqual(app.indexOf('paintRequestBadges'), -1);
assert.strictEqual(app.indexOf('refreshRequestBadges'), -1);
assert.strictEqual(app.indexOf('trainerRequestCount'), -1);
assert.ok(app.indexOf("page === 'workouts' || page === 'w' || page === 'play' || page === 'view' || page === 'received' || page === 'send' || page === 'circuits'") !== -1);
assert.ok(app.indexOf("table === 'hub_replies' || table === 'trainer_requests'") !== -1);
assert.ok(app.indexOf("['workouts-nav', 'workouts']") !== -1);
assert.ok(app.indexOf('navHoldQuiet') !== -1);
assert.ok(app.indexOf('WBHub.refreshLive') !== -1);
assert.strictEqual(sends.indexOf('markSeen'), -1);

assert.ok(auth.indexOf("section !== 'workouts'") !== -1);
assert.ok(auth.indexOf("table: 'messages'") !== -1);
assert.ok(auth.indexOf("table: 'shared_dashboards'") !== -1);
assert.ok(auth.indexOf("table: 'workout_copies'") !== -1);
assert.ok(auth.indexOf('hub_unread_replies') !== -1);
assert.ok(auth.indexOf('hub_mark_post_seen') !== -1);
assert.ok(auth.indexOf('workouts: Math.max(0, Number(data.workouts) || 0)') !== -1);

assert.ok(hub.indexOf('hub-reply-meta') !== -1);
assert.ok(hub.indexOf('unreadReplies') !== -1);
assert.ok(hub.indexOf('listSeq') !== -1);
assert.ok(hub.indexOf('refreshLive') !== -1);
assert.ok(hub.indexOf('hubMarkPostSeen') !== -1);
assert.ok(hub.indexOf('hubUnreadReplies') !== -1);

assert.ok(!/\bbegin\s*;/i.test(sql));
assert.ok(!/\bcommit\s*;/i.test(sql));
assert.ok(!/email/i.test(sql));
assert.ok(sql.includes("set search_path = ''"));
assert.ok(sql.includes('security invoker'));
assert.ok(sql.includes('workouts_at timestamptz'));
assert.ok(sql.includes('set workouts_at = now()'));
assert.ok(sql.includes('public.hub_post_seen'));
assert.ok(sql.includes('user_id = (select auth.uid())'));
assert.ok(sql.includes('hub_unread_replies'));
assert.ok(sql.includes('hub_mark_post_seen'));
assert.ok(sql.includes("p_section not in ('messages', 'hub', 'tracking', 'workouts')"));
assert.ok(sql.includes("membership in ('trainer', 'master_trainer')"));
assert.ok(sql.includes('d.viewed_at is null'));
assert.ok(sql.includes('public.workout_copies'));
assert.ok(sql.includes('public.shared_dashboards'));
assert.ok(sql.includes('replica identity full'));
assert.ok(sql.includes('supabase_realtime'));
assert.ok(sql.includes('on conflict (user_id, post_id) do nothing'));
assert.ok(sql.includes('private.nav_live_baseline'));

console.log('NAV LIVE SOURCE OK');
