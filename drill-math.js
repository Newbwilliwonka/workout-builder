/* Speed-drill geometry. No DOM and no network.
   Browser: window.WBDrillMath. Node: require('./drill-math.js').
   Cone positions are yards on a 122 by 55 yard grid. x runs along the length.
   y runs along the width and increases upward: a left turn is counterclockwise.
   The inner field is 120 by 53 1/3 yards, centered, and cones stay inside it. */
(function (root) {
  'use strict';

  var GRID_LENGTH_YD = 122;
  var GRID_WIDTH_YD = 55;
  var LIMIT_LENGTH_YD = 120;
  var LIMIT_WIDTH_YD = 160 / 3;
  // One yard of margin on the length, and 5/6 yard on the width, so the
  // 120 by 53 1/3 field sits in the center of the 122 by 55 grid.
  var INSET_LENGTH_YD = 1;
  var INSET_WIDTH_YD = 5 / 6;
  var METERS_PER_YARD = 0.9144;
  var FEET_PER_YARD = 3;
  var EDGE = 0.000001;

  function finite(value) {
    return typeof value === 'number' && isFinite(value);
  }
  function toYards(value, unit) {
    if (!finite(value)) return null;
    if (unit === 'yd') return value;
    if (unit === 'ft') return value / FEET_PER_YARD;
    if (unit === 'm') return value / METERS_PER_YARD;
    return null;
  }
  function fromYards(yards, unit) {
    if (!finite(yards)) return null;
    if (unit === 'yd') return yards;
    if (unit === 'ft') return yards * FEET_PER_YARD;
    if (unit === 'm') return yards * METERS_PER_YARD;
    return null;
  }
  // Feet and meters use the exact international definitions (1 ft = 0.3048 m),
  // not a yard round-trip, so 1 foot stays 0.3048 meters.
  function convert(value, fromUnit, toUnit) {
    if (!finite(value)) return null;
    if (fromUnit === toUnit && (fromUnit === 'yd' || fromUnit === 'ft' || fromUnit === 'm')) return value;
    if (fromUnit === 'yd' && toUnit === 'ft') return value * FEET_PER_YARD;
    if (fromUnit === 'ft' && toUnit === 'yd') return value / FEET_PER_YARD;
    if (fromUnit === 'yd' && toUnit === 'm') return value * METERS_PER_YARD;
    if (fromUnit === 'm' && toUnit === 'yd') return value / METERS_PER_YARD;
    if (fromUnit === 'ft' && toUnit === 'm') return value * 0.3048;
    if (fromUnit === 'm' && toUnit === 'ft') return value / 0.3048;
    return null;
  }
  function grid(unit) {
    return {
      length: fromYards(GRID_LENGTH_YD, unit),
      width: fromYards(GRID_WIDTH_YD, unit)
    };
  }
  function coneLimit(unit) {
    return {
      length: fromYards(LIMIT_LENGTH_YD, unit),
      width: fromYards(LIMIT_WIDTH_YD, unit),
      insetLength: fromYards(INSET_LENGTH_YD, unit),
      insetWidth: fromYards(INSET_WIDTH_YD, unit)
    };
  }
  function bounds() {
    return {
      minX: INSET_LENGTH_YD,
      maxX: GRID_LENGTH_YD - INSET_LENGTH_YD,
      minY: INSET_WIDTH_YD,
      maxY: GRID_WIDTH_YD - INSET_WIDTH_YD
    };
  }
  function inside(x, y) {
    if (!finite(x) || !finite(y)) return false;
    var box = bounds();
    return x >= box.minX - EDGE && x <= box.maxX + EDGE &&
      y >= box.minY - EDGE && y <= box.maxY + EDGE;
  }
  function yardsBetween(a, b) {
    if (!a || !b || !finite(a.x) || !finite(a.y) || !finite(b.x) || !finite(b.y)) return null;
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function distance(a, b, unit) {
    return fromYards(yardsBetween(a, b), unit);
  }
  function snapDegrees(value) {
    var shown = Math.round(value * 1000) / 1000;
    if (Math.abs(shown - Math.round(shown)) < 0.0005) return Math.round(shown);
    return shown;
  }
  // Turn made at b while traveling a to b to c.
  // 0 is straight, 90 is an L, 180 is a turnaround. side is null at 0 and 180.
  function turn(a, b, c) {
    if (!a || !b || !c) return { degrees: null, side: null };
    var ix = b.x - a.x;
    var iy = b.y - a.y;
    var ox = c.x - b.x;
    var oy = c.y - b.y;
    if (!finite(ix) || !finite(iy) || !finite(ox) || !finite(oy)) return { degrees: null, side: null };
    if (ix === 0 && iy === 0) return { degrees: null, side: null };
    if (ox === 0 && oy === 0) return { degrees: null, side: null };
    var cross = ix * oy - iy * ox;
    var dot = ix * ox + iy * oy;
    var rad = Math.atan2(cross, dot);
    var degrees = snapDegrees(Math.abs(rad) * 180 / Math.PI);
    if (degrees < 0) degrees = 0;
    if (degrees > 180) degrees = 180;
    var side = null;
    if (degrees > 0 && degrees < 180) side = rad > 0 ? 'left' : 'right';
    return { degrees: degrees, side: side };
  }
  // One result per corner. A cone that appears again is just another corner.
  function turnsAlong(points) {
    var out = [];
    var list = points || [];
    for (var i = 1; i < list.length - 1; i++) out.push(turn(list[i - 1], list[i], list[i + 1]));
    return out;
  }
  // Fit the 122 by 55 yard grid inside a drawing box. pxPerYard is uniform.
  function scale(lengthPx, widthPx) {
    if (!finite(lengthPx) || !finite(widthPx) || lengthPx <= 0 || widthPx <= 0) return null;
    var pxPerYard = Math.min(lengthPx / GRID_LENGTH_YD, widthPx / GRID_WIDTH_YD);
    return {
      pxPerYard: pxPerYard,
      lengthPx: GRID_LENGTH_YD * pxPerYard,
      widthPx: GRID_WIDTH_YD * pxPerYard
    };
  }
  function toPixels(x, y, pxPerYard) {
    if (!finite(x) || !finite(y) || !finite(pxPerYard) || pxPerYard <= 0) return null;
    return { x: x * pxPerYard, y: y * pxPerYard };
  }

  var api = {
    GRID_LENGTH_YD: GRID_LENGTH_YD,
    GRID_WIDTH_YD: GRID_WIDTH_YD,
    LIMIT_LENGTH_YD: LIMIT_LENGTH_YD,
    LIMIT_WIDTH_YD: LIMIT_WIDTH_YD,
    INSET_LENGTH_YD: INSET_LENGTH_YD,
    INSET_WIDTH_YD: INSET_WIDTH_YD,
    METERS_PER_YARD: METERS_PER_YARD,
    FEET_PER_YARD: FEET_PER_YARD,
    convert: convert,
    toYards: toYards,
    fromYards: fromYards,
    grid: grid,
    coneLimit: coneLimit,
    bounds: bounds,
    inside: inside,
    yardsBetween: yardsBetween,
    distance: distance,
    turn: turn,
    turnsAlong: turnsAlong,
    scale: scale,
    toPixels: toPixels
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WBDrillMath = api;
})(typeof window !== 'undefined' ? window : globalThis);
