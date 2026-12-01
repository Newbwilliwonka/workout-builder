// Client-side data export: zip bytes, CSV safety, and tier filtering.
// node tests/download-data.test.js
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const root = path.join(__dirname, '..');
const api = require(path.join(root, 'download-data.js'));
const notes = require(path.join(root, 'delete-account.js'));

const USER = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const NOW = '2026-12-01T15:00:00.000Z';
const TRAINER_EMAIL = 'coach.secret@example.com';
const OTHER_EMAIL = 'other.client@example.com';
const MESSAGE = 'MESSAGE_THREAD_SECRET';
const HUB = 'HUB_POST_SECRET';
const TEMPLATE = 'FREE_TEMPLATE_SECRET';
const TEMPLATE_MOVE = 'TEMPLATE_EXERCISE_SECRET';
const OTHER_DAY = 'OTHER_CLIENT_PRIVATE_DAY';
const CIRCUIT_CLIENT = 'CIRCUIT_CLIENT_SECRET';

function textOf(buf) {
  const s = Buffer.from(buf).toString('utf8');
  return s.charCodeAt(0) === 0xFEFF ? s.slice(1) : s;
}
function unzip(bytes) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wb-export-'));
  const zipPath = path.join(dir, 'data.zip');
  fs.writeFileSync(zipPath, Buffer.from(bytes));
  execFileSync('unzip', ['-t', zipPath], { stdio: 'pipe' });
  const out = path.join(dir, 'out');
  fs.mkdirSync(out);
  execFileSync('unzip', ['-o', zipPath, '-d', out], { stdio: 'pipe' });
  const names = fs.readdirSync(out).sort();
  const files = {};
  names.forEach(function (name) {
    files[name] = fs.readFileSync(path.join(out, name));
  });
  return { names: names, files: files, dir: dir };
}
function crcOfLocal(zip, name) {
  const buf = Buffer.from(zip);
  let offset = 0;
  while (offset + 30 < buf.length) {
    const sig = buf.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const method = buf.readUInt16LE(offset + 8);
    const crc = buf.readUInt32LE(offset + 14);
    const size = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extra = buf.readUInt16LE(offset + 28);
    const fileName = buf.slice(offset + 30, offset + 30 + nameLen).toString('utf8');
    const data = buf.slice(offset + 30 + nameLen + extra, offset + 30 + nameLen + extra + size);
    if (fileName === name) {
      assert.strictEqual(method, 0, name + ' is stored uncompressed');
      assert.strictEqual(zlib.crc32(data) >>> 0, crc >>> 0, name + ' crc32');
      return data;
    }
    offset += 30 + nameLen + extra + size;
  }
  throw new Error('missing ' + name);
}

assert.strictEqual(zlib.crc32(Buffer.from('123456789')) >>> 0, 0xCBF43926);
assert.strictEqual(api.crc32(Buffer.from('123456789')), 0xCBF43926);

assert.strictEqual(api.csvCell(null), '');
assert.strictEqual(api.csvCell(135), '135');
assert.strictEqual(api.csvCell(-135), '-135');
assert.strictEqual(api.csvCell(-45.5), '-45.5');
assert.strictEqual(api.csvCell('=HYPERLINK("http://evil")'), '"\'=HYPERLINK(""http://evil"")"');
assert.strictEqual(api.csvCell('+1+2'), "'+1+2");
assert.strictEqual(api.csvCell('-2+3'), "'-2+3");
assert.strictEqual(api.csvCell('@SUM(A1)'), "'@SUM(A1)");
assert.strictEqual(api.csvCell('Smith, "A"'), '"Smith, ""A"""');
assert.strictEqual(api.csvCell('line\nbreak'), '"line\nbreak"');

assert.deepStrictEqual(api.included('free_client'), [
  'Profile & biometrics',
  'Workout history (completed sets, reps, weights, and times)',
  'Calendar schedule'
]);
assert.deepStrictEqual(api.included('enthusiast'), [
  'Profile & biometrics',
  'Workout history',
  'Calendar schedule',
  'Your workouts'
]);
assert.deepStrictEqual(api.included({ membership: 'trainer' }), api.included('enthusiast'));
assert.deepStrictEqual(api.included('master_trainer'), [
  'Profile & biometrics',
  'Workout history',
  'Calendar schedule',
  'Your workouts',
  'Group circuits'
]);
assert.strictEqual(api.sheetModel({ membership: 'free_client' }).note, api.FREE_NOTE);
assert.strictEqual(api.sheetModel({ membership: 'master_trainer' }).note, '');
assert.ok(api.sheetHtml({ membership: 'free_client' }).indexOf('Trainer-sent workout templates aren&#39;t included') !== -1);
assert.ok(api.sheetHtml({ membership: 'trainer' }).indexOf('id="download-free-note"') === -1);
assert.ok(notes.PERMANENT.indexOf('Use Download my data in Account settings first if you want a copy.') !== -1);
assert.ok(notes.PERMANENT.indexOf('isn\'t available yet') === -1);

