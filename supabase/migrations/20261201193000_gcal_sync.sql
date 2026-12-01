-- Google Calendar push sync for the signed-in person.
-- Apply once in the Supabase SQL editor AFTER 20261124233000_placement_invitees.sql
-- and 20261117180000_invite_only_access.sql.
-- Do not run this from the app. Do not deploy the gcal-oauth or gcal-sync
-- Edge Functions until the owner says so.
--
-- What it stores
--   gcal_oauth_states: one-time CSRF state for the Google redirect. Short TTL.
--   gcal_connections: encrypted refresh and access tokens, the Coach Trainer
--     calendar id, and whether the person needs to connect again.
--     Tokens never leave the service role. The signed-in person only gets
--     public.gcal_connection_status() (connected, calendar_summary, needs_reconnect).
--   gcal_event_map: source key to Google event id, plus a hash so an unchanged
--     workout is not rewritten.
--   gcal_sync_queue: one dirty row per connected person. Triggers mark it.
--     A client save can also call gcal-sync directly. pg_net notifies the
--     function when a URL and secret are stored in private.gcal_sync_config.
--     pg_cron retries every 15 minutes when that extension is installed.
--     Missing extensions do not fail this file.
--
-- calendar_feed_for_token now includes invited group circuits for clients,
-- using the same event list as the Google push.
--
-- Safe to run again: tables are created only if missing, functions are
-- replaced, and policies are dropped before they are recreated.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table if not exists public.gcal_oauth_states (
  state text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  return_origin text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  used_at timestamptz,
  constraint gcal_oauth_states_state_len check (char_length(state) between 32 and 128),
  constraint gcal_oauth_states_origin_len check (char_length(return_origin) between 1 and 200)
);

comment on table public.gcal_oauth_states is
  'Single-use Google OAuth state. Service role only. Short TTL.';

create index if not exists gcal_oauth_states_expires_idx
  on public.gcal_oauth_states (expires_at);

create table if not exists public.gcal_connections (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  refresh_token text not null,
  access_token text,
  token_expires_at timestamptz,
  calendar_id text,
  calendar_summary text not null default 'Coach Trainer',
  status text not null default 'connected',
  last_synced_at timestamptz,
  last_error text,
  sync_locked_until timestamptz,
  sync_lock_token uuid,
  updated_at timestamptz not null default now(),
  constraint gcal_connections_status check (status in ('connected', 'needs_reconnect')),
  constraint gcal_connections_summary_len check (char_length(calendar_summary) between 1 and 120),
  constraint gcal_connections_error_len check (last_error is null or char_length(last_error) <= 500),
  constraint gcal_connections_calendar_len check (calendar_id is null or char_length(calendar_id) between 1 and 200)
);

comment on table public.gcal_connections is
  'Encrypted Google tokens for the Coach Trainer calendar. Service role only.';

create table if not exists public.gcal_event_map (
  user_id uuid not null references public.profiles (id) on delete cascade,
  source_key text not null,
  google_event_id text not null,
  payload_hash text not null,
  updated_at timestamptz not null default now(),
  primary key (user_id, source_key),
  constraint gcal_event_map_key_len check (char_length(source_key) between 1 and 120),
  constraint gcal_event_map_google_len check (char_length(google_event_id) between 1 and 1024),
  constraint gcal_event_map_hash_len check (char_length(payload_hash) between 16 and 128)
);

comment on table public.gcal_event_map is
  'Maps a workout source key to the Google event id. Service role only.';

create table if not exists public.gcal_sync_queue (
  user_id uuid primary key references public.profiles (id) on delete cascade,
  dirty_at timestamptz not null default now(),
  attempts integer not null default 0,
  next_retry_at timestamptz not null default now(),
  last_error text,
  constraint gcal_sync_queue_attempts check (attempts >= 0 and attempts <= 1000),
  constraint gcal_sync_queue_error_len check (last_error is null or char_length(last_error) <= 500)
);

