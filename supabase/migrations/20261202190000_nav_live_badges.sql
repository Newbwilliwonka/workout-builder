-- Live nav dots for Workouts, Messages, and Tracking, plus per-post Hub unread replies.
-- Apply once in the Supabase SQL editor AFTER 20261130220000_hub_nav_request_badge.sql:
--   Dashboard → SQL → New query → paste this file → Run.
-- Do not run this from the app. This file was not applied to the live project.
-- Safe to run again. A second run does not duplicate rows, policies, or
-- publication entries, and it does not move a seen stamp forward. The
-- backfill and the Hub seed run only the first time, recorded in
-- private.nav_live_baseline. No inner transaction.
--
-- What it stores
--   public.nav_seen.workouts_at
--     When this person last opened Workouts. The column defaults to now().
--     Rows that already exist are filled with now() so copies sent before
--     this change do not light a dot. A person with no row yet still counts
--     every copy, the same way Messages counts every unread message before
--     that section has been opened.
--   public.hub_post_seen
--     One row per person per post they authored, stamped when they open it.
--     Existing posts are seeded at the later of now() and hub_at so replies
--     written before this change, or before they last opened Hub, do not
--     show a red unread pill.
--
-- Who can see a row
--   Only that person can read or write their nav_seen row and their
--   hub_post_seen rows. A trainer cannot read or change a client's row.
--   anon has no access.
--
-- What the counts are
--   public.nav_badges()
--     messages, hub, and tracking stay. workouts is the number of
--     workout_copies this person owns that were created after workouts_at.
--     Trainers and Master Trainers get workouts 0.
--     tracking is the number of shared_dashboards addressed to this person
--     that are still unopened (viewed_at is null). Trainers and Master
--     Trainers get tracking 0, matching the Dashboard red badge they do
--     not see. Opening Tracking still stamps tracking_at. It does not mark
--     a dashboard viewed.
--   public.hub_unread_replies()
--     One row per post this person authored that has replies from someone
--     else created after that post's seen_at. Posts with no seen row count
--     every such reply. The person's own replies are not unread.
--   public.hub_mark_post_seen(p_post)
--     Stamps that post for its author. Opening someone else's post does
--     nothing and returns null.
--   public.nav_mark_seen(section)
--     Accepts workouts as well as messages, hub, and tracking.
--
-- Realtime
--   public.workout_copies and public.shared_dashboards are added to the
--   supabase_realtime publication when that publication exists and does
--   not already publish every table. Both tables use replica identity
--   full so an insert, update, or delete can be delivered. The app listens
--   and re-reads nav_badges(). It does not show the row. messages is
--   already published.

alter table public.nav_seen
  add column if not exists workouts_at timestamptz default now();

alter table public.nav_seen
  alter column workouts_at set default now();

comment on table public.nav_seen is
  'When this person last opened Messages, Hub, Tracking, and Workouts. Only they can read or write the row.';

comment on column public.nav_seen.workouts_at is
  'When this person last opened Workouts. Existing rows are filled with now() so older trainer copies do not light the dot.';

create table if not exists public.hub_post_seen (
  user_id uuid not null references public.profiles (id) on delete cascade,
  post_id uuid not null references public.hub_posts (id) on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (user_id, post_id)
);

comment on table public.hub_post_seen is
  'When this person last opened their own Hub post. Only they can read or write the row.';

alter table public.hub_post_seen enable row level security;

revoke all on public.hub_post_seen from public, anon, authenticated;
grant select, insert, update on public.hub_post_seen to authenticated;

drop policy if exists hub_post_seen_select on public.hub_post_seen;
create policy hub_post_seen_select
  on public.hub_post_seen
  for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists hub_post_seen_insert on public.hub_post_seen;
create policy hub_post_seen_insert
  on public.hub_post_seen
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.hub_posts p
      where p.id = post_id
        and p.author_id = (select auth.uid())
    )
  );

drop policy if exists hub_post_seen_update on public.hub_post_seen;
create policy hub_post_seen_update
  on public.hub_post_seen
  for update
  to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.hub_posts p
      where p.id = post_id
        and p.author_id = (select auth.uid())
    )
  );

create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon;

create table if not exists private.nav_live_baseline (
  id int primary key,
  at timestamptz not null,
  constraint nav_live_baseline_singleton check (id = 1)
);

revoke all on table private.nav_live_baseline from public, anon, authenticated;

-- One-time only. A later run must not fill a null workouts_at (that means
-- Workouts has not been opened) and must not seed posts written after the
-- first run.
do $once$
begin
  if exists (select 1 from private.nav_live_baseline where id = 1) then
    return;
  end if;
  insert into private.nav_live_baseline (id, at) values (1, now());
  update public.nav_seen
  set workouts_at = now()
  where workouts_at is null;
  insert into public.hub_post_seen (user_id, post_id, seen_at)
  select p.author_id,
         p.id,
         greatest(coalesce(n.hub_at, now()), now())
  from public.hub_posts p
  left join public.nav_seen n on n.user_id = p.author_id
  on conflict (user_id, post_id) do nothing;
