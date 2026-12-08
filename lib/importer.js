'use strict';

// Importing from other browsers on this computer: bookmarks, history and sign-ins (cookies).
//   Chromium browsers (Chrome, Brave, Edge, Vivaldi, Arc, Chromium): Bookmarks (JSON), History and
//     Cookies (SQLite). Cookie values are encrypted: on macOS with a key in the login keychain
//     ("Chrome Safe Storage" etc.; macOS asks the user once to allow Operecs to read it), on Windows
//     with a DPAPI-protected key in "Local State". Values Chrome encrypted with its app-bound key
//     (v20, Windows Chrome 127+) can't be read by another app and are skipped.
//   Firefox: places.sqlite (bookmarks + history) and cookies.sqlite (plain values) of the default
//     profile.
//   Safari (macOS): Bookmarks.plist and History.db. They need Full Disk Access for Operecs;
//     without it reading fails with EPERM and the import page shows how to allow it. Safari's
//     cookies live in its sandbox container in a private format and aren't imported.
// Every database is copied to a temporary folder first (browsers keep them locked while open) and
// the copy is deleted afterwards. Nothing leaves this computer.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { app, dialog, session, shell } = require('electron');
const bookmarks = require('../bookmarks');
const historyDb = require('../history-db');
const { isWeb } = require('./urls');
const M = require('./context');

const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';
const CHROME_EPOCH_OFFSET_S = 11644473600; // seconds between 1601-01-01 and 1970-01-01
const MAC_EPOCH_OFFSET_S = 978307200; // seconds between 1970-01-01 and 2001-01-01
const COOKIE_LIMIT = 20000;

// ---------------------------------------------------------------- finding browsers

function chromiumCandidates() {
  const home = os.homedir();
  if (isMac) {
    const base = path.join(home, 'Library', 'Application Support');
    return [
      ['Google Chrome', 'Google/Chrome', 'Chrome Safe Storage'],
      ['Arc', 'Arc/User Data', 'Arc Safe Storage'],
      ['Brave', 'BraveSoftware/Brave-Browser', 'Brave Safe Storage'],
      ['Microsoft Edge', 'Microsoft Edge', 'Microsoft Edge Safe Storage'],
      ['Vivaldi', 'Vivaldi', 'Vivaldi Safe Storage'],
      ['Chromium', 'Chromium', 'Chromium Safe Storage'],
    ].map(([name, dir, keychain]) => ({ name, root: path.join(base, dir), keychain }));
  }
  if (isWin) {
    const base = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    return [
      ['Google Chrome', 'Google/Chrome'],
      ['Brave', 'BraveSoftware/Brave-Browser'],
      ['Microsoft Edge', 'Microsoft/Edge'],
      ['Vivaldi', 'Vivaldi'],
    ].map(([name, dir]) => ({ name, root: path.join(base, dir, 'User Data') }));
  }
  const base = path.join(home, '.config');
  return [
    ['Google Chrome', 'google-chrome'],
    ['Chromium', 'chromium'],
    ['Brave', 'BraveSoftware/Brave-Browser'],
    ['Microsoft Edge', 'microsoft-edge'],
    ['Vivaldi', 'vivaldi'],
  ].map(([name, dir]) => ({ name, root: path.join(base, dir) }));
}

const exists = (f) => {
  try {
    return fs.existsSync(f);
  } catch {
    return false;
  }
};

function chromiumSource(c) {
  const profile = path.join(c.root, 'Default');
  const cookies = [path.join(profile, 'Network', 'Cookies'), path.join(profile, 'Cookies')].find(exists);
  const src = {
    id: `chromium:${c.name}`,
    name: c.name,
    kind: 'chromium',
    profile,
    root: c.root,
    keychain: c.keychain,
    bookmarksFile: path.join(profile, 'Bookmarks'),
    historyFile: path.join(profile, 'History'),
    cookiesFile: cookies,
  };
  src.has = {
    bookmarks: exists(src.bookmarksFile),
    history: exists(src.historyFile),
    // Linux keeps the key in the desktop keyring; parked with the Linux build
    cookies: !!cookies && (isMac || isWin),
  };
  return src.has.bookmarks || src.has.history ? src : null;
}

