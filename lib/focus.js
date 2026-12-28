'use strict';

// Focus: for a while, the sites you choose don't open. And, if you turn it on, how long you spend
// on each site. Both stay on this computer (not synced, never sent). The page is browser://focus.
// Names from main.js are reached through M (lib/context.js).
//
// settings.focusSites: ['youtube.com', …]: the site and everything under it.
// store.data.focus: { until } while it runs. store.data.siteTime: { 'YYYY-MM-DD': { site: seconds } }.

const { powerMonitor } = require('electron');
const { isWeb, siteOf } = require('./urls');
const { awake } = require('./tabs');
const notifications = require('./notifications');
const M = require('./context');

const STEP = 10; // seconds between looks
const AWAY = 120; // no key or pointer for this long: not looking, unless something plays
const KEEP_DAYS = 30;

// "https://www.YouTube.com/feed" → "youtube.com"
function cleanSite(text) {
  const t = String(text || '').trim().toLowerCase();
  try {
    const host = new URL(/^[a-z]+:\/\//.test(t) ? t : `https://${t}`).hostname.replace(/^www\./, '');
    return host.includes('.') && host.length <= 253 ? host : '';
  } catch {
    return '';
  }
}
const validSites = (v) => Array.isArray(v) && v.length <= 200 && v.every((s) => typeof s === 'string' && cleanSite(s) === s);
const sites = () => (validSites(M.store.data.settings.focusSites) ? M.store.data.settings.focusSites : []);
const until = () => (M.store.data.focus && M.store.data.focus.until > Date.now() ? M.store.data.focus.until : 0);

// Who else keeps sites closed: (host) => { until, by } or null (a routine that is on, lib/routines.js)
let other = () => null;
const also = (fn) => { other = fn; };
// Until when a page is kept away, and by what ('' = by focus itself); null: it isn't
function why(url) {
  if (!isWeb(url)) return null;
  const host = new URL(url).hostname;
  if (until() && sites().some((s) => host === s || host.endsWith(`.${s}`))) return { until: until(), by: '' };
  return other(host);
}
const blocks = (url) => !!why(url);
// For the request filter: a blocked page stops, and the tab shows why (did-fail-load in main.js).
function check(details) {
  if (details.resourceType !== 'mainFrame' || !blocks(details.url)) return null;
  const tab = M.allTabs().find((t) => !t.wc.isDestroyed() && t.wc.id === details.webContentsId);
  if (tab) tab.focusBlocked = details.url;
  return { cancel: true };
}

let endTimer = null;
function watchEnd() {
  clearTimeout(endTimer);
  if (until()) endTimer = setTimeout(end, Math.min(until() - Date.now() + 200, 2 ** 31 - 1));
}
async function start(minutes) {
  const m = Math.min(24 * 60, Math.max(1, Number(minutes) || 0));
  M.store.data.focus = { until: Date.now() + m * 60000 };
  M.store.save();
  watchEnd();
  await shut();
}
// Pages already open on those sites close too, unless something is typed in them
async function shut() {
  for (const t of M.allTabs()) {
    if (!awake(t) || !blocks(t.wc.getURL())) continue;
    if ((await M.unsavedTabs([t])).length || (await require('./memory').typedIn(t))) continue;
    t.wc.reload();
  }
}
function end(early = false) {
  const was = M.store.data.focus;
  clearTimeout(endTimer);
  M.store.data.focus = null;
  M.store.save();
  reopen();
  if (was && early !== true) notifications.own({ title: 'Focus time is over', body: 'Your sites open again.' });
}

// The sites that were kept away open again where they were asked for
function reopen() {
  for (const t of M.allTabs()) {
    if (!awake(t)) continue;
    const u = t.wc.getURL();
    const asked = u.startsWith('browser://error') && new URL(u).searchParams.get('desc') === 'focus' ? new URL(u).searchParams.get('url') : '';
    if (isWeb(asked) && !blocks(asked)) t.wc.loadURL(asked).catch(() => {});
  }
}

// ---- time per site

const dayOf = (t) => new Date(t - new Date(t).getTimezoneOffset() * 60000).toISOString().slice(0, 10);
function count(now = Date.now(), idle = powerMonitor.getSystemIdleTime(), w = M.windows.find((x) => M.liveWindow(x) && x.win.isFocused())) {
  if (M.store.data.settings.siteTime !== true || !w || w.private || w.agent) return;
  const tab = M.activeTab(w);
  if (!awake(tab) || tab.burner || (idle > AWAY && !tab.wc.isCurrentlyAudible())) return;
  const url = tab.wc.getURL();
  if (!isWeb(url)) return;
  const site = siteOf(url).replace(/^www\./, '');
  const all = (M.store.data.siteTime ||= {});
  const day = (all[dayOf(now)] ||= {});
  day[site] = (day[site] || 0) + STEP;
  const old = dayOf(now - KEEP_DAYS * 86400000);
  for (const d of Object.keys(all)) if (d < old) delete all[d];
  if (Date.now() - saved > 60000) {
    saved = Date.now();
    M.store.save();
  }
}
let saved = 0;

function times(days, now = Date.now()) {
  const from = dayOf(now - (days - 1) * 86400000);
  const sum = {};
  for (const [d, list] of Object.entries(M.store.data.siteTime || {})) if (d >= from) for (const [s, n] of Object.entries(list)) sum[s] = (sum[s] || 0) + n;
  return Object.entries(sum).sort((a, b) => b[1] - a[1]).map(([site, seconds]) => ({ site, seconds }));
}
const state = () => ({ until: until(), sites: sites(), counting: M.store.data.settings.siteTime === true, today: times(1), week: times(7) });
// Clearing history: the time of the sites that are gone from it.
function forget(gone = () => true) {
  for (const day of Object.values(M.store.data.siteTime || {})) for (const site of Object.keys(day)) if (gone(site)) delete day[site];
  M.store.save();
}

function init() {
  watchEnd();
  setInterval(() => count(), STEP * 1000).unref();
}

module.exports = { also, blocks, check, cleanSite, count, end, forget, init, reopen, shut, start, state, times, validSites, why };
