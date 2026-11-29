// Biometrics history table and the extra invite_mine fields. Text only.
// Does not apply the migration.
const assert = require('assert');
const fs = require('fs');
const path = require('path');

const name = '20261129220000_biometrics_entries.sql';
const sql = fs.readFileSync(path.join(__dirname, '..', 'supabase', 'migrations', name), 'utf8');

[
  'create table if not exists public.biometrics_entries',
  'user_id uuid not null references public.profiles (id) on delete cascade',
  'saved_at timestamptz not null default now()',
  'saved_by uuid',
  'resting_hr integer',
  'resting_position text',
  'recovery_hr integer',
  'recovery_method text',
  'recovery_other text',
  'hrv integer',
  'hrv_unit text',
  'hrv_lfhf numeric',
  'vo2 integer',
  'vo2_unit text',
  'vo2_note text',
  'body_fat integer',
  'body_fat_method text',
  'lean_mass integer',
  'lean_unit text',
  'goal_mass integer',
  'goal_unit text',
  'goal_direction text',
  'goal_kind text',
  'waist numeric',
  'hip numeric',
  'girth_unit text',
  'systolic integer',
  'diastolic integer',
  'snapshot_weight numeric',
  'snapshot_weight_unit text',
  "resting_position in ('standing', 'seated', 'laying')",
  "recovery_method in ('ymca', 'other')",
  "hrv_unit in ('ms', 'pct')",
  "vo2_unit in ('ml', 'l')",
  "body_fat_method in ('skinfold', 'bia', 'hydrostatic')",
  "goal_direction in ('reduction', 'increase')",
  "goal_kind in ('fat', 'lean')",
  "girth_unit in ('in', 'cm')",
  "snapshot_weight_unit in ('lb', 'kg')",
  'enable row level security',
  'revoke all on public.biometrics_entries from public, anon, authenticated',
  'grant select, insert on public.biometrics_entries to authenticated',
  'create or replace function public.biometrics_can_write(p_client uuid)',
  'security definer',
  "set search_path = ''",
  'private.is_admin()',
  "p.membership in ('enthusiast', 'trainer', 'master_trainer')",
  'link.ended_at is null',
  'revoke all on function public.biometrics_can_write(uuid) from public, anon',
  'grant execute on function public.biometrics_can_write(uuid) to authenticated',
  'create policy biometrics_select',
  'for select',
  'user_id = (select auth.uid())',
  'public.client_info_trainer_can_read(user_id)',
  'create policy biometrics_insert',
  'for insert',
  'with check',
  'saved_by = (select auth.uid())',
  'public.biometrics_can_write(user_id)',
  'create or replace function public.invite_mine()',
  "'trainerId', link.trainer_id",
  "'trainerName', private.shown_name(trainer.display_name, 'Trainer')",
  "'avatarPath', trainer.avatar_path",
  "'verified'",
  "'membership', trainer.membership",
  "'service_type', trainer.service_type"
].forEach(function (bit) {
  assert.ok(sql.indexOf(bit) !== -1, bit);
});

assert.strictEqual(sql.indexOf('for update'), -1);
assert.strictEqual(sql.indexOf('for delete'), -1);
assert.strictEqual(sql.indexOf('grant update'), -1);
assert.strictEqual(sql.indexOf('grant delete'), -1);
assert.strictEqual(sql.indexOf('to anon'), -1);
assert.strictEqual(sql.indexOf('hub'), -1);
console.log('biometrics sql text ok');
