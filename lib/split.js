'use strict';

// Split view: up to four tabs side by side in one window, in any of the ways ui/split-shape.js knows. A
// split belongs to its tabs: another tab opens on its own, and going back to one of them brings all of
// them back. A window may have several (w.splits). Arranging them, and layouts kept by name: lib/arrange.js.

const shape = require('../ui/split-shape');
const { internalURL } = require('./urls');
const M = require('./context');

const GLIDE = 260; // how long pages take to their new places
const inSpace = (w, t) => t.pinned || (t.workspace || 'Default') === (w.activeWorkspace || 'Default');

// The split a tab is in, while all of it can be seen
function of(w, id = w.activeId) {
  const s = (w.splits || []).find((x) => shape.has(x, id));
  return s && shape.ids(s).every((i) => { const t = M.getTab(w, i); return t && inSpace(w, t) && !t.wc.isDestroyed(); }) ? s : null;
}
// The one on screen (a page that fills the screen is alone there)
function now(w) {
  const front = M.activeTab(w);
  return front && !front.fullscreen ? of(w) : null;
}
const ids = (w) => { const s = now(w); return s ? shape.ids(s) : [w.activeId]; };
const shows = (tab) => ids(tab.w).includes(tab.id);
const boxes = (w, area, gap) => { const s = now(w); return s ? shape.rects(s, area, gap) : [{ id: w.activeId, x: area.x, y: area.y, width: area.width, height: area.height }]; };
const grips = (w, area, gap) => shape.grips(now(w), area, gap);
// …and where the pages of every split are, on screen or not
const places = (w, area, gap) => new Map((w.splits || []).filter((s) => of(w, shape.ids(s)[0]) === s).flatMap((s) => shape.rects(s, area, gap).map((r) => [r.id, { x: r.x, y: r.y, width: r.width, height: r.height }])));

// For the tab strip: a drawing of the split with this tab's place in it, and whether it's the first or last there
function mark(w, tab) {
  const s = of(w, tab.id);
  if (!s) return '';
  const all = shape.ids(s).filter((id) => M.getTab(w, id)).sort((a, b) => w.tabs.indexOf(M.getTab(w, a)) - w.tabs.indexOf(M.getTab(w, b)));
  const cells = shape.rects(s, { x: 0, y: 0, width: 160, height: 110 }, 14).map((r) => [r.x / 10, r.y / 10, r.width / 10, r.height / 10, r.id === tab.id ? 1 : 0]);
  return JSON.stringify({ cells, first: all[0] === tab.id, last: all.at(-1) === tab.id, on: all.includes(w.activeId) });
}

function wake(tab) {
  if (!tab.pending) return;
  const h = tab.pending;
  tab.pending = null;
  M.restoreHistory(tab, h);
}
const wakeAll = (w) => { for (const id of ids(w)) if (M.getTab(w, id)) wake(M.getTab(w, id)); };
function changed(w) {
  w.gliding = Date.now() + GLIDE;
  M.layout(w);
  M.sendTabs(w);
  M.saveSession();
}

