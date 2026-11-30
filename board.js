/* Pan and pinch-zoom surface. No network.
   Prepare Class uses it for the station map. A later speed-skill page can place cones on the same board. */
(function (root) {
  'use strict';

  var EDGE_SPEED = 120;
  var EDGE_MARGIN = 48;
  var SQUARE = 24;
  var FLOOR_COLS = 55;
  var FLOOR_ROWS = 122;
  var FLOOR_W = FLOOR_COLS * SQUARE;
  var FLOOR_H = FLOOR_ROWS * SQUARE;
  var views = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

  function viewOf(viewport) {
    return views && viewport ? views.get(viewport) : null;
  }
  function floorFit(view) {
    if (!view.floor) return view.min;
    var vw = view.viewport.clientWidth || 1;
    var vh = view.viewport.clientHeight || 1;
    var sw = view.stage.offsetWidth || view.floor.w || 1;
    var sh = view.stage.offsetHeight || view.floor.h || 1;
    return Math.min(vw / sw, vh / sh);
  }
  function clampScale(view, scale) {
    var n = Number(scale);
    if (!isFinite(n) || n <= 0) n = 1;
    var min = view.min;
    if (view.floor) {
      var fit = floorFit(view);
      if (fit > 0 && fit < min) min = fit;
    }
    if (n < min) n = min;
    if (n > view.max) n = view.max;
    return n;
  }
  function apply(view) {
    view.stage.style.transformOrigin = '0 0';
    view.stage.style.transform = 'translate(' + view.x + 'px,' + view.y + 'px) scale(' + view.scale + ')';
  }
  function changed(view) {
    apply(view);
    if (view.onChange) view.onChange(view);
  }
  function clampAxis(pos, viewSize, contentSize, margin, anchor, keepAnchor) {
    if (contentSize <= viewSize + 0.5) {
      if (keepAnchor && anchor != null && isFinite(anchor) && Math.abs(pos - anchor) < 0.5) return anchor;
      return (viewSize - contentSize) / 2;
    }
    var min = viewSize - contentSize - margin;
    var max = margin;
    if (anchor != null && isFinite(anchor)) {
      if (anchor < min) min = anchor;
      if (anchor > max) max = anchor;
    }
    if (pos > max) pos = max;
    if (pos < min) pos = min;
    return pos;
  }
  function clamp(view) {
    var sw = view.stage.offsetWidth * view.scale;
    var sh = view.stage.offsetHeight * view.scale;
    var vw = view.viewport.clientWidth;
    var vh = view.viewport.clientHeight;
    var m = 80;
    if (!view.floor) {
      if (sw <= vw) view.x = (vw - sw) / 2;
      else {
        if (view.x > m) view.x = m;
        if (view.x < vw - sw - m) view.x = vw - sw - m;
      }
      if (sh <= vh) view.y = (vh - sh) / 2;
      else {
        if (view.y > m) view.y = m;
        if (view.y < vh - sh - m) view.y = vh - sh - m;
      }
      return;
    }
    var keep = view.fitScale != null && Math.abs(view.scale - view.fitScale) < 0.0001;
    view.x = clampAxis(view.x, vw, sw, m, view.fitX, keep);
    view.y = clampAxis(view.y, vh, sh, m, view.fitY, keep);
  }
  function zoomAt(viewport, scale, clientX, clientY) {
    var view = viewOf(viewport);
    if (!view) return;
    var rect = viewport.getBoundingClientRect();
    var next = clampScale(view, scale);
    var sx = (clientX - rect.left - view.x) / view.scale;
    var sy = (clientY - rect.top - view.y) / view.scale;
    view.scale = next;
    view.x = clientX - rect.left - sx * next;
    view.y = clientY - rect.top - sy * next;
    clamp(view);
    changed(view);
  }
  function panBy(viewport, dx, dy) {
    var view = viewOf(viewport);
    if (!view) return;
    view.x += dx;
    view.y += dy;
    clamp(view);
    changed(view);
  }
  function placeGroup(view) {
    var stage = view.stage;
    var grid = stage.querySelector('.wb-grid');
    if (!grid || !view.floor || !globalThis.getComputedStyle) return null;
    var cs = globalThis.getComputedStyle(stage);
    var padL = parseFloat(cs.paddingLeft) || 0;
    var padR = parseFloat(cs.paddingRight) || 0;
    var padT = parseFloat(cs.paddingTop) || 0;
    var padB = parseFloat(cs.paddingBottom) || 0;
    var vw = view.viewport.clientWidth;
    var limit = Math.min(vw, view.floor.w);
    grid.style.width = Math.max(0, limit - padL - padR) + 'px';
    return {
      w: limit || 1,
      h: padT + grid.offsetHeight + padB || 1
    };
  }
  function fit(viewport) {
    var view = viewOf(viewport);
    if (!view) return;
    var sw;
    var sh;
    if (view.floor) {
      view.stage.style.width = view.floor.w + 'px';
      view.stage.style.height = view.floor.h + 'px';
      var group = placeGroup(view);
      sw = group ? group.w : (view.stage.offsetWidth || 1);
      sh = group ? group.h : (Math.max(view.stage.offsetHeight, view.stage.scrollHeight) || 1);
    } else {
      view.stage.style.width = viewport.clientWidth + 'px';
      sw = view.stage.offsetWidth || 1;
      sh = Math.max(view.stage.offsetHeight, view.stage.scrollHeight) || 1;
    }
    var scale = Math.min(viewport.clientWidth / sw, viewport.clientHeight / sh);
    view.scale = clampScale(view, scale);
    view.x = (viewport.clientWidth - sw * view.scale) / 2;
    view.y = (viewport.clientHeight - sh * view.scale) / 2;
    if (view.floor) {
      view.fitX = view.x;
      view.fitY = view.y;
      view.fitScale = view.scale;
    }
    clamp(view);
    changed(view);
  }
  function edgeVelocity(viewport, clientX, clientY) {
    if (!viewport) return { x: 0, y: 0 };
    var box = viewport.getBoundingClientRect();
    if (clientX < box.left || clientX > box.right || clientY < box.top || clientY > box.bottom) {
      return { x: 0, y: 0 };
    }
    var dx = 0;
    var dy = 0;
    if (clientX < box.left + EDGE_MARGIN) dx = 1;
    else if (clientX > box.right - EDGE_MARGIN) dx = -1;
    if (clientY < box.top + EDGE_MARGIN) dy = 1;
    else if (clientY > box.bottom - EDGE_MARGIN) dy = -1;
    if (!dx && !dy) return { x: 0, y: 0 };
    var len = Math.sqrt(dx * dx + dy * dy);
    return { x: dx / len * EDGE_SPEED, y: dy / len * EDGE_SPEED };
  }
  function idsOf(view) {
    return Object.keys(view.pts);
  }
  function span(a, b) {
    var dx = a.x - b.x;
    var dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy) || 1;
  }
  function onDown(view, e) {
    if (e.button != null && e.button !== 0) return;
    if (e.target && e.target.closest && e.target.closest('[data-person]')) return;
    view.pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    try { view.viewport.setPointerCapture(e.pointerId); } catch (err) {}
    var ids = idsOf(view);
    view.pan = null;
    view.pinch = null;
    if (ids.length >= 2) {
      var a = view.pts[ids[0]];
      var b = view.pts[ids[1]];
      view.pinch = {
        d: span(a, b),
        scale: view.scale,
        cx: (a.x + b.x) / 2,
        cy: (a.y + b.y) / 2,
        ox: view.x,
        oy: view.y
      };
    } else {
      view.pan = { id: e.pointerId, x: e.clientX, y: e.clientY, ox: view.x, oy: view.y };
    }
  }
  function onMove(view, e) {
    if (!view.pts[e.pointerId]) return;
    view.pts[e.pointerId] = { x: e.clientX, y: e.clientY };
    var ids = idsOf(view);
    if (view.pinch && ids.length >= 2) {
      var a = view.pts[ids[0]];
      var b = view.pts[ids[1]];
      var rect = view.viewport.getBoundingClientRect();
      var next = clampScale(view, view.pinch.scale * span(a, b) / view.pinch.d);
      var sx = (view.pinch.cx - rect.left - view.pinch.ox) / view.pinch.scale;
      var sy = (view.pinch.cy - rect.top - view.pinch.oy) / view.pinch.scale;
      var cx = (a.x + b.x) / 2;
      var cy = (a.y + b.y) / 2;
      view.scale = next;
      view.x = cx - rect.left - sx * next;
      view.y = cy - rect.top - sy * next;
      clamp(view);
      changed(view);
      if (e.cancelable) e.preventDefault();
      return;
    }
    if (!view.pan || String(view.pan.id) !== String(e.pointerId)) return;
    view.x = view.pan.ox + (e.clientX - view.pan.x);
    view.y = view.pan.oy + (e.clientY - view.pan.y);
    clamp(view);
    changed(view);
    if (e.cancelable) e.preventDefault();
  }
  function onUp(view, e) {
    if (!view.pts[e.pointerId]) return;
    delete view.pts[e.pointerId];
    view.pan = null;
    view.pinch = null;
    var ids = idsOf(view);
    if (ids.length === 1) {
      var left = view.pts[ids[0]];
      view.pan = { id: ids[0], x: left.x, y: left.y, ox: view.x, oy: view.y };
    }
  }
  function mount(viewport, opts) {
    if (!viewport) return null;
    unmount(viewport);
    opts = opts || {};
    var stage = opts.stage || viewport.querySelector('[data-board-stage]');
    if (!stage) return null;
    var view = {
      viewport: viewport,
      stage: stage,
      x: 0,
      y: 0,
      scale: 1,
      min: opts.minScale || 0.35,
      max: opts.maxScale || 2.6,
      floor: opts.floor && opts.floor.w && opts.floor.h ? { w: opts.floor.w, h: opts.floor.h } : null,
      pts: {},
      pan: null,
      pinch: null,
      onChange: opts.onChange || null
    };
    view.down = function (e) { onDown(view, e); };
    view.move = function (e) { onMove(view, e); };
    view.up = function (e) { onUp(view, e); };
    view.wheel = function (e) {
      if (!e.cancelable) return;
      e.preventDefault();
      var factor = e.deltaY < 0 ? 1.08 : 1 / 1.08;
      zoomAt(viewport, view.scale * factor, e.clientX, e.clientY);
    };
    viewport.addEventListener('pointerdown', view.down);
    viewport.addEventListener('pointermove', view.move);
    viewport.addEventListener('pointerup', view.up);
    viewport.addEventListener('pointercancel', view.up);
    viewport.addEventListener('wheel', view.wheel, { passive: false });
    viewport.classList.add('wb-board');
    if (views) views.set(viewport, view);
    apply(view);
    return view;
  }
  function unmount(viewport) {
    var view = viewOf(viewport);
    if (!view) return;
    viewport.removeEventListener('pointerdown', view.down);
    viewport.removeEventListener('pointermove', view.move);
    viewport.removeEventListener('pointerup', view.up);
    viewport.removeEventListener('pointercancel', view.up);
    viewport.removeEventListener('wheel', view.wheel);
    if (views) views.delete(viewport);
  }

  var api = {
    mount: mount,
    unmount: unmount,
    fit: fit,
    panBy: panBy,
    zoomAt: zoomAt,
    view: viewOf,
    edgeVelocity: edgeVelocity,
    EDGE_SPEED: EDGE_SPEED,
    EDGE_MARGIN: EDGE_MARGIN,
    SQUARE: SQUARE,
    FLOOR_COLS: FLOOR_COLS,
    FLOOR_ROWS: FLOOR_ROWS,
    FLOOR_W: FLOOR_W,
    FLOOR_H: FLOOR_H
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root) root.WBBoard = api;
})(typeof window !== 'undefined' ? window : globalThis);
