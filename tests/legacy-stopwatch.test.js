// Legacy stopwatch data stays in storage and stays off the screen.
const assert = require('assert');
const M = require('../model.js');
const H = require('../history.js');
const D = require('../dashboard.js');

assert.deepStrictEqual(M.MODES, ['reps', 'intervals', 'timer', 'cardio']);

const squat = M.normalizeExercise(M.newExercise({
  name: 'Squat', sets: 2, weight: { unit: 'lb', value: 95 },
  mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 30 }
}));
const shuttle = M.normalizeExercise(M.newExercise({
  name: 'Shuttle', sets: 3, weight: { unit: 'bodyweight', value: null },
  mode: 'stopwatch', modeConfig: { lapsEnabled: true, lapCount: 4 }
}));
const w = M.newWorkout('Legacy');
w.items = [shuttle, squat];
M.linkSuperset(w, [shuttle.id, squat.id]);
const view = M.withoutStopwatch(w);
assert.deepStrictEqual(view.items.map(function (it) { return it.name; }), ['Squat']);
assert.strictEqual(view.items[0].groupId, null);
assert.strictEqual(w.items.length, 2);
assert.strictEqual(w.items[0].mode, 'stopwatch');
assert.strictEqual(w.items[0].groupId, w.items[1].groupId);
assert.strictEqual(M.buildPlayQueue(view).length, 2);

const ordered = M.newWorkout('Order');
const first = M.normalizeExercise(M.newExercise({ name: 'Squat', sets: 1, weight: { unit: 'lb', value: 45 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 20 } }));
const hidden = M.normalizeExercise(M.newExercise({ name: 'Shuttle', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'stopwatch', modeConfig: { lapsEnabled: false } }));
const second = M.normalizeExercise(M.newExercise({ name: 'Row', sets: 1, weight: { unit: 'lb', value: 30 }, mode: 'reps', modeConfig: { repsType: 'number', count: 10, restSec: 20 } }));
ordered.items = [first, hidden, second];
M.moveExercise(ordered, second.id, -1);
assert.deepStrictEqual(M.withoutStopwatch(ordered).items.map(function (it) { return it.name; }), ['Row', 'Squat']);
assert.ok(ordered.items.some(function (it) { return it.mode === 'stopwatch' && it.name === 'Shuttle'; }));
M.linkSuperset(ordered, [first.id, hidden.id]);
var shown = M.withoutStopwatch(ordered);
var shownBlock = M.blocks(shown).filter(function (b) { return b.groupId && b.items.some(function (it) { return it.id === first.id; }); })[0];
assert.strictEqual(shownBlock, undefined);

const sets = [
  {
    sessionId: 'mix', localDate: '2026-11-02', startedAt: 2, workoutName: 'Mixed',
    exerciseName: 'Squat', libraryExerciseId: '0101', mode: 'reps', setNumber: 1, status: 'completed',
    displayUnit: 'lb', actualReps: 8, actualWeightKg: 40
  },
  {
    sessionId: 'mix', localDate: '2026-11-02', startedAt: 2, workoutName: 'Mixed',
    exerciseName: 'Shuttle', stableKey: 'ex_shuttle', personalExerciseId: 'own-1', mode: 'stopwatch',
    setNumber: 2, status: 'completed', displayUnit: 'bodyweight', actualTotalSec: 12.5
  },
  {
    sessionId: 'only', localDate: '2026-11-01', startedAt: 1, workoutName: 'Agility',
    exerciseName: 'Shuttle', stableKey: 'ex_shuttle', personalExerciseId: 'own-1', mode: 'stopwatch',
    setNumber: 1, status: 'completed', displayUnit: 'bodyweight', actualTotalSec: 11
  }
];
assert.deepStrictEqual(H.list(sets).map(function (row) { return row.name; }), ['Squat']);
assert.deepStrictEqual(H.workouts(sets).map(function (row) { return row.id; }), ['mix']);
assert.strictEqual(H.workouts(sets)[0].sets, 1);
const opened = H.sessionDetail(sets, 'mix');
assert.deepStrictEqual(opened.exercises.map(function (ex) { return ex.name; }), ['Squat']);
assert.ok(H.sessionHtml(opened).indexOf('Shuttle') < 0);
const alone = H.sessionDetail(sets, 'only');
assert.deepStrictEqual(alone.exercises, []);
const aloneHtml = H.sessionHtml(alone);
assert.ok(aloneHtml.indexOf('hx-session') < 0);
assert.ok(aloneHtml.indexOf('id="history-empty"') >= 0);

const layout = D.editorHtml({ holds: [] }, ['plan', 'stopwatch', 'pass', 'holds'], { self: true });
assert.ok(layout.indexOf('id="dashboard-plan"') >= 0);
assert.ok(layout.indexOf('id="dashboard-holds"') >= 0);
assert.ok(layout.indexOf('id="dashboard-stopwatch"') < 0);
assert.ok(layout.indexOf('id="dashboard-pass"') < 0);
const frozen = D.snapshotHtml({
  asOf: '2026-11-16',
  trainerName: 'Coach',
  cards: [
    { type: 'plan', plan: { total: 1, hits: 1, pct: 100, rating: { label: 'Elite', color: '#0F766E' } } },
    { type: 'stopwatch', stopwatch: [{ name: 'Shuttle', value: '00:12.00', date: '2026-11-16', dateLabel: 'Nov 16' }] },
    { type: 'pass', pass: { passes: 1, total: 1, pct: 100 } }
  ]
});
assert.ok(frozen.indexOf('id="dashboard-plan"') >= 0);
assert.ok(frozen.indexOf('id="dashboard-stopwatch"') < 0);
assert.ok(frozen.indexOf('id="dashboard-pass"') < 0);
assert.ok(frozen.indexOf('Shuttle') < 0);
