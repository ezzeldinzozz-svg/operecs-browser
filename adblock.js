'use strict';

// Built-in ad and tracker blocking, using Ghostery's open-source engine (EasyList,
// EasyPrivacy and friends, the same lists as uBlock Origin's defaults).
//
// We wire the engine into sessions ourselves instead of using enableBlockingInSession():
// that helper registers fixed IPC channels (so it can't serve a normal and a private
// session at once) and has no per-site switch.

const fs = require('fs');
const { ipcMain, net } = require('electron');
const { ElectronBlocker, Request, fromElectronDetails } = require('@ghostery/adblocker-electron');

const { parse } = require('tldts-experimental');

const PRELOAD_PATH = require.resolve('@ghostery/adblocker-electron-preload');
const REFRESH_EVERY_MS = 7 * 24 * 60 * 60 * 1000;

let engine = null;
let cacheFile = '';
// shouldBlock(webContentsId) -> boolean: is blocking on for the page in that tab?
// onBlocked(webContentsId, url): a request was blocked in that tab.
// beforeRequest(details) -> { redirectURL } | null: runs first for every request (Electron
// allows one onBeforeRequest listener per session, so other features hook in here).
let hooks = { shouldBlock: () => false, onBlocked: () => {}, beforeRequest: () => null };

const fetchImpl = (url, init) => net.fetch(url, init);

// The lists' rules about pop-ups ("||host^$popup"): the engine has no such type and leaves them out.
// Only the plain ones, a whole host on every site: they are nearly all of them.
const LISTS = 'https://raw.githubusercontent.com/ghostery/adblocker/master/packages/adblocker/assets';
const POPUP_LISTS = ['easylist/easylist.txt', 'ublock-origin/filters.txt'];
let popupHosts = new Set();
const popupFile = () => cacheFile.replace(/[^/\\]*$/, 'adblock-popups.json');
function popupRules(text) {
  const hosts = new Set();
  const not = new Set();
  for (const line of text.split('\n')) {
    const m = /^(@@)?\|\|([a-z0-9.-]+\.[a-z0-9-]+)\^\$([a-z0-9,~-]+)\s*$/.exec(line);
    if (m && m[3].split(',').includes('popup')) (m[1] ? not : hosts).add(m[2]);
  }
  for (const h of not) hosts.delete(h);
  return hosts;
}
async function refreshPopups() {
  try {
    const texts = await Promise.all(POPUP_LISTS.map(async (l) => {
      const res = await fetchImpl(`${LISTS}/${l}`);
      if (!res.ok) throw new Error(`${l} answered ${res.status}`);
      return res.text();
    }));
    const hosts = popupRules(texts.join('\n'));
    if (hosts.size < 100) return; // not the list we know
    popupHosts = hosts;
    await fs.promises.writeFile(popupFile(), JSON.stringify([...hosts]));
  } catch (err) {
    console.warn('Ad blocker: could not update the pop-up list:', err.message);
  }
}

// Is this address, as a page of its own, an ad? page: where it was opened from
function isAdPage(url, page) {
  let host;
  try {
    host = new URL(url).hostname;
  } catch {
    return false;
  }
  for (let h = host; h.includes('.'); h = h.slice(h.indexOf('.') + 1)) if (popupHosts.has(h)) return true;
  return !!engine && engine.match(Request.fromRawDetails({ url, sourceUrl: page, type: 'main_frame' })).match;
}

async function refresh() {
  try {
    const fresh = await ElectronBlocker.fromPrebuiltAdsAndTracking(fetchImpl);
    await fs.promises.writeFile(cacheFile, fresh.serialize());
    engine = fresh;
  } catch (err) {
    console.warn('Ad blocker: could not update filter lists:', err.message);
  }
}

async function load() {
  let popups = Infinity;
  try {
    popupHosts = new Set(JSON.parse(await fs.promises.readFile(popupFile(), 'utf8')));
    popups = Date.now() - (await fs.promises.stat(popupFile())).mtimeMs;
  } catch { /* none yet */ }
  if (popups > REFRESH_EVERY_MS) refreshPopups();
  setInterval(refreshPopups, REFRESH_EVERY_MS).unref();
  let age = Infinity;
  try {
    const stat = await fs.promises.stat(cacheFile);
    engine = ElectronBlocker.deserialize(new Uint8Array(await fs.promises.readFile(cacheFile)));
    age = Date.now() - stat.mtimeMs;
  } catch {
    engine = null; // no cache yet, or written by an incompatible engine version
  }
  if (!engine) await refresh();
  else if (age > REFRESH_EVERY_MS) refresh();
  setInterval(refresh, REFRESH_EVERY_MS).unref();
}

