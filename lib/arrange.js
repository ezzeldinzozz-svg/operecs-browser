'use strict';

// The scene in which up to four pages are arranged in a window (ui/split.js), and the layouts kept by
// name, to open again another day. The splits themselves: lib/split.js.
//
// store.data.layouts: [{ id, name, split (its ids are places in tabs), tabs: [{ url, title }] }]

const crypto = require('crypto');
const shape = require('../ui/split-shape');
const historyDb = require('../history-db');
const split = require('./split');
const stepback = require('./stepback');
const { isWeb, siteOf } = require('./urls');
const { pageOf } = require('./tabs');
const M = require('./context');

const NEAR = 24; // tabs whose pictures go along at once

const show = (w) => M.liveWindow(w) && !w.app && w.chromeView.webContents.send('split:scene');

async function open(w) {
  if (!M.liveWindow(w) || w.app) return null;
  const { area, gap } = M.pagesArea(w);
  const room = await stepback.open(w);
  if (!room) return null;
  const cards = room.cards.sort((a, b) => b.seen - a.seen);
  return { area, gap, split: split.now(w), active: w.activeId, frames: room.frames, cards, pictures: stepback.pictures(w, cards.slice(0, NEAR).map((c) => c.id)), layouts: w.private ? null : layouts() };
}

// ---------------------------------------------------------------- layouts kept by name

const saved = () => (Array.isArray(M.store.data.layouts) ? M.store.data.layouts : (M.store.data.layouts = []));
const layouts = () => saved().map((l) => ({ id: l.id, name: l.name, split: l.split, tabs: l.tabs.map((t) => ({ url: t.url, title: t.title, icon: historyDb.siteIcon(siteOf(t.url)) || '', site: siteOf(t.url) || '' })) }));
function keep(w, name, wanted) {
  if (w.private) return layouts();
  const tabs = [];
  const kept = shape.revive(wanted, (id) => {
    const t = M.getTab(w, Number(id));
    const { url, title } = t ? pageOf(t) : {};
    return url && isWeb(url) ? tabs.push({ url: M.cleanUrl(url), title: (title || '').slice(0, 200) }) - 1 : null;
  });
  if (!kept) return layouts();
  const title = String(name || '').trim().slice(0, 40) || tabs.map((t) => (siteOf(t.url) || '').replace(/^www\./, '').split('.')[0]).join(' + ');
  const old = saved().find((l) => l.name.toLowerCase() === title.toLowerCase());
  if (old) Object.assign(old, { split: kept, tabs });
  else if (saved().length < 40) saved().push({ id: crypto.randomUUID(), name: title, split: kept, tabs });
  M.store.save();
  return layouts();
}
function forget(id) {
  M.store.data.layouts = saved().filter((l) => l.id !== id);
  M.store.save();
  return layouts();
}
// Its pages: the tabs that show them already, new ones for the rest
function openLayout(w, id) {
  const l = saved().find((x) => x.id === id);
  if (!l || w.app) return;
  const used = new Set();
  const wanted = shape.revive(l.split, (n) => {
    const t = l.tabs[n];
    if (!t || !isWeb(t.url)) return null;
    const open = M.visibleTabs(w).find((x) => !used.has(x.id) && !x.wc.isDestroyed() && pageOf(x).url.split('#')[0] === t.url.split('#')[0]) || M.createTab(w, t.url, { background: true });
    used.add(open.id);
    return open.id;
  });
  if (wanted) split.set(w, wanted, shape.ids(wanted)[0]);
}

// From an export (lib/backup.js): the ones whose name isn't taken
function restored(items) {
  let n = 0;
  for (const l of items) {
    if (!l || typeof l.name !== 'string' || !l.name.trim() || !Array.isArray(l.tabs) || saved().length >= 40 || saved().some((x) => x.name.toLowerCase() === l.name.trim().toLowerCase())) continue;
    const tabs = l.tabs.slice(0, shape.MOST).map((t) => ({ url: String((t && t.url) || ''), title: String((t && t.title) || '').slice(0, 200) }));
    const kept = tabs.every((t) => isWeb(t.url) && t.url.length < 4000) && shape.revive(l.split, (i) => (Number.isInteger(i) && tabs[i] ? i : null));
    if (!kept) continue;
    saved().push({ id: crypto.randomUUID(), name: l.name.trim().slice(0, 40), split: kept, tabs });
    n++;
  }
  return n;
}

module.exports = { forget, keep, layouts, open, openLayout, restored, show };
