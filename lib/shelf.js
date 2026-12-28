'use strict';

// The shelf (pages/shelf.*): pictures, links, text and files dropped at the right edge of the window, to
// be dragged out again anywhere: into a page, the Finder, another app. One shelf for all windows, kept
// over a restart; private windows and web apps have none.
//
// A view of its own over the page, in one of three states: 'away', 'pocket' (something is being dragged:
// a small stack at the edge to drop it on) and 'open'. The page draws all of it and says how tall it is.
//
// store.data.shelf: [{ id, kind: 'image' | 'link' | 'text' | 'file', title, url, text, file, own, at }].
// file: the file on disk; own: it's a copy of ours in <profile>/shelf, not a file that was somewhere else.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { app, clipboard, nativeImage, shell, WebContentsView } = require('electron');
const historyDb = require('../history-db');
const guide = require('./guide');
const settings = require('./settings');
const split = require('./split');
const { internalURL, isWeb, siteOf } = require('./urls');
const M = require('./context');

const MOST = 60;
const WIDTH = 304; // with the room its shadow needs
const POCKET = { width: 132, height: 212 };
const BIGGEST = 60 * 1024 * 1024;
const TYPES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/avif': '.avif', 'image/svg+xml': '.svg' };

const folder = () => path.join(app.getPath('userData'), 'shelf');
const items = () => (Array.isArray(M.store.data.shelf) ? M.store.data.shelf : (M.store.data.shelf = []));
const can = (w) => !!w && M.liveWindow(w) && !w.private && !w.app && !w.agent;
// How much is on it, for its mark at the window's edge; null: no mark
const count = (w) => (can(w) && (items().length || M.store.data.settings.shelfOnDrag !== false) ? items().length : null);
const get = (id) => items().find((i) => i.id === id);
const live = (w) => !!(w.shelf && !w.shelf.view.webContents.isDestroyed());

// ---------------------------------------------------------------- what's on it, for the page

const thumbs = new Map(); // id -> data: URL, or '' while there is none
async function thumb(i) {
  if (!i.file) return '';
  if (thumbs.has(i.id)) return thumbs.get(i.id);
  let url = '';
  try {
    let img = i.kind === 'image' ? nativeImage.createFromPath(i.file) : null;
    if (img && img.getSize().width > 520) img = img.resize({ width: 520, quality: 'better' });
    if (!img || img.isEmpty()) img = await nativeImage.createThumbnailFromPath(i.file, { width: 256, height: 256 }).catch(() => null); // (any file the Mac can preview; it comes out square)
    if (!img || img.isEmpty()) img = await app.getFileIcon(i.file, { size: 'normal' });
    if (!img.isEmpty()) url = img.toDataURL();
  } catch {
    // no picture: its name is enough
  }
  thumbs.set(i.id, url);
  return url;
}
const sizeOf = (file) => { try { return fs.statSync(file).size; } catch { return -1; } };
async function forPage(i) {
  const size = i.file ? sizeOf(i.file) : 0;
  return { id: i.id, kind: i.kind, title: i.title, url: i.url || '', text: i.text || '', site: i.url ? siteOf(i.url).replace(/^www\./, '') : '', icon: i.kind === 'link' ? historyDb.siteIcon(siteOf(i.url)) || '' : '', picture: await thumb(i), size, missing: size < 0, at: i.at };
}
const list = () => Promise.all(items().map(forPage));
function tell(fresh = null) {
  for (const w of M.windows) {
    if (live(w)) w.shelf.view.webContents.send('shelf:changed', fresh);
    if (can(w)) M.sendTabs(w); // (its mark at the window's edge)
  }
}

// ---------------------------------------------------------------- putting something on it

