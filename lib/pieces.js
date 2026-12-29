'use strict';

// Live pieces: a part cut out of any page (a score, a chart, the state of a delivery) that stays
// alive on the new tab page, or floats over every app. page-tools/piece.js cuts and isolates; this
// module keeps the pages running and hands out their pictures.
//
// On the new tab page a piece is a picture of a page drawn out of sight: it starts when somebody looks
// at a new tab page, sends a new picture whenever the piece changes, and is put away when nothing has
// changed for a while or nobody looks. A floating piece is the page itself, showing only its part.
//
// store.data.pieces: [{ id, url, title, name, s, inset, w, h, vw, vh, account, at, bounds, floats }]
// floats: it was over every app when the browser last ran; one that was closed stays closed

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { app, BaseWindow, BrowserWindow, WebContentsView, ipcMain, screen, session } = require('electron');
const accounts = require('./accounts');
const historyDb = require('../history-db');
const pagetools = require('./pagetools');
const pictures = require('./pictures');
const protection = require('./protection');
const { untraced } = require('./tabs');
const { isWeb, siteOf } = require('./urls');
const M = require('./context');

const PRELOAD = path.join(__dirname, '..', 'gen', 'preload.js');
const MOST = 24; // pieces
const AT_ONCE = 6; // pages alive at the same time; the others wait for one to come to rest
const LINGER = 40000; // a page nobody looks at stops after this
const STILL = 50000; // …and one in which nothing changes
const STALE = 5 * 60000; // …to be loaded anew this much later, if somebody still looks
const folder = () => path.join(app.getPath('userData'), 'pieces');
const fileOf = (id) => path.join(folder(), id);
const list = () => (Array.isArray(M.store.data.pieces) ? M.store.data.pieces : (M.store.data.pieces = []));
const get = (id) => list().find((p) => p.id === id) || null;

const cuts = new Map(); // just cut, not kept yet: id -> { piece, jpeg }
const hosts = new Map(); // id -> the page that keeps a piece alive out of sight
const floats = new Map(); // id -> the window it floats in
const watching = new Set(); // new tab pages on screen (webContents)
const shown = new Map(); // id -> { image, at }: the last picture, for the next new tab page
const rested = new Map(); // id -> when it was put away because nothing changed
const failed = new Map(); // id -> true when the part can't be found any more
let leaving = false; // the browser is quitting: what floats now floats again next time

// ---------------------------------------------------------------- cutting

const number = (v, most = 20000) => (Number.isFinite(v) && Math.abs(v) <= most ? Math.round(v) : null);

async function cut(tab, spec, rect) {
  if (untraced(tab) || !spec || typeof spec.s !== 'string' || spec.s.length > 1000 || list().length >= MOST) return null;
  const size = [spec.w, spec.h, spec.vw, spec.vh].map((v) => number(v));
  if (size.some((v) => !(v > 0))) return null;
  const inset = spec.inset ? { x: number(spec.inset.x), y: number(spec.inset.y) } : null;
  if (inset && (inset.x === null || inset.y === null)) return null;
  const zoom = tab.wc.getZoomFactor();
  const image = await tab.wc.capturePage({ x: Math.round(rect.x * zoom), y: Math.round(rect.y * zoom), width: Math.round(rect.width * zoom), height: Math.round(rect.height * zoom) });
  if (image.isEmpty()) return null;
  const jpeg = image.toJPEG(88);
  const piece = {
    id: crypto.randomBytes(8).toString('hex'), url: tab.wc.getURL(), title: tab.wc.getTitle(), name: String(spec.name || '').slice(0, 80) || tab.wc.getTitle(),
    s: spec.s, inset, w: size[0], h: size[1], vw: size[2], vh: size[3], account: tab.account || null, at: Date.now(),
  };
  cuts.set(piece.id, { piece, jpeg });
  setTimeout(() => cuts.delete(piece.id), 10 * 60000).unref();
  return { id: piece.id, name: piece.name, jpeg };
}

async function keep(tab, id, where, rect) {
  const c = cuts.get(id);
  if (!c) return false;
  cuts.delete(id);
  list().push(c.piece);
  M.store.save();
  await remember(c.piece, c.jpeg);
  if (where === 'float') {
    const page = tab.view.getBounds();
    const frame = tab.w.win.getContentBounds();
    const zoom = tab.wc.getZoomFactor();
    float(id, rect && { x: Math.round(frame.x + page.x + rect.x * zoom), y: Math.round(frame.y + page.y + rect.y * zoom), width: Math.round(c.piece.w * zoom), height: Math.round(c.piece.h * zoom) });
  }
  tell();
  return true;
}

// ---------------------------------------------------------------- pictures

