'use strict';

// Saved for later: a reading list kept apart from bookmarks (store.data.later, newest first). The clock
// button at the end of the address bar saves a page and lists the rest; opening one marks it read.
// Private windows can't save.
//
// Each saved page is also kept to read without a connection: its words and pictures, taken out of the
// page (lib/article-page.js) and encrypted in <profile>/paper. The paper (pages/paper.*) is made of them.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { app, BrowserWindow, nativeImage, session } = require('electron');
const pictures = require('./pictures');
const protection = require('./protection');
const { iconFor } = require('./tabs');
const { isWeb, siteOf } = require('./urls');
const M = require('./context');

const READABILITY = fs.readFileSync(require.resolve('@mozilla/readability/Readability.js'), 'utf8');
const EXTRACT = `${READABILITY}\n;(${require('./article-page')})()`;
const WORLD = 1201; // the reader's, too
const MOST = 500; // pages
const PICTURES = 14; // …for each
const HEAVY = 3 * 1024 * 1024; // a picture larger than this is left out
const WAIT = 25000; // for a page that is fetched
const folder = () => path.join(app.getPath('userData'), 'paper');
const goodId = (id) => /^[0-9a-f-]{36}$/.test(id);
const fileOf = (id, n = '') => path.join(folder(), n === '' ? id : `${id}.${n}`);

const list = () => (M.store.data.later ||= []);
const has = (url) => !!url && list().some((x) => x.url === url);
const get = (id) => list().find((x) => x.id === id);

function summary() {
  return list().map(({ id, url, title, icon, added, read }) => ({ id, url, title, icon, added, read: !!read, host: siteOf(url) || url }));
}

// Saves the active tab's page, or removes it when it's already saved. Returns the new state.
function toggle(w) {
  const tab = M.activeTab(w);
  if (!tab || w.private || tab.wc.isDestroyed()) return { saved: false, list: summary() };
  const url = tab.wc.getURL();
  if (!isWeb(url)) return { saved: false, list: summary() };
  const at = list().findIndex((x) => x.url === url);
  if (at >= 0) forget(list().splice(at, 1));
  else {
    const item = { id: crypto.randomUUID(), url, title: tab.wc.getTitle() || url, icon: iconFor(tab, url), added: Date.now(), read: false };
    list().unshift(item);
    copy(item, tab.wc).catch((err) => console.warn('Saved page:', err.message));
  }
  if (list().length > MOST) forget(list().splice(MOST));
  changed();
  return { saved: at < 0, list: summary() };
}

function open(w, id, where) {
  const item = get(id);
  if (!item) return;
  item.read = true;
  M.openBookmarkUrl(w, item.url, where);
  changed();
}

function remove(id) {
  const gone = list().filter((x) => (id === 'read' ? x.read : x.id === id));
  M.store.data.later = list().filter((x) => !gone.includes(x));
  forget(gone);
  changed();
  return summary();
}

function markRead(id, read) {
  const item = get(id);
  if (!item) return;
  item.read = read;
  changed();
}

function changed() {
  M.store.save();
  M.sendAll();
}

// ---------------------------------------------------------------- the copies

const copies = new Map(); // id -> the story, as read from its file
const busy = new Set(); // ids on their way
let tell = () => {}; // the open papers (init)

const forget = (items) => items.forEach((x) => {
  copies.delete(x.id);
  fs.promises.readdir(folder()).then((names) => Promise.all(names.filter((n) => n.startsWith(x.id)).map((n) => fs.promises.rm(path.join(folder(), n), { force: true })))).catch(() => {});
});

const line = (v, most) => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, most) : '');
// What came out of the page, checked: it ran in a world of our own there, but the words are the site's.
function clean(a) {
  if (!a || typeof a !== 'object') return null;
  const run = (r) => [String(r[0]).slice(0, 20000), typeof r[1] === 'string' ? r[1].replace(/[^bic]/g, '') : '', isWeb(r[2]) ? r[2] : ''];
  const blocks = (Array.isArray(a.blocks) ? a.blocks : []).slice(0, 1500).map((b) => {
    if (!b || typeof b !== 'object') return null;
    if (b.t === 'img') return isWeb(b.src) ? { t: 'img', src: b.src, w: Number(b.w) || 0, h: Number(b.h) || 0, alt: line(b.alt, 300), cap: line(b.cap, 400) } : null;
    return ['p', 'h2', 'h3', 'q', 'li', 'tr', 'pre'].includes(b.t) && Array.isArray(b.r) ? { t: b.t, r: b.r.filter(Array.isArray).map(run) } : null;
  }).filter(Boolean);
  return { title: line(a.title, 300), site: line(a.site, 80), byline: line(a.byline, 160), excerpt: line(a.excerpt, 600), lang: /^[a-z]{2,3}(-[\w-]{2,12})?$/i.test(a.lang) ? a.lang : '', dir: a.dir === 'rtl' ? 'rtl' : 'ltr', published: line(a.published, 40), lead: isWeb(a.lead) ? a.lead : '', blocks };
}

