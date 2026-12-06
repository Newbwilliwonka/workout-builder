// Cached profile photo URLs are reused, and lists do not paint initials
// for someone who has a photo. No network.
const assert = require('assert');

global.WBMembership = require('../membership.js');
require('../auth.js');
const P = require('../profile.js');
global.WBProfile = P;

let signed = 0;
global.__wbTestDb = {
  storage: {
    from: function () {
      return {
        createSignedUrl: function (path) {
          signed += 1;
          if (path === 'gone/avatar.jpg') return Promise.resolve({ data: null, error: { message: 'missing' } });
          return Promise.resolve({ data: { signedUrl: 'https://cdn.example/' + path + '?t=' + signed } });
        }
      };
    }
  }
};

const H = require('../hub.js');

(async function () {
  const first = await global.WBAuth.avatarUrl('ada/avatar.jpg');
  const second = await global.WBAuth.avatarUrl('ada/avatar.jpg');
  assert.strictEqual(first, second);
  assert.strictEqual(signed, 1, 'the signed URL is reused');
  assert.strictEqual(global.WBAuth.avatarUrlSync('ada/avatar.jpg'), first);
  assert.strictEqual(global.WBAuth.avatarKnown('ada/avatar.jpg'), true);
  const shared = global.WBAuth.avatarUrl('ada/avatar.jpg');
  assert.strictEqual(await shared, first);
  assert.strictEqual(signed, 1);

  const miss = await global.WBAuth.avatarUrl('gone/avatar.jpg');
  assert.strictEqual(miss, '');
  assert.strictEqual(global.WBAuth.avatarKnown('gone/avatar.jpg'), true);
  const before = signed;
  await global.WBAuth.avatarUrl('gone/avatar.jpg');
  assert.strictEqual(signed, before, 'a miss is not requested again immediately');

  const photo = P.avatarMarkup({
    name: 'Ada Coach',
    path: 'ada/avatar.jpg',
    initials: 'AC',
    className: 'av c1',
    attrs: ' aria-hidden="true"'
  });
  assert.ok(photo.indexOf('https://cdn.example/ada/avatar.jpg') !== -1);
  assert.ok(photo.indexOf('>AC<') === -1);
  assert.ok(photo.indexOf('has-photo') !== -1);

  const none = P.avatarMarkup({ name: 'No Photo', path: '', initials: 'NP', className: 'av c2', attrs: ' aria-hidden="true"' });
  assert.ok(none.indexOf('>NP<') !== -1);
  assert.ok(none.indexOf('<img') === -1);
  assert.ok(none.indexOf('data-avatar-path') === -1);

  const pendingAuth = {
    avatarUrl: function () { return Promise.resolve('https://cdn.example/later.jpg'); },
    avatarUrlSync: function () { return ''; },
    avatarKnown: function () { return false; }
  };
  global.WBAuth = pendingAuth;
  const pending = P.avatarMarkup({ name: 'Later Person', path: 'later/avatar.jpg', initials: 'LP', className: 'av c3', attrs: ' aria-hidden="true"' });
  assert.ok(pending.indexOf('>LP<') === -1, 'initials are not drawn while the photo is still loading');
  assert.ok(pending.indexOf('data-avatar-fallback="LP"') !== -1);
  assert.ok(pending.indexOf('<img') === -1);

  global.WBAuth = {
    avatarUrlSync: function (path) { return path === 'kim/avatar.jpg' ? 'https://cdn.example/kim.jpg' : ''; },
    avatarKnown: function (path) { return path === 'kim/avatar.jpg' || path === 'plain/avatar.jpg'; },
    avatarUrl: function () { return Promise.resolve(''); }
  };
  const list = H.listHtml([{
    id: 'p1',
    title: 'Saturday',
    body: 'See you there',
    author: { name: 'Coach Kim', role: 'Trainer', verified: false, avatarPath: 'kim/avatar.jpg' }
  }]);
  assert.ok(list.indexOf('https://cdn.example/kim.jpg') !== -1);
  assert.ok(list.indexOf('>CK<') === -1);
  const plain = H.listHtml([{
    id: 'p2',
    title: 'Notes',
    body: 'Hello',
    author: { name: 'Pat Client', role: 'Free Client', verified: false }
  }]);
  assert.ok(plain.indexOf('<img') === -1);
  assert.ok(plain.indexOf('>PC<') !== -1);

  const header = {
    html: '',
    text: '',
    isConnected: true,
    classList: { add: function () {}, remove: function () {} },
    setAttribute: function () {},
    querySelector: function () { return null; }
  };
  Object.defineProperty(header, 'textContent', {
    get: function () { return header.text; },
    set: function (v) { header.text = String(v); header.html = header.text; }
  });
  Object.defineProperty(header, 'innerHTML', {
    get: function () { return header.html; },
    set: function (v) { header.html = String(v); }
  });
  global.WBAuth = {
    avatarUrlSync: function () { return 'https://cdn.example/me.jpg'; },
    avatarKnown: function () { return true; },
    avatarUrl: function () { return Promise.resolve('https://cdn.example/me.jpg'); }
  };
  P.paintAvatar(header, { name: 'Ada Coach', path: 'ada/avatar.jpg', initials: 'AC' });
  assert.ok(header.html.indexOf('https://cdn.example/me.jpg') !== -1);
  assert.ok(header.html.indexOf('>AC<') === -1);
  global.WBAuth = {
    avatarUrlSync: function () { return ''; },
    avatarKnown: function () { return true; },
    avatarUrl: function () { return Promise.resolve(''); }
  };
  P.paintAvatar(header, { name: 'No Photo', path: '', initials: 'NP' });
  assert.strictEqual(header.text, 'NP');

  delete global.__wbTestDb;
  console.log('photo-cache ok', { signed: signed });
})().catch(function (err) {
  console.error(err);
  process.exit(1);
});