async function remember(piece, jpeg) {
  const at = Date.now();
  shown.set(piece.id, { image: `data:image/jpeg;base64,${jpeg.toString('base64')}`, at });
  await pictures.write(fileOf(piece.id), { at, ratio: piece.h / piece.w }, jpeg).catch((err) => console.warn('Piece:', err.message));
}
async function pictureOf(id) {
  if (!shown.has(id)) {
    const p = await pictures.read(fileOf(id));
    if (p) shown.set(id, { image: `data:image/jpeg;base64,${p.jpeg.toString('base64')}`, at: p.at });
  }
  return shown.get(id) || { image: '', at: 0 };
}

// For the new tab page
async function all() {
  return Promise.all(list().map(async (p) => {
    const { image, at } = await pictureOf(p.id);
    const site = siteOf(p.url) || '';
    return { id: p.id, name: p.name, title: p.title, url: p.url, site, icon: historyDb.siteIcon(site), w: p.w, h: p.h, image, at, live: hosts.has(p.id) && hosts.get(p.id).drawn, floating: floats.has(p.id), lost: failed.has(p.id) };
  }));
}

function send(channel, ...args) {
  for (const wc of watching) if (!wc.isDestroyed()) wc.send(channel, ...args);
}
const tell = () => send('pieces:list'); // the pages ask again

// ---------------------------------------------------------------- pages out of sight

const preferences = (piece, more = {}) => ({
  session: accounts.sessionFor(piece.account) || session.defaultSession,
  preload: PRELOAD, sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, ...more,
});

// What both kinds of page have in common: no windows, no sound, no way to other pages.
function tame(wc, piece) {
  protection.applyWebRtc(wc);
  M.syncUserAgent(wc, piece.url);
  wc.setAudioMuted(true);
  wc.setWindowOpenHandler(({ url }) => {
    if (floats.has(piece.id) && isWeb(url)) openUrl(url);
    return { action: 'deny' };
  });
  wc.on('will-frame-navigate', (e) => {
    if (!e.isMainFrame || siteOf(e.url) !== siteOf(piece.url)) { if (e.isMainFrame) e.preventDefault(); return; }
    if (floats.has(piece.id) && e.url.split('#')[0] !== wc.getURL().split('#')[0]) {
      e.preventDefault(); // a link in a floating piece opens as a tab
      openUrl(e.url);
    }
  });
  wc.on('did-finish-load', () => pagetools.start(wc, 'piece-host', { s: piece.s, inset: piece.inset, w: piece.w, h: piece.h, float: floats.has(piece.id) }).catch(() => {}));
}
function openUrl(url) {
  const w = M.browserWindow() || M.createWindow({ empty: true });
  M.createTab(w, url);
  M.showWindow(w);
}

function begin(piece) {
  if (hosts.has(piece.id) || floats.has(piece.id)) return;
  const density = Math.min(2, Math.max(1, screen.getPrimaryDisplay().scaleFactor));
  const win = new BrowserWindow({ show: false, frame: false, width: piece.vw, height: piece.vh, webPreferences: preferences(piece, { offscreen: { deviceScaleFactor: density } }) });
  const wc = win.webContents;
  const host = { win, wc, piece, rect: null, last: null, drawn: false, changed: Date.now(), timer: null, sign: '' };
  hosts.set(piece.id, host);
  tame(wc, piece);
  wc.setFrameRate(4);
  wc.on('paint', (_e, dirty, image) => {
    if (win.isDestroyed()) return; // (a last frame can arrive after it was put away)
    host.last = image;
    host.density = image.getSize().width / win.getContentSize()[0] || density;
    const r = host.rect;
    if (!r) return;
    const k = host.density;
    const touches = dirty.x < (r.x + r.w) * k && dirty.x + dirty.width > r.x * k && dirty.y < (r.y + r.h) * k && dirty.y + dirty.height > r.y * k;
    if (touches || !host.drawn) host.timer ||= setTimeout(() => develop(host), 350);
  });
  wc.on('did-fail-load', (_e, code, _d, _u, main) => main && code !== -3 && end(piece.id));
  wc.on('render-process-gone', () => end(piece.id));
  host.watch = setInterval(() => {
    const now = Date.now();
    if (!watching.size) host.alone ||= now;
    else host.alone = 0;
    if (host.drawn && now - host.changed > STILL) rested.set(piece.id, now);
    if ((host.alone && now - host.alone > LINGER) || (host.drawn && now - host.changed > STILL) || now - host.changed > 90000) end(piece.id);
  }, 5000);
  wc.loadURL(piece.url).catch(() => {});
}

