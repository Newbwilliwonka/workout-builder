// Drill setup on a phone. No network and no live database.
// node tests/drill-setup-ui.test.js [url]
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const G = require('../drill-math.js');
const pp = require('puppeteer-core');

const URL = process.argv[2] || 'http://127.0.0.1:8787/';
const OUT = process.env.SPEED_SHOTS || '/opt/cursor/artifacts';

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

async function openTier(browser, membership, extra) {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', function (err) { errors.push(String(err)); });
  page.on('dialog', function (dialog) { dialog.dismiss(); });
  await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
  await require('./allow.js').stubAuth(page, {
    profile: profile(membership, extra),
    session: { user: { id: 'allow-test', email: (extra && extra.email) || 'coach@example.com' } }
  });
  await page.evaluateOnNewDocument(function () {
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
        var source = [];
        value.drills = function () {
          return Promise.resolve(JSON.parse(JSON.stringify(source)));
        };
        value.saveDrill = function (row) {
          window.__drillSaves = window.__drillSaves || [];
          window.__drillSaves.push(JSON.parse(JSON.stringify(row)));
          function apply() {
            var copy = JSON.parse(JSON.stringify(row));
            if (!copy.id) {
              copy.id = 'dddddddd-dddd-4ddd-8ddd-' + String(source.length + 1).padStart(12, '0');
              copy.sort_order = source.length;
              copy.created_at = '2026-12-06T00:00:0' + source.length + 'Z';
              source.push(copy);
            } else {
              var found = false;
              source.forEach(function (item, index) {
                if (item.id === copy.id) {
                  copy.sort_order = item.sort_order;
                  copy.created_at = item.created_at;
                  source[index] = copy;
                  found = true;
                }
              });
              if (!found) source.push(copy);
            }
            copy.updated_at = '2026-12-06T01:00:00Z';
            return JSON.parse(JSON.stringify(copy));
          }
          if (window.__holdDrillWrite) {
            return new Promise(function (resolve, reject) {
              window.__releaseDrillWrite = function (fail) {
                if (fail) reject(new Error('That drill could not be saved.'));
                else resolve(apply());
              };
            });
          }
          return Promise.resolve(apply());
        };
      }
    });
  });
  const M = require('../model.js');
  const seeded = M.emptyData();
  await page.evaluateOnNewDocument(function (key, raw) {
    localStorage.setItem(key, raw);
  }, M.STORAGE_KEY, JSON.stringify(seeded));
  await page.goto(URL + '#/workouts');
  await page.waitForFunction(function () {
    return document.getElementById('saved-workouts-label') || document.getElementById('access-wait') || document.getElementById('level-note');
  });
  page.__errors = errors;
  return page;
}

async function tapYard(page, x, y) {
  const point = await page.evaluate(function (x, y) { return WBDrills.yardToClient(x, y); }, x, y);
  assert.ok(point, 'yard is on screen');
  await page.touchscreen.tap(point.x, point.y);
}

