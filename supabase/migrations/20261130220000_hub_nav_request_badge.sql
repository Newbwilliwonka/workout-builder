-- Hub top-nav dot also counts a new open incoming request.
-- Apply once in the Supabase SQL editor AFTER 20261125040000_nav_badges.sql:
--   Dashboard → SQL → New query → paste this file → Run.
-- Do not run this from the app. This file was not applied to the live project.
-- Safe to run again. A second run replaces the same function and does not
-- add the same table to the publication twice. No inner transaction.
--
-- What changes
--   public.nav_badges()
--     Hub still counts replies other people wrote on this person's own posts
--     after hub_at. It also counts open incoming training/message requests
--     when this person is a Trainer or Master Trainer.
--     A request counts only when it is still open and it was created after
--     hub_at. If Hub has never been opened, hub_at is empty and every such
--     open request counts, the same way every unseen reply counts.
--     Opening Hub still only stamps hub_at. It does not approve or decline
--     a request, and it does not change public.trainer_request_count().
--     A client or Enthusiast does not get a Hub dot from a request.
--   Realtime
--     public.hub_replies and public.trainer_requests are added to the
--     supabase_realtime publication when that publication exists and does
--     not already publish every table. Both tables use replica identity
--     full so an insert, update, or delete can be delivered.
--     The app listens and re-reads nav_badges(). It does not show the row.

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
begin
  if uid is null then
    return jsonb_build_object('messages', 0, 'hub', 0, 'tracking', 0);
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

  if exists (
    select 1
    from public.profiles pr
    where pr.id = uid
      and pr.membership in ('trainer', 'master_trainer')
  ) then
    select count(*)::int into requests
    from public.trainer_requests q
    where q.trainer_id = uid
      and q.status = 'open'
      and (seen.hub_at is null or q.created_at > seen.hub_at);
    hub := hub + coalesce(requests, 0);
  end if;

  select count(*)::int into tracking
  from public.shared_dashboards d
  where d.client_id = uid
    and (
      (seen.tracking_at is null and d.viewed_at is null)
      or (seen.tracking_at is not null and d.created_at > seen.tracking_at)
    );

  return jsonb_build_object('messages', messages, 'hub', hub, 'tracking', tracking);
end;
$$;

revoke all on function public.nav_badges() from public, anon, authenticated;
grant execute on function public.nav_badges() to authenticated;

alter table public.hub_replies replica identity full;
alter table public.trainer_requests replica identity full;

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
        and tablename = 'hub_replies'
    ) then
      alter publication supabase_realtime add table public.hub_replies;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'trainer_requests'
    ) then
      alter publication supabase_realtime add table public.trainer_requests;
    end if;
  end if;
end
$pub$;

notify pgrst, 'reload schema';
