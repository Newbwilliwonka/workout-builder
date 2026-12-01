-- Self-service account deletion and the 7-day Free Client grace period.
-- Apply once in the Supabase SQL editor AFTER 20261130220000_hub_nav_request_badge.sql.
-- Do not run this from the app. Do not apply it to the live project until William approves it.
-- Safe to run again.
--
-- What changes
--   program_entries.author_id and invites.used_by were NO ACTION, so
--   auth.admin.deleteUser failed while those rows still pointed at the
--   person. Both become ON DELETE SET NULL. The calendar row stays with
--   its owner. An invite row stays with its trainer, and the used-by
--   pointer is cleared.
--   workout_copies.trainer_id was ON DELETE CASCADE, which erased a
--   client's copy the moment the trainer's profile disappeared.
--   It is now nullable and ON DELETE SET NULL. Ending a connection
--   (invite_end) still only sets trainer_clients.ended_at. workout_mine
--   still hides a copy once that link is gone, so the trainer takes the
--   workouts with them. The exception is an orphaned Free Client: their
--   copy stays readable until trainer_left_grace_until passes.
--   profiles.trainer_left_grace_until is that deadline (now() + 7 days).
--   A signed-in person cannot set it. It clears when they link a new
--   trainer or move onto a paid plan. When it expires with no new trainer
--   and no paid plan, the Free Client becomes membership none and the
--   deleted trainer's copies (trainer_id is null) are removed. Their own
--   calendar rows stay, the same way invite_end leaves program_entries
--   with the client.
--   Enthusiast copies are deleted before the trainer row goes away, so
--   they do not survive as ownerless copies. An Enthusiast keeps their
--   paid plan. The connection ends because trainer_clients cascades.
--
-- This file does not change who can read profiles.email. The new column
-- is not in the authenticated UPDATE grant. account_is_admin returns
-- only a boolean.

alter table public.profiles
  add column if not exists trainer_left_grace_until timestamptz;

comment on column public.profiles.trainer_left_grace_until is
  'When an orphaned Free Client must connect with a new trainer or choose a paid plan. Empty when no deleted trainer left them in that window.';

create index if not exists profiles_trainer_left_grace_idx
  on public.profiles (trainer_left_grace_until)
  where trainer_left_grace_until is not null
    and membership = 'free_client';

-- Signed-in writes still cannot set billing columns. They also cannot
-- set trainer_left_grace_until. Clearing it is allowed. A paid membership
-- clears it in the same statement.
create or replace function private.lock_billing_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if new.membership in ('enthusiast', 'trainer', 'master_trainer') then
    new.trainer_left_grace_until := null;
  end if;

  if tg_op = 'INSERT' then
    if auth.uid() is not null
       and (
         new.stripe_customer_id is not null
         or new.stripe_subscription_id is not null
         or new.billing_status is not null
         or new.current_period_end is not null
         or new.plan_ended_at is not null
         or new.cancel_at is not null
         or new.trainer_left_grace_until is not null
         or coalesce(new.beta_locked, false)
         or coalesce(new.complimentary, false)
       ) then
      raise exception 'Billing changes require payment.';
    end if;
    return new;
  end if;

  if auth.uid() is not null
     and (
       new.stripe_customer_id is distinct from old.stripe_customer_id
       or new.stripe_subscription_id is distinct from old.stripe_subscription_id
       or new.billing_status is distinct from old.billing_status
       or new.current_period_end is distinct from old.current_period_end
       or new.plan_ended_at is distinct from old.plan_ended_at
       or new.cancel_at is distinct from old.cancel_at
       or new.beta_locked is distinct from old.beta_locked
       or new.complimentary is distinct from old.complimentary
       or (
         new.trainer_left_grace_until is distinct from old.trainer_left_grace_until
         and new.trainer_left_grace_until is not null
       )
     ) then
    raise exception 'Billing changes require payment.';
  end if;
  return new;
end;
$fn$;

revoke all on function private.lock_billing_columns() from public, anon, authenticated;
grant execute on function private.lock_billing_columns() to authenticated;

-- Linking a trainer ends the grace window. The copy rows stay.
create or replace function private.clear_trainer_left_grace_on_link()
returns trigger
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if new.ended_at is not null then
    return new;
  end if;
  update public.profiles
    set trainer_left_grace_until = null
  where id = new.client_id
    and trainer_left_grace_until is not null;
  return new;
end;
$fn$;

revoke all on function private.clear_trainer_left_grace_on_link() from public, anon;
grant execute on function private.clear_trainer_left_grace_on_link() to authenticated;

drop trigger if exists trainer_clients_clear_left_grace on public.trainer_clients;
create trigger trainer_clients_clear_left_grace
  after insert or update of ended_at on public.trainer_clients
  for each row execute function private.clear_trainer_left_grace_on_link();

