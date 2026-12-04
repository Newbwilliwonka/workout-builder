// Owner-only saved drills, Master Trainer insert, and the field guard.
// Local Postgres only. Does not touch the live project.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const root = path.join(__dirname, '..');
const name = '20261204120000_saved_drills.sql';
const sql = fs.readFileSync(path.join(root, 'supabase/migrations', name), 'utf8');
const assert = require('assert');

[
  'private.can_build_drills()',
  "membership = 'master_trainer'",
  'private.is_admin()',
  'private.is_approved(auth.uid())',
  'Speed drills are part of Master Trainer.',
  'drills_tier_guard',
  'before insert or update on public.saved_drills',
  'and private.can_build_drills()',
  'saved_drills_select',
  'saved_drills_insert',
  'saved_drills_update',
  'saved_drills_delete',
  'sort_order',
  'Move that cone inside the field.',
  'A segment needs two different cones.'
].forEach(function (bit) {
  assert.ok(sql.indexOf(bit) !== -1, bit);
});
assert.ok(sql.indexOf('security definer') !== -1);
assert.ok(sql.indexOf("set search_path = ''") !== -1);

const A = '88888888-8888-4888-8888-888888888888';
const T = '11111111-1111-4111-8111-111111111111';
const M = '99999999-9999-4999-8999-999999999999';
const E = '77777777-7777-4777-8777-777777777777';
const U = '66666666-6666-4666-8666-666666666666';
const DB = 'wb_drills_test';

function psql(db, sqlText, file) {
  const args = ['-u', 'postgres', 'psql', '-v', 'ON_ERROR_STOP=1', '-d', db];
  const opts = { encoding: 'utf8' };
  if (file) args.push('-f', file);
  else {
    args.push('-f', '-');
    opts.input = sqlText;
  }
  const res = spawnSync('sudo', args, opts);
  if (res.status !== 0) {
    console.error(res.stdout);
    console.error(res.stderr);
    process.exit(res.status || 1);
  }
  return res.stdout || '';
}

psql('postgres', 'drop database if exists ' + DB + ';\ncreate database ' + DB + ';\n');
psql(DB, `
do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;
create schema if not exists auth;
create table auth.users (id uuid primary key, email text);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
$$;
grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
`);

[
  'supabase/migrations/20261106150000_profiles.sql',
  'supabase/migrations/20261107160000_invites.sql',
  'supabase/migrations/20261109195000_exercises.sql',
  'supabase/migrations/20261110220000_exercise_search_description.sql',
  'supabase/migrations/20261111120000_messages.sql',
  'supabase/migrations/20261111140000_workout_copies.sql',
  'supabase/migrations/20261111160000_share_own.sql',
  'supabase/migrations/20261111180000_programs.sql',
  'supabase/migrations/20261111223000_program_times.sql',
  'supabase/migrations/20261112120000_trainer_own_program.sql',
  'supabase/migrations/20261112150000_calendar_feeds.sql',
  'supabase/migrations/20261112200000_account_workouts.sql',
  'supabase/migrations/20261115002700_profile_details.sql',
  'supabase/migrations/20261115140000_master_trainer_verification.sql',
  'supabase/migrations/20261115180000_workout_tracking.sql',
  'supabase/migrations/20261116150000_shared_dashboards.sql',
  'supabase/migrations/20261116180000_share_inbox_any_client.sql',
  'supabase/migrations/20261116210000_hide_other_emails.sql',
  'supabase/migrations/20261117010000_trainer_dashboard_layout.sql',
  'supabase/migrations/20261117120000_dashboard_holds_stopwatch.sql',
  'supabase/migrations/20261117180000_invite_only_access.sql',
  'supabase/migrations/20261118190000_trainer_hub.sql',
  'supabase/migrations/20261118210000_trainer_find.sql',
  'supabase/migrations/20261118230000_trainer_near.sql',
  'supabase/migrations/20261118233000_profile_service_location.sql',
  'supabase/migrations/20261123010000_tracking_can_read.sql',
  'supabase/migrations/20261123020000_signup_invite.sql',
  'supabase/migrations/20261123030000_trainer_search_linked_first.sql',
  'supabase/migrations/20261123040000_client_pin.sql',
  'supabase/migrations/20261123050000_exercise_search_best_match.sql',
  'supabase/migrations/' + name,
  'supabase/migrations/' + name
].forEach(function (file) { psql(DB, null, path.join(root, file)); });

