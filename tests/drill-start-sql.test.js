// The start-side migration is a file only. It is not applied to the live database.
const fs = require('fs');
const path = require('path');
const assert = require('assert');

const root = path.join(__dirname, '..');
const file = path.join(root, 'supabase/migrations/20261206180000_drill_start_side.sql');
const sql = fs.readFileSync(file, 'utf8');
const previous = fs.readFileSync(path.join(root, 'supabase/migrations/20261204120000_saved_drills.sql'), 'utf8');

assert.ok(sql.indexOf('create or replace function public.drills_guard()') !== -1);
assert.ok(sql.indexOf("array['cones', 'segments', 'start']::text[]") !== -1);
assert.ok(sql.indexOf("array['cones', 'segments']::text[]") !== -1);
assert.ok(sql.indexOf("array['angle', 'distance', 'distanceUnit', 'event', 'from', 'side', 'to']::text[]") !== -1);
assert.ok(sql.indexOf("array['angle', 'distance', 'distanceUnit', 'event', 'from', 'move', 'side', 'to', 'turn']::text[]") !== -1);
assert.ok(sql.indexOf("Choose sprint, shuffle, or backpedal.") !== -1);
assert.ok(previous.indexOf("'move'") === -1);
assert.ok(sql.indexOf('jsonb_exists(new.data, \'start\')') !== -1);
assert.ok(sql.indexOf('Put the start on the left or right.') !== -1);
assert.ok(sql.indexOf('is distinct from \'left\'') !== -1);
assert.ok(sql.indexOf('is distinct from \'right\'') !== -1);
assert.ok(sql.indexOf('This file is not applied by the app.') !== -1);
assert.ok(previous.indexOf("array['cones', 'segments', 'start']") === -1);
assert.ok(previous.indexOf("array['cones', 'segments']::text[]") !== -1);

const css = fs.readFileSync(path.join(root, 'drills.css'), 'utf8');
const ui = fs.readFileSync(path.join(root, 'drills.js'), 'utf8');
assert.ok(!/purple|violet|#7c3aed|#8b5cf6|#a78bfa/i.test(css + ui));
console.log('drill start sql ok');
