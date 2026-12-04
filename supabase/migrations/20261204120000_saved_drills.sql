-- Saved speed drills for a Master Trainer.
-- This file is not applied by the app. The owner reviews it and applies it
-- once in the Supabase SQL editor. No Edge Function. Safe to run again.
--
-- What it stores
--   public.saved_drills
--     One row per saved drill. name is the title (entered later on Setup).
--     unit is imperial (a segment distance is yards or feet) or metric
--     (a segment distance is meters). sort_order is the owner's list order.
--     data holds the cones and the ordered segments.
--     A new drill is placed after the ones already saved (sort_order = max + 1).
--     Moving the list rewrites every row as 0, 1, 2… in one step.
--
--   Cone positions are yards on a 122 by 55 yard grid. x runs along the
--   122 yard length. y runs along the 55 yard width. A cone must sit inside
--   the inner field, 120 by 53 1/3 yards, centered on that grid:
--   x from 1 to 121, y from 5/6 to 55 minus 5/6.
--   Cones are numbered 1, 2, 3 in that order.
--
--   Segments are the path, in order. Each one goes from a cone to a cone.
--   The same cones may be used again, so 2 to 3 and 3 to 2 are two segments.
--   distance is the number the trainer typed. distanceUnit is yd, ft, or m.
--   angle is the turn at the start of that segment, 0 through 180.
--   side is left or right. It is null on a straight path (angle 0) and may
--   be null on a perfect turnaround (angle 180), which has no left or right.
--   event is optional text.
--
--   A later run keeps its own copy of the drill (name, unit, and data).
--   Editing this row must not change a past result. The copy is JSON.
--   This table does not store runs.
--
-- Who can use a row (row level security)
--   The owner can select, insert, update, and delete their own rows.
--   Nobody else can read them. anon has no access.
--   Insert and update are Master Trainer only. An admin keeps access.
--   A person who is not approved cannot write.
--   The database sets updated_at. A row cannot be handed to someone else.

create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;

create table if not exists public.saved_drills (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  name text not null,
  unit text not null,
  sort_order integer not null default 0,
  data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.saved_drills is
  'Master Trainer speed drills. Owner-only. A later run copies name, unit, and data so an edit does not change past results.';

comment on column public.saved_drills.unit is
  'imperial: segment distances are yd or ft. metric: segment distances are m. Cone x and y are always yards.';

comment on column public.saved_drills.sort_order is
  'Owner list order. Lower comes first. A new drill uses max + 1. A move rewrites the list as 0, 1, 2.';

comment on column public.saved_drills.data is
  'Cones and ordered segments. Copy name, unit, and this JSON onto a future run. Do not read a past run from this live row.';

create index if not exists saved_drills_owner_sort_idx
  on public.saved_drills (owner_id, sort_order);

alter table public.saved_drills enable row level security;

revoke all on public.saved_drills from public, anon, authenticated;
grant select, insert, update, delete on public.saved_drills to authenticated;

do $constraints$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'saved_drills_name_len' and conrelid = 'public.saved_drills'::regclass
  ) then
    alter table public.saved_drills
      add constraint saved_drills_name_len check (char_length(name) between 1 and 80);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'saved_drills_unit' and conrelid = 'public.saved_drills'::regclass
  ) then
    alter table public.saved_drills
      add constraint saved_drills_unit check (unit in ('imperial', 'metric'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'saved_drills_sort' and conrelid = 'public.saved_drills'::regclass
  ) then
    alter table public.saved_drills
      add constraint saved_drills_sort check (sort_order between 0 and 1000000);
  end if;
  if not exists (
    select 1 from pg_constraint
    where conname = 'saved_drills_data_object' and conrelid = 'public.saved_drills'::regclass
  ) then
    alter table public.saved_drills
      add constraint saved_drills_data_object check (
        jsonb_typeof(data) = 'object'
        and octet_length(data::text) <= 80000
      );
  end if;
end
$constraints$;

create or replace function private.can_build_drills()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.uid()) is not null
    and (
      exists (
        select 1
        from public.profiles
        where id = (select auth.uid())
          and membership = 'master_trainer'
      )
      or private.is_admin()
    );
