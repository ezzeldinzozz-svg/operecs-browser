'use strict';

// Messages from the toolbar UI and the built-in pages (ipcMain handlers, each behind a sender check)
// Split out of main.js; names from main.js are reached through M (lib/context.js).

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { app, dialog, ipcMain, Menu, nativeTheme, session, shell } = require('electron');
const updater = require('../updater');
const sync = require('../sync');
const agent = require('../agent');
const badware = require('../badware');
const historyDb = require('../history-db');
const bookmarks = require('../bookmarks');
const qr = require('../qr');
const { uninstallExtension } = require('electron-chrome-web-store');
const { PROTOCOL_SAFELIST, allEngines, displayUrl, internalName, internalURL, isInternalScheme, isWeb, keywordSearch, resolveInput, searchEngine, searchUrl, siteOf, validCustomEngine } = require('./urls');
const { paletteHistory, paletteItems, runPaletteItem } = require('./palette');
const shortcutsMod = require('./shortcuts');
const devices = require('./devices');
const importer = require('./importer');
const remote = require('./remote');
const webapps = require('./webapps');
const notifications = require('./notifications');
const accounts = require('./accounts');
const side = require('./side');
const sideapps = require('./sideapps');
const volume = require('./volume');
const linkrules = require('./linkrules');
const pagecheck = require('./pagecheck');
const todo = require('./todo');
const applepass = require('./applepass');
const today = require('./today');
const focus = require('./focus');
const launcher = require('./launcher');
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

function handle(channel, guard, fn) {
  ipcMain.handle(channel, (e, ...args) => {
    const ctx = guard(e);
    if (!ctx) throw new Error(`Unauthorized: ${channel}`);
    return fn(ctx, ...args);
  });
}