// Firefox's default profile: the one its install section points at, else Default=1, else the first.
function firefoxSource() {
  const home = os.homedir();
  const root = isMac
    ? path.join(home, 'Library', 'Application Support', 'Firefox')
    : isWin
      ? path.join(process.env.APPDATA || path.join(home, 'AppData', 'Roaming'), 'Mozilla', 'Firefox')
      : path.join(home, '.mozilla', 'firefox');
  let ini;
  try {
    ini = fs.readFileSync(path.join(root, 'profiles.ini'), 'utf8');
  } catch {
    return null;
  }
  const sections = [];
  let cur = null;
  for (const raw of ini.split(/\r?\n/)) {
    const line = raw.trim();
    const head = /^\[(.+)\]$/.exec(line);
    if (head) sections.push((cur = { name: head[1], v: {} }));
    else if (cur && line.includes('=')) cur.v[line.slice(0, line.indexOf('=')).trim()] = line.slice(line.indexOf('=') + 1).trim();
  }
  const resolve = (p, relative) => (relative === '0' ? p : path.join(root, p));
  const install = sections.find((s) => s.name.startsWith('Install') && s.v.Default);
  let dir = install ? path.join(root, install.v.Default) : null;
  if (!dir || !exists(path.join(dir, 'places.sqlite'))) {
    const profiles = sections.filter((s) => s.name.startsWith('Profile') && s.v.Path);
    const pick = profiles.find((s) => s.v.Default === '1' && exists(path.join(resolve(s.v.Path, s.v.IsRelative), 'places.sqlite'))) ||
      profiles.find((s) => exists(path.join(resolve(s.v.Path, s.v.IsRelative), 'places.sqlite')));
    dir = pick ? resolve(pick.v.Path, pick.v.IsRelative) : null;
  }
  if (!dir) return null;
  const places = path.join(dir, 'places.sqlite');
  const cookies = path.join(dir, 'cookies.sqlite');
  return {
    id: 'firefox',
    name: 'Firefox',
    kind: 'firefox',
    profile: dir,
    places,
    cookiesFile: cookies,
    has: { bookmarks: exists(places), history: exists(places), cookies: exists(cookies) },
  };
}

function safariSource() {
  if (!isMac) return null;
  const dir = path.join(os.homedir(), 'Library', 'Safari');
  if (!exists(dir)) return null;
  return {
    id: 'safari',
    name: 'Safari',
    kind: 'safari',
    bookmarksFile: path.join(dir, 'Bookmarks.plist'),
    historyFile: path.join(dir, 'History.db'),
    // existsSync works without Full Disk Access, reading doesn't
    has: { bookmarks: true, history: true, cookies: false },
  };
}

function importSources() {
  return [...chromiumCandidates().map(chromiumSource), firefoxSource(), safariSource()].filter(Boolean);
}

// What the import pages show (no paths).
const listSources = () => importSources().map(({ id, name, kind, has }) => ({ id, name, kind, has }));

// Old callers name a source by its name ("Brave"); new ones by id.
const findSource = (key) => importSources().find((s) => s.id === key || s.name === key);

// ---------------------------------------------------------------- helpers

// Copies a SQLite file (with its -wal/-shm journal, so recent changes come along) to a temporary
// folder and opens the copy read-only. Returns { db, done }.
async function openCopy(file) {
  const dir = await fs.promises.mkdtemp(path.join(app.getPath('temp'), 'operecs-import-'));
  const copy = path.join(dir, path.basename(file));
  try {
    await fs.promises.copyFile(file, copy);
    for (const ext of ['-wal', '-shm']) if (exists(file + ext)) await fs.promises.copyFile(file + ext, copy + ext).catch(() => {});
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(copy);
    return { db, done: () => { try { db.close(); } catch {} fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {}); } };
  } catch (err) {
    fs.promises.rm(dir, { recursive: true, force: true }).catch(() => {});
    throw friendly(err);
  }
}

function friendly(err) {
  if (err && (err.code === 'EPERM' || err.code === 'EACCES') && isMac) {
    const e = new Error('Operecs needs Full Disk Access to read this browser’s data.');
    e.needsAccess = true;
    return e;
  }
  if (err && (err.code === 'EBUSY' || /locked/i.test(err.message || ''))) return new Error('The browser has its data locked. Quit it and try again.');
  return err;
}

const webOnly = (rows) => rows.filter((r) => r.url && isWeb(r.url)).map((r) => ({ url: r.url, title: r.title || r.url, time: Number(r.time) }));

function addVisits(rows) {
  const count = historyDb.importVisits(webOnly(rows));
  M.rebuildMenuSoon();
  return count;
}

