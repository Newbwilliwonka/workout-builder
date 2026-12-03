-- Beta on/off, floating Beta, and the locked-for-life cap.
-- Apply after 20261202103000_cardio.sql. Safe to run again.
-- Does not charge anyone and does not call Stripe.
--
-- app_settings.beta_enabled is the public on/off switch. It starts on.
-- A signed-in person can read it. Only an admin can write it, and the
-- write goes through public.set_beta_enabled, which calls private.is_admin().
--
-- beta_locked is the for-life rate. Checkout sets lock_eligible when fewer
-- than 100 profiles are locked. invoice.paid locks only when that flag is
-- true and the locked count is still under 120. Anyone else who pays while
-- Beta is on gets the Beta price with beta_locked false.
--
-- The 14-day data hold is also the Beta-for-life grace. purge_ended_account
-- clears beta_locked when it deletes an ended plan's data. A checkout that
-- runs before that daily job still treats a lock older than 14 days as expired.

create table if not exists public.app_settings (
  id integer primary key,
  beta_enabled boolean not null default true,
  constraint app_settings_one_row check (id = 1)
);

insert into public.app_settings (id, beta_enabled)
values (1, true)
on conflict (id) do nothing;

comment on table public.app_settings is
  'One row of app switches. beta_enabled is the public Beta pricing switch.';

comment on column public.app_settings.beta_enabled is
  'True while new members pay the Beta price. Locked members keep that price either way.';

comment on column public.profiles.beta_locked is
  'True when this member is locked to the Beta rate for life. The first 100 paid members, or a simultaneous burst up to 120, are locked. Cancel does not clear it. The lock is cleared when an ended plan is purged after 14 days.';

create index if not exists profiles_beta_locked_true_idx
  on public.profiles (id)
  where beta_locked;

alter table public.app_settings enable row level security;

revoke all on table public.app_settings from public, anon, authenticated;

grant select on table public.app_settings to anon, authenticated;
grant update (beta_enabled) on table public.app_settings to authenticated;

drop policy if exists app_settings_read on public.app_settings;
create policy app_settings_read
  on public.app_settings
  for select
  to anon, authenticated
  using (true);

drop policy if exists app_settings_admin_update on public.app_settings;
create policy app_settings_admin_update
  on public.app_settings
  for update
  to authenticated
  using ((select private.is_admin()))
  with check ((select private.is_admin()));

create or replace function public.beta_mode_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $fn$
  select coalesce(
    (select s.beta_enabled from public.app_settings s where s.id = 1),
    true
  );
$fn$;

comment on function public.beta_mode_enabled() is
  'True while Beta pricing is on. Readable without a sign-in. Defaults to on when the row is missing.';

create or replace function public.beta_pricing_status()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $fn$
declare
  v_count integer;
begin
  if private.is_admin() then
    select count(*)::integer into v_count
    from public.profiles
    where beta_locked;
    return jsonb_build_object(
      'beta_enabled', public.beta_mode_enabled(),
      'locked_count', coalesce(v_count, 0),
      'lock_limit', 100
    );
  end if;
  return jsonb_build_object('beta_enabled', public.beta_mode_enabled());
end;
$fn$;

comment on function public.beta_pricing_status() is
  'Beta on/off for everyone. The locked count is included only for an admin.';