const poison = {
  messages: [{ body: MESSAGE, email: OTHER_EMAIL }],
  hubPosts: [{ body: HUB, email: OTHER_EMAIL }],
  threads: [{ from: OTHER_EMAIL }]
};

function base(tier, extra) {
  return Object.assign({
    now: NOW,
    userId: USER,
    tier: tier,
    profile: {
      id: USER,
      email: 'me.private@example.com',
      display_name: '=HYPERLINK("http://evil")',
      membership: tier,
      bio: 'Smith, "A"\nlift',
      city: 'Hidden City',
      state: 'ZZ',
      service_type: tier === 'trainer' || tier === 'master_trainer' ? 'both' : null
    },
    clientInfo: {
      birthday: '2000-12-15',
      sex: 'female',
      height_cm: 172.7,
      weight_kg: 68.039,
      goals: ['Building strength and muscle'],
      goals_other: 'trail'
    },
    biometrics: [{
      saved_at: '2026-11-01T00:00:00.000Z',
      resting_hr: 52,
      resting_position: 'seated',
      recovery_hr: 90,
      hrv: 60,
      body_fat: 18,
      systolic: 118,
      diastolic: 76
    }],
    sessions: [{
      id: 'sess-1',
      client_id: USER,
      local_date: '2026-11-02',
      workout_id: 'wo-own',
      workout_name: 'Morning',
      origin: 'own',
      status: 'completed'
    }, {
      id: 'sess-other',
      client_id: OTHER,
      local_date: '2026-11-03',
      workout_name: OTHER_DAY,
      status: 'completed'
    }],
    sets: [{
      session_id: 'sess-1',
      client_id: USER,
      exercise_name: 'Completed Squat',
      mode: 'reps',
      set_number: 1,
      actual_reps: 8,
      actual_weight_kg: 61.235,
      display_unit: 'lb',
      removed: false
    }, {
      session_id: 'sess-1',
      client_id: USER,
      exercise_name: '@SUM(A1)',
      mode: 'stopwatch',
      set_number: 2,
      display_unit: 'bodyweight',
      actual_total_sec: 42.5,
      actual_laps: [{ n: 1, lapSec: 12.5, totalSec: 12.5 }, { n: 2, lapSec: 30, totalSec: 42.5 }],
      actual_events: [{ lap: 2, name: 'Cone', result: 'pass' }, { lap: 3, name: 'Finish', result: 'fail' }]
    }, {
      session_id: 'sess-other',
      client_id: OTHER,
      exercise_name: 'OTHER_CLIENT_SET',
      mode: 'reps',
      set_number: 1,
      actual_reps: 1
    }],
    schedule: [{
      owner_id: USER,
      local_id: 'day-1',
      workout_local_id: 'wo-own',
      workout_name: 'Morning',
      day: '2026-11-02',
      presence: 'trainer',
      starts_at: '09:00:00',
      ends_at: '10:00:00',
      items: [{ name: TEMPLATE_MOVE }]
    }, {
      owner_id: OTHER,
      local_id: 'day-other',
      workout_name: OTHER_DAY,
      day: '2026-11-04',
      presence: 'solo',
      items: [{ name: TEMPLATE_MOVE }]
    }, {
      owner_id: USER,
      local_id: 'day-2',
      workout_local_id: 'wo-later',
      workout_name: 'Future',
      day: '2026-12-20',
      presence: 'solo',
      starts_at: '18:30',
      ends_at: '19:00'
    }],
    workouts: [{
      localId: 'wo-own',
      name: 'Own Builder',
      items: [{ name: TEMPLATE, sets: 3, weight: { unit: 'lb', value: -135 }, mode: 'reps', modeConfig: { repsType: 'number', count: 5 }, notes: '+1+2' }]
    }],
    copies: [{
      id: 'copy-1',
      name: 'Sent Copy',
      sourceTrainerEmail: TRAINER_EMAIL,
      sourceTrainerId: OTHER,
      items: [{ name: 'Copied Move', mode: 'timer', sets: 2, modeConfig: { workSec: 40, restSec: 20 } }]
    }],
    circuits: [{
      id: 'cir-1',
      name: 'Saturday Class',
      data: {
        name: 'Saturday Class',
        stations: [{ id: 'st_a', name: 'Squat station', exercise: { name: 'Squat' } }],
        order: ['st_a'],
        clock: { workSec: 45, moveSec: 15, rounds: 8 },
        clients: [{ name: CIRCUIT_CLIENT, email: OTHER_EMAIL }]
      }
    }]
  }, poison, extra || {});
}

function packed(tier, extra) {
  const built = api.buildExport(base(tier, extra));
  const opened = unzip(built.zip);
  const blob = opened.names.map(function (name) { return textOf(opened.files[name]); }).join('\n');
  opened.names.forEach(function (name) {
    const data = crcOfLocal(built.zip, name);
    assert.strictEqual(textOf(data), textOf(opened.files[name]));
  });
  return { built: built, opened: opened, blob: blob };
}

