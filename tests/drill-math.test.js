// Cone turns and yard / foot / meter scale. No DOM and no database.
// node tests/drill-math.test.js
const assert = require('assert');
const G = require('../drill-math.js');

assert.strictEqual(G.GRID_LENGTH_YD, 122);
assert.strictEqual(G.GRID_WIDTH_YD, 55);
assert.strictEqual(G.LIMIT_LENGTH_YD, 120);
assert.strictEqual(G.LIMIT_WIDTH_YD, 160 / 3);
assert.strictEqual(G.INSET_LENGTH_YD, 1);
assert.strictEqual(G.INSET_WIDTH_YD, 5 / 6);
assert.strictEqual(G.METERS_PER_YARD, 0.9144);
assert.strictEqual(G.FEET_PER_YARD, 3);

assert.strictEqual(G.convert(1, 'yd', 'ft'), 3);
assert.strictEqual(G.convert(3, 'ft', 'yd'), 1);
assert.strictEqual(G.convert(1, 'yd', 'm'), 0.9144);
assert.strictEqual(G.convert(0.9144, 'm', 'yd'), 1);
assert.strictEqual(G.convert(1, 'ft', 'm'), 0.3048);
assert.strictEqual(G.convert(10, 'm', 'yd'), 10 / 0.9144);
assert.strictEqual(G.convert(122, 'yd', 'ft'), 366);
assert.strictEqual(G.convert(55, 'yd', 'ft'), 165);
assert.strictEqual(G.convert(120, 'yd', 'm'), 109.728);
assert.strictEqual(G.convert(160 / 3, 'yd', 'ft'), 160);
assert.strictEqual(G.convert(160 / 3, 'yd', 'm'), 48.768);
assert.strictEqual(G.convert(1, 'yd', 'yards'), null);
assert.strictEqual(G.convert('10', 'yd', 'ft'), null);

const yards = G.grid('yd');
const feet = G.grid('ft');
const meters = G.grid('m');
assert.deepStrictEqual(yards, { length: 122, width: 55 });
assert.deepStrictEqual(feet, { length: 366, width: 165 });
assert.strictEqual(meters.length, 122 * 0.9144);
assert.strictEqual(meters.width, 55 * 0.9144);

const limit = G.coneLimit('yd');
assert.strictEqual(limit.length, 120);
assert.strictEqual(limit.width, 160 / 3);
assert.strictEqual(limit.insetLength, 1);
assert.strictEqual(limit.insetWidth, 5 / 6);
assert.strictEqual(G.coneLimit('m').length, 109.728);
assert.strictEqual(G.coneLimit('ft').width, 160);

const box = G.bounds();
assert.strictEqual(box.minX, 1);
assert.strictEqual(box.maxX, 121);
assert.strictEqual(box.minY, 5 / 6);
assert.strictEqual(box.maxY, 55 - 5 / 6);
assert.strictEqual((box.minX + box.maxX) / 2, 61);
assert.strictEqual((box.minY + box.maxY) / 2, 27.5);
assert.strictEqual(G.inside(1, 5 / 6), true);
assert.strictEqual(G.inside(121, 55 - 5 / 6), true);
assert.strictEqual(G.inside(61, 27.5), true);
assert.strictEqual(G.inside(0.5, 27.5), false);
assert.strictEqual(G.inside(122, 27.5), false);
assert.strictEqual(G.inside(61, 0), false);
assert.strictEqual(G.inside(61, 55), false);

const a = { x: 0, y: 0 };
const b = { x: 10, y: 0 };
const straight = { x: 20, y: 0 };
const left = { x: 10, y: 10 };
const right = { x: 10, y: -10 };
assert.deepStrictEqual(G.turn(a, b, straight), { degrees: 0, side: null });
assert.deepStrictEqual(G.turn(a, b, left), { degrees: 90, side: 'left' });
assert.deepStrictEqual(G.turn(a, b, right), { degrees: 90, side: 'right' });
assert.deepStrictEqual(G.turn(a, b, a), { degrees: 180, side: null });
assert.deepStrictEqual(G.turn(a, a, b), { degrees: null, side: null });
assert.strictEqual(G.yardsBetween(a, b), 10);
assert.strictEqual(G.distance(a, b, 'ft'), 30);
assert.strictEqual(G.distance(a, b, 'm'), 9.144);

// 2 to 3, then 3 back to 2, are two corners. The return is a turnaround.
const path = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 10, y: 0 }
];
assert.deepStrictEqual(G.turnsAlong(path), [
  { degrees: 90, side: 'left' },
  { degrees: 180, side: null }
]);

const fit = G.scale(1220, 550);
assert.strictEqual(fit.pxPerYard, 10);
assert.strictEqual(fit.lengthPx, 1220);
assert.strictEqual(fit.widthPx, 550);
const narrow = G.scale(610, 550);
assert.strictEqual(narrow.pxPerYard, 5);
assert.strictEqual(narrow.lengthPx, 610);
assert.strictEqual(narrow.widthPx, 275);
assert.deepStrictEqual(G.toPixels(10, 4, fit.pxPerYard), { x: 100, y: 40 });
assert.strictEqual(G.scale(0, 100), null);
assert.strictEqual(G.toPixels(1, 1, 0), null);