const cleanName = (s) => s.replace(/[/\\:\0]/g, '-').replace(/^\.+/, '').trim().slice(0, 120) || 'picture';
function write(id, name, bytes) {
  const dir = path.join(folder(), id);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, cleanName(name));
  fs.writeFileSync(file, bytes);
  return file;
}
function add(item) {
  const same = items().find((i) => i.kind === item.kind && (item.file && !item.own ? i.file === item.file : item.kind === 'text' ? i.text === item.text : item.url && i.url === item.url));
  if (same) { // it's there already: to the top
    if (item.own) fs.rmSync(path.join(folder(), item.id), { recursive: true, force: true });
    M.store.data.shelf = [same, ...items().filter((i) => i !== same)];
  } else {
    M.store.data.shelf = [{ id: crypto.randomBytes(8).toString('hex'), at: Date.now(), ...item }, ...items()];
    for (const i of items().slice(MOST)) forget(i);
    M.store.data.shelf = items().slice(0, MOST);
  }
  M.store.save();
  guide.used(null, 'shelf');
  tell(items()[0].id);
  return items()[0].id;
}
// A picture on a page, as the file it is there
async function addImage(ses, url, name = '', page = '') {
  if (!/^(https?|data):/i.test(url)) return null;
  const res = await ses.fetch(url, { signal: AbortSignal.timeout(20000) });
  const type = (res.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!res.ok || !type.startsWith('image/')) return null;
  const bytes = Buffer.from(await res.arrayBuffer());
  if (!bytes.length || bytes.length > BIGGEST) return null;
  return keepImage(bytes, name || (isWeb(url) ? decodeURIComponent(path.posix.basename(new URL(url).pathname)) : ''), TYPES[type] || '', page);
}
function keepImage(bytes, name, ext, page) {
  const id = crypto.randomBytes(8).toString('hex');
  const clean = cleanName(name || 'picture');
  const file = write(id, path.extname(clean) || !ext ? clean : clean + ext, bytes);
  return add({ id, kind: 'image', title: path.basename(file), url: isWeb(page) ? page : '', file, own: true });
}
const addLink = (url, title = '') => (isWeb(url) ? add({ kind: 'link', url: M.cleanUrl(url), title: title.replace(/\s+/g, ' ').trim().slice(0, 200) || siteOf(url).replace(/^www\./, '') }) : null);
const addText = (text, page = '') => (text.trim() ? add({ kind: 'text', text: text.trim().slice(0, 20000), title: text.trim().replace(/\s+/g, ' ').slice(0, 80), url: isWeb(page) ? page : '' }) : null);
function addFile(file) {
  if (!path.isAbsolute(file) || !fs.existsSync(file)) return null;
  const picture = /\.(png|jpe?g|gif|webp|avif|heic|tiff?|bmp|svg)$/i.test(file);
  return add({ kind: picture ? 'image' : 'file', title: path.basename(file), file });
}

// What was dropped, read by the page from the drag: { files: [{ path, name, type, bytes }], image, link, title, text }
async function drop(w, d) {
  const from = M.activeTab(w);
  const page = from && !from.wc.isDestroyed() ? from.wc.getURL() : '';
  const made = [];
  const text = (v, most) => (typeof v === 'string' ? v.slice(0, most) : '');
  const files = (Array.isArray(d && d.files) ? d.files : []).slice(0, 20);
  if (text(d.image, 8e7)) {
    const bytes = files.find((f) => f.bytes && String(f.type).startsWith('image/'));
    const id = (await addImage(from ? from.wc.session : w.ses, d.image, '', page).catch(() => null)) || (bytes && keepImage(Buffer.from(bytes.bytes), text(bytes.name, 200), TYPES[bytes.type] || '', page)) || (isWeb(d.image) ? addLink(d.image, text(d.title, 200)) : null);
    if (id) made.push(id);
  } else if (files.length) {
    for (const f of files.reverse()) {
      const id = f.path ? addFile(String(f.path)) : f.bytes && f.bytes.byteLength <= BIGGEST ? keepImage(Buffer.from(f.bytes), text(f.name, 200), TYPES[f.type] || '', page) : null;
      if (id) made.push(id);
    }
  } else if (isWeb(text(d.link, 4000))) made.push(addLink(d.link, text(d.title, 400)));
  else if (text(d.text, 20000).trim()) made.push(addText(d.text, page));
  return made.filter(Boolean);
}

// ---------------------------------------------------------------- taking things off it