const free = packed('free_client');
assert.strictEqual(free.built.filename, 'coach-trainer-app-data-2026-12-01.zip');
assert.deepStrictEqual(free.opened.names.sort(), [
  'calendar-schedule.csv',
  'coach-trainer-app-backup.json',
  'profile-and-biometrics.csv',
  'workout-history.csv'
].sort());
assert.ok(free.opened.names.indexOf('workouts.csv') === -1);
assert.ok(free.opened.names.indexOf('group-circuits.csv') === -1);
assert.ok(free.blob.indexOf('Completed Squat') !== -1);
assert.ok(free.blob.indexOf(TEMPLATE) === -1, 'free client zip has a workout template');
assert.ok(free.blob.indexOf(TEMPLATE_MOVE) === -1, 'free client zip has template exercises');
assert.ok(free.blob.indexOf('Sent Copy') === -1);
assert.ok(free.blob.indexOf('Saturday Class') === -1);
assert.ok(free.blob.indexOf(MESSAGE) === -1);
assert.ok(free.blob.indexOf(HUB) === -1);
assert.ok(free.blob.indexOf(OTHER_EMAIL) === -1);
assert.ok(free.blob.indexOf(TRAINER_EMAIL) === -1);
assert.ok(free.blob.indexOf('me.private@example.com') === -1);
assert.ok(free.blob.indexOf(OTHER_DAY) === -1);
assert.ok(free.blob.indexOf('OTHER_CLIENT_SET') === -1);
assert.ok(free.blob.indexOf('Hidden City') === -1);
assert.ok(free.blob.indexOf(OTHER) === -1);
const freeJson = JSON.parse(textOf(free.opened.files['coach-trainer-app-backup.json']));
assert.strictEqual(freeJson.tier, 'free_client');
assert.strictEqual(freeJson.exportDate, '2026-12-01');
assert.strictEqual(freeJson.workouts, undefined);
assert.strictEqual(freeJson.groupCircuits, undefined);
assert.strictEqual(freeJson.profile.age, 25);
assert.strictEqual(freeJson.profile.sex, 'Female');
assert.strictEqual(freeJson.profile.heightCm, 172.7);
assert.strictEqual(freeJson.profile.weightLb, 150);
assert.strictEqual(freeJson.profile.service, '');
assert.ok(freeJson.workoutHistory.some(function (row) { return row.exercise_name === 'Completed Squat' && row.reps === 8; }));
assert.ok(freeJson.calendar.some(function (row) { return row.workout_name === 'Morning' && row.status === 'Completed' && row.presence === 'Trainer present'; }));
assert.ok(freeJson.calendar.some(function (row) { return row.workout_name === 'Future' && row.status === 'Scheduled' && row.presence === 'Solo'; }));
assert.ok(!freeJson.calendar.some(function (row) { return row.items; }));
const freeProfile = textOf(free.opened.files['profile-and-biometrics.csv']);
assert.ok(freeProfile.indexOf("\"'=HYPERLINK(\"\"http://evil\"\")\"") !== -1);
assert.ok(freeProfile.indexOf('"Smith, ""A""') !== -1);
const freeHistory = textOf(free.opened.files['workout-history.csv']);
assert.ok(freeHistory.indexOf("'@SUM(A1)") !== -1);
assert.ok(freeHistory.indexOf('135') !== -1);
assert.ok(freeHistory.indexOf('12.5s') !== -1);
assert.ok(freeHistory.indexOf('lap 2 Cone: pass') !== -1);
assert.ok(freeHistory.indexOf('lap 3 Finish: fail') !== -1);
const squatLine = freeHistory.split('\r\n').filter(function (line) { return line.indexOf('Completed Squat') !== -1; })[0];
assert.ok(squatLine.indexOf("'") === -1, 'numeric weight was formula-prefixed: ' + squatLine);

const enthusiast = packed('enthusiast', {
  profile: {
    id: USER,
    email: 'me.private@example.com',
    display_name: 'Ada',
    membership: 'enthusiast',
    bio: 'lifting'
  }
});
assert.ok(enthusiast.opened.names.indexOf('workouts.csv') !== -1);
assert.ok(enthusiast.opened.names.indexOf('group-circuits.csv') === -1);
assert.ok(enthusiast.blob.indexOf('Own Builder') !== -1);
assert.ok(enthusiast.blob.indexOf('Sent Copy') !== -1);
assert.ok(enthusiast.blob.indexOf('Copied Move') !== -1);
assert.ok(enthusiast.blob.indexOf('Saturday Class') === -1);
assert.ok(enthusiast.blob.indexOf(TRAINER_EMAIL) === -1);
assert.ok(enthusiast.blob.indexOf(OTHER) === -1);
assert.ok(enthusiast.blob.indexOf(MESSAGE) === -1);
assert.ok(enthusiast.blob.indexOf(HUB) === -1);
const enthusiastWorkouts = textOf(enthusiast.opened.files['workouts.csv']);
const formulaLine = enthusiastWorkouts.split('\r\n').filter(function (line) { return line.indexOf(TEMPLATE) !== -1; })[0];
assert.ok(formulaLine.indexOf(',-135,') !== -1, 'negative weight stayed numeric: ' + formulaLine);
assert.ok(formulaLine.indexOf("'+1+2") !== -1);
const enthusiastJson = JSON.parse(textOf(enthusiast.opened.files['coach-trainer-app-backup.json']));
assert.ok(enthusiastJson.workouts.some(function (row) { return row.name === 'Sent Copy' && row.source === 'copy'; }));
assert.strictEqual(enthusiastJson.groupCircuits, undefined);
assert.ok(!JSON.stringify(enthusiastJson).includes(TRAINER_EMAIL));