$$;

revoke all on function private.can_build_drills() from public, anon, authenticated;
grant execute on function private.can_build_drills() to authenticated;

create or replace function private.drill_keys(value jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(key order by key), '{}'::text[])
  from jsonb_object_keys(value) as key;
$$;

create or replace function private.drill_int(value jsonb, lo int, hi int)
returns int
language plpgsql
immutable
set search_path = ''
as $$
declare
  raw text;
  n int;
begin
  if jsonb_typeof(value) is distinct from 'number' then
    return null;
  end if;
  raw := value #>> '{}';
  if raw !~ '^(0|[1-9][0-9]*)$' then
    return null;
  end if;
  n := raw::int;
  if n < lo or n > hi then
    return null;
  end if;
  return n;
end;
$$;

-- Yards on the field. A tiny allowance keeps a cone that sits exactly on
-- the inner boundary after ordinary decimal rounding.
create or replace function private.drill_num(value jsonb, lo numeric, hi numeric)
returns numeric
language plpgsql
immutable
set search_path = ''
as $$
declare
  raw text;
  n numeric;
begin
  if jsonb_typeof(value) is distinct from 'number' then
    return null;
  end if;
  raw := value #>> '{}';
  if raw !~ '^(0|[1-9][0-9]{0,6})(\.[0-9]{1,6})?$' then
    return null;
  end if;
  n := raw::numeric;
  if n < lo or n > hi then
    return null;
  end if;
  return n;
end;
$$;

revoke all on function private.drill_keys(jsonb) from public, anon, authenticated;
revoke all on function private.drill_int(jsonb, int, int) from public, anon, authenticated;
revoke all on function private.drill_num(jsonb, numeric, numeric) from public, anon, authenticated;

create or replace function public.drills_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  item jsonb;
  i int;
  cone_count int;
  seg_count int;
  num int;
  from_n int;
  to_n int;
  x numeric;
  y numeric;
  angle numeric;
  dist numeric;
  side text;
  du text;
  ev text;
