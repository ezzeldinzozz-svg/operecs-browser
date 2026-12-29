'use strict';

// Web apps in the side panel (lib/side.js): WhatsApp, Spotify, ChatGPT or any site, kept open
// beside the page. Each app has one live page per profile. It goes to whichever window shows it,
// and keeps running while the panel is closed, so messages still arrive; apps that needn't be
// reachable go to sleep like tabs do. The page isn't a tab: it's treated like a pop-up
// (setupPopup in main.js), with itself as the "opener", so permissions, blocked addresses and
// links work the same. Names from main.js are reached through M (lib/context.js).
//
// store.data.sideApps: { list: [{ id, preset, name, url, icon, account, awake, scale, min, muted }], last }

const crypto = require('crypto');
const path = require('path');
const { Menu, WebContentsView, clipboard, nativeImage, session } = require('electron');
const { displayUrl, internalName, isWeb, resolveInput, siteOf } = require('./urls');
const accounts = require('./accounts');
const historyDb = require('../history-db');
const pagetools = require('./pagetools');
const pip = require('./pip');
const M = require('./context');

const HEADER = 40; // the panel's own bar; also in ui/style.css (#side)
const MAX = 20;
const PRELOAD = path.join(__dirname, '..', 'gen', 'preload.js');
const SMALLEST = 0.4; // a page is never drawn smaller than this
const ONE_PANE = 340; // a messenger showing one column
const SCALES = [100, 90, 80, 70, 60];

// awake: messaging, which should reach you while the panel is closed.
// min: how wide the app wants to be; in a narrower panel its page is drawn smaller to fit. That is the
// least: a page that turns out to be wider still is measured (measure()).
// panes: a list with the open chat beside it; in a narrow panel one of them at a time, as on a phone
// (page-tools/onepane.js). If its columns aren't found, it's drawn smaller like the others.
const PRESETS = [
  { key: 'whatsapp', name: 'WhatsApp', url: 'https://web.whatsapp.com/', awake: true, min: 750, panes: { list: '#side', chat: '#main', below: 720 } },
  { key: 'telegram', name: 'Telegram', url: 'https://web.telegram.org/a/', awake: true },
  { key: 'messenger', name: 'Messenger', url: 'https://www.facebook.com/messages/', awake: true, min: 620 },
  { key: 'instagram', name: 'Instagram', url: 'https://www.instagram.com/direct/inbox/', awake: true, min: 560 },
  { key: 'slack', name: 'Slack', url: 'https://app.slack.com/client/', awake: true, min: 620 },
  { key: 'discord', name: 'Discord', url: 'https://discord.com/channels/@me', awake: true, min: 700 },
  { key: 'gmail', name: 'Gmail', url: 'https://mail.google.com/mail/', awake: true, min: 700 },
  { key: 'calendar', name: 'Calendar', url: 'https://calendar.google.com/calendar/', min: 620 },
  { key: 'spotify', name: 'Spotify', url: 'https://open.spotify.com/', min: 620 },
  { key: 'ytmusic', name: 'YouTube Music', url: 'https://music.youtube.com/', min: 520 },
  { key: 'chatgpt', name: 'ChatGPT', url: 'https://chatgpt.com/' },
  { key: 'claude', name: 'Claude', url: 'https://claude.ai/new' },
];

const data = () => {
  const d = M.store.data;
  if (!d.sideApps || typeof d.sideApps !== 'object' || !Array.isArray(d.sideApps.list)) d.sideApps = { list: [], last: '' };
  return d.sideApps;
};
const list = () => data().list;
const get = (id) => list().find((a) => a.id === id) || null;
const live = new Map(); // app id → its page (below)
const resume = new Map(); // app id → where its page was when it went to sleep

const side = () => require('./side');
const pages = () => [...live.values()];
const appOf = (wc) => (wc ? pages().find((p) => p.wc === wc) || null : null);

// Stands in for a window while none is open.
const NO_WINDOW = { win: { isDestroyed: () => true, isFocused: () => false }, private: false, app: null, tabs: [], permissions: {}, allowlist: new Set() };