// One picture of the piece; the same one twice isn't sent again
async function develop(host) {
  host.timer = null;
  const { last, rect: r, piece } = host;
  if (!last || !r || last.isEmpty()) return;
  const k = host.density;
  const size = last.getSize();
  const area = { x: Math.max(0, Math.round(r.x * k)), y: Math.max(0, Math.round(r.y * k)) };
  area.width = Math.min(size.width - area.x, Math.round(r.w * k));
  area.height = Math.min(size.height - area.y, Math.round(r.h * k));
  if (area.width < 4 || area.height < 4) return;
  const jpeg = last.crop(area).toJPEG(88);
  const sign = crypto.createHash('sha1').update(jpeg).digest('hex');
  if (sign === host.sign) return;
  host.sign = sign;
  host.changed = Date.now();
  host.drawn = true;
  failed.delete(piece.id);
  await remember(piece, jpeg);
  send('pieces:picture', { id: piece.id, ...shown.get(piece.id), w: r.w, h: r.h });
}

function end(id) {
  const host = hosts.get(id);
  if (!host) return;
  hosts.delete(id);
  clearInterval(host.watch);
  clearTimeout(host.timer);
  if (!host.win.isDestroyed()) host.win.destroy();
  send('pieces:rest', id);
  next();
}

// The pieces on a new tab page that need a fresh picture, a few at a time
const due = [];
function next() {
  while (due.length && hosts.size < AT_ONCE) {
    const p = get(due.shift());
    if (p) begin(p);
  }
}
function refresh() {
  for (const { id } of list()) {
    if (hosts.has(id) || floats.has(id) || due.includes(id) || Date.now() - (rested.get(id) || 0) < STALE) continue;
    due.push(id);
  }
  next();
}
let clock = null;
function watch(tab, on) {
  const { wc } = tab;
  if (tab.w.private) return;
  if (!on) return void watching.delete(wc);
  if (!watching.has(wc)) {
    watching.add(wc);
    wc.once('destroyed', () => watching.delete(wc));
    wc.once('did-navigate', () => watching.delete(wc));
  }
  refresh();
  clock ||= setInterval(() => {
    if (watching.size) return refresh();
    clearInterval(clock);
    clock = null;
  }, 30000);
}

// ---------------------------------------------------------------- over every app

function float(id, at) {
  const piece = get(id);
  if (!piece) return;
  if (floats.has(id)) return floats.get(id).win.showInactive();
  end(id);
  const area = screen.getDisplayMatching(at || piece.bounds || screen.getPrimaryDisplay().workArea).workArea;
  const b = at || piece.bounds || { width: piece.w, height: piece.h, x: area.x + area.width - piece.w - 24, y: area.y + 24 };
  const win = new BaseWindow({
    ...b, frame: false, show: false, type: process.platform === 'darwin' ? 'panel' : undefined, minWidth: 80, minHeight: 40, maximizable: false, minimizable: false, fullscreenable: false,
    skipTaskbar: true, hasShadow: true, backgroundColor: M.canvasColor(false), title: piece.name,
  });
  win.setAlwaysOnTop(true, 'floating');
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  const view = new WebContentsView({ webPreferences: preferences(piece) });
  const wc = view.webContents;
  win.contentView.addChildView(view);
  const f = { win, wc, view, piece, rect: { x: 0, y: 0, w: piece.w, h: piece.h }, found: false };
  floats.set(id, f);
  tame(wc, piece);
  wc.setAudioMuted(false);
  wc.setZoomMode('isolated'); // its size is its own: the site's zoom in tabs stays as it is
  // until its page is there the window shows the last picture
  const cover = new WebContentsView({ webPreferences: { sandbox: true } });
  const pages = [wc, cover.webContents]; // (a view whose page was closed has no webContents any more)
  pictureOf(id).then(({ image }) => {
    if (win.isDestroyed()) return;
    if (image) {
      cover.webContents.loadURL(`data:text/html,${encodeURIComponent(`<body style="margin:0;height:100vh;background:url(${image}) center/100% 100%">`)}`).catch(() => {});
      f.cover = cover;
      win.contentView.addChildView(cover);
    }
    fit(f);
    win.showInactive();
  });
  win.setAspectRatio(piece.w / piece.h);
  win.on('resize', () => fit(f));
  const place = () => { if (!win.isDestroyed()) { piece.bounds = win.getBounds(); M.store.save(); } };
  win.on('moved', place);
  win.on('resized', place);
  win.on('closed', () => {
    clearInterval(f.drag);
    floats.delete(id);
    if (!leaving) {
      delete piece.floats;
      M.store.save();
    }
    for (const c of pages) if (!c.isDestroyed()) c.close();
    tell();
  });
  piece.floats = true;
  M.store.save();
  wc.loadURL(piece.url).catch(() => {});
  tell();
}

