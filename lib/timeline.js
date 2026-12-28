'use strict';

// Time machine: which pages were open when, and which one was in front, so Step back can go back to any
// moment (ui/past.js draws it). Two tables in History.sqlite:
//
//   stretches  one row per page a tab stayed on: from when until when, in which window and space
//   looks      what was in front from a moment on (0: nobody was looking)
//
// Every change of a tab ends up in sendTabs() in main.js, which calls note(); a moment later the open
// tabs are compared with the open stretches. Never private windows, web apps, agents or Operecs' own
// pages. Whatever is cleared from the history is cleared here too (forget). Each stretch has a small
// picture in <profile>/past, encrypted like the ones of open tabs (lib/pictures.js).
// Names from main.js are reached through M (lib/context.js).

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { app, powerMonitor } = require('electron');
const historyDb = require('../history-db');
const pictures = require('./pictures');
const { isWeb, siteOf } = require('./urls');
const { pageOf } = require('./tabs');
const M = require('./context');

const DAY = 86400000;
const SETTLE = 900; // ms: a page only passed through (a redirect) isn't a stretch
const AWAY = 60000; // another app in front for this long: nobody is looking
const PICTURE = 480; // px wide
const ROOM = 200 * 1024 * 1024; // bytes of pictures; the oldest go first
const CHUNK = 3 * DAY;

const open = new Map(); // tab key -> its open stretch
const forgotten = new Map(); // tab key -> the address that was cleared while it was open
let q = null;
let timer = null;
let awayTimer = null;
let front = 0; // the stretch in front
let stopped = true;

const newKey = () => crypto.randomBytes(8).toString('hex');
const goodKey = (key) => typeof key === 'string' && /^[0-9a-f]{16}$/.test(key);
const on = () => !stopped && M.store.data.settings.timeMachine !== false;
const keeps = (w) => !w.private && !w.app && !w.agent;
const folder = () => path.join(app.getPath('userData'), 'past');
const fileOf = (id) => path.join(folder(), String(Number(id)));

// ---------------------------------------------------------------- writing

function note() {
  if (on() && !timer) timer = setTimeout(write, SETTLE);
}

