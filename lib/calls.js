'use strict';

// Call mode: while a page has the microphone, one key mutes you from any app, notifications wait,
// other sound pauses, and the call floats in a corner whenever its tab isn't in front (ui/callfloat.html
// shows the largest video of the page, cut out of a live picture of the tab). The muting happens on
// the page's own tracks (capture-preload.js), so it works on every site, and holds if the site takes
// the microphone anew. Names from main.js are reached through M (lib/context.js).

const path = require('path');
const { app, BrowserWindow, globalShortcut, Menu, screen } = require('electron');
const notifications = require('./notifications');
const settings = require('./settings');
const { siteOf } = require('./urls');
const guide = require('./guide');
const hints = require('./hints');
const M = require('./context');

const KEY = 'Ctrl+Alt+M';
const SIZE = { width: 316, height: 214 }; // with the shadow's room around it (ui/callfloat.css)
const EDGE = 14;
const set = (key) => M.store.data.settings[key] !== false;

let call = null; // { page, since, off: { audio, video }, heard, box, muttered, float, away, paused, watching }
let starting = null; // { wc, timer }
let ending = null;
let key = null; // the one held while in a call

const alive = (page) => !!page && !page.wc.isDestroyed();
const now = () => (call && alive(call.page) ? call : null);

// What asked: a tab, an app in the side panel, or a pop-up window a call often opens in.
function pageOf(wc) {
  const page = M.tabOfWc(wc) || require('./sideapps').appOf(wc);
  if (page) return page;
  const opener = M.popupOpeners.get(wc);
  return opener ? { wc, w: opener.w, popup: BrowserWindow.fromWebContents(wc) } : null;
}

// ---- what the page says (capture-preload.js)

function heard(wc, state) {
  const mic = state.microphone === true;
  if (call && call.page.wc === wc) {
    call.heard = { camera: state.camera === true, micOff: state.micOff === true, camOff: state.camOff === true };
    if (mic) {
      clearTimeout(ending);
      ending = null;
      if (call.off.audio || call.off.video) toPage('call:mute', call.off); // (a page that loaded again starts muted as well)
      toPage('call:watch', true);
    } else ending ||= setTimeout(end, 2600); // the site may only be changing microphones
    return tell();
  }
  if (!mic) {
    if (starting && starting.wc === wc) { clearTimeout(starting.timer); starting = null; }
    return;
  }
  if (call || starting || !set('callMode')) return;
  // a few seconds: saying a search out loud isn't a call
  starting = { wc, timer: setTimeout(() => { starting = null; if (!wc.isDestroyed()) begin(wc, state); }, state.camera ? 700 : 3200) };
}

function begin(wc, state) {
  const page = pageOf(wc);
  if (!page || call) return;
  call = { page, since: Date.now(), off: { audio: false, video: false }, heard: { camera: state.camera === true, micOff: !!state.micOff, camOff: !!state.camOff }, box: null, said: 0, away: false, paused: [] };
  wc.once('destroyed', () => { if (call && call.page.wc === wc) end(); });
  if (set('callQuiet')) notifications.pause('call', true);
  hold();
  toPage('call:watch', true);
  hush();
  tell();
  look();
  hints.calling(page.w);
}

function end() {
  clearTimeout(ending);
  ending = null;
  if (!call) return;
  const was = call;
  call = null;
  if (alive(was.page)) { was.page.wc.send('call:watch', false); was.page.wc.send('call:mute', { audio: false, video: false }); }
  if (float) float.hide();
  hold();
  const missed = notifications.pause('call', false);
  const w = M.focusedWindow();
  if (missed && w) M.say(w, missed === 1 ? '1 notification came during the call' : `${missed} notifications came during the call`);
  for (const t of was.paused) if (alive(t) && t.media === 'paused') M.toggleMedia(t); // what was playing goes on
  tell();
}

const toPage = (channel, what) => { if (now()) call.page.wc.send(channel, what); };

// Music and videos in other tabs stop for the call
function hush() {
  if (!set('oneSound')) return;
  for (const t of M.mediaPages()) {
    if (t === call.page || t.pending || !alive(t) || t.media !== 'playing' || !t.wc.isCurrentlyAudible() || t.wc.isAudioMuted()) continue;
    call.paused.push(t);
    M.toggleMedia(t);
  }
}

// ---- muting

function mute(on = !(call && call.off.audio)) {
  if (!now()) return;
  guide.used(call.page.w, 'call-mute');
  call.off.audio = !!on;
  toPage('call:mute', call.off);
  tell();
  if (!shown()) hud();
}
function camera(off = !(call && call.off.video)) {
  if (!now()) return;
  call.off.video = !!off;
  toPage('call:mute', call.off);
  tell();
}
const offFor = (wc) => (call && call.page.wc === wc ? call.off : null); // for a page that is just loading