begin
  if tg_op = 'DELETE' then
    if auth.uid() is not null and old.owner_id is distinct from auth.uid() then
      raise exception 'You can only delete your own drill.';
    end if;
    return old;
  end if;

  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      if new.owner_id is not null and new.owner_id is distinct from auth.uid() then
        raise exception 'You can only change your own drill.';
      end if;
      new.owner_id := auth.uid();
      new.created_at := now();
      if not private.can_build_drills() then
        raise exception 'Speed drills are part of Master Trainer.';
      end if;
      if not private.is_approved(auth.uid()) then
        raise exception 'Your account is waiting for approval.';
      end if;
    else
      if old.owner_id is distinct from auth.uid() then
        raise exception 'You can only change your own drill.';
      end if;
      if new.id is distinct from old.id or new.owner_id is distinct from old.owner_id then
        raise exception 'That drill cannot be reassigned.';
      end if;
      new.owner_id := old.owner_id;
      new.created_at := old.created_at;
      if not private.can_build_drills() then
        raise exception 'Speed drills are part of Master Trainer.';
      end if;
      if not private.is_approved(auth.uid()) then
        raise exception 'Your account is waiting for approval.';
      end if;
    end if;
  end if;

  if tg_op = 'INSERT' then
    select coalesce(max(sort_order), -1) + 1
      into new.sort_order
    from public.saved_drills
    where owner_id = new.owner_id;
  end if;

  new.updated_at := now();
  new.name := btrim(coalesce(new.name, ''));
  if char_length(new.name) < 1 or position('@' in new.name) > 0 then
    raise exception 'Name this drill.';
  end if;
  if char_length(new.name) > 80 then
    raise exception 'That name is too long.';
  end if;
  if new.unit is distinct from 'imperial' and new.unit is distinct from 'metric' then
    raise exception 'Choose yards and feet, or meters.';
  end if;
  if new.sort_order is null or new.sort_order < 0 or new.sort_order > 1000000 then
    raise exception 'That order could not be saved.';
  end if;

  if new.data is null or jsonb_typeof(new.data) is distinct from 'object' then
    raise exception 'That drill could not be saved.';
  end if;
  if octet_length(new.data::text) > 80000 then
    raise exception 'This drill is too large.';
  end if;
  if private.drill_keys(new.data) is distinct from array['cones', 'segments']::text[] then
    raise exception 'That drill could not be saved.';
  end if;
  if jsonb_typeof(new.data->'cones') is distinct from 'array'
     or jsonb_typeof(new.data->'segments') is distinct from 'array' then
    raise exception 'That drill could not be saved.';
  end if;

  cone_count := jsonb_array_length(new.data->'cones');
  seg_count := jsonb_array_length(new.data->'segments');
  if cone_count > 40 then
    raise exception 'Too many cones.';
  end if;
  if seg_count > 80 then
    raise exception 'Too many segments.';
  end if;

  for i in 1..cone_count loop
    item := (new.data->'cones')->(i - 1);
    if item is null or jsonb_typeof(item) is distinct from 'object'
       or private.drill_keys(item) is distinct from array['n', 'x', 'y']::text[] then
      raise exception 'That drill could not be saved.';
    end if;
    num := private.drill_int(item->'n', 1, 40);
    if num is distinct from i then
      raise exception 'Number the cones from 1.';
    end if;
    x := private.drill_num(item->'x', 1 - 0.000001, 121 + 0.000001);
    y := private.drill_num(item->'y', (5::numeric / 6) - 0.000001, (325::numeric / 6) + 0.000001);
    if x is null or y is null then
      raise exception 'Move that cone inside the field.';
    end if;
  end loop;

  for i in 1..seg_count loop
    item := (new.data->'segments')->(i - 1);
    if item is null or jsonb_typeof(item) is distinct from 'object'
       or private.drill_keys(item) is distinct from array['angle', 'distance', 'distanceUnit', 'event', 'from', 'side', 'to']::text[] then
      raise exception 'That drill could not be saved.';
    end if;
    from_n := private.drill_int(item->'from', 1, greatest(cone_count, 1));
    to_n := private.drill_int(item->'to', 1, greatest(cone_count, 1));
    if cone_count < 1 or from_n is null or to_n is null then
      raise exception 'That path uses a missing cone.';
    end if;
    if from_n = to_n then
      raise exception 'A segment needs two different cones.';
    end if;
    dist := private.drill_num(item->'distance', 0.000001, 10000);
    if dist is null then
      raise exception 'Enter the distance.';
    end if;
    du := item->>'distanceUnit';
    if new.unit = 'metric' then
      if du is distinct from 'm' then
        raise exception 'Use meters for this drill.';
      end if;
    elsif du is distinct from 'yd' and du is distinct from 'ft' then
      raise exception 'Use yards or feet for this drill.';
    end if;
    angle := private.drill_num(item->'angle', 0, 180);
    if angle is null then
      raise exception 'Enter a turn from 0 to 180.';
    end if;
    if jsonb_typeof(item->'side') = 'null' then
      side := null;
    elsif jsonb_typeof(item->'side') = 'string' then
      side := item->>'side';
    else
      raise exception 'Mark the turn left or right.';
    end if;
    if side is not null and side is distinct from 'left' and side is distinct from 'right' then
      raise exception 'Mark the turn left or right.';
    end if;
    if angle = 0 then
      if side is not null then
        raise exception 'A straight path has no turn.';
      end if;
    elsif angle <> 180 and (side is distinct from 'left' and side is distinct from 'right') then
      raise exception 'Mark the turn left or right.';
    end if;
    if jsonb_typeof(item->'event') is distinct from 'string' then
      raise exception 'That drill could not be saved.';
    end if;
    ev := item->>'event';
    if ev is distinct from btrim(ev)
       or char_length(ev) > 80
       or position('@' in ev) > 0 then
      raise exception 'That event name could not be saved.';
    end if;
  end loop;

  return new;
