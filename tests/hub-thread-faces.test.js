// Hub threads warm and fill avatars. A photo replaces initials.
// Someone with no photo keeps initials. A late lookup does not repaint
// a thread the reader already left. No network.
const assert = require('assert');

global.WBMembership = require('../membership.js');
global.WBProfile = require('../profile.js');

const known = {};
const urls = {};
let releaseKim = null;

global.WBAuth = {
  avatarUrl: function (path) {
    if (path === 'kim/avatar.jpg' && !known[path]) {
      return new Promise(function (resolve) {
        releaseKim = function () {
          known[path] = true;
          urls[path] = 'https://cdn.example/kim.jpg';
          resolve(urls[path]);
        };
      });
    }
    known[path] = true;
    urls[path] = path ? ('https://cdn.example/' + path) : '';
    return Promise.resolve(urls[path] || '');
  },
  avatarUrlSync: function (path) { return urls[path] || ''; },
  avatarKnown: function (path) { return !!known[path]; },
  hubPost: function (id) {
    if (id === 'slow') {
      return Promise.resolve({
        post: {
          id: 'slow',
          title: 'Alpha Post',
          body: 'First',
          createdAt: '2026-01-01T00:00:00Z',
          author: { name: 'Coach Kim', role: 'Trainer', avatarPath: 'kim/avatar.jpg' }
        },
        replies: [{
          id: 'r1',
          body: 'See you',
          createdAt: '2026-01-02T00:00:00Z',
          author: { name: 'Pat Plain', role: 'Free Client', avatarPath: '' }
        }]
      });
    }
    return Promise.resolve({
      post: {
        id: 'next',
        title: 'Beta Post',
        body: 'Second',
        createdAt: '2026-01-03T00:00:00Z',
        author: { name: 'Ada Coach', role: 'Trainer', avatarPath: 'ada/avatar.jpg' }
      },
      replies: []
    });
  }
};

