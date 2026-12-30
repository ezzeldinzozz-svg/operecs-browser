'use strict';

// Messages from the toolbar UI and the built-in pages (ipcMain handlers, each behind a sender check)
// Split out of main.js; names from main.js are reached through M (lib/context.js).

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { app, dialog, ipcMain, Menu, session, shell } = require('electron');
const updater = require('../updater');
const sync = require('../sync');
const adblock = require('../adblock');
const agent = require('../agent');
const badware = require('../badware');
const historyDb = require('../history-db');
const trails = require('./trails');
const pagetools = require('./pagetools');
const pieces = require('./pieces');
const spaces = require('./spaces');
const restyle = require('./restyle');
const marks = require('./marks');
const later = require('./later');
const bookmarks = require('../bookmarks');
const qr = require('../qr');
const { uninstallExtension } = require('electron-chrome-web-store');
const { PROTOCOL_SAFELIST, allEngines, displayUrl, internalName, internalURL, isInternalScheme, isWeb, resolveInput, searchEngine, siteOf, validCustomEngine } = require('./urls');
const search = require('./search');
const shortcutsMod = require('./shortcuts');
const devices = require('./devices');
const importer = require('./importer');
const defaultBrowser = require('./defaultbrowser');
const remote = require('./remote');
const webapps = require('./webapps');
const notifications = require('./notifications');
const accounts = require('./accounts');
const side = require('./side');
const gate = require('./gate');
const sideapps = require('./sideapps');
const volume = require('./volume');
const video = require('./video');
const linkrules = require('./linkrules');
const pagecheck = require('./pagecheck');
const todo = require('./todo');
const applepass = require('./applepass');
const icloud = require('./icloud');
const today = require('./today');
const focus = require('./focus');
const routines = require('./routines');
const shared = require('./shared');
const replay = require('./replay');
const launcher = require('./launcher');
const stepback = require('./stepback');
const timeline = require('./timeline');
const settings = require('./settings');
const burner = require('./burner');
const calls = require('./calls');
const sharing = require('./sharing');
const { awake, pageOf, untraced } = require('./tabs');
const shelf = require('./shelf');
const split = require('./split');
const arrange = require('./arrange');
const guide = require('./guide');
const hints = require('./hints');
const M = require('./context');

const ROOT = path.join(__dirname, '..'); // the app folder (main.js)
const hide = require('./hide');
const sitesettings = require('./sitesettings');
const pdf = require('./pdf');
const pointer = require('./pointer');
const notes = require('./notes');
const satchel = require('./satchel');
const protection = require('./protection');
const welcome = require('./welcome');

// ---------------------------------------------------------------- ipc

// Each guard returns the caller's context (window or tab) or null to reject the call.
const fromChrome = (e) => M.windows.find((w) => w.chromeView.webContents === e.sender) || null;
const fromInternal = (e) => {
  if (!e.senderFrame || e.senderFrame !== e.sender.mainFrame || !internalName(e.senderFrame.url)) return null;
  return M.tabOfWc(e.sender) || welcome.owner(e.sender);
};

const fromHint = (e) => M.windows.find((w) => w.hint && w.hint.view.webContents === e.sender) || null;

const { fromPage } = pagetools; // a tool at work in a tab's page

function handle(channel, guard, fn) {
  ipcMain.handle(channel, (e, ...args) => {
    const ctx = guard(e);
    if (!ctx) throw new Error(`Unauthorized: ${channel}`);
    if (guard === fromChrome) guide.usedChannel(ctx, channel);
    return fn(ctx, ...args);
  });
}

// The page a message came from: a tab, or an app in the side panel.
const tabOrApp = (wc) => M.tabOfWc(wc) || sideapps.appOf(wc);

// Has neither the user, for this site, nor the setting for every site decided about a permission?
function undecided(wc, url, key) {
  const tab = tabOrApp(wc) || M.popupOpeners.get(wc);
  const origin = M.originOf(url);
  return !!tab && !!origin && !M.decisionFor(tab, origin, key) && M.permissionDefault(key) !== 'block';
}

const fingerprintSecret = crypto.randomBytes(16).toString('hex'); // new each time Operecs starts

// What a page is told before its own scripts run.
function frameStart(wc, frame) {
  const { settings: s, addresses } = M.store.data;
  const { url } = frame;
  const tab = M.tabOfWc(wc);
  const top = !!tab && frame === wc.mainFrame;
  return {
    scripts: adblock.scriptsAtStart(wc.id, url), // the ad blocker's own
    gpc: !!s.gpc,
    askNotifications: undecided(wc, url, 'notifications'),
    callOff: top ? calls.offFor(wc) : null, // muted in call mode, and the page loads again
    hushed: notifications.waiting(),
    addresses: top && !!addresses && addresses.length > 0, // there are some to fill in
    passwords: top && (applepass.offered() || icloud.on()),
    site: tab ? siteRules(tab, url, top) : null,
  };
}

function siteRules(tab, url, top) {
  const { settings: s } = M.store.data;
  const origin = M.originOf(url) || '';
  const site = siteOf(url);
  const trusted = !!s.adblock && !!site && !M.blockingOnFor(tab.w, site); // blocking is switched off for this site
  const autoplay = M.decisionFor(tab, origin, 'autoplay');
  const quiet = M.permissionDefault('autoplay') === 'block' || s.autoplay === 'block-audible';
  return {
    fingerprintSeed: s.fingerprintingProtection && !trusted
      ? crypto.createHash('sha256').update(`${fingerprintSecret}:${tab.w.private ? 'priv' : tab.burner ? `burner${tab.burner.id}` : 'norm'}:${origin}`).digest().readUInt32LE(0)
      : null,
    rejectCookies: !!s.rejectCookies && !trusted,
    blockAutoplay: autoplay === 'block' || (autoplay !== 'allow' && quiet),
    hideCss: top ? hide.cssFor(tab.w, url) : '',
    restyle: top ? restyle.groundFor(url) : null,
  };
}

