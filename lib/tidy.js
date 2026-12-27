'use strict';

// Keeping the tab strip tidy: closing duplicates, putting away tabs that weren't looked at for
// days, and snoozing a tab until later. Names from main.js are reached through M (lib/context.js).
//
// store.data.tidy: [{ id, title, icon, at, wake?, history }], newest first. With `wake` it's a
// snoozed tab that comes back by itself; without, it waits in the Tab menu → Put Away. `history`
// is what tabHistory() gives, so a tab returns with its Back button, group and pin.

const crypto = require('crypto');
const { Notification } = require('electron');
const { isWeb, displayUrl } = require('./urls');
const memory = require('./memory');
const { pageOf } = require('./tabs');
const M = require('./context');

const DAY = 86400000;
const KEEP = 500;
const list = () => (Array.isArray(M.store.data.tidy) ? M.store.data.tidy : (M.store.data.tidy = []));
const urlOf = (t) => pageOf(t).url;
const idle = (t) => Date.now() - (t.lastShown || t.created || Date.now());

// Tabs that may go without anyone noticing something stop.
const quiet = (w, t) => !t.pinned && !t.closing && !t.wc.isDestroyed() && t.id !== w.activeId && t.id !== w.splitId && !t.prompts.length && !t.wc.isCurrentlyAudible() && !M.captureState(t);

// The same address open again in the same space: the one on screen stays, then a pinned one, then the last used.
function duplicates(w) {
  const best = new Map();
  const extra = [];
  const rank = (t) => (t.id === w.activeId || t.id === w.splitId ? 2 : t.pinned ? 1 : 0);
  for (const t of M.visibleTabs(w)) {
    const url = urlOf(t);
    if (!isWeb(url)) continue;
    const other = best.get(url);
    if (!other) {
      best.set(url, t);
      continue;
    }
    const better = rank(t) !== rank(other) ? rank(t) > rank(other) : (t.lastShown || 0) > (other.lastShown || 0);
    if (better) best.set(url, t);
    extra.push(better ? other : t);
  }
  return extra.filter((t) => quiet(w, t));
}

const old = (w, days) => (w.private || w.app || w.agent ? [] : w.tabs.filter((t) => quiet(w, t) && isWeb(urlOf(t)) && idle(t) > days * DAY));

let menuTimer = null;
function store(w, t, wake) {
  const history = M.tabHistory(t);
  if (!history) return false;
  const url = urlOf(t);
  const entry = history.entries[history.index];
  list().unshift({ id: crypto.randomUUID(), title: (entry && entry.title) || displayUrl(url), icon: M.laterIcon(t, url), at: Date.now(), ...(wake ? { wake } : {}), history });
  // the oldest go first when it's full, but never one that still has to come back
  while (list().length > KEEP) {
    const i = list().findLastIndex((x) => !x.wake);
    if (i < 0) break;
    list().splice(i, 1);
  }
  M.store.save();
  M.closeTab(w, t.id);
  clearTimeout(menuTimer);
  menuTimer = setTimeout(() => M.buildMenu(), 300); // Tab → Put Away and Snoozed
  return list()[0].id;
}

const closeDuplicates = (w) => duplicates(w).map((t) => M.closeTab(w, t.id)).length;
// Old tabs in bulk: one with something typed in it, or that would ask before closing, stays.
const putAwayOld = async (w, days) => (await putAway(w, old(w, days))).length;
async function putAway(w, tabs) {
  const kept = [];
  for (const t of tabs) {
    if (!t.pending && ((await M.unsavedTabs([t])).length || (await memory.typedIn(t)))) continue;
    const id = w.tabs.includes(t) && quiet(w, t) && store(w, t);
    if (id) kept.push({ id, tab: t.id });
  }
  return kept;
}

function snooze(w, t, wake) {
  if (w.private || !isWeb(urlOf(t))) return false;
  if (w.tabs.length === 1) M.createTab(w, 'browser://newtab/'); // the window stays
  return store(w, t, wake);
}

