'use strict';

// Picture in Picture windows a page fills itself (documentPictureInPicture), as Google Meet's floating
// call. Electron says it has them, but closes each at once, so capture-preload.js opens a pop-up named
// NAME instead and hands it to the page. Here it gets its looks: small, over every app, one per page,
// with the site's name in its title, and it never goes to an address of its own.

const { screen } = require('electron');
const { siteOf } = require('./urls');

const NAME = 'operecs-pip'; // also in capture-preload.js
const EDGE = 16;
const open = new Map(); // the page (webContents) -> its window
let last = null; // where it was the last time

const of = (wc) => { const p = open.get(wc); return p && !p.isDestroyed() ? p : null; };

// For setWindowOpenHandler: null when it's about another kind of window
function answer(wc, { frameName, url, features }) {
  if (frameName !== NAME) return null;
  if (url !== 'about:blank' || of(wc)) return { action: 'deny' };
  const { workArea: area } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const size = (k, d, most) => Math.round(Math.min(most * 0.8, Math.max(160, Number((new RegExp(`${k}=(\\d+)`).exec(features) || [])[1]) || d)));
  const [width, height] = [size('width', 360, area.width), size('height', 260, area.height)];
  const inside = last && last.x >= area.x && last.y >= area.y && last.x + width <= area.x + area.width && last.y + height <= area.y + area.height;
  return {
    action: 'allow',
    overrideBrowserWindowOptions: {
      width, height, useContentSize: true, minWidth: 160, minHeight: 120, ...(inside ? { x: last.x, y: last.y } : { x: area.x + area.width - width - EDGE, y: area.y + area.height - height - EDGE - 28 }),
      show: false, alwaysOnTop: true, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, autoHideMenuBar: true, acceptFirstMouse: true, backgroundColor: '#17161c',
      ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
    },
  };
}

// For did-create-window: true when it was one of these
function created(wc, win, { frameName }) {
  if (frameName !== NAME) return false;
  open.set(wc, win);
  const pwc = win.webContents;
  win.setAlwaysOnTop(true, 'floating');
  if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  const titled = () => !win.isDestroyed() && win.setTitle(siteOf(wc.isDestroyed() ? '' : wc.getURL()) || '');
  titled();
  pwc.on('page-title-updated', (e) => { e.preventDefault(); titled(); });
  pwc.on('will-navigate', (e) => e.preventDefault());
  pwc.setWindowOpenHandler(() => ({ action: 'deny' }));
  const gone = () => { if (!win.isDestroyed()) win.close(); };
  wc.once('destroyed', gone);
  wc.on('did-navigate', gone);
  win.on('moved', () => { last = win.getBounds(); });
  win.once('closed', () => {
    if (open.get(wc) === win) open.delete(wc);
    if (!wc.isDestroyed()) { wc.off('destroyed', gone); wc.off('did-navigate', gone); }
    require('./calls').smallClosed(wc);
  });
  win.showInactive();
  require('./calls').look();
  return true;
}

module.exports = { answer, created, of };
