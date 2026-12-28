'use strict';

// Peek: Shift-click opens a link in a small window over the page. Esc or a click beside it closes
// it; "Open as Tab" (⌘↩) keeps it. The window's own page is the header (ui/peek.html); the site
// is a view below it, treated like any other pop-up (setupPopup in main.js: permissions, blocked
// addresses, its links). Names from main.js are reached through M (lib/context.js).

const path = require('path');
const { BrowserWindow, WebContentsView, ipcMain } = require('electron');
const { siteOf } = require('./urls');
const guide = require('./guide');
const M = require('./context');

const HEADER = 40; // also in ui/peek.html
const PRELOAD = path.join(__dirname, '..', 'gen', 'preload.js');
const peeks = new Map(); // the header's webContents id → peek

function open(tab, url, referrer) {
  const { w } = tab;
  if (!M.liveWindow(w)) return null;
  guide.used(w, 'peek');
  for (const p of [...peeks.values()]) if (p.w === w) p.close(); // one at a time
  const page = tab.view.getBounds();
  const frame = w.win.getContentBounds();
  const width = Math.max(420, Math.round(Math.min(page.width * 0.82, 1200)));
  const height = Math.max(320, Math.round(page.height * 0.88));
  const win = new BrowserWindow({
    parent: w.win, show: false, frame: false, minimizable: false, maximizable: false, fullscreenable: false,
    width, height, minWidth: 360, minHeight: 280,
    x: Math.round(frame.x + page.x + (page.width - width) / 2), y: Math.round(frame.y + page.y + (page.height - height) / 2),
    backgroundColor: M.canvasColor(w.private),
    webPreferences: { preload: PRELOAD, sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  const header = win.webContents;
  header.setWindowOpenHandler(() => ({ action: 'deny' }));
  header.on('will-navigate', (e) => e.preventDefault());
  const view = new WebContentsView({ webPreferences: { session: tab.wc.session, preload: PRELOAD, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: true } });
  const wc = view.webContents;
  win.contentView.addChildView(view);
  const fit = () => {
    const [cw, ch] = win.getContentSize();
    view.setBounds({ x: 0, y: HEADER, width: cw, height: Math.max(0, ch - HEADER) });
  };
  fit();
  win.on('resize', fit);

  const id = header.id;
  const close = () => !win.isDestroyed() && win.close();
  const keep = () => {
    if (win.isDestroyed()) return null;
    const nav = wc.navigationHistory;
    const entries = nav.getAllEntries().filter((e) => /^https?:/i.test(e.url)).map(({ url: u, title }) => ({ url: u, title }));
    const current = wc.getURL() || url;
    const index = entries.findLastIndex((e) => e.url === current);
    const made = M.createTab(w, current, { after: tab, account: tab.account || null, history: index >= 0 ? { entries, index, groupId: tab.groupId || null, workspace: tab.workspace } : null });
    close();
    return made;
  };
  const peek = { w, win, wc, close, keep };
  peeks.set(id, peek);

  const tell = (title) => !win.isDestroyed() && !header.isDestroyed() && header.send('peek', { host: siteOf(wc.getURL() || url) || url, title: title || '', loading: wc.isLoading() });
  M.setupPopup({ webContents: wc, host: win, isDestroyed: () => win.isDestroyed() || wc.isDestroyed(), setTitle: () => tell(wc.getTitle()) }, tab);
  wc.on('did-start-loading', () => tell(wc.getTitle()));
  wc.on('did-stop-loading', () => tell(wc.getTitle()));
  header.on('did-finish-load', () => tell(wc.getTitle()));

  const keys = (e, input) => {
    if (input.type !== 'keyDown') return;
    const cmd = process.platform === 'darwin' ? input.meta : input.control;
    const key = input.key.toLowerCase();
    if ((key === 'escape' && !input.isComposing) || (cmd && key === 'w')) close();
    else if (cmd && key === 'enter') keep();
    else return;
    e.preventDefault();
  };
  header.on('before-input-event', keys);
  wc.on('before-input-event', keys);
  const beside = () => close(); // a click on the window behind it
  w.win.on('focus', beside);
  win.on('closed', () => {
    peeks.delete(id);
    if (!w.win.isDestroyed()) w.win.removeListener('focus', beside);
    if (!wc.isDestroyed()) wc.close();
  });

  header.loadURL('browser://ui/peek.html');
  wc.loadURL(url, referrer && referrer.url ? { httpReferrer: referrer } : {}).catch(() => {});
  win.show();
  wc.focus();
  return peek;
}

function init() {
  ipcMain.on('peek:do', (e, what) => {
    const p = peeks.get(e.sender.id);
    if (!p || e.senderFrame !== e.sender.mainFrame) return;
    if (what === 'keep') p.keep();
    if (what === 'close') p.close();
  });
}

module.exports = { init, open, peeks };