create or replace function public.set_beta_enabled(p_enabled boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
begin
  if auth.uid() is null or not private.is_admin() then
    raise exception 'Only the admin can change Beta pricing.';
  end if;
  if p_enabled is null then
    raise exception 'Choose Beta on or off.';
  end if;
  insert into public.app_settings (id, beta_enabled)
  values (1, p_enabled)
  on conflict (id) do update
    set beta_enabled = excluded.beta_enabled;
  return p_enabled;
end;
$fn$;

comment on function public.set_beta_enabled(boolean) is
  'Admin-only write of app_settings.beta_enabled. Calls private.is_admin().';

-- Locks one profile when fewer than 120 are already locked.
-- An existing lock is left in place and does not consume another seat.
create or replace function public.lock_beta_if_room(p_profile uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_count integer;
  v_locked boolean;
begin
  perform private.billing_service_only();
  perform set_config('request.jwt.claim.sub', '', true);
  if p_profile is null then
    raise exception 'That account was not found.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('beta-lock', 0));

  select p.beta_locked into v_locked
  from public.profiles p
  where p.id = p_profile
  for update;

  if not found then
    raise exception 'That account was not found.';
  end if;
  if v_locked is true then
    return true;
  end if;

  select count(*)::integer into v_count
  from public.profiles
  where beta_locked;

  if coalesce(v_count, 0) >= 120 then
    return false;
  end if;

  update public.profiles
    set beta_locked = true
  where id = p_profile
    and beta_locked is distinct from true;

  return true;
end;
$fn$;

comment on function public.lock_beta_if_room(uuid) is
  'Service role only. Sets beta_locked when the locked count is still under 120. A profile that is already locked stays locked.';

create or replace function public.billing_write(
  p_profile uuid,
  p_action text,
  p_plan text default null,
  p_billing_status text default null,
  p_customer_id text default null,
  p_subscription_id text default null,
  p_period_end timestamptz default null,
  p_beta boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_action text := lower(btrim(coalesce(p_action, '')));
  v_subscription text := nullif(btrim(coalesce(p_subscription_id, '')), '');
  v_row public.profiles;
  v_result jsonb;
  v_lock_expired boolean := false;
begin
  perform private.billing_service_only();
  perform set_config('request.jwt.claim.sub', '', true);
  if p_profile is null then
    raise exception 'That account was not found.';
  end if;

  select * into v_row
  from public.profiles
  where id = p_profile
  for update;

  if not found then
    raise exception 'That account was not found.';
  end if;

  -- Captured before apply_stripe_membership clears plan_ended_at. A grant
  -- or sync that wipes the timestamp must not turn an expired lock back on.
  v_lock_expired := coalesce(v_row.beta_locked, false)
    and v_row.plan_ended_at is not null
    and v_row.plan_ended_at < now() - interval '14 days';

  if v_action in ('grant', 'attach', 'sync')
     and v_subscription is not null
     and v_row.stripe_subscription_id is not null
     and v_subscription is distinct from v_row.stripe_subscription_id
     and v_row.billing_status in ('active', 'trialing') then
    return jsonb_build_object(
      'applied', false,
      'duplicate', true,
      'kept_subscription_id', v_row.stripe_subscription_id,
      'incoming_subscription_id', v_subscription
    );
  end if;

  v_result := public.apply_stripe_membership(
    p_profile,
    v_action,
    p_plan,
    p_billing_status,
    p_customer_id,
    v_subscription,
    p_period_end,
    null
  );
  if v_lock_expired then
    update public.profiles
      set beta_locked = false
    where id = p_profile
      and beta_locked is distinct from false;
  end if;
  -- p_beta is the Checkout lock_eligible flag, not "this invoice used a Beta price".
  -- An expired lock is already false, so this can set it only when the new
  -- payment is eligible and the locked count is still under 120.
  if v_action = 'grant' and p_beta is true then
    perform public.lock_beta_if_room(p_profile);
  end if;
  return v_result || jsonb_build_object('duplicate', false);
end;
$fn$;

-- Same cleanup as before. The last update also clears the Beta-for-life lock.
create or replace function private.purge_ended_account(p_profile uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $fn$
declare
  v_row public.profiles;
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('request.jwt.claims', '{}', true);
  if auth.uid() is not null then
    raise exception 'This cleanup does not run for a signed-in session.';
  end if;
  if p_profile is null then
    return;
  end if;

  select * into v_row
  from public.profiles
  where id = p_profile
  for update;

  if not found then
    return;
  end if;
  if v_row.membership is distinct from 'none' then
    return;
  end if;
  if v_row.membership = 'free_client' then
    return;
  end if;
  if v_row.plan_ended_at is null or v_row.plan_ended_at >= now() - interval '14 days' then
    return;
  end if;

  update public.trainer_clients
    set ended_at = now()
  where ended_at is null
    and (trainer_id = p_profile or client_id = p_profile);

  delete from public.workout_sessions where client_id = p_profile;
  delete from public.workout_sets where client_id = p_profile;
  delete from public.personal_exercises where user_id = p_profile;
  delete from public.shared_dashboards
    where client_id = p_profile or trainer_id = p_profile;

  delete from public.circuit_placement_invites
    where trainer_id = p_profile or client_id = p_profile;
  delete from public.program_entries where owner_id = p_profile;
  delete from public.messages
    where trainer_id = p_profile or client_id = p_profile or sender_id = p_profile;
  delete from public.workout_copies
    where owner_id = p_profile or trainer_id = p_profile;
  delete from public.own_sessions where owner_id = p_profile;
  delete from public.own_workouts where owner_id = p_profile;
  delete from public.account_workout_imports where owner_id = p_profile;
  delete from public.account_workouts where owner_id = p_profile;
  delete from public.calendar_feeds where user_id = p_profile;
  delete from public.dashboard_layouts where user_id = p_profile;
  delete from public.client_info where user_id = p_profile;
  delete from public.nav_seen where user_id = p_profile;
  delete from public.feedback where user_id = p_profile;
  delete from public.verification_requests where user_id = p_profile;
  delete from public.hub_posts where author_id = p_profile;
  delete from public.hub_replies where author_id = p_profile;
  delete from public.hub_reports where reporter_id = p_profile;
  delete from private.hub_events where user_id = p_profile;
  delete from public.circuits where owner_id = p_profile;
  delete from public.circuit_runs where trainer_id = p_profile;
  delete from public.trainer_requests
    where trainer_id = p_profile or client_id = p_profile;
  delete from public.trainer_temp_links
    where trainer_id = p_profile or client_id = p_profile;
  delete from public.invites where trainer_id = p_profile;
  delete from public.beta_reservations where profile_id = p_profile;
  delete from private.trainer_locations where trainer_id = p_profile;
  delete from private.client_locations where client_id = p_profile;

  update public.profiles
    set plan_ended_at = null,
        beta_locked = false,
        listed = false,
        checkout_claim_until = null,
        checkout_claim_plan = null,
        checkout_claim_token = null
  where id = p_profile
    and membership = 'none';
end;
$fn$;

revoke all on function public.beta_mode_enabled() from public;
revoke all on function public.beta_pricing_status() from public;
revoke all on function public.set_beta_enabled(boolean) from public, anon, authenticated;
revoke all on function public.lock_beta_if_room(uuid) from public, anon, authenticated;

grant execute on function public.beta_mode_enabled() to anon, authenticated;
grant execute on function public.beta_pricing_status() to anon, authenticated;
grant execute on function public.set_beta_enabled(boolean) to authenticated;

do $service$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function public.beta_mode_enabled() to service_role;
    grant execute on function public.lock_beta_if_room(uuid) to service_role;
    grant select on table public.app_settings to service_role;
  end if;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function public.set_beta_enabled(boolean) from anon;
    revoke all on function public.lock_beta_if_room(uuid) from anon;
  end if;
end
$service$;

notify pgrst, 'reload schema';
