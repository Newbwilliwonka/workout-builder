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
  function startScreen() {
    if (!draft || !draft.cones.length || !cam) return null;
    var c1 = draft.cones[0];
    var c2 = secondCone();
    var ydx = 1;
    var ydy = 0;
    if (c2) {
      ydx = c2.x - c1.x;
      ydy = c2.y - c1.y;
    }
    var len = Math.hypot(ydx, ydy) || 1;
    ydx /= len;
    ydy /= len;
    var px = -ydy;
    var py = ydx;
    if (draft.start === 'right') {
      px = -px;
      py = -py;
    }
    var base = yardToScreen(c1.x, c1.y);
    var tip = yardToScreen(c1.x + px, c1.y + py);
    var vx = tip.x - base.x;
    var vy = tip.y - base.y;
    var vlen = Math.hypot(vx, vy) || 1;
    return { x: base.x + (vx / vlen) * 28, y: base.y + (vy / vlen) * 28 };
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
    var cross = dirx * (sy - base.y) - diry * (sx - base.x);
    if (cross === 0) return draft.start;
    return cross < 0 ? 'left' : 'right';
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
    var step = cam.pxPerYard >= 8 ? 1 : (cam.pxPerYard >= 4 ? 5 : 10);
    ctx2.beginPath();
    ctx2.strokeStyle = '#d5dee8';
    ctx2.lineWidth = 1;
    var x;
    var y;
    for (x = 0; x <= math().GRID_LENGTH_YD; x += step) {
      var p = yardToScreen(x, 0);
      var q = yardToScreen(x, math().GRID_WIDTH_YD);
      ctx2.moveTo(p.x + 0.5, p.y);
      ctx2.lineTo(q.x + 0.5, q.y);
    }
    for (y = 0; y <= math().GRID_WIDTH_YD; y += step) {
      var p2 = yardToScreen(0, y);
      var q2 = yardToScreen(math().GRID_LENGTH_YD, y);
      ctx2.moveTo(p2.x, p2.y + 0.5);
      ctx2.lineTo(q2.x, q2.y + 0.5);
    }
    ctx2.stroke();
    ctx2.restore();
    ctx2.strokeStyle = '#334155';
    ctx2.lineWidth = 2;
    ctx2.strokeRect(left + 1, top + 1, Math.max(0, gw - 2), Math.max(0, gh - 2));
  }
  function drawCorner(ctx2, a, b, c, turn, lift) {
    if (!turn || !turn.degrees) return;
    var A = yardToScreen(a.x, a.y);
    var B = yardToScreen(b.x, b.y);
    var C = yardToScreen(c.x, c.y);
    var ix = B.x - A.x;
    var iy = B.y - A.y;
    var il = Math.hypot(ix, iy) || 1;
    ctx2.save();
    ctx2.setLineDash([3, 3]);
    ctx2.strokeStyle = '#64748b';
    ctx2.lineWidth = 1.25;
    ctx2.beginPath();
    ctx2.moveTo(B.x, B.y);
    ctx2.lineTo(B.x + (ix / il) * 26, B.y + (iy / il) * 26);
    ctx2.stroke();
    ctx2.restore();
    var inAng = Math.atan2(iy, ix);
    var outAng = Math.atan2(C.y - B.y, C.x - B.x);
    var delta = outAng - inAng;
    while (delta <= -Math.PI) delta += Math.PI * 2;
    while (delta > Math.PI) delta -= Math.PI * 2;
    if (turn.degrees === 180) delta = turn.side === 'right' ? Math.PI : -Math.PI;
    else if (turn.side === 'left' && delta > 0) delta -= Math.PI * 2;
    else if (turn.side === 'right' && delta < 0) delta += Math.PI * 2;
    var radius = 16;
    ctx2.beginPath();
    ctx2.strokeStyle = INK;
    ctx2.lineWidth = 1.6;
    ctx2.arc(B.x, B.y, radius, inAng, inAng + delta, delta < 0);
    ctx2.stroke();
    ctx2.fillStyle = INK;
    ctx2.font = '700 12px system-ui, sans-serif';
    ctx2.textAlign = 'right';
    ctx2.textBaseline = 'middle';
    ctx2.fillText(degreeLabel(turn.degrees), B.x - 12, B.y - 18 - lift);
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
    var pts = pathPoints();
    if (pts && pts.length >= 2) {
      ctx2.beginPath();
      ctx2.strokeStyle = PATH;
      ctx2.lineWidth = 2.25;
      ctx2.lineJoin = 'round';
      ctx2.lineCap = 'round';
      var i;
      for (i = 0; i < pts.length; i++) {
        var p = yardToScreen(pts[i].x, pts[i].y);
        if (i === 0) ctx2.moveTo(p.x, p.y);
        else ctx2.lineTo(p.x, p.y);
      }
      ctx2.stroke();
      var turns = currentTurns();
      var seen = {};
      for (i = 1; i < pts.length - 1; i++) {
        var key = pts[i].n;
        var lift = seen[key] ? seen[key] * 14 : 0;
        seen[key] = (seen[key] || 0) + 1;
        drawCorner(ctx2, pts[i - 1], pts[i], pts[i + 1], turns[i], lift);
      }
    }
    var mark = startScreen();
    if (mark) {
      ctx2.beginPath();
      ctx2.arc(mark.x, mark.y, 11, 0, Math.PI * 2);
      ctx2.fillStyle = INK;
      ctx2.fill();
      ctx2.fillStyle = '#fff';
      ctx2.font = '700 11px system-ui, sans-serif';
      ctx2.textAlign = 'center';
      ctx2.textBaseline = 'middle';
      ctx2.fillText('S', mark.x, mark.y + 0.5);
    }
    (draft.cones || []).forEach(function (cone) {
      if (cone.n !== dragging) drawCone(ctx2, cone, false);
    });
    if (dragging) {
      var held = coneByN(dragging);
      if (held) drawCone(ctx2, held, true);
    }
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
      return '<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" d="M4 18h16M7 18V8M17 18V8M7 8h10M7 12.5h10"/></svg>';
    }
    return '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="2.5" fill="currentColor"/><path fill="currentColor" d="M6.8 18.2c.7-3.1 2.6-4.6 5.2-4.6s4.5 1.5 5.2 4.6c.1.6-.3 1.1-.9 1.1H7.7c-.6 0-1-.5-.9-1.1z"/></svg>';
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
    h += '<button type="button" id="drill-fit">Fit</button></div>';
    h += '<div id="drill-caption">' + esc(gridCaption()) + '</div>';
    h += '<div class="drill-tools">';
    h += '<span class="drill-tool" aria-hidden="true">' + toolIcon('cone') + '</span>';
    h += '<span class="drill-tool" aria-hidden="true">' + toolIcon('hurdle') + '</span>';
    h += '<button type="button" class="drill-tool" id="drill-start-side" aria-label="Start side">' + toolIcon('person') + '</button>';
    h += '</div>';
    draft.segments.forEach(function (seg, i) {
      var unit = seg.distanceUnit === 'ft' ? 'ft' : (draft.unit === 'metric' ? 'm' : 'yd');
      var distCls = 'deci' + (seg.bad ? ' is-empty' : '');
      h += '<label>Cone ' + esc(seg.from) + ' → Cone ' + esc(seg.to) + '</label>';
      h += '<div class="bundle-line"><div class="bundle"><div class="ex-col"><label for="drill-dist-' + i + '">Distance</label>';
      h += '<div class="h8"><input class="' + distCls + '" id="drill-dist-' + i + '" data-dist="' + i + '" inputmode="decimal" autocomplete="off" aria-label="Distance from cone ' + esc(seg.from) + ' to cone ' + esc(seg.to) + '" value="' + esc(seg.distanceText) + '">';
      h += unitSwitch(i, unit) + '</div></div></div>';
      h += '<div class="bundle-rest"><div class="bundle"><div class="ex-col"><label>Angle</label>';
      h += '<div class="drill-angle" id="drill-angle-' + i + '" aria-label="Turn angle">' + esc(angleText(i, turns[i])) + '</div>';
      h += '</div></div></div></div>';
      h += '<label for="drill-event-' + i + '">Event (optional)</label>';
      h += '<input id="drill-event-' + i + '" data-event="' + i + '" maxlength="80" autocomplete="off" placeholder="e.g. Plant and cut" aria-label="Event from cone ' + esc(seg.from) + ' to cone ' + esc(seg.to) + '" value="' + esc(seg.event) + '">';
    });
    h += '<p class="errs" id="drill-error"' + (draft.error ? '' : ' hidden') + '>' + esc(draft.error || '') + '</p>';
    h += '<div class="actions">';
    if (editingId) h += '<button type="button" id="drill-save-new">Save as new</button>';
    h += '<button type="button" class="pri grow" id="drill-save">Save</button></div>';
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
  }
  function begin(row, token) {
    if (token !== life || !math()) return;
    cleanup();
    draft = row ? fromRow(row) : blank();
    originalName = row && row.name ? trim(row.name) : '';
    editingId = row && row.id ? String(row.id) : '';
    preferCones = !!(row && draft.cones.length);
    if (ctx.titleEl) ctx.titleEl.textContent = editingId ? (draft.name || 'Drill') : 'New drill';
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
