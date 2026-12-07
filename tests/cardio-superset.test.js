// Cardio cannot join a superset. node tests/cardio-superset.test.js [url]
const assert = require('assert');
const M = require('../model.js');
const pp = require('puppeteer-core');

const NOTE = 'Cardio is not available in supersets right now';
const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const mk = o => M.normalizeExercise(M.newExercise(o));

(function model() {
  const w = M.newWorkout('Mix');
  const squat = mk({ name: 'Squat', sets: 2, weight: { unit: 'lb', value: 95 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 30 } });
  const bike = mk({ name: 'Bike', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'cardio', modeConfig: { timeSec: 600, pace: null, paceUnit: 'mph', level: null, levelKind: 'incline', rpe: null } });
  w.items = [squat, bike];
  assert.throws(() => M.linkSuperset(w, [squat.id, bike.id]), new RegExp(NOTE.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
  assert.strictEqual(squat.groupId, null);
  assert.strictEqual(bike.groupId, null);
  const pair = M.newWorkout('Reps');
  const a = mk({ name: 'Curl', sets: 1, weight: { unit: 'lb', value: 20 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 0 } });
  const b = mk({ name: 'Press', sets: 1, weight: { unit: 'lb', value: 30 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 20 } });
  pair.items = [a, b];
  M.linkSuperset(pair, [a.id, b.id]);
  assert.ok(a.groupId && a.groupId === b.groupId);
})();

(async () => {
  const curl = mk({ name: 'Curl', sets: 2, weight: { unit: 'lb', value: 20 }, mode: 'reps', modeConfig: { repsType: 'number', count: 10, restSec: 20 } });
  const press = mk({ name: 'Press', sets: 2, weight: { unit: 'lb', value: 30 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 20 } });
  const easy = mk({ name: 'Easy run', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'cardio', modeConfig: { timeSec: 600, pace: 6, paceUnit: 'mph', level: null, levelKind: 'incline', rpe: null } });
  const list = M.newWorkout('Builder');
  list.items = [curl, press, easy];
  M.linkSuperset(list, [curl.id, press.id]);
  const data = M.emptyData();
  data.workouts.push(list);

  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--hide-scrollbars'] });
  const p = await b.newPage();
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await require('./allow.js')(p);
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', d => d.accept());
  const wait = ms => new Promise(r => setTimeout(r, ms));
  await p.goto(URL);
  await p.evaluate((k, v) => localStorage.setItem(k, v), M.STORAGE_KEY, JSON.stringify(data));
  await p.goto(URL + '#/w/' + list.id);
  await p.reload();
  await p.waitForSelector('[data-a=edit]');
  const listUi = await p.evaluate(() => {
    function card(name) {
      return [...document.querySelectorAll('.card')].find(el => el.querySelector('.name') && el.querySelector('.name').textContent === name);
    }
    return {
      note: document.body.innerText.indexOf('Cardio is not available in supersets right now') >= 0,
      curlBox: !!card('Curl').querySelector('[data-sel]'),
      runBox: !!card('Easy run').querySelector('[data-sel]')
    };
  });
  assert.strictEqual(listUi.note, false);
  assert.strictEqual(listUi.curlBox, true);
  assert.strictEqual(listUi.runBox, false);
  await p.evaluate(() => {
    const card = [...document.querySelectorAll('.card')].find(el => el.querySelector('.name') && el.querySelector('.name').textContent === 'Curl');
    card.querySelector('[data-a=edit]').click();
  });
  await p.waitForSelector('[data-seg=mode][data-v=reps]');
  const inGroup = await p.evaluate(() => ({
    cardio: !!document.querySelector('[data-seg=mode][data-v=cardio]'),
    repsOn: document.querySelector('[data-seg=mode][data-v=reps]').classList.contains('on'),
    note: document.body.innerText.indexOf('Cardio is not available in supersets right now') >= 0
  }));
  assert.strictEqual(inGroup.cardio, false);
  assert.strictEqual(inGroup.repsOn, true);
  assert.strictEqual(inGroup.note, false);
  await p.click('[data-a=cancel]');
  await p.waitForSelector('[data-a=edit]');
  await p.evaluate(() => {
    const card = [...document.querySelectorAll('.card')].find(el => el.querySelector('.name') && el.querySelector('.name').textContent === 'Easy run');
    card.querySelector('[data-a=edit]').click();
  });
  await p.waitForSelector('[data-seg=mode][data-v=cardio].on');

  const run = M.newWorkout('Player');
  const ride = mk({ name: 'Ride', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'cardio', modeConfig: { timeSec: 600, pace: 6, paceUnit: 'mph', level: null, levelKind: 'incline', rpe: null } });
  const row = mk({ name: 'Row', sets: 1, weight: { unit: 'lb', value: 40 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 20 } });
  ride.groupId = row.groupId = 'grp_cardio_ss';
  run.items = [ride, row];
  const playData = M.emptyData();
  playData.workouts.push(run);
  await p.evaluate((k, v) => localStorage.setItem(k, v), M.STORAGE_KEY, JSON.stringify(playData));
  await p.goto(URL + '#/play/' + run.id);
  await p.reload();
  await p.waitForSelector('#cd-tap');
  assert.strictEqual(await p.$eval('#cd-tap', el => el.textContent), 'Tap to start');
  await p.click('.pl-endw');
  await p.waitForFunction(() => window.__wbPlayer && window.__wbPlayer.done);
  const skipped = await p.evaluate(() => window.__wbPlayer.done.results.map(r => r.mode));
  assert.deepStrictEqual(skipped, []);

  await p.goto(URL + '#/play/' + run.id);
  await p.reload();
  await p.waitForSelector('#cd-tap');
  await p.click('#cd-tap');
  await p.waitForFunction(() => document.getElementById('cd-tap').textContent === 'Tap to pause');
  await wait(1100);
  await p.click('.pl-endw');
  await p.waitForFunction(() => window.__wbPlayer && window.__wbPlayer.done && window.__wbPlayer.done.results.length);
  const started = await p.evaluate(() => {
    const r = window.__wbPlayer.done.results[0];
    return { mode: r.mode, logged: r.logged, ms: (r.segments || []).reduce((n, seg) => n + (seg.ms || 0), 0) };
  });
  assert.strictEqual(started.mode, 'cardio');
  assert.strictEqual(started.logged, true);
  assert.ok(started.ms >= 1, JSON.stringify(started));

  assert.deepStrictEqual(errs, []);
  console.log('CARDIO SUPERSET OK');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