const reply = { value: '', oninput: null };
const app = {
  _html: '',
  nodes: [],
  onclick: null,
  querySelectorAll: function (sel) {
    if (sel === '[data-avatar-fallback]' || sel === '[data-avatar-path]') {
      return app.nodes.filter(function (node) {
        if (sel === '[data-avatar-path]') return !!node.path;
        return !!node.fallback;
      });
    }
    return [];
  }
};
Object.defineProperty(app, 'innerHTML', {
  get: function () { return app._html; },
  set: function (value) {
    app._html = String(value);
    app.nodes = [];
    const re = /<span\b([^>]*class="[^"]*\bav\b[^"]*"[^>]*)>([\s\S]*?)<\/span>/g;
    let match;
    while ((match = re.exec(app._html))) {
      const attrs = match[1];
      const node = {
        path: (attrs.match(/data-avatar-path="([^"]*)"/) || [])[1] || '',
        fallback: (attrs.match(/data-avatar-fallback="([^"]*)"/) || [])[1] || '',
        isConnected: true,
        classList: { add: function () {}, remove: function () {} },
        _html: match[2],
        _text: match[2].replace(/<[^>]+>/g, ''),
        querySelector: function (sel) {
          if (sel === 'img' && node._html.indexOf('<img') !== -1) {
            return { getAttribute: function () { return (node._html.match(/src="([^"]*)"/) || [])[1] || ''; } };
          }
          return null;
        },
        getAttribute: function (name) {
          if (name === 'data-avatar-path') return node.path;
          if (name === 'data-avatar-fallback') return node.fallback;
          return null;
        }
      };
      Object.defineProperty(node, 'textContent', {
        get: function () { return node._text; },
        set: function (text) {
          node._text = String(text);
          if (node._html.indexOf('<img') === -1) node._html = node._text;
        }
      });
      Object.defineProperty(node, 'innerHTML', {
        get: function () { return node._html; },
        set: function (html) {
          node._html = String(html);
          node._text = node._html.replace(/<[^>]+>/g, '');
        }
      });
      app.nodes.push(node);
    }
  }
});

global.location = { hash: '#/hub/slow' };
global.document = {
  getElementById: function (id) {
    if (id === 'hub-reply' && app._html.indexOf('id="hub-reply"') !== -1) return reply;
    return null;
  }
};

const H = require('../hub.js');

function tick() {
  return new Promise(function (resolve) { setTimeout(resolve, 20); });
}

(async function () {
  const title = { textContent: '' };
  const back = { hidden: true };
  H.mount({
    app: app,
    titleEl: title,
    backBtn: back,
    go: function () {},
    toast: function () {}
  });
  await tick();
  assert.ok(app._html.indexOf('Alpha Post') !== -1, 'the thread paints before the photo arrives');
  const kim = app.nodes.filter(function (node) { return node.path === 'kim/avatar.jpg'; })[0];
  const pat = app.nodes.filter(function (node) { return node._text === 'PP' || node.fallback === 'PP' || node._html.indexOf('PP') !== -1; })[0];
  assert.ok(kim, 'the post avatar is in the thread');
  assert.strictEqual(kim.textContent, 'CK', 'initials show until the photo arrives');
  assert.ok(kim.innerHTML.indexOf('<img') === -1);
  assert.ok(pat, 'a person with no photo is in the thread');
  assert.ok(pat.textContent.indexOf('PP') !== -1, 'initials stay for someone with no photo');
  assert.ok(releaseKim, 'the photo lookup is still open');
  releaseKim();
  releaseKim = null;
  await tick();
  assert.ok(kim.innerHTML.indexOf('https://cdn.example/kim.jpg') !== -1, 'the photo replaces the initials');
  assert.ok(pat.textContent.indexOf('PP') !== -1, 'initials stay for someone with no photo');
  assert.ok(app._html.indexOf('Alpha Post') !== -1);

  known['late/avatar.jpg'] = false;
  global.WBAuth.hubPost = function (id) {
    if (id === 'late') {
      return Promise.resolve({
        post: {
          id: 'late',
          title: 'Late Post',
          body: 'Wait',
          createdAt: '2026-01-04T00:00:00Z',
          author: { name: 'Late Coach', role: 'Trainer', avatarPath: 'late/avatar.jpg' }
        },
        replies: []
      });
    }
    return Promise.resolve({
      post: {
        id: 'next',
        title: 'Beta Post',
        body: 'Second',
        createdAt: '2026-01-03T00:00:00Z',
        author: { name: 'Ada Coach', role: 'Trainer', avatarPath: 'ada/avatar.jpg' }
      },
      replies: []
    });
  };
  global.WBAuth.avatarUrl = function (path) {
    if (path === 'late/avatar.jpg' && !known[path]) {
      return new Promise(function (resolve) {
        releaseKim = function () {
          known[path] = true;
          urls[path] = 'https://cdn.example/late.jpg';
          resolve(urls[path]);
        };
      });
    }
    known[path] = true;
    urls[path] = path ? ('https://cdn.example/' + path) : '';
    return Promise.resolve(urls[path] || '');
  };

  global.location.hash = '#/hub/late';
  H.mount({
    app: app,
    titleEl: title,
    backBtn: back,
    go: function () {},
    toast: function () {}
  });
  await tick();
  assert.ok(app._html.indexOf('Late Post') !== -1);
  global.location.hash = '#/hub/next';
  H.mount({
    app: app,
    titleEl: title,
    backBtn: back,
    go: function () {},
    toast: function () {}
  });
  await tick();
  assert.ok(app._html.indexOf('Beta Post') !== -1);
  const ada = app.nodes.filter(function (node) { return node.path === 'ada/avatar.jpg'; })[0];
  assert.ok(ada && ada.innerHTML.indexOf('https://cdn.example/ada/avatar.jpg') !== -1, 'a resolved photo is painted into the thread');
  const before = app._html;
  assert.ok(releaseKim, 'the first photo lookup is still open');
  releaseKim();
  await tick();
  assert.strictEqual(app._html, before, 'a late lookup does not repaint the thread that was left');
  assert.ok(app._html.indexOf('Alpha Post') === -1);

  H.stop();
  console.log('hub-thread-faces ok');
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