// The key works in every app, and only during a call
function hold() {
  const want = now() ? M.getShortcutAccelerator('call-mute', KEY) : null;
  if (want === key) return;
  if (key) globalShortcut.unregister(key);
  key = null;
  if (!want || process.env.OPERECS_TEST_BACKGROUND) return;
  try {
    if (globalShortcut.register(want, () => M.runShortcutAction('call-mute'))) key = want;
  } catch {
    // another app has it: it still works in Operecs
  }
}

// ---- how loud, and where the largest video is

function level(wc, v) {
  if (!now() || call.page.wc !== wc || !Number.isFinite(v)) return;
  const loud = Math.min(1, Math.max(0, v * 5.5) ** 0.7);
  call.said = call.off.audio && loud > 0.42 ? Math.min(12, call.said + 1) : Math.max(0, call.said - 0.5);
  const talking = call.said > 5; // while muted: say so
  if (talking !== call.talking) { call.talking = talking; tell(); }
  for (const w of M.windows) if (M.liveWindow(w) && w.win.isVisible() && !w.win.isMinimized()) w.chromeView.webContents.send('call:level', loud);
  if (float && float.isVisible()) float.webContents.send('call:level', loud);
}
function looks(wc, box) {
  if (!now() || call.page.wc !== wc) return;
  const good = box && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(box[k]) && box[k] >= 0 && box[k] <= 1) && box.width > 0.02 ? { x: box.x, y: box.y, width: box.width, height: box.height, ratio: Math.min(4, Math.max(0.25, Number(box.ratio) || 1.6)) } : null;
  if (JSON.stringify(good) === JSON.stringify(call.box)) return;
  call.box = good;
  if (float) float.webContents.send('call:box', good);
}

// ---- telling the toolbars and the floating window

function state() {
  if (!now()) return null;
  const { page, since, off, heard: h, talking } = call;
  return {
    id: page.id || 0, title: page.wc.getTitle(), site: siteOf(page.wc.getURL()) || '', icon: page.popup ? '' : M.tabIcon(page) || '', since,
    muted: off.audio, camera: h.camera, camOff: off.video, siteMuted: h.micOff, siteCamOff: h.camOff, talking: !!talking,
    key: M.getShortcutAccelerator('call-mute', KEY) || '',
  };
}
function tell() {
  const s = state();
  for (const w of M.windows) if (M.liveWindow(w) && !w.chromeView.webContents.isDestroyed()) w.chromeView.webContents.send('call:state', s);
  if (float) float.webContents.send('call:state', s);
  M.sendAll();
}

function show() {
  if (!now()) return;
  const { page } = call;
  if (page.popup) return void page.popup.show();
  if (page.side) return void require('./sideapps').show(page);
  M.selectTab(page.w, page.id);
  M.showWindow(page.w);
}
function leave() {
  if (!now()) return;
  const { page } = call;
  if (page.popup) page.popup.close();
  else if (page.side) M.stopCapture(page);
  else M.closeTab(page.w, page.id);
}

// ---- the floating window

let float = null;
let drawn = false; // it has a picture of the call's tab
let hudTimer = null;

function onScreen(page) {
  if (!BrowserWindow.getFocusedWindow() && !process.env.OPERECS_TEST_BACKGROUND) return false; // another app is in front
  if (page.popup) return page.popup.isFocused();
  if (page.side) return !!page.win || (M.liveWindow(page.w) && page.w.win.isFocused());
  return M.liveWindow(page.w) && !page.w.win.isMinimized() && require('./split').shows(page);
}
const shown = () => !!float && float.isVisible();