end
$once$;

create or replace function public.nav_badges()
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  seen public.nav_seen;
  messages int := 0;
  hub int := 0;
  requests int := 0;
  tracking int := 0;
  workouts int := 0;
  staff boolean := false;
begin
  if uid is null then
    return jsonb_build_object('messages', 0, 'hub', 0, 'tracking', 0, 'workouts', 0);
  end if;
  select * into seen from public.nav_seen where user_id = uid;

  select count(*)::int into messages
  from public.messages m
  where (m.trainer_id = uid or m.client_id = uid)
    and m.sender_id <> uid
    and m.read_at is null
    and (seen.messages_at is null or m.created_at > seen.messages_at);

  select count(*)::int into hub
  from public.hub_replies r
  join public.hub_posts p on p.id = r.post_id
  where p.author_id = uid
    and r.author_id <> uid
    and (seen.hub_at is null or r.created_at > seen.hub_at);

  select exists (
    select 1
    from public.profiles pr
    where pr.id = uid
      and pr.membership in ('trainer', 'master_trainer')
  ) into staff;

  if staff then
    select count(*)::int into requests
    from public.trainer_requests q
    where q.trainer_id = uid
      and q.status = 'open'
      and (seen.hub_at is null or q.created_at > seen.hub_at);
    hub := hub + coalesce(requests, 0);
  else
    select count(*)::int into tracking
    from public.shared_dashboards d
    where d.client_id = uid
      and d.viewed_at is null;

    select count(*)::int into workouts
    from public.workout_copies c
    where c.owner_id = uid
      and (seen.workouts_at is null or c.created_at > seen.workouts_at);
  end if;

  return jsonb_build_object(
    'messages', messages,
    'hub', hub,
    'tracking', tracking,
    'workouts', workouts
  );
end;
$$;

create or replace function public.nav_mark_seen(p_section text)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  stamp timestamptz := now();
begin
  if uid is null then
    raise exception 'Sign in first.';
  end if;
  if p_section is null or p_section not in ('messages', 'hub', 'tracking', 'workouts') then
    raise exception 'That section is not available.';
  end if;
  insert into public.nav_seen as n (user_id, messages_at, hub_at, tracking_at, workouts_at)
  values (
    uid,
    case when p_section = 'messages' then stamp else null end,
    case when p_section = 'hub' then stamp else null end,
    case when p_section = 'tracking' then stamp else null end,
    case when p_section = 'workouts' then stamp else null end
  )
  on conflict (user_id) do update set
    messages_at = case when p_section = 'messages' then stamp else n.messages_at end,
    hub_at = case when p_section = 'hub' then stamp else n.hub_at end,
    tracking_at = case when p_section = 'tracking' then stamp else n.tracking_at end,
    workouts_at = case when p_section = 'workouts' then stamp else n.workouts_at end;
  return stamp;
end;
$$;

create or replace function public.hub_unread_replies()
returns table (post_id uuid, unread int)
language sql
stable
security invoker
set search_path = ''
as $$
  select p.id,
         count(r.id)::int
  from public.hub_posts p
  left join public.hub_post_seen s
    on s.user_id = p.author_id
   and s.post_id = p.id
  left join public.hub_replies r
    on r.post_id = p.id
   and r.author_id <> p.author_id
   and r.created_at > coalesce(s.seen_at, '-infinity'::timestamptz)
  where p.author_id = (select auth.uid())
  group by p.id
  having count(r.id) > 0;
$$;

create or replace function public.hub_mark_post_seen(p_post uuid)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid uuid := (select auth.uid());
  stamp timestamptz := now();
begin
  if uid is null then
    raise exception 'Sign in first.';
  end if;
  if p_post is null or not exists (
    select 1
    from public.hub_posts p
    where p.id = p_post
      and p.author_id = uid
  ) then
    return null;
  end if;
  insert into public.hub_post_seen (user_id, post_id, seen_at)
  values (uid, p_post, stamp)
  on conflict (user_id, post_id) do update set seen_at = stamp;
  return stamp;
end;
$$;

revoke all on function public.nav_badges() from public, anon, authenticated;
revoke all on function public.nav_mark_seen(text) from public, anon, authenticated;
revoke all on function public.hub_unread_replies() from public, anon, authenticated;
revoke all on function public.hub_mark_post_seen(uuid) from public, anon, authenticated;
grant execute on function public.nav_badges() to authenticated;
grant execute on function public.nav_mark_seen(text) to authenticated;
grant execute on function public.hub_unread_replies() to authenticated;
grant execute on function public.hub_mark_post_seen(uuid) to authenticated;

alter table public.workout_copies replica identity full;
alter table public.shared_dashboards replica identity full;

do $pub$
begin
  if exists (
    select 1 from pg_publication
    where pubname = 'supabase_realtime' and not puballtables
  ) then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'workout_copies'
    ) then
      alter publication supabase_realtime add table public.workout_copies;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'shared_dashboards'
    ) then
      alter publication supabase_realtime add table public.shared_dashboards;
    end if;
  end if;
end
$pub$;

notify pgrst, 'reload schema';