// The page is as wide as when the piece was cut; the window looks at one part of it, larger or smaller.
function fit(f) {
  if (f.win.isDestroyed()) return;
  const [width, height] = f.win.getContentSize();
  const { rect: r, piece, view, wc } = f;
  const k = width / r.w;
  if (Math.abs((wc.getZoomFactor() || 1) - k) > 0.004) {
    wc.setZoomFactor(Math.max(0.25, Math.min(5, k)));
    wc.executeJavaScriptInIsolatedWorld(999, [{ code: `globalThis.operecsScale = ${k}; 0` }]).catch(() => {});
  }
  view.setBounds({ x: Math.round(-r.x * k), y: Math.round(-r.y * k), width: Math.round(piece.vw * k), height: Math.round(Math.max(piece.vh, r.y + r.h) * k) });
  if (f.cover) f.cover.setBounds({ x: 0, y: 0, width, height });
}

function close(id) {
  const f = floats.get(id);
  if (f && !f.win.isDestroyed()) f.win.close();
}

// The window follows the pointer while its handle is held
function grab(f) {
  const from = screen.getCursorScreenPoint();
  const [x, y] = f.win.getPosition();
  clearInterval(f.drag);
  f.drag = setInterval(() => {
    if (f.win.isDestroyed()) return clearInterval(f.drag);
    const p = screen.getCursorScreenPoint();
    f.win.setPosition(x + p.x - from.x, y + p.y - from.y);
  }, 8);
}

// ---------------------------------------------------------------- the rest

function remove(id) {
  const i = list().findIndex((p) => p.id === id);
  if (i < 0) return null;
  close(id);
  end(id);
  const [piece] = list().splice(i, 1);
  M.store.save();
  setTimeout(() => get(id) || (shown.delete(id), fs.promises.rm(fileOf(id), { force: true }).catch(() => {})), 15000).unref(); // (Undo needs its picture)
  return { piece, i };
}
let removed = null;
const drop = (id) => { removed = remove(id); tell(); return !!removed; };
function undo() {
  if (!removed) return;
  list().splice(removed.i, 0, removed.piece);
  removed = null;
  M.store.save();
  tell();
}
function move(id, before) {
  const i = list().findIndex((p) => p.id === id);
  if (i < 0) return;
  const [p] = list().splice(i, 1);
  const to = list().findIndex((x) => x.id === before);
  list().splice(to < 0 ? list().length : to, 0, p);
  M.store.save();
}

function init() {
  ipcMain.on('pieces:at', (e, at) => {
    const host = [...hosts.values(), ...floats.values()].find((h) => h.wc === e.sender);
    if (!host || !at) return;
    const { piece } = host;
    if (at.lost) {
      failed.set(piece.id, true);
      if (hosts.has(piece.id)) end(piece.id);
      return tell();
    }
    const r = { x: number(at.x), y: number(at.y), w: number(at.w), h: number(at.h) };
    if (Object.values(r).some((v) => v === null) || r.w < 1 || r.h < 1) return;
    host.rect = r;
    if (host.view) {
      // the first time, and whenever the piece has grown or shrunk, the window takes its shape
      const [width, height] = host.win.getContentSize();
      const tall = Math.round((width * r.h) / r.w);
      if (Math.abs(tall - height) > 2) {
        host.win.setAspectRatio(r.w / r.h);
        host.win.setContentSize(width, Math.min(tall, 1400));
      }
      fit(host);
      if (host.cover) setTimeout(() => { if (!host.win.isDestroyed() && host.cover) { host.win.contentView.removeChildView(host.cover); host.cover.webContents.close(); host.cover = null; } }, 350);
    } else {
      const [width, height] = host.win.getContentSize();
      const need = Math.min(4000, Math.max(piece.vh, Math.ceil(r.y + r.h)));
      if (need !== height) host.win.setContentSize(width, need);
      host.timer ||= setTimeout(() => develop(host), 500);
    }
  });
  ipcMain.on('pieces:act', (e, what) => {
    const f = [...floats.values()].find((x) => x.wc === e.sender);
    if (!f) return;
    if (what === 'grab') grab(f);
    else if (what === 'release') { clearInterval(f.drag); f.piece.bounds = f.win.getBounds(); M.store.save(); }
    else if (what === 'open') openUrl(f.piece.url);
    else if (what === 'page' || what === 'close') close(f.piece.id);
  });
  for (const p of list()) {
    delete p.open; // up to 0.36.2 this stayed on after closing
    if (p.floats) setTimeout(() => float(p.id), 1500);
  }
}

const startCutting = (w) => {
  const tab = M.activeTab(w);
  if (tab && !tab.pending && !w.private && isWeb(tab.wc.getURL())) { tab.wc.focus(); pagetools.start(tab.wc, 'piece-cut'); }
};
const stopAll = () => { leaving = true; due.length = 0; for (const id of [...hosts.keys()]) end(id); };

module.exports = { all, close, cut, drop, float, get, init, keep, move, refresh, startCutting, stopAll, undo, watch };