let gone = []; // taken off a moment ago: can still come back
let goneTimer = null;
function forget(i) {
  thumbs.delete(i.id);
  if (i.own) fs.rm(path.join(folder(), i.id), { recursive: true, force: true }, () => {});
}
function remove(ids) {
  const out = items().filter((i) => ids.includes(i.id));
  if (!out.length) return;
  forgetGone();
  gone = out.map((i) => ({ i, at: items().indexOf(i) }));
  M.store.data.shelf = items().filter((i) => !ids.includes(i.id));
  M.store.save();
  goneTimer = setTimeout(forgetGone, 9000);
  tell();
}
function forgetGone() {
  clearTimeout(goneTimer);
  for (const { i } of gone) forget(i);
  gone = [];
}
function putBack() {
  clearTimeout(goneTimer);
  for (const { i, at } of gone) items().splice(at, 0, i);
  gone = [];
  M.store.save();
  tell();
}

// A drag of real files out of the shelf. Links and text among several go along as files too.
function asFile(i) {
  if (i.file) return sizeOf(i.file) >= 0 ? i.file : null;
  const name = cleanName(i.title).slice(0, 60);
  if (i.kind === 'link') return write(`out-${i.id}`, `${name}.webloc`, `<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>URL</key><string>${i.url.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</string></dict></plist>\n`);
  return write(`out-${i.id}`, `${name}.txt`, i.text + (i.url ? `\n\n${i.url}` : '') + '\n');
}
async function take(w, ids) {
  const files = items().filter((i) => ids.includes(i.id)).map(asFile).filter(Boolean);
  if (!files.length || !live(w)) return false;
  let icon = nativeImage.createEmpty();
  const url = await thumb(items().find((i) => ids.includes(i.id) && i.file) || {});
  if (url) icon = nativeImage.createFromDataURL(url).resize({ width: 112, quality: 'good' });
  if (icon.isEmpty()) icon = await app.getFileIcon(files[0], { size: 'normal' });
  if (!live(w)) return false;
  w.shelf.view.webContents.startDrag({ file: files[0], files, icon });
  return true;
}

function open(w, id) {
  const i = get(id);
  if (!i) return;
  if (i.kind === 'link' || (i.kind === 'text' && i.url)) return void M.createTab(w, i.url, { after: M.activeTab(w) });
  if (i.file) shell.openPath(i.file).catch(() => {});
}
function copy(id) {
  const i = get(id);
  if (!i) return;
  if (i.kind === 'link') clipboard.write({ text: i.url, bookmark: i.title });
  else if (i.kind === 'text') clipboard.writeText(i.text);
  else if (i.kind === 'image') clipboard.writeImage(nativeImage.createFromPath(i.file));
  else clipboard.writeText(i.file);
}

// ---------------------------------------------------------------- the view