function changed() {
  side().sendAll();
}

// ---------------------------------------------------------------- pages

// The app's page. It has the parts of a tab that the code for permissions, media, notifications
// and camera use asks for; `win` is the window whose panel holds it now (null: running unseen).
function startPage(app) {
  const view = new WebContentsView({
    webPreferences: {
      session: accounts.sessionFor(app.account) || session.defaultSession,
      preload: PRELOAD, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: true,
      autoplayPolicy: M.store.data.settings.autoplay === 'allow' ? 'no-user-gesture-required' : 'document-user-activation-required',
    },
  });
  const wc = view.webContents;
  const page = {
    side: true, id: `side-${app.id}`, app, view, wc, win: null,
    get w() {
      return M.liveWindow(this.win) ? this.win : M.browserWindow() || NO_WINDOW;
    },
    account: app.account || null, groupId: null, workspace: undefined, pending: null,
    prompts: [], capture: new Map(), blockedHosts: new Map(), blocked: 0,
    favicon: app.icon || '', media: null, floating: '', lastInput: 0, lastShown: Date.now(),
    unread: 0, badge: null, failed: '', fullscreen: false, scale: 1,
  };
  live.set(app.id, page);
  view.setBorderRadius(12);
  view.setBackgroundColor(M.canvasColor(false));
  view.setBounds({ x: 0, y: 0, width: 440, height: 760 }); // (until a panel shows it)
  if (app.muted) wc.setAudioMuted(true);

  M.setupPopup({ webContents: wc, menu: false, isDestroyed: () => wc.isDestroyed(), setTitle: () => count(page) }, page);
  wc.setWindowOpenHandler((asked) => {
    const { url: target, disposition, features } = asked;
    const { w } = page;
    const small = pip.answer(wc, asked);
    if (small) return small;
    if (!M.liveWindow(w) || M.isBlockedNavigation(wc.getURL(), target)) return { action: 'deny' };
    // sign-in windows ("Continue with Google") report back to the page that opened them
    if (disposition === 'new-window' && isWeb(target)) return { action: 'allow', overrideBrowserWindowOptions: M.popupOptions(features, w) };
    const url = resolveInput(target);
    if (url) M.createTab(w, url, { after: page, background: disposition === 'background-tab' });
    return { action: 'deny' };
  });
  wc.on('did-create-window', (popup, details) => pip.created(wc, popup, details) || M.setupPopup(popup, page));
  wc.on('context-menu', (_e, params) => pageMenu(page, params));

  wc.on('page-favicon-updated', (_e, urls) => learnIcon(page, urls));
  wc.on('did-start-loading', changed);
  wc.on('did-stop-loading', () => {
    changed();
    measure(page);
    for (const ms of [2500, 8000]) setTimeout(() => measure(page), ms).unref(); // (many draw themselves only then)
  });
  wc.on('did-finish-load', () => {
    page.onepane = false;
    const panes = panesOf(app);
    if (panes && siteOf(wc.getURL()) === siteOf(app.url)) pagetools.start(wc, 'onepane', panes).catch(() => {});
  });
  wc.on('did-start-navigation', (d) => {
    if (!d.isMainFrame || d.isSameDocument) return;
    page.failed = '';
    page.badge = null;
    page.capture.clear();
    if (page.media) M.setMediaState(page, null);
  });
  wc.on('did-navigate', () => fitPage(page)); // (another site gets another process, which starts unscaled)
  wc.on('did-fail-load', (_e, code, desc, _url, isMainFrame) => isMainFrame && code !== -3 && fail(page, desc || 'It didn’t answer.'));
  wc.on('render-process-gone', (_e, d) => d.reason !== 'clean-exit' && fail(page, 'It stopped working.'));
  wc.on('audio-state-changed', ({ audible }) => {
    if (audible) M.oneSoundAtATime(page);
    changed();
  });
  wc.on('media-started-playing', () => M.setMediaState(page, 'playing'));
  wc.on('media-paused', () => M.setMediaState(page, 'paused'));
  wc.on('input-event', (_e, input) => {
    if (['mouseDown', 'rawKeyDown', 'keyDown', 'touchStart'].includes(input.type)) page.lastInput = Date.now();
  });
  // with the app in use, the keys about "this page" are about the app
  const nav = wc.navigationHistory;
  const own = {
    reload: () => reload(app.id),
    'hard-reload': () => wc.reloadIgnoringCache(),
    back: () => nav.canGoBack() && nav.goBack(),
    forward: () => nav.canGoForward() && nav.goForward(),
    'close-tab': () => M.liveWindow(page.win) && side().close(page.win),
    'mute-tab': () => mute(app),
    'zoom-in': () => step(app, 10), 'zoom-out': () => step(app, -10), 'zoom-reset': () => setScale(app, null),
  };
  wc.on('before-input-event', (e, input) => M.handleShortcutBeforeInput(page.w, e, input, own));
  wc.on('enter-html-full-screen', () => fullscreen(page, true));
  wc.on('leave-html-full-screen', () => fullscreen(page, false));
  wc.once('destroyed', () => {
    if (live.get(app.id) !== page) return;
    live.delete(app.id);
    if (page.media) M.sendAll();
    changed();
  });
  wc.loadURL(resume.get(app.id) || app.url).catch(() => {});
  resume.delete(app.id);
  return page;
}