// ---------------------------------------------------------------- Chromium

async function chromiumBookmarks(src) {
  const json = JSON.parse(await fs.promises.readFile(src.bookmarksFile, 'utf8'));
  return bookmarks.importChromeJson(json, `Imported from ${src.name}`);
}

async function chromiumHistory(src) {
  const { db, done } = await openCopy(src.historyFile);
  try {
    // visit_time (µs since 1601) is too large for a JS number; convert to Unix ms in SQL
    const rows = db
      .prepare(
        `SELECT u.url AS url, u.title AS title, (v.visit_time / 1000) - ${CHROME_EPOCH_OFFSET_S * 1000} AS time FROM visits v JOIN urls u ON v.url = u.id
         WHERE u.url LIKE 'http%' ORDER BY v.visit_time DESC LIMIT ${M.HISTORY_IMPORT_LIMIT}`,
      )
      .all();
    return addVisits(rows);
  } finally {
    done();
  }
}

function run(cmd, args, input) {
  return new Promise((resolve, reject) => {
    const p = execFile(cmd, args, { timeout: 120000, maxBuffer: 1024 * 1024, windowsHide: true }, (err, stdout) => (err ? reject(err) : resolve(String(stdout))));
    if (input !== undefined) p.stdin.end(input);
  });
}

// The key that decrypts the browser's cookie values.
async function chromiumKey(src) {
  if (isMac) {
    // macOS shows "Operecs wants to use your confidential information stored in “… Safe Storage”"
    let password;
    try {
      password = (await run('/usr/bin/security', ['find-generic-password', '-w', '-s', src.keychain])).trim();
    } catch {
      throw new Error(`Operecs couldn't read ${src.name}'s key from the keychain (the request was denied or the item is missing).`);
    }
    return { mac: crypto.pbkdf2Sync(password, 'saltysalt', 1003, 16, 'sha1') };
  }
  // Windows: Local State holds the AES key, protected with DPAPI for this Windows user
  const state = JSON.parse(await fs.promises.readFile(path.join(src.root, 'Local State'), 'utf8'));
  const enc = Buffer.from(state.os_crypt.encrypted_key, 'base64');
  if (enc.subarray(0, 5).toString() !== 'DPAPI') throw new Error(`${src.name}'s key is in an unknown format.`);
  const script =
    'Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd().Trim());' +
    '[Convert]::ToBase64String([Security.Cryptography.ProtectedData]::Unprotect($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser))';
  const out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], enc.subarray(5).toString('base64'));
  return { win: Buffer.from(out.trim(), 'base64') };
}

function decryptValue(key, buf, stripHash) {
  if (!buf || !buf.length) return null;
  const prefix = buf.subarray(0, 3).toString();
  let plain;
  if (key.mac && prefix === 'v10') {
    const d = crypto.createDecipheriv('aes-128-cbc', key.mac, Buffer.alloc(16, ' '));
    plain = Buffer.concat([d.update(buf.subarray(3)), d.final()]);
  } else if (key.win && (prefix === 'v10' || prefix === 'v11')) {
    const nonce = buf.subarray(3, 15);
    const tag = buf.subarray(buf.length - 16);
    const d = crypto.createDecipheriv('aes-256-gcm', key.win, nonce);
    d.setAuthTag(tag);
    plain = Buffer.concat([d.update(buf.subarray(15, buf.length - 16)), d.final()]);
  } else {
    return null; // v20 (Chrome's app-bound encryption) or unknown
  }
  // since cookie DB version 24 the value starts with SHA-256 of the host
  return (stripHash ? plain.subarray(32) : plain).toString('utf8');
}

const SAME_SITE = { '-1': 'unspecified', 0: 'no_restriction', 1: 'lax', 2: 'strict' };