end;
$$;

drop trigger if exists drills_guard on public.saved_drills;
create trigger drills_guard
  before insert or update or delete on public.saved_drills
  for each row execute function public.drills_guard();

revoke all on function public.drills_guard() from public, anon;
grant execute on function public.drills_guard() to authenticated;

create or replace function public.drills_tier_guard()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    return old;
  end if;
  if (select auth.uid()) is null then
    return new;
  end if;
  if not private.can_build_drills() then
    raise exception 'Speed drills are part of Master Trainer.';
  end if;
  return new;
end;
$$;

revoke all on function public.drills_tier_guard() from public, anon;
grant execute on function public.drills_tier_guard() to authenticated;

drop trigger if exists drills_tier_guard on public.saved_drills;
create trigger drills_tier_guard
  before insert or update on public.saved_drills
  for each row execute function public.drills_tier_guard();

drop policy if exists saved_drills_select on public.saved_drills;
create policy saved_drills_select
  on public.saved_drills
  for select
  to authenticated
  using (
    owner_id = (select auth.uid())
    and (select private.is_approved((select auth.uid())))
  );

drop policy if exists saved_drills_insert on public.saved_drills;
create policy saved_drills_insert
  on public.saved_drills
  for insert
  to authenticated
  with check (
    owner_id = (select auth.uid())
    and (select private.is_approved((select auth.uid())))
    and private.can_build_drills()
  );

drop policy if exists saved_drills_update on public.saved_drills;
create policy saved_drills_update
  on public.saved_drills
  for update
  to authenticated
  using (
    owner_id = (select auth.uid())
    and (select private.is_approved((select auth.uid())))
  )
  with check (
    owner_id = (select auth.uid())
    and (select private.is_approved((select auth.uid())))
  );

drop policy if exists saved_drills_delete on public.saved_drills;
create policy saved_drills_delete
  on public.saved_drills
  for delete
  to authenticated
  using (
    owner_id = (select auth.uid())
    and (select private.is_approved((select auth.uid())))
  );

-- One write for a move. ids is the full list, top to bottom.
-- The function stores that order as 0, 1, 2… Workouts save their whole
-- list in one step; this is the same idea for drills.
create or replace function public.saved_drills_reorder(ids uuid[])
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  n int;
  owned int;
begin
  if (select auth.uid()) is null then
    raise exception 'You can only change your own drill.' using errcode = '42501';
  end if;
  if not private.is_approved((select auth.uid())) then
    raise exception 'Your account is waiting for approval.';
  end if;
  if not private.can_build_drills() then
    raise exception 'Speed drills are part of Master Trainer.';
  end if;
  if ids is null then
    raise exception 'That order could not be saved.';
  end if;
  n := coalesce(array_length(ids, 1), 0);
  if n > 0 and (
    select count(*) from (select distinct unnest(ids)) as unique_ids
  ) is distinct from n then
    raise exception 'That order could not be saved.';
  end if;
  select count(*) into owned
  from public.saved_drills
  where owner_id = (select auth.uid());
  if owned is distinct from n then
    raise exception 'That order could not be saved.';
  end if;
  if n > 0 and exists (
    select 1
    from unnest(ids) as wanted(id)
    where not exists (
      select 1
      from public.saved_drills as drill
      where drill.id = wanted.id
        and drill.owner_id = (select auth.uid())
    )
  ) then
    raise exception 'You can only change your own drill.';
  end if;
  update public.saved_drills as drill
  set sort_order = ordered.pos - 1
  from unnest(ids) with ordinality as ordered(id, pos)
  where drill.id = ordered.id
    and drill.owner_id = (select auth.uid());
end;
$$;

revoke all on function public.saved_drills_reorder(uuid[]) from public, anon;
grant execute on function public.saved_drills_reorder(uuid[]) to authenticated;
