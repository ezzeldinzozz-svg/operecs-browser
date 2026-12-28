'use strict';

// What websites notified about: the list behind the toolbar's bell, the unread count on the
// Dock / taskbar icon, and the sites whose request to notify was refused quietly.
//
// Pages report through capture-preload.js (their own page only, and only with permission). The
// list is kept in memory, never on disk: it holds message previews. Private windows aren't listed.

const { app, nativeImage, Notification, webContents } = require('electron');
const { awake, untraced } = require('./tabs');
const M = require('./context');
const { isWeb, siteOf } = require('./urls');

const MAX = 60;
const sideapps = () => require('./sideapps');
let list = []; // newest first: { id, origin, site, title, body, tag, url, icon, appId, at, read }
let nextId = 1;

const text = (s, max) =>
  String(s ?? '')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f‪-‮⁦-⁩]/g, ' ')
    .trim()
    .slice(0, max);

const looking = (tab) => (tab.side ? sideapps().looking(tab) : M.liveWindow(tab.w) && tab.w.win.isFocused() && tab.id === tab.w.activeId);
const unread = () => list.filter((n) => !n.read);

// ---------------------------------------------------------------- waiting

// During a call (lib/calls.js) and while the screen is shared (lib/sharing.js) nothing pops up: what
// pages say goes into the list only, and the browser's own wait until it's over.
const reasons = new Map(); // why → when it began
let held = []; // the browser's own: functions that show them
const waiting = () => reasons.size > 0;
// Returns how many came in the meantime, once nothing keeps them waiting any more.
function pause(why, on) {
  const was = waiting();
  if (on) { if (!reasons.has(why)) reasons.set(why, Date.now()); } else if (!reasons.has(why)) return 0;
  const since = Math.min(...reasons.values());
  if (!on) reasons.delete(why);
  if (was === waiting()) return 0;
  for (const wc of webContents.getAllWebContents()) if (!wc.isDestroyed() && isWeb(wc.getURL())) wc.send('notification:hush', waiting());
  if (waiting()) return 0;
  const own = held;
  held = [];
  for (const show of own) show();
  return list.filter((n) => n.at >= since && !n.read).length;
}
// One of the browser's own (a reminder, a tab that is back): now, or when the waiting is over.
function own(options, click) {
  const show = () => {
    if (!Notification.isSupported() || process.env.OPERECS_TEST_BACKGROUND) return;
    const n = new Notification(options);
    if (click) n.on('click', click);
    n.show();
  };
  if (waiting()) held.push(show);
  else show();
}

function changed() {
  badge();
  M.sendAll();
}

// A page (or a frame in it) showed a notification.
function shown(tab, origin, data) {
  if (!tab || untraced(tab) || !origin || !data || M.decisionFor(tab, origin, 'notifications') !== 'allow') return;
  const title = text(data.title, 120);
  if (!title) return;
  const tag = text(data.tag, 120);
  if (tag) list = list.filter((n) => !(n.origin === origin && n.tag === tag)); // replaces the earlier one, as on screen
  list.unshift({
    id: nextId++,
    origin,
    site: siteOf(origin),
    title,
    body: text(data.body, 300),
    tag,
    url: M.originOf(tab.wc.getURL()) === origin ? tab.wc.getURL() : `${origin}/`,
    icon: M.tabIcon(tab) || '',
    appId: tab.w.app ? tab.w.app.id : '',
    sideId: tab.side ? tab.app.id : '', // from an app in the side panel
    at: Date.now(),
    read: looking(tab),
  });
  list.length = Math.min(list.length, MAX);
  changed();
}

// The user is looking at this tab now: what its site said is no longer news.
function seen(tab) {
  if (!tab || !list.length || tab.wc.isDestroyed()) return;
  const origin = M.originOf(tab.wc.getURL());
  const news = list.filter((n) => !n.read && n.origin === origin);
  if (!news.length) return;
  for (const n of news) n.read = true;
  changed();
}