function view(w) {
  if (live(w)) return w.shelf;
  const v = new WebContentsView({ webPreferences: { preload: M.PRELOAD, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const wc = v.webContents;
  v.setBackgroundColor('#00000000');
  v.setVisible(false);
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e) => e.preventDefault()); // (also a file dropped beside it)
  wc.on('before-input-event', (e, input) => M.handleShortcutBeforeInput(w, e, input));
  w.shelf = { view: v, mode: 'away', height: 320, brief: false, timer: null, ready: null };
  w.shelf.ready = wc.loadURL(internalURL('shelf')).catch(() => {});
  return w.shelf;
}
// brief: it leaves by itself when the pointer has
async function show(w, mode, brief = false) {
  if (!can(w)) return;
  if (mode === 'away' && !live(w)) return;
  const s = view(w);
  clearTimeout(s.timer);
  if (mode === 'pocket' && s.mode === 'open') return;
  const was = s.mode;
  s.mode = mode;
  s.brief = brief;
  await s.ready;
  if (!live(w) || s.mode !== mode) return;
  if (mode === 'away') {
    s.view.webContents.send('shelf:mode', { mode, brief });
    s.timer = setTimeout(() => {
      if (!live(w) || s.mode !== 'away') return;
      s.view.setVisible(false);
      s.timer = setTimeout(() => s.mode === 'away' && close(w), 60000); // its process isn't needed for long
    }, 320);
    return;
  }
  layout(w);
  s.view.setVisible(true);
  w.win.contentView.addChildView(s.view);
  if (mode !== was) s.view.webContents.send('shelf:mode', { mode, brief, first: M.store.data.settings.hints !== false && !guide.tried('shelf') });
}
function layout(w) {
  if (!live(w) || w.shelf.mode === 'away') return;
  const s = w.shelf;
  const { area, top } = M.pagesArea(w);
  const [width] = w.win.getContentSize();
  const tall = s.mode === 'pocket' ? POCKET.height : Math.min(area.height, s.height);
  const wide = s.mode === 'pocket' ? POCKET.width : WIDTH;
  s.view.setBounds({ x: width - wide, y: Math.round(area.y + (area.height - tall) / 2), width: wide, height: tall });
  if (!w.overlay && top >= 0) w.win.contentView.addChildView(s.view);
}
function close(w) {
  if (!w.shelf) return;
  clearTimeout(w.shelf.timer);
  const { view: v } = w.shelf;
  w.shelf = null;
  if (M.liveWindow(w)) w.win.contentView.removeChildView(v);
  if (!v.webContents.isDestroyed()) v.webContents.close();
}
function height(w, px) {
  if (!live(w) || !Number.isFinite(px)) return;
  w.shelf.height = Math.max(160, Math.min(4000, Math.round(px)));
  layout(w);
}
function toggle(w, brief = false) {
  if (!can(w)) return;
  if (live(w) && w.shelf.mode === 'open') return show(w, 'away');
  show(w, 'open', brief).then(() => live(w) && !brief && w.shelf.view.webContents.focus());
}

// From the page itself: closed there, or the pointer has been away for a while
function leave(w, focus) {
  if (!live(w)) return;
  show(w, 'away');
  const tab = M.activeTab(w);
  if (focus && tab && !tab.wc.isDestroyed()) tab.wc.focus();
}

// Something is being dragged over a page (capture-preload.js), or no longer
function dragging(wc, on) {
  const tab = M.tabOfWc(wc);
  const w = tab && tab.w;
  if (!can(w) || M.store.data.settings.shelfOnDrag === false) return;
  if (on && split.shows(tab)) return void show(w, 'pocket', true);
  if (live(w) && w.shelf.mode === 'pocket') {
    clearTimeout(w.shelf.timer);
    w.shelf.timer = setTimeout(() => live(w) && w.shelf.mode === 'pocket' && show(w, 'away'), 350); // (it may be on its way into the pocket)
  }
}

settings.on(['shelfOnDrag'], () => { for (const w of M.windows) M.liveWindow(w) && M.sendTabs(w); });
settings.on(['shelfOnDrag'], () => { for (const w of M.windows) if (live(w) && w.shelf.mode === 'pocket') show(w, 'away'); });

// In a page's menu
function menu(tab, params) {
  const { w, wc } = tab;
  if (!can(w)) return [];
  const put = (made) => Promise.resolve(made).then((id) => id && show(w, 'open', true).then(() => live(w) && w.shelf.view.webContents.send('shelf:linger')), () => {});
  if (params.mediaType === 'image' && params.srcURL) return [{ label: 'Put Picture on the Shelf', click: () => put(addImage(wc.session, params.srcURL, '', wc.getURL())) }];
  if (params.linkURL && isWeb(params.linkURL)) return [{ label: 'Put Link on the Shelf', click: () => put(addLink(params.linkURL, params.linkText || '')) }];
  if (params.selectionText.trim()) return [{ label: 'Put on the Shelf', click: () => put(addText(params.selectionText, wc.getURL())) }];
  return [];
}

// Copies nobody has on the shelf any more, and files made for a drag
function sweep() {
  fs.readdir(folder(), (err, names) => {
    if (err) return;
    const keep = new Set(items().map((i) => i.id));
    for (const n of names) if (!keep.has(n)) fs.rm(path.join(folder(), n), { recursive: true, force: true }, () => {});
  });
}

module.exports = { addFile, addImage, addLink, addText, close, copy, count, dragging, drop, forgetGone, height, layout, leave, list, menu, open, putBack, remove, show, sweep, take, toggle };