function fail(page, why) {
  page.failed = why;
  relayout();
}

function relayout() {
  for (const w of M.windows) if (M.liveWindow(w) && w.side === 'apps') M.layout(w);
  changed();
}

function fullscreen(page, on) {
  page.fullscreen = on;
  const { w } = page;
  if (!M.liveWindow(w)) return;
  if (w.win.isFullScreen() !== on) w.win.setFullScreen(on);
  M.layout(w);
}

// "(3) WhatsApp" → 3
function count(page) {
  const m = /^\W*\((\d{1,4})\+?\)|\((\d{1,4})\+?\)\s*$/.exec(page.wc.isDestroyed() ? '' : page.wc.getTitle());
  page.unread = m ? Number(m[1] || m[2]) : 0;
  changed();
}
const unreadOf = (p) => p.badge ?? p.unread;
const unread = () => pages().reduce((n, p) => n + unreadOf(p), 0);
function setBadge(page, n) {
  page.badge = Math.max(0, Math.min(999, Math.round(Number(n)) || 0));
  changed();
}

// The app's button shows its real icon as soon as it's known (not one with a number drawn on it).
async function learnIcon(page, urls) {
  if (siteOf(page.wc.getURL()) !== siteOf(page.app.url) || (page.app.icon && unreadOf(page))) return;
  for (const url of [...(urls || [])].slice(0, 4)) {
    const icon = await M.fetchFavicon(page, url);
    if (page.wc.isDestroyed()) return;
    if (!icon || (page.app.icon && unreadOf(page))) continue;
    const img = nativeImage.createFromDataURL(icon);
    const small = !img.isEmpty() ? img.resize({ width: Math.min(64, img.getSize().width), quality: 'best' }).toDataURL() : icon.length < 40000 ? icon : '';
    if (!small) continue;
    page.favicon = small;
    if (page.app.icon !== small) {
      page.app.icon = small;
      M.store.save();
    }
    return changed();
  }
}

// ---------------------------------------------------------------- fitting the panel