function open(w, id) {
  const n = list.find((x) => x.id === id);
  if (!n) return;
  n.read = true;
  changed();
  if (n.appId && require('./webapps').open(n.appId)) return;
  if (n.sideId && sideapps().open(w, n.sideId)) return;
  const tabs = M.allTabs().filter((t) => !t.w.private && awake(t) && M.originOf(t.wc.getURL()) === n.origin);
  const tab = tabs.find((t) => t.wc.getURL() === n.url) || tabs[0];
  if (!tab) return void (isWeb(n.url) && M.openFromOutside(n.url));
  M.selectTab(tab.w, tab.id);
  M.showWindow(tab.w);
}

const remove = (id) => {
  list = id === undefined ? [] : list.filter((n) => n.id !== id);
  changed();
};

// "Turn off" in the list: the site may no longer notify.
function block(origin) {
  if (!list.some((n) => n.origin === origin)) return;
  (M.store.data.permissions[origin] ||= {}).notifications = 'block';
  M.store.save();
  list = list.filter((n) => n.origin !== origin);
  changed();
}

const forPopup = () => list.map(({ id, origin, site, title, body, icon, at, read }) => ({ id, origin, site, title, body, icon, at, read }));
const readAll = () => {
  if (!unread().length) return;
  for (const n of list) n.read = true;
  changed();
};

// ---------------------------------------------------------------- the count on the app's icon

// navigator.setAppBadge() of an installed web app; its count replaces that site's unread ones.
function setAppBadge(tab, count) {
  if (!tab || !tab.w.app || M.originOf(tab.wc.getURL()) !== tab.w.app.origin) return;
  tab.w.badge = Math.max(0, Math.min(999, Math.round(Number(count)) || 0));
  badge();
}

function total() {
  const apps = M.windows.filter((w) => w.app && w.badge !== undefined);
  const counted = new Set(apps.map((w) => w.app.origin));
  return apps.reduce((n, w) => n + w.badge, 0) + unread().filter((n) => !counted.has(n.origin)).length;
}

// Windows shows a small picture over the taskbar button, not a number: a dot.
let dot = null;
function redDot() {
  if (dot) return dot;
  const size = 32;
  const px = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const alpha = Math.max(0, Math.min(1, 13 - Math.hypot(x - 15.5, y - 15.5)));
      const i = (y * size + x) * 4;
      // BGRA, premultiplied
      px[i] = Math.round(87 * alpha);
      px[i + 1] = Math.round(77 * alpha);
      px[i + 2] = Math.round(235 * alpha);
      px[i + 3] = Math.round(255 * alpha);
    }
  }
  return (dot = nativeImage.createFromBitmap(px, { width: size, height: size }));
}

let last = -1;
function badge() {
  const n = total();
  if (process.platform === 'win32') {
    for (const w of M.windows) {
      if (!M.liveWindow(w) || w.private) continue;
      const own = w.app ? (w.badge ?? unread().filter((x) => x.origin === w.app.origin).length) : unread().filter((x) => !x.appId).length;
      w.win.setOverlayIcon(own ? redDot() : null, own ? `${own} unread` : '');
    }
    return;
  }
  if (n === last) return;
  last = n;
  if (process.platform === 'darwin') app.dock.setBadge(n ? String(n) : '');
  else app.setBadgeCount(n);
}

// ---------------------------------------------------------------- requests refused quietly

// Sites that ask to notify without the user having done anything are refused without a question
// (onPermissionRequest in main.js). The toolbar shows a small bell, and clicking it asks after all.
function refusedQuietly(tab, origin) {
  tab.quietAsk = origin;
  M.sendTabs(tab.w);
}

function askAfterAll(w) {
  const tab = M.activeTab(w);
  const origin = tab && tab.quietAsk;
  if (!origin) return;
  tab.quietAsk = null;
  if (M.originOf(tab.wc.getURL()) === origin && !M.decisionFor(tab, origin, 'notifications')) {
    tab.prompts.push({ id: M.nextPromptId++, origin, keys: ['notifications'], scheme: null, callbacks: [] });
  }
  M.layout(w);
  M.sendTabs(w);
}

module.exports = { own, pause, waiting, shown, seen, open, remove, block, forPopup, readAll, setAppBadge, refusedQuietly, askAfterAll, unread, total, badge, count: () => list.length };
