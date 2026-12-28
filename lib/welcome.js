'use strict';

// The welcome: a small window of its own that floats over the browser on the first run (and from
// Help → Welcome to Operecs, or browser://welcome). It's an ordinary Mac window: drag it anywhere,
// close it and it's over for good. The browser behind it is the real one, so what's picked shows
// there at once. Two see-through windows that let clicks pass help it: pop-ups that spill out
// around it (the swarm), and the dot that flies into the new tab's logo at the end.
// The page is pages/welcome.*, the see-through one pages/welcome-swarm.*.
// Names from main.js are reached through M (lib/context.js).

const path = require('path');
const { BrowserWindow, screen, systemPreferences } = require('electron');
const { internalName, internalURL } = require('./urls');
const M = require('./context');

const SHAPES = { large: { width: 860, height: 560 }, compact: { width: 820, height: 270 } };
const SPILL = { x: 300, y: 180 }; // how far the pop-ups reach out of the window (also in pages/welcome-swarm.js)
const FROM_BOTTOM = 28; // the compact one sits at the browser's lower edge, clear of what the keys open
const PRELOAD = path.join(__dirname, '..', 'gen', 'preload.js');
const quietly = process.env.OPERECS_TEST_BACKGROUND === '1'; // tests: painted, but never seen
const isMac = process.platform === 'darwin';

let now = null; // { win, w, shape, placed (in the browser window), swarm, feed, finishing }

const alive = (win) => !!win && !win.isDestroyed();
const still = () => systemPreferences.getAnimationSettings().prefersReducedMotion;
const round = (b) => Object.fromEntries(Object.entries(b).map(([k, v]) => [k, Math.round(v)]));
const prefs = (preload) => ({ ...(preload ? { preload } : {}), sandbox: true, contextIsolation: true, nodeIntegration: false });

// fn(0…1) about 60 times a second; ends early when the window goes away
function animate(win, ms, fn) {
  return new Promise((done) => {
    const start = Date.now();
    const step = () => {
      if (!alive(win)) return done();
      const t = ms ? Math.min(1, (Date.now() - start) / ms) : 1;
      fn(1 - (1 - t) ** 3);
      if (t < 1) setTimeout(step, 15);
      else done();
    };
    step();
  });
}

// a place counted from the browser window's corner (they move together)
const beside = (w, at) => {
  const b = w.win.getContentBounds();
  return { x: at.x - b.x, y: at.y - b.y };
};

function placeFor(w, shape) {
  const { width, height } = SHAPES[shape];
  const b = w.win.getContentBounds();
  const { workArea: a } = screen.getDisplayMatching(b);
  const y = shape === 'compact' ? b.y + b.height - height - FROM_BOTTOM : b.y + (b.height - height) / 2 + 16;
  return round({
    x: Math.min(Math.max(b.x + (b.width - width) / 2, a.x), a.x + a.width - width),
    y: Math.min(Math.max(y, a.y), a.y + a.height - height),
    width, height,
  });
}

