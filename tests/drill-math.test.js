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
const remembered = G.annotateSegments(ell.cones, [
  { from: ell.segments[0].from, to: ell.segments[0].to, distance: ell.segments[0].distance, distanceUnit: 'yd', event: '', move: 'shuffle', turn: 'auto' },
  { from: ell.segments[1].from, to: ell.segments[1].to, distance: ell.segments[1].distance, distanceUnit: 'yd', event: '', move: 'backpedal', turn: 'left' }
], 'left');
assert.strictEqual(remembered[0].move, 'shuffle');
assert.strictEqual(remembered[0].turn, 'auto');
assert.strictEqual(remembered[1].move, 'backpedal');
assert.strictEqual(remembered[1].turn, 'left');
const legacy = G.annotateSegments(ell.cones, [
  { from: ell.segments[0].from, to: ell.segments[0].to, distance: ell.segments[0].distance, distanceUnit: 'yd', event: '' }
], 'left');
assert.strictEqual(legacy[0].move, undefined);
assert.strictEqual(legacy[0].turn, undefined);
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

const shape = G.coneShape();
assert.strictEqual(shape.oldWidth, 18);
assert.strictEqual(shape.oldHeight, 20);
assert.strictEqual(shape.width, 11);
assert.strictEqual(shape.height, 12);

// A -> B -> A comes straight back. A -> B -> C weaves around B.
assert.strictEqual(G.routeCorner({ n: 1, x: 0, y: 0 }, { n: 2, x: 10, y: 0 }, { n: 1, x: 0, y: 0 }), 'back');
assert.strictEqual(G.routeCorner({ n: 2, x: 0, y: 0 }, { n: 3, x: 10, y: 0 }, { n: 2, x: 0, y: 0 }), 'back');
assert.strictEqual(G.routeCorner({ n: 1, x: 0, y: 0 }, { n: 2, x: 10, y: 0 }, { n: 3, x: 10, y: 10 }), 'around');
assert.strictEqual(G.routeCorner({ n: 3, x: 10, y: 10 }, { n: 2, x: 10, y: 0 }, { n: 4, x: 20, y: 0 }), 'around');
assert.strictEqual(G.routeCorner({ n: 1, x: 0, y: 0 }, { n: 2, x: 10, y: 0 }, { n: 3, x: 20, y: 0 }), 'straight');
const shuttlePts = [
  { n: 1, x: 0, y: 0 },
  { n: 2, x: 10, y: 0 },
  { n: 3, x: 5, y: 8 },
  { n: 2, x: 10, y: 0 },
  { n: 4, x: 16, y: 4 }
];
assert.strictEqual(G.routeCorner(shuttlePts[0], shuttlePts[1], shuttlePts[2]), 'around');
assert.strictEqual(G.routeCorner(shuttlePts[1], shuttlePts[2], shuttlePts[3]), 'back');
assert.strictEqual(G.routeCorner(shuttlePts[2], shuttlePts[3], shuttlePts[4]), 'around');
const teePts = [
  { n: 1, x: 0, y: 0 },
  { n: 2, x: -10, y: 0 },
  { n: 1, x: 0, y: 0 },
  { n: 3, x: 10, y: 0 },
  { n: 1, x: 0, y: 0 }
];
assert.strictEqual(G.routeCorner(teePts[0], teePts[1], teePts[2]), 'back');
assert.strictEqual(G.routeCorner(teePts[1], teePts[2], teePts[3]), 'straight');
assert.strictEqual(G.routeCorner(teePts[2], teePts[3], teePts[4]), 'back');

function assertRouteClear(points, start) {
  ['left', 'right'].forEach(function (side) {
    const built = G.routeLines(points, side || start);
    assert.ok(built.segments.length > 0, 'route has a line');
    built.segments.forEach(function (seg) {
      points.forEach(function (cone) {
        assert.strictEqual(G.segmentHitsLowerHalf(seg.a, seg.b, cone), false);
      });
    });
  });
}
// Screen space, y down. Separated enough that the triangles do not overlap.
assertRouteClear([
  { n: 1, x: 70, y: 150 },
  { n: 2, x: 190, y: 150 },
  { n: 3, x: 130, y: 70 },
  { n: 2, x: 190, y: 150 },
  { n: 4, x: 250, y: 110 }
], 'left');
assertRouteClear([
  { n: 1, x: 150, y: 120 },
  { n: 2, x: 60, y: 120 },
  { n: 1, x: 150, y: 120 },
  { n: 3, x: 240, y: 120 },
  { n: 1, x: 150, y: 120 }
], 'left');
assertRouteClear([{ n: 1, x: 140, y: 190 }, { n: 2, x: 140, y: 70 }], 'left');
assertRouteClear([{ n: 1, x: 220, y: 180 }, { n: 2, x: 80, y: 60 }], 'left');
assertRouteClear([{ n: 1, x: 230, y: 120 }, { n: 2, x: 70, y: 120 }], 'left');
assertRouteClear([{ n: 1, x: 70, y: 120 }, { n: 2, x: 230, y: 120 }], 'left');
assertRouteClear([{ n: 1, x: 140, y: 70 }, { n: 2, x: 140, y: 190 }], 'left');

