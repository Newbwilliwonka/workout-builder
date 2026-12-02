// Workouts seen stamps, tracking dots, and per-post Hub unread replies.
// Local Postgres only. node tests/nav-live-sql.test.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const liveName = '20261202190000_nav_live_badges.sql';
const liveFile = path.join(root, 'supabase/migrations', liveName);

const T = '11111111-1111-4111-8111-111111111111';
const C = '22222222-2222-4222-8222-222222222222';
const O = '33333333-3333-4333-8333-333333333333';
const S = '44444444-4444-4444-8444-444444444444';
const N = '55555555-5555-4555-8555-555555555555';
const POST = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1';
const POST2 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa2';
const REPLY = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb1';
const COPY = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc1';
const COPYN = 'cccccccc-cccc-4ccc-8ccc-ccccccccccc2';
const SHARE = 'dddddddd-dddd-4ddd-8ddd-ddddddddddd1';

function psql(db, sql, filePath) {
  const args = ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-d', db];
  const opts = { encoding: 'utf8' };
  if (filePath) args.push('-f', filePath);
  else {
    args.push('-f', '-');
    opts.input = sql;
  }
  const res = spawnSync('sudo', args, opts);
  if (res.status !== 0) {
    console.error(res.stdout);
    console.error(res.stderr);
    process.exit(res.status || 1);
  }
  return res.stdout || '';
}

const migrations = fs.readdirSync(path.join(root, 'supabase/migrations'))
  .filter(function (name) { return name.endsWith('.sql') && name < liveName; })
  .sort();

psql('postgres', 'drop database if exists wb_nav_live_test;\ncreate database wb_nav_live_test;\n');
psql('wb_nav_live_test', `
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
do $$ begin create role service_role nologin; exception when duplicate_object then null; end $$;
create schema if not exists auth;
create table auth.users (id uuid primary key, email text);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
create publication supabase_realtime;
`);
migrations.forEach(function (name) {
  psql('wb_nav_live_test', null, path.join(root, 'supabase/migrations', name));
});

psql('wb_nav_live_test', `
insert into auth.users (id, email) values
  ('${T}', 'coach@example.com'),
  ('${C}', 'ada@example.com'),
  ('${O}', 'other@example.com'),
  ('${S}', 'stranger@example.com'),
  ('${N}', 'new@example.com');
update public.profiles set access_approved = true, membership = 'trainer', display_name = 'Coach Kim' where id = '${T}';
update public.profiles set access_approved = true, membership = 'free_client', display_name = 'Ada Client' where id = '${C}';
update public.profiles set access_approved = true, membership = 'enthusiast', display_name = 'Other Person' where id = '${O}';
update public.profiles set access_approved = true, membership = 'free_client', display_name = 'Stranger' where id = '${S}';
update public.profiles set access_approved = true, membership = 'free_client', display_name = 'No Stamp' where id = '${N}';
insert into public.nav_seen (user_id, messages_at, hub_at, tracking_at)
values ('${C}', '2020-01-01', '2020-08-01', '2020-03-01');
insert into public.hub_posts (id, author_id, title, body, created_at)
values ('${POST}', '${C}', 'Old post', 'Before the change.', '2020-05-01');
insert into public.hub_posts (id, author_id, title, body, created_at)
values ('${POST2}', '${O}', 'Their post', 'Not Ada.', '2020-05-02');
insert into public.hub_replies (id, post_id, author_id, body, created_at)
values ('${REPLY}', '${POST}', '${O}', 'Old reply', '2020-07-01');
insert into public.workout_copies (id, owner_id, trainer_id, name, items, created_at)
values
  ('${COPY}', '${C}', '${T}', 'Old copy', '[]'::jsonb, '2020-04-01'),
  ('${COPYN}', '${N}', '${T}', 'Old copy', '[]'::jsonb, '2020-04-01');
insert into public.shared_dashboards (id, client_id, trainer_id, trainer_name, as_of, cards, created_at, viewed_at)
values ('${SHARE}', '${C}', '${T}', 'Coach Kim', '2020-08-01', '[{"type":"plan"}]'::jsonb, '2020-08-01', null);
`);

