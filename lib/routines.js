'use strict';

// Routines: "weekdays at 9, open linear.app and close social media until 5". At its time a routine opens
// its pages (in a tab group of its own name), keeps sites closed, holds notifications, changes the look,
// goes to a space, runs a recording (lib/replay.js); when it is over it puts things back. While one is on
// the toolbar shows it (ui/routine.js). The page is browser://routines, the words are read and written
// by pages/routine-words.js. Names from main.js are reached through M (lib/context.js).
//
// store.data.routines: [{ id, name, on, days, at: 'HH:MM' | 'start', till, long, pages: [{ url, name }],
//   block: ['@social', 'x.com'], quiet, look, space, replay, tidy, last: the day it last ran }]
// store.data.routineLive: { [id]: { since, until, tabs: [tab.key], sites, was } } — what is on now.

const { app, Menu, powerMonitor } = require('electron');
const words = require('../pages/routine-words');
const focus = require('./focus');
const notifications = require('./notifications');
const settings = require('./settings');
const { awake, pageOf, untraced } = require('./tabs');
const { internalName, isWeb } = require('./urls');
const M = require('./context');

const MOST = 60;
const LATE = 120; // minutes: opened later than this, a routine without an end waits for its next day
const SHOWN = 14000; // how long the toolbar tells of one that is done at once

const live = () => (M.store.data.routineLive ||= {});
const list = () => (M.store.data.routines ||= []);
const find = (id) => list().find((r) => r.id === id);
const dayOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const minuteOf = (d) => d.getHours() * 60 + d.getMinutes();
const span = (r) => (r.till && r.at !== 'start' ? (words.minutes(r.till) - words.minutes(r.at) + 1440) % 1440 || 1440 : r.long || 0);
const goodTime = (t) => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
let just = null; // { id, w, at, tabs }: one that was over as soon as it had opened its pages

// ---- keeping them