-- Account deletion nulls these pointers. A signed-in session cannot
-- reassign them; the table owner (deleteUser) can.
create or replace function public.workout_copies_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  trainer_edit boolean;
begin
  if tg_op = 'UPDATE'
     and new.trainer_id is null
     and old.trainer_id is not null
     and new.id is not distinct from old.id
     and new.owner_id is not distinct from old.owner_id
     and new.source_workout_id is not distinct from old.source_workout_id
     and session_user in ('postgres', 'supabase_admin', 'supabase_auth_admin', 'service_role') then
    new.updated_at := now();
    return new;
  end if;

  if auth.uid() is null then
    if tg_op = 'DELETE' then return old; end if;
    new.updated_at := now();
    return new;
  end if;

  if tg_op = 'INSERT' then
    if new.trainer_id is distinct from auth.uid()
       or not public.workout_linked(auth.uid(), new.owner_id) then
      raise exception 'Choose a linked client.';
    end if;
    new.created_at := now();
    new.updated_at := now();
    return new;
  end if;

  trainer_edit := auth.uid() = old.trainer_id
    and public.workout_linked(auth.uid(), old.owner_id);

  if tg_op = 'UPDATE' then
    if new.id is distinct from old.id
       or new.owner_id is distinct from old.owner_id
       or new.trainer_id is distinct from old.trainer_id
       or new.source_workout_id is distinct from old.source_workout_id
       or new.created_at is distinct from old.created_at then
      raise exception 'That workout cannot be reassigned.';
    end if;
    if trainer_edit then
      new.updated_at := now();
      return new;
    end if;
    if old.owner_id is distinct from auth.uid()
       or not public.workout_is_enthusiast(auth.uid()) then
      raise exception 'Only an Enthusiast can edit a workout from a trainer.';
    end if;
    new.updated_at := now();
    return new;
  end if;

  if tg_op = 'DELETE' then
    if trainer_edit then return old; end if;
    if old.owner_id is distinct from auth.uid()
       or not public.workout_is_enthusiast(auth.uid()) then
      raise exception 'Only an Enthusiast can edit a workout from a trainer.';
    end if;
    return old;
  end if;

  return null;
end;
$$;

create or replace function public.program_entries_guard()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE'
     and new.author_id is null
     and old.author_id is not null
     and new.id is not distinct from old.id
     and new.owner_id is not distinct from old.owner_id
     and session_user in ('postgres', 'supabase_admin', 'supabase_auth_admin', 'service_role') then
    new.updated_at := now();
    return new;
  end if;

  if auth.uid() is null then
    if tg_op = 'DELETE' then return old; end if;
    new.updated_at := now();
    return new;
  end if;

  if tg_op = 'INSERT' then
    if not public.program_can_write(new.owner_id) then
      raise exception 'You cannot schedule on this calendar.';
    end if;
    new.author_id := auth.uid();
    new.updated_at := now();
    if new.presence is null or new.presence not in ('trainer', 'solo') then
      new.presence := 'solo';
    end if;
    return new;
  end if;

  if tg_op = 'UPDATE' then
    if not public.program_can_write(old.owner_id) or not public.program_can_write(new.owner_id) then
      raise exception 'You cannot move workouts on this calendar.';
    end if;
    if new.id is distinct from old.id
       or new.owner_id is distinct from old.owner_id
       or new.local_id is distinct from old.local_id then
      raise exception 'That calendar entry cannot be reassigned.';
    end if;
    new.author_id := auth.uid();
    new.updated_at := now();
    if new.presence is null or new.presence not in ('trainer', 'solo') then
      new.presence := old.presence;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if not public.program_can_write(old.owner_id) then
      raise exception 'You cannot remove workouts from this calendar.';
    end if;
    return old;
  end if;

  return null;
end;
$$;

do $fk$
declare
  r record;
begin
  for r in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.program_entries'::regclass
      and c.contype = 'f'
      and exists (
        select 1
        from unnest(c.conkey) as k
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k
        where a.attname = 'author_id'
      )
  loop
    execute format('alter table public.program_entries drop constraint %I', r.conname);
  end loop;

  for r in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.invites'::regclass
      and c.contype = 'f'
      and exists (
        select 1
        from unnest(c.conkey) as k
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k
        where a.attname = 'used_by'
      )
  loop
    execute format('alter table public.invites drop constraint %I', r.conname);
  end loop;

  for r in
    select c.conname
    from pg_constraint c
    where c.conrelid = 'public.workout_copies'::regclass
      and c.contype = 'f'
      and exists (
        select 1
        from unnest(c.conkey) as k
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k
        where a.attname = 'trainer_id'
      )
  loop
    execute format('alter table public.workout_copies drop constraint %I', r.conname);
  end loop;
end
$fk$;

