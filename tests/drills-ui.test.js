// Saved drills on the Workouts page. Master Trainer only.
// No network and no live database.
// node tests/drills-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const M = require('../model.js');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const OUT = process.env.SPEED_SHOTS || '/opt/cursor/artifacts';
const A = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

function profile(membership, extra) {
  return Object.assign({
    id: 'allow-test',
    email: 'coach@example.com',
    membership: membership,
    intended_plan: membership,
    display_name: 'Coach Lee',
    access_approved: true
  }, extra || {});
}

function drills() {
  return [
    {
      id: A,
      name: 'Pro agility',
      unit: 'imperial',
      sort_order: 0,
      created_at: '2026-12-01T00:00:00Z',
      data: { cones: [{ n: 1 }, { n: 2 }, { n: 3 }], segments: [] }
    },
    {
      id: B,
      name: 'Flying 10',
      unit: 'metric',
      sort_order: 1,
      created_at: '2026-12-02T00:00:00Z',
      data: { cones: [{ n: 1 }, { n: 2 }], segments: [] }
    }
  ];
}

async function openTier(browser, membership, rows, extra) {
  const page = await browser.newPage();
  const errors = [];
  const dialogs = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.__dialogs = dialogs;
  page.__acceptDelete = false;
  page.on('dialog', function (dialog) {
    dialogs.push(dialog.message());
    if (page.__acceptDelete) dialog.accept();
    else dialog.dismiss();
  });
  await page.setViewport({ width: 412, height: 1180, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await require('./allow.js').stubAuth(page, {
    profile: profile(membership, extra),
    session: { user: { id: 'allow-test', email: (extra && extra.email) || 'coach@example.com' } }
  });
  if (rows) {
    await page.evaluateOnNewDocument(function (list, failOnce, inviteCode) {
      var desc = Object.getOwnPropertyDescriptor(window, 'WBAuth');
      if (!desc || !desc.set) return;
      var prev = desc.set;
      Object.defineProperty(window, 'WBAuth', {
        configurable: true,
        enumerable: true,
        get: desc.get,
        set: function (value) {
          prev(value);
          if (!value) return;
          var loads = 0;
          var source = JSON.parse(JSON.stringify(list));
          value.drills = function () {
            loads += 1;
            window.__drillLoads = loads;
            if (failOnce && loads === 1) return Promise.reject(new Error('offline'));
            var copy = JSON.parse(JSON.stringify(source));
            if (window.__holdAllDrillLoads) {
              return new Promise(function (resolve) {
                (window.__heldDrillLoads = window.__heldDrillLoads || []).push(function () { resolve(copy); });
              });
            }
            if (window.__holdNextDrillLoad) {
              window.__holdNextDrillLoad = false;
              return new Promise(function (resolve) {
                window.__releaseDrillLoad = function () { resolve(copy); };
              });
            }
            return Promise.resolve(copy);
          };
          value.reorderDrills = function (ids) {
            window.__drillOrders = window.__drillOrders || [];
            window.__drillOrders.push(ids.slice());
            function apply() {
              var byId = {};
              source.forEach(function (row) { byId[row.id] = row; });
              ids.forEach(function (id, index) { if (byId[id]) byId[id].sort_order = index; });
            }
            if (window.__holdDrillSave) {
              return new Promise(function (resolve, reject) {
                (window.__releaseDrillSave = window.__releaseDrillSave || []).push(function (fail) {
                  if (fail) reject(new Error('Could not save that order.'));
                  else { apply(); resolve(true); }
                });
              });
            }
            apply();
            return Promise.resolve(true);
          };
          if (inviteCode) {
            value.redeemInvite = function () {
              return Promise.resolve({ message: 'Invite applied.' });
            };
          }
          value.deleteDrill = function (id) {
            window.__drillDeleted = id;
            function apply() {
              source = source.filter(function (row) { return row.id !== id; });
            }
            if (window.__holdDrillDelete) {
              return new Promise(function (resolve, reject) {
                (window.__releaseDrillDelete = window.__releaseDrillDelete || []).push(function (fail) {
                  if (fail) reject(new Error('Could not delete that drill.'));
                  else { apply(); resolve(true); }
                });
              });
            }
            apply();
            return Promise.resolve(true);
          };
        }
      });
    }, rows, !!(extra && extra.failOnce), (extra && extra.invite) || '');
  }
  if (extra && extra.invite) {
    await page.evaluateOnNewDocument(function (code) {
      sessionStorage.setItem('wb.invite', code);
    }, extra.invite);
  }
  const seeded = M.emptyData();
  const lift = M.newWorkout('Morning lift');
  lift.items = [M.normalizeExercise(M.newExercise({
    name: 'Press', sets: 1, weight: { unit: 'lb', value: 20 },
    mode: 'reps', modeConfig: { repsType: 'number', count: 8, restSec: 0 }
  }))];
  seeded.workouts.push(lift);
  if (extra && extra.twoWorkouts) {
    var second = M.newWorkout('Evening lift');
    second.items = lift.items.slice();
    seeded.workouts.push(second);
  }
  await page.evaluateOnNewDocument(function (key, raw) {
    localStorage.setItem(key, raw);
  }, M.STORAGE_KEY, JSON.stringify(seeded));
  await page.goto(URL + '#/workouts');
  await page.waitForFunction(function () {
    return document.getElementById('saved-workouts-label') || document.getElementById('access-wait');
  });
  page.__errors = errors;
  return page;
}

function cardInfo(page) {
  return page.evaluate(function () {
    function buttons(card) {
      return Array.prototype.map.call(card.querySelectorAll('.actions button'), function (el) {
        var cs = getComputedStyle(el);
        var r = el.getBoundingClientRect();
        return {
          text: (el.innerText || '').replace(/\s+/g, ' ').trim(),
          label: el.getAttribute('aria-label') || '',
          disabled: !!el.disabled,
          className: el.className,
          height: r.height,
          color: cs.color,
          background: cs.backgroundColor,
          weight: cs.fontWeight,
          fontSize: cs.fontSize,
          radius: cs.borderRadius
        };
      });
    }
    var cards = Array.prototype.slice.call(document.querySelectorAll('#app .card'));
    var workout = cards[0];
    var drillCards = cards.slice(1);
    var actions = drillCards[0] ? drillCards[0].querySelector('.actions') : null;
    return {
      drillsHeading: (document.getElementById('saved-drills-label') || {}).textContent || '',
      empty: (document.getElementById('saved-drills-empty') || {}).textContent || '',
      savedLine: (document.getElementById('library-status') || {}).textContent || '',
      names: drillCards.map(function (card) { return card.querySelector('.name').textContent; }),
      sub: drillCards.map(function (card) { return card.querySelector('.mute').textContent; }),
      drillButtons: drillCards.map(buttons),
      workoutButtons: workout ? buttons(workout) : [],
      overflow: actions ? actions.scrollWidth - actions.clientWidth : 0,
      duplicate: !!document.querySelector('#app button'),
      menu: !!document.querySelector('#app .card [aria-haspopup]')
    };
  });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  const free = await openTier(browser, 'free_client', null);
  await free.waitForSelector('#app .card .name');
  const freeInfo = await cardInfo(free);
  assert.strictEqual(freeInfo.drillsHeading, '');
  assert.strictEqual(freeInfo.names.length, 0);
  assert.strictEqual(freeInfo.savedLine, '');
  await free.screenshot({ path: path.join(OUT, 'workouts-free-client-412.png') });
  await free.close();

  const trainer = await openTier(browser, 'trainer', null);
  await trainer.waitForSelector('#speed-skills-open');
  const trainerInfo = await cardInfo(trainer);
  assert.strictEqual(trainerInfo.drillsHeading, '');
  assert.strictEqual(trainerInfo.names.length, 0);
  assert.strictEqual(await trainer.$('#saved-drills-label'), null);
  await trainer.screenshot({ path: path.join(OUT, 'workouts-trainer-412.png') });
  await trainer.close();

  const waiting = await openTier(browser, 'master_trainer', drills(), { access_approved: false });
  await waiting.waitForSelector('#access-wait');
  assert.strictEqual(await waiting.$('#saved-drills-label'), null);
  assert.strictEqual(await waiting.$('#drill-setup'), null);
  await waiting.close();

  const master = await openTier(browser, 'master_trainer', drills());
  await master.waitForFunction(function () {
    return document.body.innerText.indexOf('Pro agility') !== -1 && document.body.innerText.indexOf('Flying 10') !== -1;
  });
  const info = await cardInfo(master);
  assert.strictEqual(info.drillsHeading, 'Saved drills');
  assert.strictEqual(info.empty, '');
  assert.deepStrictEqual(info.names, ['Pro agility', 'Flying 10']);
  assert.deepStrictEqual(info.sub, ['3 cones', '2 cones']);
  function controlName(button) { return button.label || button.text; }
  assert.deepStrictEqual(info.drillButtons[0].map(controlName), ['Move up', 'Move down', 'Edit', 'View', 'Run', 'Delete']);
  assert.deepStrictEqual(info.workoutButtons.map(controlName), info.drillButtons[0].map(controlName));
  assert.strictEqual(info.drillButtons[0][0].disabled, true);
  assert.strictEqual(info.drillButtons[1][1].disabled, true);
  assert.deepStrictEqual(info.workoutButtons.map(function (b) { return b.className; }), info.drillButtons[0].map(function (b) { return b.className; }));
  info.drillButtons[0].forEach(function (button, i) {
    var workout = info.workoutButtons[i];
    assert.strictEqual(button.height, workout.height);
    assert.strictEqual(button.color, workout.color);
    assert.strictEqual(button.background, workout.background);
    assert.strictEqual(button.fontSize, workout.fontSize);
    assert.strictEqual(button.radius, workout.radius);
    assert.strictEqual(button.weight, workout.weight);
  });
  assert.ok(info.overflow <= 1, 'drill actions overflow');
  assert.strictEqual(info.menu, false);
  const labels = await master.$$eval('#app .card button', function (nodes) { return nodes.map(function (el) { return el.textContent.trim(); }); });
  assert.ok(labels.indexOf('Duplicate') === -1);
  assert.ok(labels.indexOf('Rename') === -1);
  await master.screenshot({ path: path.join(OUT, 'workouts-master-drills-412.png') });

  await master.click('#app .card [data-a="drill-down"]');
  await master.waitForFunction(function () {
    var names = Array.prototype.map.call(document.querySelectorAll('#saved-drills .card .name'), function (el) { return el.textContent; });
    var orders = window.__drillOrders || [];
    return names[0] === 'Flying 10' && names[1] === 'Pro agility' && orders.length === 1;
  });
  const orders = await master.evaluate(function () { return window.__drillOrders; });
  assert.deepStrictEqual(orders, [[B, A]]);

  await master.click('#app .card [data-a="drill-open"].pri');
  await master.waitForSelector('#drill-name');
  const setup = await master.$eval('#drill-setup', function (el) {
    return {
      text: el.textContent,
      id: el.getAttribute('data-drill-id'),
      mode: el.getAttribute('data-drill-mode'),
      hash: location.hash,
      name: (document.getElementById('drill-name') || {}).value || '',
      save: !!document.getElementById('drill-save'),
      saveNew: !!document.getElementById('drill-save-new')
    };
  });
  assert.ok(setup.text.indexOf('Drill name') !== -1, setup.text);
  assert.ok(setup.text.indexOf('coming soon') === -1);
  assert.strictEqual(setup.id, B);
  assert.strictEqual(setup.mode, 'setup');
  assert.strictEqual(setup.hash, '#/drills/' + B + '/setup');
  assert.strictEqual(setup.name, 'Flying 10');
  assert.strictEqual(await master.$eval('#title', function (el) { return el.textContent; }), 'Flying 10');
  assert.strictEqual(setup.save, true);
  assert.strictEqual(setup.saveNew, true);
  assert.ok((await master.$$eval('#drill-setup button', function (nodes) {
    return nodes.map(function (el) { return (el.innerText || el.getAttribute('aria-label') || '').trim(); });
  })).indexOf('Duplicate') === -1);
  await master.screenshot({ path: path.join(OUT, 'drill-setup-412.png') });
  await master.click('#back');
  await master.waitForSelector('#saved-drills-label');

  const viewCard = await master.$$('#app .card');
  await viewCard[1].$eval('[data-a="drill-view"]', function (el) { el.click(); });
  await master.waitForSelector('#drill-setup');
  assert.strictEqual(await master.$eval('#drill-setup', function (el) { return el.getAttribute('data-drill-mode') + ' ' + el.textContent; }), 'view Drill setup coming soon');
  assert.ok((await master.evaluate(function () { return location.hash; })).indexOf('/view') !== -1);
  await master.click('#back');
  await master.waitForSelector('[data-a="drill-run"]');
  await master.click('[data-a="drill-run"]');
  await master.waitForSelector('#drill-setup');
  assert.strictEqual(await master.$eval('#drill-setup', function (el) { return el.getAttribute('data-drill-mode'); }), 'run');
  assert.strictEqual(await master.$eval('#drill-setup', function (el) { return el.textContent; }), 'Drill setup coming soon');
  await master.click('#back');
  await master.waitForSelector('#saved-drills-label');
  await master.waitForSelector('[data-a="drill-del"]');

  await master.click('[data-a="drill-del"]');
  assert.ok(master.__dialogs.length > 0, 'delete did not ask');
  assert.ok(master.__dialogs[0].indexOf('Delete “Flying 10”?') === 0, master.__dialogs[0]);
  assert.ok((await master.evaluate(function () { return document.body.innerText; })).indexOf('Flying 10') !== -1);
  master.__acceptDelete = true;
  await master.click('[data-a="drill-del"]');
  await master.waitForFunction(function () {
    return window.__drillDeleted && document.body.innerText.indexOf('Flying 10') === -1 && document.body.innerText.indexOf('Pro agility') !== -1;
  });
  assert.strictEqual(await master.evaluate(function () { return window.__drillDeleted; }), B);
  assert.strictEqual(master.__errors.length, 0, master.__errors.join('\n'));
  await master.close();

  const three = drills().concat([{
    id: C, name: 'Shuttle', unit: 'imperial', sort_order: 2, created_at: '2026-12-03T00:00:00Z',
    data: { cones: [{ n: 1 }], segments: [] }
  }]);

  const held = await openTier(browser, 'master_trainer', drills());
  await held.waitForFunction(function () { return document.body.innerText.indexOf('Pro agility') !== -1; });
  await held.evaluate(function () { window.__holdDrillSave = true; });
  await held.click('#saved-drills [data-a="drill-down"]');
  await held.waitForSelector('#drill-order-wait img[src="img/spinner-face.png"]');
  assert.strictEqual(await held.$eval('#drill-order-wait .face-spin', function (el) {
    return getComputedStyle(el).borderTopColor;
  }), 'rgb(37, 99, 235)');
  const during = await held.evaluate(function () {
    return {
      orders: (window.__drillOrders || []).length,
      names: Array.prototype.map.call(document.querySelectorAll('#saved-drills .card .name'), function (el) { return el.textContent; }),
      blocked: !!document.querySelector('#saved-drills [data-a="drill-down"]').disabled
    };
  });
  assert.strictEqual(during.orders, 1);
  assert.deepStrictEqual(during.names, ['Flying 10', 'Pro agility']);
  assert.strictEqual(during.blocked, true);
  await held.evaluate(function () { document.querySelector('#saved-drills [data-a="drill-up"]').click(); });
  assert.strictEqual(await held.evaluate(function () { return window.__drillOrders.length; }), 1);
  await held.evaluate(function () { window.__releaseDrillSave[0](false); });
  await held.waitForFunction(function () { return !document.getElementById('drill-order-wait'); });
  await held.close();

  const failedSave = await openTier(browser, 'master_trainer', drills());
  await failedSave.waitForFunction(function () { return document.body.innerText.indexOf('Pro agility') !== -1; });
  await failedSave.evaluate(function () { window.__holdDrillSave = true; });
  await failedSave.click('#saved-drills [data-a="drill-down"]');
  await failedSave.waitForSelector('#drill-order-wait');
  await failedSave.evaluate(function () { window.__releaseDrillSave[0](true); });
  await failedSave.waitForFunction(function () {
    var names = Array.prototype.map.call(document.querySelectorAll('#saved-drills .card .name'), function (el) { return el.textContent; });
    return !document.getElementById('drill-order-wait') && names[0] === 'Pro agility' && document.getElementById('toast').textContent.indexOf('Could not save that order.') !== -1;
  });
  await failedSave.close();

  const loading = await openTier(browser, 'master_trainer', drills(), { failOnce: true });
  await loading.waitForSelector('#saved-drills-error');
  assert.strictEqual(await loading.$eval('#saved-drills-error', function (el) { return el.textContent; }), 'Could not load drills.');
  assert.strictEqual(await loading.$('#drill-order-wait'), null);
  await loading.evaluate(function () { location.hash = '#/account'; });
  await loading.waitForFunction(function () { return location.hash.indexOf('#/account') === 0; });
  await loading.evaluate(function () { location.hash = '#/workouts'; });
  await loading.waitForFunction(function () {
    return document.body.innerText.indexOf('Pro agility') !== -1 && !document.getElementById('saved-drills-error');
  });
  await loading.close();

  const deleting = await openTier(browser, 'master_trainer', drills());
  await deleting.waitForFunction(function () { return document.body.innerText.indexOf('Flying 10') !== -1; });
  await deleting.evaluate(function () { window.__holdDrillDelete = true; });
  deleting.__acceptDelete = true;
  const deleteButtons = await deleting.$$('#saved-drills [data-a="drill-del"]');
  await deleteButtons[1].click();
  await deleting.waitForSelector('#drill-order-wait img[src="img/spinner-face.png"]');
  await deleting.evaluate(function () {
    var down = document.querySelector('#saved-drills [data-a="drill-down"]');
    if (down) down.click();
  });
  assert.strictEqual(await deleting.evaluate(function () { return (window.__drillOrders || []).length; }), 0);
  await deleting.evaluate(function () { window.__releaseDrillDelete[0](false); });
  await deleting.waitForFunction(function () {
    return !document.getElementById('drill-order-wait') && document.body.innerText.indexOf('Flying 10') === -1;
  });
  await deleting.close();

  const after = await openTier(browser, 'master_trainer', three);
  await after.waitForFunction(function () { return document.body.innerText.indexOf('Shuttle') !== -1; });
  after.__acceptDelete = true;
  const lastDelete = await after.$$('#saved-drills [data-a="drill-del"]');
  await lastDelete[2].click();
  await after.waitForFunction(function () {
    return !document.getElementById('drill-order-wait') && document.body.innerText.indexOf('Shuttle') === -1;
  });
  await after.click('#saved-drills [data-a="drill-down"]');
  await after.waitForFunction(function (first, second) {
    var names = Array.prototype.map.call(document.querySelectorAll('#saved-drills .card .name'), function (el) { return el.textContent; });
    var orders = window.__drillOrders || [];
    return names[0] === 'Flying 10' && names[1] === 'Pro agility' && orders.length === 1 && orders[0][0] === first && orders[0][1] === second;
  }, {}, B, A);
  await after.close();

  const away = await openTier(browser, 'master_trainer', drills());
  await away.waitForFunction(function () { return document.body.innerText.indexOf('Pro agility') !== -1; });
  await away.evaluate(function () {
    window.__holdAllDrillLoads = true;
    window.__heldDrillLoads = [];
    location.hash = '#/account';
  });
  await away.waitForFunction(function () { return location.hash.indexOf('#/account') === 0; });
  await away.evaluate(function () { location.hash = '#/workouts'; });
  await away.waitForFunction(function () {
    return location.hash === '#/workouts' && (window.__heldDrillLoads || []).length >= 1 && !!document.getElementById('drill-order-wait');
  });
  await away.evaluate(function () { location.hash = '#/account'; });
  await away.waitForFunction(function () { return location.hash.indexOf('#/account') === 0; });
  await away.evaluate(function () {
    var queued = window.__heldDrillLoads || [];
    if (queued.length) queued.shift()();
    window.__holdAllDrillLoads = false;
    location.hash = '#/workouts';
  });
  await away.waitForFunction(function () {
    return location.hash === '#/workouts' && !document.getElementById('drill-order-wait') && document.body.innerText.indexOf('Pro agility') !== -1;
  });
  await away.close();

  const invited = await openTier(browser, 'master_trainer', drills(), { invite: 'ABCD2345' });
  await invited.waitForFunction(function () {
    return document.body.innerText.indexOf('Invite applied.') !== -1
      && document.body.innerText.indexOf('Pro agility') !== -1
      && !document.getElementById('drill-order-wait');
  });
  await invited.close();

  const owned = await openTier(browser, 'master_trainer', drills());
  await owned.waitForFunction(function () { return document.body.innerText.indexOf('Pro agility') !== -1; });
  await owned.evaluate(function () {
    window.__holdDrillSave = true;
    window.__holdAllDrillLoads = true;
    window.__heldDrillLoads = [];
  });
  await owned.click('#saved-drills [data-a="drill-down"]');
  await owned.waitForSelector('#drill-order-wait');
  await owned.evaluate(function () { location.hash = '#/account'; });
  await owned.waitForFunction(function () { return location.hash.indexOf('#/account') === 0; });
  await owned.evaluate(function () { location.hash = '#/workouts'; });
  await owned.waitForFunction(function () {
    return location.hash === '#/workouts' && !!document.getElementById('drill-order-wait') && (window.__heldDrillLoads || []).length === 0;
  });
  await owned.evaluate(function () {
    window.__holdAllDrillLoads = false;
    window.__releaseDrillSave[0](false);
  });
  await owned.waitForFunction(function () {
    var names = Array.prototype.map.call(document.querySelectorAll('#saved-drills .card .name'), function (el) { return el.textContent; });
    return !document.getElementById('drill-order-wait') && names[0] === 'Flying 10' && (window.__drillLoads || 0) >= 2;
  });
  await owned.close();

  await browser.close();
  console.log('drills ui ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
