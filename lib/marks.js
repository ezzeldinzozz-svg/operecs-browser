'use strict';

// Highlights: the marks people make in the text of pages, with a note if they like. The pen works in the
// page (page-tools/marker.js); this keeps the marks, gives a page its own when it opens, and shows all
// of them in Notes (pages/marks-panel.js).
//
// store.data.marks: [{ id, page, url, title, text, exact, before, after, at, ink, note, time }], oldest first.
// exact, before and after are the words and what is around them without spaces: how a mark is found again.
// A moment of a video (lib/video.js) is one of them too: { id, page, url, title, t: seconds, note, ink, time },
// without words, and with a picture in <profile>/moments, encrypted.

const fs = require('fs');
const path = require('path');
const { app, clipboard, ipcMain } = require('electron');
const historyDb = require('../history-db');
const notes = require('./notes');
const pagetools = require('./pagetools');
const pictures = require('./pictures');
const { untraced } = require('./tabs');
const { isWeb, siteOf } = require('./urls');
const M = require('./context');

const MOST = 5000;
const INKS = ['honey', 'fern', 'rose', 'violet'];
const all = () => (Array.isArray(M.store.data.marks) ? M.store.data.marks : (M.store.data.marks = []));

// One page, whatever was added to its address on the way there. A part after # counts where it's a page of its own.
function pageOf(url) {
  if (!isWeb(url)) return '';
  const u = new URL(M.cleanUrl(url));
  if (!/^#[!/]/.test(u.hash)) u.hash = '';
  if (/(^|\.)youtube\.com$/.test(u.hostname) && u.searchParams.get('v')) u.search = `?v=${u.searchParams.get('v')}`; // (where in it, and in which list, doesn't matter)
  return u.href;
}
const here = (page) => all().filter((m) => m.page === page && m.exact).map(({ id, text, exact, before, after, at, ink, note }) => ({ id, text, exact, before, after, at, ink, note }));

// A page has opened in a tab, or became another without loading
function follow(tab, inPage = false) {
  if (untraced(tab)) return;
  const page = pageOf(tab.wc.getURL());
  const marks = page ? here(page) : [];
  if (!marks.length && !(inPage && tab.marked)) return void (tab.marked = false);
  tab.marked = marks.length > 0;
  const show = tab.showMark || '';
  tab.showMark = null;
  pagetools.start(tab.wc, 'marked', { marks, show }).catch(() => {});
}

// Its pen: over the selection, or in the hand
function start(w, now = false) {
  const tab = M.activeTab(w);
  if (!tab || tab.pending || !isWeb(tab.wc.getURL())) return;
  tab.wc.focus();
  pagetools.start(tab.wc, 'marker', { now }).catch(() => {});
}

function changed(page, but = null) {
  M.store.save();
  for (const wc of notes.places()) wc.send('marks:changed');
  for (const t of M.allTabs()) if (t !== but && !t.pending && !t.wc.isDestroyed() && !t.w.private && pageOf(t.wc.getURL()) === page) { t.marked = true; pagetools.start(t.wc, 'marked', { marks: here(page) }).catch(() => {}); }
}

const words = (v, most) => (typeof v === 'string' ? v.slice(0, most) : '');
function put(tab, m) {
  if (!m || !/^[0-9a-f]{16}$/.test(m.id) || !INKS.includes(m.ink) || !words(m.exact, 1) || !Number.isFinite(m.at)) return;
  const url = tab.wc.getURL();
  const page = pageOf(url);
  const old = all().find((x) => x.id === m.id);
  if (old && old.page !== page) return; // (only its own page changes a mark)
  const next = { ink: m.ink, note: words(m.note, 4000) };
  if (old) Object.assign(old, next);
  else if (all().length < MOST) all().push({ id: m.id, page, url: M.cleanUrl(url), title: tab.wc.getTitle().slice(0, 300), text: words(m.text, 6000), exact: words(m.exact, 6000), before: words(m.before, 40), after: words(m.after, 40), at: Math.round(m.at), ...next, time: Date.now() });
  tab.marked = true;
  changed(page, tab);
}

// ---------------------------------------------------------------- moments of videos

const isMoment = (m) => Number.isFinite(m.t);
const pictureFile = (id) => path.join(app.getPath('userData'), 'moments', id);
const moments = (url) => all().filter((m) => isMoment(m) && m.page === pageOf(url)).map(({ id, t, note }) => ({ id, t, note })).sort((a, b) => a.t - b.t);
function putMoment(tab, m, jpeg) {
  if (!m || !/^[0-9a-f]{16}$/.test(m.id) || !Number.isFinite(m.t) || m.t < 0) return;
  const url = tab.wc.getURL();
  const page = pageOf(url);
  const old = all().find((x) => x.id === m.id);
  if (old && old.page !== page) return;
  if (old) old.note = words(m.note, 4000);
  else if (all().length < MOST) all().push({ id: m.id, page, url: M.cleanUrl(url), title: tab.wc.getTitle().slice(0, 300), t: m.t, note: words(m.note, 4000), ink: 'honey', time: Date.now() });
  M.store.save();
  const good = jpeg instanceof Uint8Array && jpeg.length < 1e6 && jpeg[0] === 0xff && jpeg[1] === 0xd8;
  (good ? pictures.write(pictureFile(m.id), { at: Date.now(), ratio: 9 / 16 }, Buffer.from(jpeg)).catch(() => {}) : Promise.resolve()).then(() => { for (const wc of notes.places()) wc.send('marks:changed'); });
}
async function picture(id) {
  const p = /^[0-9a-f]{16}$/.test(id) && all().some((m) => m.id === id) ? await pictures.read(pictureFile(id)) : null;
  return p ? `data:image/jpeg;base64,${p.jpeg.toString('base64')}` : '';
}
async function sweep() { // pictures of moments that were removed
  const dir = path.join(app.getPath('userData'), 'moments');
  for (const f of await fs.promises.readdir(dir).catch(() => [])) if (!all().some((m) => m.id === f)) await fs.promises.rm(path.join(dir, f), { force: true });
}
const clock = (t) => `${t >= 3600 ? `${Math.floor(t / 3600)}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}` : Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

let removed = []; // the last ones, for Undo
function drop(id, tab = null) {
  const m = all().find((x) => x.id === id);
  if (!m || (tab && m.page !== pageOf(tab.wc.getURL()))) return;
  removed = [m];
  M.store.data.marks = all().filter((x) => x !== m);
  changed(m.page, tab);
}
function undo() {
  const [m] = removed;
  removed = [];
  if (!m || all().some((x) => x.id === m.id)) return;
  all().push(m);
  all().sort((a, b) => a.time - b.time);
  changed(m.page);
}

// For Notes: page by page, the one marked last first
function list() {
  const pages = new Map();
  for (const m of all()) {
    if (!pages.has(m.page)) pages.set(m.page, { page: m.page, site: siteOf(m.page) || '', marks: [] });
    const p = pages.get(m.page);
    Object.assign(p, { title: m.title || p.title || m.page, last: Math.max(p.last || 0, m.time) });
    p.marks.push(isMoment(m) ? { id: m.id, clock: clock(m.t), text: '', ink: m.ink, note: m.note, time: m.time, at: m.t } : { id: m.id, text: m.text, ink: m.ink, note: m.note, time: m.time, at: m.at });
  }
  return [...pages.values()].sort((a, b) => b.last - a.last).map((p) => ({ ...p, icon: historyDb.siteIcon(p.site) || '', marks: p.marks.sort((a, b) => a.at - b.at) }));
}

// To the mark in its page: in the tab that shows it, or a new one
function open(w, id) {
  const m = all().find((x) => x.id === id);
  if (!m) return;
  const target = w.private ? M.browserWindow() : w;
  const tab = target.tabs.find((t) => !t.pending && !t.wc.isDestroyed() && pageOf(t.wc.getURL()) === m.page);
  if (tab) {
    M.selectTab(target, tab.id);
    if (isMoment(m)) return void require('./video').jump(tab, m.t);
    pagetools.start(tab.wc, 'marked', { marks: here(m.page), show: id }).catch(() => {});
  } else if (isMoment(m)) {
    const at = require('./video').videoId(m.url) ? `${m.page}&t=${Math.floor(m.t)}s` : m.url;
    const t = M.createTab(target, at);
    if (at === m.url) require('./video').jump(t, m.t).catch(() => {});
  } else M.createTab(target, m.url).showMark = id;
}

// All of a page's marks as a note
async function toNote(w, page) {
  const p = list().find((x) => x.page === page);
  if (!p) return '';
  const quote = (s) => s.split('\n').map((l) => `> ${l}`.trimEnd()).join('\n');
  const text = `${p.marks.map((m) => (m.clock ? `**${m.clock}** ${m.note}`.trim() : `${quote(m.text)}${m.note ? `\n\n${m.note}` : ''}`)).join('\n\n')}\n\n${notes.clipText({ title: p.title, url: p.page })}`;
  return notes.create(p.title, text);
}

function show(w) {
  w.notesTab = 'marks';
  if (!w.notesView) M.toggleNotes(w);
  else w.notesView.webContents.send('notes:half', 'marks');
}

function init() {
  const from = (fn) => (e, ...args) => {
    const tab = pagetools.fromPage(e);
    if (tab) fn(tab, ...args);
  };
  ipcMain.on('marks:put', from((tab, m) => !untraced(tab) && put(tab, m)));
  ipcMain.on('marks:drop', from((tab, id) => !tab.w.private && drop(String(id), tab)));
  ipcMain.on('marks:copy', from((tab, text) => tab.wc.isFocused() && clipboard.writeText(words(text, 6000))));
  ipcMain.on('marks:show', from((tab) => show(tab.w)));
  setTimeout(() => sweep().catch(() => {}), 90000).unref();
}

// From an export (lib/backup.js): the ones that aren't here. Pictures of moments aren't in it.
function restored(items) {
  const have = new Set(all().map((m) => m.id));
  const good = items.filter((m) => {
    const ok = m && /^[0-9a-f]{16}$/.test(m.id) && !have.has(m.id) && isWeb(m.url) && INKS.includes(m.ink) && m.time > 0 && (isMoment(m) ? m.t >= 0 : words(m.exact, 1) && Number.isFinite(m.at));
    if (ok) have.add(m.id);
    return ok;
  }).slice(0, Math.max(0, MOST - all().length));
  for (const m of good) {
    const what = isMoment(m) ? { t: m.t } : { text: words(m.text, 6000), exact: words(m.exact, 6000), before: words(m.before, 40), after: words(m.after, 40), at: Math.round(m.at) };
    all().push({ id: m.id, page: pageOf(m.url), url: words(m.url, 4000), title: words(m.title, 300), ...what, ink: m.ink, note: words(m.note, 4000), time: m.time });
  }
  all().sort((a, b) => a.time - b.time);
  if (good.length) for (const wc of notes.places()) wc.send('marks:changed');
  return good.length;
}

module.exports = { drop, follow, init, list, moments, open, picture, putMoment, restored, show, start, toNote, undo };