alter table public.program_entries
  add constraint program_entries_author_id_fkey
  foreign key (author_id) references public.profiles (id) on delete set null;

alter table public.invites
  add constraint invites_used_by_fkey
  foreign key (used_by) references public.profiles (id) on delete set null;

alter table public.workout_copies alter column trainer_id drop not null;

alter table public.workout_copies
  add constraint workout_copies_trainer_id_fkey
  foreign key (trainer_id) references public.profiles (id) on delete set null;

-- Same list as 20261116210000_hide_other_emails.sql, plus a copy whose
-- trainer row is gone while this Free Client is still inside the grace
-- window, has linked a new trainer, or has a paid plan.
create or replace function public.workout_mine()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Sign in first.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', w.id,
      'name', w.name,
      'items', w.items,
      'sourceTrainerId', w.trainer_id,
      'sourceTrainerName', private.shown_name(p.display_name, 'your trainer'),
      'sourceTrainerVerified', coalesce(
        p.membership = 'master_trainer'
        and p.verified_until is not null
        and p.verified_until >= current_date,
        false
      ),
      'sourceWorkoutId', w.source_workout_id,
      'createdAt', w.created_at,
      'updatedAt', w.updated_at
    ) order by w.created_at desc)
    from public.workout_copies w
    left join public.profiles p on p.id = w.trainer_id
    where w.owner_id = uid
      and (
        public.workout_linked(w.trainer_id, uid)
        or (
          w.trainer_id is null
          and exists (
            select 1
            from public.profiles me
            where me.id = uid
              and (
                (me.trainer_left_grace_until is not null and me.trainer_left_grace_until > now())
                or me.membership in ('enthusiast', 'trainer', 'master_trainer')
                or exists (
                  select 1
                  from public.trainer_clients tc
                  where tc.client_id = uid
                    and tc.ended_at is null
                )
              )
          )
        )
      )
  ), '[]'::jsonb);
end;
$$;

-- Service role only. Called before auth.admin.deleteUser.
-- Free Clients with no other active trainer get seven days.
-- Everyone else's copies from this trainer are removed now.
create or replace function public.prepare_account_deletion(p_user uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_role text;
  v_n integer := 0;
begin
  perform private.billing_service_only();
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);

  if p_user is null then
    raise exception 'That account was not found.';
  end if;

  select coalesce(p.membership, '') into v_role
  from public.profiles p
  where p.id = p_user;

  if v_role in ('trainer', 'master_trainer') then
    update public.profiles p
      set trainer_left_grace_until = now() + interval '7 days'
    where p.membership = 'free_client'
      and exists (
        select 1
        from public.trainer_clients c
        where c.trainer_id = p_user
          and c.client_id = p.id
          and c.ended_at is null
      )
      and not exists (
        select 1
        from public.trainer_clients other
        where other.client_id = p.id
          and other.trainer_id <> p_user
          and other.ended_at is null
      );
    get diagnostics v_n = row_count;

    delete from public.workout_copies w
    where w.trainer_id = p_user
      and not exists (
        select 1
        from public.profiles owner
        where owner.id = w.owner_id
          and owner.membership = 'free_client'
          and owner.trainer_left_grace_until is not null
          and owner.trainer_left_grace_until > now()
      );
  end if;

  delete from private.hub_events where user_id = p_user;

  return jsonb_build_object('ok', true, 'free_clients', v_n);
end;
$fn$;

-- If deleteUser fails, drop the grace window we just opened.
-- Copies already removed for an Enthusiast are not restored.
create or replace function public.rollback_trainer_departure(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  perform private.billing_service_only();
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);
  if p_user is null then
    return;
  end if;
  if not exists (select 1 from public.profiles where id = p_user) then
    return;
  end if;
  update public.profiles p
    set trainer_left_grace_until = null
  where p.trainer_left_grace_until is not null
    and exists (
      select 1
      from public.trainer_clients c
      where c.trainer_id = p_user
        and c.client_id = p.id
        and c.ended_at is null
    );
end;
$fn$;

-- One signed-in person. Clears a window they already left, or demotes
-- them and removes the deleted trainer's copies once the window is over.
create or replace function public.settle_trainer_left_grace()
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  uid uuid := auth.uid();
  v_row public.profiles;
  v_linked boolean := false;
  v_expired boolean := false;
