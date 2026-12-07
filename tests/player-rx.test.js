// Agenda prescriptions and the stopwatch name. node tests/player-rx.test.js [url]
const assert = require('assert');
const M = require('../model.js');
const pp = require('puppeteer-core');
const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const mk = o => M.normalizeExercise(M.newExercise(o));

const rx = M.newWorkout('Prescriptions');
rx.items = [
  mk({ name: 'Squat', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'reps', modeConfig: { repsType: 'number', count: 5, restSec: 10 } }),
  mk({ name: 'Wall sit', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'timer', modeConfig: { workSec: 45, restSec: 10, repsType: 'static' } }),
  mk({ name: 'Loaded hold', sets: 1, weight: { unit: 'lb', value: 25 }, mode: 'timer', modeConfig: { workSec: 45, restSec: 10, repsType: 'static' } }),
  mk({ name: 'Bike', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'cardio', modeConfig: { timeSec: 20 * 60, pace: null, paceUnit: 'mph', level: null, levelKind: 'incline', rpe: null } })
];
const sw = M.newWorkout('Shuttle');
sw.items = [
  mk({ name: 'Cone shuttle', sets: 1, weight: { unit: 'bodyweight', value: null }, mode: 'stopwatch', modeConfig: { lapsEnabled: true, lapCount: 3, events: [{ lap: 1, name: 'Turn' }] } })
];
const data = M.emptyData();
data.workouts.push(rx, sw);

(async () => {
  const b = await pp.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  const p = await b.newPage();
  await p.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  await require('./allow.js')(p);
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', d => d.accept());
  await p.evaluateOnNewDocument(() => {
    var store;
    Object.defineProperty(window, 'WB', {
      configurable: true,
      get: function () { return store; },
      set: function (v) {
        if (v && typeof v.withoutStopwatch === 'function') v.withoutStopwatch = function (w) { return w; };
        if (v && typeof v.buildPlayQueue === 'function' && !v.__rxQueue) {
          var orig = v.buildPlayQueue;
          v.buildPlayQueue = function (w) {
            var fake = JSON.parse(JSON.stringify(w));
            (fake.items || []).forEach(function (it) { if (it && it.mode === 'stopwatch') it.mode = 'reps'; });
            return orig(fake);
          };
          v.__rxQueue = true;
        }
        store = v;
      }
    });
  });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  await p.goto(URL);
  await p.evaluate((k, v) => localStorage.setItem(k, v), M.STORAGE_KEY, JSON.stringify(data));
  await p.goto(URL + '#/play/' + rx.id);
  await p.reload();
  await p.waitForSelector('.pl-screen');
  await wait(80);
  const row = () => p.$eval('.pl-solo .pl-round-row', e => [...e.children].map(n => n.textContent.trim()).join(' '));
  assert.strictEqual(await row(), '1 of 1 Wall sit Next 0:45 hold');
  await p.click('[data-sel="1"]');
  await wait(80);
  assert.strictEqual(await row(), '1 of 1 Loaded hold Next 0:45 · Hold × 25 lb');
  await p.click('[data-sel="2"]');
  await wait(80);
  assert.strictEqual(await row(), '1 of 1 Bike Next 20:00');
  const workHint = await p.evaluate(() => {
    const hint = document.querySelector('.pl-hint');
    const cs = getComputedStyle(hint);
    return { bg: cs.backgroundColor, color: cs.color };
  });
  assert.strictEqual(workHint.bg, 'rgb(243, 244, 246)');
  assert.strictEqual(workHint.color, 'rgb(17, 24, 39)');

  await p.goto(URL + '#/play/' + sw.id);
  await p.reload();
  await p.waitForSelector('.pl-go');
  await wait(80);
  assert.strictEqual(await p.$('.pl-info'), null);
  assert.ok((await p.$eval('.pl-th', e => e.textContent)).includes('Cone shuttle'));
  assert.ok((await p.$eval('.pl-th', e => e.textContent)).includes('Log attempt 1 of 1'));
  const screen = await p.evaluate(() => {
    const sc = document.querySelector('.pl-screen');
    const cs = getComputedStyle(sc);
    return { bg: cs.backgroundColor, rest: sc.classList.contains('is-rest') };
  });
  assert.strictEqual(screen.rest, false);
  await p.click('.pl-go');
  await wait(40);
  await p.evaluate(() => { window.__wbClockOffset = (window.__wbClockOffset || 0) + 2500; WBPlayer.step(); });
  await wait(80);
  await p.click('.pl-go');
  await wait(80);
  const laps = await p.evaluate(() => {
    const el = document.querySelector('.pl-laps');
    const cs = getComputedStyle(el);
    return { text: el.textContent, color: cs.color };
  });
  assert.ok(laps.text.includes('Lap 1'), laps.text);
  assert.strictEqual(laps.color, 'rgb(17, 24, 39)');
  const ev = await p.$eval('.pl-ev > span', e => getComputedStyle(e).color);
  assert.strictEqual(ev, 'rgb(17, 24, 39)');

  const pair = M.newWorkout('Pair');
  pair.items = [
    mk({ name: 'Curl', sets: 1, weight: { unit: 'lb', value: 20 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 0 } }),
    mk({ name: 'Press', sets: 1, weight: { unit: 'lb', value: 30 }, mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 20 } })
  ];
  M.linkSuperset(pair, pair.items.map(i => i.id));
  const paired = M.emptyData();
  paired.workouts.push(pair);
  await p.evaluate((k, v) => localStorage.setItem(k, v), M.STORAGE_KEY, JSON.stringify(paired));
  await p.goto(URL + '#/view/' + pair.id);
  await p.reload();
  await p.waitForSelector('.pl-chip.ss');
  const tags = await p.evaluate(() => {
    function box(el) {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      return { h: r.height, top: r.top - document.querySelector('.pl-screen').getBoundingClientRect().top, bg: cs.backgroundColor, color: cs.color };
    }
    return {
      ss: box(document.querySelector('.pl-chip.ss')),
      pv: box(document.getElementById('pv-not-tracked'))
    };
  });
  assert.ok(tags.ss.h >= 18 && tags.ss.h <= 22, JSON.stringify(tags.ss));
  assert.ok(tags.pv.h >= 18 && tags.pv.h <= 22, JSON.stringify(tags.pv));
  assert.ok(tags.ss.top + tags.ss.h <= 34, JSON.stringify(tags.ss));
  assert.strictEqual(tags.ss.bg, 'rgb(220, 38, 38)');
  assert.strictEqual(tags.ss.color, 'rgb(255, 255, 255)');
  assert.strictEqual(tags.pv.bg, 'rgb(243, 244, 246)');
  assert.strictEqual(tags.pv.color, 'rgb(17, 24, 39)');
  await p.click('[data-p=primary]');
  await wait(40);
  await p.click('[data-p=primary]');
  await wait(80);
  const restTags = await p.evaluate(() => {
    const pv = getComputedStyle(document.getElementById('pv-not-tracked'));
    const hint = getComputedStyle(document.querySelector('.pl-hint'));
    const rest = getComputedStyle(document.querySelector('.pl-chip:not(.ss)'));
    return { pv: pv.backgroundColor, hint: hint.backgroundColor, rest: rest.color };
  });
  assert.strictEqual(restTags.pv, 'rgb(17, 24, 39)');
  assert.strictEqual(restTags.hint, 'rgb(17, 24, 39)');
  assert.strictEqual(restTags.rest, 'rgb(18, 109, 73)');
  assert.deepStrictEqual(errs, []);
  console.log('RX OK');
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
