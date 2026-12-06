#!/usr/bin/env node
/* Content hash of the static files the service worker may cache.
   GitHub Pages serves this repo as-is, so the worker cannot learn the
   deploy SHA by itself. --write stamps sw.js. --check fails when the
   stamp is stale. */
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const VERSION_RE = /var WB_SHELL_VERSION = '[^']*';/;
const SKIP_DIR = { tests: 1, supabase: 1, scripts: 1, '.github': 1, node_modules: 1, '.git': 1 };
const EXT_RE = /\.(?:js|css|html|webmanifest|png|jpe?g|webp|gif|svg|ico|woff2?)$/i;

function walk(dir, out) {
  fs.readdirSync(dir, { withFileTypes: true }).forEach(function (ent) {
    if (ent.name.charAt(0) === '.' && ent.name !== '.github') return;
    var full = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      if (dir === root && SKIP_DIR[ent.name]) return;
      walk(full, out);
      return;
    }
    var rel = path.relative(root, full).split(path.sep).join('/');
    if (!EXT_RE.test(rel)) return;
    if (/^(?:tests|supabase|scripts|.github)\//.test(rel)) return;
    out.push(rel);
  });
}

function files() {
  var list = [];
  walk(root, list);
  list.sort();
  return list;
}

function normalize(rel, buf) {
  if (rel !== 'sw.js') return buf;
  return Buffer.from(buf.toString('utf8').replace(VERSION_RE, "var WB_SHELL_VERSION = '';"));
}

function hash() {
  var h = crypto.createHash('sha256');
  files().forEach(function (rel) {
    h.update(rel);
    h.update('\0');
    h.update(normalize(rel, fs.readFileSync(path.join(root, rel))));
    h.update('\0');
  });
  return h.digest('hex').slice(0, 12);
}

function current() {
  var sw = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
  var match = sw.match(/var WB_SHELL_VERSION = '([^']*)';/);
  if (!match) throw new Error('WB_SHELL_VERSION is missing from sw.js');
  return match[1];
}

function write(version) {
  var file = path.join(root, 'sw.js');
  var sw = fs.readFileSync(file, 'utf8');
  if (!VERSION_RE.test(sw)) throw new Error('WB_SHELL_VERSION is missing from sw.js');
  fs.writeFileSync(file, sw.replace(VERSION_RE, "var WB_SHELL_VERSION = '" + version + "';"));
}

function main() {
  var version = hash();
  var check = process.argv.indexOf('--check') !== -1;
  var stamp = process.argv.indexOf('--write') !== -1;
  if (stamp) {
    write(version);
    console.log(version);
    return;
  }
  var have = current();
  if (check && have !== version) {
    console.error('sw.js version is ' + have + ' but the static app files hash to ' + version + '.');
    console.error('Run: node scripts/sw-version.js --write');
    process.exit(1);
  }
  console.log(check ? 'sw.js version ' + version : version);
}

if (require.main === module) main();
else module.exports = { hash: hash, current: current, write: write, files: files };