function setupIpc() {

  // preload.js on browser:// pages asks which interface language to show
  ipcMain.on('i18n:get', (e) => {
    const internal = e.senderFrame && /^browser:/.test(e.senderFrame.url);
    e.returnValue = internal ? { lang: M.uiLang, strings: M.uiRaw } : null;
  });

  // The answer to a page's first question (capture-preload.js), before any of its own scripts run. The
  // page waits for it, so it always gets one, and there is only this one.
  ipcMain.on('frame:start', (e) => {
    let answer = {};
    try {
      if (e.senderFrame && M.store) answer = frameStart(e.sender, e.senderFrame);
    } catch (err) {
      console.error('A page started without its answers:', err);
    }
    e.returnValue = answer; // (sent the moment it's set)
  });

  ipcMain.on('protocol:register', (e, info) => {
    const tab = M.tabOfWc(e.sender);
    if (!tab || !info || typeof info.scheme !== 'string' || typeof info.url !== 'string') return;
    const origin = M.originOf(tab.wc.getURL());
    if (!origin) return;
    let parsed;
    try {
      parsed = new URL(info.url);
    } catch {
      return;
    }
    if (parsed.origin !== origin || parsed.protocol !== 'https:' || !info.url.includes('%s')) return;
    const scheme = info.scheme.toLowerCase();
    // the same list as the HTML spec (also checked in the page, but never trust the page)
    if (!PROTOCOL_SAFELIST.has(scheme) && !/^web\+[a-z]{1,30}$/.test(scheme)) return;
    const existing = (M.store.data.settings.protocolHandlers || {})[scheme];
    if (existing && existing.url === info.url) return;
    tab.prompts = tab.prompts.filter((p) => !(p.kind === 'protocol-handler' && p.scheme === scheme));
    tab.prompts.push({
      id: M.nextPromptId++,
      origin,
      keys: [],
      kind: 'protocol-handler',
      scheme,
      handlerUrl: info.url,
      callbacks: [],
    });
    if (tab.id === tab.w.activeId) {
      M.layout(tab.w);
      M.sendTabs(tab.w);
    }
  });

  ipcMain.on('swipe:navigate', (e, dir) => {
    const tab = M.tabOfWc(e.sender);
    if (!tab || tab.wc.isDestroyed()) return;
    if (dir === 'back' && M.canGo(tab.wc, 'back')) tab.wc.navigationHistory.goBack();
    else if (dir === 'forward' && M.canGo(tab.wc, 'forward')) tab.wc.navigationHistory.goForward();
  });

  ipcMain.on('screenshot:rect', async (e, rect) => {
    const tab = M.tabOfWc(e.sender);
    if (!tab || tab.wc.isDestroyed() || !rect) return;
    const x = Math.max(0, Math.round(Number(rect.x) || 0));
    const y = Math.max(0, Math.round(Number(rect.y) || 0));
    const width = Math.max(1, Math.round(Number(rect.width) || 0));
    const height = Math.max(1, Math.round(Number(rect.height) || 0));
    if (require('./recorder').areaPicked(tab, { x, y, width, height })) return;
    try {
      const img = await tab.wc.capturePage({ x, y, width, height });
      await M.saveScreenshotImage(tab.w, img);
    } catch {
      // ignore
    }
  });

  // the page a screenshot is drawn on: only its own picture, and only the drawn one back
  const fromShot = (e) => {
    const tab = fromInternal(e);
    return tab && internalName(e.senderFrame.url) === 'shot' ? tab : null;
  };
  handle('shot:get', fromShot, (tab) => tab.shot || null);
  handle('shot:give', fromShot, (tab, how, png) => (png instanceof Uint8Array && png.length < 200e6 && ['copy', 'save'].includes(how) ? M.giveShot(how, png) : ''));

  ipcMain.handle('translate:batch', (e, texts, targetLang) => {
    const tab = M.tabOfWc(e.sender);
    // page text goes to Google Translate: never from private windows or burner tabs
    if (!tab || untraced(tab) || !Array.isArray(texts)) return [];
    return M.translateTexts(texts.slice(0, 50), String(targetLang || 'en'));
  });

  ipcMain.on('accent:get', (e) => {
    e.returnValue = (M.store && M.store.data.settings.accentColor) || 'violet';
  });
  // capture-preload.js: would the site be asked about? Chromium only knows yes or no, and a site
  // told "denied" for the microphone (Google Meet…) never asks for it.
  ipcMain.handle('permission:undecided', (e, name) => {
    const key = { camera: 'camera', microphone: 'microphone', geolocation: 'geolocation', 'clipboard-read': 'clipboard-read', midi: 'midi', notifications: 'notifications', push: 'notifications' }[name];
    return !!key && !!e.senderFrame && undecided(e.sender, e.senderFrame.url, key);
  });

  // Address autofill (capture-preload.js in the page's top frame; ui/autofill.html is the list).
  const autofillTab = (e) => {
    const tab = M.tabOfWc(e.sender);
    return tab && e.senderFrame === e.sender.mainFrame ? tab : null;
  };
  ipcMain.on('status:drawn', (e, drawn) => {
    const w = fromChrome(e);
    if (w && e.senderFrame === e.sender.mainFrame && drawn) M.statusDrawn(w, drawn);
  });
  ipcMain.on('autofill:show', (e, info) => {
    const tab = autofillTab(e);
    if (!tab || !info || !info.rect || typeof info.type !== 'string') return;
    if (info.type !== 'sign-in') return M.showAutofill(tab, info);
    if (tab.id === tab.w.activeId && !tab.w.signIn?.code) icloud.offer(tab, info);
  });
  ipcMain.on('autofill:hide', (e) => {
    const tab = autofillTab(e);
    if (tab) M.hideAutofill(tab.w, 180); // a click on the list blurs the field first
  });
  ipcMain.on('autofill:offer', (e, address) => {
    const tab = autofillTab(e);
    if (!tab || untraced(tab)) return;
    const clean = M.cleanAddress(address);
    if (!clean.name || (M.store.data.addresses || []).some((x) => M.sameAddress(x, clean))) return;
    const origin = M.originOf(tab.wc.getURL());
    if (!origin) return;
    tab.prompts = tab.prompts.filter((p) => p.kind !== 'save-address');
    tab.prompts.push({ id: M.nextPromptId++, origin, keys: [], kind: 'save-address', address: clean, keepOnce: true, callbacks: [] });
    if (tab.id === tab.w.activeId) {
      M.layout(tab.w);
      M.sendTabs(tab.w);
    }
  });
  const fromAutofill = (e) => M.windows.find((w) => w.autofillView && w.autofillView.webContents === e.sender) || null;
  handle('autofill:choose', fromAutofill, (w, id) => {
    const tab = w.autofillTab;
    if (id === 'passwords') return void applepass.fill(tab);
    if (typeof id === 'string' && icloud.choose(w, id)) return;
    const address = (M.store.data.addresses || []).find((a) => a.id === id);
    M.hideAutofill(w);
    if (!tab || tab.wc.isDestroyed() || !address) return;
    tab.wc.focus();
    tab.wc.mainFrame.send('autofill:fill', address);
  });
  handle('autofill:code', fromAutofill, (w, digits) => icloud.code(w, String(digits)));
  handle('autofill:cancel', fromAutofill, (w) => {
    M.hideAutofill(w);
    M.activeTab(w)?.wc.focus();
  });
  handle('icloud:status', fromInternal, () => icloud.status());
  handle('icloud:do', fromInternal, async (_tab, what) => {
    if (what === 'set-up') await icloud.setUp();
    else if (what === 'turn-off') icloud.turnOff();
    else if (what === 'folder') icloud.showFolder();
    else if (what === 'neo') icloud.openNeo();
    return icloud.status();
  });
  handle('autofill:manage', fromAutofill, (w) => {
    M.hideAutofill(w);
    M.openSettingsSection(w, 'addresses');
  });
  handle('addresses:list', fromInternal, () => M.store.data.addresses || []);
  handle('addresses:save', fromInternal, (_tab, a) => {
    const clean = M.cleanAddress(a);
    if (!clean.name) return M.store.data.addresses || [];
    const list = (M.store.data.addresses ||= []);
    const existing = list.find((x) => x.id === a.id);
    if (existing) Object.assign(existing, clean);
    else {
      M.nextAddressId = Math.max(M.nextAddressId, ...list.map((x) => x.id + 1));
      list.push({ id: M.nextAddressId++, ...clean });
    }
    M.store.save();
    M.announceAutofill();
    return list;
  });
  handle('addresses:remove', fromInternal, (_tab, id) => {
    M.store.data.addresses = (M.store.data.addresses || []).filter((x) => x.id !== id);
    M.store.save();
    M.announceAutofill();
    return M.store.data.addresses;
  });

  // Sent by capture-preload.js when the user clicks one of the page's notifications.
  ipcMain.on('notification:click', (e) => {
    const app = sideapps.appOf(e.sender);
    if (app) return void sideapps.show(app);
    const tab = M.tabOfWc(e.sender);
    if (!tab || !M.liveWindow(tab.w)) return;
    M.selectTab(tab.w, tab.id);
    M.showWindow(tab.w); // (an app running in the background is hidden)
  });
  // …when a page shows one, or sets its app's unread count (lib/notifications.js checks both).
  ipcMain.on('notification:shown', (e, data) => notifications.shown(tabOrApp(e.sender), e.senderFrame ? M.originOf(e.senderFrame.url) : null, data));
  ipcMain.on('app:badge', (e, count) => {
    const app = sideapps.appOf(e.sender);
    if (app && e.senderFrame === e.sender.mainFrame) return sideapps.setBadge(app, count);
    const tab = M.tabOfWc(e.sender);
    if (tab && e.senderFrame === tab.wc.mainFrame) notifications.setAppBadge(tab, count);
  });
  handle('notifications:list', fromChrome, () => {
    const items = notifications.forPopup();
    notifications.readAll();
    return items;
  });
  handle('notifications:open', fromChrome, (w, id) => notifications.open(w, id));
  handle('notifications:clear', fromChrome, (_w, id) => notifications.remove(id));
  handle('notifications:block', fromChrome, (_w, origin) => notifications.block(String(origin)));
  handle('notifications:ask', fromChrome, (w) => notifications.askAfterAll(w));

  // Sent by capture-preload.js in web pages: only ever changes that page's own tab indicator.
  ipcMain.on('capture:state', (e, state) => {
    const tab = tabOrApp(e.sender);
    if (!e.senderFrame || !state) return;
    if (e.senderFrame === e.sender.mainFrame) calls.heard(e.sender, state);
    if (!tab) return;
    tab.capture.set(`${e.senderFrame.processId}:${e.senderFrame.routingId}`, {
      camera: state.camera === true,
      microphone: state.microphone === true,
      screen: state.screen === true,
    });
    sharing.heard(tab, state);
    M.sendTabs(tab.w);
  });
  ipcMain.on('call:level', (e, value) => calls.level(e.sender, Number(value)));
  ipcMain.on('call:look', (e, box) => calls.looks(e.sender, box));
  const inCall = (e) => calls.fromFloat(e) || fromChrome(e);
  handle('call:now', inCall, () => calls.state());
  handle('call:act', inCall, (_from, what) => calls.act(String(what)));
  handle('call:menu', fromChrome, (w) => calls.menu(w));
  handle('sharing:toggle', fromChrome, () => sharing.toggle());
  handle('sharing:stop', fromChrome, () => sharing.stop());
  handle('sharing:safe', fromChrome, (_w, on) => settings.set({ safeSharing: !!on }));
  handle('capture:stop', fromChrome, (w) => {
    const tab = M.activeTab(w);
    if (tab) M.stopCapture(tab);
  });

  // nav:go comes from the toolbar (navigates the active tab) or an internal page (navigates itself).
  ipcMain.handle('nav:go', (e, text) => {
    const tab = fromInternal(e) || M.activeTab(fromChrome(e));
    if (!tab) throw new Error('Unauthorized: nav:go');
    const url = resolveInput(text);
    if (url) M.openHere(tab, url);
  });
  handle('tab:new', fromChrome, (w) => {
    M.createTab(w, internalURL('newtab'));
  });
  handle('tab:close', fromChrome, (w, id) => M.closeTab(w, id));
  handle('tab:select', fromChrome, (w, id, mods) => M.clickTab(w, id, { toggle: !!(mods && mods.toggle), range: !!(mods && mods.range) }));
  handle('tab:menu', fromChrome, (w, id) => M.showTabMenu(w, id));
  handle('tab:preview', fromChrome, async (w, id) => {
    const tab = M.getTab(w, Number(id));
    if (!tab || sharing.veiled(w, tab)) return null;
    if (!tab.preview && tab.id === w.activeId) await stepback.keepPicture(tab);
    const { url: u, title } = pageOf(tab);
    const s = M.store.data.settings;
    if (s.tabPreview === false) return null;
    const pid = awake(tab) ? tab.wc.getOSProcessId() : 0;
    const metric = pid && s.tabPreviewMemory !== false ? app.getAppMetrics().find((m) => m.pid === pid) : null;
    return {
      id: tab.id,
      title: title || displayUrl(u) || 'New Tab',
      url: u,
      image: tab.pending ? '' : tab.preview || '',
      sleeping: !!tab.pending,
      memoryMB: metric ? Math.round((metric.memory.privateBytes || metric.memory.workingSetSize) / 1024) : null,
    };
  });
  handle('group:toggle', fromChrome, (w, groupId) => M.toggleTabGroup(w, String(groupId || '')));
  handle('group:menu', fromChrome, (w, groupId) => M.showGroupMenu(w, String(groupId || '')));
  handle('group:update', fromChrome, (w, groupId, changes) => M.updateTabGroup(w, String(groupId || ''), changes || {}));
  handle('workspace:step', fromChrome, (w, step) => (step === 1 || step === -1) && M.stepWorkspace(w, step, true));
  handle('space:blend', fromChrome, (w, step) => spaces.blend(w, step));
  handle('split:toggle', fromChrome, (w, id) => split.toggle(w, id ? Number(id) : null));
  handle('split:open', fromChrome, (w) => arrange.open(w));
  handle('split:set', fromChrome, (w, wanted, front) => split.set(w, wanted, Number(front) || null));
  handle('split:pull', fromChrome, (w, grip, at, how) => split.pull(w, grip, Number(at), String(how || '')));
  handle('split:keep', fromChrome, (w, name, wanted) => arrange.keep(w, name, wanted));
  handle('split:forget', fromChrome, (_w, id) => arrange.forget(String(id)));
  handle('split:layout', fromChrome, (w, id) => arrange.openLayout(w, String(id)));
  handle('page:translate', fromChrome, (w) => M.toggleTranslatePage(w));
  handle('page:read-aloud', fromChrome, (w) => M.toggleReadAloud(w));
  handle('page:screenshot', fromChrome, (w, mode) => M.takeScreenshot(w, String(mode || 'visible')));
  handle('page:install-app', fromChrome, (w) => M.installSiteAsApp(w));
  handle('ui:overlay', fromChrome, (w, open, bars) => {
    w.overlay = !!open;
    if (w.bare) M.showBareButtons(w, !!bars);
    if (w.overlay) w.win.contentView.addChildView(w.chromeView); // bring the toolbar view to the front
    M.layout(w);
  });
  handle('room:open', fromChrome, (w) => stepback.open(w));
  handle('room:now', fromChrome, (w) => stepback.now(w));
  handle('room:pictures', fromChrome, (w, ids) => stepback.pictures(w, sharing.veils(w) ? ids.filter((id) => { const t = M.getTab(w, id); return t && !sharing.veiled(w, t); }) : ids));
  handle('room:painted', fromChrome, (w, id) => stepback.painted(w, id));
  handle('room:quiet', fromChrome, (w) => stepback.quiet(w));
  handle('room:put-back', fromChrome, (w) => stepback.putBack(w));
  handle('room:past', fromChrome, (w, before) => (w.private || sharing.veils(w) ? null : timeline.chunk(before)));
  handle('room:past-pictures', fromChrome, (_w, ids) => timeline.images(ids));
  handle('room:bring', fromChrome, (w, ids) => timeline.bring(w, ids));
  handle('room:take-away', fromChrome, (w) => timeline.takeAway(w));
  ipcMain.on('page:pinch', (e, by) => stepback.pinch(e.sender, Number(by)));
  handle('tab:switch', fromChrome, (w, tabId) => {
    const app = sideapps.pages().find((p) => p.id === tabId);
    return app ? void sideapps.show(app) : M.switchToTab(w, tabId);
  });
  handle('tab:open-url', fromChrome, (w, text) => {
    const url = resolveInput(String(text || ''));
    if (url && !isInternalScheme(url)) M.createTab(w, url);
  });
  handle('address:menu', fromChrome, (w) => M.showAddressMenu(w));
  handle('screen:choose', fromChrome, (w, pickId, sourceId) => M.resolveScreenPick(w, pickId, sourceId ? String(sourceId) : null));
  handle('site:info', fromChrome, (w) => M.siteInfo(w));
  handle('site:set-permission', fromChrome, (w, origin, key, value) => {
    if (!M.PERM_LABELS[key] || !['allow', 'block', 'ask'].includes(value) || origin !== M.originOf(origin)) return;
    const tab = M.activeTab(w) || w;
    const perms = M.permissionStore(tab);
    const site = (perms[origin] ||= {});
    if (value === 'ask') delete site[key];
    else site[key] = value;
    if (Object.keys(site).length === 0) delete perms[origin];
    if (!w.private && !tab.burner) M.store.save();
  });
  handle('reader:article', fromInternal, (tab) => {
    const params = new URL(tab.wc.getURL()).searchParams;
    const original = params.get('url') || '';
    const article = M.readerArticles.get(Number(params.get('id')));
    return { article: article || null, url: isWeb(original) ? original : '', prefs: M.readerPrefs() };
  });
  handle('reader:prefs', fromInternal, (_tab, prefs) => {
    const next = { ...M.readerPrefs() };
    for (const [k, allowed] of Object.entries(M.READER_PREFS)) if (prefs && allowed.includes(prefs[k])) next[k] = prefs[k];
    M.store.data.settings.reader = next;
    M.store.save();
    return next;
  });
  handle('reader:exit', fromInternal, (tab) => M.exitReader(tab));
  handle('reader:toggle', fromChrome, (w) => M.toggleReader(w));
  handle('dictionary:list', fromInternal, async () => (await session.defaultSession.listWordsInSpellCheckerDictionary()).sort((a, b) => a.localeCompare(b)));
  handle('dictionary:remove', fromInternal, (_tab, word) => session.defaultSession.removeWordFromSpellCheckerDictionary(String(word || '')));
  handle('data:site-data', fromInternal, (tab) => M.siteDataList(tab.w));
  handle('data:site-data-remove', fromInternal, (tab, site) => M.removeSiteData(tab.w, String(site || '')));
  handle('data:site-data-remove-all', fromInternal, (tab) => M.removeAllSiteData(tab.w));
  handle('site:export-certificate', fromChrome, async (w) => {
    const info = M.siteInfo(w);
    const pem = info && info.certificate && info.certificate.details && info.certificate.details.pem;
    if (!pem) return;
    const { canceled, filePath } = await dialog.showSaveDialog(w.win, {
      defaultPath: path.join(app.getPath('downloads'), `${info.host.replace(/[^\w.-]/g, '_')}.pem`),
      filters: [{ name: 'Certificate (PEM)', extensions: ['pem', 'crt'] }],
    });
    if (!canceled && filePath) await fs.promises.writeFile(filePath, pem);
  });
  handle('site:clear-data', fromChrome, async (w) => {
    const tab = M.activeTab(w);
    const origin = tab && M.originOf(tab.wc.getURL());
    if (!origin) return;
    await tab.wc.session.clearStorageData({ origin });
    tab.wc.reload();
  });
  handle('tab:move', fromChrome, (w, id, besideId, behind) => M.moveTab(w, id, besideId, behind === true));
  handle('tab:tear-off', fromChrome, (w, id) => M.tearOffTab(w, id));
  handle('device:choose', fromChrome, (w, pickId, deviceId) => M.finishDeviceChooser(w, pickId, deviceId || null));
  handle('dialog:answer', fromChrome, (w, id, response, checked) => M.answerDialog(w, id, response, checked));
  handle('profile:menu', fromChrome, (w) => M.showProfileMenu(w));
  const accountList = () => ({ list: accounts.list(), colors: M.PROFILE_COLORS });
  handle('accounts:list', fromInternal, accountList);
  handle('accounts:add', fromInternal, (_tab, name) => {
    accounts.add(typeof name === 'string' ? name : '');
    return accountList();
  });
  handle('accounts:update', fromInternal, (_tab, id, changes) => {
    accounts.update(String(id), changes || {});
    return accountList();
  });
  handle('accounts:remove', fromInternal, async (tab, id) => {
    const a = accounts.get(String(id));
    if (!a) return accountList();
    const { response } = await dialog.showMessageBox(tab.w.win, {
      type: 'warning',
      message: `Delete \u201c${a.name}\u201d?`,
      detail: 'Its tabs close and it is signed out of every site on this computer.',
      buttons: ['Delete Account', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
    });
    if (response === 0) await accounts.remove(a.id);
    return accountList();
  });
  const profileList = () => ({ list: M.readProfiles(), current: M.currentProfile, colors: M.PROFILE_COLORS });
  handle('profiles:list', fromInternal, () => profileList());
  handle('profiles:add', fromInternal, (_tab, name, color) => {
    M.addProfile(name, color);
    M.sendAll();
    return profileList();
  });
  handle('profiles:update', fromInternal, (_tab, id, changes = {}) => {
    const list = M.readProfiles();
    const p = list.find((x) => x.id === id);
    if (p) {
      if (typeof changes.name === 'string' && changes.name.trim()) p.name = changes.name.trim().slice(0, 40);
      if (M.PROFILE_COLORS.includes(changes.color)) p.color = changes.color;
      M.writeProfiles(list);
      M.sendAll();
    }
    return profileList();
  });
  handle('profiles:open', fromInternal, (_tab, id) => M.openProfile(String(id)));
  handle('profiles:remove', fromInternal, async (tab, id) => {
    id = String(id);
    if (id === 'main' || id === M.currentProfile) return profileList();
    const p = M.readProfiles().find((x) => x.id === id);
    if (!p) return profileList();
    const { response } = await dialog.showMessageBox(tab.w.win, {
      type: 'warning',
      message: `Delete the profile \u201c${p.name}\u201d?`,
      detail: 'Its history, bookmarks, passwords in extensions, cookies and settings are deleted from this computer. Close its windows first.',
      buttons: ['Delete Profile', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
    });
    if (response !== 0) return profileList();
    M.writeProfiles(M.readProfiles().filter((x) => x.id !== id));
    await fs.promises.rm(M.profileDir(id), { recursive: true, force: true }).catch(() => {});
    M.sendAll();
    return profileList();
  });
  handle('media:toggle', fromChrome, (w, id) => {
    const tab = M.mediaPages().find((t) => t.id === id && t.w.private === w.private);
    if (tab) return M.toggleMedia(tab);
  });
  handle('media:volume', fromChrome, (w, id, percent) => {
    const tab = M.mediaPages().find((t) => t.id === id && t.w.private === w.private);
    if (tab) return volume.set(tab, percent);
  });

  // ---- the side panel (lib/side.js), its apps (lib/sideapps.js) and the page check (lib/pagecheck.js)
  ipcMain.on('side:pane', (e, on) => {
    const app = e.senderFrame === e.sender.mainFrame && sideapps.appOf(e.sender);
    if (app) sideapps.setPanes(app, on === true);
  });
  ipcMain.on('page:backing', (e, color) => {
    const tab = e.senderFrame === e.sender.mainFrame && M.tabOfWc(e.sender);
    if (tab && isWeb(e.senderFrame.url)) tab.view.setBackgroundColor(/^#[0-9a-f]{6}$/.test(color) ? color : '#ffffff');
  });
  ipcMain.on('page:touched', (e, info) => gate.touched(e, info && typeof info === 'object' ? info : {}));
  handle('gate:menu', fromChrome, (w) => {
    const items = gate.menu(w);
    if (items) Menu.buildFromTemplate(items).popup({ window: w.win });
  });
  handle('window:act', fromChrome, (w, what) => {
    if (what === 'minimize') w.win.minimize();
    else if (what === 'maximize') w.win[w.win.isMaximized() ? 'unmaximize' : 'maximize']();
    else if (what === 'close') w.win.close();
  });
  handle('side:apps', fromChrome, (w) => sideapps.toggle(w));
  handle('side:close', fromChrome, (w) => side.close(w));
  handle('side:width', fromChrome, (w, width, done) => side.setWidth(w, Number(width), !!done));
  handle('side:preset', fromChrome, (w, id) => side.setPreset(w, String(id)));
  handle('side:place', fromChrome, (_w, left) => side.place(!!left));
  handle('side:open-app', fromChrome, (w, id) => sideapps.open(w, String(id)));
  handle('side:picker', fromChrome, (w, on) => sideapps.picker(w, !!on));
  handle('side:add', fromChrome, (w, what) => !!sideapps.add(w, what || {}));
  handle('side:app-menu', fromChrome, (w, id) => sideapps.menu(w, String(id)));
  handle('side:move-app', fromChrome, (_w, id, to) => sideapps.move(String(id), Number(to)));
  handle('side:reload-app', fromChrome, (_w, id) => sideapps.reload(String(id)));
  handle('check:run', fromChrome, (w) => pagecheck.check(w));
  handle('check:reveal', fromChrome, (w, issue, index) => pagecheck.reveal(w, Number(issue), Number(index)));
  handle('check:copy', fromChrome, (w) => pagecheck.copy(w));
  handle('linkrules:info', fromInternal, () => linkrules.info());
  // capture-preload.js: a link to another site was clicked in a tab's own page (openPage in main.js)
  ipcMain.on('link:clicked', (e, url) => {
    const tab = M.tabOfWc(e.sender);
    if (tab && e.senderFrame === tab.wc.mainFrame) tab.linkClicked = { url: String(url), at: Date.now() };
  });
  handle('media:tools', fromChrome, (w, id) => {
    const tab = M.mediaPages().find((t) => t.id === id && t.w.private === w.private);
    if (tab && !tab.side) return video.start(tab.w, tab);
  });
  handle('media:pip', fromChrome, (w, id) => {
    const tab = id ? M.mediaPages().find((t) => t.id === id && t.w.private === w.private) : M.activeTab(w);
    if (tab) return M.togglePip(tab);
  });
  handle('tab:adopt', fromChrome, (w, id, besideId, behind) => M.adoptTab(w, Number(id), besideId, behind === true));
  handle('tab:mute', fromChrome, (w, id) => {
    const tab = M.getTab(w, id);
    if (tab) M.toggleMute(tab);
  });
  handle('nav:back', fromChrome, (w) => M.activeTab(w)?.wc.navigationHistory.goBack());
  handle('nav:forward', fromChrome, (w) => M.activeTab(w)?.wc.navigationHistory.goForward());
  handle('nav:history-menu', fromChrome, (w, dir) => {
    const tab = M.activeTab(w);
    if (!tab) return;
    const nav = tab.wc.navigationHistory;
    const entries = nav.getAllEntries();
    const current = nav.getActiveIndex();
    const indexes = [];
    if (dir === 'back') for (let i = current - 1; i >= 0 && indexes.length < 15; i--) indexes.push(i);
    else for (let i = current + 1; i < entries.length && indexes.length < 15; i++) indexes.push(i);
    if (indexes.length === 0) return;
    Menu.buildFromTemplate([
      ...indexes.map((i) => ({
        label: M.trimLabel(entries[i].title || displayUrl(entries[i].url) || entries[i].url, 60),
        click: () => nav.goToIndex(i),
      })),
      { type: 'separator' },
      { label: 'Show Full History', click: () => M.openInternalPage(w, 'history') },
      { label: 'Show Trails', click: () => M.openInternalPage(w, 'trails') },
    ]).popup({ window: w.win });
  });
  handle('zoom:reset', fromChrome, (w) => M.zoom(w, 0));
  handle('nav:home', fromChrome, (w) => M.goHome(w));
  handle('nav:open-page', fromChrome, (w, name) => {
    const page = String(name || '');
    if (M.INTERNAL.has(page)) M.openInternalPage(w, page);
  });
  // The "More" button of narrow windows: the toolbar buttons that don't fit (see ui/style.css).
  handle('toolbar:more', fromChrome, (w, tiny) => {
    if (w.app) return webapps.menu(w);
    const shown = settings.toolbarButtons();
    const nameOf = (id) => settings.TOOLBAR_BUTTONS.find((b) => b.id === id).label;
    const item = (id, action, label = nameOf(id)) => (shown[id] ? [{ label, click: () => M.runShortcutAction(action, w) }] : []);
    Menu.buildFromTemplate([
      ...(tiny ? [...item('home', 'home', 'Home'), ...item('star', 'bookmark', 'Bookmark This Page'), { label: 'Save for Later', click: () => M.runShortcutAction('save-later', w) }, ...item('downloads', 'downloads')] : []),
      ...item('reader', 'reader'),
      ...item('notes', 'notes'),
      ...item('apps', 'side-apps'),
      ...item('split', 'split-view'),
      ...item('device', 'device-mode'),
      ...item('screenshot', 'screenshot'),
      ...item('translate', 'translate'),
      ...item('readAloud', 'read-aloud'),
      ...item('bookmarks', 'bookmarks'),
      ...item('history', 'history'),
      { label: 'Extensions', click: () => M.runShortcutAction('extensions', w) },
      { label: 'Guide to Every Feature', click: () => M.runShortcutAction('guide', w) },
      { label: 'Settings', click: () => M.runShortcutAction('settings', w) },
    ]).popup({ window: w.win });
  });
  // A checkbox for a setting, in a menu.
  const settingItem = (key, label, more = {}) => ({ label, type: 'checkbox', checked: !!M.store.data.settings[key], click: () => settings.toggle(key), ...more });
  handle('toolbar:menu', fromChrome, (w) => {
    const shown = settings.toolbarButtons();
    Menu.buildFromTemplate([
      { label: 'Toolbar Buttons', enabled: false },
      ...settings.TOOLBAR_BUTTONS.map(({ id, label }) => ({ label, type: 'checkbox', checked: !!shown[id], click: () => settings.showButton(id, !shown[id]) })),
      { type: 'separator' },
      settingItem('showBookmarksBar', 'Show Bookmarks Bar'),
      settingItem('verticalTabs', 'Vertical Tabs Sidebar'),
      settingItem('compactMode', 'Compact Toolbar & Tabs'),
      settingItem('compactToolbar', 'Compact Toolbar'),
      settingItem('bookmarksBarHover', 'Show Bookmarks Bar on Hover'),
      { type: 'separator' },
      { label: 'Customize Toolbar in Settings…', click: () => M.openSettingsSection(w, 'toolbar-buttons-grid') },
    ]).popup({ window: w.win });
  });
  handle('sidebar:toggle-collapse', fromChrome, () => settings.toggle('verticalTabsCollapsed'));
  handle('tabstrip:menu', fromChrome, (w) => {
    const acc = (aid, fallback) => M.getShortcutAccelerator(aid, fallback);
    const vertical = !!M.store.data.settings.verticalTabs;
    Menu.buildFromTemplate([
      { label: 'New Tab', accelerator: acc('new-tab', 'CmdOrCtrl+T'), click: () => M.createTab(w, internalURL('newtab')) },
      { label: 'Reopen Closed Tab', accelerator: acc('reopen-tab', 'CmdOrCtrl+Shift+T'), enabled: w.closedTabs.length > 0, click: () => M.reopenClosedTab(w) },
      { label: 'Workspace', submenu: M.workspaceMenuItems(w) },
      { type: 'separator' },
      settingItem('verticalTabs', 'Vertical Tabs Sidebar'),
      ...(vertical
        ? [
            settingItem('verticalTabsCollapsed', 'Collapse Sidebar to Icons Only'),
            settingItem('verticalTabsExpandOnHover', 'Expand Collapsed Sidebar on Hover'),
            settingItem('verticalNewTabUnderTabs', 'New Tab Button Under Latest Tab'),
          ]
        : []),
      { type: 'separator' },
      { label: 'Tab & Sidebar Settings…', click: () => M.openSettingsSection(w, 'vertical-tabs') },
    ]).popup({ window: w.win });
  });
  handle('restore:accept', fromChrome, (w) => M.restorePrevious(w));
  handle('restore:dismiss', fromChrome, (w) => {
    w.restoreOffer = null;
    M.layout(w);
    M.sendTabs(w);
  });
  handle('focus:page', fromChrome, (w) => M.activeTab(w)?.wc.focus());
  handle('nav:reload', fromChrome, (w) => {
    const t = M.activeTab(w);
    if (!t) return;
    if (t.wc.isLoading()) t.wc.stop();
    else M.reloadTab(t);
  });
  handle('permission:respond', fromChrome, (w, promptId, decision) => {
    if (['allow', 'block', 'dismiss'].includes(decision)) M.resolvePrompt(w, promptId, decision);
  });
  handle('auth:respond', fromChrome, (w, authId, username, password) =>
    M.resolveAuth(w, authId, username === null ? null : String(username), password));
  handle('find:query', fromChrome, (w, text, opts) => M.findInTab(M.activeTab(w), String(text || ''), opts || {}));
  handle('find:close', fromChrome, (w) => M.closeFind(M.activeTab(w)));
  handle('downloads:open', fromChrome, (w) => M.openInternalPage(w, 'downloads'));
  handle('downloads:recent', fromChrome, (w) => M.visibleDownloads(w).slice(0, 6));
  handle('downloads:action', fromChrome, (w, id, action) => {
    const d = M.visibleDownloads(w).find((x) => x.id === id);
    if (!d) return;
    if (action === 'open' && d.state === 'completed') return shell.openPath(d.path).then(() => undefined);
    if (action === 'show') return shell.showItemInFolder(d.path);
    if (action === 'cancel') return M.liveDownloads.get(id)?.cancel();
    if (action === 'keep' || action === 'discard') return M.resolveDangerousDownload(id, action);
  });
  handle('download:warning-decide', fromChrome, (w, id, decision) => {
    if (w.downloadWarnings.includes(id) && ['keep', 'discard'].includes(decision)) M.resolveDangerousDownload(id, decision);
  });
  handle('update:install', fromChrome, () => M.restartToUpdate());
  handle('about:info', fromInternal, () => ({ version: app.getVersion(), update: updater.getState(), chromium: process.versions.chrome, electron: process.versions.electron, system: `${process.platform === 'darwin' ? 'macOS' : process.platform} ${process.getSystemVersion()} ${process.arch}` }));
  handle('about:check', fromInternal, () => updater.check());
  handle('data:changelog', fromInternal, async () => JSON.parse(await fs.promises.readFile(path.join(ROOT, 'pages', 'changelog.json'), 'utf8')));
  handle('about:install', fromInternal, () => M.restartToUpdate());
  handle('guide:state', fromInternal, (tab) => guide.state(tab.w));
  handle('guide:try', fromInternal, (tab, id) => guide.tryIt(tab.w, id));
  handle('hint:done', fromHint, (w, what) => hints.done(w, String(what)));
  handle('adblock:toggle-site', fromChrome, (w) => M.toggleSiteBlocking(w));
  handle('adblock:details', fromChrome, (w) => {
    const tab = M.activeTab(w);
    const site = tab && siteOf(tab.wc.getURL());
    if (!tab || !site) return null;
    return {
      site,
      available: M.store.data.settings.adblock,
      on: M.blockingOnFor(w, site),
      blocked: tab.blocked,
      hosts: [...tab.blockedHosts].sort((a, b) => b[1] - a[1]).slice(0, 40),
      more: Math.max(0, tab.blockedHosts.size - 40),
      hidden: hide.countFor(w, site),
      youtube: /(^|\.)youtube\.com$/.test(site) ? M.store.data.settings.youtubeAds === true : null,
    };
  });

  // one site's settings (lib/sitesettings.js); a site is a name like "example.com"
  const siteName = (v) => (typeof v === 'string' && /^[a-z0-9.-]{1,253}$/i.test(v) ? v.toLowerCase() : '');
  handle('sites:list', fromInternal, (tab) => sitesettings.list(tab.w));
  handle('sites:details', fromInternal, (tab, site) => (siteName(site) ? sitesettings.details(tab.w, siteName(site)) : null));
  handle('sites:permission', fromInternal, (tab, origin, key, value) => sitesettings.setPermission(tab.w, String(origin), String(key), String(value)));
  handle('sites:clear', fromInternal, (tab, site) => siteName(site) && sitesettings.clearData(tab.w, siteName(site)));
  handle('sites:reset', fromInternal, (tab, site) => siteName(site) && sitesettings.reset(tab.w, siteName(site)));
  handle('sites:zoom-reset', fromInternal, (tab, site) => {
    for (const s of Object.keys(M.store.data.zoom || {})) if (sitesettings.keyOf(s) === siteName(site)) delete M.store.data.zoom[s];
    M.store.save();
  });
  handle('sites:adblock-on', fromInternal, (tab, site) => {
    M.store.data.adblockAllowlist = (M.store.data.adblockAllowlist || []).filter((s) => sitesettings.keyOf(s) !== siteName(site));
    M.store.save();
  });
  handle('site:open-settings', fromChrome, (w) => {
    const tab = M.activeTab(w);
    const site = tab && sitesettings.keyOf(tab.wc.getURL());
    if (site) M.openSettingsSection(w, `site=${site}`);
  });
  handle('hide:pick', fromChrome, (w) => hide.startPicker(w));
  handle('adblock:youtube', fromChrome, (w, on) => M.blockYoutubeAds(M.activeTab(w), on === true));
  handle('hide:clear-page', fromChrome, (w) => {
    const tab = M.activeTab(w);
    const site = tab && siteOf(tab.wc.getURL());
    if (site) hide.clearSite(w, site);
  });
  handle('hide:clear', fromInternal, (tab, site) => hide.clearSite(tab.w, String(site)));
  handle('protection:set', fromInternal, (_tab, name) => protection.setLevel(String(name)));
  handle('data:downloads', fromInternal, (tab) => M.visibleDownloads(tab.w));
  const ownDownload = (tab, id) => M.visibleDownloads(tab.w).find((d) => d.id === id);
  handle('download:open', fromInternal, (tab, id) => {
    const d = ownDownload(tab, id);
    if (d && d.state === 'completed') return shell.openPath(d.path);
  });
  handle('download:show', fromInternal, (tab, id) => {
    const d = ownDownload(tab, id);
    if (d) shell.showItemInFolder(d.path);
  });
  handle('download:cancel', fromInternal, (tab, id) => ownDownload(tab, id) && M.liveDownloads.get(id)?.cancel());
  handle('download:pause', fromInternal, (tab, id) => {
    const item = ownDownload(tab, id) && M.liveDownloads.get(id);
    if (!item) return;
    if (item.isPaused()) item.resume();
    else item.pause();
  });
  handle('download:decide', fromInternal, (tab, id, decision) => {
    if (ownDownload(tab, id) && ['keep', 'discard'].includes(decision)) M.resolveDangerousDownload(id, decision);
  });
  handle('download:remove', fromInternal, (tab, id) => {
    const d = ownDownload(tab, id);
    if (!d || d.state === 'progressing' || d.state === 'dangerous') return;
    M.dropPartialDownload(d);
    M.store.data.downloads = M.store.data.downloads.filter((x) => x.id !== id);
    M.store.save();
    M.notifyDownloads(true);
  });
  handle('download:retry', fromInternal, (tab, id) => {
    const d = ownDownload(tab, id);
    if (d && ['cancelled', 'interrupted'].includes(d.state) && isWeb(d.url)) M.retryDownload(tab.w, d);
  });
  handle('download:clear', fromInternal, (tab) => {
    const keep = (d) => d.state === 'progressing' || d.state === 'dangerous' || (d.private && !tab.w.private);
    M.store.data.downloads.filter((d) => !keep(d)).forEach(M.dropPartialDownload);
    M.store.data.downloads = M.store.data.downloads.filter(keep);
    M.store.save();
    M.notifyDownloads(true);
  });

  handle('data:settings', fromInternal, () => ({
    ...M.store.data.settings,
    protectionLevel: protection.level(),
    toolbarButtons: settings.toolbarButtons(),
    toolbarButtonDefs: settings.TOOLBAR_BUTTONS.map(({ id, label, on }) => ({ id, label, defaultOn: on })),
    shortcutGroups: M.SHORTCUT_GROUPS,
    accentColors: settings.ACCENT_COLORS.map((id) => ({ id, hex: M.GROUP_COLORS[id] })),
    adblockAllowlist: M.store.data.adblockAllowlist,
    searchEngines: allEngines().map((e) => ({ id: e.id, name: e.name, keyword: e.keyword, url: e.url, custom: !!e.custom })),
    searchEngineName: searchEngine().name,
    thirdPartyCookiesBlockedNow: M.thirdPartyCookiesBlocked,
    crashReportsNow: M.crashReportsOn,
    forceDarkNow: M.forceDarkPages,
    applePasswordsHere: applepass.supported,
    applePasswordsOn: applepass.offered(),
    crashReportsAvailable: !!M.SENTRY_DSN,
    startupMode: M.startupMode(),
    downloadDirShown: M.downloadDir(),
    systemLanguages: app.getPreferredSystemLanguages(),
    uiLanguages: Object.entries(M.UI_LANGUAGES).map(([id, name]) => ({ id, name })),
    uiLanguageNow: M.uiLang,
  }));
  handle('shortcuts:recording', fromInternal, (tab, active) => {
    shortcutsMod.shortcutRecordingWc = active && tab && !tab.wc.isDestroyed() ? tab.wc : null;
    M.buildMenu();
  });
  handle('protocol:remove', fromInternal, (_tab, scheme) => {
    if (M.store.data.settings.protocolHandlers) {
      delete M.store.data.settings.protocolHandlers[String(scheme || '')];
      M.store.save();
    }
    return M.store.data.settings.protocolHandlers || {};
  });
  handle('apps:remove', fromInternal, (_tab, id) => {
    webapps.uninstall(String(id));
    return webapps.list();
  });
  handle('apps:open', fromInternal, (_tab, id) => void webapps.open(String(id)));
  handle('apps:background', fromInternal, (_tab, id, on) => {
    webapps.setBackground(String(id), on === true);
    return webapps.list();
  });
  handle('downloads:choose-folder', fromInternal, async (tab) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(tab.w.win, {
      defaultPath: M.downloadDir(),
      properties: ['openDirectory', 'createDirectory'],
    });
    if (canceled || !filePaths[0]) return null;
    M.store.data.settings.downloadDir = filePaths[0];
    M.store.save();
    return filePaths[0];
  });
  handle('data:history-remove', fromInternal, (_tab, url) => forgetPage(url));
  handle('data:settings-set', fromInternal, (_tab, key, value) => {
    if (settings.valid(key, value)) settings.set({ [key]: value });
  });
  handle('data:engine-add', fromInternal, (_tab, name, keyword, url) => {
    if (!validCustomEngine(name, keyword, url)) return 'invalid';
    if (allEngines().some((e) => e.keyword && e.keyword.toLowerCase() === keyword.toLowerCase())) return 'keyword-taken';
    const list = (M.store.data.settings.customEngines ||= []);
    if (list.length >= 30) return 'too-many';
    list.push({ name: name.trim(), keyword, url });
    M.store.save();
    M.sendAll();
    return 'ok';
  });
  handle('data:engine-remove', fromInternal, (_tab, keyword) => {
    const list = M.store.data.settings.customEngines || [];
    M.store.data.settings.customEngines = list.filter((c) => c.keyword !== keyword);
    if (M.store.data.settings.searchEngine === `custom:${keyword}`) M.store.data.settings.searchEngine = 'duckduckgo';
    M.store.save();
    M.sendAll();
  });
  handle('data:adblock-allow-remove', fromInternal, (_tab, site) => {
    M.store.data.adblockAllowlist = M.store.data.adblockAllowlist.filter((s) => s !== site);
    M.store.save();
    M.sendAll();
  });

  handle('data:permissions', fromInternal, (tab) => M.permissionStore(tab.w));
  handle('data:permission-set', fromInternal, (tab, origin, key, value) => {
    const clean = M.originOf(String(origin || '').includes('://') ? origin : `https://${origin}`);
    if (!clean || !M.PERM_LABELS[key] || !['allow', 'block', 'ask'].includes(value)) return null;
    const perms = M.permissionStore(tab.w);
    const site = (perms[clean] ||= {});
    if (value === 'ask') delete site[key];
    else site[key] = value;
    if (Object.keys(site).length === 0) delete perms[clean];
    if (!tab.w.private) M.store.save();
    return clean;
  });
  handle('data:permission-defaults', fromInternal, () => ({
    keys: M.PERMISSION_DEFAULT_KEYS.map((key) => ({ key, name: M.PERMISSION_NAMES[key], value: M.permissionDefault(key) })),
    names: M.PERMISSION_NAMES,
  }));
  handle('data:permission-default-set', fromInternal, (_tab, key, value) => {
    if (!M.PERMISSION_DEFAULT_KEYS.includes(key) || !['ask', 'block'].includes(value)) return;
    if (value === 'ask') delete M.store.data.settings.permissionDefaults[key];
    else M.store.data.settings.permissionDefaults[key] = value;
    M.store.save();
  });
  handle('startup:current-pages', fromInternal, (tab) =>
    tab.w.tabs.map((t) => t.wc.getURL()).filter((u) => isWeb(u)),
  );
  handle('settings:reset', fromInternal, () => settings.reset());
  handle('data:top-sites', fromInternal, (tab) => (untraced(tab) ? null : M.topSites())); // private windows don't show history
  handle('newtab:stats', fromInternal, () => (M.store.data.settings.privacyStats ? M.store.data.stats || { blocked: 0, since: Date.now() } : null));
  handle('newtab:background', fromInternal, (tab) => spaces.imageFor(tab));
  handle('space:get', fromInternal, (tab) => spaces.forPage(tab));
  handle('space:set', fromInternal, (tab, look) => !tab.w.private && spaces.setLook(spaces.nameIn(tab.w), look));
  handle('space:rename', fromInternal, (tab, name) => !tab.w.private && spaces.rename(spaces.nameIn(tab.w), name));
  handle('space:choose-image', fromInternal, (tab) => !tab.w.private && spaces.chooseImage(tab.w));
  handle('data:hide-tile', fromInternal, (_tab, site) => {
    if (!M.store.data.settings.hiddenTiles.includes(site)) M.store.data.settings.hiddenTiles.push(String(site));
    M.store.save();
  });
  handle('app:relaunch', fromInternal, () => {
    app.relaunch();
    app.quit();
  });
  handle('data:permission-reset', fromInternal, (tab, origin) => {
    delete M.permissionStore(tab.w)[origin];
    if (!tab.w.private) M.store.save();
  });

  handle('default:status', fromInternal, async () => ({ supported: app.isPackaged, isDefault: await defaultBrowser.isDefault(app) }));
  handle('default:set', fromInternal, () => {
    if (!app.isPackaged) return false;
    // Windows 10+ only lets the user change the default browser in Settings.
    if (process.platform === 'win32') return shell.openExternal('ms-settings:defaultapps').then(() => false);
    return app.setAsDefaultProtocolClient('http') && app.setAsDefaultProtocolClient('https');
  });
  handle('data:clear-browsing', fromInternal, (tab, opts) => M.clearBrowsingData(tab.w, opts || {}));
  handle('data:history', fromInternal, (_tab, opts = {}) =>
    historyDb.list({ query: String(opts.query || ''), before: Number(opts.before) || Number.MAX_SAFE_INTEGER, limit: Math.min(Number(opts.limit) || 300, 1000) }),
  );
  handle('pieces:cut', fromPage, (tab, spec, rect) => pieces.cut(tab, spec, rect || {}));
  handle('pieces:keep', fromPage, (tab, id, where, rect) => pieces.keep(tab, String(id), where, rect));
  handle('pieces:list', fromInternal, (tab) => (tab.w.private ? [] : pieces.all()));
  handle('pieces:watch', (e) => M.tabOfWc(e.sender), (tab, on) => pieces.watch(tab, !!on && !!internalName(tab.wc.getURL()))); // (the new tab page says goodbye when the next page is already there)
  handle('pieces:float', fromInternal, (_tab, id) => pieces.float(String(id)));
  handle('pieces:unfloat', fromInternal, (_tab, id) => pieces.close(String(id)));
  handle('pieces:remove', fromInternal, (_tab, id) => pieces.drop(String(id)));
  handle('pieces:undo', fromInternal, () => pieces.undo());
  handle('pieces:move', fromInternal, (_tab, id, before) => pieces.move(String(id), String(before || '')));
  handle('trails:get', fromInternal, (_tab, before) => trails.get(before));
  handle('trails:pictures', fromInternal, (_tab, pages) => trails.pictures(pages));
  handle('trails:open', fromInternal, (tab, what) => trails.open(tab, what || {}));
  handle('trails:forget', fromInternal, (_tab, urls) => trails.forget(urls));
  handle('data:tasks', fromInternal, () => M.taskList());
  handle('tasks:end', fromInternal, (_tab, pid) => {
    const target = M.allTabs().find((t) => !t.wc.isDestroyed() && t.wc.getOSProcessId() === pid);
    if (target) target.wc.forcefullyCrashRenderer(); // the tab shows "This page crashed" with Reload
  });
  handle('danger:allow', fromInternal, (tab, url) => {
    if (!/^https?:\/\//i.test(url) || !badware.check(url)) return;
    M.dangerExceptions.add(new URL(url).host);
    tab.wc.loadURL(url).catch(() => {});
  });
  handle('https:allow', fromInternal, (tab, url) => {
    if (!/^http:\/\//i.test(url)) return;
    M.httpsExceptions.add(new URL(url).host);
    tab.wc.loadURL(url).catch(() => {});
  });
  handle('data:licenses', fromInternal, async () => JSON.parse(await fs.promises.readFile(path.join(ROOT, 'gen', 'licenses.json'), 'utf8')));
  handle('data:history-remove-site', fromInternal, (_tab, site) => M.forgetHistory({ op: 'site', site: String(site) }));
  handle('data:history-clear', fromInternal, async (tab) => {
    const synced = sync.status().on && sync.status().types.history;
    const { response } = await dialog.showMessageBox(tab.w.win, {
      type: 'warning',
      message: 'Clear your whole history?',
      detail: `Every page you visited is removed${synced ? ' here and on your synced devices' : ''}, not only the ones shown. This can’t be undone.`,
      buttons: ['Clear History', 'Cancel'],
      defaultId: 1,
      cancelId: 1,
    });
    if (response !== 0) return false;
    M.forgetHistory({ op: 'all' });
    return true;
  });
  handle('data:site-icons', fromInternal, (tab, sites) =>
    Object.fromEntries((Array.isArray(sites) ? sites : []).slice(0, 1000).map((s) => [String(s), historyDb.siteIcon(String(s))]).filter(([, icon]) => icon)),
  );
  handle('remote:status', fromInternal, () => remote.status());
  handle('remote:pointer', fromInternal, () => pointer.state());
  handle('remote:pointer-set', fromInternal, async (tab, on) => {
    if (on === true) await pointer.turnOn(tab.w.win);
    else settings.set({ remotePointer: false });
    return pointer.state();
  });
  handle('remote:pointer-permission', fromInternal, () => void pointer.openPermission());
  // the notes panel, or browser://notes in a tab of a normal window
  const fromNotes = (e) => {
    const panel = M.windows.find((w) => w.notesView && w.notesView.webContents === e.sender);
    if (panel) return e.senderFrame === e.sender.mainFrame ? panel : null;
    const tab = fromInternal(e);
    return tab && !tab.w.private && internalName(e.senderFrame.url) === 'notes' ? tab.w : null;
  };
  const fromShelf = (e) => M.windows.find((w) => w.shelf && w.shelf.view.webContents === e.sender && e.senderFrame === e.sender.mainFrame) || null;
  handle('burner:drawn', fromChrome, (w) => burner.drawn(w));
  handle('shelf:toggle', fromChrome, (w, brief) => shelf.toggle(w, !!brief));
  handle('shelf:list', fromShelf, () => shelf.list());
  handle('shelf:drop', fromShelf, (w, what) => shelf.drop(w, what));
  handle('shelf:take', fromShelf, (w, ids) => shelf.take(w, Array.isArray(ids) ? ids : []));
  handle('shelf:remove', fromShelf, (_w, ids) => shelf.remove(Array.isArray(ids) ? ids : []));
  handle('shelf:back', fromShelf, () => shelf.putBack());
  handle('shelf:open', fromShelf, (w, id) => shelf.open(w, id));
  handle('shelf:copy', fromShelf, (_w, id) => shelf.copy(id));
  handle('shelf:height', fromShelf, (w, px) => shelf.height(w, Number(px)));
  handle('shelf:over', fromShelf, (w) => shelf.show(w, 'open', true));
  handle('shelf:away', fromShelf, (w, focus) => shelf.leave(w, !!focus));
  ipcMain.on('page:drag', (e, on) => shelf.dragging(e.sender, !!on));
  handle('notes:list', fromNotes, () => notes.list());
  handle('notes:read', fromNotes, (_w, file) => notes.read(file));
  handle('notes:write', fromNotes, (_w, file, text, before) => notes.write(file, text, String(before)));
  handle('notes:create', fromNotes, (_w, title) => notes.create(title));
  handle('notes:rename', fromNotes, (_w, file, title) => notes.rename(file, title));
  handle('notes:trash', fromNotes, (_w, file) => notes.trash(file));
  handle('notes:opened', fromNotes, (w, file) => void (w.notesFile = String(file || '')));
  handle('notes:current', fromNotes, (w) => w.notesFile || '');
  handle('notes:link', fromNotes, (w, url) => void (isWeb(url) && M.createTab(w, url)));
  handle('notes:close', fromNotes, (w) => void (w.notesView && M.toggleNotes(w)));
  handle('notes:folder', fromNotes, async () => {
    await fs.promises.mkdir(notes.folder(), { recursive: true });
    shell.openPath(notes.folder());
  });
  handle('notes:sync', fromNotes, async (_w, file, choose) => void (await notes.syncNote(file, ['mine', 'theirs'].includes(choose) ? choose : undefined)));
  handle('notes:unlink', fromNotes, (_w, file) => satchel.unlink(String(file)));
  handle('notes:to-satchel', fromNotes, async (_w, file, project) => {
    await notes.link(file, String(project));
    return satchel.linkOf(file);
  });
  handle('todo:list', fromNotes, () => todo.list());
  handle('todo:parse', fromNotes, (_w, said) => todo.parse(String(said).slice(0, 500)));
  handle('todo:add', fromNotes, (_w, said) => void todo.add(String(said)));
  handle('todo:update', fromNotes, (_w, id, changes) => todo.update(String(id), changes || {}));
  handle('todo:remove', fromNotes, (_w, id) => todo.remove(String(id)));
  // which half of the panel is open, remembered for the window
  handle('todo:tab', fromNotes, (w, tab) => (['notes', 'marks', 'tasks'].includes(tab) ? (w.notesTab = tab) : w.notesTab || 'notes'));
  // highlights (pages/marks-panel.js)
  handle('marks:list', fromNotes, () => marks.list());
  handle('marks:picture', fromNotes, (_w, id) => marks.picture(String(id)));
  handle('marks:open', fromNotes, (w, id) => marks.open(w, String(id)));
  handle('marks:remove', fromNotes, (_w, id) => marks.drop(String(id)));
  handle('marks:undo', fromNotes, () => marks.undo());
  handle('marks:to-note', fromNotes, (w, page) => marks.toNote(w, String(page)));
  handle('marks:pen', fromNotes, (w) => marks.start(w));
  // the new tab's "Today"
  const fromNewTab = (e) => {
    const tab = fromInternal(e);
    return tab && !tab.w.private && internalName(e.senderFrame.url) === 'newtab' ? tab : null;
  };
  handle('today:get', fromInternal, (tab) => today.get(tab.w));
  // the box on the new tab suggests like the address bar (private windows too)
  const fromNewTabAny = (e) => {
    const tab = fromInternal(e);
    return tab && internalName(e.senderFrame.url) === 'newtab' ? tab : null;
  };
  handle('today:weather', fromNewTab, () => today.weather());
  handle('today:places', fromNewTab, (_tab, text) => today.places(text));
  handle('today:done', fromNewTab, (_tab, id, done) => todo.update(String(id), { done: !!done }));
  handle('today:add', fromNewTab, (_tab, said) => void todo.add(String(said)));
  handle('today:tasks', fromNewTab, (tab) => todo.showPanel(tab.w));
  handle('today:note', fromNewTab, (tab, file) => today.openNote(tab.w, file));
  handle('notes:tabs', fromNotes, (w) => w.tabs.map((t) => ({ title: t.wc.isDestroyed() ? '' : t.wc.getTitle(), url: t.wc.isDestroyed() ? '' : t.wc.getURL(), active: t.id === w.activeId })).filter((t) => isWeb(t.url)));
  const focusChange = (fn) => async (_tab, ...args) => {
    await fn(...args);
    return focus.state();
  };
  handle('focus:state', fromInternal, () => focus.state());
  handle('focus:why', fromInternal, (_tab, url) => focus.why(String(url)));
  handle('focus:start', fromInternal, focusChange((minutes) => focus.start(minutes)));
  handle('focus:end', fromInternal, focusChange(() => focus.end(true)));
  handle('focus:forget', fromInternal, focusChange(() => focus.forget()));
  handle('focus:sites', fromInternal, focusChange((list) => {
    const clean = [...new Set((Array.isArray(list) ? list : []).map(focus.cleanSite).filter(Boolean))].slice(0, 200);
    // while it runs, sites can be added but not taken off
    M.store.data.settings.focusSites = focus.state().until ? [...new Set([...focus.state().sites, ...clean])] : clean;
    M.store.save();
  }));
  // spaces others see too: the panel behind the faces, the invitation, and what a page tells
  const fromJoin = (e) => { const tab = fromInternal(e); return tab && internalName(e.senderFrame.url) === 'join' ? tab : null; };
  handle('shared:details', fromChrome, (w) => shared.details(w));
  handle('shared:start', fromChrome, (w, options) => shared.start(w, { name: String((options && options.name) || ''), take: !!(options && options.take) }));
  handle('shared:me', fromChrome, (_w, me) => shared.setMe(me || {}));
  handle('shared:act', fromChrome, (w, what, arg) => shared.act(w, String(what), arg));
  handle('join:peek', fromJoin, (tab, code) => (tab.w.private ? { state: 'private' } : shared.peek(String(code))));
  handle('join:come', fromJoin, (tab, code, me) => shared.join(tab, String(code), me || {}));
  ipcMain.on('shared:point', (e, p) => { const tab = fromPage(e); if (tab) shared.pointed(tab, p); });
  ipcMain.on('shared:answer', (e, what) => { const tab = fromPage(e); if (tab) shared.answered(tab, String(what)); });

  // routines and recordings: their page, the toolbar's button, and the recorder at work in a page
  const fromRoutines = (e) => { const tab = fromInternal(e); return tab && !tab.w.private && internalName(e.senderFrame.url) === 'routines' ? tab : null; };
  handle('routines:get', fromRoutines, (tab) => {
    const icon = (url) => historyDb.siteIcon(siteOf(url)) || '';
    const { live } = routines;
    const tabs = tab.w.tabs.filter((t) => !t.burner && t !== tab).map((t) => pageOf(t)).filter((p) => isWeb(p.url)).map((p) => ({ url: p.url, name: p.title || siteOf(p.url) }));
    const known = [...bookmarks.all().slice(0, 600).map((b) => ({ name: b.title, url: b.url })), ...M.topSites().slice(0, 40).map((s) => ({ name: s.title, url: s.url }))].filter((k) => k.name && k.name.length < 50 && isWeb(k.url));
    return {
      routines: routines.list().map((r) => ({ ...r, pages: r.pages.map((p) => ({ ...p, icon: icon(p.url) })), until: live()[r.id] ? live()[r.id].until : 0 })),
      replays: replay.list().map(replay.summary), spaces: (tab.w.workspaces || []).filter((s) => s !== 'Default'), known, tabs, key: M.getShortcutAccelerator('record-task', 'Ctrl+Alt+R') || '',
    };
  });
  handle('routines:save', fromRoutines, (_tab, r) => routines.save(r));
  handle('routines:remove', fromRoutines, (_tab, id) => routines.remove(String(id)));
  handle('routines:turn', fromRoutines, (_tab, id, on) => routines.turn(String(id), !!on));
  handle('routines:run', fromRoutines, (_tab, id) => void routines.run(String(id), { byHand: true }));
  handle('routines:end', fromRoutines, (_tab, id) => routines.end(String(id)));
  handle('routine:menu', fromChrome, (w) => routines.menu(w));
  handle('replay:play', fromRoutines, (tab, id) => void replay.play(String(id), { w: tab.w }));
  handle('replay:update', fromRoutines, (_tab, id, changes) => replay.update(String(id), changes || {}));
  handle('replay:remove', fromRoutines, (_tab, id) => replay.remove(String(id)));
  handle('replay:stop', fromChrome, (w) => void (replay.recording(w) ? replay.record(w) : replay.stop()));
  ipcMain.on('replay:step', (e, step, again) => { const tab = fromPage(e); if (tab) replay.heard(tab, step, !!again); });
  ipcMain.on('replay:undo', (e) => { const tab = fromPage(e); if (tab) replay.undo(tab); });
  ipcMain.on('replay:over', (e, keep) => { const tab = fromPage(e); if (tab && replay.recording(tab.w)) replay.finish(!!keep); });
  ipcMain.on('replay:named', (e, id, name, then) => { const tab = fromPage(e); if (tab) replay.named(tab, String(id), name, String(then)); });
  ipcMain.on('replay:told', (e, what) => { const tab = fromPage(e); if (tab) replay.told(tab, String(what)); });
  const fromLauncher = (e) => (launcher.isOurs(e.sender) && e.senderFrame === e.sender.mainFrame ? true : null);
  handle('launcher:hide', fromLauncher, () => launcher.hide());
  handle('launcher:through', fromLauncher, (_ok, on) => launcher.through(!!on));

  // the one search box (lib/search.js), wherever it is: the toolbar, a new tab page, the launcher
  const fromBox = (e) => {
    const w = fromChrome(e);
    if (w) return { w, tab: M.activeTab(w) };
    const tab = fromNewTabAny(e);
    return tab ? { w: tab.w, tab } : fromLauncher(e) && { w: search.NOBODY, tab: null };
  };
  handle('box:find', fromBox, ({ w }, text, o = {}) => search.find(w, text, { first: o.first === 'best' ? 'best' : 'words', complete: o.complete === true, only: o.only === 'tab' ? 'tab' : '' }));
  handle('box:more', fromChrome, (w, text) => M.searchSuggestions(w, String(text || ''))); // (the address bar only)
  handle('box:run', fromBox, ({ w, tab }, row, how) => void (w === search.NOBODY ? launcher.run(row) : search.run(w, tab, row, how === 'tab' ? 'tab' : '')));
  handle('box:task', fromBox, ({ w }, text) => search.addTask(w, text));
  handle('box:peek', fromBox, ({ w }, kind, id) => search.peek(w, String(kind), id));
  handle('box:forget', fromBox, (_at, url) => M.forgetHistory({ op: 'url', url: String(url) }));
  handle('notes:toggle', fromChrome, (w) => M.toggleNotes(w));
  handle('satchel:projects', fromNotes, () => satchel.projects());
  handle('satchel:pages', fromNotes, (_w, project) => satchel.pages(String(project)));
  handle('satchel:open', fromNotes, (_w, project, title) => notes.openPage(String(project), String(title)));
  handle('satchel:state', (e) => fromNotes(e) || fromInternal(e), () => satchel.state());
  // Settings
  handle('satchel:connect', fromInternal, async (_tab, address, key) => {
    try {
      await satchel.connect(String(address), String(key));
      return '';
    } catch (err) {
      return err.message;
    }
  });
  handle('satchel:pair', fromInternal, (tab, address) => {
    try {
      return { code: satchel.pair(tab.w, String(address)) };
    } catch (err) {
      return { error: err.message };
    }
  });
  handle('satchel:pair-cancel', fromInternal, () => satchel.cancelPairing());
  handle('satchel:disconnect', fromInternal, () => satchel.disconnect());
  handle('notes:folder-info', fromInternal, () => notes.folder());
  handle('notes:folder-choose', fromInternal, async (tab) => {
    const { canceled, filePaths } = await dialog.showOpenDialog(tab.w.win, { title: 'Where should notes be kept?', properties: ['openDirectory', 'createDirectory'], defaultPath: notes.folder() });
    if (!canceled && filePaths[0]) {
      M.store.data.settings.notesFolder = filePaths[0];
      M.store.save();
      M.windows.forEach((w) => (w.notesFile = ''));
      notes.watch();
      for (const w of M.windows) if (w.notesView) w.notesView.webContents.reload();
    }
    return notes.folder();
  });
  const onPdf = (e) => {
    const tab = fromInternal(e);
    return tab && internalName(e.senderFrame.url) === 'pdf' ? tab : null;
  };
  handle('pdf:load', onPdf, (tab) => pdf.load(tab));
  handle('pdf:save', onPdf, (tab, data) => pdf.save(tab, data));
  handle('pdf:open', fromChrome, (w) => pdf.open(w));
  handle('remote:available', fromInternal, () => remote.available());
  handle('remote:pair', fromInternal, () => remote.startPairing());
  handle('remote:pair-stop', fromInternal, () => remote.stopPairing());
  handle('remote:remove', fromInternal, (_tab, id) => remote.removePhone(String(id)));
  handle('agent:connection', fromInternal, () => agent.connection());
  handle('agent:reset-token', fromInternal, () => {
    agent.resetToken();
    return agent.connection();
  });
  handle('sync:status', fromInternal, () => sync.status());
  handle('sync:start', fromInternal, async (_tab, opts) =>
    sync.start({ server: String((opts && opts.server) || ''), code: opts && opts.code ? String(opts.code) : '', deviceName: opts && opts.deviceName ? String(opts.deviceName) : '' }),
  );
  handle('sync:stop', fromInternal, async (_tab, erase) => {
    if (erase) {
      const { response } = await dialog.showMessageBox({
        type: 'warning',
        message: 'Delete your synced data from the server?',
        detail: 'Sync stops on all your devices. What is on each device stays there.',
        buttons: ['Delete', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
      });
      if (response !== 0) return { cancelled: true };
    }
    return sync.stop({ erase: !!erase });
  });
  handle('sync:code', fromInternal, () => sync.code());
  handle('sync:code-qr', fromInternal, () => {
    const code = sync.code();
    return code ? qr.svg(code) : '';
  });
  handle('sync:set-types', fromInternal, (_tab, types) => sync.setTypes(types && typeof types === 'object' ? types : {}));
  handle('sync:device-name', fromInternal, (_tab, name) => sync.setDeviceName(String(name || '')));
  handle('sync:now', fromInternal, () => sync.round());
  handle('sync:other-tabs', fromInternal, () => sync.otherTabs());
  handle('sync:other-extensions', fromInternal, () => {
    const mine = new Set(M.extensionList().map((e) => e.id));
    return sync.otherExtensions().filter((e) => !mine.has(e.id));
  });
  handle('ext:list', fromInternal, () => M.extensionList());
  handle('ext:remove', fromInternal, async (_tab, id) => {
    id = String(id);
    const disabled = (M.store.data.settings.disabledExtensions || []).find((d) => d.id === id);
    if (disabled && !session.defaultSession.extensions.getExtension(id)) {
      await session.defaultSession.extensions.loadExtension(disabled.path).catch(() => {}); // the uninstaller expects it loaded
    }
    await uninstallExtension(id, { session: session.defaultSession }).catch(() => {});
    M.store.data.settings.disabledExtensions = (M.store.data.settings.disabledExtensions || []).filter((d) => d.id !== id);
    M.store.data.settings.pinnedActions = (M.store.data.settings.pinnedActions || []).filter((x) => x !== id);
    M.store.save();
    M.sendAll();
    return M.extensionList();
  });
  handle('ext:set-enabled', fromInternal, async (_tab, id, enabled) => {
    await M.setExtensionEnabled(String(id), !!enabled);
    return M.extensionList();
  });
  const pinExtension = (id, on) => {
    const list = (M.store.data.settings.pinnedActions || []).filter((x) => x !== id);
    if (on && /^[a-p]{32}$/.test(id)) list.push(id);
    M.store.data.settings.pinnedActions = list;
    M.store.save();
    M.sendAll();
  };
  handle('ext:set-pinned', fromInternal, (_tab, id, on) => {
    pinExtension(String(id), on === true);
    return M.extensionList();
  });
  // The toolbar's Extensions button: each one that's on, to use, pin or manage
  handle('ext:panel', fromChrome, () => M.extensionList().filter((e) => e.enabled).map(({ id, name, hasAction, pinned }) => ({ id, name, hasAction, pinned })));
  handle('ext:pin', fromChrome, (_w, id, on) => pinExtension(String(id), on === true));
  handle('ext:go', fromChrome, (w, what) => {
    if (what === 'manage') M.openInternalPage(w, 'extensions');
    else if (what === 'store') M.createTab(w, 'https://chromewebstore.google.com/');
  });
  // Click or right-click on one there: what its own button would do, under the Extensions button
  handle('ext:use', fromChrome, (w, id, rect, more) => {
    const tab = M.activeTab(w);
    if (!tab || w.private || !M.extensions) return;
    const n = (v) => Math.round(Number(v)) || 0;
    M.extensions.api.browserAction[more === true ? 'activateContextMenu' : 'activateClick']({
      extensionId: String(id), tabId: tab.wc.id, alignment: 'bottom left',
      anchorRect: { x: n(rect && rect.x), y: n(rect && rect.y), width: n(rect && rect.width), height: n(rect && rect.height) },
    });
  });
  handle('ext:store', fromInternal, (tab) => M.createTab(tab.w, 'https://chromewebstore.google.com/') && undefined);
  handle('data:bookmarks', fromInternal, () =>
    (bookmarks.all().map(bookmarks.summary)).map((b) => (b.url && !b.icon ? { ...b, icon: historyDb.siteIcon(siteOf(b.url)) } : b)),
  );

  // Bookmark editing is shared by the toolbar (star popup, bar) and the bookmark manager page.
  const fromToolbarOrPage = (e) => fromChrome(e) || fromInternal(e)?.w || null;
  handle('bm:tree', fromInternal, () => bookmarks.tree());
  handle('bm:update', fromToolbarOrPage, (_w, id, changes = {}) => {
    const f = bookmarks.find(String(id));
    if (!f) return;
    bookmarks.update(f.node.id, { title: changes.title, url: changes.url });
    if (changes.parentId && f.parent && changes.parentId !== f.parent.id) bookmarks.move(f.node.id, String(changes.parentId));
  });
  handle('bm:move', fromToolbarOrPage, (_w, id, parentId, index) => bookmarks.move(String(id), String(parentId), index));
  handle('bm:remove', fromToolbarOrPage, (_w, id) => bookmarks.remove(String(id)));
  handle('bm:add-folder', fromInternal, (_tab, title, parentId) => bookmarks.addFolder(String(title || ''), String(parentId || 'bar')).id);
  handle('bm:import-sources', fromInternal, () => M.importSources().map((c) => c.name));
  // import from another browser (lib/importer.js)
  handle('import:sources', fromInternal, () => importer.listSources());
  handle('import:run', fromInternal, (_tab, id, what) =>
    importer.runImport(String(id), { bookmarks: !!(what && what.bookmarks), history: !!(what && what.history), cookies: !!(what && what.cookies) }),
  );
  handle('import:full-disk-access', fromInternal, () => importer.openFullDiskAccess());
  handle('import:icon', fromInternal, (_tab, name) => importer.browserIcon(String(name)));
  handle('welcome:do', fromInternal, (tab, what, value) => internalName(tab.wc.getURL()) === 'welcome' && welcome.act(tab, String(what), value));
  handle('bm:import', fromInternal, (tab, source) => M.importBookmarks(tab.w, String(source)));
  handle('data:export-all', fromInternal, (tab) => M.exportAllData(tab.w));
  handle('data:restore', fromInternal, (tab) => require('./backup').restore(tab.w));
  handle('history:import', fromInternal, (_tab, source) => M.importHistory(String(source)));
  handle('bm:export', fromInternal, (tab) => M.exportBookmarks(tab.w));
  handle('bm:star', fromChrome, (w) => M.starPage(w));
  // device mode (lib/devices.js); tabId is the tab whose device bar was used (split view has two)
  handle('device:list', fromChrome, () => devices.deviceList());
  handle('device:toggle', fromChrome, (w) => devices.toggleDeviceMode(w));
  handle('device:set', fromChrome, (w, tabId, spec) => {
    const tab = M.getTab(w, Number(tabId)) || M.activeTab(w);
    if (spec === null) return devices.clearDevice(tab);
    if (!spec || typeof spec !== 'object') return;
    // side by side: { add: true }, { mirror: i, remove: true } or { mirror: i, id }, { sync: bool }
    if (spec.add === true) return devices.addMirror(tab, { id: typeof spec.id === 'string' ? spec.id : undefined });
    if (Number.isInteger(spec.mirror)) return devices.setMirror(tab, spec.mirror, spec.remove === true ? null : { id: typeof spec.id === 'string' ? spec.id : undefined, width: spec.width, height: spec.height, rotate: spec.rotate === true });
    if (typeof spec.sync === 'boolean') return devices.setDeviceSync(tab, spec.sync);
    return devices.setDevice(tab, { id: typeof spec.id === 'string' ? spec.id : undefined, width: spec.width, height: spec.height, rotate: spec.rotate === true });
  });
  handle('later:toggle', fromChrome, (w) => later.toggle(w));
  handle('later:list', fromChrome, () => later.summary());
  handle('later:open', fromChrome, (w, id, where) => later.open(w, String(id), where));
  handle('later:remove', fromChrome, (_w, id) => later.remove(String(id)));
  handle('later:paper', fromChrome, (w) => M.openInternalPage(w, 'paper'));
  // the paper (pages/paper.js), and its corner on the new tab page
  const fromPaper = (e) => { const tab = fromInternal(e); return tab && !tab.w.private ? tab : null; };
  handle('paper:get', fromPaper, () => later.paper());
  handle('paper:fill', fromPaper, () => later.fill());
  handle('paper:seen', fromPaper, () => later.seen());
  handle('paper:waiting', fromPaper, () => later.waiting());
  handle('paper:story', fromPaper, (_tab, id) => later.story(String(id)));
  handle('paper:picture', fromPaper, (_tab, id, n) => later.pictureOf(String(id), n));
  handle('paper:read', fromPaper, (_tab, id, read) => later.markRead(String(id), !!read));
  handle('paper:remove', fromPaper, (_tab, id) => void later.remove(String(id)));
  handle('paper:open', fromPaper, (tab, url) => void (isWeb(url) && M.createTab(tab.w, url, { after: tab })));
  handle('bm:open', fromChrome, (w, id, where) => {
    const f = bookmarks.find(String(id));
    if (f && f.node.type === 'bookmark') M.openBookmarkUrl(w, f.node.url, where);
  });
  handle('bm:folder-menu', fromChrome, (w, id) => {
    const f = bookmarks.find(String(id));
    if (f && f.node.type === 'folder') return new Promise((resolve) => Menu.buildFromTemplate(M.folderMenuTemplate(w, f.node)).popup({ window: w.win, callback: resolve })).then(() => true); // when it closes
  });
  handle('bm:overflow-menu', fromChrome, (w, ids, rect) => {
    if (!M.liveWindow(w) || !Array.isArray(ids) || ids.length === 0) return;
    const template = ids
      .map((id) => {
        const f = bookmarks.find(String(id));
        if (!f) return null;
        const n = f.node;
        if (n.type === 'folder') {
          return {
            label: M.trimLabel(n.title, 50),
            submenu: M.folderMenuTemplate(w, n),
          };
        }
        return {
          label: M.trimLabel(n.title || n.url, 50),
          click: () => M.openBookmarkUrl(w, n.url, 'current'),
        };
      })
      .filter(Boolean);

    if (template.length === 0) return;

    template.push({ type: 'separator' });
    template.push({
      label: 'Open All in Tabs',
      click: () => {
        for (const id of ids) {
          const f = bookmarks.find(String(id));
          if (f && f.node.type === 'bookmark') {
            M.createTab(w, f.node.url, { background: true });
          }
        }
      },
    });
    template.push({
      label: 'Bookmark Manager',
      click: () => M.openInternalPage(w, 'bookmarks'),
    });

    const menu = Menu.buildFromTemplate(template);
    const x = rect && typeof rect.x === 'number' ? Math.round(rect.x) : undefined;
    const y = rect && typeof rect.bottom === 'number' ? Math.round(rect.bottom) : undefined;
    return new Promise((resolve) => menu.popup({ window: w.win, x, y, callback: resolve })).then(() => true);
  });
  handle('bm:context', fromChrome, (w, id) => M.showBookmarkMenu(w, id ? String(id) : null));
}

module.exports = { setupIpc };
