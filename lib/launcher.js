'use strict';

// The launcher: ⌘⇧Space in any app opens the search box (lib/search.js) in a small window of its own
// (ui/launcher.html), a panel that doesn't bring the rest of Operecs forward until something is picked.
// Private windows are never listed. The key is a normal entry in Settings → Keyboard Shortcuts
// ("launcher"). Names from main.js are reached through M (lib/context.js).

const path = require('path');
const { BrowserWindow, globalShortcut, screen } = require('electron');
const search = require('./search');
const M = require('./context');

const DEFAULT = 'CmdOrCtrl+Shift+Space';
const [WIDTH, HEIGHT] = [1300, 500]; // the box is 660 wide, in the middle; the rest is see-through
let win = null;
let taken = null; // the key we hold
let failed = false; // another app has it

// Called whenever the menu is rebuilt (start, a changed shortcut, the setting).
function apply() {
  const want = M.store && M.store.data.settings.launcher !== false ? M.getShortcutAccelerator('launcher', DEFAULT) : null;
  if (want === taken && !failed) return;
  if (taken) globalShortcut.unregister(taken);
  taken = null;
  failed = false;
  if (!want || process.env.OPERECS_TEST_BACKGROUND) return;
  try {
    failed = !globalShortcut.register(want, toggle);
  } catch {
    failed = true;
  }
  if (!failed) taken = want;
}

function make() {
  win = new BrowserWindow({
    ...(process.platform === 'darwin' ? { type: 'panel' } : {}),
    width: WIDTH, height: HEIGHT, show: false, frame: false, transparent: true, resizable: false, movable: true,
    minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true, hasShadow: false, alwaysOnTop: true,
    webPreferences: { preload: path.join(__dirname, '..', 'gen', 'preload.js'), sandbox: true, contextIsolation: true, nodeIntegration: false },
  });
  if (process.platform === 'darwin') win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true, skipTransformProcessType: true });
  const wc = win.webContents;
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e) => e.preventDefault());
  win.on('blur', hide);
  win.on('closed', () => (win = null));
  wc.loadURL('browser://ui/launcher.html');
  return win;
}
function show() {
  if (!win) make();
  const { workArea: a } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const width = Math.min(WIDTH, a.width);
  win.setBounds({ x: Math.round(a.x + (a.width - width) / 2), y: Math.round(a.y + a.height * 0.2), width, height: HEIGHT });
  const go = () => win && win.webContents.send('launcher:open');
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', go);
  else go();
  if (process.env.OPERECS_TEST_BACKGROUND) return;
  win.show();
  win.focus();
}
// The pointer is beside the box: clicks go to what's behind the window
const through = (on) => win && !win.isDestroyed() && win.setIgnoreMouseEvents(on, { forward: true });
const hide = () => win && !win.isDestroyed() && win.isVisible() && win.hide();
function toggle() {
  if (win && win.isVisible()) return hide();
  const w = M.focusedWindow();
  if (w) require('./welcome').tried(w, 'launcher');
  show();
}

// What was picked, in the browser: a page opens in a tab of its own, so what was open stays.
function run(row) {
  hide();
  const w = M.showBrowser();
  const there = row && row.kind === 'tab' && M.allTabs().find((t) => t.id === Number(row.id));
  if (there && there.w !== w) M.showWindow(there.w);
  return search.run(there ? there.w : w, null, row, 'tab');
}

// With the last browser window goes this hidden one, which would keep the app running on Windows.
const drop = () => win && !win.isDestroyed() && win.destroy();

const isOurs = (wc) => !!win && !win.isDestroyed() && win.webContents === wc;
module.exports = { DEFAULT, apply, drop, hide, isOurs, run, show, status: () => ({ failed }), through, toggle, _window: () => win };