begin
  if uid is null then
    raise exception 'Sign in first.';
  end if;

  select * into v_row
  from public.profiles
  where id = uid
  for update;

  if not found then
    raise exception 'Sign in first.';
  end if;

  v_linked := exists (
    select 1
    from public.trainer_clients c
    where c.client_id = uid
      and c.ended_at is null
  );

  if v_row.trainer_left_grace_until is null then
    return jsonb_build_object(
      'membership', v_row.membership,
      'trainer_left_grace_until', null,
      'expired', false
    );
  end if;

  if v_linked or v_row.membership in ('enthusiast', 'trainer', 'master_trainer') then
    perform set_config('request.jwt.claim.sub', '', true);
    perform set_config('request.jwt.claims', '{}', true);
    update public.profiles
      set trainer_left_grace_until = null
    where id = uid;
    return jsonb_build_object(
      'membership', v_row.membership,
      'trainer_left_grace_until', null,
      'expired', false
    );
  end if;

  if v_row.trainer_left_grace_until > now() then
    return jsonb_build_object(
      'membership', v_row.membership,
      'trainer_left_grace_until', v_row.trainer_left_grace_until,
      'expired', false
    );
  end if;

  v_expired := v_row.membership = 'free_client';
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);

  if v_expired then
    delete from public.workout_copies
    where owner_id = uid
      and trainer_id is null;
    update public.profiles
      set membership = 'none',
          trainer_left_grace_until = null
    where id = uid
      and membership = 'free_client';
    return jsonb_build_object(
      'membership', 'none',
      'trainer_left_grace_until', null,
      'expired', true
    );
  end if;

  update public.profiles
    set trainer_left_grace_until = null
  where id = uid;
  return jsonb_build_object(
    'membership', v_row.membership,
    'trainer_left_grace_until', null,
    'expired', false
  );
end;
$fn$;

create or replace function private.expire_trainer_left_grace()
returns integer
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_id uuid;
  v_n integer := 0;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);
  if auth.uid() is not null then
    raise exception 'This cleanup does not run for a signed-in session.';
  end if;

  for v_id in
    select p.id
    from public.profiles p
    where p.trainer_left_grace_until is not null
      and p.trainer_left_grace_until < now()
      and p.membership = 'free_client'
      and not exists (
        select 1
        from public.trainer_clients c
        where c.client_id = p.id
          and c.ended_at is null
      )
    order by p.trainer_left_grace_until
  loop
    delete from public.workout_copies
    where owner_id = v_id
      and trainer_id is null;
    update public.profiles
      set membership = 'none',
          trainer_left_grace_until = null
    where id = v_id
      and membership = 'free_client';
    v_n := v_n + 1;
  end loop;

  update public.profiles p
    set trainer_left_grace_until = null
  where p.trainer_left_grace_until is not null
    and (
      p.membership in ('enthusiast', 'trainer', 'master_trainer')
      or exists (
        select 1
        from public.trainer_clients c
        where c.client_id = p.id
          and c.ended_at is null
      )
    );

  return v_n;
end;
$fn$;

comment on function private.expire_trainer_left_grace() is
  'Demotes orphaned Free Clients whose trainer_left_grace_until has passed, and deletes workout copies left by the deleted trainer. Clears the timestamp when they already have a trainer or a paid plan.';

create or replace function public.account_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select private.is_admin();
$fn$;

comment on function public.account_is_admin() is
  'True when the signed-in person is in public.admins. No email is returned.';

revoke all on function public.prepare_account_deletion(uuid) from public, anon, authenticated;
revoke all on function public.rollback_trainer_departure(uuid) from public, anon, authenticated;
revoke all on function public.settle_trainer_left_grace() from public, anon;
revoke all on function private.expire_trainer_left_grace() from public, anon, authenticated;
revoke all on function public.account_is_admin() from public, anon;

grant execute on function public.prepare_account_deletion(uuid) to service_role;
grant execute on function public.rollback_trainer_departure(uuid) to service_role;
grant execute on function public.settle_trainer_left_grace() to authenticated;
grant execute on function public.account_is_admin() to authenticated;

do $revoke$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function private.expire_trainer_left_grace() from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function private.expire_trainer_left_grace() from authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    revoke all on function private.expire_trainer_left_grace() from service_role;
  end if;
end
$revoke$;

do $cron$
declare
  v_job bigint;
begin
  if not exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    raise notice 'pg_cron is not installed. Schedule select private.expire_trainer_left_grace() daily after enabling it.';
    return;
  end if;
  begin
    create extension if not exists pg_cron with schema pg_catalog;
  exception
    when others then
      raise notice 'pg_cron was not enabled: %', sqlerrm;
      return;
  end;
  if not exists (select 1 from pg_namespace where nspname = 'cron') then
    raise notice 'pg_cron did not create the cron schema.';
    return;
  end if;
  for v_job in
    select j.jobid
    from cron.job j
    where j.jobname = 'expire-trainer-left-grace'
  loop
    perform cron.unschedule(v_job);
  end loop;
  perform cron.schedule(
    'expire-trainer-left-grace',
    '20 4 * * *',
    $job$select private.expire_trainer_left_grace()$job$
  );
end
$cron$;

notify pgrst, 'reload schema';