// Most of these sites were made for a whole window. In a panel narrower than an app wants, its
// page gets the width it wants and is drawn smaller. (Not the page zoom: the site's tabs share that.)
const presetOf = (app) => PRESETS.find((p) => (app.preset ? p.key === app.preset : siteOf(p.url) === siteOf(app.url)));
const panesOf = (app) => app.panes || (presetOf(app) || {}).panes;
const wants = (page) => (page.onepane ? ONE_PANE : Math.max(page.app.min || 0, (presetOf(page.app) || {}).min || 0));
// page-tools/onepane.js found the columns, or lost them
function setPanes(page, on) {
  if (page.onepane === on) return;
  page.onepane = on;
  fitPage(page);
}
function fitPage(page) {
  const { wc, view, app } = page;
  if (wc.isDestroyed()) return;
  const { width, height } = view.getBounds();
  if (!width || !height) return;
  const scale = page.fullscreen ? 1 : app.scale ? app.scale / 100 : Math.min(1, Math.max(SMALLEST, width / (wants(page) || width)));
  page.scale = scale;
  if (scale > 0.99) return void (page.scaled && ((page.scaled = false), wc.disableDeviceEmulation()));
  page.scaled = true;
  const size = { width: Math.round(width / scale), height: Math.round(height / scale) };
  wc.enableDeviceEmulation({ screenPosition: 'desktop', screenSize: { width: 0, height: 0 }, viewPosition: { x: 0, y: 0 }, deviceScaleFactor: 0, viewSize: size, scale });
}

// How wide does the page want to be? Whatever sticks out would have to be scrolled to sideways.
// (the page, or a box that fills it and scrolls instead of it)
const WIDTH = `(() => {
  let most = document.documentElement.scrollWidth;
  for (const e of [document.body, ...document.querySelectorAll('body > *, body > * > *, body > * > * > *')].slice(0, 300)) {
    if (e && e.clientWidth > innerWidth * 0.9 && e.clientHeight > innerHeight * 0.8 && e.scrollWidth > e.clientWidth && /auto|scroll/.test(getComputedStyle(e).overflowX)) most = Math.max(most, e.scrollWidth);
  }
  return [most, innerWidth];
})()`;
async function measure(page) {
  const { wc, app } = page;
  if (wc.isDestroyed() || app.scale || page.onepane || page.failed || !page.win || page.fullscreen) return;
  const wide = await wc.executeJavaScriptInIsolatedWorld(1202, [{ code: WIDTH }]).catch(() => null);
  if (!wide || wc.isDestroyed() || page.onepane || wide[0] <= wide[1] + 8) return;
  const min = Math.min(1100, wide[0]);
  if (min <= wants(page)) return;
  app.min = min;
  M.store.save();
  fitPage(page);
}

function setScale(app, percent) {
  app.scale = percent;
  M.store.save();
  const page = live.get(app.id);
  if (page) fitPage(page);
}
const step = (app, by) => {
  const page = live.get(app.id);
  setScale(app, Math.max(50, Math.min(150, Math.round((page ? page.scale : 1) * 10) * 10 + by)));
};

// ---------------------------------------------------------------- the panel

// Puts the chosen app's page at its place in this window's panel, or takes it out (box: null).
function layout(w, box) {
  const app = box && !w.sidePicker ? get(w.sideApp) : null;
  const page = app ? live.get(app.id) || startPage(app) : null;
  for (const p of pages()) if (p.win === w && p !== page) detach(p);
  if (!page) return;
  if (page.win !== w) {
    const before = page.win;
    detach(page);
    page.win = w;
    if (M.liveWindow(before) && before.side === 'apps') {
      before.sidePicker = true; // it shows in this window now
      M.layout(before);
    }
  }
  page.lastShown = Date.now();
  const hidden = !!page.failed;
  const [width, height] = w.win.getContentSize();
  const at = page.fullscreen ? { x: 0, y: 0, width, height } : { x: box.x, y: box.y + HEADER, width: box.width, height: Math.max(0, box.height - HEADER) };
  const now = page.view.getBounds();
  page.view.setBounds(at);
  page.view.setBorderRadius(page.fullscreen ? 0 : 12);
  page.view.setVisible(!hidden);
  // (above the toolbar's page, or below it while a toolbar popup is open; an index of undefined counts as 0)
  if (!w.overlay) w.win.contentView.addChildView(page.view);
  else if (!page.attached) w.win.contentView.addChildView(page.view, 0);
  page.attached = true;
  if (now.width !== at.width || now.height !== at.height || !page.fitted) fitPage(page);
  page.fitted = true;
}

function detach(page) {
  if (page.win && page.attached && !page.win.win.isDestroyed()) page.win.win.contentView.removeChildView(page.view);
  page.attached = false;
  page.lastShown = Date.now();
  page.win = null;
}