const trainer = packed('trainer', {
  places: [{ latitude: 41.878113, longitude: -87.629799, city: 'Chicago', region: 'IL' }],
  profile: {
    id: USER,
    email: 'me.private@example.com',
    display_name: 'Coach',
    membership: 'trainer',
    bio: 'strength',
    service_type: 'both',
    city: 'Hidden City',
    state: 'ZZ'
  }
});
assert.ok(trainer.opened.names.indexOf('workouts.csv') !== -1);
assert.ok(trainer.opened.names.indexOf('group-circuits.csv') === -1);
assert.ok(trainer.blob.indexOf('Own Builder') !== -1);
assert.ok(trainer.blob.indexOf('Sent Copy') === -1, 'trainer export included a received copy');
assert.ok(trainer.blob.indexOf('Saturday Class') === -1);
assert.ok(trainer.blob.indexOf('Chicago') !== -1);
assert.ok(trainer.blob.indexOf('IL') !== -1);
assert.ok(trainer.blob.indexOf('In Person and Online') !== -1);
assert.ok(trainer.blob.indexOf('41.878113') === -1);
assert.ok(trainer.blob.indexOf('-87.629799') === -1);
assert.ok(trainer.blob.indexOf('Hidden City') === -1);
assert.ok(trainer.blob.indexOf(TRAINER_EMAIL) === -1);
assert.ok(trainer.blob.indexOf(MESSAGE) === -1);

const master = packed('master_trainer', {
  places: [{ city: 'Austin', region: 'TX' }],
  sessions: base('master_trainer').sessions.concat([{
    id: 'sess-cir',
    client_id: USER,
    local_date: '2026-11-05',
    workout_name: 'Saturday Class',
    origin: 'circuit',
    status: 'completed'
  }]),
  sets: base('master_trainer').sets.concat([{
    session_id: 'sess-cir',
    client_id: USER,
    exercise_name: 'Squat station',
    mode: 'timer',
    set_number: 1,
    display_unit: 'bodyweight',
    actual_work_sec: 45,
    actual_rest_sec: 15
  }])
});
assert.ok(master.opened.names.indexOf('group-circuits.csv') !== -1);
assert.ok(master.opened.names.indexOf('workouts.csv') !== -1);
assert.ok(master.blob.indexOf('Saturday Class') !== -1);
assert.ok(master.blob.indexOf('Squat station') !== -1);
assert.ok(master.blob.indexOf(CIRCUIT_CLIENT) === -1);
assert.ok(master.blob.indexOf(OTHER_EMAIL) === -1);
assert.ok(master.blob.indexOf(MESSAGE) === -1);
assert.ok(master.blob.indexOf(HUB) === -1);
const circuitCsv = textOf(master.opened.files['group-circuits.csv']);
assert.ok(circuitCsv.indexOf('45') !== -1 && circuitCsv.indexOf('15') !== -1 && circuitCsv.indexOf('8') !== -1);
const masterJson = JSON.parse(textOf(master.opened.files['coach-trainer-app-backup.json']));
assert.strictEqual(masterJson.tier, 'master_trainer');
assert.strictEqual(masterJson.groupCircuits[0].workSec, 45);
assert.strictEqual(masterJson.groupCircuits[0].moveSec, 15);
assert.strictEqual(masterJson.groupCircuits[0].rounds, 8);
assert.ok(!masterJson.groupCircuits[0].clients);
assert.strictEqual(masterJson.profile.publicCity, 'Austin');
assert.strictEqual(masterJson.profile.publicState, 'TX');
const stationLine = textOf(master.opened.files['workout-history.csv']).split('\r\n').filter(function (line) {
  return line.indexOf('Squat station') !== -1;
})[0];
assert.ok(/,45(?:,|$)/.test(stationLine), 'station time missing: ' + stationLine);