// Is this a value the setting can have? (also for settings read from a backup, lib/backup.js)
function validSetting(key, value) {
  return (
    ([
      'restoreSession',
      'adblock',
      'askDownloadLocation',
      'blockThirdPartyCookies',
      'crashReports',
      'forceDarkPages',
      'agentAccess',
      'remoteControl',
      'remotePower',
      'runInBackground',
      'startAtLogin',
      'agentReadTabs',
      'showHomeButton',
      'showBookmarksBar',
      'confirmClose',
      'gpc',
      'httpsOnly',
      'dangerWarnings',
      'memorySaver',
      'spellcheck',
      'searchSuggestions',
      'stripTracking',
      'trimReferrer',
      'hideLocalAddress',
      'floatVideo',
      'oneSound',
      'youtubeAds',
      'tabPreview',
      'tabPreviewMemory',
      'energySaver',
      'privacyStats',
      'rejectCookies',
      'fingerprintingProtection',
      'compactMode',
      'tintBar',
      'drawOnShots',
      'applePasswords',
      'launcher',
      'siteTime',
      'compactToolbar',
      'bookmarksBarHover',
      'verticalTabs',
      'verticalTabsCollapsed',
      'verticalTabsExpandOnHover',
      'verticalNewTabUnderTabs',
    ].includes(key) &&
      typeof value === 'boolean') ||
    (key === 'accentColor' && M.ACCENT_COLORS.includes(value)) ||
    (key === 'toolbarOrder' && Array.isArray(value) && new Set(value).size === value.length && value.every((k) => Object.hasOwn(M.TOOLBAR_BUTTON_DEFAULTS, k))) ||
    (key === 'toolbarButtons' &&
      value &&
      typeof value === 'object' &&
      Object.entries(value).every(([k, v]) => Object.hasOwn(M.TOOLBAR_BUTTON_DEFAULTS, k) && typeof v === 'boolean')) ||
    (key === 'shortcuts' && value && typeof value === 'object' && Object.entries(value).every(([k, v]) => typeof k === 'string' && typeof v === 'string' && v.length <= 50)) ||
    (key === 'startup' && ['continue', 'newtab', 'pages'].includes(value)) ||
    (key === 'hiddenElements' && hide.validHidden(value)) ||
    (key === 'autoplay' && ['block-audible', 'allow'].includes(value)) ||
    (key === 'theme' && ['system', 'light', 'dark'].includes(value)) ||
    (key === 'newtab' && value && typeof value === 'object' && ['none', 'color', 'image'].includes(value.background) && /^#[0-9a-f]{6}$/i.test(value.color) && typeof value.showTiles === 'boolean' && typeof value.showBookmarks === 'boolean' && ['boolean', 'undefined'].includes(typeof value.showToday)) ||
    (key === 'focusSites' && focus.validSites(value)) ||
    (key === 'weatherPlace' && today.validPlace(value)) ||
    (key === 'pinnedTiles' && Array.isArray(value) && value.length <= 8 && value.every((p) => p && /^https?:\/\//i.test(p.url) && typeof p.title === 'string' && p.title.length <= 80)) ||
    (key === 'historyKeepDays' && [0, 7, 30, 90, 365].includes(value)) ||
    (key === 'clearOnQuit' && value && typeof value === 'object' && ['history', 'cookies', 'cache', 'downloads'].every((k) => typeof value[k] === 'boolean')) ||
    (key === 'uiLanguage' && (value === 'auto' || Object.hasOwn(M.UI_LANGUAGES, value))) ||
    (key === 'proxyMode' && ['system', 'direct', 'manual', 'pac'].includes(value)) ||
    (key === 'proxyServer' && typeof value === 'string' && value.length <= 300 && /^[\w.:\-\[\]=;/ ]*$/.test(value)) ||
    (key === 'proxyBypass' && typeof value === 'string' && value.length <= 500 && !/[\r\n]/.test(value)) ||
    (key === 'proxyPac' && typeof value === 'string' && (value === '' || /^(https?|file):\/\/\S+$/i.test(value))) ||
    (key === 'newtabTyping' && ['page', 'address'].includes(value)) ||
    (key === 'putAwayDays' && [0, 3, 7, 14, 30].includes(value)) ||
    (key === 'memorySaverMinutes' && [5, 15, 30, 60, 120, 240].includes(value)) ||
    (key === 'languages' && Array.isArray(value) && value.length <= 10 && value.every((l) => /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(l))) ||
    (key === 'defaultZoom' && [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200].includes(value)) ||
    (key === 'dns' && ['automatic', 'off', 'custom', ...Object.keys(M.DNS_PROVIDERS)].includes(value)) ||
    (key === 'dnsCustom' && typeof value === 'string' && (value === '' || /^https:\/\/[^\s]+$/i.test(value))) ||
    (key === 'homePage' && typeof value === 'string' && (value === '' || /^(https?|file):\/\//i.test(value))) ||
    (key === 'startupPages' && Array.isArray(value) && value.every((u) => typeof u === 'string' && /^(https?|file):\/\//i.test(u))) ||
    (key === 'linkRules' && linkrules.valid(value)) ||
    (key === 'searchEngine' && allEngines().some((e) => e.id === value))
  );
}

// The page a message came from: a tab, or an app in the side panel.
const pageOf = (wc) => M.tabOfWc(wc) || sideapps.pageOf(wc);

function setupIpc() {
  const sessionFpSecret = crypto.randomBytes(16).toString('hex');

  // preload.js on browser:// pages asks which interface language to show
  ipcMain.on('i18n:get', (e) => {
    const internal = e.senderFrame && /^browser:/.test(e.senderFrame.url);
    e.returnValue = internal ? { lang: M.uiLang, strings: M.uiRaw } : null;
  });
  ipcMain.on('gpc:enabled', (e) => {
    e.returnValue = !!(M.store && M.store.data.settings.gpc);
  });

  // capture-preload.js: per-site privacy, fingerprinting, cookie banner & autoplay settings
  ipcMain.on('site:features', (e, origin) => {
    const tab = M.tabOfWc(e.sender);
    if (!tab || !M.store) {
      e.returnValue = { fpProtection: false, fpSeed: 0, rejectCookies: false, blockAutoplay: false };
      return;
    }
    const cleanOrigin = M.originOf(origin || e.senderFrame?.url || tab.wc.getURL()) || String(origin || '');
    const site = siteOf(cleanOrigin || tab.wc.getURL());
    const allowlisted = site ? !M.blockingOnFor(tab.w, site) && M.store.data.settings.adblock : false;
    const fpProtection = !!(M.store.data.settings.fingerprintingProtection && !allowlisted);
    const fpSeed = fpProtection
      ? crypto.createHash('sha256').update(`${sessionFpSecret}:${tab.w.private ? 'priv' : 'norm'}:${cleanOrigin}`).digest().readUInt32LE(0)
      : 0;
    const rejectCookies = !!(M.store.data.settings.rejectCookies && !allowlisted);
    const siteAutoplay = cleanOrigin ? M.decisionFor(tab.w, cleanOrigin, 'autoplay') : undefined;
    const defaultAutoplayBlock = M.permissionDefault('autoplay') === 'block' || M.store.data.settings.autoplay === 'block-audible';
    const blockAutoplay = siteAutoplay === 'block' || (siteAutoplay !== 'allow' && defaultAutoplayBlock);
    const hideCss = e.senderFrame && e.senderFrame === e.sender.mainFrame ? hide.cssFor(tab.w, e.senderFrame.url) : '';
    e.returnValue = { fpProtection, fpSeed, rejectCookies, blockAutoplay, hideCss };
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
    // page text goes to Google Translate: never from private windows
    if (!tab || tab.w.private || !Array.isArray(texts)) return [];
    return M.translateTexts(texts.slice(0, 50), String(targetLang || 'en'));
  });

  ipcMain.on('accent:get', (e) => {
    e.returnValue = (M.store && M.store.data.settings.accentColor) || 'violet';
  });
  // capture-preload.js: would the site be asked about? Chromium only knows yes or no, and a site
  // told "denied" for the microphone (Google Meet…) never asks for it.
  ipcMain.handle('permission:undecided', (e, name) => {
    const key = { camera: 'camera', microphone: 'microphone', geolocation: 'geolocation', 'clipboard-read': 'clipboard-read', midi: 'midi' }[name];
    const tab = M.tabOfWc(e.sender) || M.popupOpeners.get(e.sender);
    const origin = e.senderFrame ? M.originOf(e.senderFrame.url) : null;
    return !!(key && tab && origin && !M.decisionFor(tab.w, origin, key) && M.permissionDefault(key) !== 'block');
  });

  // capture-preload.js: has neither the site nor the per-type default decided on notifications?
  ipcMain.on('notification:undecided', (e) => {
    const tab = pageOf(e.sender);
    const origin = e.senderFrame ? M.originOf(e.senderFrame.url) : null;
    e.returnValue = !!(tab && origin && !M.decisionFor(tab.w, origin, 'notifications') && M.permissionDefault('notifications') !== 'block');
  });

  // Address autofill (capture-preload.js in the page's top frame; ui/autofill.html is the list).
  const autofillTab = (e) => {
    const tab = M.tabOfWc(e.sender);
    return tab && e.senderFrame === e.sender.mainFrame ? tab : null;
  };
  ipcMain.on('autofill:available', (e) => {
    e.returnValue = !!(autofillTab(e) && M.store.data.addresses && M.store.data.addresses.length);
  });
  ipcMain.on('status:drawn', (e, drawn) => {
    const w = fromChrome(e);
    if (w && e.senderFrame === e.sender.mainFrame && drawn) M.statusDrawn(w, drawn);
  });
  ipcMain.on('passwords:available', (e) => {
    e.returnValue = !!autofillTab(e) && applepass.offered();
  });
  ipcMain.on('autofill:show', (e, info) => {
    const tab = autofillTab(e);
    if (tab && info && info.rect && typeof info.type === 'string') M.showAutofill(tab, info);
  });
  ipcMain.on('autofill:hide', (e) => {
    const tab = autofillTab(e);
    if (tab) M.hideAutofill(tab.w, 180); // a click on the list blurs the field first
  });
  ipcMain.on('autofill:offer', (e, address) => {
    const tab = autofillTab(e);
    if (!tab || tab.w.private) return;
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
    const address = (M.store.data.addresses || []).find((a) => a.id === id);
    M.hideAutofill(w);
    if (!tab || tab.wc.isDestroyed() || !address) return;
    tab.wc.focus();
    tab.wc.mainFrame.send('autofill:fill', address);
  });
  handle('autofill:manage', fromAutofill, (w) => {
    M.hideAutofill(w);
    M.openInternalPage(w, 'settings');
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
    const app = sideapps.pageOf(e.sender);
    if (app) return void sideapps.show(app);
    const tab = M.tabOfWc(e.sender);
    if (!tab || !M.liveWindow(tab.w)) return;
    M.selectTab(tab.w, tab.id);
    M.showWindow(tab.w); // (an app running in the background is hidden)
  });
  // …when a page shows one, or sets its app's unread count (lib/notifications.js checks both).
  ipcMain.on('notification:shown', (e, data) => notifications.shown(pageOf(e.sender), e.senderFrame ? M.originOf(e.senderFrame.url) : null, data));
  ipcMain.on('app:badge', (e, count) => {
    const app = sideapps.pageOf(e.sender);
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
    const tab = pageOf(e.sender);
    if (!tab || !e.senderFrame || !state) return;
    tab.capture.set(`${e.senderFrame.processId}:${e.senderFrame.routingId}`, {
      camera: state.camera === true,
      microphone: state.microphone === true,
      screen: state.screen === true,
    });
    M.sendTabs(tab.w);
  });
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
  handle('nav:search', fromChrome, (w, text) => {
    const tab = M.activeTab(w);
    const query = String(text || '').trim();
    if (tab && query) tab.wc.loadURL(searchUrl(query)).catch(() => {});
  });

  handle('tab:new', fromChrome, (w) => {
    M.createTab(w, internalURL('newtab'));
  });
  handle('tab:close', fromChrome, (w, id) => M.closeTab(w, id));
  handle('tab:select', fromChrome, (w, id, mods) => M.clickTab(w, id, { toggle: !!(mods && mods.toggle), range: !!(mods && mods.range) }));
  handle('tab:menu', fromChrome, (w, id) => M.showTabMenu(w, id));
  handle('tab:preview', fromChrome, async (w, id) => {
    const tab = M.getTab(w, Number(id));
    if (!tab) return null;
    if (!tab.preview && tab.id === w.activeId) await M.captureTabPreview(tab);
    const entry = tab.pending && tab.pending.entries[tab.pending.index];
    const u = entry ? entry.url : tab.wc.getURL();
    const s = M.store.data.settings;
    if (s.tabPreview === false) return null;
    const pid = !tab.pending && !tab.wc.isDestroyed() ? tab.wc.getOSProcessId() : 0;
    const metric = pid && s.tabPreviewMemory !== false ? app.getAppMetrics().find((m) => m.pid === pid) : null;
    return {
      id: tab.id,
      title: (entry ? entry.title : tab.wc.getTitle()) || displayUrl(u) || 'New Tab',
      url: u,
      image: tab.pending ? '' : tab.preview || '',
      sleeping: !!tab.pending,
      memoryMB: metric ? Math.round((metric.memory.privateBytes || metric.memory.workingSetSize) / 1024) : null,
    };
  });
  handle('group:toggle', fromChrome, (w, groupId) => M.toggleTabGroup(w, String(groupId || '')));
  handle('group:menu', fromChrome, (w, groupId) => M.showGroupMenu(w, String(groupId || '')));
  handle('group:update', fromChrome, (w, groupId, changes) => M.updateTabGroup(w, String(groupId || ''), changes || {}));
  handle('workspace:menu', fromChrome, (w) => M.showWorkspaceMenu(w));
  handle('workspace:step', fromChrome, (w, step) => (step === 1 || step === -1) && M.stepWorkspace(w, step));
  handle('split:toggle', fromChrome, (w, id) => M.toggleSplitView(w, id ? Number(id) : null));
  handle('page:translate', fromChrome, (w) => M.toggleTranslatePage(w));
  handle('page:read-aloud', fromChrome, (w) => M.toggleReadAloud(w));
  handle('page:screenshot', fromChrome, (w, mode) => M.takeScreenshot(w, String(mode || 'visible')));
  handle('page:install-app', fromChrome, (w) => M.installSiteAsApp(w));
  handle('ui:overlay', fromChrome, (w, open) => {
    w.overlay = !!open;
    if (w.bare) M.showBareButtons(w, w.overlay);
    if (w.overlay) w.win.contentView.addChildView(w.chromeView); // bring the toolbar view to the front
    M.layout(w);
  });
  function suggest(w, text) {
    const result = M.suggestions(String(text || ''));
    result.tabs = M.openTabSuggestions(w, String(text || ''));
    const keyword = keywordSearch(String(text || ''));
    if (keyword) result.engine = keyword.engine.name;
    return result;
  }
  const forgetPage = (url) => {
    historyDb.removeUrl(String(url));
    sync.historyDeleted({ op: 'url', url: String(url) });
    M.rebuildMenuSoon();
  };
  handle('suggest', fromChrome, suggest);
  handle('suggest:search', fromChrome, (w, text) => M.searchSuggestions(w, String(text || '')));
  handle('suggest:command', fromChrome, (w, id) => M.runAddressCommand(w, String(id || '')));
  handle('suggest:remove', fromChrome, (_w, url) => forgetPage(url));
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
    const perms = M.permissionStore(w);
    const site = (perms[origin] ||= {});
    if (value === 'ask') delete site[key];
    else site[key] = value;
    if (Object.keys(site).length === 0) delete perms[origin];
    if (!w.private) M.store.save();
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
  handle('data:site-data-remove-all', fromInternal, async (tab) => {
    const ses = tab.w.private ? tab.w.ses : session.defaultSession;
    await ses.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb', 'serviceworkers', 'cachestorage', 'filesystem', 'websql', 'shadercache'] });
  });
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
  handle('tab:move', fromChrome, (w, id, index) => M.moveTab(w, id, index));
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
  handle('media:pip', fromChrome, (w, id) => {
    const tab = id ? M.mediaPages().find((t) => t.id === id && t.w.private === w.private) : M.activeTab(w);
    if (tab) return M.togglePip(tab);
  });
  handle('tab:adopt', fromChrome, (w, id, index) => M.adoptTab(w, Number(id), Number(index)));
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
    const on = M.toolbarButtonsState();
    const item = (key, action, label = M.TOOLBAR_BUTTON_LABELS[key]) => (on[key] === false || !on[key] ? [] : [{ label, click: () => M.runShortcutAction(action, w) }]);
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
      { label: 'Settings', click: () => M.runShortcutAction('settings', w) },
    ]).popup({ window: w.win });
  });
  handle('toolbar:menu', fromChrome, (w) => {
    const btns = M.toolbarButtonsState();
    const toggleBtn = (key) => {
      const next = { ...M.toolbarButtonsState(), [key]: !btns[key] };
      M.store.data.settings.toolbarButtons = next;
      if (key === 'home') M.store.data.settings.showHomeButton = next.home;
      M.store.save();
      M.sendAll();
      M.buildMenu();
    };
    Menu.buildFromTemplate([
      { label: 'Toolbar Buttons', enabled: false },
      ...Object.entries(M.TOOLBAR_BUTTON_LABELS).map(([key, label]) => ({
        label,
        type: 'checkbox',
        checked: !!btns[key],
        click: () => toggleBtn(key),
      })),
      { type: 'separator' },
      {
        label: 'Show Bookmarks Bar',
        type: 'checkbox',
        checked: !!M.store.data.settings.showBookmarksBar,
        click: () => {
          M.store.data.settings.showBookmarksBar = !M.store.data.settings.showBookmarksBar;
          M.store.save();
          M.windows.forEach((win) => {
            M.layout(win);
            M.sendTabs(win);
          });
          M.buildMenu();
        },
      },
      {
        label: 'Vertical Tabs Sidebar',
        type: 'checkbox',
        checked: !!M.store.data.settings.verticalTabs,
        click: () => {
          M.store.data.settings.verticalTabs = !M.store.data.settings.verticalTabs;
          M.store.save();
          M.windows.forEach((win) => {
            M.layout(win);
            M.sendTabs(win);
          });
          M.buildMenu();
        },
      },
      {
        label: 'Compact Toolbar & Tabs',
        type: 'checkbox',
        checked: !!M.store.data.settings.compactMode,
        click: () => {
          M.store.data.settings.compactMode = !M.store.data.settings.compactMode;
          M.store.save();
          M.windows.forEach((win) => {
            M.layout(win);
            M.sendTabs(win);
          });
          M.buildMenu();
        },
      },
      {
        label: 'Compact Toolbar',
        type: 'checkbox',
        checked: !!M.store.data.settings.compactToolbar,
        click: () => {
          M.store.data.settings.compactToolbar = !M.store.data.settings.compactToolbar;
          M.store.save();
          M.windows.forEach((win) => {
            M.layout(win);
            M.sendTabs(win);
          });
          M.buildMenu();
        },
      },
      {
        label: 'Show Bookmarks Bar on Hover',
        type: 'checkbox',
        checked: !!M.store.data.settings.bookmarksBarHover,
        click: () => {
          M.store.data.settings.bookmarksBarHover = !M.store.data.settings.bookmarksBarHover;
          M.store.save();
          M.windows.forEach((win) => {
            M.layout(win);
            M.sendTabs(win);
          });
        },
      },
      { type: 'separator' },
      {
        label: 'Customize Toolbar in Settings…',
        click: () => M.openInternalPage(w, 'settings'),
      },
    ]).popup({ window: w.win });
  });
  handle('sidebar:toggle-collapse', fromChrome, () => {
    M.store.data.settings.verticalTabsCollapsed = !M.store.data.settings.verticalTabsCollapsed;
    M.store.save();
    M.windows.forEach((win) => {
      M.layout(win);
      M.sendTabs(win);
    });
    M.buildMenu();
  });
  handle('tabstrip:menu', fromChrome, (w) => {
    const acc = (aid, fallback) => M.getShortcutAccelerator(aid, fallback);
    const toggleSetting = (key, defVal = false) => {
      const cur = M.store.data.settings[key] === undefined ? defVal : !!M.store.data.settings[key];
      M.store.data.settings[key] = !cur;
      M.store.save();
      M.windows.forEach((win) => {
        M.layout(win);
        M.sendTabs(win);
      });
      M.buildMenu();
    };
    const vertical = !!M.store.data.settings.verticalTabs;
    Menu.buildFromTemplate([
      { label: 'New Tab', accelerator: acc('new-tab', 'CmdOrCtrl+T'), click: () => M.createTab(w, internalURL('newtab')) },
      { label: 'Reopen Closed Tab', accelerator: acc('reopen-tab', 'CmdOrCtrl+Shift+T'), enabled: w.closedTabs.length > 0, click: () => M.reopenClosedTab(w) },
      { label: 'Workspace', submenu: M.workspaceMenuItems(w) },
      { type: 'separator' },
      {
        label: 'Vertical Tabs Sidebar',
        type: 'checkbox',
        checked: vertical,
        click: () => toggleSetting('verticalTabs', false),
      },
      ...(vertical
        ? [
            {
              label: 'Collapse Sidebar to Icons Only',
              type: 'checkbox',
              checked: !!M.store.data.settings.verticalTabsCollapsed,
              click: () => toggleSetting('verticalTabsCollapsed', false),
            },
            {
              label: 'Expand Collapsed Sidebar on Hover',
              type: 'checkbox',
              checked: M.store.data.settings.verticalTabsExpandOnHover !== false,
              click: () => toggleSetting('verticalTabsExpandOnHover', true),
            },
            {
              label: 'New Tab Button Under Latest Tab',
              type: 'checkbox',
              checked: M.store.data.settings.verticalNewTabUnderTabs !== false,
              click: () => toggleSetting('verticalNewTabUnderTabs', true),
            },
          ]
        : []),
      { type: 'separator' },
      { label: 'Tab & Sidebar Settings…', click: () => M.openInternalPage(w, 'settings') },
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
  handle('bookmark:toggle', fromChrome, (w) => M.starPage(w));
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
  handle('about:info', fromInternal, () => ({ version: app.getVersion(), update: updater.getState() }));
  handle('about:check', fromInternal, () => updater.check());
  handle('data:changelog', fromInternal, async () => JSON.parse(await fs.promises.readFile(path.join(ROOT, 'pages', 'changelog.json'), 'utf8')));
  handle('about:install', fromInternal, () => M.restartToUpdate());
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
  handle('adblock:youtube', fromChrome, (w, on) => {
    M.store.data.settings.youtubeAds = on === true;
    M.store.save();
    const tab = M.activeTab(w);
    if (tab && !tab.wc.isDestroyed()) tab.wc.reload();
  });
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
    toolbarButtons: M.toolbarButtonsState(),
    toolbarButtonDefs: Object.entries(M.TOOLBAR_BUTTON_LABELS).map(([id, label]) => ({ id, label, defaultOn: !!M.TOOLBAR_BUTTON_DEFAULTS[id] })),
    shortcutGroups: M.SHORTCUT_GROUPS,
    accentColors: M.ACCENT_COLORS.map((id) => ({ id, hex: M.GROUP_COLORS[id] })),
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
  handle('data:history-remove', fromInternal, (_tab, url) => {
    historyDb.removeUrl(String(url));
    sync.historyDeleted({ op: 'url', url: String(url) });
    M.rebuildMenuSoon();
  });
  handle('data:settings-set', fromInternal, (_tab, key, value) => {
    if (!validSetting(key, value)) return;
    if (key === 'toolbarButtons') {
      M.store.data.settings.toolbarButtons = { ...M.toolbarButtonsState(), ...value };
      M.store.data.settings.showHomeButton = !!M.store.data.settings.toolbarButtons.home;
    } else {
      M.store.data.settings[key] = value;
      if (key === 'showHomeButton') {
        M.store.data.settings.toolbarButtons = { ...M.toolbarButtonsState(), home: value };
      }
    }
    M.store.save();
    M.applySettingEffects(key, value);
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
  handle('settings:reset', fromInternal, () => {
    M.store.data.settings = M.defaultSettings();
    M.store.save();
    M.applyDns();
    nativeTheme.themeSource = 'system';
    M.applyProxy(session.defaultSession);
    M.windows.forEach((w) => {
      M.layout(w);
      M.sendTabs(w);
    });
    M.buildMenu();
  });
  handle('data:top-sites', fromInternal, (tab) => (tab.w.private ? [] : M.topSites())); // private windows don't show history
  handle('newtab:stats', fromInternal, () => (M.store.data.settings.privacyStats ? M.store.data.stats || { blocked: 0, since: Date.now() } : null));
  handle('newtab:background', fromInternal, () => (M.store.data.settings.newtab.background === 'image' ? M.newtabImage() : ''));
  handle('newtab:choose-image', fromInternal, (tab) => M.chooseNewtabImage(tab.w));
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

  handle('default:status', fromInternal, () => ({
    supported: app.isPackaged,
    isDefault: app.isDefaultProtocolClient('http') && app.isDefaultProtocolClient('https'),
  }));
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
  handle('data:history-remove-site', fromInternal, (_tab, site) => {
    historyDb.removeWhere((url) => siteOf(url) === site);
    sync.historyDeleted({ op: 'site', site: String(site) });
    M.rebuildMenuSoon();
  });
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
    historyDb.clear();
    sync.historyDeleted({ op: 'all' });
    M.rebuildMenuSoon();
    return true;
  });
  handle('data:site-icons', fromInternal, (tab, sites) =>
    Object.fromEntries((Array.isArray(sites) ? sites : []).slice(0, 1000).map((s) => [String(s), historyDb.siteIcon(String(s))]).filter(([, icon]) => icon)),
  );
  handle('remote:status', fromInternal, () => remote.status());
  handle('remote:pointer', fromInternal, () => pointer.state());
  handle('remote:pointer-set', fromInternal, async (tab, on) => {
    if (on === true) await pointer.turnOn(tab.w.win);
    else {
      M.store.data.settings.remotePointer = false;
      M.store.save();
      pointer.stop();
    }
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
  handle('todo:tab', fromNotes, (w, tab) => (['notes', 'tasks'].includes(tab) ? (w.notesTab = tab) : w.notesTab || 'notes'));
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
  handle('nt:suggest', fromNewTabAny, (tab, text) => suggest(tab.w, text));
  handle('nt:suggest-search', fromNewTabAny, (tab, text) => M.searchSuggestions(tab.w, String(text || '')));
  handle('nt:pick', fromNewTabAny, (tab, kind, value) => {
    if (kind === 'tab') return void M.switchToTab(tab.w, Number(value));
    if (kind === 'command') return void M.runAddressCommand(tab.w, String(value));
    const url = kind === 'search' ? searchUrl(String(value).trim()) : resolveInput(String(value));
    if (url) M.openHere(tab, url);
  });
  handle('nt:forget', fromNewTabAny, (_tab, url) => forgetPage(url));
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
  handle('focus:start', fromInternal, focusChange((minutes) => focus.start(minutes)));
  handle('focus:end', fromInternal, focusChange(() => focus.end(true)));
  handle('focus:forget', fromInternal, focusChange(() => focus.forget()));
  handle('focus:sites', fromInternal, focusChange((list) => {
    const clean = [...new Set((Array.isArray(list) ? list : []).map(focus.cleanSite).filter(Boolean))].slice(0, 200);
    // while it runs, sites can be added but not taken off
    M.store.data.settings.focusSites = focus.state().until ? [...new Set([...focus.state().sites, ...clean])] : clean;
    M.store.save();
  }));
  const fromLauncher = (e) => (launcher.isOurs(e.sender) && e.senderFrame === e.sender.mainFrame ? true : null);
  handle('launcher:items', fromLauncher, () => launcher.items());
  handle('launcher:history', fromLauncher, (_ok, text) => launcher.history(String(text)));
  handle('launcher:parse', fromLauncher, (_ok, text) => todo.parse(String(text).slice(0, 500)));
  handle('launcher:run', fromLauncher, (_ok, kind, id, text) => void launcher.run(String(kind), id, String(text || '').slice(0, 2000)));
  handle('launcher:hide', fromLauncher, () => launcher.hide());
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
    M.store.data.settings.hiddenActions = (M.store.data.settings.hiddenActions || []).filter((x) => x !== id);
    M.store.save();
    M.sendAll();
    return M.extensionList();
  });
  handle('ext:set-enabled', fromInternal, async (_tab, id, enabled) => {
    await M.setExtensionEnabled(String(id), !!enabled);
    return M.extensionList();
  });
  handle('ext:set-hidden', fromInternal, (_tab, id, hide) => {
    const set = new Set(M.store.data.settings.hiddenActions || []);
    if (hide) set.add(String(id));
    else set.delete(String(id));
    M.store.data.settings.hiddenActions = [...set];
    M.store.save();
    M.sendAll();
    return M.extensionList();
  });
  // The toolbar's Extensions button: every extension, pin/unpin its button, manage.
  handle('ext:menu', fromChrome, (w) => {
    const list = M.extensionList().filter((e) => e.enabled);
    const toggle = (id, show) => {
      const set = new Set(M.store.data.settings.hiddenActions || []);
      if (show) set.delete(id);
      else set.add(id);
      M.store.data.settings.hiddenActions = [...set];
      M.store.save();
      M.sendAll();
    };
    Menu.buildFromTemplate([
      ...(list.length
        ? [
            { label: 'Pinned to the Toolbar', enabled: false },
            ...list.map((e) =>
              e.hasAction
                ? { label: M.trimLabel(e.name, 50), type: 'checkbox', checked: !e.hidden, click: () => toggle(e.id, e.hidden) }
                : { label: `${M.trimLabel(e.name, 50)} (no button)`, enabled: false },
            ),
          ]
        : [{ label: 'No extensions yet', enabled: false }]),
      { type: 'separator' },
      { label: 'Manage Extensions', click: () => M.openInternalPage(w, 'extensions') },
      { label: 'Get Extensions from the Chrome Web Store', click: () => M.createTab(w, 'https://chromewebstore.google.com/') },
    ]).popup({ window: w.win });
  });
  handle('ext:store', fromInternal, (tab) => M.createTab(tab.w, 'https://chromewebstore.google.com/') && undefined);
  handle('data:bookmarks', fromInternal, () =>
    (bookmarks.all().map(bookmarks.summary)).map((b) => (b.url && !b.icon ? { ...b, icon: historyDb.siteIcon(siteOf(b.url)) } : b)),
  );

  // Bookmark editing is shared by the toolbar (star popup, bar) and the bookmark manager page.
  const fromToolbarOrPage = (e) => fromChrome(e) || fromInternal(e)?.w || null;
  handle('bm:tree', fromInternal, () => bookmarks.tree());
  handle('bm:edit-info', fromToolbarOrPage, (_w, id) => M.bookmarkEditInfo(String(id)));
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
  handle('palette:items', fromChrome, (w) => paletteItems(w));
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
  handle('palette:history', fromChrome, (w, text) => paletteHistory(w, text));
  handle('palette:run', fromChrome, (w, kind, id, text) => runPaletteItem(w, String(kind), id, text));
  handle('later:toggle', fromChrome, (w) => M.toggleSaveForLater(w));
  handle('later:list', fromChrome, () => M.laterSummary());
  handle('later:open', fromChrome, (w, id, where) => M.openSavedForLater(w, String(id), where));
  handle('later:remove', fromChrome, (_w, id) => M.removeSavedForLater(String(id)));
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

module.exports = { setupIpc, validSetting };