// Opens the panel at an app: `id`, or the one used last (the list to add one from, when there's none).
function open(w, id) {
  if (!side().may(w, 'apps')) return false;
  const app = get(id) || (id ? null : get(w.sideApp) || get(data().last) || list()[0]);
  if (id && !app) return false;
  w.sidePicker = !app;
  if (app) {
    w.sideApp = app.id;
    if (data().last !== app.id) {
      data().last = app.id;
      M.store.save();
    }
  }
  if (!side().open(w, 'apps')) M.layout(w);
  const page = app && live.get(app.id);
  if (page) {
    page.wc.focus();
    if (w.win.isFocused()) require('./notifications').seen(page);
  } else w.chromeView.webContents.focus();
  changed();
  return true;
}
const toggle = (w) => (w && w.side === 'apps' ? side().close(w) : open(w));
function picker(w, on) {
  if (!w || w.side !== 'apps') return void (on && side().may(w, 'apps') && ((w.sidePicker = true), side().open(w, 'apps')));
  w.sidePicker = !!on || !get(w.sideApp);
  M.layout(w);
  if (w.sidePicker) w.chromeView.webContents.focus();
  changed();
}

// Brings a page's app to the front (a click on one of its notifications).
function show(page) {
  const w = M.liveWindow(page.win) ? page.win : M.browserWindow() || M.createWindow();
  open(w, page.app.id);
  M.showWindow(w);
  return w;
}
const looking = (page) => M.liveWindow(page.win) && page.win.win.isFocused();

// ---------------------------------------------------------------- the apps