async function picture(ses, src) {
  const res = await ses.fetch(src, { signal: AbortSignal.timeout(15000) });
  if (!res.ok || !/^image\/(jpeg|png|webp|avif|gif)/.test(res.headers.get('content-type') || '')) return null;
  let bytes = Buffer.from(await res.arrayBuffer());
  const image = nativeImage.createFromBuffer(bytes); // (only JPEG and PNG; the others stay as they are)
  let { width: w, height: h } = image.getSize();
  if (!image.isEmpty() && w < 200) return null; // a counter or an icon
  if (!image.isEmpty() && (w > 1600 || bytes.length > 500000)) {
    const small = w > 1600 ? image.resize({ width: 1600, quality: 'best' }) : image;
    bytes = small.toJPEG(84);
    ({ width: w, height: h } = small.getSize());
  }
  return bytes.length <= HEAVY ? { bytes, w, h } : null;
}

// Takes the story out of a page that is open, and keeps it
async function copy(item, wc) {
  if (busy.has(item.id)) return;
  busy.add(item.id);
  try {
    const [shot, raw] = await Promise.all([
      wc.capturePage().catch(() => null),
      wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: EXTRACT }]).catch(() => null),
    ]);
    const story = clean(raw) || { title: '', site: '', byline: '', excerpt: '', lang: '', dir: 'ltr', published: '', lead: '', blocks: [] };
    const ses = wc.session;
    // the picture for the front page first: the one the site itself offers, or the first large one
    const inside = story.blocks.filter((b) => b.t === 'img');
    const wanted = [...new Set([story.lead, ...inside.map((b) => b.src)].filter(Boolean))].slice(0, PICTURES);
    const got = new Map();
    await Promise.all(wanted.map(async (src, n) => {
      const p = await picture(ses, src).catch(() => null);
      if (!p) return;
      await pictures.write(fileOf(item.id, n), { at: Date.now(), ratio: p.w ? p.h / p.w : 0 }, p.bytes);
      got.set(src, { n, w: p.w, h: p.h });
    }));
    story.blocks = story.blocks.map((b) => {
      if (b.t !== 'img') return b;
      const p = got.get(b.src);
      return p ? { t: 'img', n: p.n, w: p.w || b.w, h: p.h || b.h, alt: b.alt, cap: b.cap } : null;
    }).filter(Boolean);
    const first = story.blocks.find((b) => b.t === 'img' && (b.w || 600) >= 500);
    const lead = got.get(story.lead) || (first && { n: first.n, w: first.w, h: first.h });
    story.lead = lead || null;
    if (!lead && !story.blocks.length && shot && !shot.isEmpty()) { // not an article: how the page looked
      const small = shot.resize({ width: 1000, quality: 'best' });
      const size = small.getSize();
      await pictures.write(fileOf(item.id, 'p'), { at: Date.now(), ratio: size.height / size.width }, small.toJPEG(80));
      story.lead = { n: 'p', w: size.width, h: size.height };
    }
    story.words = story.blocks.reduce((n, b) => n + (b.r ? b.r.map((r) => r[0]).join('').split(/\s+/).filter(Boolean).length : 0), 0);
    if (!get(item.id)) return forget([item]); // removed meanwhile
    await pictures.write(fileOf(item.id), { at: Date.now(), ratio: 1 }, Buffer.from(JSON.stringify(story)));
    copies.set(item.id, story);
  } finally {
    busy.delete(item.id);
    tell();
  }
}

async function storyOf(id) {
  if (!copies.has(id)) {
    const p = await pictures.read(fileOf(id));
    try {
      copies.set(id, p ? JSON.parse(p.jpeg.toString('utf8')) : null);
    } catch {
      copies.set(id, null);
    }
  }
  return copies.get(id);
}

// Pages saved before (or on another device) have no copy yet: they are opened once, out of sight.
const failed = new Map(); // id -> when
let filling = false;
async function fill() {
  if (filling) return;
  filling = true;
  try {
    const next = () => list().find((x) => !x.read && !copies.get(x.id) && !busy.has(x.id) && !(failed.get(x.id) > Date.now() - 10 * 60000));
    const work = async () => {
      for (let item = next(); item; item = next()) {
        failed.set(item.id, Date.now());
        await fetchPage(item).catch((err) => console.warn('Saved page:', err.message));
      }
    };
    await Promise.all([work(), work()]);
  } finally {
    filling = false;
    tell();
  }
}
async function fetchPage(item) {
  const win = new BrowserWindow({ show: false, width: 1280, height: 900, webPreferences: { session: session.defaultSession, sandbox: true, contextIsolation: true, nodeIntegration: false, offscreen: true, backgroundThrottling: false } });
  const wc = win.webContents;
  try {
    protection.applyWebRtc(wc);
    M.syncUserAgent(wc, item.url);
    wc.setAudioMuted(true);
    wc.setWindowOpenHandler(() => ({ action: 'deny' }));
    await Promise.race([wc.loadURL(item.url).catch(() => {}), new Promise((r) => setTimeout(r, WAIT))]);
    if (win.isDestroyed() || !isWeb(wc.getURL())) return;
    await new Promise((r) => setTimeout(r, 900)); // (what the page's own scripts still put in)
    await copy(item, wc);
  } finally {
    if (!win.isDestroyed()) win.destroy();
  }
}