const good = JSON.stringify({
  cones: [
    { n: 1, x: 10, y: 20 },
    { n: 2, x: 40, y: 20 },
    { n: 3, x: 40, y: 40 }
  ],
  segments: [
    { from: 1, to: 2, distance: 30, distanceUnit: 'yd', angle: 0, side: null, event: '' },
    { from: 2, to: 3, distance: 15, distanceUnit: 'yd', angle: 90, side: 'left', event: 'cut' },
    { from: 3, to: 2, distance: 45, distanceUnit: 'ft', angle: 180, side: 'right', event: '' }
  ]
});
const edge = JSON.stringify({
  cones: [{ n: 1, x: 1, y: 0.833333 }, { n: 2, x: 121, y: 54.166666 }],
  segments: [
    { from: 1, to: 2, distance: 1, distanceUnit: 'm', angle: 0, side: null, event: '' }
  ]
});

psql(DB, `
insert into auth.users (id, email) values
  ('${A}', 'kinisiathletics@gmail.com'),
  ('${T}', 'coach@example.com'),
  ('${M}', 'master@example.com'),
  ('${E}', 'fan@example.com'),
  ('${U}', 'waiting@example.com');
update public.profiles
  set membership = 'enthusiast', access_approved = true, email = 'kinisiathletics@gmail.com'
  where id = '${A}';
update public.profiles set membership = 'trainer', access_approved = true where id = '${T}';
update public.profiles set membership = 'master_trainer', access_approved = true where id = '${M}';
update public.profiles set membership = 'enthusiast', access_approved = true where id = '${E}';
update public.profiles set membership = 'master_trainer', access_approved = false where id = '${U}';

set role authenticated;
select set_config('request.jwt.claim.sub', '${M}', false);
insert into public.saved_drills (name, unit, sort_order, data)
values ('Pro agility', 'imperial', 1, $json$${good}$json$::jsonb);
insert into public.saved_drills (name, unit, sort_order, data)
values ('Flying 10', 'imperial', 0, $json$${good}$json$::jsonb);

do $$
declare
  n int;
  first_name text;
begin
  select count(*) into n from public.saved_drills;
  if n <> 2 then
    raise exception 'master insert failed %', n;
  end if;
  if (select sort_order from public.saved_drills where name = 'Pro agility') <> 0 then
    raise exception 'first drill did not start at 0';
  end if;
  if (select sort_order from public.saved_drills where name = 'Flying 10') <> 1 then
    raise exception 'new drill was not placed at max + 1';
  end if;
  select name into first_name from public.saved_drills order by sort_order, created_at limit 1;
  if first_name is distinct from 'Pro agility' then
    raise exception 'sort order was %', first_name;
  end if;
  perform public.saved_drills_reorder(array[
    (select id from public.saved_drills where name = 'Flying 10'),
    (select id from public.saved_drills where name = 'Pro agility')
  ]);
  if (select sort_order from public.saved_drills where name = 'Flying 10') <> 0
     or (select sort_order from public.saved_drills where name = 'Pro agility') <> 1 then
    raise exception 'reorder did not write 0 and 1 together';
  end if;
  begin
    perform public.saved_drills_reorder(array[
      (select id from public.saved_drills where name = 'Flying 10')
    ]);
    raise exception 'partial reorder saved';
  exception when others then
    if SQLERRM like '%partial reorder saved%' then raise; end if;
    if SQLERRM not like '%That order could not be saved.%' then
      raise exception 'partial reorder error was %', SQLERRM;
    end if;
  end;
  if (select jsonb_array_length(data->'segments') from public.saved_drills where name = 'Pro agility') <> 3 then
    raise exception 'return segment was dropped';
  end if;
  if (select data->'segments'->2->>'from' from public.saved_drills where name = 'Pro agility') is distinct from '3' then
    raise exception '3 to 2 was not stored';
  end if;
  if (select data->'segments'->2->>'to' from public.saved_drills where name = 'Pro agility') is distinct from '2' then
    raise exception '3 to 2 target was not stored';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '${A}', false);
insert into public.saved_drills (name, unit, sort_order, data)
values ('Admin shuttle', 'metric', 0, $json$${edge}$json$::jsonb);

select set_config('request.jwt.claim.sub', '${T}', false);
do $$
begin
  if private.can_build_drills() then
    raise exception 'a trainer plan can build drills';
  end if;
  begin
    insert into public.saved_drills (name, unit, sort_order, data)
    values ('Trainer drill', 'imperial', 0, $json$${good}$json$::jsonb);
    raise exception 'trainer inserted a drill';
  exception when others then
    if SQLERRM like '%trainer inserted%' or SQLERRM like '%trainer plan can%' then raise; end if;
    if SQLERRM not like '%Speed drills are part of Master Trainer.%' then
      raise exception 'trainer insert error was %', SQLERRM;
    end if;
  end;
  begin
    perform public.saved_drills_reorder('{}'::uuid[]);
    raise exception 'trainer reordered';
  exception when others then
    if SQLERRM like '%trainer reordered%' then raise; end if;
    if SQLERRM not like '%Speed drills are part of Master Trainer.%' then
      raise exception 'trainer reorder error was %', SQLERRM;
    end if;
  end;
  if (select count(*) from public.saved_drills) <> 0 then
    raise exception 'a trainer can read a drill';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '${E}', false);
do $$
begin
  begin
    insert into public.saved_drills (name, unit, sort_order, data)
    values ('Fan drill', 'imperial', 0, $json$${good}$json$::jsonb);
    raise exception 'enthusiast inserted a drill';
  exception when others then
    if SQLERRM like '%enthusiast inserted%' then raise; end if;
  end;
  if (select count(*) from public.saved_drills) <> 0 then
    raise exception 'an enthusiast can read a drill';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '${U}', false);
do $$
begin
  begin
    insert into public.saved_drills (name, unit, sort_order, data)
    values ('Waiting', 'imperial', 0, $json$${good}$json$::jsonb);
    raise exception 'unapproved master inserted a drill';
  exception when others then
    if SQLERRM like '%unapproved master inserted%' then raise; end if;
    if SQLERRM not like '%waiting for approval%' and SQLERRM not like '%row-level security%' then
      raise exception 'unapproved insert error was %', SQLERRM;
    end if;
  end;
end $$;

select set_config('request.jwt.claim.sub', '${M}', false);
do $$
declare
  before_at timestamptz;
  created timestamptz;
  outside jsonb := jsonb_set($json$${good}$json$::jsonb, '{cones,0,x}', '0.5'::jsonb);
  same jsonb := jsonb_set($json$${good}$json$::jsonb, '{segments,0,to}', '1'::jsonb);
  meters jsonb := jsonb_set($json$${good}$json$::jsonb, '{segments,0,distanceUnit}', '"m"'::jsonb);
begin
  select updated_at, created_at into before_at, created
  from public.saved_drills where owner_id = '${M}' and name = 'Pro agility';
  perform pg_sleep(0.01);
  update public.saved_drills set sort_order = 2 where owner_id = '${M}' and name = 'Pro agility';
  if (select sort_order from public.saved_drills where name = 'Pro agility') <> 2 then
    raise exception 'owner could not reorder';
  end if;
  if (select updated_at from public.saved_drills where name = 'Pro agility') <= before_at then
    raise exception 'updated_at did not move';
  end if;
  if (select created_at from public.saved_drills where name = 'Pro agility') is distinct from created then
    raise exception 'created_at changed';
  end if;
  insert into public.saved_drills (name, unit, sort_order, data)
  values (
    'Turnaround',
    'imperial',
    8,
    jsonb_set($json$${good}$json$::jsonb, '{segments,2,side}', 'null'::jsonb)
  );
  if (select data->'segments'->2->>'angle' from public.saved_drills where name = 'Turnaround') is distinct from '180' then
    raise exception 'turnaround angle was not stored';
  end if;
  if (select data->'segments'->2->'side' from public.saved_drills where name = 'Turnaround') is distinct from 'null'::jsonb then
    raise exception 'a turnaround was required to pick a side';
  end if;
  begin
    update public.saved_drills set owner_id = '${T}' where owner_id = '${M}' and name = 'Pro agility';
    raise exception 'owner was reassigned';
  exception when others then
    if SQLERRM like '%owner was reassigned%' then raise; end if;
    if SQLERRM not like '%cannot be reassigned%' and SQLERRM not like '%row-level security%' then
      raise exception 'reassign error was %', SQLERRM;
    end if;
  end;
  begin
    insert into public.saved_drills (name, unit, sort_order, data)
    values ('Outside', 'imperial', 3, outside);
    raise exception 'outside cone saved';
  exception when others then
    if SQLERRM like '%outside cone saved%' then raise; end if;
    if SQLERRM not like '%inside the field%' then
      raise exception 'outside error was %', SQLERRM;
    end if;
  end;
  begin
    insert into public.saved_drills (name, unit, sort_order, data)
    values ('Loop', 'imperial', 4, same);
    raise exception 'same cone segment saved';
  exception when others then
    if SQLERRM like '%same cone segment saved%' then raise; end if;
    if SQLERRM not like '%two different cones%' then
      raise exception 'same cone error was %', SQLERRM;
    end if;
  end;
  begin
    insert into public.saved_drills (name, unit, sort_order, data)
    values ('Meters', 'imperial', 5, meters);
    raise exception 'metric unit on an imperial drill saved';
  exception when others then
    if SQLERRM like '%metric unit on an imperial%' then raise; end if;
    if SQLERRM not like '%yards or feet%' then
      raise exception 'unit mix error was %', SQLERRM;
    end if;
  end;
  begin
    insert into public.saved_drills (name, unit, sort_order, data)
    values ('No side', 'imperial', 9, jsonb_set($json$${good}$json$::jsonb, '{segments,1,side}', 'null'::jsonb));
    raise exception 'elbow without a side saved';
  exception when others then
    if SQLERRM like '%elbow without a side saved%' then raise; end if;
    if SQLERRM not like '%left or right%' then
      raise exception 'missing side error was %', SQLERRM;
    end if;
  end;
  begin
    insert into public.saved_drills (name, unit, sort_order, data)
    values ('Wide', 'imperial', 6, jsonb_set($json$${good}$json$::jsonb, '{segments,1,angle}', '181'::jsonb));
    raise exception 'wide angle saved';
  exception when others then
    if SQLERRM like '%wide angle saved%' then raise; end if;
    if SQLERRM not like '%0 to 180%' then
      raise exception 'angle error was %', SQLERRM;
    end if;
  end;
end $$;

delete from public.saved_drills where owner_id = '${M}' and name = 'Flying 10';
do $$
begin
  if (select count(*) from public.saved_drills where owner_id = '${M}' and name = 'Flying 10') <> 0 then
    raise exception 'owner could not delete';
  end if;
  if (select count(*) from public.saved_drills where owner_id = '${A}') <> 0 then
    raise exception 'master can see an admin drill';
  end if;
end $$;

reset role;
set role anon;
do $$
begin
  begin
    perform count(*) from public.saved_drills;
    raise exception 'anon read the table';
  exception when insufficient_privilege then
    null;
  end;
end $$;
`);

console.log('drills sql ok');