psql('wb_nav_live_test', null, liveFile);
psql('wb_nav_live_test', null, liveFile);

psql('wb_nav_live_test', `
do $$
declare n int; ident "char"; opened timestamptz; stamped timestamptz;
begin
  select count(*) into n from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'workout_copies';
  if n <> 1 then raise exception 'workout_copies realtime %', n; end if;
  select count(*) into n from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'shared_dashboards';
  if n <> 1 then raise exception 'shared_dashboards realtime %', n; end if;
  select relreplident into ident from pg_class where oid = 'public.workout_copies'::regclass;
  if ident <> 'f' then raise exception 'workout_copies replica %', ident; end if;
  select relreplident into ident from pg_class where oid = 'public.shared_dashboards'::regclass;
  if ident <> 'f' then raise exception 'shared_dashboards replica %', ident; end if;

  select workouts_at into stamped from public.nav_seen where user_id = '${C}';
  if stamped is null then raise exception 'workouts_at was not backfilled'; end if;
  if stamped <= '2020-08-01'::timestamptz then raise exception 'backfill kept the old hub stamp'; end if;
  select s.seen_at into opened from public.hub_post_seen s where s.user_id = '${C}' and s.post_id = '${POST}';
  if opened is null or opened < '2020-07-01'::timestamptz then
    raise exception 'old post was not seeded %', opened;
  end if;
  if (select count(*) from public.hub_post_seen) <> 2 then
    raise exception 'seed missed a post';
  end if;
end $$;

set role authenticated;
select set_config('request.jwt.claim.sub', '${C}', false);
do $$
declare n int; red int;
begin
  select (public.nav_badges()->>'workouts')::int into n;
  if n <> 0 then raise exception 'old copy lit the dot %', n; end if;
  select (public.nav_badges()->>'tracking')::int into n;
  if n <> 1 then raise exception 'unviewed dashboard %', n; end if;
  select count(*) into n from public.hub_unread_replies();
  if n <> 0 then raise exception 'old reply flooded the post %', n; end if;
  select count(*) into red from public.hub_post_seen where user_id = '${C}';
  if red <> 1 then raise exception 'client could not read their seen row %', red; end if;
  if public.hub_mark_post_seen('${POST2}'::uuid) is not null then
    raise exception 'marked someone else''s post';
  end if;
  if public.nav_badges() - 'messages' - 'hub' - 'tracking' - 'workouts' <> '{}'::jsonb then
    raise exception 'extra badge fields %', public.nav_badges();
  end if;
  if position('@' in public.nav_badges()::text) > 0 then
    raise exception 'badges leaked an address';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '${N}', false);
do $$
declare n int;
begin
  select (public.nav_badges()->>'workouts')::int into n;
  if n <> 1 then raise exception 'person with no stamp missed the copy %', n; end if;
  select (public.nav_badges()->>'tracking')::int into n;
  if n <> 0 then raise exception 'person with no share counted tracking %', n; end if;
end $$;

select set_config('request.jwt.claim.sub', '${S}', false);
do $$
declare n int;
begin
  select count(*) into n from public.hub_post_seen;
  if n <> 0 then raise exception 'stranger read seen rows %', n; end if;
  select count(*) into n from public.nav_seen;
  if n <> 0 then raise exception 'stranger read nav rows %', n; end if;
  begin
    update public.hub_post_seen set seen_at = now() where user_id = '${C}';
    if found then raise exception 'stranger updated a seen row'; end if;
  exception when others then
    if sqlerrm not like '%row-level security%' then raise; end if;
  end;
  begin
    insert into public.hub_post_seen (user_id, post_id, seen_at)
    values ('${S}', '${POST2}', now());
    raise exception 'stranger stamped a post they did not write';
  exception when others then
    if sqlerrm not like '%row-level security%' and sqlerrm not like '%violates%' then raise; end if;
  end;
end $$;

reset role;
select set_config('request.jwt.claim.sub', '', false);
insert into public.workout_copies (id, owner_id, trainer_id, name, items, created_at)
values ('cccccccc-cccc-4ccc-8ccc-ccccccccccc3', '${C}', '${T}', 'New copy', '[]'::jsonb, now());
insert into public.hub_replies (id, post_id, author_id, body, created_at)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb2', '${POST}', '${O}', 'New reply', now());
insert into public.hub_replies (id, post_id, author_id, body, created_at)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb3', '${POST}', '${C}', 'My reply', now());
insert into public.hub_replies (id, post_id, author_id, body, created_at)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb4', '${POST2}', '${C}', 'On theirs', now());

set role authenticated;
select set_config('request.jwt.claim.sub', '${C}', false);
do $$
declare n int; got int;
begin
  select (public.nav_badges()->>'workouts')::int into n;
  if n <> 1 then raise exception 'new copy %', n; end if;
  select (public.nav_badges()->>'hub')::int into n;
  if n <> 1 then raise exception 'new hub reply %', n; end if;
  select u.unread into got from public.hub_unread_replies() u where u.post_id = '${POST}';
  if got <> 1 then raise exception 'per-post unread %', got; end if;
  perform public.nav_mark_seen('hub');
  select (public.nav_badges()->>'hub')::int into n;
  if n <> 0 then raise exception 'opening hub left the dot %', n; end if;
  select u.unread into got from public.hub_unread_replies() u where u.post_id = '${POST}';
  if got <> 1 then raise exception 'opening hub cleared the post badge %', got; end if;
  if public.hub_mark_post_seen('${POST}'::uuid) is null then
    raise exception 'opening the post did not stamp it';
  end if;
  select count(*) into n from public.hub_unread_replies();
  if n <> 0 then raise exception 'open post left a badge %', n; end if;
  perform public.nav_mark_seen('workouts');
  select (public.nav_badges()->>'workouts')::int into n;
  if n <> 0 then raise exception 'opening workouts left the dot %', n; end if;
  perform public.nav_mark_seen('tracking');
  select (public.nav_badges()->>'tracking')::int into n;
  if n <> 1 then raise exception 'opening tracking hid an unviewed dashboard %', n; end if;
end $$;

reset role;
select set_config('request.jwt.claim.sub', '', false);
update public.shared_dashboards set viewed_at = now() where id = '${SHARE}';
insert into public.shared_dashboards (id, client_id, trainer_id, trainer_name, as_of, cards, viewed_at)
values
  ('dddddddd-dddd-4ddd-8ddd-ddddddddddd2', '${C}', '${T}', 'Coach Kim', '2026-12-02', '[{"type":"workouts"}]'::jsonb, now()),
  ('dddddddd-dddd-4ddd-8ddd-ddddddddddd3', '${C}', '${T}', 'Coach Kim', '2026-12-03', '[{"type":"plan"}]'::jsonb, null);
insert into public.workout_copies (id, owner_id, trainer_id, name, items, created_at)
values ('cccccccc-cccc-4ccc-8ccc-ccccccccccc4', '${C}', '${T}', 'Later copy', '[]'::jsonb, now() + interval '1 minute');
insert into public.hub_replies (id, post_id, author_id, body, created_at)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb5', '${POST}', '${O}', 'After open', now() + interval '1 minute');

set role authenticated;
select set_config('request.jwt.claim.sub', '${C}', false);
do $$
declare n int; got int;
begin
  select (public.nav_badges()->>'workouts')::int into n;
  if n <> 1 then raise exception 'copy after workouts %', n; end if;
  select (public.nav_badges()->>'tracking')::int into n;
  if n <> 1 then raise exception 'viewed share counted or unviewed missed %', n; end if;
  select u.unread into got from public.hub_unread_replies() u where u.post_id = '${POST}';
  if got <> 1 then raise exception 'reply after open %', got; end if;
  begin
    perform public.nav_mark_seen('nope');
    raise exception 'bad section was stored';
  exception when others then
    if sqlerrm not like '%not available%' then raise; end if;
  end;
end $$;

reset role;
select set_config('request.jwt.claim.sub', '', false);
update public.profiles set membership = 'trainer' where id = '${C}';
set role authenticated;
select set_config('request.jwt.claim.sub', '${C}', false);
do $$
declare n int;
begin
  select (public.nav_badges()->>'workouts')::int into n;
  if n <> 0 then raise exception 'trainer workouts %', n; end if;
  select (public.nav_badges()->>'tracking')::int into n;
  if n <> 0 then raise exception 'trainer tracking %', n; end if;
end $$;

reset role;
select set_config('request.jwt.claim.sub', '', false);
update public.profiles set membership = 'master_trainer' where id = '${C}';
set role authenticated;
select set_config('request.jwt.claim.sub', '${C}', false);
do $$
declare n int;
begin
  select (public.nav_badges()->>'workouts')::int into n;
  if n <> 0 then raise exception 'master trainer workouts %', n; end if;
  select (public.nav_badges()->>'tracking')::int into n;
  if n <> 0 then raise exception 'master trainer tracking %', n; end if;
end $$;

reset role;
select set_config('request.jwt.claim.sub', '', false);
update public.profiles set membership = 'enthusiast' where id = '${C}';
set role authenticated;
select set_config('request.jwt.claim.sub', '${C}', false);
do $$
declare n int;
begin
  select (public.nav_badges()->>'workouts')::int into n;
  if n <> 1 then raise exception 'enthusiast workouts %', n; end if;
  select (public.nav_badges()->>'tracking')::int into n;
  if n <> 1 then raise exception 'enthusiast tracking %', n; end if;
end $$;

reset role;
select set_config('request.jwt.claim.sub', '', false);
update public.profiles set membership = 'free_client' where id = '${C}';
set role authenticated;
select set_config('request.jwt.claim.sub', '${C}', false);
do $$
declare n int; got int;
begin
  select (public.nav_badges()->>'workouts')::int into n;
  if n <> 1 then raise exception 'free client workouts %', n; end if;
  select (public.nav_badges()->>'tracking')::int into n;
  if n <> 1 then raise exception 'free client tracking %', n; end if;
  select u.unread into got from public.hub_unread_replies() u where u.post_id = '${POST}';
  if got <> 1 then raise exception 'free client post badge %', got; end if;
end $$;

reset role;
select set_config('request.jwt.claim.sub', '', false);
insert into public.hub_posts (id, author_id, title, body)
values ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', '${C}', 'Later post', 'After the first run.');
insert into public.hub_replies (id, post_id, author_id, body, created_at)
values ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb6', 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3', '${O}', 'New on later', now());
insert into public.nav_seen (user_id, workouts_at)
values ('${N}', null)
on conflict (user_id) do update set workouts_at = null;
`);