function clean(r) {
  if (!r || typeof r !== 'object') return null;
  const days = [...new Set(Array.isArray(r.days) ? r.days : words.ALL)].filter((d) => Number.isInteger(d) && d >= 0 && d < 7).sort();
  const at = r.at === 'start' || goodTime(r.at) ? r.at : null;
  if (!at || !days.length) return null;
  const pages = (Array.isArray(r.pages) ? r.pages : []).slice(0, 20).map((p) => ({ url: String((p && p.url) || p), name: String((p && p.name) || '').slice(0, 80) })).filter((p) => p.url.length < 4000 && (isWeb(p.url) || internalName(p.url)));
  const block = [...new Set((Array.isArray(r.block) ? r.block : []).map((b) => (words.GROUPS[String(b).slice(1)] && String(b)[0] === '@' ? String(b) : focus.cleanSite(b))).filter(Boolean))].slice(0, 100);
  const out = {
    id: /^r-[\w-]{4,40}$/.test(r.id) ? r.id : `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    name: String(r.name || '').trim().slice(0, 40), on: r.on !== false, days, at,
    till: at !== 'start' && goodTime(r.till) && r.till !== at ? r.till : null,
    long: Number.isInteger(r.long) && r.long > 0 && r.long <= 1440 && at === 'start' ? r.long : null,
    pages, block, quiet: r.quiet === true, look: ['dark', 'light'].includes(r.look) ? r.look : null,
    space: typeof r.space === 'string' && r.space ? r.space.slice(0, 40) : null, replay: typeof r.replay === 'string' && r.replay ? r.replay.slice(0, 60) : null, tidy: r.tidy === true,
    last: typeof r.last === 'string' ? r.last.slice(0, 10) : null,
  };
  if ((block.length || out.quiet) && !out.till && !out.long) { // nothing is kept away for good
    if (at === 'start') out.long = 60;
    else out.till = words.clock(words.minutes(at) + 60);
  }
  out.name ||= words.nameFor(out);
  return pages.length || block.length || out.quiet || out.look || out.space || out.replay ? out : null;
}

function save(r) {
  const next = clean(r);
  if (!next) return null;
  const i = list().findIndex((x) => x.id === next.id);
  if (i < 0 && list().length >= MOST) return null;
  const was = list()[i];
  // made or moved after its time today: it begins with its next day
  if ((!was || was.at !== next.at || (!was.on && next.on)) && next.at !== 'start' && minuteOf(new Date()) >= words.minutes(next.at)) next.last = dayOf(new Date());
  else if (!was && next.at === 'start') next.last = dayOf(new Date());
  else if (was && was.at !== next.at) next.last = null;
  if (i < 0) list().push(next);
  else list()[i] = next;
  const on = live()[next.id];
  if (on) on.sites = words.sitesOf(next.block);
  changed();
  return next;
}
function remove(id) {
  if (live()[id]) end(id);
  M.store.data.routines = list().filter((r) => r.id !== id);
  changed();
}
function turn(id, on) {
  const r = find(id);
  if (!r) return;
  if (!on && live()[id]) end(id);
  save({ ...r, on: !!on });
}

function changed() {
  M.store.save();
  M.sendAll();
  for (const t of M.allTabs()) if (awake(t) && internalName(t.wc.getURL()) === 'routines') t.wc.send('routines:changed');
}

// ---- at work

const browserWindow = () => { const f = M.focusedWindow(); return [f, ...M.windows].find((w) => w && M.liveWindow(w) && !w.private && !w.app && !w.agent) || null; };
// Someone is in the middle of something: nothing may take the page away from them
const busy = (w) => { const tab = M.activeTab(w); return w.win.isFocused() && powerMonitor.getSystemIdleTime() < 90 && !!tab && !(awake(tab) && ['newtab', 'routines'].includes(internalName(tab.wc.getURL()))); };
const plain = (url) => url.replace(/[#?].*$/, '').replace(/\/+$/, '').replace(/^https?:\/\/(www\.)?/, '');

async function run(id, { byHand = false } = {}) {
  const r = find(id);
  if (!r) return false;
  if (live()[id]) return true;
  const w = browserWindow() || M.showBrowser();
  if (!w) return false;
  const now = Date.now();
  r.last = dayOf(new Date());
  const calm = byHand || !busy(w);
  const long = span(r) * 60000;
  let until = 0;
  if (long) {
    until = now + long;
    if (r.at !== 'start' && !byHand) { // it ends on time, however late it began
      const began = new Date();
      began.setHours(0, words.minutes(r.at), 0, 0);
      until = began.getTime() + long;
    } else if (byHand && r.till) {
      const end = new Date();
      end.setHours(0, words.minutes(r.till), 0, 0);
      if (end.getTime() > now) until = end.getTime(); // (run by hand after its end, it lasts as long as it would have)
    }
  }
  const on = { since: now, until, tabs: [], sites: words.sitesOf(r.block), was: {} };
  if (until) live()[id] = on;
  if (r.quiet && until) notifications.pause(`routine:${id}`, true);
  if (r.look) {
    if (until) on.was.theme = M.store.data.settings.theme;
    settings.set({ theme: r.look });
  }
  if (r.space && calm && (w.activeWorkspace || 'Default') !== r.space) M.switchWorkspace(w, r.space);
  if (on.sites.length) focus.shut();
  if (!until) just = { id, w, at: now, tabs: on.tabs };
  changed();
  if (!w.win.isFocused()) notifications.own({ title: r.name, body: `${said(r)}.` }, () => M.showWindow(w));

  // its pages come one after the other, together in a group; what is already open stays where it is
  const open = w.tabs.filter((t) => !untraced(t)).map((t) => plain(pageOf(t).url || ''));
  const missing = r.pages.filter((p) => !open.includes(plain(p.url)));
  const tabs = [];
  for (const p of missing) {
    if (!M.liveWindow(w)) return true;
    tabs.push(M.createTab(w, p.url, { background: true, space: r.space || undefined }));
    on.tabs.push(tabs.at(-1).key);
    if (tabs.length === 2) M.createTabGroup(w, tabs, r.name);
    else if (tabs.length > 2) M.setTabGroup(w, [tabs.at(-1)], tabs[0].groupId);
    await new Promise((done) => setTimeout(done, 110));
  }
  if (!M.liveWindow(w)) return true;
  const first = tabs[0] || (r.pages.length && w.tabs.find((t) => plain(pageOf(t).url || '') === plain(r.pages[0].url)));
  if (calm && first && !r.replay && w.tabs.includes(first)) M.selectTab(w, first.id);
  if (!until) setTimeout(() => { if (just && just.id === id) { just = null; M.sendAll(); } }, SHOWN);
  changed();
  if (r.replay) require('./replay').play(r.replay, { w }).catch(() => {});
  return true;
}
const said = (r) => {
  const does = words.doesIn(r, { replayName: (require('./replay').find(r.replay) || {}).name }).map((d) => d.text).join(', ');
  return does.charAt(0).toUpperCase() + does.slice(1);
};

// Over: at its time, or by hand. undo: the tabs it opened go too, whatever it says about them.
async function end(id, { undo = false } = {}) {
  const on = live()[id] || (just && just.id === id ? just : null);
  const r = find(id);
  if (!on) return;
  delete live()[id];
  if (just && just.id === id) just = null;
  notifications.pause(`routine:${id}`, false);
  if (on.was && on.was.theme && r && M.store.data.settings.theme === r.look) settings.set({ theme: on.was.theme });
  if (on.sites && on.sites.length) focus.reopen();
  changed();
  if (!undo && !(r && r.tidy)) return;
  for (const t of M.allTabs().filter((x) => on.tabs.includes(x.key))) {
    // never one that is being read, heard or written in
    if (!undo && (t.id === t.w.activeId || (awake(t) && t.wc.isCurrentlyAudible()))) continue;
    if (awake(t) && ((await M.unsavedTabs([t])).length || (await require('./memory').typedIn(t)))) continue;
    M.closeTab(t.w, t.id);
  }
}

function due(r, now = new Date()) {
  if (!r.on || live()[r.id] || r.last === dayOf(now) || !r.days.includes(now.getDay())) return false;
  if (r.at === 'start') return now.getHours() >= 4 && powerMonitor.getSystemIdleTime() < 60; // (awake all night isn't a new morning)
  const late = minuteOf(now) - words.minutes(r.at);
  return late >= 0 && late < (span(r) || LATE);
}
// What nobody should be disturbed by: a call, a shared screen
const held = () => !!require('./calls').state() || M.windows.some((w) => require('./sharing').state(w));

function look(now = new Date()) {
  for (const [id, on] of Object.entries(live())) if (on.until <= now.getTime() || !find(id)) end(id).catch(() => {});
  if (!browserWindow() || held()) return;
  for (const r of list()) if (due(r, now)) run(r.id).catch(() => {});
}

// ---- for the toolbar and the page

function state(w) {
  if (w.private || w.app || w.agent) return null;
  const [id, on] = Object.entries(live()).sort((a, b) => b[1].since - a[1].since)[0] || (just && just.w === w ? [just.id, just] : []);
  const r = id && find(id);
  return r ? { id, name: r.name, since: on.since || on.at, until: on.until || 0, says: said(r), more: Math.max(0, Object.keys(live()).length - 1), tabs: on.tabs.length } : null;
}
const time = (t) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
function menu(w) {
  const all = Object.entries(live()).map(([id, on]) => ({ r: find(id), on })).concat(just && just.w === w ? [{ r: find(just.id), on: just }] : []).filter((x) => x.r);
  Menu.buildFromTemplate([
    ...all.flatMap(({ r, on }) => [
      { label: on.until ? `${r.name}, until ${time(on.until)}` : r.name, enabled: false },
      ...(on.until ? [{ label: 'End Now', click: () => end(r.id) }] : []),
      ...(on.tabs.length ? [{ label: on.tabs.length === 1 ? 'Undo and Close Its Tab' : `Undo and Close Its ${on.tabs.length} Tabs`, click: () => end(r.id, { undo: true }) }] : []),
      { type: 'separator' },
    ]),
    { label: 'Routines…', click: () => M.openInternalPage(w, 'routines') },
  ]).popup({ window: w.win });
}
// The site a routine keeps closed: until when, and which one
function keeps(host) {
  let best = null;
  for (const [id, on] of Object.entries(live())) {
    if (on.until > Date.now() && on.sites.some((s) => host === s || host.endsWith(`.${s}`)) && (!best || on.until > best.until)) best = { until: on.until, by: (find(id) || {}).name || '' };
  }
  return best;
}

function init() {
  focus.also(keeps);
  for (const [id, on] of Object.entries(live())) if (on.until > Date.now() && (find(id) || {}).quiet) notifications.pause(`routine:${id}`, true);
  setTimeout(look, 2500);
  setInterval(look, 5000).unref();
  powerMonitor.on('resume', () => setTimeout(look, 1500));
  app.on('browser-window-focus', () => setTimeout(look, 400));
}

// From an export (lib/backup.js), after the recordings: the ones that aren't here, each from its next time on
const restored = (items) => items.filter((r) => r && !find(r.id) && save({ ...r, replay: (M.store.data.replays || []).some((x) => x.id === r.replay) ? r.replay : null, last: null })).length;

module.exports = { clean, due, end, init, list, live, look, menu, remove, restored, run, save, state, turn };