function make() {
  float = new BrowserWindow({
    ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
    ...SIZE, ...place(), show: false, frame: false, transparent: true, resizable: false, minimizable: false, maximizable: false, fullscreenable: false,
    skipTaskbar: true, hasShadow: false, alwaysOnTop: true, acceptFirstMouse: true, title: 'Call',
    webPreferences: { preload: path.join(__dirname, '..', 'gen', 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  float.setAlwaysOnTop(true, 'floating');
  if (process.platform === 'darwin') float.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  const wc = float.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e) => e.preventDefault());
  float.on('closed', () => { float = null; drawn = false; });
  float.on('hide', () => { drawn = false; });
  let settle = null;
  float.on('move', () => { clearTimeout(settle); settle = setTimeout(snap, 220); });
  wc.on('did-finish-load', () => { wc.send('call:state', state()); wc.send('call:box', call && call.box); });
  return wc.loadURL('browser://ui/callfloat.html');
}
// In a corner of the screen, the one it was last pulled to
function place(area = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea) {
  const corner = M.store.data.callCorner || 'br';
  return {
    x: corner[1] === 'l' ? area.x + EDGE : area.x + area.width - SIZE.width - EDGE,
    y: corner[0] === 't' ? area.y + EDGE : area.y + area.height - SIZE.height - EDGE,
  };
}
function snap() {
  if (!shown()) return;
  const b = float.getBounds();
  const { workArea: a } = screen.getDisplayMatching(b);
  M.store.data.callCorner = (b.y + b.height / 2 < a.y + a.height / 2 ? 't' : 'b') + (b.x + b.width / 2 < a.x + a.width / 2 ? 'l' : 'r');
  M.store.save();
  const to = place(a);
  if (Math.abs(to.x - b.x) + Math.abs(to.y - b.y) > 2) float.setBounds({ ...SIZE, ...to }, true);
}

// Shows or hides it, whenever something about what is in front has changed
let looking = null;
function look() {
  if (looking || (!call && !shown())) return;
  looking = setTimeout(async () => {
    looking = null;
    const wanted = now() && !call.away && set('callFloat') && !onScreen(call.page);
    if (!wanted) {
      if (shown() && !hudTimer) { float.webContents.send('call:mode', 'gone'); setTimeout(() => { if (float && !(now() && !call.away && !onScreen(call.page))) float.hide(); }, 170); }
      return;
    }
    await appear('call');
  }, 160);
}
async function appear(mode) {
  clearTimeout(hudTimer);
  hudTimer = null;
  if (!float) await make();
  if (!float || !now()) return;
  if (!float.isVisible()) {
    float.setBounds({ ...SIZE, ...place() });
    if (process.env.OPERECS_TEST_BACKGROUND) float.setOpacity(0);
    float.showInactive();
  }
  float.webContents.send('call:mode', mode);
  if (mode === 'call' && !drawn && !call.page.popup) {
    drawn = true;
    float.webContents.executeJavaScript('floating.picture()', true).catch(() => { drawn = false; }); // true: getDisplayMedia needs a click
  }
}
// Muted by the key while the window is nowhere to be seen: it says so and leaves again
function hud() {
  if (!now() || onScreen(call.page)) return;
  appear('hud').then(() => {
    hudTimer = setTimeout(() => { hudTimer = null; if (float) float.webContents.send('call:mode', 'gone'); setTimeout(() => float && !hudTimer && float.hide(), 180); look(); }, 1500);
  }).catch(() => {});
}

// The floating window asking for a picture of the call's tab: nothing else (see onDisplayMediaRequest).
const mine = (wc) => !!float && !!wc && float.webContents === wc;
function displayRequest(wc, callback) {
  if (!mine(wc)) return false;
  callback(now() ? { video: call.page.wc.mainFrame } : null);
  return true;
}
const mayUse = (wc, permission) => mine(wc) && !!now() && (permission === 'display-capture' || permission === 'media');

function menu(w) {
  const { data } = M.store;
  const check = (label, k) => ({ label, type: 'checkbox', checked: data.settings[k] !== false, click: () => settings.set({ [k]: data.settings[k] === false }) });
  Menu.buildFromTemplate([
    { label: call && call.off.audio ? 'Unmute' : 'Mute', accelerator: M.getShortcutAccelerator('call-mute', KEY) || undefined, click: () => mute() },
    { label: 'Go to the Call', click: show },
    { label: 'Stop the Camera and Microphone', click: () => now() && M.stopCapture(call.page) },
    { type: 'separator' },
    check('Float the Call When It’s Not in Front', 'callFloat'),
    check('Hold Notifications During Calls', 'callQuiet'),
  ]).popup({ window: w.win });
}

function act(what) {
  if (what === 'mute') mute();
  else if (what === 'camera') camera();
  else if (what === 'show') show();
  else if (what === 'leave') leave();
  else if (what === 'away' && call) { call.away = true; look(); }
}

function init() {
  app.on('browser-window-focus', look);
  app.on('browser-window-blur', look);
  settings.on(['callFloat'], look);
  settings.on(['callQuiet'], (s) => now() && notifications.pause('call', s.callQuiet !== false));
  settings.on(['callMode'], (s) => { if (s.callMode === false) end(); });
}
const fromFloat = (e) => !!float && e.sender === float.webContents && e.senderFrame === e.sender.mainFrame;

module.exports = { act, begin, displayRequest, end, fromFloat, heard, hold, init, level, look, looks, mayUse, menu, mute, now, offFor, state };