// A 180 keeps a side. The start side is the first turnaround. The next one flips.
const around = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 10, y: 10 },
  { x: 10, y: 0 }
];
assert.deepStrictEqual(G.turnSides(around, 'left'), [
  { degrees: 90, side: 'left' },
  { degrees: 180, side: 'left' }
]);
assert.deepStrictEqual(G.turnSides(around, 'right'), [
  { degrees: 90, side: 'left' },
  { degrees: 180, side: 'right' }
]);
const shuttle = [
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 0, y: 0 },
  { x: 10, y: 0 }
];
assert.deepStrictEqual(G.turnSides(shuttle, 'left'), [
  { degrees: 180, side: 'left' },
  { degrees: 180, side: 'right' }
]);
assert.deepStrictEqual(G.turnSides(shuttle, 'right'), [
  { degrees: 180, side: 'right' },
  { degrees: 180, side: 'left' }
]);
assert.deepStrictEqual(G.turnSides([
  { x: 0, y: 0 },
  { x: 10, y: 0 },
  { x: 20, y: 0 }
], 'right'), [
  { degrees: 0, side: null }
]);
assert.strictEqual(G.startFromSegments([
  { angle: 0, side: null },
  { angle: 180, side: 'right' }
]), 'right');
assert.strictEqual(G.startFromSegments([
  { angle: 180, side: 'left' },
  { angle: 180, side: 'right' }
]), 'left');
assert.strictEqual(G.startFromSegments([{ angle: 90, side: 'left' }]), 'left');

assert.strictEqual(G.editedName('Pro agility', 'Pro agility'), 'Pro agility (edited)');
assert.strictEqual(G.editedName('Pro agility', '  Pro agility  '), 'Pro agility (edited)');
assert.strictEqual(G.editedName('Pro agility', 'Shuttle'), 'Shuttle');
assert.strictEqual(G.editedName('Pro agility (edited)', 'Pro agility (edited)'), 'Pro agility (edited) (edited)');
assert.strictEqual(G.editedName('A'.repeat(80), 'A'.repeat(80)).length, 80);
assert.ok(G.editedName('A'.repeat(80), 'A'.repeat(80)).endsWith(' (edited)'));
assert.strictEqual(G.editedName('Shuttle', 'Lane'), 'Lane');

const ell = G.layoutDrill([
  { n: 1, x: 20, y: 20 },
  { n: 2, x: 40, y: 20 },
  { n: 3, x: 40, y: 40 }
], [
  { from: 1, to: 2, distance: 10, distanceUnit: 'yd', event: '' },
  { from: 2, to: 3, distance: 5, distanceUnit: 'yd', event: 'cut' }
], 'left');
assert.strictEqual(ell.scaled, false);
assert.strictEqual(ell.start, 'left');
assert.strictEqual(ell.segments[0].angle, 0);
assert.strictEqual(ell.segments[0].side, null);
assert.strictEqual(ell.segments[1].angle, 90);
assert.strictEqual(ell.segments[1].side, 'left');
assert.strictEqual(ell.segments[1].event, 'cut');
const c1 = ell.cones[0];
const c2 = ell.cones[1];
const c3 = ell.cones[2];
assert.ok(Math.abs(G.yardsBetween(c1, c2) - 10) < 0.001);
assert.ok(Math.abs(G.yardsBetween(c2, c3) - 5) < 0.001);
assert.ok((c2.x - c1.x) * (c3.y - c2.y) - (c2.y - c1.y) * (c3.x - c2.x) > 0);
assert.ok(ell.cones.every(function (cone) { return G.inside(cone.x, cone.y); }));

const back = G.layoutDrill([
  { n: 1, x: 10, y: 20 },
  { n: 2, x: 30, y: 20 },
  { n: 3, x: 30, y: 20 }
], [
  { from: 1, to: 2, distance: 15, distanceUnit: 'yd', event: '' },
  { from: 2, to: 1, distance: 15, distanceUnit: 'yd', event: '' }
], 'right');
assert.strictEqual(back.segments[1].angle, 180);
assert.strictEqual(back.segments[1].side, 'right');
assert.strictEqual(back.mismatch, false);
assert.ok(Math.abs(G.yardsBetween(back.cones[0], back.cones[1]) - 15) < 0.001);
const longReturn = G.layoutDrill([
  { n: 1, x: 10, y: 20 },
  { n: 2, x: 30, y: 20 }
], [
  { from: 1, to: 2, distance: 15, distanceUnit: 'yd', event: '' },
  { from: 2, to: 1, distance: 40, distanceUnit: 'yd', event: '' }
], 'left');
assert.strictEqual(longReturn.mismatch, true);
assert.ok(Math.abs(G.yardsBetween(longReturn.cones[0], longReturn.cones[1]) - 15) < 0.001);

const huge = G.layoutDrill([
  { n: 1, x: 20, y: 20 },
  { n: 2, x: 40, y: 20 }
], [
  { from: 1, to: 2, distance: 200, distanceUnit: 'yd', event: '' }
], 'left');
assert.strictEqual(huge.scaled, true);
assert.ok(huge.cones.every(function (cone) { return G.inside(cone.x, cone.y); }));
assert.ok(G.yardsBetween(huge.cones[0], huge.cones[1]) < 120.01);