(async function () {
  fs.mkdirSync(OUT, { recursive: true });
  const chrome = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '/usr/local/bin/google-chrome');
  const browser = await pp.launch({ executablePath: chrome, args: ['--no-sandbox', '--disable-dev-shm-usage'] });

  const free = await openTier(browser, 'free_client');
  assert.strictEqual(await free.$('#speed-skills-open'), null);
  await free.screenshot({ path: path.join(OUT, 'setup-free-390.png') });
  await free.evaluate(function () { location.hash = '#/drills/new'; });
  await free.waitForSelector('#level-note');
  assert.strictEqual(await free.$('#drill-name'), null);
  await free.close();

  const enthusiast = await openTier(browser, 'enthusiast');
  assert.strictEqual(await enthusiast.$('#speed-skills-open'), null);
  await enthusiast.screenshot({ path: path.join(OUT, 'setup-enthusiast-390.png') });
  await enthusiast.evaluate(function () { location.hash = '#/drills/new'; });
  await enthusiast.waitForSelector('#level-note');
  assert.strictEqual(await enthusiast.$('#drill-name'), null);
  await enthusiast.close();

  const trainer = await openTier(browser, 'trainer');
  await trainer.waitForSelector('#speed-skills-open');
  await trainer.screenshot({ path: path.join(OUT, 'setup-trainer-390.png') });
  await trainer.tap('#speed-skills-open');
  await trainer.waitForSelector('#level-note');
  assert.strictEqual(await trainer.evaluate(function () { return location.hash; }), '#/workouts');
  assert.strictEqual(await trainer.$('#drill-name'), null);
  await trainer.screenshot({ path: path.join(OUT, 'setup-trainer-upgrade-390.png') });
  await trainer.close();

  const waiting = await openTier(browser, 'master_trainer', { access_approved: false });
  await waiting.waitForSelector('#access-wait');
  assert.strictEqual(await waiting.$('#drill-name'), null);
  assert.strictEqual(await waiting.$('#speed-skills-open'), null);
  await waiting.screenshot({ path: path.join(OUT, 'setup-waiting-390.png') });
  await waiting.close();

  const admin = await openTier(browser, 'trainer', { email: 'kinisiathletics@gmail.com' });
  await admin.waitForSelector('#speed-skills-open');
  await admin.tap('#speed-skills-open');
  await admin.waitForSelector('#drill-name');
  assert.strictEqual(await admin.evaluate(function () { return location.hash; }), '#/drills/new');
  assert.strictEqual(await admin.$('#level-note'), null);
  await admin.close();

  const page = await openTier(browser, 'master_trainer');
  await page.waitForSelector('#speed-skills-open');
  await page.tap('#speed-skills-open');
  await page.waitForSelector('#drill-canvas');
  await page.waitForFunction(function () {
    return window.WBDrills && WBDrills.snapshot && WBDrills.snapshot().zoom > 0;
  });
  const controls = await page.evaluate(function () {
    function box(id) {
      var el = document.getElementById(id);
      var r = el.getBoundingClientRect();
      var cs = getComputedStyle(el);
      return { h: r.height, select: cs.webkitUserSelect || cs.userSelect, bg: cs.backgroundColor };
    }
    return { fit: box('drill-fit'), save: box('drill-save'), name: box('drill-name') };
  });
  assert.ok(controls.fit.h >= 44, 'fit target');
  assert.ok(controls.save.h >= 44, 'save target');
  assert.ok(controls.name.h >= 44, 'name target');
  assert.strictEqual(controls.fit.select, 'none');
  assert.strictEqual(controls.save.bg, 'rgb(37, 99, 235)');
  await page.$eval('#drill-canvas', function (el) { el.scrollIntoView({ block: 'center' }); });
  const zoomBefore = await page.evaluate(function () { return WBDrills.snapshot().zoom; });

  await tapYard(page, 30, 20);
  await page.waitForFunction(function () { return WBDrills.snapshot().cones.length === 1; });
  await tapYard(page, 55, 20);
  await page.waitForFunction(function () { return WBDrills.snapshot().cones.length === 2; });

  const draggedFrom = await page.evaluate(function () {
    var cone = WBDrills.snapshot().cones[1];
    return { cone: cone, point: WBDrills.yardToClient(cone.x, cone.y) };
  });
  const draggedTo = await page.evaluate(function (x, y) {
    return WBDrills.yardToClient(x, y);
  }, draggedFrom.cone.x + 8, draggedFrom.cone.y + 5);
  await page.touchscreen.touchStart(draggedFrom.point.x, draggedFrom.point.y);
  for (var step = 1; step <= 6; step++) {
    await page.touchscreen.touchMove(
      draggedFrom.point.x + (draggedTo.x - draggedFrom.point.x) * step / 6,
      draggedFrom.point.y + (draggedTo.y - draggedFrom.point.y) * step / 6
    );
  }
  await page.touchscreen.touchEnd();
  await page.waitForFunction(function (before) {
    var cone = WBDrills.snapshot().cones[1];
    return Math.abs(cone.x - before.x) > 1 || Math.abs(cone.y - before.y) > 1;
  }, {}, draggedFrom.cone);

  const box = await page.$eval('#drill-canvas', function (el) {
    var r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  const client = await page.createCDPSession();
  await client.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { x: box.x - 28, y: box.y, id: 1 },
      { x: box.x + 28, y: box.y, id: 2 }
    ]
  });
  for (var spread = 40; spread <= 100; spread += 15) {
    await client.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [
        { x: box.x - spread, y: box.y, id: 1 },
        { x: box.x + spread, y: box.y, id: 2 }
      ]
    });
  }
  await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await client.detach();
  await page.waitForFunction(function (before) {
    return WBDrills.snapshot().zoom > before + 0.2;
  }, {}, zoomBefore);
  await page.tap('#drill-fit');

  await tapYard(page, 40, 28);
  await page.waitForFunction(function () { return WBDrills.snapshot().cones.length === 3; });
  const cone2 = await page.evaluate(function () {
    var cone = WBDrills.snapshot().cones.filter(function (item) { return item.n === 2; })[0];
    return WBDrills.yardToClient(cone.x, cone.y);
  });
  await page.touchscreen.tap(cone2.x, cone2.y);
  await page.waitForFunction(function () {
    var snap = WBDrills.snapshot();
    return snap.segments.length === 3 && snap.segments[2].degrees === 180 && snap.segments[2].side === 'left';
  });
  await tapYard(page, 48, 32);
  await page.waitForFunction(function () { return WBDrills.snapshot().cones.length === 4; });
  const built = await page.evaluate(function () { return WBDrills.snapshot(); });
  assert.strictEqual(built.cones.length, 4);
  assert.strictEqual(built.segments.length, 4);
  assert.strictEqual(built.segments[2].to, 2);
  assert.strictEqual(built.segments[2].degrees, 180);
  assert.strictEqual(built.segments[2].side, 'left');
  await page.evaluate(function () { window.scrollTo(0, 0); });
  await page.screenshot({ path: path.join(OUT, 'setup-built-390.png') });
  await page.screenshot({ path: path.join(OUT, 'setup-midbuild-390.png') });
  const lapUi = await page.evaluate(function () {
    var head = document.querySelector('.drill-lap-head');
    var labels = Array.prototype.map.call(document.querySelectorAll('#drill-setup label'), function (el) {
      return (el.textContent || '').replace(/\s+/g, ' ').trim();
    });
    var events = Array.prototype.map.call(document.querySelectorAll('#drill-setup [data-event]'), function (el) {
      return { placeholder: el.getAttribute('placeholder'), value: el.value, label: el.getAttribute('aria-label') };
    });
    var tools = Array.prototype.map.call(document.querySelectorAll('.drill-tools button'), function (el) {
      return (el.innerText || '').replace(/\s+/g, ' ').trim();
    });
    var dist = document.getElementById('drill-dist-0');
    return {
      heads: document.querySelectorAll('.drill-lap-head').length,
      head: head ? Array.prototype.map.call(head.children, function (el) { return el.textContent.trim(); }).join(' ') : '',
      labels: labels,
      events: events,
      tools: tools,
      plant: document.body.innerText.indexOf('Plant and cut'),
      example: document.body.innerText.indexOf('e.g.'),
      dist: dist ? dist.getBoundingClientRect().width : 0
    };
  });
  assert.strictEqual(lapUi.heads, 1);
  assert.strictEqual(lapUi.head, 'Lap Distance Angle');
  assert.deepStrictEqual(lapUi.labels, ['Drill name', 'Units']);
  assert.deepStrictEqual(lapUi.tools, ['Cone', 'Hurdle', 'Start side']);
  assert.ok(lapUi.events.length >= 1);
  lapUi.events.forEach(function (event) {
    assert.strictEqual(event.placeholder, 'Event (optional)');
    assert.strictEqual(event.value, '');
    assert.ok(event.label.indexOf('Event from cone ') === 0);
  });
  assert.strictEqual(lapUi.plant, -1);
  assert.strictEqual(lapUi.example, -1);
  assert.ok(Math.abs(lapUi.dist - 88) <= 2, 'distance box is 88px, was ' + lapUi.dist);

  await page.tap('#drill-name');
  await page.type('#drill-name', 'Shuttle');
  const distances = ['20', '15', '15', '12'];
  for (var i = 0; i < distances.length; i++) {
    await page.evaluate(function (n) { document.getElementById('drill-dist-' + n).focus(); }, i);
    await page.keyboard.type(distances[i]);
  }
  await page.evaluate(function () { window.__holdDrillWrite = true; });
  await page.evaluate(function () { document.getElementById('drill-save').click(); });
  await page.waitForSelector('#drill-wait img[src="img/spinner-face.png"]');
  await page.evaluate(function () { document.getElementById('drill-save').click(); });
  assert.strictEqual(await page.evaluate(function () { return window.__drillSaves.length; }), 1);
  const saved = await page.evaluate(function () { return window.__drillSaves[0]; });
  assert.strictEqual(saved.name, 'Shuttle');
  assert.strictEqual(saved.unit, 'imperial');
  assert.strictEqual(saved.data.start, 'left');
  assert.strictEqual(saved.data.cones.length, 4);
  assert.strictEqual(saved.data.segments.length, 4);
  assert.ok(saved.data.segments.some(function (seg) { return seg.angle === 180 && seg.side === 'left'; }));
  assert.ok(saved.data.segments.some(function (seg) { return seg.from === 3 && seg.to === 2; }));
  const by = {};
  saved.data.cones.forEach(function (cone) { by[cone.n] = cone; });
  assert.ok(Math.abs(G.yardsBetween(by[1], by[2]) - 20) < 0.05);
  assert.ok(saved.data.cones.every(function (cone) { return G.inside(cone.x, cone.y); }));
  await page.evaluate(function () {
    window.__holdDrillWrite = false;
    window.__releaseDrillWrite(false);
  });
  await page.waitForSelector('#drill-save-new');
  await page.waitForFunction(function () {
    return location.hash.indexOf('/setup') !== -1
      && document.getElementById('drill-name').value === 'Shuttle'
      && window.WBDrills && WBDrills.snapshot().zoom > 0;
  });
  const fitted = await page.evaluate(function () { return WBDrills.snapshot(); });
  assert.ok(fitted.zoom > 0);
  assert.strictEqual(fitted.segments[0].distanceText, '20');
  const savedEvents = await page.$$eval('#drill-setup [data-event]', function (nodes) {
    return nodes.map(function (el) { return el.value + '|' + el.getAttribute('placeholder'); });
  });
  savedEvents.forEach(function (row) { assert.strictEqual(row, '|Event (optional)'); });
  assert.strictEqual(await page.evaluate(function () { return document.body.innerText.indexOf('Plant and cut'); }), -1);
  await page.evaluate(function () {
    window.scrollTo(0, 0);
    var toast = document.getElementById('toast');
    if (toast) toast.classList.remove('show');
  });
  await page.screenshot({ path: path.join(OUT, 'setup-shuttle-390.png') });
  await page.screenshot({ path: path.join(OUT, 'setup-full-390.png'), fullPage: true });
  await page.screenshot({ path: path.join(OUT, 'setup-saved-390.png') });

  await page.tap('#back');
  await page.waitForFunction(function () { return document.body.innerText.indexOf('Shuttle') !== -1 && !!document.getElementById('saved-drills-label'); });
  await page.tap('[data-a="drill-open"]');
  await page.waitForFunction(function () {
    var name = document.getElementById('drill-name');
    return name && name.value === 'Shuttle' && WBDrills.snapshot().cones.length === 4;
  });
  await page.tap('#drill-save-new');
  await page.waitForFunction(function () {
    var name = document.getElementById('drill-name');
    return name && name.value === 'Shuttle (edited)' && location.hash.indexOf('/setup') !== -1;
  });
  const copies = await page.evaluate(function () { return window.__drillSaves.map(function (row) { return row.name; }); });
  assert.deepStrictEqual(copies, ['Shuttle', 'Shuttle (edited)']);
  await page.tap('#back');
  await page.waitForFunction(function () {
    var text = document.body.innerText;
    return text.indexOf('Shuttle (edited)') !== -1 && !!document.getElementById('saved-drills-label');
  });
  const names = await page.$$eval('#saved-drills .drill-row .name', function (nodes) {
    return nodes.map(function (el) { return el.textContent; });
  });
  assert.ok(names.indexOf('Shuttle') !== -1);
  assert.ok(names.indexOf('Shuttle (edited)') !== -1);
  assert.strictEqual(await page.$$eval('#saved-drills button', function (nodes) {
    return nodes.map(function (el) { return el.textContent.trim(); }).indexOf('Duplicate');
  }), -1);
  await page.screenshot({ path: path.join(OUT, 'setup-both-drills-390.png') });
  assert.strictEqual(page.__errors.length, 0, page.__errors.join('\n'));
  await browser.close();
  console.log('drill setup ui ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
