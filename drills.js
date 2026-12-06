/* Speed Skills drill setup. Phone upright: name, units, a 122 by 55 grid,
   numbered cones, and one row per path including a revisit.
   Browser: window.WBDrills. Loaded only on the setup route. */
(function (root) {
  'use strict';

  var G = null;
  var ctx = null;
  var draft = null;
  var originalName = '';
  var editingId = '';
  var preferCones = false;
  var busy = false;
  var life = 0;
  var cam = null;
  var observer = null;
  var pointers = {};
  var active = null;
  var pinch = null;
  var pinched = false;
  var dragging = 0;
  var layoutTries = 0;
  var tool = 'cone';
  var startMark = null;
  var CONE = '#ea580c';
  var PATH = '#2563eb';
  var INK = '#111827';

  function math() {
    G = root.WBDrillMath || G;
    return G;
  }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function trim(value) {
    return String(value == null ? '' : value).replace(/^\s+|\s+$/g, '');
  }
  function finite(value) {
    return typeof value === 'number' && isFinite(value);
  }
  function spin(label) {
    return root.WBSpinner ? WBSpinner.html({ label: label || 'Saving' }) : '';
  }
  function coneByN(n) {
    var i;
    var list = draft && draft.cones || [];
    for (i = 0; i < list.length; i++) if (list[i].n === n) return list[i];
    return null;
  }
  function nextNumber() {
    var n = 0;
    (draft.cones || []).forEach(function (cone) { if (cone.n > n) n = cone.n; });
    return n + 1;
  }
  function pathEnd() {
    if (!draft || !draft.segments.length) {
      return draft && draft.cones.length ? draft.cones[0].n : 0;
    }
    return draft.segments[draft.segments.length - 1].to;
  }
  function pathPoints() {
    if (!draft || !draft.segments.length) return [];
    var first = coneByN(draft.segments[0].from);
    if (!first) return null;
    var pts = [first];
    var i;
    for (i = 0; i < draft.segments.length; i++) {
      var next = coneByN(draft.segments[i].to);
      if (!next) return null;
      pts.push(next);
    }
    return pts;
  }
  function currentTurns() {
    var empty = (draft.segments || []).map(function () { return { degrees: 0, side: null }; });
    var pts = pathPoints();
    if (!pts || pts.length < 3) return empty;
    var sides = math().turnSides(pts, draft.start);
    return draft.segments.map(function (seg, i) {
      if (i === 0) return { degrees: 0, side: null };
      return sides[i - 1] || { degrees: null, side: null };
    });
  }
  function degreeLabel(degrees) {
    if (degrees == null) return '';
    return Math.round(degrees) + '°';
  }
  function angleText(index, turn) {
    if (index === 0 || !turn || turn.degrees == null) return '–';
    return degreeLabel(turn.degrees);
  }
  function defaultUnit() {
    return draft && draft.unit === 'metric' ? 'm' : 'yd';
  }
  function parseDistance(text) {
    var raw = trim(text);
    if (!/^(0|[1-9][0-9]{0,6})(\.[0-9]{1,6})?$/.test(raw)) return null;
    var n = Number(raw);
    if (!(n > 0) || n > 10000) return null;
    return n;
  }
  function formatNum(n) {
    if (!finite(n)) return '';
    return String(Math.round(n * 1000) / 1000);
  }
  function gridCaption() {
    if (!draft || draft.unit !== 'metric') return '122 × 55 yd';
    var box = math().grid('m');
    function one(n) { return String(Math.round(n * 10) / 10); }
    return one(box.length) + ' × ' + one(box.width) + ' m';
  }
  function clampToField(x, y) {
    var box = math().bounds();
    var cx = Math.min(box.maxX, Math.max(box.minX, x));
    var cy = Math.min(box.maxY, Math.max(box.minY, y));
    return { x: Math.round(cx * 1000000) / 1000000, y: Math.round(cy * 1000000) / 1000000 };
  }
  function blank() {
    return { name: '', unit: 'imperial', start: 'left', cones: [], segments: [], error: '' };
  }
  function fromRow(row) {
    var data = row && row.data || {};
    var unit = row && row.unit === 'metric' ? 'metric' : 'imperial';
    var raw = Array.isArray(data.cones) ? data.cones : [];
    var cones = raw.map(function (cone, i) {
      var n = cone && finite(cone.n) ? cone.n : i + 1;
      var x = cone && finite(cone.x) ? cone.x : 24 + i * 14;
      var y = cone && finite(cone.y) ? cone.y : 27.5;
      var spot = clampToField(x, y);
      return { n: n, x: spot.x, y: spot.y };
    });
    var segments = (Array.isArray(data.segments) ? data.segments : []).map(function (seg) {
      var unitName = seg && (seg.distanceUnit === 'ft' || seg.distanceUnit === 'm' || seg.distanceUnit === 'yd')
        ? seg.distanceUnit
        : (unit === 'metric' ? 'm' : 'yd');
      return {
        from: seg.from,
        to: seg.to,
        distanceText: seg && seg.distance != null ? String(seg.distance) : '',
        distanceUnit: unitName,
        event: seg && seg.event ? String(seg.event) : '',
        bad: false
      };
    });
    var start = data.start === 'left' || data.start === 'right'
      ? data.start
      : math().startFromSegments(data.segments);
    return { name: row && row.name ? String(row.name) : '', unit: unit, start: start, cones: cones, segments: segments, error: '' };
  }

  function canvasEl() { return document.getElementById('drill-canvas'); }
  function yardToScreen(x, y) {
    return {
      x: cam.originX + x * cam.pxPerYard,
      y: cam.originY + (math().GRID_WIDTH_YD - y) * cam.pxPerYard
    };
  }
  function screenToYard(sx, sy) {
    return {
      x: (sx - cam.originX) / cam.pxPerYard,
      y: math().GRID_WIDTH_YD - (sy - cam.originY) / cam.pxPerYard
    };
  }
  function fieldPx() {
    var canvas = canvasEl();
    var w = canvas ? canvas.clientWidth : 0;
    var h = canvas ? canvas.clientHeight : 0;
    var fit = math().scale(Math.max(1, w - 16), Math.max(1, h - 16));
    return fit ? fit.pxPerYard : 2;
  }
  function fitField() {
    var canvas = canvasEl();
    if (!canvas || !cam) return;
    var w = canvas.clientWidth;
    var h = canvas.clientHeight;
    var fit = math().scale(Math.max(1, w - 16), Math.max(1, h - 16));
    if (!fit) return;
    cam.pxPerYard = fit.pxPerYard;
    cam.originX = (w - fit.lengthPx) / 2;
    cam.originY = (h - fit.widthPx) / 2;
  }
  function fitCones() {
    if (!draft || !draft.cones.length) return fitField();
    var canvas = canvasEl();
    if (!canvas || !cam) return;
    var minX = Infinity;
    var maxX = -Infinity;
    var minY = Infinity;
    var maxY = -Infinity;
    draft.cones.forEach(function (cone) {
      minX = Math.min(minX, cone.x);
      maxX = Math.max(maxX, cone.x);
      minY = Math.min(minY, cone.y);
      maxY = Math.max(maxY, cone.y);
    });
    var span = Math.max(maxX - minX, maxY - minY, 8);
    var pad = Math.max(4, span * 0.28);
    minX -= pad;
    maxX += pad;
    minY -= pad;
    maxY += pad;
    var w = canvas.clientWidth;
    var h = canvas.clientHeight;
    var worldW = Math.max(maxX - minX, 1);
    var worldH = Math.max(maxY - minY, 1);
    // Leave room for the Fit button and the turn labels.
    var px = Math.min((w - 28) / worldW, (h - 36) / worldH);
    if (!isFinite(px) || px <= 0) return fitField();
    cam.pxPerYard = px;
    var cx = (minX + maxX) / 2;
    var cy = (minY + maxY) / 2;
    cam.originX = w / 2 - cx * px;
    cam.originY = h / 2 - (math().GRID_WIDTH_YD - cy) * px;
  }
  function secondCone() {
    if (!draft) return null;
    if (draft.segments.length) return coneByN(draft.segments[0].to);
    return draft.cones.length > 1 ? draft.cones[1] : null;
  }
  function unit2(x, y) {
    var l = Math.hypot(x, y) || 1;
    return { x: x / l, y: y / l };
  }
  function add2(a, b, s) {
    return { x: a.x + b.x * s, y: a.y + b.y * s };
  }
  // Screen y grows downward. For a left turn the cone stays on the athlete's
  // left, so the path sits on the athlete's right of the direction of travel.
  function pathSide(dir, side) {
    if (side === 'right') return { x: dir.y, y: -dir.x };
    return { x: -dir.y, y: dir.x };
  }
  function startScreen() {
    if (startMark) return startMark;
    if (!draft || !draft.cones.length || !cam) return null;
    var c1 = draft.cones[0];
    var base = yardToScreen(c1.x, c1.y);
    var c2 = secondCone();
    var dir = { x: 1, y: 0 };
    if (c2) {
      var next = yardToScreen(c2.x, c2.y);
      dir = unit2(next.x - base.x, next.y - base.y);
    }
    var off = pathSide(dir, draft.start === 'right' ? 'right' : 'left');
    return { x: base.x - dir.x * 14 + off.x * 14, y: base.y - dir.y * 14 + off.y * 14 };
  }
  function sideFromPoint(sx, sy) {
    if (!draft || !draft.cones.length) return draft ? draft.start : 'left';
    var c1 = draft.cones[0];
    var c2 = secondCone();
    var base = yardToScreen(c1.x, c1.y);
    var dirx = 1;
    var diry = 0;
    if (c2) {
      var next = yardToScreen(c2.x, c2.y);
      dirx = next.x - base.x;
      diry = next.y - base.y;
    }
    // Screen y grows downward. A point below an eastbound leg is the
    // athlete's side when the cone stays on the left.
    var cross = dirx * (sy - base.y) - diry * (sx - base.x);
    if (cross === 0) return draft.start;
    return cross > 0 ? 'left' : 'right';
  }
  function hitCone(sx, sy) {
    var best = null;
    var bestD = 22;
    (draft.cones || []).forEach(function (cone) {
      var p = yardToScreen(cone.x, cone.y);
      var d = Math.hypot(p.x - sx, p.y - sy);
      if (d <= bestD) {
        best = cone;
        bestD = d;
      }
    });
    return best;
  }

  function drawGrid(ctx2, w, h) {
    ctx2.clearRect(0, 0, w, h);
    ctx2.fillStyle = '#f8fafc';
    ctx2.fillRect(0, 0, w, h);
    var origin = yardToScreen(0, math().GRID_WIDTH_YD);
    var far = yardToScreen(math().GRID_LENGTH_YD, 0);
    var left = Math.min(origin.x, far.x);
    var top = Math.min(origin.y, far.y);
    var gw = Math.abs(far.x - origin.x);
    var gh = Math.abs(far.y - origin.y);
    ctx2.save();
    ctx2.beginPath();
    ctx2.rect(left, top, gw, gh);
    ctx2.clip();
    var fine = cam.pxPerYard >= 4;
    var x;
    var y;
    function vline(at, style, width) {
      var p = yardToScreen(at, 0);
      var q = yardToScreen(at, math().GRID_WIDTH_YD);
      ctx2.beginPath();
      ctx2.strokeStyle = style;
      ctx2.lineWidth = width;
      ctx2.moveTo(p.x + 0.5, p.y);
      ctx2.lineTo(q.x + 0.5, q.y);
      ctx2.stroke();
    }
    function hline(at, style, width) {
      var p2 = yardToScreen(0, at);
      var q2 = yardToScreen(math().GRID_LENGTH_YD, at);
      ctx2.beginPath();
      ctx2.strokeStyle = style;
      ctx2.lineWidth = width;
      ctx2.moveTo(p2.x, p2.y + 0.5);
      ctx2.lineTo(q2.x, q2.y + 0.5);
      ctx2.stroke();
    }
    if (fine) {
      for (x = 0; x <= math().GRID_LENGTH_YD; x += 1) vline(x, '#e7eef5', 1);
      for (y = 0; y <= math().GRID_WIDTH_YD; y += 1) hline(y, '#e7eef5', 1);
    }
    for (x = 0; x <= math().GRID_LENGTH_YD; x += 5) vline(x, '#d5dee8', 1);
    for (y = 0; y <= math().GRID_WIDTH_YD; y += 5) hline(y, '#d5dee8', 1);
    ctx2.restore();
    ctx2.strokeStyle = '#334155';
    ctx2.lineWidth = 1;
    ctx2.strokeRect(left + 0.5, top + 0.5, Math.max(0, gw - 1), Math.max(0, gh - 1));
  }
  function externalTangent(c1, r1, c2, r2, hint) {
    var dx = c2.x - c1.x;
    var dy = c2.y - c1.y;
    var dist = Math.hypot(dx, dy) || 1;
    var ang = Math.atan2(dy, dx);
    var hx = hint ? hint.x : 0;
    var hy = hint ? hint.y : 1;
    var cosB = (r1 - r2) / dist;
    if (cosB > 1 || cosB < -1) {
      var n0 = unit2(hx, hy);
      return {
        a: { x: c1.x + n0.x * r1, y: c1.y + n0.y * r1 },
        b: { x: c2.x + n0.x * r2, y: c2.y + n0.y * r2 },
        n: n0
      };
    }
    var beta = Math.acos(cosB);
    var nA = { x: Math.cos(ang + beta), y: Math.sin(ang + beta) };
    var nB = { x: Math.cos(ang - beta), y: Math.sin(ang - beta) };
    var n = (nA.x * hx + nA.y * hy) >= (nB.x * hx + nB.y * hy) ? nA : nB;
    return {
      a: { x: c1.x + n.x * r1, y: c1.y + n.y * r1 },
      b: { x: c2.x + n.x * r2, y: c2.y + n.y * r2 },
      n: n
    };
  }
  function sweepArc(a0, a1, left) {
    var d = a1 - a0;
    if (left) {
      while (d >= 0) d -= Math.PI * 2;
    } else {
      while (d <= 0) d += Math.PI * 2;
    }
    return d;
  }
  function drawArrow(ctx2, a, b) {
    var dx = b.x - a.x;
    var dy = b.y - a.y;
    var len = Math.hypot(dx, dy);
    if (len < 28) return;
    var ux = dx / len;
    var uy = dy / len;
    var x = a.x + dx * 0.78;
    var y = a.y + dy * 0.78;
    ctx2.beginPath();
    ctx2.fillStyle = PATH;
    ctx2.moveTo(x + ux * 7, y + uy * 7);
    ctx2.lineTo(x - ux * 5 + uy * 4.5, y - uy * 5 - ux * 4.5);
    ctx2.lineTo(x - ux * 5 - uy * 4.5, y - uy * 5 + ux * 4.5);
    ctx2.closePath();
    ctx2.fill();
  }
  function drawStartFlag(ctx2, x, y) {
    ctx2.save();
    ctx2.strokeStyle = '#15803d';
    ctx2.fillStyle = '#15803d';
    ctx2.lineWidth = 1.7;
    ctx2.lineCap = 'round';
    ctx2.lineJoin = 'round';
    ctx2.beginPath();
    ctx2.moveTo(x, y);
    ctx2.lineTo(x, y - 16);
    ctx2.stroke();
    ctx2.beginPath();
    ctx2.moveTo(x, y - 16);
    ctx2.lineTo(x + 11, y - 11.5);
    ctx2.lineTo(x, y - 7);
    ctx2.closePath();
    ctx2.fill();
    ctx2.restore();
  }
  function drawFinishFlag(ctx2, x, y) {
    ctx2.save();
    ctx2.strokeStyle = INK;
    ctx2.lineWidth = 1.6;
    ctx2.lineCap = 'round';
    ctx2.beginPath();
    ctx2.moveTo(x, y);
    ctx2.lineTo(x, y - 18);
    ctx2.stroke();
    var s = 3.1;
    var cols = 4;
    var rows = 3;
    var r;
    var c;
    for (r = 0; r < rows; r++) {
      for (c = 0; c < cols; c++) {
        ctx2.fillStyle = (r + c) % 2 ? '#fff' : INK;
        ctx2.fillRect(x + c * s, y - 18 + r * s, s, s);
      }
    }
    ctx2.lineWidth = 0.8;
    ctx2.strokeRect(x, y - 18, cols * s, rows * s);
    ctx2.restore();
  }
  function drawFieldChrome(ctx2, w, h) {
    var px = cam.pxPerYard * (draft && draft.unit === 'metric' ? (5 / 0.9144) : 5);
    var label = draft && draft.unit === 'metric' ? '5 m' : '5 yd';
    ctx2.save();
    ctx2.fillStyle = '#1f2937';
    ctx2.strokeStyle = '#1f2937';
    ctx2.lineWidth = 1.5;
    ctx2.lineCap = 'butt';
    ctx2.font = '600 12px system-ui, sans-serif';
    if (px >= 16 && px <= w * 0.42) {
      ctx2.beginPath();
      ctx2.moveTo(10, 16);
      ctx2.lineTo(10 + px, 16);
      ctx2.moveTo(10, 12);
      ctx2.lineTo(10, 20);
      ctx2.moveTo(10 + px, 12);
      ctx2.lineTo(10 + px, 20);
      ctx2.stroke();
      ctx2.textAlign = 'left';
      ctx2.textBaseline = 'middle';
      ctx2.fillText(label, 18 + px, 16);
    }
    ctx2.textAlign = 'right';
    ctx2.textBaseline = 'bottom';
    ctx2.fillText(gridCaption(), w - 8, h - 6);
    ctx2.restore();
  }
  function drawCone(ctx2, cone, floatIt) {
    var p = yardToScreen(cone.x, cone.y);
    var y = floatIt ? p.y - 40 : p.y;
    if (floatIt) {
      ctx2.beginPath();
      ctx2.arc(p.x, p.y, 3, 0, Math.PI * 2);
      ctx2.fillStyle = CONE;
      ctx2.fill();
    }
    ctx2.beginPath();
    ctx2.moveTo(p.x, y - 12);
    ctx2.lineTo(p.x - 9, y + 8);
    ctx2.lineTo(p.x + 9, y + 8);
    ctx2.closePath();
    ctx2.fillStyle = CONE;
    ctx2.fill();
    ctx2.fillStyle = INK;
    ctx2.font = '700 13px system-ui, sans-serif';
    ctx2.textAlign = 'left';
    ctx2.textBaseline = 'middle';
    ctx2.fillText(String(cone.n), p.x + 12, y + 2);
  }
  function draw() {
    var canvas = canvasEl();
    if (!canvas || !draft || !cam) return;
    var w = canvas.clientWidth;
    var h = canvas.clientHeight;
    if (!w || !h) return;
    var dpr = Math.min(root.devicePixelRatio || 1, 2);
    var ctx2 = canvas.getContext('2d');
    var bw = Math.round(w * dpr);
    var bh = Math.round(h * dpr);
    if (canvas.width !== bw || canvas.height !== bh) {
      canvas.width = bw;
      canvas.height = bh;
    }
    ctx2.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawGrid(ctx2, w, h);
    startMark = null;
    var pts = pathPoints();
    if (pts && pts.length >= 2) drawRoute(ctx2, pts);
    else if (draft.cones.length) {
      startMark = startScreen();
      if (startMark) drawStartFlag(ctx2, startMark.x, startMark.y);
    }
    (draft.cones || []).forEach(function (cone) {
      if (cone.n !== dragging) drawCone(ctx2, cone, false);
    });
    if (dragging) {
      var held = coneByN(dragging);
      if (held) drawCone(ctx2, held, true);
    }
    drawFieldChrome(ctx2, w, h);
  }
  function drawRoute(ctx2, pts) {
    var turns = currentTurns();
    var S = [];
    var i;
    for (i = 0; i < pts.length; i++) S.push(yardToScreen(pts[i].x, pts[i].y));
    var n = S.length;
    var dirs = [];
    for (i = 0; i < n - 1; i++) dirs.push(unit2(S[i + 1].x - S[i].x, S[i + 1].y - S[i].y));
    var seen = {};
    var corners = [];
    for (i = 0; i < n; i++) corners.push(null);
    for (i = 1; i < n - 1; i++) {
      var turn = turns[i] || {};
      var deg = turn.degrees || 0;
      if (!(deg > 0)) {
        corners[i] = { kind: 'straight', R: 0, pass: 0, side: null };
      } else if (deg === 180) {
        corners[i] = { kind: 'plant', R: 6, pass: 0, side: turn.side === 'right' ? 'right' : 'left' };
      } else {
        var pass = seen[pts[i].n] || 0;
        seen[pts[i].n] = pass + 1;
        corners[i] = {
          kind: 'wrap',
          R: pass === 0 ? 12 : 23,
          pass: pass,
          side: turn.side === 'right' ? 'right' : 'left'
        };
      }
    }
    function hintFor(seg) {
      if (seg === 0) return pathSide(dirs[0], draft.start === 'right' ? 'right' : 'left');
      var leftBehind = corners[seg];
      if (leftBehind && leftBehind.kind === 'plant') {
        var approach = pathSide(dirs[seg - 1], leftBehind.side);
        return { x: -approach.x, y: -approach.y };
      }
      if (leftBehind && leftBehind.side) return pathSide(dirs[seg], leftBehind.side);
      return pathSide(dirs[seg], draft.start === 'right' ? 'right' : 'left');
    }
    var legs = [];
    for (i = 0; i < n - 1; i++) {
      var rArr = (i < n - 2 && corners[i + 1]) ? corners[i + 1].R : 0;
      var rDep = (i > 0 && corners[i]) ? corners[i].R : 0;
      if (i === 0) rDep = rArr || 10;
      if (i === n - 2) rArr = rDep || 10;
      legs.push(externalTangent(S[i], rDep, S[i + 1], rArr, hintFor(i)));
    }
    ctx2.save();
    ctx2.strokeStyle = PATH;
    ctx2.lineWidth = 2.25;
    ctx2.lineJoin = 'round';
    ctx2.lineCap = 'round';
    for (i = 0; i < legs.length; i++) {
      ctx2.beginPath();
      ctx2.moveTo(legs[i].a.x, legs[i].a.y);
      ctx2.lineTo(legs[i].b.x, legs[i].b.y);
      ctx2.stroke();
      drawArrow(ctx2, legs[i].a, legs[i].b);
    }
    for (i = 1; i < n - 1; i++) {
      var corner = corners[i];
      if (!corner || corner.kind === 'straight' || !corner.R) continue;
      var incoming = legs[i - 1].b;
      var outgoing = legs[i].a;
      var a0 = Math.atan2(incoming.y - S[i].y, incoming.x - S[i].x);
      var a1 = Math.atan2(outgoing.y - S[i].y, outgoing.x - S[i].x);
      var left = corner.side !== 'right';
      var delta = sweepArc(a0, a1, left);
      ctx2.beginPath();
      ctx2.strokeStyle = PATH;
      ctx2.lineWidth = 2.25;
      ctx2.arc(S[i].x, S[i].y, corner.R, a0, a0 + delta, delta < 0);
      ctx2.stroke();
      ctx2.strokeStyle = '#c2410c';
      ctx2.lineWidth = 2;
      ctx2.lineCap = 'round';
      if (corner.kind === 'plant') {
        var back = add2(S[i], dirs[i - 1], -18);
        var approach = pathSide(dirs[i - 1], corner.side);
        var p1 = add2(back, approach, 6);
        var p2 = add2(back, approach, -6);
        var oa0 = Math.atan2(p1.y - back.y, p1.x - back.x);
        var oa1 = Math.atan2(p2.y - back.y, p2.x - back.x);
        var od = sweepArc(oa0, oa1, !left);
        ctx2.beginPath();
        ctx2.arc(back.x, back.y, 6, oa0, oa0 + od, od < 0);
        ctx2.stroke();
      } else {
        var radius = corner.pass > 0 ? 17.5 : 18.2;
        var span = corner.pass > 0 ? (68 * Math.PI / 180) : (2 * Math.acos(Math.max(-1, Math.min(1, 1 - 5.5 / 18.2))));
        var mid = a0 + delta / 2 + Math.PI;
        ctx2.beginPath();
        ctx2.arc(S[i].x, S[i].y, radius, mid - span / 2, mid + span / 2, false);
        ctx2.stroke();
      }
    }
    var d0 = dirs[0];
    var n0 = legs[0].n;
    startMark = add2(add2(S[0], d0, -14), n0, 12);
    drawStartFlag(ctx2, startMark.x, startMark.y);
    var last = legs[legs.length - 1];
    var dL = dirs[dirs.length - 1];
    var tip = add2(S[n - 1], dL, 22);
    var across = { x: -dL.y, y: dL.x };
    ctx2.save();
    ctx2.setLineDash([3, 3]);
    ctx2.strokeStyle = INK;
    ctx2.lineWidth = 1.25;
    ctx2.beginPath();
    ctx2.moveTo(tip.x - across.x * 12, tip.y - across.y * 12);
    ctx2.lineTo(tip.x + across.x * 12, tip.y + across.y * 12);
    ctx2.stroke();
    ctx2.restore();
    var flagAt = add2(tip, last.n, 16);
    drawFinishFlag(ctx2, flagAt.x, flagAt.y);
    ctx2.restore();
  }
  function paintAngles() {
    var turns = currentTurns();
    turns.forEach(function (turn, i) {
      var el = document.getElementById('drill-angle-' + i);
      if (el) el.textContent = angleText(i, turn);
    });
  }

  function toolIcon(kind) {
    if (kind === 'cone') {
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" d="M12 4.5 19.5 19H4.5z"/></svg>';
    }
    if (kind === 'hurdle') {
      // Tweaked option B. Bar x=3 to 21. Posts inset 2.0 and 1.6.
      // Feet on the near (left) approach side only, 3.5 and 3.1 units.
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M3 11 21 5M5 10.3v7.7M1.5 18H5M19.4 5.5v7.5M16.3 13h3.1"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" d="M7 20.5V4.2M7 4.8h8.2L12.8 8.4 15.2 12H7"/></svg>';
  }
  function fitIcon() {
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M9 4.5H5.2V8.2M15 4.5h3.8V8.2M18.8 15.8V19.5H15M9 19.5H5.2v-3.7"/></svg>';
  }
  function unitSwitch(i, unit) {
    if (draft.unit === 'metric') {
      return '<div class="seg sq seg-fit" aria-label="Meters"><button type="button" class="on" tabindex="-1">m</button></div>';
    }
    return '<div class="seg sq seg-fit" role="group" aria-label="Yards or feet">' +
      '<button type="button" data-du="' + i + '" data-v="yd"' + (unit === 'yd' ? ' class="on"' : '') + '>yd</button>' +
      '<button type="button" data-du="' + i + '" data-v="ft"' + (unit === 'ft' ? ' class="on"' : '') + '>ft</button></div>';
  }
  function html() {
    var turns = currentTurns();
    var h = '';
    h += '<label for="drill-name">Drill name</label>';
    h += '<input id="drill-name" maxlength="80" autocomplete="off" placeholder="e.g. 5-10-5 shuttle" value="' + esc(draft.name) + '">';
    h += '<label id="drill-units-label">Units</label>';
    h += '<div class="seg sq" role="group" aria-labelledby="drill-units-label">';
    h += '<button type="button" data-unit="imperial"' + (draft.unit === 'imperial' ? ' class="on"' : '') + '>Imperial (yards, feet)</button>';
    h += '<button type="button" data-unit="metric"' + (draft.unit === 'metric' ? ' class="on"' : '') + '>Metric (meters)</button></div>';
    h += '<div class="drill-canvas-wrap">';
    h += '<canvas id="drill-canvas" aria-label="Drill grid"></canvas>';
    h += '<button type="button" id="drill-fit">' + fitIcon() + 'Fit</button></div>';
    h += '<div class="seg sq drill-tools" role="group" aria-label="Tools">';
    h += '<button type="button" id="drill-tool-cone"' + (tool === 'cone' ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + '>' + toolIcon('cone') + '<span>Cone</span></button>';
    h += '<button type="button" id="drill-tool-hurdle"' + (tool === 'hurdle' ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + '>' + toolIcon('hurdle') + '<span>Hurdle</span></button>';
    h += '<button type="button" id="drill-start-side">' + toolIcon('flag') + '<span>Start side</span></button>';
    h += '</div>';
    if (draft.segments.length) {
      h += '<div class="drill-laps">';
      h += '<div class="drill-lap-head"><span>Lap</span><span>Distance</span><span>Angle</span></div>';
      draft.segments.forEach(function (seg, i) {
        var unit = seg.distanceUnit === 'ft' ? 'ft' : (draft.unit === 'metric' ? 'm' : 'yd');
        var distCls = 'deci drill-dist' + (seg.bad ? ' is-empty' : '');
        h += '<div class="drill-lap">';
        h += '<span class="drill-lap-name">' + esc(seg.from) + ' → ' + esc(seg.to) + '</span>';
        h += '<span class="drill-lap-dist"><input class="' + distCls + '" id="drill-dist-' + i + '" data-dist="' + i + '" inputmode="decimal" autocomplete="off" aria-label="Distance from cone ' + esc(seg.from) + ' to cone ' + esc(seg.to) + '" value="' + esc(seg.distanceText) + '">';
        h += unitSwitch(i, unit) + '</span>';
        h += '<span class="drill-angle" id="drill-angle-' + i + '" aria-label="Turn angle">' + esc(angleText(i, turns[i])) + '</span>';
        h += '</div>';
        h += '<input class="drill-event" id="drill-event-' + i + '" data-event="' + i + '" maxlength="80" autocomplete="off" placeholder="Event (optional)" aria-label="Event from cone ' + esc(seg.from) + ' to cone ' + esc(seg.to) + '" value="' + esc(seg.event) + '">';
      });
      h += '</div>';
    }
    h += '<p class="errs" id="drill-error"' + (draft.error ? '' : ' hidden') + '>' + esc(draft.error || '') + '</p>';
    h += '<div class="drill-savebar">';
    if (editingId) h += '<button type="button" id="drill-save-new">Save as new</button>';
    h += '<button type="button" class="pri" id="drill-save">Save</button></div>';
    if (busy) h += '<div class="drill-wait" id="drill-wait">' + spin('Saving') + '</div>';
    return h;
  }
  function syncFromDom() {
    if (!draft) return;
    var name = document.getElementById('drill-name');
    if (name) draft.name = name.value;
    var i;
    for (i = 0; i < draft.segments.length; i++) {
      var dist = document.getElementById('drill-dist-' + i);
      var ev = document.getElementById('drill-event-' + i);
      if (dist) draft.segments[i].distanceText = dist.value;
      if (ev) draft.segments[i].event = ev.value;
    }
  }
  function paint() {
    var rootEl = document.getElementById('drill-setup');
    if (!rootEl || !draft) return;
    rootEl.classList.toggle('is-busy', !!busy);
    rootEl.setAttribute('aria-busy', busy ? 'true' : 'false');
    rootEl.innerHTML = html();
    layoutTries = 0;
    requestAnimationFrame(layoutCam);
  }
  function layoutCam() {
    if (!draft) return;
    var canvas = canvasEl();
    if (!canvas || !canvas.clientWidth) {
      if (layoutTries++ < 8) requestAnimationFrame(layoutCam);
      return;
    }
    layoutTries = 0;
    if (observer) observer.disconnect();
    observer = new root.ResizeObserver(function () { draw(); });
    observer.observe(canvas);
    if (!cam) {
      cam = { pxPerYard: 1, originX: 0, originY: 0 };
      if (preferCones && draft.cones.length) fitCones();
      else fitField();
    }
    if (!canvas.__bound) {
      canvas.__bound = true;
      canvas.addEventListener('pointerdown', onPointerDown);
      canvas.addEventListener('pointermove', onPointerMove);
      canvas.addEventListener('pointerup', onPointerUp);
      canvas.addEventListener('pointercancel', onPointerCancel);
      canvas.addEventListener('contextmenu', function (ev) { ev.preventDefault(); });
    }
    draw();
  }
  function localPoint(e) {
    var rect = canvasEl().getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top, cx: e.clientX, cy: e.clientY };
  }
  function onPointerDown(e) {
    if (busy || !cam || !draft) return;
    if (e.cancelable) e.preventDefault();
    // A new primary contact means the previous pinch has ended, even if a
    // touchend never arrived.
    if (e.isPrimary && !pointers[e.pointerId] && Object.keys(pointers).length) {
      pointers = {};
      pinched = false;
      pinch = null;
      active = null;
      dragging = 0;
    }
    try { canvasEl().setPointerCapture(e.pointerId); } catch (err) {}
    var p = localPoint(e);
    pointers[e.pointerId] = p;
    if (Object.keys(pointers).length >= 2) {
      pinched = true;
      active = null;
      dragging = 0;
      pinch = null;
      applyPinch();
      return;
    }
    var mark = startScreen();
    var kind = 'empty';
    var coneN = 0;
    if (mark && Math.hypot(mark.x - p.x, mark.y - p.y) <= 22) kind = 'start';
    else {
      var hit = hitCone(p.x, p.y);
      if (hit) {
        kind = 'cone';
        coneN = hit.n;
      }
    }
    active = { id: e.pointerId, x: p.x, y: p.y, kind: kind, moved: false, coneN: coneN };
  }
  function applyPinch() {
    var ids = Object.keys(pointers);
    if (ids.length < 2 || !cam) return;
    var a = pointers[ids[0]];
    var b = pointers[ids[1]];
    var dist = Math.max(1, Math.hypot(b.cx - a.cx, b.cy - a.cy));
    var rect = canvasEl().getBoundingClientRect();
    var sx = (a.cx + b.cx) / 2 - rect.left;
    var sy = (a.cy + b.cy) / 2 - rect.top;
    if (!pinch) {
      pinch = { dist: dist, px: cam.pxPerYard, yard: screenToYard(sx, sy) };
      return;
    }
    var next = Math.max(fieldPx() * 0.8, Math.min(48, pinch.px * (dist / pinch.dist)));
    cam.pxPerYard = next;
    cam.originX = sx - pinch.yard.x * next;
    cam.originY = sy - (math().GRID_WIDTH_YD - pinch.yard.y) * next;
    draw();
  }
  function moveCone(n, sx, sy) {
    var cone = coneByN(n);
    if (!cone) return;
    var yard = screenToYard(sx, sy);
    var spot = clampToField(yard.x, yard.y);
    cone.x = spot.x;
    cone.y = spot.y;
    dragging = n;
    draw();
    paintAngles();
  }
  function onPointerMove(e) {
    if (!pointers[e.pointerId] || busy) return;
    if (e.cancelable) e.preventDefault();
    pointers[e.pointerId] = localPoint(e);
    if (Object.keys(pointers).length >= 2) {
      pinched = true;
      active = null;
      dragging = 0;
      applyPinch();
      return;
    }
    if (!active || String(active.id) !== String(e.pointerId)) return;
    var p = pointers[e.pointerId];
    if (Math.hypot(p.x - active.x, p.y - active.y) >= 8) active.moved = true;
    if (!active.moved) return;
    if (active.kind === 'cone') moveCone(active.coneN, p.x, p.y);
    else if (active.kind === 'start') {
      draft.start = sideFromPoint(p.x, p.y);
      draw();
      paintAngles();
    }
  }
  function placeCone(yard) {
    if (tool !== 'cone') return;
    if (draft.cones.length >= 40) {
      draft.error = 'Too many cones.';
      paint();
      return;
    }
    if (draft.segments.length >= 80) {
      draft.error = 'Too many segments.';
      paint();
      return;
    }
    var spot = clampToField(yard.x, yard.y);
    var n = nextNumber();
    var from = 0;
    if (draft.segments.length) from = draft.segments[draft.segments.length - 1].to;
    else if (draft.cones.length) from = draft.cones[0].n;
    draft.cones.push({ n: n, x: spot.x, y: spot.y });
    if (from && from !== n) {
      draft.segments.push({ from: from, to: n, distanceText: '', distanceUnit: defaultUnit(), event: '', bad: false });
    }
    draft.error = '';
    paint();
  }
  function addRevisit(n) {
    var from = pathEnd();
    if (!from || from === n) return;
    if (draft.segments.length >= 80) {
      draft.error = 'Too many segments.';
      paint();
      return;
    }
    draft.segments.push({ from: from, to: n, distanceText: '', distanceUnit: defaultUnit(), event: '', bad: false });
    draft.error = '';
    paint();
  }
  function onPointerCancel(e) {
    delete pointers[e.pointerId];
    if (active && String(active.id) === String(e.pointerId)) active = null;
    dragging = 0;
    pinch = null;
    if (!Object.keys(pointers).length) pinched = false;
    draw();
  }
  function onPointerUp(e) {
    var p = pointers[e.pointerId];
    delete pointers[e.pointerId];
    if (pinched) {
      active = null;
      dragging = 0;
      pinch = null;
      if (!Object.keys(pointers).length) pinched = false;
      draw();
      return;
    }
    if (!active || String(active.id) !== String(e.pointerId)) return;
    var act = active;
    active = null;
    dragging = 0;
    if (!draft) return;
    if (act.moved) {
      draw();
      paintAngles();
      return;
    }
    if (act.kind === 'start') {
      draft.start = draft.start === 'left' ? 'right' : 'left';
      draw();
      paintAngles();
      return;
    }
    if (act.kind === 'cone') {
      addRevisit(act.coneN);
      return;
    }
    var at = p || { x: act.x, y: act.y };
    placeCone(screenToYard(at.x, at.y));
  }

  function setUnit(next) {
    if ((next !== 'imperial' && next !== 'metric') || !draft || draft.unit === next || busy) return;
    syncFromDom();
    draft.segments.forEach(function (seg) {
      var target = next === 'metric' ? 'm' : 'yd';
      var n = parseDistance(seg.distanceText);
      if (n != null && seg.distanceUnit !== target) {
        var converted = math().convert(n, seg.distanceUnit, target);
        if (converted != null) seg.distanceText = formatNum(converted);
      }
      seg.distanceUnit = target;
    });
    draft.unit = next;
    paint();
  }
  function setSegmentUnit(i, target) {
    if (!draft || draft.unit !== 'imperial' || busy) return;
    if (target !== 'yd' && target !== 'ft') return;
    syncFromDom();
    var seg = draft.segments[i];
    if (!seg || seg.distanceUnit === target) return;
    var n = parseDistance(seg.distanceText);
    if (n != null) {
      var converted = math().convert(n, seg.distanceUnit, target);
      if (converted != null) seg.distanceText = formatNum(converted);
    }
    seg.distanceUnit = target;
    paint();
  }
  function onClick(e) {
    if (busy || !draft) return;
    var t = e.target.closest('button');
    if (!t) return;
    if (t.id === 'drill-fit') {
      if (draft.cones.length) fitCones();
      else fitField();
      draw();
      return;
    }
    if (t.id === 'drill-save') return save(false);
    if (t.id === 'drill-save-new') return save(true);
    if (t.id === 'drill-tool-cone' || t.id === 'drill-tool-hurdle') {
      tool = t.id === 'drill-tool-hurdle' ? 'hurdle' : 'cone';
      paint();
      return;
    }
    if (t.id === 'drill-start-side') {
      draft.start = draft.start === 'left' ? 'right' : 'left';
      draw();
      paintAngles();
      return;
    }
    if (t.dataset.unit) return setUnit(t.dataset.unit);
    if (t.dataset.du != null) return setSegmentUnit(Number(t.dataset.du), t.dataset.v);
  }
  function onInput(e) {
    if (busy || !draft) return;
    var t = e.target;
    if (t.id === 'drill-name') draft.name = t.value;
    if (t.dataset && t.dataset.dist != null) {
      draft.segments[Number(t.dataset.dist)].distanceText = t.value;
      t.classList.remove('is-empty');
    }
    if (t.dataset && t.dataset.event != null) draft.segments[Number(t.dataset.event)].event = t.value;
  }
  function fail(message) {
    draft.error = message;
    paint();
  }
  function save(asNew) {
    if (busy || !draft) return;
    syncFromDom();
    var name = asNew ? math().editedName(originalName, draft.name) : trim(draft.name);
    if (!name || name.indexOf('@') >= 0) return fail('Name this drill.');
    if (name.length > 80) return fail('That name is too long.');
    if (draft.cones.length < 2 || !draft.segments.length) return fail('Place at least two cones.');
    var parsed = [];
    var missing = false;
    draft.segments.forEach(function (seg) {
      var distance = parseDistance(seg.distanceText);
      var eventName = trim(seg.event);
      seg.bad = distance == null;
      if (distance == null) missing = true;
      seg.badEvent = eventName.length > 80 || eventName.indexOf('@') >= 0;
      parsed.push({
        from: seg.from,
        to: seg.to,
        distance: distance || 0,
        distanceUnit: draft.unit === 'metric' ? 'm' : (seg.distanceUnit === 'ft' ? 'ft' : 'yd'),
        event: eventName
      });
    });
    if (missing) return fail('Enter the distance.');
    var badEvent = draft.segments.some(function (seg) { return seg.badEvent; });
    if (badEvent) return fail('That event name could not be saved.');
    var laid = math().layoutDrill(draft.cones, parsed, draft.start);
    if (!laid) return fail('Move the cones apart.');
    if (laid.mismatch) return fail('That return does not match the cones.');
    if (laid.scaled) return fail('That drill does not fit on the field.');
    var payload = {
      name: name,
      unit: draft.unit,
      data: { cones: laid.cones, segments: laid.segments, start: laid.start }
    };
    if (!asNew && editingId) payload.id = editingId;
    var token = life;
    busy = true;
    draft.error = '';
    paint();
    var job;
    try {
      job = ctx.saveDrill ? ctx.saveDrill(payload) : Promise.reject(new Error('Saved drills are not available yet.'));
    } catch (err) {
      job = Promise.reject(err);
    }
    Promise.resolve(job).then(function (row) {
      if (token !== life) return;
      busy = false;
      if (ctx.toast) ctx.toast('Saved');
      if (ctx.onSaved) ctx.onSaved(row);
    }, function (err) {
      if (token !== life) return;
      busy = false;
      fail((err && err.message) || 'That drill could not be saved.');
    });
  }

  function cleanup() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    pointers = {};
    active = null;
    pinch = null;
    pinched = false;
    dragging = 0;
    cam = null;
    busy = false;
    tool = 'cone';
    startMark = null;
  }
  function begin(row, token) {
    if (token !== life || !math()) return;
    cleanup();
    draft = row ? fromRow(row) : blank();
    originalName = row && row.name ? trim(row.name) : '';
    editingId = row && row.id ? String(row.id) : '';
    preferCones = !!(row && draft.cones.length);
    tool = 'cone';
    if (ctx.titleEl) ctx.titleEl.textContent = editingId ? (draft.name || 'Drill') : 'New drill';
    document.body.classList.add('field-page');
    ctx.app.innerHTML = '<div id="drill-setup" class="ex-form" data-drill-mode="setup" data-drill-id="' + esc(editingId) + '"></div>';
    var rootEl = document.getElementById('drill-setup');
    rootEl.addEventListener('click', onClick);
    rootEl.addEventListener('input', onInput);
    paint();
  }
  function mount(opts) {
    ctx = opts || {};
    var token = ++life;
    cleanup();
    draft = null;
    if (!math()) {
      ctx.titleEl.textContent = 'Drill';
      ctx.app.innerHTML = '<p class="errs" id="drill-setup">Drill setup is not available yet.</p>';
      return;
    }
    if (ctx.id && !ctx.row) {
      if (ctx.titleEl) ctx.titleEl.textContent = 'Drill';
      ctx.app.innerHTML = '<div id="drill-setup" data-drill-mode="setup" data-drill-id="' + esc(ctx.id) + '"><div class="drill-wait">' + spin('Loading') + '</div></div>';
      var pending;
      try { pending = ctx.loadDrill ? ctx.loadDrill(ctx.id) : Promise.resolve(null); }
      catch (err) { pending = Promise.reject(err); }
      Promise.resolve(pending).then(function (row) {
        if (token !== life) return;
        if (!row) {
          ctx.app.innerHTML = '<p class="mute" id="drill-setup" data-drill-mode="setup">That drill was not found.</p>';
          return;
        }
        begin(row, token);
      }, function () {
        if (token !== life) return;
        ctx.app.innerHTML = '<p class="errs" id="drill-setup">Could not load drills.</p>';
      });
      return;
    }
    begin(ctx.row || null, token);
  }
  function stop() {
    life++;
    cleanup();
    draft = null;
    ctx = null;
  }
  function snapshot() {
    if (!draft) return null;
    var turns = currentTurns();
    return {
      name: draft.name,
      unit: draft.unit,
      start: draft.start,
      editing: editingId,
      cones: draft.cones.map(function (cone) { return { n: cone.n, x: cone.x, y: cone.y }; }),
      segments: draft.segments.map(function (seg, i) {
        var turn = turns[i] || {};
        return {
          from: seg.from,
          to: seg.to,
          distanceText: seg.distanceText,
          distanceUnit: seg.distanceUnit,
          event: seg.event,
          degrees: turn.degrees,
          side: turn.side
        };
      }),
      zoom: cam ? cam.pxPerYard : 0
    };
  }
  function yardToClient(x, y) {
    var canvas = canvasEl();
    if (!canvas || !cam) return null;
    var rect = canvas.getBoundingClientRect();
    var p = yardToScreen(x, y);
    return { x: rect.left + p.x, y: rect.top + p.y };
  }

  var api = {
    mount: mount,
    stop: stop,
    snapshot: snapshot,
    yardToClient: yardToClient
  };
  if (root) root.WBDrills = api;
})(typeof window !== 'undefined' ? window : globalThis);
