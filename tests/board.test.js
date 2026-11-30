// Pan/zoom board: edge auto-pan stays one steady speed, including at a corner.
const assert = require('assert');
const B = require('../board.js');

const fake = {
  getBoundingClientRect: function () {
    return { left: 0, top: 0, right: 200, bottom: 200 };
  }
};

const edge = B.edgeVelocity(fake, 10, 100);
assert.strictEqual(edge.x, B.EDGE_SPEED);
assert.strictEqual(edge.y, 0);

const clear = B.edgeVelocity(fake, 100, 100);
assert.deepStrictEqual(clear, { x: 0, y: 0 });

const corner = B.edgeVelocity(fake, 10, 10);
assert.ok(Math.abs(Math.hypot(corner.x, corner.y) - B.EDGE_SPEED) < 0.01, 'corner pace ' + Math.hypot(corner.x, corner.y));
assert.ok(corner.x > 0 && corner.y > 0);

const right = B.edgeVelocity(fake, 190, 100);
assert.strictEqual(right.x, -B.EDGE_SPEED);
const below = B.edgeVelocity(fake, 100, 260);
assert.deepStrictEqual(below, { x: 0, y: 0 });
const beside = B.edgeVelocity(fake, -20, 100);
assert.deepStrictEqual(beside, { x: 0, y: 0 });
assert.ok(B.EDGE_SPEED <= 160, 'auto-pan is not rapid');
assert.ok(B.EDGE_SPEED >= 80, 'auto-pan is not stalled');
assert.strictEqual(B.FLOOR_COLS, 55);
assert.strictEqual(B.FLOOR_ROWS, 122);
assert.strictEqual(B.SQUARE, 24);
assert.strictEqual(B.FLOOR_W, 1320);
assert.strictEqual(B.FLOOR_H, 2928);

console.log('BOARD OK');