// Brings a kept tab back. `quietly`: behind the page you're on. As it was (Step back's undo): in the
// window it came from, still asleep, and still as old.
function bringBack(id, quietly = false, was = null) {
  const i = list().findIndex((x) => x.id === id);
  if (i < 0) return null;
  const [item] = list().splice(i, 1);
  M.store.save();
  let w = was ? was.w : M.browserWindow();
  if (!w || w.private) w = M.showBrowser();
  const h = item.history;
  const group = h.groupId && (w.groups || []).some((g) => g.id === h.groupId) ? h.groupId : null;
  const space = (w.workspaces || ['Default']).includes(h.workspace) ? h.workspace : w.activeWorkspace;
  const tab = M.createTab(w, h.entries[h.index].url, { background: quietly, lazy: !!was, history: { ...h, seen: was ? was.seen : 0, groupId: group, workspace: quietly ? space : w.activeWorkspace } });
  M.buildMenu();
  return { w, tab, item };
}

function wakeUp(now = Date.now()) {
  for (const { id } of list().filter((x) => x.wake && x.wake <= now)) {
    const back = bringBack(id, true);
    if (!back || !Notification.isSupported() || process.env.OPERECS_TEST_BACKGROUND) continue;
    const n = new Notification({ title: 'Snoozed tab is back', body: back.item.title, silent: true });
    n.on('click', () => {
      if (!M.liveWindow(back.w) || !back.w.tabs.includes(back.tab)) return;
      back.w.win.focus();
      M.selectTab(back.w, back.tab.id);
    });
    n.show();
  }
}

// "Tomorrow morning" is 9:00; "this evening" is 18:00 and is only offered before it.
function snoozeTimes(now = new Date()) {
  const at = (days, hour) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour).getTime();
  const monday = ((8 - now.getDay()) % 7) || 7;
  return [
    ['In 1 Hour', now.getTime() + 3600000],
    ...(now.getHours() < 17 ? [['This Evening', at(0, 18)]] : []),
    ['Tomorrow Morning', at(1, 9)],
    ...(now.getDay() === 0 || now.getDay() > 4 ? [] : [['This Weekend', at(6 - now.getDay(), 10)]]),
    ['Next Week', at(monday, 9)],
  ];
}

const trim = (s) => (s.length > 60 ? `${s.slice(0, 59)}…` : s);
const when = (t) => new Date(t).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit', ...(t - Date.now() > 6 * DAY ? { month: 'short', day: 'numeric' } : {}) });

const menuFor = (w, tab) => {
  if (w.private || w.app || w.agent) return [];
  const same = duplicates(w).length;
  return [
    ...(isWeb(urlOf(tab)) ? [
      { label: 'Snooze', submenu: snoozeTimes().map(([label, time]) => ({ label: `${label} (${when(time)})`, click: () => snooze(w, tab, time) })) },
      { label: 'Put Away', enabled: w.tabs.length > 1, click: () => store(w, tab) },
    ] : []),
    ...(same ? [{ label: same === 1 ? 'Close 1 Duplicate Tab' : `Close ${same} Duplicate Tabs`, click: () => closeDuplicates(w) }] : []),
  ];
};

// for the app's Tab menu
function appMenu() {
  const kept = (items, empty) => (items.length ? items.slice(0, 40).map((x) => ({ label: trim(x.title) + (x.wake ? ` (${when(x.wake)})` : ''), click: () => bringBack(x.id) })) : [{ label: empty, enabled: false }]);
  const away = list().filter((x) => !x.wake);
  const run = (fn) => () => {
    const w = M.focusedWindow();
    if (w && !w.app) fn(w);
  };
  return [
    { label: 'Close Duplicate Tabs', click: run(closeDuplicates) },
    { label: 'Put Away Tabs Not Used for 3 Days', click: run((w) => putAwayOld(w, 3)) },
    { label: 'Put Away', submenu: [...kept(away, 'No tabs put away'), ...(away.length ? [{ type: 'separator' }, { label: 'Forget All', click: () => { M.store.data.tidy = list().filter((x) => x.wake); M.store.save(); M.buildMenu(); } }] : [])] },
    { label: 'Snoozed', submenu: kept(list().filter((x) => x.wake).sort((a, b) => a.wake - b.wake), 'No snoozed tabs') },
  ];
}

async function tick() {
  wakeUp();
  const days = Number(M.store.data.settings.putAwayDays) || 0;
  if (days) for (const w of M.windows.filter(M.liveWindow)) await putAwayOld(w, days);
}

function init() {
  const run = () => tick().catch((err) => console.warn('Tidy tabs:', err.message));
  setTimeout(run, 5000); // what came due while Operecs was closed
  setInterval(run, 30000).unref();
}

module.exports = { init, tick, wakeUp, snooze, snoozeTimes, putAway, putAwayOld, bringBack, closeDuplicates, duplicates, old, menuFor, appMenu };
