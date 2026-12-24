'use strict';

// How loud a tab is, from silent to three times its own volume. A page's sound can't be made
// louder from outside, so (only for tabs whose volume was changed) the toolbar's page listens to
// the tab through getDisplayMedia, which silences the tab itself, and plays it back at the chosen
// volume (ui/volume.js). At 100% nothing is in between.
// Names from main.js are reached through M (lib/context.js).

const { ipcMain } = require('electron');
const { siteOf } = require('./urls');
const M = require('./context');

const MAX = 300;
const STEPS = [50, 100, 150, 200, 300];
const live = new Map(); // the page's webContents id → { page, wc, percent, w }
const asking = new Map(); // toolbar webContents id → the page it's about to ask for

const of = (page) => (page && !page.wc.isDestroyed() && (live.get(page.wc.id) || {}).percent) ?? 100;
const run = (w, code, gesture = false) => w.chromeView.webContents.executeJavaScript(`operecsVolume.${code}`, gesture);
// (an app in the side panel may be running without a window)
const hostFor = (page) => (M.liveWindow(page.w) ? page.w : M.windows.find((w) => M.liveWindow(w) && !w.private) || null);

let queue = Promise.resolve(); // one question at a time
function set(page, percent) {
  const level = Math.max(0, Math.min(MAX, Math.round(Number(percent))));
  if (!Number.isFinite(level) || !page || page.pending || page.wc.isDestroyed()) return Promise.resolve(false);
  const { wc } = page;
  const now = live.get(wc.id);
  if (now) {
    now.percent = level;
    if (level === 100) stop(now);
    else if (now.ready) run(now.w, `level(${wc.id}, ${level})`).catch(() => {});
    return Promise.resolve(true);
  }
  if (level === 100) return Promise.resolve(true);
  const v = { page, wc, percent: level, w: hostFor(page), ready: false };
  if (!v.w) return Promise.resolve(false);
  live.set(wc.id, v);
  v.site = siteOf(wc.getURL());
  v.gone = () => live.get(wc.id) === v && stop(v);
  // a loud setting is about this site: the next one starts at its own volume
  v.moved = (_e, url) => siteOf(url) !== v.site && v.gone();
  wc.once('destroyed', v.gone);
  wc.on('did-navigate', v.moved);
  return (queue = queue.then(() => start(v)));
}

async function start(v) {
  if (live.get(v.wc.id) !== v || !M.liveWindow(v.w) || v.wc.isDestroyed()) return false;
  const toolbar = v.w.chromeView.webContents;
  const { id } = v.wc;
  asking.set(toolbar.id, v);
  try {
    const said = await run(v.w, `start(${id}, ${v.percent}).then(() => '', (e) => e.name + ': ' + e.message)`, true); // (true: getDisplayMedia needs a click)
    if (said) throw new Error(said);
    if (live.get(id) !== v) return void run(v.w, `stop(${id})`).catch(() => {});
    v.ready = true;
    run(v.w, `level(${id}, ${v.percent})`).catch(() => {}); // (moved on meanwhile)
    return true;
  } catch (err) {
    console.warn('Volume:', err.message);
    forget(v);
    return false;
  } finally {
    if (asking.get(toolbar.id) === v) asking.delete(toolbar.id);
    M.sendAll();
  }
}

function forget(v) {
  for (const [id, x] of live) if (x === v) live.delete(id);
  if (v.wc.isDestroyed()) return;
  v.wc.removeListener('destroyed', v.gone);
  v.wc.removeListener('did-navigate', v.moved);
}

function stop(v) {
  const id = [...live].find(([, x]) => x === v)?.[0];
  forget(v);
  if (id !== undefined && M.liveWindow(v.w) && !v.w.chromeView.webContents.isDestroyed()) run(v.w, `stop(${id})`).catch(() => {});
  M.sendAll();
}

// The toolbar whose window closed was playing other windows' tabs too, if they were moved out of it.
function windowGone(w) {
  for (const v of [...live.values()].filter((x) => x.w === w)) {
    const { page, wc, percent } = v;
    forget(v);
    if (!wc.isDestroyed() && page.wc === wc && page.w !== w) set(page, percent);
  }
}

// The toolbar asking for the tab it was told to play: nothing else (see onDisplayMediaRequest).
function displayRequest(wc, callback) {
  const v = wc && asking.get(wc.id);
  if (!v) return false;
  if (v.wc.isDestroyed()) callback(null);
  else callback({ video: v.wc.mainFrame, audio: v.wc.mainFrame, enableLocalEcho: false });
  return true;
}
const mayUse = (wc, permission) => !!wc && asking.has(wc.id) && (permission === 'display-capture' || permission === 'media');

const menuFor = (page) => {
  const now = of(page);
  return {
    label: now === 100 ? 'Volume' : `Volume (${now}%)`,
    submenu: STEPS.map((p) => ({ label: p === 100 ? 'Normal' : `${p}%`, type: 'checkbox', checked: now === p, click: () => set(page, p) })),
  };
};

function init() {
  // the tab's sound ended by itself (a crashed page, say)
  ipcMain.on('volume:ended', (e, id) => {
    const v = live.get(Number(id));
    if (v && M.liveWindow(v.w) && v.w.chromeView.webContents === e.sender) stop(v);
  });
}

module.exports = { displayRequest, init, live, mayUse, menuFor, of, set, windowGone };