async function chromiumCookies(src) {
  const key = await chromiumKey(src);
  const { db, done } = await openCopy(src.cookiesFile);
  let rows;
  let version = 0;
  try {
    try {
      version = Number(db.prepare("SELECT value FROM meta WHERE key = 'version'").get().value) || 0;
    } catch {}
    const cols = new Set(db.prepare('PRAGMA table_info(cookies)').all().map((c) => c.name));
    const partition = cols.has('top_frame_site_key') ? "AND (top_frame_site_key IS NULL OR top_frame_site_key = '')" : '';
    rows = db
      .prepare(
        `SELECT host_key, name, value, encrypted_value, path, is_secure, is_httponly, samesite, has_expires,
                (expires_utc / 1000000) - ${CHROME_EPOCH_OFFSET_S} AS expires
         FROM cookies WHERE (has_expires = 0 OR expires_utc / 1000000 - ${CHROME_EPOCH_OFFSET_S} > CAST(strftime('%s','now') AS INTEGER)) ${partition}
         ORDER BY last_access_utc DESC LIMIT ${COOKIE_LIMIT}`,
      )
      .all();
  } finally {
    done();
  }
  const list = [];
  let unreadable = 0;
  for (const r of rows) {
    let value = r.value;
    if (!value && r.encrypted_value && r.encrypted_value.length) {
      try {
        value = decryptValue(key, Buffer.from(r.encrypted_value), version >= 24);
      } catch {
        value = null;
      }
      if (value === null) {
        unreadable++;
        continue;
      }
    }
    list.push({
      host: r.host_key,
      name: r.name,
      value: value || '',
      path: r.path || '/',
      secure: !!r.is_secure,
      httpOnly: !!r.is_httponly,
      sameSite: SAME_SITE[String(r.samesite)] || 'unspecified',
      expires: r.has_expires ? Number(r.expires) : null,
    });
  }
  const added = await setCookies(list);
  return { count: added, skipped: unreadable + (list.length - added) };
}

// ---------------------------------------------------------------- Firefox

async function firefoxBookmarks(src) {
  const { db, done } = await openCopy(src.places);
  let rows;
  try {
    rows = db
      .prepare(
        `SELECT b.id, b.type, b.parent, b.position, b.title, b.guid, p.url FROM moz_bookmarks b
         LEFT JOIN moz_places p ON p.id = b.fk ORDER BY b.parent, b.position`,
      )
      .all();
  } finally {
    done();
  }
  const byParent = new Map();
  for (const r of rows) {
    if (!byParent.has(r.parent)) byParent.set(r.parent, []);
    byParent.get(r.parent).push(r);
  }
  // to the shape bookmarks.importChromeJson takes
  const node = (r) =>
    r.type === 2
      ? { type: 'folder', name: r.title || 'Folder', children: (byParent.get(r.id) || []).map(node).filter(Boolean) }
      : r.type === 1 && r.url
        ? { type: 'url', name: r.title || r.url, url: r.url }
        : null;
  const root = (guid) => {
    const r = rows.find((x) => x.guid === guid);
    return r ? (byParent.get(r.id) || []).map(node).filter(Boolean) : [];
  };
  const json = {
    roots: {
      bookmark_bar: { type: 'folder', children: root('toolbar_____') },
      other: { type: 'folder', children: [...root('menu________'), ...root('unfiled_____')] },
      synced: { type: 'folder', children: root('mobile______') },
    },
  };
  return bookmarks.importChromeJson(json, 'Imported from Firefox');
}

async function firefoxHistory(src) {
  const { db, done } = await openCopy(src.places);
  try {
    const rows = db
      .prepare(
        `SELECT p.url AS url, p.title AS title, v.visit_date / 1000 AS time FROM moz_historyvisits v
         JOIN moz_places p ON p.id = v.place_id WHERE p.url LIKE 'http%' ORDER BY v.visit_date DESC LIMIT ${M.HISTORY_IMPORT_LIMIT}`,
      )
      .all();
    return addVisits(rows);
  } finally {
    done();
  }
}

async function firefoxCookies(src) {
  const { db, done } = await openCopy(src.cookiesFile);
  let rows;
  try {
    rows = db
      .prepare(
        `SELECT host, name, value, path, expiry, isSecure, isHttpOnly, sameSite FROM moz_cookies
         WHERE originAttributes = '' ORDER BY lastAccessed DESC LIMIT ${COOKIE_LIMIT}`,
      )
      .all();
  } finally {
    done();
  }
  const now = Date.now() / 1000;
  const list = [];
  for (const r of rows) {
    // newer Firefox versions store expiry in milliseconds
    const expires = Number(r.expiry) > 1e11 ? Number(r.expiry) / 1000 : Number(r.expiry);
    if (expires && expires < now) continue;
    list.push({
      host: r.host,
      name: r.name,
      value: r.value || '',
      path: r.path || '/',
      secure: !!r.isSecure,
      httpOnly: !!r.isHttpOnly,
      sameSite: r.sameSite === 2 ? 'strict' : r.sameSite === 1 ? 'lax' : r.isSecure ? 'no_restriction' : 'lax',
      expires: expires || null,
    });
  }
  const added = await setCookies(list);
  return { count: added, skipped: list.length - added };
}