const localOnly = api.buildExport({
  now: NOW,
  userId: USER,
  tier: 'enthusiast',
  profile: { display_name: 'Local', membership: 'enthusiast' },
  localSessions: [{
    id: 'local-1',
    workoutId: 'wo-local',
    workoutName: 'Garage',
    endedAt: '2026-10-01T18:00:00.000Z',
    results: [{
      name: 'Row',
      set: 1,
      mode: 'stopwatch',
      unit: 'lb',
      weight: -40,
      logged: true,
      laps: [{ lapMs: 1500, totalMs: 1500 }],
      eventResults: { 1: 'fail' },
      durationMs: 1500
    }]
  }],
  localPrograms: [{
    id: 'p1',
    ownerId: USER,
    workoutId: 'wo-miss',
    workoutName: 'Unscheduled? No',
    date: '2026-10-02',
    start: '07:00',
    end: '08:00',
    presence: 'solo'
  }]
});
const localZip = unzip(localOnly.zip);
const localHistory = textOf(localZip.files['workout-history.csv']);
assert.ok(localHistory.indexOf('Garage') !== -1);
assert.ok(localHistory.indexOf(',-40,') !== -1);
assert.ok(localHistory.indexOf('1.5s') !== -1);
assert.ok(localHistory.indexOf('lap 1: fail') !== -1);
const localCal = textOf(localZip.files['calendar-schedule.csv']);
assert.ok(localCal.indexOf('Unscheduled') !== -1);
assert.ok(localCal.indexOf('Garage') !== -1);

// Thin mySchedule rows have no workout name or clock. Local programs fill both,
// and another person's calendar stays out of the file.
const thinCalendar = api.buildExport({
  now: NOW,
  userId: USER,
  tier: 'enthusiast',
  profile: { display_name: 'Ada', membership: 'enthusiast' },
  schedule: [{
    id: 'uuid-thin',
    local_id: 'day-thin',
    owner_id: USER,
    workout_local_id: 'wo-1',
    day: '2026-11-02',
    presence: 'solo',
    updated_at: '2026-12-01T12:00:00.000Z',
    items: [{ name: 'TEMPLATE_EXERCISE_SECRET' }]
  }, {
    id: 'uuid-other',
    local_id: 'day-other',
    owner_id: OTHER,
    workout_local_id: 'wo-other',
    day: '2026-11-04',
    presence: 'solo',
    updated_at: '2026-12-01T12:00:00.000Z',
    workout_name: 'OTHER_CALENDAR_SECRET'
  }],
  localPrograms: [{
    id: 'day-thin',
    ownerId: USER,
    workoutId: 'wo-1',
    workoutName: 'Dawn Run',
    date: '2026-11-02',
    start: '06:15',
    end: '07:00',
    presence: 'solo',
    updatedAt: Date.parse('2026-11-01T12:00:00.000Z')
  }, {
    id: 'day-secret',
    ownerId: OTHER,
    workoutId: 'wo-secret',
    workoutName: 'OTHER_LOCAL_CALENDAR',
    date: '2026-11-05',
    start: '01:00',
    end: '02:00',
    updatedAt: Date.parse('2026-12-01T12:00:00.000Z')
  }]
});
const thinCal = textOf(unzip(thinCalendar.zip).files['calendar-schedule.csv']);
const thinJson = thinCalendar.data.calendar;
assert.ok(thinCal.indexOf('Dawn Run') !== -1, thinCal);
assert.ok(thinCal.indexOf('06:15') !== -1 && thinCal.indexOf('07:00') !== -1, thinCal);
assert.ok(thinJson.some(function (row) {
  return row.workout_name === 'Dawn Run' && row.start_time === '06:15' && row.end_time === '07:00';
}));
assert.ok(thinCal.indexOf('OTHER_CALENDAR_SECRET') === -1);
assert.ok(thinCal.indexOf('OTHER_LOCAL_CALENDAR') === -1);
assert.ok(thinCal.indexOf('TEMPLATE_EXERCISE_SECRET') === -1);
assert.ok(JSON.stringify(thinCalendar.data).indexOf('TEMPLATE_EXERCISE_SECRET') === -1);
assert.ok(JSON.stringify(thinCalendar.data).indexOf('OTHER_CALENDAR_SECRET') === -1);

// Full program_entries columns win over an older device copy.
const fullCalendar = api.buildExport({
  now: NOW,
  userId: USER,
  tier: 'trainer',
  profile: { display_name: 'Coach', membership: 'trainer' },
  schedule: [{
    local_id: 'day-full',
    owner_id: USER,
    workout_local_id: 'wo-2',
    workout_name: 'Track Session',
    day: '2026-11-03',
    starts_at: '18:00:00',
    ends_at: '19:15:00',
    presence: 'trainer',
    updated_at: '2026-12-01T12:00:00.000Z'
  }],
  localPrograms: [{
    id: 'day-full',
    ownerId: USER,
    workoutId: 'wo-2',
    workoutName: 'Stale Name',
    date: '2026-11-03',
    start: '05:00',
    end: '05:30',
    presence: 'solo',
    updatedAt: Date.parse('2026-10-01T12:00:00.000Z')
  }]
});
const fullRow = fullCalendar.data.calendar.filter(function (row) { return row.workout_name === 'Track Session'; })[0];
assert.ok(fullRow, JSON.stringify(fullCalendar.data.calendar));
assert.strictEqual(fullRow.start_time, '18:00');
assert.strictEqual(fullRow.end_time, '19:15');
assert.strictEqual(fullRow.presence, 'Trainer present');
assert.ok(JSON.stringify(fullCalendar.data).indexOf('Stale Name') === -1);