// what: { preset } | { url } (typed) | { current: true } (the page in front); account: an account's id
function add(w, what = {}) {
  if (list().length >= MAX) return null;
  const account = (accounts.get(what.account) || {}).id || null;
  const base = { id: crypto.randomBytes(5).toString('hex'), preset: '', name: '', url: '', icon: '', account, awake: false, scale: null, min: 0, muted: false };
  const known = PRESETS.find((p) => p.key === what.preset);
  let app = null;
  if (known) app = { ...base, preset: known.key, name: known.name, url: known.url, awake: !!known.awake, min: known.min || 0, icon: siteIcon(known.url) };
  else {
    const tab = what.current ? M.activeTab(w) : null;
    const typed = String(what.url || '').trim();
    const url = tab ? tab.wc.getURL() : resolveInput(typed);
    if (!isWeb(url)) return null;
    // (words that aren't an address would become a search)
    if (!tab && !typed.toLowerCase().replace(/^https?:\/\//, '').startsWith(new URL(url).hostname)) return null;
    const site = siteOf(url);
    app = { ...base, name: M.siteName(site, tab ? tab.wc.getTitle() : ''), url, icon: (tab && tab.favicon) || siteIcon(url), account: account || (tab && tab.account) || null };
    const like = PRESETS.find((p) => siteOf(p.url) === site); // (the same app, typed or opened as a page)
    if (like) Object.assign(app, { name: like.name, awake: !!like.awake, min: like.min || 0 });
  }
  list().push(app);
  M.store.save();
  open(w, app.id);
  return app;
}
const siteIcon = (url) => historyDb.siteIcon(siteOf(url)) || '';

function remove(id) {
  const app = get(id);
  if (!app) return;
  const at = list().indexOf(app);
  data().list = list().filter((a) => a !== app);
  resume.delete(id);
  const page = live.get(id);
  if (page) {
    detach(page);
    page.wc.close();
  }
  const next = list()[Math.min(at, list().length - 1)];
  if (data().last === id) data().last = next ? next.id : '';
  for (const w of M.windows) {
    if (w.sideApp !== id) continue;
    w.sideApp = next ? next.id : null;
    if (!next) w.sidePicker = true;
  }
  M.store.save();
  relayout();
}

function move(id, to) {
  const app = get(id);
  if (!app || !Number.isInteger(to)) return;
  const rest = list().filter((a) => a !== app);
  rest.splice(Math.max(0, Math.min(rest.length, to)), 0, app);
  data().list = rest;
  M.store.save();
  changed();
}

function reload(id) {
  const page = live.get(id);
  if (!page) return;
  const failed = !!page.failed;
  page.failed = '';
  if (failed) {
    page.wc.loadURL(page.wc.getURL() || page.app.url).catch(() => {});
    relayout();
  } else page.wc.reload();
}

function mute(app) {
  app.muted = !app.muted;
  M.store.save();
  const page = live.get(app.id);
  if (page) page.wc.setAudioMuted(app.muted);
  changed();
}

// Another set of sign-ins needs another page (the session is fixed when a page is made).
function useAccount(app, id) {
  if ((app.account || null) === (id || null)) return;
  app.account = id || null;
  M.store.save();
  restart(app.id);
}
function restart(id) {
  const page = live.get(id);
  if (!page) return;
  detach(page);
  live.delete(id);
  page.wc.close();
  relayout();
}

function menu(w, id) {
  const app = get(id);
  if (!app) return;
  const page = live.get(id);
  const url = page && isWeb(page.wc.getURL()) ? page.wc.getURL() : app.url;
  const own = accounts.list();
  Menu.buildFromTemplate([
    { label: 'Reload', enabled: !!page, click: () => reload(id) },
    { label: 'Back', enabled: !!page && page.wc.navigationHistory.canGoBack(), click: () => page.wc.navigationHistory.goBack() },
    { label: 'Go to Its Start Page', enabled: !!page && url !== app.url, click: () => page.wc.loadURL(app.url).catch(() => {}) },
    ...(app.preset ? [] : [{ label: 'Always Start on This Page', enabled: url !== app.url, click: () => { app.url = url; M.store.save(); } }]),
    { label: 'Open as a Tab', click: () => M.createTab(w, url, { account: app.account || null }) },
    { type: 'separator' },
    { label: 'Keep Running', sublabel: 'Stays connected while the panel is closed', type: 'checkbox', checked: app.awake, click: () => { app.awake = !app.awake; M.store.save(); } },
    { label: 'Mute', type: 'checkbox', checked: app.muted, click: () => mute(app) },
    {
      label: 'Page Size',
      submenu: [
        { label: 'Fit the Panel', type: 'checkbox', checked: !app.scale, click: () => setScale(app, null) },
        { type: 'separator' },
        ...SCALES.map((s) => ({ label: `${s}%`, type: 'checkbox', checked: app.scale === s, click: () => setScale(app, s) })),
      ],
    },
    ...(own.length
      ? [{
          label: 'Sign-ins',
          submenu: [
            { label: 'Usual Sign-ins', type: 'checkbox', checked: !accounts.get(app.account), click: () => useAccount(app, null) },
            ...own.map((a) => ({ label: a.name, type: 'checkbox', checked: app.account === a.id, click: () => useAccount(app, a.id) })),
          ],
        }]
      : []),
    { type: 'separator' },
    ...(w.side === 'apps' ? [{ label: 'Panel Size', submenu: side().menuItems(w) }] : []),
    { label: `Remove ${app.name}`, click: () => remove(id) },
  ]).popup({ window: w.win });
}

function pageMenu(page, params) {
  const { wc, w } = page;
  if (!M.liveWindow(w)) return;
  const link = isWeb(params.linkURL) ? params.linkURL : '';
  const items = [
    ...params.dictionarySuggestions.slice(0, 5).map((s) => ({ label: s, click: () => wc.replaceMisspelling(s) })),
    ...(params.dictionarySuggestions.length ? [{ type: 'separator' }] : []),
    ...(link
      ? [
          { label: 'Open Link in New Tab', click: () => M.createTab(w, link, { after: page }) },
          { label: 'Copy Link', click: () => clipboard.writeText(M.cleanUrl(link)) },
          { type: 'separator' },
        ]
      : []),
    ...(params.mediaType === 'image' ? [{ label: 'Copy Image', click: () => wc.copyImageAt(params.x, params.y) }, { type: 'separator' }] : []),
    ...(params.isEditable || params.selectionText
      ? [
          { label: 'Cut', enabled: params.editFlags.canCut, click: () => wc.cut() },
          { label: 'Copy', enabled: params.editFlags.canCopy, click: () => wc.copy() },
          { label: 'Paste', enabled: params.editFlags.canPaste, click: () => wc.paste() },
        ]
      : [
          { label: 'Back', enabled: wc.navigationHistory.canGoBack(), click: () => wc.navigationHistory.goBack() },
          { label: 'Reload', click: () => reload(page.app.id) },
          { label: 'Open as a Tab', click: () => M.createTab(w, wc.getURL(), { account: page.app.account || null }) },
        ]),
    { type: 'separator' },
    { label: 'Inspect Element', click: () => wc.inspectElement(params.x, params.y) },
  ];
  Menu.buildFromTemplate(items).popup({ window: w.win });
}

// ---------------------------------------------------------------- what the toolbar's page shows

function state(w) {
  const tab = M.activeTab(w);
  const url = tab && !tab.wc.isDestroyed() ? tab.wc.getURL() : '';
  const here = isWeb(url) && !internalName(url);
  return {
    list: list().map((a) => {
      const p = live.get(a.id);
      const account = accounts.get(a.account);
      return {
        id: a.id, preset: a.preset, name: a.name, icon: a.icon, muted: a.muted, awake: !!p,
        unread: p ? unreadOf(p) : 0,
        sound: !!p && !p.wc.isDestroyed() && p.wc.isCurrentlyAudible(),
        account: account ? { name: account.name, color: account.color } : null,
      };
    }),
    active: w.sidePicker ? '' : w.sideApp || '',
    picker: !!w.sidePicker,
    loading: (() => { const p = live.get(w.sideApp); return !!p && !p.wc.isDestroyed() && p.wc.isLoadingMainFrame(); })(),
    failed: (live.get(w.sideApp) || {}).failed || '',
    ...(w.sidePicker
      ? {
          presets: PRESETS.map((p) => ({ key: p.key, name: p.name, icon: siteIcon(p.url), added: list().some((a) => a.preset === p.key) })),
          accounts: accounts.list().map(({ id, name, color }) => ({ id, name, color })),
          here: here ? { title: M.siteName(siteOf(url), tab.wc.getTitle()), site: displayUrl(url), icon: tab.favicon || '' } : null,
          full: list().length >= MAX,
        }
      : {}),
  };
}

// ---------------------------------------------------------------- running unseen

// Apps nobody has looked at for a while sleep like tabs do, except the ones kept running.
function sleepIdle(now = Date.now()) {
  const s = M.store.data.settings;
  if (!s.memorySaver) return;
  for (const p of pages()) {
    if (p.win || p.app.awake || p.wc.isCurrentlyAudible() || p.media === 'playing' || M.captureState(p)) continue;
    if (now - p.lastShown < (s.memorySaverMinutes || 15) * 60000) continue;
    const url = p.wc.getURL();
    if (siteOf(url) === siteOf(p.app.url)) resume.set(p.app.id, url);
    live.delete(p.app.id);
    p.wc.close();
  }
  changed();
}

// The ones kept running start by themselves, one after the other, once the browser has settled.
function init() {
  setInterval(() => sleepIdle(), 60000).unref();
  let wait = 8000;
  for (const app of list().filter((a) => a.awake)) {
    setTimeout(() => get(app.id) && !live.has(app.id) && M.browserWindow() && (startPage(app), changed()), wait).unref();
    wait += 4000;
  }
}

// A closing window lets go of its app first: the page goes on without it.
const release = (w) => pages().filter((p) => p.win === w).forEach(detach);

// An account that's removed takes its apps' sign-ins along.
function accountGone(id) {
  for (const app of list().filter((a) => a.account === id)) useAccount(app, null);
}

module.exports = { PRESETS, accountGone, add, count, get, init, layout, list, live, looking, menu, move, mute, open, appOf, pages, picker, release, reload, remove, setBadge, setPanes, show, sleepIdle, state, toggle, unread, useAccount };