comment on table public.gcal_sync_queue is
  'Dirty connected users waiting for gcal-sync. Service role only.';

create index if not exists gcal_sync_queue_due_idx
  on public.gcal_sync_queue (next_retry_at);

create table if not exists private.gcal_sync_config (
  id boolean primary key default true,
  sync_url text,
  sync_secret text,
  constraint gcal_sync_config_one check (id)
);

comment on table private.gcal_sync_config is
  'pg_net target for the 15-minute gcal-sync retry. Empty until the owner sets it. Not exposed to the app.';

-- The cron job below only reaches Google after this one-time setup.
-- Replace the secret with GCAL_SYNC_SECRET (or the service role key). Do not commit the secret.
-- insert into private.gcal_sync_config (id, sync_url, sync_secret)
-- values (
--   true,
--   'https://thyrgloermygnezfareg.supabase.co/functions/v1/gcal-sync',
--   '<GCAL_SYNC_SECRET>'
-- )
-- on conflict (id) do update
--   set sync_url = excluded.sync_url,
--       sync_secret = excluded.sync_secret;

alter table public.gcal_oauth_states enable row level security;
alter table public.gcal_connections enable row level security;
alter table public.gcal_event_map enable row level security;
alter table public.gcal_sync_queue enable row level security;

revoke all on public.gcal_oauth_states from public, anon, authenticated;
revoke all on public.gcal_connections from public, anon, authenticated;
revoke all on public.gcal_event_map from public, anon, authenticated;
revoke all on public.gcal_sync_queue from public, anon, authenticated;
revoke all on private.gcal_sync_config from public, anon, authenticated;

grant select, insert, update, delete on public.gcal_oauth_states to service_role;
grant select, insert, update, delete on public.gcal_connections to service_role;
grant select, insert, update, delete on public.gcal_event_map to service_role;
grant select, insert, update, delete on public.gcal_sync_queue to service_role;

-- No policies for anon or authenticated. The service role bypasses RLS.
drop policy if exists gcal_oauth_states_none on public.gcal_oauth_states;
drop policy if exists gcal_connections_none on public.gcal_connections;
drop policy if exists gcal_event_map_none on public.gcal_event_map;
drop policy if exists gcal_sync_queue_none on public.gcal_sync_queue;

-- Mark connected people dirty. Never raises into the caller's transaction.
create or replace function private.gcal_mark_users(p_users uuid[])
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  ids uuid[];
begin
  if p_users is null then
    return;
  end if;
  select coalesce(array_agg(distinct uid), '{}'::uuid[])
    into ids
  from unnest(p_users) as uid
  where uid is not null;

  if ids is null or cardinality(ids) = 0 then
    return;
  end if;

  insert into public.gcal_sync_queue (user_id, dirty_at, attempts, next_retry_at, last_error)
  select c.user_id, now(), 0, now(), null
  from public.gcal_connections c
  where c.user_id = any (ids)
    and c.status = 'connected'
  on conflict (user_id) do update
    set dirty_at = excluded.dirty_at,
        attempts = 0,
        next_retry_at = excluded.next_retry_at,
        last_error = null;

  perform private.gcal_notify_sync(c.user_id)
  from public.gcal_connections c
  where c.user_id = any (ids)
    and c.status = 'connected';
exception when others then
  return;
end;
$fn$;

create or replace function private.gcal_notify_sync(p_user uuid)
returns void
language plpgsql
security definer
set search_path = public
as $fn$
declare
  url text;
  secret text;
begin
  if p_user is null then
    return;
  end if;
  select cfg.sync_url, cfg.sync_secret
    into url, secret
  from private.gcal_sync_config cfg
  where cfg.id is true;
  if coalesce(btrim(url), '') = '' or coalesce(btrim(secret), '') = '' then
    return;
  end if;
  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    return;
  end if;
  execute 'select net.http_post(url := $1, headers := $2::jsonb, body := $3::jsonb)'
    using url,
          jsonb_build_object(
            'Content-Type', 'application/json',
            'Authorization', 'Bearer ' || secret
          ),
          jsonb_build_object('user_id', p_user, 'source', 'trigger');