// A split as it was arranged; ids below 0 are new tabs. front: the tab to be active in it.
function set(w, wanted, front = null) {
  if (!M.liveWindow(w) || w.app) return;
  const made = new Map();
  const s = shape.revive(wanted, (id) => {
    if (Number.isInteger(id) && id < 0) { made.set(id, M.createTab(w, internalURL('newtab'), { background: true }).id); return made.get(id); }
    const t = M.getTab(w, Number(id));
    return t && inSpace(w, t) && !t.wc.isDestroyed() ? t.id : null;
  });
  if (!s) return end(w, front);
  const all = shape.ids(s);
  w.splits = (w.splits || []).map((x) => all.reduce(shape.without, x)).filter(Boolean);
  w.splits.push(s);
  // next to each other in the strip, where the first of them was
  const tabs = all.map((id) => M.getTab(w, id));
  const loose = tabs.filter((t) => !t.pinned);
  if (loose.length > 1) {
    const at = Math.min(...loose.map((t) => w.tabs.indexOf(t)));
    const before = w.tabs.slice(0, at);
    w.tabs = [...before, ...loose, ...w.tabs.slice(at).filter((t) => !loose.includes(t))];
    for (const t of loose) t.groupId = loose[0].groupId;
    M.normalizeOrder(w);
  }
  const next = made.get(front) || front;
  if (!all.includes(w.activeId) || (next && next !== w.activeId)) M.selectTab(w, all.includes(next) ? next : all[0]);
  wakeAll(w);
  changed(w);
}
// Its pages are tabs of their own again
function end(w, front = null) {
  const s = of(w) || (front && of(w, front));
  if (!s) return front && M.selectTab(w, front);
  w.splits = w.splits.filter((x) => x !== s);
  if (front && front !== w.activeId) M.selectTab(w, front);
  changed(w);
}
// A tab leaves: closed, moved to another window, or taken out by hand. Returns a tab that stays, if any.
function leave(w, id) {
  const s = (w.splits || []).find((x) => shape.has(x, id));
  if (!s) return null;
  const rest = shape.ids(s).filter((x) => x !== id);
  const next = shape.without(s, id);
  w.splits = w.splits.filter((x) => x !== s).concat(next || []);
  w.gliding = Date.now() + GLIDE;
  return rest.find((x) => M.getTab(w, x)) || null;
}
function takeOut(w, id) {
  const stays = leave(w, id);
  if (id === w.activeId && stays) M.selectTab(w, stays);
  changed(w);
}
// "Split with this tab": to the right of what is open. The active tab, or none: out of it, or with the last used
function toggle(w, partnerId = null) {
  if (!w || w.app) return;
  const s = of(w);
  if (s && (!partnerId || partnerId === w.activeId)) return end(w);
  if (s && shape.has(s, partnerId)) return takeOut(w, partnerId);
  const partner = partnerId
    ? M.getTab(w, partnerId)
    : M.visibleTabs(w).filter((t) => t.id !== w.activeId && !of(w, t.id)).sort((a, b) => (b.lastShown || 0) - (a.lastShown || 0))[0] || M.createTab(w, internalURL('newtab'), { background: true });
  if (!partner || partner.id === w.activeId) return;
  const next = shape.put(s, partner.id, { target: null, side: 'right' }, w.activeId) || shape.put(s, partner.id, { target: w.activeId, side: 'right' }, w.activeId) || shape.put(s, partner.id, { target: w.activeId, side: 'on' });
  if (next) set(w, next);
}

// A link, opened to the right of the page it's on
const room = (tab) => !tab.w.app && shape.ids(of(tab.w, tab.id)).length < shape.MOST;
function openBeside(tab, url) {
  const { w } = tab;
  if (!room(tab)) return;
  const made = M.createTab(w, url, { after: tab, background: true });
  if (made) set(w, shape.put(of(w, tab.id), made.id, { target: tab.id, side: 'right' }, tab.id), made.id);
}
// In a tab's menu
function menu(w, tab, acc) {
  if (w.app) return [];
  const key = acc('split-view', 'Alt+CmdOrCtrl+S');
  const s = of(w, tab.id);
  if (s) {
    return [
      { label: 'Take Out of the Split', click: () => takeOut(w, tab.id) },
      ...(shape.has(s, w.activeId) ? [{ label: 'Exit Split View', accelerator: key, click: () => end(w) }] : []),
    ];
  }
  return [{ label: tab.id === w.activeId ? 'Open Split View' : 'Split View with Active Tab', accelerator: key, click: () => toggle(w, tab.id === w.activeId ? null : tab.id) }];
}

// The line between two pages, pulled
function pull(w, grip, at, how = '') {
  const s = now(w);
  if (!s || !grip || !Number.isInteger(grip.lane) || !Number.isInteger(grip.cell) || (how !== 'even' && !Number.isFinite(at))) return false;
  const { area, gap } = M.pagesArea(w);
  const { split, caught } = how === 'even' ? { split: shape.even(s, grip), caught: true } : shape.pull(s, area, gap, grip, at, how === 'free');
  w.splits[w.splits.indexOf(s)] = split;
  if (how === 'even') w.gliding = Date.now() + GLIDE;
  M.layout(w);
  M.saveSessionSoon();
  return caught;
}
// To the page before or after this one
function step(w, by) {
  const all = ids(w);
  if (all.length > 1) M.selectTab(w, all[(all.indexOf(w.activeId) + by + all.length) % all.length]);
}

// ---------------------------------------------------------------- over a restart

const snapshot = (w, at) => (w.splits || []).map((s) => shape.revive(s, (id) => (at.has(id) ? at.get(id) : null))).filter(Boolean);
function restore(w, list, made) { // made: the tabs, in the order they were saved
  w.splits = (Array.isArray(list) ? list : []).slice(0, 50).map((s) => shape.revive(s, (n) => (made[n] ? made[n].id : null))).filter(Boolean);
}

module.exports = { GLIDE, boxes, end, grips, ids, leave, mark, menu, now, of, openBeside, places, pull, restore, room, set, shows, snapshot, step, takeOut, toggle, wakeAll };
