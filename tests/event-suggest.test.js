// Stopwatch event suggestions are removed with that mode.
const assert = require('assert');
const N = require('../names.js');

assert.strictEqual(N.suggestEventNames, undefined);
assert.deepStrictEqual(N.suggestNames([
  { id: 'w', updatedAt: 2, items: [{ id: 'a', name: 'Goblet Squat' }, { id: 'b', name: 'Bench Press' }] }
], 'gob'), ['Goblet Squat']);