psql('wb_nav_live_test', null, liveFile);

psql('wb_nav_live_test', `
set role authenticated;
select set_config('request.jwt.claim.sub', '${C}', false);
do $$
declare n int; got int; pubs int;
begin
  select (public.nav_badges()->>'workouts')::int into n;
  if n <> 1 then raise exception 'second run cleared workouts %', n; end if;
  select u.unread into got from public.hub_unread_replies() u where u.post_id = '${POST}';
  if got <> 1 then raise exception 'second run cleared the post badge %', got; end if;
  select u.unread into got from public.hub_unread_replies() u where u.post_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa3';
  if got <> 1 then raise exception 'second run seeded a new post %', got; end if;
  select count(*) into pubs from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'workout_copies';
  if pubs <> 1 then raise exception 'second run duplicated workout realtime %', pubs; end if;
  select count(*) into pubs from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'shared_dashboards';
  if pubs <> 1 then raise exception 'second run duplicated dashboard realtime %', pubs; end if;
end $$;

select set_config('request.jwt.claim.sub', '${N}', false);
do $$
declare n int; stamped timestamptz;
begin
  select workouts_at into stamped from public.nav_seen where user_id = '${N}';
  if stamped is not null then raise exception 'second run filled an unseen workouts stamp'; end if;
  select (public.nav_badges()->>'workouts')::int into n;
  if n <> 1 then raise exception 'second run hid the unstamped copy %', n; end if;
end $$;
`);

console.log('NAV LIVE SQL OK');