// ---------------------------------------------------------------- Safari

// Binary property list (bplist00) reader: enough for Bookmarks.plist.
function parseBplist(buf) {
  if (buf.subarray(0, 8).toString() !== 'bplist00') throw new Error('Not a binary property list.');
  const t = buf.length - 32;
  const offSize = buf[t + 6];
  const refSize = buf[t + 7];
  const numObjects = Number(buf.readBigUInt64BE(t + 8));
  const top = Number(buf.readBigUInt64BE(t + 16));
  const tableAt = Number(buf.readBigUInt64BE(t + 24));
  const uint = (at, size) => {
    let v = 0;
    for (let i = 0; i < size; i++) v = v * 256 + buf[at + i];
    return v;
  };
  const offsets = [];
  for (let i = 0; i < numObjects; i++) offsets.push(uint(tableAt + i * offSize, offSize));
  const seen = new Set();
  const read = (ref) => {
    if (seen.has(ref)) throw new Error('Loop in property list.');
    seen.add(ref);
    try {
      return obj(offsets[ref]);
    } finally {
      seen.delete(ref);
    }
  };
  const lengthAt = (at, low) => {
    if (low !== 0xf) return { len: low, start: at + 1 };
    const size = 1 << (buf[at + 1] & 0xf);
    return { len: uint(at + 2, size), start: at + 2 + size };
  };
  function obj(at) {
    const marker = buf[at];
    const hi = marker >> 4;
    const low = marker & 0xf;
    switch (hi) {
      case 0x0:
        return low === 0x9 ? true : low === 0x8 ? false : null;
      case 0x1:
        return uint(at + 1, 1 << low);
      case 0x2:
        return low === 3 ? buf.readDoubleBE(at + 1) : buf.readFloatBE(at + 1);
      case 0x3:
        return new Date((buf.readDoubleBE(at + 1) + MAC_EPOCH_OFFSET_S) * 1000);
      case 0x4: {
        const { len, start } = lengthAt(at, low);
        return buf.subarray(start, start + len);
      }
      case 0x5: {
        const { len, start } = lengthAt(at, low);
        return buf.subarray(start, start + len).toString('latin1');
      }
      case 0x6: {
        const { len, start } = lengthAt(at, low);
        const b = Buffer.from(buf.subarray(start, start + len * 2));
        b.swap16();
        return b.toString('utf16le');
      }
      case 0x8:
        return uint(at + 1, low + 1);
      case 0xa: {
        const { len, start } = lengthAt(at, low);
        const out = [];
        for (let i = 0; i < len; i++) out.push(read(uint(start + i * refSize, refSize)));
        return out;
      }
      case 0xd: {
        const { len, start } = lengthAt(at, low);
        const out = {};
        for (let i = 0; i < len; i++) {
          const k = read(uint(start + i * refSize, refSize));
          out[k] = read(uint(start + (len + i) * refSize, refSize));
        }
        return out;
      }
      default:
        return null;
    }
  }
  return read(top);
}

async function safariBookmarks(src) {
  let plist;
  try {
    plist = parseBplist(await fs.promises.readFile(src.bookmarksFile));
  } catch (err) {
    throw friendly(err);
  }
  const node = (n) => {
    if (!n || typeof n !== 'object') return null;
    if (n.WebBookmarkType === 'WebBookmarkTypeLeaf' && n.URLString) {
      return { type: 'url', name: (n.URIDictionary && n.URIDictionary.title) || n.URLString, url: n.URLString };
    }
    if (n.WebBookmarkType === 'WebBookmarkTypeList') {
      const title = n.Title === 'com.apple.ReadingList' ? 'Reading List' : n.Title || 'Folder';
      return { type: 'folder', name: title, children: (n.Children || []).map(node).filter(Boolean) };
    }
    return null;
  };
  const top = (plist.Children || []).map(node).filter(Boolean);
  const bar = top.find((f) => f.name === 'BookmarksBar');
  const menu = top.find((f) => f.name === 'BookmarksMenu');
  const rest = top.filter((f) => f !== bar && f !== menu);
  const json = {
    roots: {
      bookmark_bar: { type: 'folder', children: bar ? bar.children : [] },
      other: { type: 'folder', children: [...(menu ? menu.children : []), ...rest] },
    },
  };
  return bookmarks.importChromeJson(json, 'Imported from Safari');
}