function write() {
  clearTimeout(timer);
  timer = null;
  if (!on()) return;
  const now = Date.now();
  historyDb.transaction(() => {
    const here = new Set();
    for (const w of M.windows) {
      if (!keeps(w)) continue;
      for (const t of w.tabs) {
        const { url, title } = pageOf(t);
        if (t.burner || !isWeb(url) || forgotten.get(t.key) === url) continue;
        forgotten.delete(t.key);
        here.add(t.key);
        const is = { win: w.key, space: t.workspace || 'Default', url, title: title || '', tint: /^#[0-9a-f]{6}/i.test(t.themeColor || '') ? t.themeColor.slice(0, 7) : '', pinned: t.pinned ? 1 : 0, account: t.account || '' };
        const was = open.get(t.key);
        if (was && was.url === is.url && was.space === is.space && was.win === is.win) {
          if (was.title !== is.title || was.tint !== is.tint || was.pinned !== is.pinned) q.change.run(is.title, is.tint, is.pinned, was.id);
          Object.assign(was, is);
          continue;
        }
        if (was) q.end.run(now, was.id);
        const { lastInsertRowid } = q.start.run(t.key, is.win, is.space, is.url, is.title, siteOf(url) || '', is.tint, is.pinned, is.account, was ? now : Math.min(now, t.created || now));
        open.set(t.key, { ...is, id: Number(lastInsertRowid) });
      }
    }
    for (const [key, s] of open) {
      if (here.has(key)) continue;
      q.end.run(now, s.id);
      open.delete(key);
    }
    look(now);
    q.alive.run(now);
  });
}

function look(now) {
  const w = M.lastFocused && M.windows.includes(M.lastFocused) && keeps(M.lastFocused) ? M.lastFocused : M.windows.find(keeps);
  const tab = w && M.activeTab(w);
  const s = tab && open.get(tab.key);
  const id = s ? s.id : 0;
  if (id === front) return;
  front = id;
  q.look.run(now, id);
}

// Another app came to the front, or the computer went to sleep.
function away(now = false) {
  clearTimeout(awayTimer);
  const at = Date.now();
  const leave = () => {
    if (!on() || !front || (!now && M.windows.some((w) => M.liveWindow(w) && w.win.isFocused()))) return;
    write();
    front = 0;
    q.look.run(at, 0);
  };
  if (now) leave();
  else awayTimer = setTimeout(leave, AWAY);
}
function back() {
  clearTimeout(awayTimer);
  note();
}

// The page as it was last on screen (lib/stepback.js has just taken it).
function picture(tab, img) {
  if (!on() || !keeps(tab.w) || tab.burner) return;
  if (!open.has(tab.key) || open.get(tab.key).url !== pageOf(tab).url) write();
  const s = open.get(tab.key);
  if (!s) return;
  const { width, height } = img.getSize();
  const jpeg = (width > PICTURE ? img.resize({ width: PICTURE, quality: 'good' }) : img).toJPEG(72);
  pictures
    .write(fileOf(s.id), { at: Date.now(), ratio: height / width }, jpeg)
    .then(() => !stopped && q.ratio.run(height / width, s.id))
    .catch((err) => console.warn('Past picture:', err.message));
}

// ---------------------------------------------------------------- reading

const strip = (s) => ({ id: s.id, key: s.tab, win: s.win, space: s.space, url: s.url, title: s.title, site: s.site, tint: s.tint, pinned: !!s.pinned, start: s.start, end: s.end, ratio: s.ratio || 0 });

// Three days before a moment, for the tape; `first` says how far back there is anything.
function chunk(before) {
  write();
  const to = Number(before) || Date.now() + 1;
  const first = (q.first.get() || {}).start || 0;
  let from = to - CHUNK;
  const last = q.lastBefore.get(to); // days without a single page are skipped over
  if (last && last.time < from) from = last.time - CHUNK;
  const stretches = q.between.all(to, from).map(strip);
  const icons = {};
  for (const s of stretches) if (!(s.site in icons)) icons[s.site] = historyDb.siteIcon(s.site);
  return { from, to, first, now: Date.now(), stretches, looks: q.looks.all(from, to).map((l) => [l.time, l.stretch]), icons };
}

async function images(ids) {
  const list = (Array.isArray(ids) ? ids : []).slice(0, 40).map(Number).filter(Number.isInteger);
  const all = await Promise.all(list.map(async (id) => ({ id, p: await pictures.read(fileOf(id)) })));
  return all.filter((x) => x.p).map(({ id, p }) => ({ id, ratio: p.ratio, image: `data:image/jpeg;base64,${p.jpeg.toString('base64')}` }));
}

// The picture of a page as it was around a time (Trails).
async function imageOf(url, time) {
  const s = q.near.get(String(url), Number(time) || Date.now());
  return s ? (await images([s.id]))[0] || null : null;
}

// Pages from back then, as tabs of today with their way back; the tabs that are still on their page
// aren't opened a second time. Returns [{ id: stretch, tab }].
async function bring(w, ids, go) {
  const made = [];
  for (const id of (Array.isArray(ids) ? ids : []).slice(0, 200).map(Number)) {
    const s = q.get.get(id);
    if (!s) continue;
    const there = w.tabs.find((t) => t.key === s.tab && pageOf(t).url === s.url);
    if (there) {
      made.push({ id, tab: there.id, there: true });
      continue;
    }
    const entries = q.before.all(s.tab, s.start).reverse().map((x) => ({ url: x.url, title: x.title }));
    const tab = M.createTab(w, s.url, { background: true, lazy: true, history: { entries, index: entries.length - 1, key: s.tab, account: s.account || null, workspace: w.activeWorkspace || 'Default', seen: Date.now() } });
    const p = await pictures.read(fileOf(id));
    if (p) Object.assign(tab, { preview: `data:image/jpeg;base64,${p.jpeg.toString('base64')}`, picture: { at: p.at, ratio: p.ratio } });
    made.push({ id, tab: tab.id });
  }
  w.broughtBack = made.filter((m) => !m.there).map((m) => m.tab);
  if (go && made[0]) M.selectTab(w, made[0].tab);
  else M.sendTabs(w);
  return made;
}
// "Take them away again": only the ones nobody has looked at since
function takeAway(w) {
  const ids = w.broughtBack || [];
  w.broughtBack = null;
  for (const id of ids) {
    const t = M.getTab(w, id);
    if (t && t.pending) M.finishCloseTab(t);
  }
}

// ---------------------------------------------------------------- forgetting

// what: as in forgetHistory (main.js)
function forget({ op, time, site, url }) {
  if (!q) return;
  write();
  const gone = [];
  const drop = (rows) => {
    for (const { id } of rows) {
      gone.push(id);
      q.drop.run(id);
      q.dropLooks.run(id);
    }
  };
  historyDb.transaction(() => {
    if (op === 'since') {
      drop(q.since.all(time));
      q.cut.run(time, time);
      q.looksSince.run(time);
    } else if (op === 'site') drop(q.sites.all().filter((s) => siteOf(s.url) === site));
    else if (op === 'url') drop(q.ofUrl.all(url));
    else {
      q.dropAll.run();
      q.dropAllLooks.run();
    }
  });
  // a page that is still open isn't written down again until the tab goes somewhere
  for (const [key, s] of open) {
    if (op !== 'all' && !gone.includes(s.id)) continue;
    open.delete(key);
    forgotten.set(key, s.url);
    if (front === s.id) front = 0;
  }
  if (op === 'all') return fs.promises.rm(folder(), { recursive: true, force: true }).catch(() => {});
  return Promise.all(gone.map((id) => fs.promises.rm(fileOf(id), { force: true }).catch(() => {})));
}

function prune() {
  if (!q || stopped) return;
  const { historyKeepDays, timeMachineDays } = M.store.data.settings;
  const days = Math.min(historyKeepDays || Infinity, timeMachineDays || 30);
  const before = Date.now() - days * DAY;
  historyDb.transaction(() => {
    q.dropOld.run(before);
    q.looksBefore.run(before);
  });
  sweep().catch((err) => console.warn('Past pictures:', err.message));
}

// Pictures without a stretch, and the oldest ones beyond what they may take.
async function sweep() {
  const files = [];
  for (const name of await fs.promises.readdir(folder()).catch(() => [])) {
    const file = path.join(folder(), name);
    const s = await fs.promises.stat(file).catch(() => null);
    if (!s) continue;
    if (/^\d+$/.test(name) ? q.get.get(Number(name)) : Date.now() - s.mtimeMs < 60000) files.push({ file, size: s.size, at: s.mtimeMs });
    else await fs.promises.rm(file, { force: true });
  }
  let total = files.reduce((n, f) => n + f.size, 0);
  for (const f of files.sort((a, b) => a.at - b.at)) {
    if (total <= ROOM) break;
    total -= f.size;
    await fs.promises.rm(f.file, { force: true });
  }
}

// ---------------------------------------------------------------- beginning and end

function init() {
  const db = historyDb.connection();
  db.exec(`
    CREATE TABLE IF NOT EXISTS stretches (
      id INTEGER PRIMARY KEY AUTOINCREMENT, tab TEXT NOT NULL, win TEXT NOT NULL, space TEXT NOT NULL,
      url TEXT NOT NULL, title TEXT NOT NULL DEFAULT '', site TEXT NOT NULL DEFAULT '', tint TEXT NOT NULL DEFAULT '',
      pinned INTEGER NOT NULL DEFAULT 0, account TEXT NOT NULL DEFAULT '', start INTEGER NOT NULL, end INTEGER, ratio REAL
    );
    CREATE INDEX IF NOT EXISTS stretches_start ON stretches (start);
    CREATE INDEX IF NOT EXISTS stretches_tab ON stretches (tab, start);
    CREATE INDEX IF NOT EXISTS stretches_url ON stretches (url);
    CREATE TABLE IF NOT EXISTS looks (time INTEGER NOT NULL, stretch INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS looks_time ON looks (time);
    CREATE TABLE IF NOT EXISTS timeline_alive (only INTEGER PRIMARY KEY CHECK (only = 1), time INTEGER NOT NULL);
  `);
  q = {
    start: db.prepare('INSERT INTO stretches (tab, win, space, url, title, site, tint, pinned, account, start) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'),
    end: db.prepare('UPDATE stretches SET end = ? WHERE id = ?'),
    change: db.prepare('UPDATE stretches SET title = ?, tint = ?, pinned = ? WHERE id = ?'),
    ratio: db.prepare('UPDATE stretches SET ratio = ? WHERE id = ?'),
    look: db.prepare('INSERT INTO looks (time, stretch) VALUES (?, ?)'),
    alive: db.prepare('INSERT INTO timeline_alive (only, time) VALUES (1, ?) ON CONFLICT (only) DO UPDATE SET time = excluded.time'),
    get: db.prepare('SELECT * FROM stretches WHERE id = ?'),
    first: db.prepare('SELECT MIN(start) AS start FROM stretches'),
    lastBefore: db.prepare('SELECT MAX(time) AS time FROM looks WHERE time < ? AND stretch != 0'),
    between: db.prepare('SELECT * FROM stretches WHERE start < ? AND (end IS NULL OR end >= ?) ORDER BY start'),
    looks: db.prepare('SELECT time, stretch FROM looks WHERE time >= ? AND time < ? ORDER BY time, rowid'),
    before: db.prepare('SELECT url, title FROM stretches WHERE tab = ? AND start <= ? ORDER BY start DESC LIMIT 12'),
    near: db.prepare('SELECT id FROM stretches WHERE url = ? AND ratio IS NOT NULL ORDER BY ABS(start - ?) LIMIT 1'),
    since: db.prepare('SELECT id FROM stretches WHERE start >= ?'),
    cut: db.prepare('UPDATE stretches SET end = ? WHERE end > ?'),
    sites: db.prepare('SELECT id, url FROM stretches'),
    ofUrl: db.prepare('SELECT id FROM stretches WHERE url = ?'),
    drop: db.prepare('DELETE FROM stretches WHERE id = ?'),
    dropAll: db.prepare('DELETE FROM stretches'),
    dropOld: db.prepare('DELETE FROM stretches WHERE end IS NOT NULL AND end < ?'),
    dropLooks: db.prepare('DELETE FROM looks WHERE stretch = ?'),
    dropAllLooks: db.prepare('DELETE FROM looks'),
    looksSince: db.prepare('DELETE FROM looks WHERE time >= ?'),
    looksBefore: db.prepare('DELETE FROM looks WHERE time < ?'),
  };
  // whatever was open when Operecs last ran ended then, also after a crash
  const alive = (db.prepare('SELECT time FROM timeline_alive').get() || {}).time;
  if (alive) {
    db.prepare('UPDATE stretches SET end = MAX(start, ?) WHERE end IS NULL').run(alive);
    q.look.run(alive, 0);
  }
  stopped = false;
  prune();
  setInterval(prune, DAY / 4).unref();
  setInterval(() => on() && front && q.alive.run(Date.now()), 60000).unref();
  powerMonitor.on('suspend', () => away(true));
  powerMonitor.on('lock-screen', () => away(true));
  powerMonitor.on('resume', back);
  powerMonitor.on('unlock-screen', back);
  note();
}

// Quitting: the windows close one by one after this, which isn't the tabs being closed.
function stop() {
  if (stopped) return;
  write();
  const now = Date.now();
  historyDb.transaction(() => {
    for (const s of open.values()) q.end.run(now, s.id);
    if (front) q.look.run(now, 0);
    q.alive.run(now);
  });
  stopped = true;
}

// Settings → Privacy: switched off, everything kept so far goes.
function changed() {
  if (M.store.data.settings.timeMachine === false) {
    forget({ op: 'all' });
    forgotten.clear();
    open.clear();
  } else note();
}

module.exports = { away, back, bring, changed, chunk, forget, goodKey, imageOf, images, init, newKey, note, picture, prune, stop, takeAway, write };