function open(w) {
  if (now && alive(now.win)) {
    if (!quietly) now.win.focus();
    return now.win;
  }
  if (!M.liveWindow(w) || w.private || w.app) return null;
  const at = placeFor(w, 'large');
  const win = new BrowserWindow({
    ...at, show: false, title: 'Welcome to Operecs',
    ...(isMac ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 18, y: 18 } } : {}),
    resizable: false, maximizable: false, minimizable: false, fullscreenable: false,
    acceptFirstMouse: true, // the first press counts, even while the browser behind it is in front
    backgroundColor: '#ecebf1',
    webPreferences: prefs(PRELOAD),
  });
  const wc = win.webContents;
  now = { win, w, shape: 'large', placed: beside(w, at), swarm: null, feed: null, finishing: false };
  const mine = now;
  wc.setWindowOpenHandler(({ url }) => {
    if (internalName(url) && M.liveWindow(w)) M.createTab(w, url); // (the privacy page)
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.on('before-input-event', (e, input) => {
    const cmd = (isMac ? input.meta : input.control) && !input.alt && !input.shift;
    if (input.type !== 'keyDown' || !cmd || input.key.toLowerCase() !== 'w') return void (M.liveWindow(w) && M.handleShortcutBeforeInput(w, e, input));
    e.preventDefault(); // ⌘W is about this window, not the tab behind it
    win.close();
  });
  wc.on('render-process-gone', () => alive(win) && win.destroy());
  if (quietly) win.setOpacity(0);
  const along = () => alive(win) && win.destroy(); // it doesn't outlive its browser window
  w.win.once('closed', along);
  win.on('closed', () => {
    if (!w.win.isDestroyed()) w.win.removeListener('closed', along);
    clearInterval(mine.feed);
    clearTimeout(mine.late);
    if (alive(mine.swarm)) mine.swarm.destroy();
    if (now === mine) now = null;
  });
  // the page asks to be shown once it has drawn something; it doesn't get to wait forever
  mine.late = setTimeout(() => reveal(mine), 3000);
  wc.loadURL(internalURL('welcome'));
  return win;
}

function reveal(mine) {
  const { win, w } = mine;
  if (!alive(win) || mine.shown) return;
  clearTimeout(mine.late);
  if (M.liveWindow(w) && !w.win.isVisible()) return void (mine.late = setTimeout(() => reveal(mine), 80)); // the browser first
  mine.shown = true;
  const b = win.getBounds();
  const ms = still() ? 0 : 380;
  win.setOpacity(ms || quietly ? 0 : 1);
  if (M.liveWindow(w)) win.setParentWindow(w.win); // (not before: on the Mac that already shows it)
  if (quietly) return void win.showInactive();
  win.show();
  animate(win, ms, (k) => {
    win.setOpacity(k);
    win.setPosition(b.x, Math.round(b.y + 18 * (1 - k)));
  });
  // the blocks turn towards the pointer, wherever on the screen it is
  let last = '';
  mine.feed = setInterval(() => {
    if (!alive(win) || !win.isVisible()) return;
    const p = screen.getCursorScreenPoint();
    const at = win.getBounds();
    const key = `${p.x - at.x},${p.y - at.y}`;
    if (key !== last) win.webContents.send('welcome:pointer', { x: p.x - at.x, y: p.y - at.y });
    last = key;
  }, 33);
}

// Another size, from where it is: to its usual place, unless it was dragged somewhere else.
function reshape(shape) {
  const mine = now;
  if (!SHAPES[shape] || mine.shape === shape) return;
  mine.shape = shape;
  const from = mine.win.getBounds();
  const stood = beside(mine.w, from);
  const dragged = Math.hypot(stood.x - mine.placed.x, stood.y - mine.placed.y) > 24;
  let to = placeFor(mine.w, shape);
  if (dragged) {
    const { workArea: a } = screen.getDisplayMatching(from);
    const x = from.x + (from.width - to.width) / 2;
    const y = from.y + (from.height - to.height) / 2;
    to = round({ ...to, x: Math.min(Math.max(x, a.x), a.x + a.width - to.width), y: Math.min(Math.max(y, a.y), a.y + a.height - to.height) });
  }
  mine.placed = beside(mine.w, to);
  return animate(mine.win, still() ? 0 : 460, (k) => mine.shape === shape && mine.win.setBounds(round({
    x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k,
    width: from.width + (to.width - from.width) * k, height: from.height + (to.height - from.height) * k,
  })));
}

// A see-through window that's only there to be looked at.
function glass(parent, bounds, hash = '') {
  const g = new BrowserWindow({
    ...round(bounds), parent, show: false, frame: false, transparent: true, hasShadow: false, resizable: false, movable: false, focusable: false,
    minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, enableLargerThanScreen: true, roundedCorners: false,
    webPreferences: prefs(),
  });
  g.setIgnoreMouseEvents(true);
  g.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  g.webContents.on('will-navigate', (e) => e.preventDefault());
  if (quietly) g.setOpacity(0);
  g.setBounds(round(bounds));
  return { g, ready: g.webContents.loadURL(`${internalURL('welcome')}welcome-swarm.html${hash}`) };
}

// The pop-ups around the window. It's the window's child, so they come along when it's dragged.
async function swarm(on) {
  const mine = now;
  if (!on) {
    if (alive(mine.swarm)) mine.swarm.destroy();
    mine.swarm = null;
    return true;
  }
  if (alive(mine.swarm)) return offset(mine);
  const b = mine.win.getBounds();
  const { g, ready } = glass(mine.win, { x: b.x - SPILL.x, y: b.y - SPILL.y, width: b.width + 2 * SPILL.x, height: b.height + 2 * SPILL.y });
  mine.swarm = g;
  await ready.catch(() => {});
  if (!alive(g) || !alive(mine.win)) return false;
  g.showInactive();
  return offset(mine);
}
// where the window is inside the see-through one (the system may not let that hang off the screen)
function offset({ win, swarm: g }) {
  const real = g.getBounds();
  const at = win.getBounds();
  return { x: at.x - real.x, y: at.y - real.y };
}

// The end: the window fades, and its dot flies to the full stop of the logo on the new tab behind.
const DOT = "document.querySelector('main.newtab .wordmark .dot')";
async function finish(from) {
  const mine = now;
  if (mine.finishing) return;
  mine.finishing = true;
  const { win, w } = mine;
  const page = M.liveWindow(w) && M.activeTab(w);
  const run = (code) => page.wc.executeJavaScript(code).catch(() => null);
  let to = null;
  if (page && !page.pending && !page.wc.isDestroyed() && internalName(page.wc.getURL()) === 'newtab' && from && !still()) {
    to = await run(`(() => { livingBlocks.home(true); const d = ${DOT}; const r = d && d.getBoundingClientRect(); return r && r.width && r.top > 0 && r.bottom < innerHeight ? { x: r.x, y: r.y, width: r.width, height: r.height, color: getComputedStyle(d).fill } : null; })()`);
  }
  if (!alive(win)) return;
  if (!to) {
    if (page && !page.wc.isDestroyed()) run('livingBlocks.home(false)');
    await animate(win, still() ? 0 : 220, (k) => !quietly && win.setOpacity(1 - k));
    return alive(win) && win.destroy();
  }
  const a = win.getBounds();
  const b = w.win.getContentBounds();
  const box = { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y) };
  box.width = Math.max(a.x + a.width, b.x + b.width) - box.x;
  box.height = Math.max(a.y + a.height, b.y + b.height) - box.y;
  const { g, ready } = glass(w.win, box, '#fly');
  try {
    await ready;
    if (!alive(g) || !alive(win)) return;
    const real = g.getBounds();
    const view = page.view.getBounds();
    const zoom = page.wc.getZoomFactor();
    const start = { x: a.x + from.x - real.x, y: a.y + from.y - real.y, size: from.size, color: String(from.color) };
    const end = { x: b.x + view.x + (to.x + to.width / 2) * zoom - real.x, y: b.y + view.y + (to.y + to.height / 2) * zoom - real.y, width: to.width * zoom, height: to.height * zoom, color: to.color };
    await run(`${DOT}.style.visibility = 'hidden'`);
    g.showInactive();
    const landed = g.webContents.executeJavaScript(`fly(${JSON.stringify(start)}, ${JSON.stringify(end)})`);
    await animate(win, 260, (k) => !quietly && win.setOpacity(1 - k));
    if (alive(win)) win.hide();
    await Promise.race([landed.catch(() => {}), new Promise((r) => setTimeout(r, 2500))]);
  } catch (err) {
    console.error('Welcome:', err.message);
  } finally {
    await run(`(() => { const d = ${DOT}; d.style.visibility = ''; d.style.transformBox = 'fill-box'; d.style.transformOrigin = '50% 100%'; d.animate([{ transform: 'scale(1.5, .55)' }, { transform: 'scale(.8, 1.35)' }, { transform: 'scale(1.1, .92)' }, { transform: 'none' }], { duration: 420, easing: 'ease-out' }); setTimeout(() => livingBlocks.home(false), 900); return 1; })()`); // …and on it goes, down to the blocks
    if (alive(g)) g.destroy();
    if (alive(win)) win.destroy();
    if (M.liveWindow(w) && !quietly) w.win.focus();
  }
}

// What the page asks for. Opened in a tab instead, it becomes the window and the tab a new tab.
function act(who, what, value) {
  if (!who.welcome) {
    if (what === 'begin') {
      open(who.w);
      who.wc.loadURL(internalURL('newtab')).catch(() => {});
    }
    return null;
  }
  if (!now || !alive(now.win)) return null;
  if (what === 'begin') return void reshape('large') || true;
  if (what === 'ready') return void reveal(now);
  if (what === 'shape') return reshape(value);
  if (what === 'swarm') return swarm(!!value);
  if (what === 'finish') return void finish(value);
  if (what === 'close') return void now.win.close();
  return null;
}

// A shortcut was used: the page ticks off the ones it's showing. What they open is the browser's,
// so that comes to the front (this window keeps floating over it).
function tried(w, id) {
  if (!now || !alive(now.win) || now.w !== w) return;
  if (!quietly && now.win.isFocused()) w.win.focus();
  now.win.webContents.send('welcome:tried', id);
}

// for the guards in lib/ipc.js: its page may use what the browser's own tabs may
const owner = (wc) => (now && alive(now.win) && now.win.webContents === wc ? { w: now.w, wc, welcome: true } : null);

module.exports = { act, open, owner, tried, _now: () => now };