async function safariHistory(src) {
  const { db, done } = await openCopy(src.historyFile);
  try {
    const rows = db
      .prepare(
        `SELECT i.url AS url, v.title AS title, (v.visit_time + ${MAC_EPOCH_OFFSET_S}) * 1000 AS time FROM history_visits v
         JOIN history_items i ON i.id = v.history_item WHERE i.url LIKE 'http%' ORDER BY v.visit_time DESC LIMIT ${M.HISTORY_IMPORT_LIMIT}`,
      )
      .all();
    return addVisits(rows);
  } finally {
    done();
  }
}

// ---------------------------------------------------------------- cookies into Operecs

// Sets cookies in the normal (non-private) session. Returns how many were accepted.
async function setCookies(list) {
  const ses = session.defaultSession;
  let added = 0;
  for (const c of list) {
    const host = c.host.replace(/^\./, '');
    if (!host) continue;
    const hostOnly = !c.host.startsWith('.') || c.name.startsWith('__Host-');
    const details = {
      url: `${c.secure ? 'https' : 'http'}://${host}${c.path.startsWith('/') ? c.path : '/'}`,
      name: c.name,
      value: c.value,
      path: c.name.startsWith('__Host-') ? '/' : c.path,
      secure: c.secure || c.name.startsWith('__Host-') || c.name.startsWith('__Secure-') || c.sameSite === 'no_restriction',
      httpOnly: c.httpOnly,
      sameSite: c.sameSite,
    };
    if (!hostOnly) details.domain = c.host;
    if (c.expires) details.expirationDate = c.expires;
    try {
      await ses.cookies.set(details);
      added++;
    } catch {
      // a cookie Chromium refuses (invalid name/domain) is skipped
    }
  }
  await ses.cookies.flushStore().catch(() => {});
  return added;
}

// ---------------------------------------------------------------- entry points

const READERS = {
  chromium: { bookmarks: chromiumBookmarks, history: chromiumHistory, cookies: chromiumCookies },
  firefox: { bookmarks: firefoxBookmarks, history: firefoxHistory, cookies: firefoxCookies },
  safari: { bookmarks: safariBookmarks, history: safariHistory },
};

// Imports what's asked ({ bookmarks, history, cookies }) from one source. Each part reports
// separately, so a refused keychain prompt doesn't lose the bookmarks.
async function runImport(key, what = {}) {
  const src = findSource(key);
  if (!src) throw new Error('That browser was not found on this computer.');
  const out = { from: src.name };
  for (const part of ['bookmarks', 'history', 'cookies']) {
    if (!what[part] || !src.has[part]) continue;
    try {
      const r = await READERS[src.kind][part](src);
      out[part] = typeof r === 'number' ? { count: r } : r;
    } catch (err) {
      const e = friendly(err);
      out[part] = { error: e.message || String(e), needsAccess: !!e.needsAccess };
    }
  }
  return out;
}

const openFullDiskAccess = () => shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_AllFiles');

// ---- the older per-part calls (Bookmarks and History pages)

async function importBookmarks(w, key) {
  if (key === 'html') {
    const { canceled, filePaths } = await dialog.showOpenDialog(w.win, {
      title: 'Import bookmarks from an HTML file',
      filters: [{ name: 'Bookmarks HTML', extensions: ['html', 'htm'] }],
      properties: ['openFile'],
    });
    if (canceled || !filePaths[0]) return null;
    const html = await fs.promises.readFile(filePaths[0], 'utf8');
    return { count: bookmarks.importHtml(html, `Imported from ${path.basename(filePaths[0])}`), from: path.basename(filePaths[0]) };
  }
  const r = await runImport(key, { bookmarks: true });
  if (r.bookmarks && r.bookmarks.error) throw new Error(r.bookmarks.error);
  return { count: (r.bookmarks && r.bookmarks.count) || 0, from: r.from };
}

async function importHistory(key) {
  const r = await runImport(key, { history: true });
  if (r.history && r.history.error) throw new Error(r.history.error);
  return { count: (r.history && r.history.count) || 0, from: r.from };
}

module.exports = { importSources, listSources, runImport, importBookmarks, importHistory, openFullDiskAccess, _test: { parseBplist, decryptValue } };
