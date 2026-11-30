/* Shared loading spinner. The face and the blue ring rotate together.
   Browser: window.WBSpinner. Node: require. */
(function (root) {
  'use strict';
  var FACE = 'img/spinner-face.png';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  function html(opts) {
    opts = opts || {};
    var cls = 'face-spin' + (opts.size === 'sm' ? ' face-spin-sm' : '');
    var attr = opts.label
      ? ' role="status" aria-label="' + esc(opts.label) + '"'
      : ' aria-hidden="true"';
    return '<span class="' + cls + '"' + attr + '><img alt="" src="' + FACE + '"></span>';
  }

  var api = { FACE: FACE, html: html };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.WBSpinner = api;
})(typeof window !== 'undefined' ? window : global);
