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
  function trim(value) {
    return String(value == null ? '' : value).replace(/^\s+|\s+$/g, '');
  }
  function oppositeSide(side) {
    return side === 'right' ? 'left' : 'right';
  }
  function normalizeStart(side) {
    return side === 'right' ? 'right' : 'left';
  }
  // One side per corner, including a full turnaround.
  // startSide is the side of cone 1 the runner starts on, relative to the
  // first step. Left is counterclockwise. The runner goes around every cone.
  // A straight corner has no side. A partial turn uses the geometric side,
  // which is the way that corner bends. A turnaround has no geometric side,
  // so it uses the current hand. The hand starts as startSide and flips
  // after every turnaround, because reversing swaps left and right. A
  // shuttle therefore cannot come out mirrored.
  function turnSides(points, startSide) {
    var turns = turnsAlong(points);
    var hand = normalizeStart(startSide);
    var out = [];
    var i;
    for (i = 0; i < turns.length; i++) {
      var item = turns[i] || {};
      if (item.degrees == null || item.degrees === 0) {
        out.push({ degrees: item.degrees === 0 ? 0 : null, side: null });
        continue;
      }
      if (item.degrees === 180) {
        out.push({ degrees: 180, side: hand });
        hand = oppositeSide(hand);
        continue;
      }
      out.push({ degrees: item.degrees, side: item.side || hand });
    }
    return out;
  }
  // The first stored turnaround remembers the hand. Each earlier turnaround
  // flipped it once. Drills saved before start was stored can be reopened.
  function startFromSegments(segments) {
    var prior = 0;
    var list = segments || [];
    var i;
    for (i = 0; i < list.length; i++) {
      var seg = list[i];
      if (!seg || Number(seg.angle) !== 180) continue;
      if (seg.side !== 'left' && seg.side !== 'right') {
        prior++;
        continue;
      }
      var side = seg.side;
      while (prior > 0) {
        side = oppositeSide(side);
        prior--;
      }
      return side;
    }
    return 'left';
  }
  // Keep the original when the name changed. Otherwise append " (edited)",
  // shortening the front so the result still fits in 80 characters.
  function editedName(original, typed) {
    var name = trim(typed);
    var base = trim(original);
    if (name !== base) return name;
    var suffix = ' (edited)';
    var next = name + suffix;
    if (next.length > 80) next = name.slice(0, 80 - suffix.length).replace(/\s+$/, '') + suffix;
    return trim(next);
  }
  function round6(value) {
    return Math.round(value * 1000000) / 1000000;
  }
  function clampCone(x, y) {
    var box = bounds();
    var cx = Math.min(box.maxX, Math.max(box.minX, x));
    var cy = Math.min(box.maxY, Math.max(box.minY, y));
    return { x: round6(cx), y: round6(cy) };
  }
  function coneByNumber(cones, n) {
    var i;
    var list = cones || [];
    for (i = 0; i < list.length; i++) {
      if (list[i] && list[i].n === n) return list[i];
    }
    return null;
  }
  // Angles and sides for the path currently on the grid. Null when a corner
  // has no direction (two cones in the same spot).
  function annotateSegments(cones, segments, startSide) {
    var list = segments || [];
    if (!list.length) return [];
    var pts = [];
    var first = coneByNumber(cones, list[0].from);
    if (!first) return null;
    pts.push(first);
    var i;
    for (i = 0; i < list.length; i++) {
      var next = coneByNumber(cones, list[i].to);
      if (!next) return null;
      pts.push(next);
    }
    var sides = turnSides(pts, startSide);
    var out = [];
    for (i = 0; i < list.length; i++) {
      var seg = list[i];
      var turn = i === 0 ? { degrees: 0, side: null } : sides[i - 1];
      if (!turn || turn.degrees == null) return null;
      out.push({
        from: seg.from,
        to: seg.to,
        distance: seg.distance,
        distanceUnit: seg.distanceUnit,
        angle: turn.degrees,
        side: turn.side,
        event: seg.event || ''
      });
    }
    return out;
  }
  // Rebuild cone spots from the typed distances and the turn sides.
  // The first step runs along +x. Later steps turn by the stored angle.
  // A cone that is visited again keeps the spot it was given the first time.
  // The figure is then centered on the inner field. scaled is true when the
  // true distances do not fit in that field.
  function layoutDrill(cones, segments, startSide) {
    var start = normalizeStart(startSide);
    var source = Array.isArray(cones) ? cones : [];
    if (!segments || !segments.length) {
      var kept = [];
      source.forEach(function (cone) {
        if (!cone || !finite(cone.x) || !finite(cone.y)) return;
        var spot = clampCone(cone.x, cone.y);
        kept.push({ n: cone.n, x: spot.x, y: spot.y });
      });
      kept.sort(function (a, b) { return a.n - b.n; });
      return { cones: kept, segments: [], start: start, scaled: false };
    }
    var annotated = annotateSegments(source, segments, start);
    if (!annotated) return null;
    var pos = {};
    var heading = 0;
    var mismatch = false;
    pos[annotated[0].from] = { x: 0, y: 0 };
    var s;
    for (s = 0; s < annotated.length; s++) {
      var seg = annotated[s];
      var deg = seg.angle;
      if (deg > 0 && seg.side === 'left') heading += deg * Math.PI / 180;
      else if (deg > 0 && seg.side === 'right') heading -= deg * Math.PI / 180;
      var yards = toYards(seg.distance, seg.distanceUnit);
      var from = pos[seg.from];
      if (!from || yards == null) return null;
      if (!Object.prototype.hasOwnProperty.call(pos, seg.to)) {
        pos[seg.to] = {
          x: from.x + yards * Math.cos(heading),
          y: from.y + yards * Math.sin(heading)
        };
      } else {
        var dx = pos[seg.to].x - from.x;
        var dy = pos[seg.to].y - from.y;
        var gap = Math.sqrt(dx * dx + dy * dy);
        // A revisit stays on the cone already placed. The typed length has
        // to match that gap, or the saved distance would disagree with it.
        if (Math.abs(gap - yards) > 0.05) mismatch = true;
        if (dx !== 0 || dy !== 0) heading = Math.atan2(dy, dx);
      }
    }
    var keys = Object.keys(pos);
    var minX = Infinity;
    var maxX = -Infinity;
    var minY = Infinity;
    var maxY = -Infinity;
    keys.forEach(function (key) {
      minX = Math.min(minX, pos[key].x);
      maxX = Math.max(maxX, pos[key].x);
      minY = Math.min(minY, pos[key].y);
      maxY = Math.max(maxY, pos[key].y);
    });
    var bw = maxX - minX;
    var bh = maxY - minY;
    var box = bounds();
    var availW = box.maxX - box.minX;
    var availH = box.maxY - box.minY;
    var fit = 1;
    if (bw > availW + EDGE || bh > availH + EDGE) {
      var sx = bw > EDGE ? availW / bw : 1;
      var sy = bh > EDGE ? availH / bh : 1;
      fit = Math.min(sx, sy);
      if (fit < 1) fit *= 0.999;
    }
    var cx = (minX + maxX) / 2;
    var cy = (minY + maxY) / 2;
    var destX = (box.minX + box.maxX) / 2;
    var destY = (box.minY + box.maxY) / 2;
    var placed = keys.map(function (key) {
      var spot = clampCone(destX + (pos[key].x - cx) * fit, destY + (pos[key].y - cy) * fit);
      return { n: Number(key), x: spot.x, y: spot.y };
    });
    placed.sort(function (a, b) { return a.n - b.n; });
    // Angles are taken from the cones after they move, so a saved row matches
    // the picture instead of the rough drawing from before Save.
    var matched = annotateSegments(placed, annotated, start) || annotated;
    return { cones: placed, segments: matched, start: start, scaled: fit < 1, mismatch: mismatch };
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
    toPixels: toPixels,
    turnSides: turnSides,
    startFromSegments: startFromSegments,
    editedName: editedName,
    annotateSegments: annotateSegments,
    layoutDrill: layoutDrill
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WBDrillMath = api;
})(typeof window !== 'undefined' ? window : globalThis);