function authOf(map) {
  const calls = [];
  function record(name, value) {
    return function () {
      calls.push(name);
      if (value instanceof Error) return Promise.reject(value);
      return Promise.resolve(value);
    };
  }
  return {
    calls: calls,
    session: record('session', { user: { id: USER, email: 'me.private@example.com' } }),
    profile: record('profile', map.profile),
    clientInfo: record('clientInfo', map.info == null ? null : map.info),
    biometrics: record('biometrics', map.bio == null ? null : map.bio),
    myHistory: record('myHistory', map.history),
    mySchedule: record('mySchedule', map.schedule),
    accountPull: record('accountPull', map.workouts),
    workoutCopies: record('workoutCopies', map.copies),
    circuits: record('circuits', map.circuits),
    myServiceLocations: record('places', map.places || [])
  };
}

(async function () {
  const freeAuth = authOf({
    profile: { id: USER, email: 'me.private@example.com', membership: 'free_client', display_name: 'Free' },
    history: { sessions: [], sets: [] },
    schedule: { entries: [] },
    workouts: [{ name: TEMPLATE, items: [] }]
  });
  freeAuth.accountPull = function () { throw new Error('free client must not pull workouts'); };
  freeAuth.workoutCopies = function () { throw new Error('free client must not pull copies'); };
  freeAuth.circuits = function () { throw new Error('free client must not pull circuits'); };
  const freeBundle = await api.collect({
    auth: freeAuth,
    now: NOW,
    local: function () {
      return {
        sessions: [{ workoutName: 'Device Log', endedAt: '2026-09-01T12:00:00.000Z', results: [{ name: 'Pushup', set: 1, mode: 'reps', reps: 10, logged: true }] }],
        programs: [],
        workouts: [{ name: TEMPLATE, items: [{ name: TEMPLATE_MOVE }] }]
      };
    }
  });
  const freeOpened = unzip(freeBundle.zip);
  const freeBlob = freeOpened.names.map(function (name) { return textOf(freeOpened.files[name]); }).join('\n');
  assert.ok(freeOpened.names.indexOf('workouts.csv') === -1);
  assert.ok(freeBlob.indexOf('Device Log') !== -1);
  assert.ok(freeBlob.indexOf('Pushup') !== -1);
  assert.ok(freeBlob.indexOf(TEMPLATE) === -1);
  assert.ok(freeBlob.indexOf(TEMPLATE_MOVE) === -1);
  assert.ok(freeBlob.indexOf('me.private@example.com') === -1);

  const enthAuth = authOf({
    profile: { id: USER, membership: 'enthusiast', display_name: 'Ada' },
    history: { error: true, unavailable: true, sessions: [], sets: [] },
    schedule: { entries: [] },
    workouts: [],
    copies: [{ name: 'From Coach', sourceTrainerEmail: TRAINER_EMAIL, items: [{ name: 'Curl' }] }]
  });
  const enthBundle = await api.collect({
    auth: enthAuth,
    now: NOW,
    local: function () {
      return {
        workouts: [{ id: 'local-wo', name: 'Device Workout', items: [{ name: 'Lunge', sets: 1 }] }],
        sessions: [],
        programs: [{ ownerId: USER, workoutId: 'x', workoutName: 'Local Day', date: '2026-08-01', presence: 'solo' }]
      };
    }
  });
  const enthText = JSON.parse(textOf(unzip(enthBundle.zip).files['coach-trainer-app-backup.json']));
  assert.ok(enthText.workouts.some(function (row) { return row.name === 'Device Workout' && row.source === 'own'; }));
  assert.ok(enthText.workouts.some(function (row) { return row.name === 'From Coach' && row.source === 'copy'; }));
  assert.ok(JSON.stringify(enthText).indexOf(TRAINER_EMAIL) === -1);
  assert.ok(enthText.calendar.some(function (row) { return row.workout_name === 'Local Day'; }));
  assert.strictEqual(enthText.groupCircuits, undefined);

  const failAuth = authOf({
    profile: { id: USER, membership: 'trainer', display_name: 'Coach' },
    history: { error: true, sessions: [], sets: [] },
    schedule: { entries: [] },
    workouts: []
  });
  await assert.rejects(api.collect({ auth: failAuth, now: NOW, local: function () { return {}; } }), function (err) {
    return err && err.message === api.LOAD_ERROR;
  });

  const deviceOnly = authOf({
    profile: { id: USER, membership: 'enthusiast', display_name: 'Ada' },
    history: { sessions: [], sets: [] },
    schedule: { entries: [] },
    workouts: [],
    copies: []
  });
  const missingWorkouts = new Error('Workouts stay on this device until the account workout SQL is applied.');
  missingWorkouts.missing = true;
  deviceOnly.accountPull = function () { return Promise.reject(missingWorkouts); };
  const deviceBundle = await api.collect({
    auth: deviceOnly,
    now: NOW,
    local: function () {
      return { workouts: [{ id: 'local-only', name: 'Phone Workout', items: [{ name: 'Pushup', sets: 2 }] }], sessions: [], programs: [] };
    }
  });
  const deviceJson = JSON.parse(deviceBundle.files.filter(function (file) { return file.name === 'coach-trainer-app-backup.json'; })[0].text);
  assert.ok(deviceJson.workouts.some(function (row) { return row.name === 'Phone Workout'; }));

  const missing = authOf({
    profile: { id: USER, membership: 'master_trainer', display_name: 'Master', service_type: 'online' },
    history: { sessions: [], sets: [] },
    schedule: { entries: [] },
    workouts: [],
    circuits: []
  });
  missing.circuits = function () { return Promise.reject(new Error('schema cache: circuits does not exist')); };
  const masterBundle = await api.collect({
    auth: missing,
    now: NOW,
    local: function () { return { workouts: [], sessions: [], programs: [] }; }
  });
  assert.ok(masterBundle.files.some(function (file) { return file.name === 'group-circuits.csv'; }));
  assert.ok(masterBundle.files.some(function (file) { return file.name === 'workouts.csv'; }));
  const masterBackup = JSON.parse(masterBundle.files.filter(function (file) { return file.name === 'coach-trainer-app-backup.json'; })[0].text);
  assert.deepStrictEqual(masterBackup.groupCircuits, []);
  assert.strictEqual(masterBackup.profile.service, 'Online');

  const fullAuth = authOf({
    profile: { id: USER, membership: 'enthusiast', display_name: 'Ada' },
    history: { sessions: [], sets: [] },
    schedule: { entries: [{
      local_id: 'day-decoy',
      owner_id: USER,
      workout_local_id: 'wo-decoy',
      day: '2026-11-02',
      presence: 'solo',
      updated_at: '2026-12-01T12:00:00.000Z'
    }] },
    workouts: [],
    copies: []
  });
  fullAuth.programEntries = function (id) {
    fullAuth.calls.push('programEntries:' + id);
    return Promise.resolve([{
      local_id: 'day-full',
      owner_id: USER,
      workout_local_id: 'wo-2',
      workout_name: 'Track Session',
      day: '2026-11-03',
      starts_at: '18:00:00',
      ends_at: '19:15:00',
      presence: 'solo',
      updated_at: '2026-12-01T12:00:00.000Z',
      items: [{ name: 'TEMPLATE_EXERCISE_SECRET' }]
    }, {
      local_id: 'day-other',
      owner_id: OTHER,
      workout_name: 'OTHER_CALENDAR_SECRET',
      day: '2026-11-04',
      presence: 'solo',
      updated_at: '2026-12-01T12:00:00.000Z'
    }]);
  };
  const fullBundle = await api.collect({
    auth: fullAuth,
    now: NOW,
    local: function () { return { workouts: [], sessions: [], programs: [] }; }
  });
  assert.ok(fullAuth.calls.indexOf('programEntries:' + USER) !== -1);
  assert.ok(fullAuth.calls.indexOf('mySchedule') === -1);
  const fullText = JSON.stringify(fullBundle.data);
  assert.ok(fullBundle.data.calendar.some(function (row) {
    return row.workout_name === 'Track Session' && row.start_time === '18:00' && row.end_time === '19:15';
  }));
  assert.ok(fullText.indexOf('OTHER_CALENDAR_SECRET') === -1);
  assert.ok(fullText.indexOf('TEMPLATE_EXERCISE_SECRET') === -1);
  assert.ok(fullText.indexOf(OTHER) === -1);

  const thinAuth = authOf({
    profile: { id: USER, membership: 'free_client', display_name: 'Free' },
    history: { sessions: [], sets: [] },
    schedule: { entries: [{
      local_id: 'day-thin',
      owner_id: USER,
      workout_local_id: 'wo-1',
      day: '2026-11-02',
      presence: 'trainer',
      updated_at: '2026-12-01T12:00:00.000Z'
    }] }
  });
  thinAuth.programEntries = function () {
    return Promise.reject(new Error('The calendar is not on the server yet. Apply the programs SQL in the Supabase SQL editor.'));
  };
  const thinBundle = await api.collect({
    auth: thinAuth,
    now: NOW,
    local: function () {
      return {
        workouts: [{ name: 'FREE_TEMPLATE_SECRET', items: [] }],
        sessions: [],
        programs: [{
          id: 'day-thin',
          ownerId: USER,
          workoutId: 'wo-1',
          workoutName: 'Dawn Run',
          date: '2026-11-02',
          start: '06:15',
          end: '07:00',
          presence: 'trainer',
          updatedAt: Date.parse('2026-11-01T12:00:00.000Z'),
          items: [{ name: 'TEMPLATE_EXERCISE_SECRET' }]
        }, {
          id: 'hidden',
          ownerId: OTHER,
          workoutName: 'OTHER_LOCAL_CALENDAR',
          date: '2026-11-08',
          start: '03:00',
          end: '04:00'
        }]
      };
    }
  });
  assert.ok(thinBundle.data.calendar.some(function (row) {
    return row.workout_name === 'Dawn Run' && row.start_time === '06:15' && row.end_time === '07:00' && row.presence === 'Trainer present';
  }));
  const thinText = JSON.stringify(thinBundle.data) + thinBundle.files.map(function (file) { return file.text; }).join('\n');
  assert.ok(thinText.indexOf('OTHER_LOCAL_CALENDAR') === -1);
  assert.ok(thinText.indexOf('TEMPLATE_EXERCISE_SECRET') === -1);
  assert.ok(thinText.indexOf('FREE_TEMPLATE_SECRET') === -1);

  // PostgREST stops a bare select at 1000 rows. programEntries must page so the
  // 1001st calendar row is not treated as a server deletion.
  const authSrc = fs.readFileSync(path.join(root, 'auth.js'), 'utf8');
  const programFn = authSrc.slice(authSrc.indexOf('programEntries: function'), authSrc.indexOf('programEntriesFor:'));
  assert.ok(programFn.indexOf('pagedRows') !== -1, 'programEntries pages past 1000 rows');
  assert.ok(programFn.indexOf('workout_name') !== -1);
  assert.ok(programFn.indexOf('starts_at') !== -1);
  global.WBHistory = require(path.join(root, 'history.js'));
  const pages = [];
  const scheduleRows = [];
  for (let n = 1; n <= 1001; n++) {
    const id = String(n).padStart(5, '0');
    scheduleRows.push({
      id: id,
      local_id: 'day-' + n,
      owner_id: USER,
      workout_local_id: 'wo',
      workout_name: 'Page Row ' + n,
      day: '2026-01-01',
      presence: 'solo',
      starts_at: '09:00:00',
      ends_at: '10:00:00',
      updated_at: '2026-12-01T00:00:00.000Z',
      items: []
    });
  }
  function pageQuery() {
    const state = { cols: '', owner: '', limit: 0, after: '' };
    const q = {
      select: function (cols) { state.cols = cols; return q; },
      eq: function (col, val) { if (col === 'owner_id') state.owner = val; return q; },
      order: function () { return q; },
      limit: function (n) { state.limit = n; return q; },
      gt: function (col, val) { if (col === 'id') state.after = val; return q; },
      then: function (resolve, reject) {
        pages.push({ cols: state.cols, owner: state.owner, limit: state.limit, after: state.after });
        let list = scheduleRows.filter(function (row) { return !state.after || row.id > state.after; });
        if (state.limit) list = list.slice(0, state.limit);
        return Promise.resolve({ data: list, error: null }).then(resolve, reject);
      }
    };
    return q;
  }
  global.__wbTestDb = { from: function () { return pageQuery(); } };
  require(path.join(root, 'auth.js'));
  const fetched = await global.WBAuth.programEntries(USER);
  assert.strictEqual(fetched.length, 1001);
  assert.strictEqual(pages.length, 2, 'expected a second page after 1000 rows');
  assert.strictEqual(pages[0].limit, 1000);
  assert.strictEqual(pages[0].after, '');
  assert.strictEqual(pages[0].owner, USER);
  assert.ok(pages[0].cols.indexOf('workout_name') !== -1);
  assert.ok(pages[0].cols.indexOf('starts_at') !== -1);
  assert.strictEqual(pages[1].after, '01000');
  assert.strictEqual(pages[1].owner, USER);
  assert.strictEqual(fetched[1000].workout_name, 'Page Row 1001');
  const pagedAuth = {
    session: function () { return Promise.resolve({ user: { id: USER, email: 'me.private@example.com' } }); },
    profile: function () { return Promise.resolve({ id: USER, membership: 'enthusiast', display_name: 'Ada' }); },
    clientInfo: function () { return Promise.resolve(null); },
    biometrics: function () { return Promise.resolve(null); },
    myHistory: function () { return Promise.resolve({ sessions: [], sets: [] }); },
    accountPull: function () { return Promise.resolve([]); },
    workoutCopies: function () { return Promise.resolve([]); },
    programEntries: function (id) { return global.WBAuth.programEntries(id); }
  };
  const pagedBundle = await api.collect({
    auth: pagedAuth,
    now: NOW,
    local: function () {
      return {
        workouts: [],
        sessions: [],
        programs: [{
          id: 'day-1001',
          ownerId: USER,
          workoutId: 'wo',
          workoutName: 'Local Copy Of Last Page',
          date: '2026-01-01',
          synced: true,
          updatedAt: Date.parse('2026-11-01T00:00:00.000Z')
        }, {
          id: 'gone',
          ownerId: USER,
          workoutName: 'DROPPED_SYNCED_ROW',
          date: '2026-02-02',
          synced: true,
          pending: false,
          updatedAt: 1
        }]
      };
    }
  });
  assert.strictEqual(pagedBundle.data.calendar.length, 1001);
  assert.ok(pagedBundle.data.calendar.some(function (row) {
    return row.workout_name === 'Page Row 1001' && row.start_time === '09:00' && row.end_time === '10:00';
  }));
  assert.ok(JSON.stringify(pagedBundle.data).indexOf('DROPPED_SYNCED_ROW') === -1);
  delete global.__wbTestDb;
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
