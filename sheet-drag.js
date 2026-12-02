/* Shared swipe-down handle for bottom sheets.
   One pointer listener, setPointerCapture, snap-back under ~48px,
   dismiss past that or on a quick downward flick. */
(function (root) {
  'use strict';

  var GRAB = '<div class="pv-grab" data-sheet-grab="1" role="button" aria-label="Close"></div>';
  var CLOSE_DY = 48;
  var FLICK_DY = 24;
  var FLICK_V = 0.6;
  var closers = typeof WeakMap !== 'undefined' ? new WeakMap() : null;
  var active = null;
  var listening = false;

  function shouldDismiss(dy, dt, velocity) {
    dy = Number(dy) || 0;
    dt = Number(dt) || 0;
    velocity = Number(velocity) || 0;
    if (dy >= CLOSE_DY) return true;
    if (dt >= 16 && dt <= 280 && dy >= FLICK_DY && velocity >= FLICK_V) return true;
    return false;
  }

  function grabHtml() {
    return GRAB;
  }

  function bind(el, close) {
    if (!el || typeof close !== 'function' || !closers) return;
    closers.set(el, close);
  }

  function closeFor(node) {
    var el = node;
    while (el) {
      if (closers && closers.has(el)) return closers.get(el);
      el = el.parentElement;
    }
    return null;
  }

  function cardOf(grab) {
    if (!grab || !grab.closest) return null;
    return grab.closest('.pv-sheet-card, .fb-card');
  }

  function stamp(ev) {
    if (api.now) return api.now();
    return (ev && ev.timeStamp) || Date.now();
  }

  function translatedY(card) {
    if (!card || !root.getComputedStyle) return 0;
    var t = root.getComputedStyle(card).transform;
    if (!t || t === 'none') return 0;
    var m = String(t).match(/^matrix(?:3d)?\((.+)\)$/);
    if (!m) return 0;
    var parts = m[1].split(',');
    var n = parts.length === 16 ? parseFloat(parts[13]) : parseFloat(parts[5]);
    return isFinite(n) ? n : 0;
  }

  function clearMotion(card) {
    if (!card) return;
    card.style.transition = '';
    card.style.transform = '';
    card.style.willChange = '';
  }

  function place(card, dy, animate) {
    if (!card) return;
    card.style.willChange = 'transform';
    card.style.transition = animate ? 'transform .2s ease' : 'none';
    card.style.transform = 'translate3d(0,' + dy + 'px,0)';
  }

  function reducedMotion() {
    try {
      return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches);
    } catch (e) {
      return false;
    }
  }

  function snapBack(card) {
    if (!card || !card.isConnected) return;
    var y = translatedY(card);
    if (reducedMotion() || y < 1) {
      clearMotion(card);
      return;
    }
    var token = {};
    card._sheetSnap = token;
    place(card, 0, true);
    function done(ev) {
      if (card._sheetSnap !== token) return;
      if (ev && ev.propertyName && ev.propertyName !== 'transform') return;
      card._sheetSnap = null;
      card.removeEventListener('transitionend', done);
      clearMotion(card);
    }
    card.addEventListener('transitionend', done);
    setTimeout(function () { done(null); }, 280);
  }

  function note(ev) {
    var drag = active;
    if (!drag || drag.done) return;
    var now = stamp(ev);
    var y = ev.clientY;
    drag.lastT = now;
    drag.lastY = y;
    drag.dy = Math.max(0, drag.origin + (y - drag.startY));
    drag.samples.push({ y: y, t: now });
    while (drag.samples.length > 2 && now - drag.samples[0].t > 100) drag.samples.shift();
    var first = drag.samples[0];
    var dt = now - first.t;
    if (dt >= 16) {
      drag.velocity = (y - first.y) / dt;
      drag.velocityDt = dt;
    }
    place(drag.card, drag.dy, false);
  }

  function finish(ev, reason) {
    var drag = active;
    if (!drag || drag.done) return;
    if (ev && ev.pointerId != null && drag.pointerId != null && ev.pointerId !== drag.pointerId) return;
    drag.done = true;
    active = null;
    var doc = root.document;
    doc.removeEventListener('pointermove', onMove, true);
    doc.removeEventListener('pointerup', onUp, true);
    doc.removeEventListener('pointercancel', onCancel, true);
    if (drag.grab) drag.grab.removeEventListener('lostpointercapture', onLost);
    if (reason !== 'lost' && drag.grab) {
      try { drag.grab.releasePointerCapture(drag.pointerId); } catch (err) {}
    }
    var card = drag.card;
    if (reason === 'lost' && card && !card.isConnected) return;
    if (ev && ev.clientY != null) {
      var now = stamp(ev);
      var y = ev.clientY;
      drag.dy = Math.max(0, drag.origin + (y - drag.startY));
      drag.samples.push({ y: y, t: now });
      while (drag.samples.length > 2 && now - drag.samples[0].t > 100) drag.samples.shift();
      var first = drag.samples[0];
      var windowDt = now - first.t;
      if (windowDt >= 16) {
        drag.velocity = (y - first.y) / windowDt;
        drag.velocityDt = windowDt;
      }
      drag.lastT = now;
    }
    var dt = drag.velocityDt >= 16 ? drag.velocityDt : Math.max(0, drag.lastT - drag.t0);
    var velocity = drag.velocityDt >= 16 ? drag.velocity : (dt >= 16 ? (drag.dy / dt) : 0);
    // pointercancel means the browser aborted the gesture. Snap back.
    var dismiss = reason !== 'cancel' && shouldDismiss(drag.dy, dt, velocity);
    api.lastGesture = { dy: drag.dy, dt: dt, velocity: velocity, dismiss: dismiss };
    place(card, drag.dy, false);
    if (dismiss && drag.close) {
      try { drag.close(); } catch (err) {}
      if (card && card.isConnected) snapBack(card);
      return;
    }
    snapBack(card);
  }

  function onMove(ev) {
    var drag = active;
    if (!drag || drag.done || ev.pointerId !== drag.pointerId) return;
    if (ev.cancelable) ev.preventDefault();
    note(ev);
  }

  function onUp(ev) { finish(ev, 'up'); }
  function onCancel(ev) { finish(ev, 'cancel'); }
  function onLost(ev) { finish(ev, 'lost'); }

  function onDown(ev) {
    if (ev.button != null && ev.button !== 0) return;
    var target = ev.target;
    if (!target || !target.closest) return;
    var grab = target.closest('[data-sheet-grab]');
    if (!grab) return;
    var close = closeFor(grab);
    if (!close) return;
    if (active && !active.done) return;
    var card = cardOf(grab);
    var now = stamp(ev);
    var origin = translatedY(card);
    if (card) card._sheetSnap = null;
    active = {
      grab: grab,
      card: card,
      close: close,
      pointerId: ev.pointerId,
      startY: ev.clientY,
      origin: origin,
      t0: now,
      lastT: now,
      lastY: ev.clientY,
      dy: Math.max(0, origin),
      velocity: 0,
      velocityDt: 0,
      samples: [{ y: ev.clientY, t: now }],
      done: false
    };
    place(card, active.dy, false);
    try { grab.setPointerCapture(ev.pointerId); } catch (err) {}
    grab.addEventListener('lostpointercapture', onLost);
    var doc = root.document;
    doc.addEventListener('pointermove', onMove, true);
    doc.addEventListener('pointerup', onUp, true);
    doc.addEventListener('pointercancel', onCancel, true);
    if (ev.cancelable) ev.preventDefault();
  }

  function arm() {
    if (listening || !root.document) return;
    listening = true;
    root.document.addEventListener('pointerdown', onDown, true);
  }

  var api = {
    grabHtml: grabHtml,
    bind: bind,
    shouldDismiss: shouldDismiss,
    CLOSE_DY: CLOSE_DY,
    now: null,
    lastGesture: null
  };

  if (root.document) arm();

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WBSheetDrag = api;
})(typeof window !== 'undefined' ? window : globalThis);