function init(options) {
  cacheFile = options.cacheFile;
  hooks = options;

  // Cosmetic filtering: the engine's preload asks which CSS to inject. Its scriptlets are not run
  // from here: the library runs them after this round trip, once the page's own scripts are already
  // running, which is too late. YouTube then notices the blocker and holds videos back for about
  // 10 seconds (measured 2026-12-16). capture-preload.js runs them first instead (scriptsAtStart).
  ipcMain.handle('@ghostery/adblocker/inject-cosmetic-filters', (event, url, msg) => {
    if (!engine || !hooks.shouldBlock(event.sender.id)) return undefined;
    const { hostname = '', domain = '' } = parse(url);
    const first = msg === undefined;
    const { active, styles } = engine.getCosmeticsFilters({
      domain: domain || '',
      hostname: hostname || '',
      url,
      classes: msg && msg.classes,
      hrefs: msg && msg.hrefs,
      ids: msg && msg.ids,
      getBaseRules: first,
      getInjectionRules: false,
      getExtendedRules: false,
      getRulesFromHostname: first,
      getRulesFromDOM: !first,
      callerContext: { frameId: event.frameId, processId: event.processId, lifecycle: msg && msg.lifecycle },
    });
    if (active !== false && styles.length > 0) event.sender.insertCSS(styles, { cssOrigin: 'user' });
    return undefined;
  });
  ipcMain.handle('@ghostery/adblocker/is-mutation-observer-enabled', (event) =>
    engine && hooks.shouldBlock(event.sender.id) ? engine.config.enableMutationObserver : false,
  );

  return load();
}

// The scriptlets for a page that is about to start (frameStart in lib/ipc.js).
// Not on YouTube unless the user asks (settings.youtubeAds): YouTube notices the scripts that
// remove its video ads and holds videos back 5–20 seconds (measured 2026-12-16).
function scriptsAtStart(wcId, url) {
  if (!engine || !/^https?:/.test(url) || !hooks.shouldBlock(wcId)) return [];
  if (/^https:\/\/([a-z0-9-]+\.)*youtube(-nocookie)?\.com\//i.test(url) && !hooks.youtubeAds()) return [];
  const { hostname = '', domain = '' } = parse(url);
  const { active, scripts } = engine.getCosmeticsFilters({
    domain: domain || '',
    hostname: hostname || '',
    url,
    getBaseRules: false,
    getInjectionRules: true,
    getExtendedRules: false,
    getRulesFromHostname: true,
    getRulesFromDOM: false,
  });
  return active === false ? [] : scripts;
}

function attach(ses) {
  ses.registerPreloadScript({ type: 'frame', filePath: PRELOAD_PATH });

  ses.webRequest.onBeforeRequest({ urls: ['<all_urls>'] }, (details, callback) => {
    const early = hooks.beforeRequest ? hooks.beforeRequest(details) : null;
    if (early) return callback(early);
    if (!engine || !details.webContentsId || !hooks.shouldBlock(details.webContentsId)) return callback({});
    const request = fromElectronDetails(details);
    if (request.type === 'other') request.guessTypeOfRequest();
    if (request.isMainFrame()) return callback({});
    const { redirect, match } = engine.match(request);
    if (redirect) {
      hooks.onBlocked(details.webContentsId, details.url);
      return callback({ redirectURL: redirect.dataUrl });
    }
    if (match) {
      hooks.onBlocked(details.webContentsId, details.url);
      return callback({ cancel: true });
    }
    return callback({});
  });

  // Some filters add CSP directives to pages (e.g. to stop inline ad scripts).
  ses.webRequest.onHeadersReceived({ urls: ['<all_urls>'] }, (details, callback) => {
    if (!engine || !details.webContentsId || !hooks.shouldBlock(details.webContentsId)) return callback({});
    return engine.onHeadersReceived(details, callback);
  });
}

module.exports = { init, attach, isAdPage, popupRules, isReady: () => !!engine, scriptsAtStart };