// ---------------------------------------------------------------- for the paper

const minutesOf = (story) => (story && story.words ? Math.max(1, Math.round(story.words / 230)) : 0);
async function paper() {
  await Promise.all(list().filter((x) => !x.read || copies.has(x.id)).map((x) => storyOf(x.id)));
  const stories = list().filter((x) => !x.read).map((x) => {
    const s = copies.get(x.id);
    const first = s && s.blocks.filter((b) => b.t === 'p' && b.r.map((r) => r[0]).join('').length > 60).slice(0, 5).map((b) => b.r.map((r) => r[0]).join(''));
    return {
      id: x.id, url: x.url, icon: x.icon || '', added: x.added, host: (siteOf(x.url) || '').replace(/^www\./, ''),
      title: (s && s.title) || x.title, site: (s && s.site) || (siteOf(x.url) || '').replace(/^www\./, ''), byline: s ? s.byline : '', excerpt: s ? s.excerpt : '', opening: first || [],
      lang: s ? s.lang : '', dir: s ? s.dir : 'ltr', lead: s ? s.lead : null, words: s ? s.words : 0, minutes: minutesOf(s), ready: !!s, coming: !s && (busy.has(x.id) || !failed.has(x.id)),
    };
  });
  // the story on top: with a large picture, long enough to be one, and not too long ago
  const worth = (s, i) => (s.lead && s.lead.w >= 600 && s.lead.w > s.lead.h ? 3 : 0) + (s.words > 500 ? 1 : 0) + (s.words ? 1 : -4) - i * 0.22;
  const top = stories.map((s, i) => [s.id, worth(s, i)]).sort((a, b) => b[1] - a[1])[0];
  return { stories, top: top ? top[0] : '' };
}
async function story(id) {
  const x = goodId(id) && get(id);
  const s = x && (await storyOf(id));
  return s ? { id, url: x.url, ...s, title: s.title || x.title, minutes: minutesOf(s) } : null;
}
async function pictureOf(id, n) {
  if (!goodId(id) || !/^(\d{1,2}|p)$/.test(String(n))) return null;
  const p = await pictures.read(fileOf(id, n));
  return p && p.jpeg;
}
// The new tab page's invitation: what is waiting, until today's paper has been opened
async function waiting() {
  const { stories, top } = await paper();
  const good = stories.filter((s) => s.ready && s.words);
  if (!good.length) return null;
  const best = good.find((s) => s.id === top) || good[0];
  return { count: good.length, minutes: good.reduce((n, s) => n + s.minutes, 0), title: best.title, words: best.opening.join(' ').slice(0, 700), id: best.id, lead: best.lead, seen: M.store.data.paperSeen === new Date().toDateString() };
}
function seen() {
  M.store.data.paperSeen = new Date().toDateString();
  M.store.save();
}

async function sweep() { // files of pages that are no longer saved
  const ids = new Set(list().map((x) => x.id));
  for (const name of await fs.promises.readdir(folder()).catch(() => [])) if (!ids.has(name.slice(0, 36))) await fs.promises.rm(path.join(folder(), name), { force: true });
}
function init(send) {
  tell = send;
  setTimeout(() => sweep().catch(() => {}), 90000).unref();
}

// From an export (lib/backup.js): the pages that aren't here. Their copies are fetched again for the paper.
function restored(items) {
  const have = new Set(list().map((x) => x.url));
  const good = items.filter((x) => x && isWeb(x.url) && x.url.length < 4000 && x.added > 0 && !have.has(x.url) && have.add(x.url)).slice(0, Math.max(0, MOST - list().length));
  const icon = (v) => (typeof v === 'string' && v.length < 24000 && /^data:image\/(png|jpeg);base64,[\w+/=]+$/.test(v) ? v : '');
  for (const x of good) list().push({ id: crypto.randomUUID(), url: x.url, title: line(x.title, 300) || x.url, icon: icon(x.icon), added: x.added, read: x.read === true });
  list().sort((a, b) => b.added - a.added);
  return good.length;
}

module.exports = { fill, has, init, list, markRead, open, paper, pictureOf, remove, restored, seen, story, summary, toggle, waiting };
