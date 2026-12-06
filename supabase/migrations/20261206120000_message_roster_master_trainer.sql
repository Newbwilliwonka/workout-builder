-- Messages: a Master Trainer was labeled Trainer.
-- Apply once in the Supabase SQL editor AFTER 20261118210000_trainer_find.sql.
-- Do not run this from the app. Do not deploy an Edge Function.
-- Safe to run again.
--
-- What it changes
--   public.message_roster()
--     Same signature, same approval gate (private.is_approved), and the same
--     Enthusiast / Free Client / Client / Trainer mappings.
--     When the other person is a master_trainer, the plan is 'Master Trainer'
--     and the no-name fallback is 'Master Trainer'.
--   public.message_threads() and public.message_open() already return
--     roster.name and roster.plan, so those payloads pick this up.

create or replace function public.message_roster()
returns table (
  person_id uuid,
  name text,
  plan text,
  trainer_id uuid,
  client_id uuid,
  avatar_path text,
  verified boolean,
  temporary boolean,
  expires_at timestamptz,
  can_send boolean,
  days_left integer
)
language sql
stable
security definer
set search_path = ''
as $fn$
  select
    case when c.trainer_id = (select auth.uid()) then c.client_id else c.trainer_id end,
    private.shown_name(
      p.display_name,
      case
        when c.trainer_id = (select auth.uid())
         and (p.membership = 'enthusiast' or p.intended_plan = 'enthusiast') then 'Enthusiast'
        when c.trainer_id = (select auth.uid()) then 'Client'
        when p.membership = 'master_trainer' then 'Master Trainer'
        else 'Trainer'
      end
    ),
    case
      when c.trainer_id = (select auth.uid())
        and (p.membership = 'enthusiast' or p.intended_plan = 'enthusiast') then 'Enthusiast'
      when c.trainer_id = (select auth.uid()) then 'Free Client'
      when p.membership = 'master_trainer' then 'Master Trainer'
      else 'Trainer'
    end,
    c.trainer_id,
    c.client_id,
    p.avatar_path,
    coalesce(
      p.membership = 'master_trainer'
      and p.verified_until is not null
      and p.verified_until >= current_date,
      false
    ),
    false,
    null::timestamptz,
    true,
    null::integer
  from public.trainer_clients c
  join public.profiles p
    on p.id = case when c.trainer_id = (select auth.uid()) then c.client_id else c.trainer_id end
  where private.is_approved((select auth.uid()))
    and c.ended_at is null
    and (select auth.uid()) is not null
    and (c.trainer_id = (select auth.uid()) or c.client_id = (select auth.uid()))
  union all
  select
    case when t.trainer_id = (select auth.uid()) then t.client_id else t.trainer_id end,
    private.shown_name(
      p.display_name,
      case
        when t.trainer_id = (select auth.uid())
         and (p.membership = 'enthusiast' or p.intended_plan = 'enthusiast') then 'Enthusiast'
        when t.trainer_id = (select auth.uid()) then 'Client'
        when p.membership = 'master_trainer' then 'Master Trainer'
        else 'Trainer'
      end
    ),
    case
      when t.trainer_id = (select auth.uid())
        and (p.membership = 'enthusiast' or p.intended_plan = 'enthusiast') then 'Enthusiast'
      when t.trainer_id = (select auth.uid()) then 'Free Client'
      when p.membership = 'master_trainer' then 'Master Trainer'
      else 'Trainer'
    end,
    t.trainer_id,
    t.client_id,
    p.avatar_path,
    coalesce(
      p.membership = 'master_trainer'
      and p.verified_until is not null
      and p.verified_until >= current_date,
      false
    ),
    true,
    t.expires_at,
    t.expires_at > now(),
    case
      when t.expires_at <= now() then 0
      else ceil(extract(epoch from (t.expires_at - now())) / 86400.0)::integer
    end
  from public.trainer_temp_links t
  join public.profiles p
    on p.id = case when t.trainer_id = (select auth.uid()) then t.client_id else t.trainer_id end
  where private.is_approved((select auth.uid()))
    and t.ended_at is null
    and t.converted_at is null
    and (select auth.uid()) is not null
    and (t.trainer_id = (select auth.uid()) or t.client_id = (select auth.uid()))
    and not exists (
      select 1
      from public.trainer_clients c
      where c.trainer_id = t.trainer_id
        and c.client_id = t.client_id
        and c.ended_at is null
    );
$fn$;