function assertFlagClear(cone, next, side) {
  const flag = G.startFlagAt(cone, next, side);
  assert.strictEqual(G.flagHitsCone(flag, cone), false);
  const placed = { x: flag.x - cone.x, y: flag.y - cone.y };
  const dot = placed.x * (next.x - cone.x) + placed.y * (next.y - cone.y);
  assert.ok(dot < 0, 'flag sits behind cone 1');
}
assertFlagClear({ x: 140, y: 180 }, { x: 140, y: 60 }, 'left');
assertFlagClear({ x: 140, y: 180 }, { x: 140, y: 60 }, 'right');
assertFlagClear({ x: 210, y: 180 }, { x: 80, y: 70 }, 'left');
assertFlagClear({ x: 210, y: 180 }, { x: 80, y: 70 }, 'right');
assertFlagClear({ x: 230, y: 120 }, { x: 70, y: 120 }, 'left');
assertFlagClear({ x: 230, y: 120 }, { x: 70, y: 120 }, 'right');
assertFlagClear({ x: 70, y: 120 }, { x: 230, y: 120 }, 'left');

// William's T: up, left, across, back to the stem, home.
// A right start finishes on the opposite side of cone 1. A left start is the mirror.
const teeRun = [
  { n: 1, x: 150, y: 180 },
  { n: 2, x: 150, y: 80 },
  { n: 3, x: 70, y: 80 },
  { n: 4, x: 230, y: 80 },
  { n: 2, x: 150, y: 80 },
  { n: 1, x: 150, y: 180 }
];
function sideOf(plan, cone) {
  return plan.finish.x - cone.x;
}
const rightRun = G.runnerPlan(teeRun, 'right');
const leftRun = G.runnerPlan(teeRun.map(function (p) {
  return { n: p.n, x: 150 - (p.x - 150), y: p.y };
}), 'left');
assert.strictEqual(rightRun.turns[1].kind, 'left');
assert.strictEqual(rightRun.turns[1].degrees, 90);
assert.strictEqual(rightRun.turns[2].kind, 'back');
assert.strictEqual(rightRun.turns[3].kind, 'back');
assert.ok(sideOf(rightRun, teeRun[0]) < 0, 'right start finishes on the left of cone 1');
assert.ok(rightRun.start.x > teeRun[0].x, 'right start stands right of cone 1');
assert.strictEqual(leftRun.turns[1].kind, 'right');
assert.ok(leftRun.start.x < 150, 'left start stands left of cone 1');
assert.ok(sideOf(leftRun, { x: 150, y: 180 }) > 0, 'left start finishes on the right of cone 1');
rightRun.lane.forEach(function (pt, index) {
  if (!rightRun.lane[index + 1]) return;
  teeRun.forEach(function (cone) {
    assert.strictEqual(G.segmentHitsLowerHalf(pt, rightRun.lane[index + 1], cone), false);
  });
});
const shuttleBack = G.runnerPlan([
  { n: 1, x: 40, y: 120 },
  { n: 2, x: 160, y: 120 },
  { n: 1, x: 40, y: 120 }
], 'right');
assert.strictEqual(shuttleBack.turns[1].kind, 'back');
assert.strictEqual(shuttleBack.turns[1].degrees, 180);

function flagClose(points, side) {
  const plan = G.runnerPlan(points, side || 'right');
  const prev = points[points.length - 2];
  const cone = points[points.length - 1];
  const len = Math.hypot(cone.x - prev.x, cone.y - prev.y) || 1;
  const ux = (cone.x - prev.x) / len;
  const uy = (cone.y - prev.y) / len;
  const fx = plan.finishFlag.x - cone.x;
  const fy = plan.finishFlag.y - cone.y;
  const along = fx * ux + fy * uy;
  const shape = G.coneShape();
  const edge = Math.max(
    -shape.tip * uy,
    -shape.half * ux + shape.base * uy,
    shape.half * ux + shape.base * uy
  );
  const past = along - edge;
  assert.ok(past > 0, 'finish flag is past the cone edge, past=' + past);
  assert.ok(past <= shape.width + 4, 'finish flag stays within about one cone-width, past=' + past);
  assert.strictEqual(G.segmentHitsLowerHalf(
    plan.finishFlag,
    { x: plan.finishFlag.x, y: plan.finishFlag.y - G.markShape().finishPole },
    cone
  ), false, 'finish pole misses the cone base');
  return plan;
}
flagClose([{ n: 1, x: 40, y: 100 }, { n: 2, x: 160, y: 100 }]);
flagClose([{ n: 1, x: 160, y: 100 }, { n: 2, x: 40, y: 100 }]);
flagClose([{ n: 1, x: 100, y: 160 }, { n: 2, x: 100, y: 40 }]);
flagClose([{ n: 1, x: 100, y: 40 }, { n: 2, x: 100, y: 160 }]);
const teeFlag = flagClose(teeRun, 'right');
assert.ok(teeFlag.finishFlag.y > teeRun[0].y, 'T-drill finish is past cone 1 along the last leg');
