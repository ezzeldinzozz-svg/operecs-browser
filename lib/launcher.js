'use strict';

// The launcher: ⌘⇧Space in any app opens one search box over tabs, bookmarks, history, notes and
// commands, and adds tasks. It's the command palette's data (lib/palette.js) in a small window of
// its own (ui/launcher.html), a panel that doesn't bring the rest of Operecs forward until
// something is picked. Private windows are never listed. The key is a normal entry in Settings →
// Keyboard Shortcuts ("launcher"). Names from main.js are reached through M (lib/context.js).

const path = require('path');
const { BrowserWindow, globalShortcut, screen } = require('electron');
const notes = require('./notes');
const palette = require('./palette');
const today = require('./today');
const todo = require('./todo');
const { resolveInput } = require('./urls');
const M = require('./context');

const DEFAULT = 'CmdOrCtrl+Shift+Space';
const [WIDTH, HEIGHT] = [660, 440];
const NOBODY = { private: false, id: null }; // no window in particular: every normal tab counts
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
  win.setBounds({ x: Math.round(a.x + (a.width - WIDTH) / 2), y: Math.round(a.y + a.height * 0.2), width: WIDTH, height: HEIGHT });
  const go = () => win && win.webContents.send('launcher:open');
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', go);
  else go();
  if (process.env.OPERECS_TEST_BACKGROUND) return;
  win.show();
  win.focus();
}
const hide = () => win && !win.isDestroyed() && win.isVisible() && win.hide();
function toggle() {
  if (win && win.isVisible()) return hide();
  const w = M.focusedWindow();
  if (w) require('./welcome').tried(w, 'launcher');
  show();
}

async function items() {
  const all = palette.paletteItems(NOBODY);
  const list = (await notes.list().catch(() => [])).map((n) => ({ kind: 'note', id: n.file, title: n.title, sub: n.text.replace(/[#>*`_[\]-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 90) }));
  return { ...all, notes: list };
}

function run(kind, id, text) {
  if (kind === 'task') {
    hide(); // stays in the app you were in
    return !!todo.add(String(text));
  }
  hide();
  const w = M.showBrowser();
  if (kind === 'note') return today.openNote(w, String(id));
  if (kind === 'tab') {
    const tab = M.allTabs().find((t) => t.id === Number(id));
    if (tab && tab.w !== w) M.showWindow(tab.w);
    return palette.runPaletteItem(tab ? tab.w : w, kind, id);
  }
  // a page opens in a tab of its own: what was open stays
  if (kind === 'bookmark' || kind === 'history') return void M.createTab(w, String(id));
  if (kind === 'search') return void M.createTab(w, resolveInput(String(text)) || 'browser://newtab/');
  return palette.runPaletteItem(w, kind, id, text);
}

// With the last browser window goes this hidden one, which would keep the app running on Windows.
const drop = () => win && !win.isDestroyed() && win.destroy();

const isOurs = (wc) => !!win && !win.isDestroyed() && win.webContents === wc;
module.exports = { DEFAULT, apply, drop, hide, history: (text) => palette.paletteHistory(NOBODY, text), isOurs, items, run, show, status: () => ({ failed }), toggle, _window: () => win };
