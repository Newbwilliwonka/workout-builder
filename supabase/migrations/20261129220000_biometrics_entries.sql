-- Biometrics history and the trainer fields a linked client needs.
-- Apply once in the Supabase SQL editor. Do not run this from the app.
--
-- Each Save inserts a new dated row. The form reads the latest row.
-- The owner can read their rows and insert only on Enthusiast or above
-- (or as an admin). The actively linked trainer can read and insert for
-- that client. Nobody else can read or write a row.

create table if not exists public.biometrics_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  saved_at timestamptz not null default now(),
  saved_by uuid,
  resting_hr integer,
  resting_position text,
  recovery_hr integer,
  recovery_method text,
  recovery_other text,
  hrv integer,
  hrv_unit text,
  hrv_lfhf numeric,
  vo2 integer,
  vo2_unit text,
  vo2_note text,
  body_fat integer,
  body_fat_method text,
  lean_mass integer,
  lean_unit text,
  goal_mass integer,
  goal_unit text,
  goal_direction text,
  goal_kind text,
  waist numeric,
  hip numeric,
  girth_unit text,
  systolic integer,
  diastolic integer,
  snapshot_weight numeric,
  snapshot_weight_unit text,
  constraint biometrics_position check (resting_position is null or resting_position in ('standing', 'seated', 'laying')),
  constraint biometrics_recovery_method check (recovery_method is null or recovery_method in ('ymca', 'other')),
  constraint biometrics_hrv_unit check (hrv_unit is null or hrv_unit in ('ms', 'pct')),
  constraint biometrics_vo2_unit check (vo2_unit is null or vo2_unit in ('ml', 'l')),
  constraint biometrics_fat_method check (body_fat_method is null or body_fat_method in ('skinfold', 'bia', 'hydrostatic')),
  constraint biometrics_mass_unit check (
    (lean_unit is null or lean_unit in ('lb', 'kg'))
    and (goal_unit is null or goal_unit in ('lb', 'kg'))
  ),
  constraint biometrics_goal_choice check (
    (goal_direction is null or goal_direction in ('reduction', 'increase'))
    and (goal_kind is null or goal_kind in ('fat', 'lean'))
  ),
  constraint biometrics_girth_unit check (girth_unit is null or girth_unit in ('in', 'cm')),
  constraint biometrics_weight_unit check (snapshot_weight_unit is null or snapshot_weight_unit in ('lb', 'kg'))
);

comment on table public.biometrics_entries is
  'Dated biometrics. Owner and the linked trainer only.';

alter table public.biometrics_entries enable row level security;

revoke all on public.biometrics_entries from public, anon, authenticated;
grant select, insert on public.biometrics_entries to authenticated;

create or replace function public.biometrics_can_write(p_client uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select
    case
      when p_client is null or auth.uid() is null then false
      when p_client = (select auth.uid()) then
        private.is_admin()
        or exists (
          select 1
          from public.profiles p
          where p.id = (select auth.uid())
            and p.membership in ('enthusiast', 'trainer', 'master_trainer')
        )
      else exists (
        select 1
        from public.trainer_clients link
        where link.trainer_id = (select auth.uid())
          and link.client_id = p_client
          and link.ended_at is null
      )
    end;
$$;

revoke all on function public.biometrics_can_write(uuid) from public, anon;
grant execute on function public.biometrics_can_write(uuid) to authenticated;

drop policy if exists biometrics_select on public.biometrics_entries;
create policy biometrics_select
  on public.biometrics_entries
  for select
  to authenticated
  using (
    user_id = (select auth.uid())
    or (select public.client_info_trainer_can_read(user_id))
  );

drop policy if exists biometrics_insert on public.biometrics_entries;
create policy biometrics_insert
  on public.biometrics_entries
  for insert
  to authenticated
  with check (
    saved_by = (select auth.uid())
    and (select public.biometrics_can_write(user_id))
  );

-- Same link as 20261116210000_hide_other_emails.sql, plus plan and training type.
create or replace function public.invite_mine()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  link public.trainer_clients;
  trainer public.profiles;
begin
  if uid is null then return 'null'::jsonb; end if;
  select * into link from public.trainer_clients
    where client_id = uid and ended_at is null limit 1;
  if not found then return 'null'::jsonb; end if;
  select * into trainer from public.profiles where id = link.trainer_id;
  return jsonb_build_object(
    'trainerId', link.trainer_id,
    'trainerName', private.shown_name(trainer.display_name, 'Trainer'),
    'avatarPath', trainer.avatar_path,
    'verified', coalesce(
      trainer.membership = 'master_trainer'
      and trainer.verified_until is not null
      and trainer.verified_until >= current_date,
      false
    ),
    'membership', trainer.membership,
    'service_type', trainer.service_type
  );
end;
$$;