exception when others then
  return;
end;
$fn$;

create or replace function private.gcal_kick_due()
returns void
language plpgsql
security definer
set search_path = public
as $fn$
begin
  delete from public.gcal_oauth_states
  where expires_at < now() - interval '1 day';

  perform private.gcal_notify_sync(q.user_id)
  from public.gcal_sync_queue q
  join public.gcal_connections c on c.user_id = q.user_id
  where q.next_retry_at <= now()
    and c.status = 'connected'
  limit 50;
exception when others then
  return;
end;
$fn$;

revoke all on function private.gcal_mark_users(uuid[]) from public, anon, authenticated;
revoke all on function private.gcal_notify_sync(uuid) from public, anon, authenticated;
revoke all on function private.gcal_kick_due() from public, anon, authenticated;

-- One sync at a time per person. The token stops a finished run from
-- clearing a lock a later run already took after the lease expired.
create or replace function public.gcal_claim_sync(p_user uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $fn$
declare
  token uuid;
  dirty timestamptz;
begin
  if p_user is null then
    return jsonb_build_object('claimed', false);
  end if;
  update public.gcal_connections
    set sync_locked_until = now() + interval '2 minutes',
        sync_lock_token = gen_random_uuid()
    where user_id = p_user
      and status = 'connected'
      and (sync_locked_until is null or sync_locked_until < now())
    returning sync_lock_token into token;
  if token is null then
    return jsonb_build_object('claimed', false);
  end if;
  select q.dirty_at into dirty
  from public.gcal_sync_queue q
  where q.user_id = p_user;
  return jsonb_build_object(
    'claimed', true,
    'lock_token', token,
    'dirty_at', dirty
  );
end;
$fn$;

-- Drop the queue row only when nobody has edited since this sync read it.
-- A newer dirty_at stays queued. The lock itself is released separately.
create or replace function public.gcal_finish_sync(p_user uuid, p_dirty_at timestamptz, p_ok boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = public
as $fn$
declare
  current_dirty timestamptz;
  kept boolean := false;
begin
  if p_user is null then
    return jsonb_build_object('kept', false);
  end if;
  if coalesce(p_ok, false) then
    update public.gcal_connections
      set last_synced_at = now(),
          last_error = null,
          updated_at = now()
      where user_id = p_user
        and status = 'connected';
    delete from public.gcal_sync_queue
    where user_id = p_user
      and dirty_at is not distinct from p_dirty_at;
    if found then
      kept := false;
    else
      select q.dirty_at into current_dirty
      from public.gcal_sync_queue q
      where q.user_id = p_user;
      kept := current_dirty is not null;
    end if;
  end if;
  return jsonb_build_object('kept', kept, 'dirty_at', current_dirty);
end;
$fn$;

create or replace function public.gcal_release_sync(p_user uuid, p_token uuid)
returns void
language plpgsql
volatile
security definer
set search_path = public
as $fn$
begin
  if p_user is null or p_token is null then
    return;
  end if;
  update public.gcal_connections
    set sync_locked_until = null,
        sync_lock_token = null
    where user_id = p_user
      and sync_lock_token = p_token;
end;
$fn$;

revoke all on function public.gcal_claim_sync(uuid) from public, anon, authenticated;
revoke all on function public.gcal_finish_sync(uuid, timestamptz, boolean) from public, anon, authenticated;
revoke all on function public.gcal_release_sync(uuid, uuid) from public, anon, authenticated;
grant execute on function public.gcal_claim_sync(uuid) to service_role;
grant execute on function public.gcal_finish_sync(uuid, timestamptz, boolean) to service_role;
grant execute on function public.gcal_release_sync(uuid, uuid) to service_role;

create or replace function private.gcal_touch_program()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  owner uuid;
  placement text;
  was_trainer boolean;
  now_trainer boolean;
  ids uuid[];
begin
  if tg_op = 'DELETE' then
    owner := old.owner_id;
    placement := old.local_id;
    was_trainer := old.presence = 'trainer';
    now_trainer := false;
  else
    owner := new.owner_id;
    placement := new.local_id;
    was_trainer := tg_op = 'UPDATE' and old.presence = 'trainer';
    now_trainer := new.presence = 'trainer';
  end if;

  ids := array[owner];
  if was_trainer or now_trainer then
    ids := ids || coalesce((
      select array_agg(link.trainer_id)
      from public.trainer_clients link
      where link.client_id = owner
        and link.ended_at is null
    ), '{}'::uuid[]);
  end if;
  ids := ids || coalesce((
    select array_agg(inv.client_id)
    from public.circuit_placement_invites inv
    where inv.trainer_id = owner
      and inv.placement_id = placement
  ), '{}'::uuid[]);

  perform private.gcal_mark_users(ids);
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
exception when others then
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$fn$;

create or replace function private.gcal_touch_invite()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  ids uuid[] := '{}'::uuid[];
begin
  if tg_op = 'INSERT' or tg_op = 'UPDATE' then
    ids := ids || array[new.client_id];
  end if;
  if tg_op = 'DELETE' or tg_op = 'UPDATE' then
    ids := ids || array[old.client_id];
  end if;
  perform private.gcal_mark_users(ids);
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
exception when others then
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$fn$;

create or replace function private.gcal_touch_link()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  ids uuid[] := '{}'::uuid[];
begin
  if tg_op = 'INSERT' or tg_op = 'UPDATE' then
    ids := ids || array[new.trainer_id, new.client_id];
  end if;
  if tg_op = 'DELETE' or tg_op = 'UPDATE' then
    ids := ids || array[old.trainer_id, old.client_id];
  end if;
  perform private.gcal_mark_users(ids);
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
exception when others then
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$fn$;

create or replace function private.gcal_touch_profile()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  ids uuid[];
begin
  if new.display_name is not distinct from old.display_name
     and new.share_with_trainer is not distinct from old.share_with_trainer then
    return new;
  end if;
  ids := coalesce((
    select array_agg(link.trainer_id)
    from public.trainer_clients link
    where link.client_id = new.id
      and link.ended_at is null
  ), '{}'::uuid[]);
  perform private.gcal_mark_users(ids);
  return new;
exception when others then
  return new;
end;
$fn$;

revoke all on function private.gcal_touch_program() from public, anon;
revoke all on function private.gcal_touch_invite() from public, anon;
revoke all on function private.gcal_touch_link() from public, anon;
revoke all on function private.gcal_touch_profile() from public, anon;
grant execute on function private.gcal_touch_program() to authenticated;
grant execute on function private.gcal_touch_invite() to authenticated;
grant execute on function private.gcal_touch_link() to authenticated;
grant execute on function private.gcal_touch_profile() to authenticated;

drop trigger if exists gcal_program_entries_touch on public.program_entries;
create trigger gcal_program_entries_touch
  after insert or update or delete on public.program_entries
  for each row execute function private.gcal_touch_program();

drop trigger if exists gcal_circuit_invites_touch on public.circuit_placement_invites;
create trigger gcal_circuit_invites_touch
  after insert or update or delete on public.circuit_placement_invites
  for each row execute function private.gcal_touch_invite();

drop trigger if exists gcal_trainer_clients_touch on public.trainer_clients;
create trigger gcal_trainer_clients_touch
  after insert or update or delete on public.trainer_clients
  for each row execute function private.gcal_touch_link();

drop trigger if exists gcal_profiles_touch on public.profiles;
create trigger gcal_profiles_touch
  after update of display_name, share_with_trainer on public.profiles
  for each row execute function private.gcal_touch_profile();

-- Guest event titles use the circuit name. A rename or delete has to
-- reach the owner and every invited client who is connected.
create or replace function private.gcal_touch_circuit()
returns trigger
language plpgsql
security definer
set search_path = public
as $fn$
declare
  owner uuid;
  circuit_id uuid;
  ids uuid[];
begin
  if tg_op = 'UPDATE' and new.name is not distinct from old.name then
    return new;
  end if;
  if tg_op = 'DELETE' then
    owner := old.owner_id;
    circuit_id := old.id;
  else
    owner := new.owner_id;
    circuit_id := new.id;
  end if;
  ids := array[owner] || coalesce((
    select array_agg(distinct inv.client_id)
    from public.program_entries placed
    join public.circuit_placement_invites inv
      on inv.trainer_id = placed.owner_id
     and inv.placement_id = placed.local_id
    where placed.owner_id = owner
      and placed.workout_local_id = circuit_id::text
  ), '{}'::uuid[]);
  perform private.gcal_mark_users(ids);
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
exception when others then
  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$fn$;

revoke all on function private.gcal_touch_circuit() from public, anon;
grant execute on function private.gcal_touch_circuit() to authenticated;

drop trigger if exists gcal_circuits_touch on public.circuits;
create trigger gcal_circuits_touch
  after update of name or delete on public.circuits
  for each row execute function private.gcal_touch_circuit();

-- One event list for the ICS feed and the Google push.
-- Own scheduled workouts, trainer-present client sessions, and invited circuits.
create or replace function private.calendar_feed_events(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn$
declare
  v_trainer boolean;
  events jsonb;
begin
  if p_user is null then
    return '[]'::jsonb;
  end if;
  v_trainer := public.program_is_trainer(p_user);

  select coalesce(jsonb_agg(
    jsonb_build_object(
      'id', s.id,
      'source_key', s.id,
      'title', s.title,
      'day', s.day,
      'start', s.start_at,
      'end', s.end_at,
      'updated', s.updated
    )
    order by s.day, s.start_at nulls last, s.id
  ), '[]'::jsonb)
  into events
  from (
    select
      e.id::text as id,
      e.workout_name as title,
      to_char(e.day, 'YYYY-MM-DD') as day,
      to_char(e.starts_at, 'HH24:MI') as start_at,
      to_char(e.ends_at, 'HH24:MI') as end_at,
      to_char(e.updated_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') as updated
    from public.program_entries e
    where e.owner_id = p_user

    union all

    select
      e.id::text,
      e.workout_name || ' ' || chr(8211) || ' ' || private.shown_name(
        c.display_name,
        case
          when c.membership = 'enthusiast' or c.intended_plan = 'enthusiast' then 'Enthusiast'
          else 'Client'
        end
      ),
      to_char(e.day, 'YYYY-MM-DD'),
      to_char(e.starts_at, 'HH24:MI'),
      to_char(e.ends_at, 'HH24:MI'),
      to_char(e.updated_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    from public.program_entries e
    join public.profiles c on c.id = e.owner_id
    where v_trainer
      and e.owner_id <> p_user
      and e.presence = 'trainer'
      and public.program_linked(p_user, e.owner_id)
      and (
        not public.share_is_enthusiast(e.owner_id)
        or coalesce(c.share_with_trainer, false)
      )

    union all

    select
      'guest-' || e.id::text,
      case
        when c.name is null or position('@' in btrim(c.name)) > 0 then 'Circuit'
        else left(btrim(c.name), 120)
      end,
      to_char(e.day, 'YYYY-MM-DD'),
      to_char(e.starts_at, 'HH24:MI'),
      to_char(e.ends_at, 'HH24:MI'),
      to_char(e.updated_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')
    from public.program_entries e
    join public.circuits c
      on c.owner_id = e.owner_id
     and c.id::text = e.workout_local_id
    where not v_trainer
      and e.owner_id <> p_user
      and exists (
        select 1
        from public.circuit_placement_invites inv
        where inv.trainer_id = e.owner_id
          and inv.placement_id = e.local_id
          and inv.client_id = p_user
      )
      and exists (
        select 1
        from public.trainer_clients link
        where link.trainer_id = e.owner_id
          and link.client_id = p_user
          and link.ended_at is null
      )
      and exists (
        select 1
        from jsonb_array_elements(coalesce(e.items, '[]'::jsonb)) item
        where item->>'source' = 'circuit'
          and item->>'circuitId' = c.id::text
      )
  ) s;

  return events;
end;
$fn$;

revoke all on function private.calendar_feed_events(uuid) from public, anon, authenticated;

create or replace function public.calendar_feed_for_token(p_token text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn$
declare
  feed public.calendar_feeds;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then
    return null;
  end if;

  select * into feed
  from public.calendar_feeds
  where token = p_token;

  if not found then
    return null;
  end if;

  if not private.is_approved(feed.user_id) then
    return null;
  end if;

  return jsonb_build_object(
    'timezone', feed.time_zone,
    'events', private.calendar_feed_events(feed.user_id)
  );
end;
$fn$;

revoke all on function public.calendar_feed_for_token(text) from public, anon, authenticated;
grant execute on function public.calendar_feed_for_token(text) to service_role;

create or replace function public.gcal_events_for_user(p_user uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn$
declare
  zone text;
begin
  if p_user is null or not private.is_approved(p_user) then
    return jsonb_build_object('timezone', 'UTC', 'events', '[]'::jsonb);
  end if;
  select time_zone into zone
  from public.calendar_feeds
  where user_id = p_user;
  if zone is null or zone !~ '^[A-Za-z0-9_+-]{1,64}(/[A-Za-z0-9_+-]{1,64}){0,3}$' then
    zone := 'UTC';
  end if;
  return jsonb_build_object(
    'timezone', zone,
    'events', private.calendar_feed_events(p_user)
  );
end;
$fn$;

revoke all on function public.gcal_events_for_user(uuid) from public, anon, authenticated;
grant execute on function public.gcal_events_for_user(uuid) to service_role;

create or replace function public.gcal_connection_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $fn$
declare
  row public.gcal_connections;
  uid uuid := auth.uid();
begin
  if uid is null then
    return jsonb_build_object(
      'connected', false,
      'calendar_summary', 'Coach Trainer',
      'needs_reconnect', false
    );
  end if;
  select * into row
  from public.gcal_connections
  where user_id = uid;
  if not found then
    return jsonb_build_object(
      'connected', false,
      'calendar_summary', 'Coach Trainer',
      'needs_reconnect', false
    );
  end if;
  return jsonb_build_object(
    'connected', row.status = 'connected' and row.calendar_id is not null,
    'calendar_summary', coalesce(nullif(btrim(row.calendar_summary), ''), 'Coach Trainer'),
    'needs_reconnect', row.status = 'needs_reconnect'
  );
end;
$fn$;

revoke all on function public.gcal_connection_status() from public, anon;
grant execute on function public.gcal_connection_status() to authenticated;

-- Retry dirty calendars every 15 minutes when pg_cron is installed.
-- A missing extension, a missing cron schema, or a different signature
-- must not fail this migration.
do $cron$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    if exists (
      select 1 from cron.job where jobname = 'gcal-sync-retry'
    ) then
      perform cron.unschedule('gcal-sync-retry');
    end if;
    perform cron.schedule(
      'gcal-sync-retry',
      '*/15 * * * *',
      'select private.gcal_kick_due()'
    );
  end if;
exception when others then
  raise notice 'gcal pg_cron schedule skipped: %', sqlerrm;
end
$cron$;
