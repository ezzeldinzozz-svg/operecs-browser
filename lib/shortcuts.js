'use strict';

// Keyboard shortcuts (customizable in Settings) and the application menu
// Split out of main.js; names from main.js are reached through M (lib/context.js).

const { pathToFileURL } = require('url');
const { app, clipboard, dialog, Menu } = require('electron');
const { displayUrl, internalName, internalURL } = require('./urls');
const devices = require('./devices');
const hide = require('./hide');
const pdf = require('./pdf');
const pieces = require('./pieces');
const restyle = require('./restyle');
const fix = require('./fix');
const marks = require('./marks');
const video = require('./video');
const later = require('./later');
const burner = require('./burner');
const calls = require('./calls');
const replay = require('./replay');
const stepback = require('./stepback');
const settings = require('./settings');
const { awake, pageOf } = require('./tabs');
const guide = require('./guide');
const shelf = require('./shelf');
const split = require('./split');
const arrange = require('./arrange');
const M = require('./context');

// ---------------------------------------------------------------- keyboard shortcuts & application menu

const SHORTCUT_GROUPS = [
  {
    category: 'App',
    items: [
      { id: 'settings', label: 'Settings', defaultAcc: 'CmdOrCtrl+,', keywords: ['preferences', 'options', 'configure'] },
      { id: 'shortcuts-page', label: 'Keyboard Shortcuts', defaultAcc: 'CmdOrCtrl+/', keywords: ['hotkeys', 'keybindings', 'keys'] },
      { id: 'guide', label: 'Guide to Every Feature', defaultAcc: 'Alt+CmdOrCtrl+/', keywords: ['help', 'how to', 'features', 'learn', 'tips', 'tutorial', 'what can it do'] },
      { id: 'command-palette', label: 'Search Everything', defaultAcc: 'CmdOrCtrl+K', keywords: ['command palette', 'commands', 'actions', 'quick open'] },
    ],
  },
  {
    category: 'File',
    items: [
      { id: 'new-tab', label: 'New Tab', defaultAcc: 'CmdOrCtrl+T', keywords: ['open tab', 'create tab'] },
      { id: 'new-tab-right', label: 'New Tab to the Right', defaultAcc: 'Alt+CmdOrCtrl+T', keywords: ['adjacent tab', 'next to current'] },
      { id: 'new-window', label: 'New Window', defaultAcc: 'CmdOrCtrl+N', keywords: ['open window'] },
      { id: 'burner-tab', label: 'New Burner Tab', defaultAcc: 'Ctrl+Alt+T', keywords: ['disposable', 'forget', 'temporary', 'throwaway', 'private tab'] },
      { id: 'private-window', label: 'New Private Window', defaultAcc: 'CmdOrCtrl+Shift+N', keywords: ['incognito', 'private browsing'] },
      { id: 'reopen-tab', label: 'Reopen Closed Tab', defaultAcc: 'CmdOrCtrl+Shift+T', keywords: ['restore tab', 'undo close tab'] },
      { id: 'reopen-window', label: 'Reopen Closed Window', defaultAcc: 'CmdOrCtrl+Alt+Shift+T', keywords: ['restore window', 'undo close window'] },
      { id: 'open-file', label: 'Open File…', defaultAcc: 'CmdOrCtrl+O', keywords: ['local file', 'pdf', 'html'] },
      { id: 'focus-address', label: 'Open Location (Focus Address Bar)', defaultAcc: 'CmdOrCtrl+L', keywords: ['omnibox', 'url bar', 'search bar', 'address'] },
      { id: 'close-tab', label: 'Close Tab', defaultAcc: 'CmdOrCtrl+W', keywords: ['close current tab'] },
      { id: 'close-window', label: 'Close Window', defaultAcc: 'CmdOrCtrl+Shift+W', keywords: ['close browser window'] },
      { id: 'save-page', label: 'Save Page As…', defaultAcc: 'CmdOrCtrl+S', keywords: ['download page', 'html', 'pdf', 'mhtml'] },
      { id: 'import-browser', label: 'Import from Another Browser…', defaultAcc: '', keywords: ['import bookmarks', 'import history', 'chrome', 'safari', 'firefox', 'arc', 'brave', 'migrate', 'sign-ins', 'cookies'] },
      ...(M.isMac ? [{ id: 'share-page', label: 'Share Page…', defaultAcc: 'Ctrl+Alt+S', keywords: ['airdrop', 'send link', 'share'] }] : []),
      { id: 'print', label: 'Print…', defaultAcc: 'CmdOrCtrl+P', keywords: ['print page', 'pdf'] },
    ],
  },
  {
    category: 'Edit',
    items: [
      { id: 'copy-url', label: 'Copy Current URL', defaultAcc: 'CmdOrCtrl+Shift+C', keywords: ['copy link', 'copy address', 'url'] },
      { id: 'find', label: 'Find in Page…', defaultAcc: 'CmdOrCtrl+F', keywords: ['search page', 'find text'] },
      { id: 'find-next', label: 'Find Next Match', defaultAcc: 'CmdOrCtrl+G', keywords: ['next result', 'find forward'] },
      { id: 'find-prev', label: 'Find Previous Match', defaultAcc: 'CmdOrCtrl+Shift+G', keywords: ['previous result', 'find backward'] },
      { id: 'find-selection', label: 'Use Selection for Find', defaultAcc: 'CmdOrCtrl+E', keywords: ['selected text', 'find selection'] },
    ],
  },
  {
    category: 'View & Sidebar',
    items: [
      { id: 'vertical-tabs', label: 'Toggle Vertical Tabs Sidebar', defaultAcc: 'Alt+CmdOrCtrl+V', keywords: ['sidebar', 'vertical tabs', 'left tabs'] },
      { id: 'toggle-sidebar-collapse', label: 'Collapse or Expand Sidebar', defaultAcc: 'Ctrl+Shift+S', keywords: ['collapse sidebar', 'icons only', 'expand sidebar'] },
      { id: 'split-view', label: 'Split View (Side by Side)', defaultAcc: 'Alt+CmdOrCtrl+S', keywords: ['dual pane', 'side by side', 'split'] },
      { id: 'arrange', label: 'Arrange Pages (Up to Four)', defaultAcc: 'Alt+CmdOrCtrl+G', keywords: ['split', 'grid', 'layout', 'quad', 'four', 'three', 'columns', 'tile'] },
      { id: 'next-page', label: 'Next Page in the Split', defaultAcc: 'Ctrl+Alt+Right', keywords: ['split', 'other side', 'pane'] },
      { id: 'prev-page', label: 'Previous Page in the Split', defaultAcc: 'Ctrl+Alt+Left', keywords: ['split', 'other side', 'pane'] },
      { id: 'stop', label: 'Stop Loading Page', defaultAcc: M.isMac ? 'Cmd+.' : 'Esc', keywords: ['cancel load', 'stop'] },
      { id: 'reload', label: 'Reload Page', defaultAcc: 'CmdOrCtrl+R', keywords: ['refresh'] },
      { id: 'hard-reload', label: 'Hard Reload (Bypass Cache)', defaultAcc: 'CmdOrCtrl+Shift+R', keywords: ['force refresh', 'clear cache reload'] },
      { id: 'zoom-in', label: 'Zoom In', defaultAcc: 'CmdOrCtrl+Plus', keywords: ['enlarge', 'bigger', 'zoom plus'] },
      { id: 'zoom-out', label: 'Zoom Out', defaultAcc: 'CmdOrCtrl+-', keywords: ['shrink', 'smaller', 'zoom minus'] },
      { id: 'zoom-reset', label: 'Actual Size (Reset Zoom)', defaultAcc: 'CmdOrCtrl+0', keywords: ['100%', 'normal zoom', 'default zoom'] },
      { id: 'reader', label: 'Toggle Reader View', defaultAcc: 'Alt+CmdOrCtrl+R', keywords: ['reading mode', 'article', 'distraction free'] },
      { id: 'read-aloud', label: 'Read Page Aloud', defaultAcc: 'Alt+Shift+S', keywords: ['speech', 'text to speech', 'tts', 'listen', 'speak page'] },
      { id: 'translate', label: 'Translate Page', defaultAcc: 'Alt+Shift+T', keywords: ['language', 'translate'] },
      { id: 'screenshot', label: 'Take Screenshot', defaultAcc: 'CmdOrCtrl+Shift+S', keywords: ['capture page', 'screen capture', 'snapshot'] },
      { id: 'pip', label: 'Picture in Picture', defaultAcc: 'Alt+CmdOrCtrl+P', keywords: ['floating video', 'pip'] },
      { id: 'video-tools', label: 'Video Tools', defaultAcc: 'Alt+CmdOrCtrl+E', keywords: ['speed', 'faster', 'slower', 'loop', 'repeat', 'frame', 'timestamp', 'note', 'sponsor', 'youtube', 'film'] },
      { id: 'highlight', label: 'Highlighter', defaultAcc: 'CmdOrCtrl+Shift+U', keywords: ['highlight', 'mark', 'marker', 'annotate', 'underline', 'quote', 'pen'] },
      { id: 'cut-piece', label: 'Cut Out a Live Piece', defaultAcc: 'CmdOrCtrl+Shift+X', keywords: ['widget', 'keep an eye on', 'float', 'watch', 'pin part of a page', 'new tab'] },
      { id: 'restyle', label: 'Restyle This Site', defaultAcc: 'Alt+CmdOrCtrl+Y', keywords: ['theme', 'colors', 'font', 'dark', 'text size', 'custom css', 'appearance'] },
      { id: 'hide-element', label: 'Hide Something on This Page', defaultAcc: 'CmdOrCtrl+Shift+H', keywords: ['remove element', 'block element', 'hide for good', 'zap'] },
      ...(process.platform === 'darwin' ? [{ id: 'apple-passwords', label: 'Fill from Apple Passwords', defaultAcc: 'Alt+CmdOrCtrl+L', keywords: ['icloud', 'keychain', 'login', 'sign in', 'touch id'] }] : []),
      { id: 'record', label: 'Record This Tab (or Stop)', defaultAcc: '', keywords: ['screen recorder', 'video', 'film', 'capture'] },
      { id: 'hide-bars', label: 'Hide Toolbar and Tabs', defaultAcc: 'CmdOrCtrl+Shift+F', keywords: ['focus', 'zen', 'only the page', 'clean'] },
      { id: 'launcher', label: 'Launcher (in any app)', defaultAcc: 'CmdOrCtrl+Shift+Space', keywords: ['spotlight', 'quick', 'global', 'search'] },
      { id: 'routines', label: 'Routines', defaultAcc: 'Ctrl+Alt+O', keywords: ['schedule', 'automatic', 'every day', 'morning', 'timer', 'automation', 'recordings'] },
      { id: 'record-task', label: 'Record a Task to Repeat (or Stop)', defaultAcc: 'Ctrl+Alt+R', keywords: ['macro', 'automation', 'replay', 'repeat', 'automate', 'clicks'] },
      ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ id: `replay-${n}`, label: `Repeat Recorded Task ${n}`, defaultAcc: `Ctrl+Alt+${n}`, keywords: ['macro', 'replay', 'repeat'] })),
      { id: 'focus', label: 'Focus and Time per Site', defaultAcc: '', keywords: ['block sites', 'distraction', 'screen time', 'concentrate'] },
      { id: 'new-task', label: 'New Task', defaultAcc: 'Alt+CmdOrCtrl+K', keywords: ['todo', 'to-do', 'reminder', 'remind me', 'tasks'] },
      { id: 'notes', label: 'Notes', defaultAcc: 'Alt+CmdOrCtrl+N', keywords: ['notebook', 'markdown', 'write', 'satchel'] },
      { id: 'shelf', label: 'Shelf (Things to Drag Out Later)', defaultAcc: 'Alt+CmdOrCtrl+B', keywords: ['drop', 'drag', 'collect', 'pocket', 'files', 'pictures', 'clip', 'tray'] },
      { id: 'side-apps', label: 'Apps in the Side Panel', defaultAcc: 'Alt+CmdOrCtrl+A', keywords: ['sidebar', 'whatsapp', 'telegram', 'spotify', 'chatgpt', 'web panel', 'messenger'] },
      { id: 'page-check', label: 'Check This Page', defaultAcc: 'Alt+CmdOrCtrl+X', keywords: ['accessibility', 'a11y', 'social preview', 'open graph', 'meta', 'console errors', 'developer', 'audit', 'seo'] },
      { id: 'note-selection', label: 'Add Selection to Note', defaultAcc: 'Alt+CmdOrCtrl+Shift+N', keywords: ['clip', 'quote', 'notes'] },
      { id: 'markup-pdf', label: 'Mark Up PDF', defaultAcc: '', keywords: ['pdf', 'sign', 'signature', 'highlight', 'annotate', 'draw'] },
      { id: 'view-source', label: 'View Page Source', defaultAcc: 'Alt+CmdOrCtrl+U', keywords: ['html source', 'code'] },
      { id: 'point', label: 'Point and Fix (Your Own Site)', defaultAcc: 'Alt+CmdOrCtrl+F', keywords: ['claude code', 'feedback', 'annotate', 'localhost', 'developer', 'bug', 'design review'] },
      { id: 'device-mode', label: 'Device Mode (Phone & Tablet)', defaultAcc: 'CmdOrCtrl+Shift+M', keywords: ['mobile view', 'responsive', 'iphone', 'ipad', 'android', 'emulate device', 'tablet'] },
      { id: 'devtools', label: 'Open Developer Tools', defaultAcc: M.isMac ? 'Alt+Cmd+I' : 'F12', keywords: ['inspector', 'devtools', 'console'] },
      { id: 'devtools-inspect', label: 'Inspect Element', defaultAcc: 'Alt+CmdOrCtrl+C', keywords: ['element picker', 'dom inspect'] },
      { id: 'devtools-console', label: 'Developer Tools Console', defaultAcc: 'Alt+CmdOrCtrl+J', keywords: ['javascript console', 'devtools'] },
    ],
  },
  {
    category: 'History',
    items: [
      { id: 'back', label: 'Back', defaultAcc: M.isMac ? 'Cmd+[' : 'Alt+Left', keywords: ['previous page', 'navigate back'] },
      { id: 'forward', label: 'Forward', defaultAcc: M.isMac ? 'Cmd+]' : 'Alt+Right', keywords: ['next page', 'navigate forward'] },
      { id: 'home', label: 'Home Page', defaultAcc: M.isMac ? 'Ctrl+Cmd+H' : 'Alt+Home', keywords: ['go home', 'start page'] },
      { id: 'trails', label: 'Show Trails', defaultAcc: M.isMac ? 'Shift+Cmd+Y' : 'Ctrl+Shift+Y', keywords: ['history map', 'how did I get here', 'path'] },
      { id: 'history', label: 'Show History', defaultAcc: M.isMac ? 'Cmd+Y' : 'Ctrl+H', keywords: ['browsing history', 'recent pages'] },
      { id: 'clear-data', label: 'Clear Browsing Data…', defaultAcc: 'CmdOrCtrl+Shift+Backspace', keywords: ['clear history', 'delete history', 'clear cookies', 'delete cookies', 'clear cache', 'wipe history'] },
    ],
  },
  {
    category: 'Bookmarks, Downloads & Window',
    items: [
      { id: 'bookmark', label: 'Bookmark This Page', defaultAcc: 'CmdOrCtrl+D', keywords: ['star page', 'save bookmark'] },
      { id: 'save-later', label: 'Save Page for Later', defaultAcc: 'CmdOrCtrl+Shift+L', keywords: ['reading list', 'read later', 'save for later'] },
      { id: 'paper', label: 'Paper (Saved Pages as a Newspaper)', defaultAcc: 'CmdOrCtrl+Shift+P', keywords: ['newspaper', 'morning', 'read later', 'offline', 'listen', 'articles'] },
      { id: 'show-later', label: 'Show Saved for Later', defaultAcc: '', keywords: ['reading list', 'read later', 'saved pages'] },
      { id: 'bookmark-all', label: 'Bookmark All Tabs', defaultAcc: 'CmdOrCtrl+Shift+D', keywords: ['save all tabs', 'folder'] },
      { id: 'bookmarks-bar', label: 'Show or Hide Bookmarks Bar', defaultAcc: 'CmdOrCtrl+Shift+B', keywords: ['favorites bar', 'toggle bookmarks'] },
      { id: 'bookmarks', label: 'Bookmark Manager', defaultAcc: 'CmdOrCtrl+Shift+O', keywords: ['organize bookmarks', 'library'] },
      { id: 'downloads', label: 'Show Downloads', defaultAcc: M.isMac ? 'Alt+Cmd+L' : 'Ctrl+J', keywords: ['downloaded files', 'transfers'] },
      { id: 'extensions', label: 'Manage Extensions', defaultAcc: 'CmdOrCtrl+Shift+E', keywords: ['addons', 'plugins', 'chrome web store'] },
      { id: 'phone-remote', label: 'Phone Remote', defaultAcc: '', keywords: ['remote control', 'connect phone', 'shut down', 'turn off', 'sleep timer', 'qr'] },
      { id: 'task-manager', label: 'Task Manager', defaultAcc: 'Shift+Esc', keywords: ['memory usage', 'cpu', 'processes'] },
    ],
  },
  {
    category: 'Tab',
    items: [
      { id: 'next-tab', label: 'Select Next Tab', defaultAcc: M.isMac ? 'Cmd+Shift+]' : 'Ctrl+Tab', keywords: ['switch tab forward', 'cycle tab'] },
      { id: 'prev-tab', label: 'Select Previous Tab', defaultAcc: M.isMac ? 'Cmd+Shift+[' : 'Ctrl+Shift+Tab', keywords: ['switch tab backward', 'cycle tab'] },
      { id: 'next-workspace', label: 'Next Workspace', defaultAcc: '', keywords: ['space', 'switch workspace'] },
      { id: 'share-space', label: 'Share This Space', defaultAcc: 'Ctrl+Alt+P', keywords: ['shared', 'people', 'together', 'invite', 'collaborate', 'team', 'live', 'workspace'] },
      { id: 'prev-workspace', label: 'Previous Workspace', defaultAcc: '', keywords: ['space', 'switch workspace'] },
      { id: 'step-back', label: 'Step Back (Every Tab at a Glance)', defaultAcc: 'CmdOrCtrl+Shift+\\', keywords: ['tab overview', 'all tabs', 'mission control', 'zoom out', 'expose'] },
      { id: 'time-machine', label: 'Time Machine (Go Back to Earlier Tabs)', defaultAcc: 'Alt+CmdOrCtrl+\\', keywords: ['timeline', 'yesterday', 'earlier', 'lost tab', 'past'] },
      { id: 'tab-search', label: 'Search Open Tabs', defaultAcc: 'CmdOrCtrl+Shift+A', keywords: ['find tab', 'switch to tab'] },
      { id: 'duplicate-tab', label: 'Duplicate Tab', defaultAcc: 'CmdOrCtrl+Shift+K', keywords: ['clone tab', 'copy tab'] },
      { id: 'pin-tab', label: 'Pin or Unpin Tab', defaultAcc: '', keywords: ['pin tab', 'unpin tab'] },
      { id: 'call-mute', label: 'Mute Yourself in a Call (from any app)', defaultAcc: 'Ctrl+Alt+M', keywords: ['microphone', 'mic', 'meeting', 'zoom', 'meet', 'teams'] },
      { id: 'mute-tab', label: 'Mute or Unmute Tab', defaultAcc: 'Alt+CmdOrCtrl+M', keywords: ['silence tab', 'audio'] },
      { id: 'mute-site', label: 'Mute or Unmute Site', defaultAcc: '', keywords: ['silence domain', 'mute website'] },
      { id: 'close-other-tabs', label: 'Close Other Tabs', defaultAcc: '', keywords: ['close all except current'] },
      { id: 'close-tabs-right', label: 'Close Tabs to the Right', defaultAcc: '', keywords: ['close right tabs'] },
      { id: 'move-tab-window', label: 'Move Tab to New Window', defaultAcc: '', keywords: ['detach tab', 'tear off tab'] },
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((n) => ({
        id: `tab-${n}`,
        label: `Select Tab ${n}`,
        defaultAcc: `CmdOrCtrl+${n}`,
        keywords: ['select', `tab${n}`],
      })),
      { id: 'tab-9', label: 'Select Last Tab', defaultAcc: 'CmdOrCtrl+9', keywords: ['select', 'last tab', 'tab9'] },
    ],
  },
];

const SHORTCUT_DEFAULTS = Object.fromEntries(SHORTCUT_GROUPS.flatMap((g) => g.items.map((item) => [item.id, item.defaultAcc])));

let shortcutRecordingWc = null;
let lastShortcutExecTime = 0;
let lastShortcutExecId = '';

function isShortcutRecordingActive() {
  if (!shortcutRecordingWc) return false;
  if (shortcutRecordingWc.isDestroyed()) {
    shortcutRecordingWc = null;
    return false;
  }
  return true;
}

function getShortcutAccelerator(id, fallback = SHORTCUT_DEFAULTS[id] || '') {
  if (isShortcutRecordingActive()) return undefined;
  const map = M.store && M.store.data.settings.shortcuts;
  if (map && Object.prototype.hasOwnProperty.call(map, id)) {
    return map[id] || undefined;
  }
  return fallback || undefined;
}

function normalizeAccelerator(acc) {
  if (!acc || typeof acc !== 'string') return '';
  const rawParts = acc.split('+').map((p) => p.trim()).filter(Boolean);
  let cmd = false;
  let ctrl = false;
  let alt = false;
  let shift = false;
  let key = '';
  for (const part of rawParts) {
    const lower = part.toLowerCase();
    if (lower === 'cmdorctrl' || lower === 'commandorcontrol' || lower === 'cmd' || lower === 'command' || lower === 'meta') {
      if (M.isMac) cmd = true;
      else ctrl = true;
    } else if (lower === 'ctrl' || lower === 'control') {
      ctrl = true;
    } else if (lower === 'alt' || lower === 'option') {
      alt = true;
    } else if (lower === 'shift') {
      shift = true;
    } else {
      if (lower === 'plus') key = 'Plus';
      else if (lower === 'esc' || lower === 'escape') key = 'Escape';
      else if (lower === 'return' || lower === 'enter') key = 'Enter';
      else if (lower === 'arrowleft' || lower === 'left') key = 'Left';
      else if (lower === 'arrowright' || lower === 'right') key = 'Right';
      else if (lower === 'arrowup' || lower === 'up') key = 'Up';
      else if (lower === 'arrowdown' || lower === 'down') key = 'Down';
      else if (lower === 'space') key = 'Space';
      else if (lower === 'tab') key = 'Tab';
      else if (lower === 'backspace') key = 'Backspace';
      else if (lower === 'delete') key = 'Delete';
      else key = part.length === 1 ? part.toUpperCase() : part;
    }
  }
  if (!key) return '';
  const mods = [];
  if (cmd) mods.push('Cmd');
  if (ctrl) mods.push('Ctrl');
  if (alt) mods.push('Alt');
  if (shift) mods.push('Shift');
  return [...mods, key].join('+');
}

const INPUT_CODE_MAP = {
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  Space: 'Space',
  Tab: 'Tab',
  Enter: 'Enter',
  NumpadEnter: 'Enter',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Escape: 'Escape',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
};

function inputToNormalizedKey(input) {
  if (!input || input.type !== 'keyDown') return '';
  if (['Meta', 'Control', 'Alt', 'Shift'].includes(input.key)) return '';
  const hasMod = !!(input.meta || input.control || input.alt);
  const isFn = /^F\d+$/i.test(input.key || '');
  const isShiftEsc = !!(input.shift && (input.key === 'Escape' || input.code === 'Escape'));
  if (!hasMod && !isFn && !isShiftEsc) return '';
  let key = '';
  const code = input.code || '';
  if (/^Key[A-Z]$/.test(code)) key = code.slice(3);
  else if (/^Digit\d$/.test(code)) key = code.slice(5);
  else if (/^Numpad\d$/.test(code)) key = code.slice(6);
  else if (code === 'NumpadAdd') key = 'Plus';
  else if (code === 'NumpadSubtract') key = '-';
  else if (INPUT_CODE_MAP[code]) key = INPUT_CODE_MAP[code];
  else if (isFn) key = input.key.toUpperCase();
  else if (input.key && input.key.length === 1) key = input.key.toUpperCase();
  else return '';
  const mods = [];
  if (input.meta) mods.push('Cmd');
  if (input.control) mods.push('Ctrl');
  if (input.alt) mods.push('Alt');
  if (input.shift) mods.push('Shift');
  return [...mods, key].join('+');
}

async function openLocalFile(w) {
  const { canceled, filePaths } = await dialog.showOpenDialog(w.win, {
    properties: ['openFile'],
  });
  if (canceled || !filePaths[0] || !M.liveWindow(w)) return;
  const fileUrl = pathToFileURL(filePaths[0]).href;
  const tab = M.activeTab(w);
  if (tab && internalName(tab.wc.getURL()) === 'newtab') {
    tab.wc.loadURL(fileUrl).catch(() => {});
  } else {
    M.createTab(w, fileUrl);
  }
}

function copyCurrentUrl(w) {
  const tab = M.activeTab(w);
  if (!tab) return;
  const { url } = pageOf(tab);
  if (!url) return;
  clipboard.writeText(displayUrl(url) || url);
  M.showStatus(w, 'URL copied to clipboard');
  setTimeout(() => {
    if (M.liveWindow(w) && w.statusText === 'URL copied to clipboard') M.showStatus(w, '');
  }, 2500);
}

async function useSelectionForFind(w) {
  const tab = M.activeTab(w);
  if (!tab || tab.fullscreen) return;
  let selected = '';
  try {
    if (awake(tab)) {
      selected = String((await tab.wc.executeJavaScript('window.getSelection().toString()', true)) || '').trim();
    }
  } catch {}
  M.openFind(w);
  if (selected) {
    M.findInTab(tab, selected, { forward: true, newSession: true });
    M.sendTabs(w);
  }
}

function viewPageSource(w) {
  const tab = M.activeTab(w);
  if (!tab || tab.pending) return;
  const currentUrl = tab.wc.getURL();
  if (!currentUrl || currentUrl.startsWith('view-source:')) return;
  M.createTab(w, `view-source:${currentUrl}`, { after: tab });
}

function inspectElement(w) {
  const tab = M.activeTab(w);
  if (!awake(tab)) return;
  if (!tab.wc.isDevToolsOpened()) tab.wc.openDevTools();
  const bounds = tab.view.getBounds();
  tab.wc.inspectElement(Math.round(bounds.width / 2), Math.round(bounds.height / 2));
}

// Without a sidebar there is nothing to collapse: it comes first.
function toggleSidebarCollapse() {
  if (M.store.data.settings.verticalTabs) settings.toggle('verticalTabsCollapsed');
  else settings.set({ verticalTabs: true, verticalTabsCollapsed: false });
}

function openClearBrowsingData(w) {
  const url = internalURL('settings') + '#clear';
  const existing = w.tabs.find((t) => t.wc.getURL().startsWith(internalURL('settings')));
  if (existing) {
    M.selectTab(w, existing.id);
    existing.wc.loadURL(url).catch(() => {});
  } else {
    M.createTab(w, url);
  }
}

function runShortcutAction(id, targetWin = null) {
  const now = Date.now();
  if (id === lastShortcutExecId && now - lastShortcutExecTime < 65) return;
  lastShortcutExecId = id;
  lastShortcutExecTime = now;
  guide.usedCommand(targetWin || M.focusedWindow(), id);

  if (id === 'new-window') return M.createWindow();
  if (id === 'private-window') return M.createWindow({ private: true });
  if (id === 'call-mute') return calls.mute();
  if (id === 'burner-tab') return burner.open(targetWin || M.focusedWindow());
  if (id === 'vertical-tabs') return settings.toggle('verticalTabs');
  if (id === 'toggle-sidebar-collapse') return toggleSidebarCollapse();
  if (id === 'bookmarks-bar') return settings.toggle('showBookmarksBar');

  const w = (targetWin && M.liveWindow(targetWin) ? targetWin : null) || M.focusedWindow() || M.createWindow();
  const tab = M.activeTab(w);
  require('./welcome').tried(w, id);

  switch (id) {
    case 'settings':
      return M.openInternalPage(w, 'settings');
    case 'shortcuts-page':
      return M.openInternalPage(w, 'shortcuts');
    case 'guide':
      return M.openInternalPage(w, 'guide');
    case 'new-tab':
      return M.createTab(w, internalURL('newtab'));
    case 'new-tab-right': {
      const t = M.createTab(w, internalURL('newtab'));
      if (tab) M.moveTab(w, t.id, tab.id, true);
      return;
    }
    case 'reopen-tab':
      return M.reopenLastClosed(w);
    case 'reopen-window':
      return M.reopenClosedWindow();
    case 'open-file':
      return openLocalFile(w);
    case 'focus-address':
      return M.focusAddress(w);
    case 'close-tab':
      return M.closeActiveTabs(w);
    case 'close-window':
      return w.win.close();
    case 'save-page':
      return M.savePageAs(w);
    case 'share-page':
      return M.sharePage(w, tab);
    case 'print':
      return M.printTab(tab);
    case 'copy-url':
      return copyCurrentUrl(w);
    case 'find':
      return M.openFind(w);
    case 'find-next':
      return M.findStep(w, true);
    case 'find-prev':
      return M.findStep(w, false);
    case 'find-selection':
      return useSelectionForFind(w);
    case 'split-view':
      return split.toggle(w);
    case 'shelf':
      return shelf.toggle(w);
    case 'arrange':
      return arrange.show(w);
    case 'next-page':
      return split.step(w, 1);
    case 'prev-page':
      return split.step(w, -1);
    case 'stop':
      return awake(tab) && tab.wc.stop();
    case 'reload':
      return M.reloadTab(tab);
    case 'hard-reload':
      return M.reloadTab(tab, { ignoreCache: true });
    case 'zoom-in':
      return M.zoom(w, 0.5);
    case 'zoom-out':
      return M.zoom(w, -0.5);
    case 'zoom-reset':
      return M.zoom(w, 0);
    case 'reader':
      return M.toggleReader(w);
    case 'read-aloud':
      return M.toggleReadAloud(w);
    case 'translate':
      return M.toggleTranslatePage(w);
    case 'screenshot':
      return M.takeScreenshot(w, 'visible');
    case 'pip':
      return M.togglePip(tab);
    case 'video-tools':
      return video.start(w);
    case 'point':
      return fix.start(w);
    case 'highlight':
      return marks.start(w);
    case 'cut-piece':
      return pieces.startCutting(w);
    case 'restyle':
      return restyle.open(w);
    case 'hide-element':
      return hide.startPicker(w);
    case 'apple-passwords':
      return void require('./applepass').fill(M.activeTab(w));
    case 'record':
      return w.recording ? require('./recorder').stop(w) : void require('./recorder').start(w);
    case 'hide-bars':
      return M.toggleBare(w);
    case 'launcher':
      return M.store.data.settings.launcher === false ? undefined : require('./launcher').toggle();
    case 'focus':
      return void M.openInternalPage(w, 'focus');
    case 'new-task':
      return require('./todo').showPanel(w, true);
    case 'notes':
      return M.toggleNotes(w);
    case 'side-apps':
      return require('./sideapps').toggle(w);
    case 'page-check':
      return require('./pagecheck').toggle(w);
    case 'note-selection':
      return (
        awake(tab) &&
        tab.wc.executeJavaScriptInIsolatedWorld(1201, [{ code: 'String(getSelection())' }]).then((text) => M.addToNote(w, tab, text.trim()), () => {})
      );
    case 'markup-pdf':
      return pdf.open(w);
    case 'next-workspace':
      return M.stepWorkspace(w, 1);
    case 'share-space':
      return !w.private && !w.app && w.chromeView.webContents.send('shared:panel');
    case 'prev-workspace':
      return M.stepWorkspace(w, -1);
    case 'view-source':
      return viewPageSource(w);
    case 'import-browser':
      return M.openInternalPage(w, 'import');
    case 'device-mode':
      return devices.toggleDeviceMode(w);
    case 'devtools':
    case 'devtools-console':
      return awake(tab) && tab.wc.toggleDevTools();
    case 'devtools-inspect':
      return inspectElement(w);
    case 'back':
      return awake(tab) && tab.wc.navigationHistory.goBack();
    case 'forward':
      return awake(tab) && tab.wc.navigationHistory.goForward();
    case 'home':
      return M.goHome(w);
    case 'paper':
      return M.openInternalPage(w, 'paper');
    case 'routines':
      return M.openInternalPage(w, 'routines');
    case 'record-task':
      return replay.record(w);
    case 'trails':
      return M.openInternalPage(w, 'trails');
    case 'history':
      return M.openInternalPage(w, 'history');
    case 'clear-data':
      return openClearBrowsingData(w);
    case 'bookmark':
      return M.starPage(w);
    case 'command-palette':
      return require('./search').show(w);
    case 'save-later':
      return later.toggle(w);
    case 'show-later':
      w.chromeView.webContents.focus();
      return w.chromeView.webContents.send('later:show');
    case 'bookmark-all':
      return M.bookmarkAllTabs(w);
    case 'bookmarks':
      return M.openInternalPage(w, 'bookmarks');
    case 'downloads':
      return M.openInternalPage(w, 'downloads');
    case 'extensions':
      return M.openInternalPage(w, 'extensions');
    case 'phone-remote':
      return M.openSettingsSection(w, 'remote');
    case 'task-manager':
      return M.openInternalPage(w, 'tasks');
    case 'next-tab':
      return M.cycleTab(w, 1);
    case 'prev-tab':
      return M.cycleTab(w, -1);
    case 'step-back':
      return stepback.toggle(w);
    case 'time-machine':
      return stepback.goBack(w);
    case 'tab-search':
      return require('./search').show(w, 'tab');
    case 'duplicate-tab':
      return tab && M.duplicateTab(tab);
    case 'pin-tab':
      return tab && M.setPinned(tab, !tab.pinned);
    case 'mute-tab':
      return tab && M.toggleMute(tab);
    case 'mute-site':
      return tab && M.toggleSiteMute(tab);
    case 'close-other-tabs': {
      if (!tab) return;
      const vis = M.visibleTabs(w);
      if (vis.length > 1) M.closeTabs(w, (t) => t === tab || t.pinned || !vis.includes(t));
      return;
    }
    case 'close-tabs-right': {
      if (!tab) return;
      const vis = M.visibleTabs(w);
      const idx = vis.indexOf(tab);
      if (idx !== -1 && idx < vis.length - 1) M.closeTabs(w, (t) => !vis.includes(t) || vis.indexOf(t) <= idx || t.pinned);
      return;
    }
    case 'move-tab-window':
      return tab && w.tabs.length > 1 && M.moveTabToNewWindow(tab);
    default: {
      if (/^tab-[1-9]$/.test(id)) {
        const n = Number(id.slice(4));
        const vis = M.visibleTabs(w);
        const t = n === 9 ? vis[vis.length - 1] : vis[n - 1];
        if (t) M.selectTab(w, t.id);
      } else if (/^replay-[1-9]$/.test(id)) replay.byKey(Number(id.slice(7)), w);
    }
  }
}

const REPEATABLE_SHORTCUTS = new Set(['next-tab', 'prev-tab', 'find-next', 'find-prev', 'zoom-in', 'zoom-out']);

// `own`: actions that mean something else where this key was pressed (an app in the side panel)
function handleShortcutBeforeInput(w, event, input, own = {}) {
  if (!input || input.type !== 'keyDown' || isShortcutRecordingActive()) return;
  const norm = inputToNormalizedKey(input);
  if (!norm) return;

  let matchedId = '';
  for (const group of SHORTCUT_GROUPS) {
    for (const item of group.items) {
      const eff = getShortcutAccelerator(item.id, item.defaultAcc);
      if (!eff) continue;
      const targetNorm = normalizeAccelerator(eff);
      if (targetNorm === norm) {
        matchedId = item.id;
        break;
      }
      if (item.id === 'zoom-in' && targetNorm === (M.isMac ? 'Cmd+Plus' : 'Ctrl+Plus')) {
        if (norm === (M.isMac ? 'Cmd+=' : 'Ctrl+=') || norm === (M.isMac ? 'Cmd+Shift+=' : 'Ctrl+Shift+=')) {
          matchedId = 'zoom-in';
          break;
        }
      }
    }
    if (matchedId) break;
  }

  // Standard macOS / browser alternate shortcuts when not colliding with a custom binding
  if (!matchedId) {
    if (norm === 'Ctrl+Tab' || (M.isMac && norm === 'Cmd+Alt+Right')) matchedId = 'next-tab';
    else if (norm === 'Ctrl+Shift+Tab' || (M.isMac && norm === 'Cmd+Alt+Left')) matchedId = 'prev-tab';
    else if (M.isMac && norm === 'Cmd+Left') matchedId = 'back';
    else if (M.isMac && norm === 'Cmd+Right') matchedId = 'forward';
    else if (M.isMac && norm === 'Cmd+Shift+J') matchedId = 'downloads';
    else if (M.isMac && norm === 'Cmd+Alt+B') matchedId = 'bookmarks';
    else if (norm === 'F6') {
      event.preventDefault();
      M.cycleFocus(w);
      return;
    }
  }

  if (!matchedId) return;
  if (input.isAutoRepeat && !REPEATABLE_SHORTCUTS.has(matchedId)) {
    event.preventDefault();
    return;
  }
  event.preventDefault();
  if (Object.hasOwn(own, matchedId)) own[matchedId]();
  else runShortcutAction(matchedId, w);
}

function buildMenu() {
  require('./launcher').apply(); // its key may have changed
  clearTimeout(M.menuTimer);
  const inWindow = (fn) => () => {
    const w = M.focusedWindow() || M.createWindow();
    fn(w);
  };
  const open = (name) => inWindow((w) => M.openInternalPage(w, name));
  const acc = (id, fallback) => getShortcutAccelerator(id, fallback);
  const act = (id) => () => runShortcutAction(id);

  const template = [
    ...(M.isMac
      ? [
          {
            role: 'appMenu',
            submenu: [
              { label: `About ${M.DISPLAY_NAME}`, click: () => app.showAboutPanel() },
              { label: 'Check for Updates…', click: M.checkForUpdatesManually },
              { type: 'separator' },
              { label: 'Settings…', accelerator: acc('settings', 'CmdOrCtrl+,'), click: act('settings') },
              { type: 'separator' },
              { role: 'services' },
              { type: 'separator' },
              { label: `Hide ${M.DISPLAY_NAME}`, role: 'hide' },
              { role: 'hideOthers' },
              { role: 'unhide' },
              { type: 'separator' },
              { label: 'Quit Operecs', accelerator: 'Cmd+Q', click: M.userQuit },
            ],
          },
        ]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'New Tab', accelerator: acc('new-tab', 'CmdOrCtrl+T'), click: act('new-tab') },
        { label: 'New Tab to the Right', accelerator: acc('new-tab-right', 'Alt+CmdOrCtrl+T'), click: act('new-tab-right') },
        { label: 'New Window', accelerator: acc('new-window', 'CmdOrCtrl+N'), click: act('new-window') },
        { label: 'New Burner Tab', accelerator: acc('burner-tab', 'Ctrl+Alt+T'), click: act('burner-tab') },
        { label: 'New Private Window', accelerator: acc('private-window', 'CmdOrCtrl+Shift+N'), click: act('private-window') },
        { type: 'separator' },
        { label: 'Open File…', accelerator: acc('open-file', 'CmdOrCtrl+O'), click: act('open-file') },
        { label: 'Open Location…', accelerator: acc('focus-address', 'CmdOrCtrl+L'), click: act('focus-address') },
        { label: 'Switch Between Toolbar and Page', accelerator: isShortcutRecordingActive() ? undefined : 'F6', click: inWindow(M.cycleFocus) },
        { type: 'separator' },
        { label: 'Close Tab', accelerator: acc('close-tab', 'CmdOrCtrl+W'), click: act('close-tab') },
        { label: 'Close Window', accelerator: acc('close-window', 'CmdOrCtrl+Shift+W'), click: act('close-window') },
        { label: 'Reopen Closed Tab', accelerator: acc('reopen-tab', 'CmdOrCtrl+Shift+T'), click: act('reopen-tab') },
        { type: 'separator' },
        { label: 'Save Page As…', accelerator: acc('save-page', 'CmdOrCtrl+S'), click: act('save-page') },
        { label: 'Import from Another Browser…', accelerator: acc('import-browser', ''), click: act('import-browser') },
        { label: 'Print…', accelerator: acc('print', 'CmdOrCtrl+P'), click: act('print') },
        ...(M.isMac ? [{ label: 'Share…', accelerator: acc('share-page', 'Ctrl+Alt+S'), click: act('share-page') }] : []),
        { label: 'Install Site as App…', click: inWindow(M.installSiteAsApp) },
        { type: 'separator' },
        { label: 'Settings', accelerator: acc('settings', 'CmdOrCtrl+,'), click: act('settings') },
        { label: 'Extensions', accelerator: acc('extensions', 'CmdOrCtrl+Shift+E'), click: act('extensions') },
        ...(M.isMac ? [] : [{ type: 'separator' }, { label: 'Exit', accelerator: 'Ctrl+Q', click: M.userQuit }]),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'pasteAndMatchStyle', label: 'Paste as Plain Text', accelerator: 'CmdOrCtrl+Shift+V' },
        { role: 'selectAll' },
        { type: 'separator' },
        { label: 'Copy Current URL', accelerator: acc('copy-url', 'CmdOrCtrl+Shift+C'), click: act('copy-url') },
        { type: 'separator' },
        { label: 'Find…', accelerator: acc('find', 'CmdOrCtrl+F'), click: act('find') },
        { label: 'Find Next', accelerator: acc('find-next', 'CmdOrCtrl+G'), click: act('find-next') },
        { label: 'Find Previous', accelerator: acc('find-prev', 'CmdOrCtrl+Shift+G'), click: act('find-prev') },
        { label: 'Use Selection for Find', accelerator: acc('find-selection', 'CmdOrCtrl+E'), click: act('find-selection') },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Search Everything…', accelerator: acc('command-palette', 'CmdOrCtrl+K'), click: act('command-palette') },
        { type: 'separator' },
        { label: 'Stop', accelerator: acc('stop', M.isMac ? 'Cmd+.' : 'Esc'), click: act('stop') },
        { label: 'Reload', accelerator: acc('reload', 'CmdOrCtrl+R'), click: act('reload') },
        { label: 'Hard Reload', accelerator: acc('hard-reload', 'CmdOrCtrl+Shift+R'), click: act('hard-reload') },
        { type: 'separator' },
        { label: 'Reader Mode', accelerator: acc('reader', 'Alt+CmdOrCtrl+R'), click: act('reader') },
        {
          label: 'Vertical Tabs Sidebar',
          type: 'checkbox',
          checked: !!(M.store && M.store.data.settings.verticalTabs),
          accelerator: acc('vertical-tabs', 'Alt+CmdOrCtrl+V'),
          click: () => runShortcutAction('vertical-tabs'),
        },
        {
          label: 'Collapse Vertical Sidebar',
          type: 'checkbox',
          checked: !!(M.store && M.store.data.settings.verticalTabs && M.store.data.settings.verticalTabsCollapsed),
          accelerator: acc('toggle-sidebar-collapse', 'Ctrl+Shift+S'),
          click: () => runShortcutAction('toggle-sidebar-collapse'),
        },
        { label: 'Split View', accelerator: acc('split-view', 'Alt+CmdOrCtrl+S'), click: act('split-view') },
        { label: 'Arrange Pages…', accelerator: acc('arrange', 'Alt+CmdOrCtrl+G'), click: act('arrange') },
        { label: 'Video Tools', accelerator: acc('video-tools', 'Alt+CmdOrCtrl+E'), click: act('video-tools') },
        { label: 'Picture in Picture', accelerator: acc('pip', 'Alt+CmdOrCtrl+P'), click: act('pip') },
        { label: 'Hide or Show Toolbar and Tabs', accelerator: acc('hide-bars', 'CmdOrCtrl+Shift+F'), click: act('hide-bars') },
        { label: 'Focus…', accelerator: acc('focus', ''), click: act('focus') },
        { label: 'Routines…', accelerator: acc('routines', 'Ctrl+Alt+O'), click: act('routines') },
        {
          label: 'Repeat a Recorded Task',
          submenu: [
            { label: 'Record a Task (or Stop)', accelerator: acc('record-task', 'Ctrl+Alt+R'), click: act('record-task') },
            { type: 'separator' },
            ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({ label: (replay.list().find((r) => r.key === n) || {}).name || `Nothing Recorded for ${n}`, accelerator: acc(`replay-${n}`, `Ctrl+Alt+${n}`), click: act(`replay-${n}`) })),
          ],
        },
        { label: 'New Task…', accelerator: acc('new-task', 'Alt+CmdOrCtrl+K'), click: act('new-task') },
        { label: 'Notes', accelerator: acc('notes', 'Alt+CmdOrCtrl+N'), click: act('notes') },
        { label: 'Shelf', accelerator: acc('shelf', 'Alt+CmdOrCtrl+B'), click: act('shelf') },
        { label: 'Apps in the Side Panel', accelerator: acc('side-apps', 'Alt+CmdOrCtrl+A'), click: act('side-apps') },
        { label: 'Add Selection to Note', accelerator: acc('note-selection', 'Alt+CmdOrCtrl+Shift+N'), click: act('note-selection') },
        { label: 'Mark Up PDF', accelerator: acc('markup-pdf', ''), click: act('markup-pdf') },
        { label: 'Highlighter', accelerator: acc('highlight', 'CmdOrCtrl+Shift+U'), click: act('highlight') },
        { label: 'Cut Out a Live Piece…', accelerator: acc('cut-piece', 'CmdOrCtrl+Shift+X'), click: act('cut-piece') },
        { label: 'Restyle This Site…', accelerator: acc('restyle', 'Alt+CmdOrCtrl+Y'), click: act('restyle') },
        { label: 'Hide Something on This Page…', accelerator: acc('hide-element', 'CmdOrCtrl+Shift+H'), click: act('hide-element') },
        { type: 'separator' },
        { label: 'Read Page Aloud', accelerator: acc('read-aloud', 'Alt+Shift+S'), click: act('read-aloud') },
        { label: 'Translate Page', accelerator: acc('translate', 'Alt+Shift+T'), click: act('translate') },
        {
          label: 'Take Screenshot',
          submenu: [
            { label: 'Capture Visible Page', accelerator: acc('screenshot', 'CmdOrCtrl+Shift+S'), click: act('screenshot') },
            { label: 'Capture Selection…', click: inWindow((w) => M.takeScreenshot(w, 'selection')) },
            { label: 'Capture Full Page', click: inWindow((w) => M.takeScreenshot(w, 'full')) },
          ],
        },
        {
          label: 'Record',
          submenu: [
            { label: 'Record or Stop Recording This Tab', accelerator: acc('record', ''), click: act('record') },
            { label: 'Record an Area…', click: inWindow((w) => require('./recorder').pickArea(w)) },
          ],
        },
        { type: 'separator' },
        { label: 'Zoom In', accelerator: acc('zoom-in', 'CmdOrCtrl+Plus'), click: act('zoom-in') },
        { label: 'Zoom Out', accelerator: acc('zoom-out', 'CmdOrCtrl+-'), click: act('zoom-out') },
        { label: 'Actual Size', accelerator: acc('zoom-reset', 'CmdOrCtrl+0'), click: act('zoom-reset') },
        { type: 'separator' },
        { label: 'Task Manager', accelerator: acc('task-manager', 'Shift+Esc'), click: act('task-manager') },
        { label: 'View Page Source', accelerator: acc('view-source', 'Alt+CmdOrCtrl+U'), click: act('view-source') },
        { label: 'Device Mode', accelerator: acc('device-mode', 'CmdOrCtrl+Shift+M'), click: act('device-mode') },
        { label: 'Check This Page', accelerator: acc('page-check', 'Alt+CmdOrCtrl+X'), click: act('page-check') },
        { label: 'Point and Fix…', accelerator: acc('point', 'Alt+CmdOrCtrl+F'), click: act('point') },
        { label: 'Developer Tools', accelerator: acc('devtools', M.isMac ? 'Alt+Cmd+I' : 'F12'), click: act('devtools') },
        { label: 'Inspect Element', accelerator: acc('devtools-inspect', 'Alt+CmdOrCtrl+C'), click: act('devtools-inspect') },
        { label: 'Developer Tools Console', accelerator: acc('devtools-console', 'Alt+CmdOrCtrl+J'), click: act('devtools-console') },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'History',
      submenu: [
        { label: 'Time Machine', accelerator: acc('time-machine', 'Alt+CmdOrCtrl+\\'), click: act('time-machine') },
        { type: 'separator' },
        { label: 'Back', accelerator: acc('back', M.isMac ? 'Cmd+[' : 'Alt+Left'), click: act('back') },
        { label: 'Forward', accelerator: acc('forward', M.isMac ? 'Cmd+]' : 'Alt+Right'), click: act('forward') },
        { type: 'separator' },
        { label: 'Home', accelerator: acc('home', M.isMac ? 'Ctrl+Cmd+H' : 'Alt+Home'), click: act('home') },
        { type: 'separator' },
        { label: 'Show History', accelerator: acc('history', M.isMac ? 'Cmd+Y' : 'Ctrl+H'), click: act('history') },
        { label: 'Show Trails', accelerator: acc('trails', M.isMac ? 'Shift+Cmd+Y' : 'Ctrl+Shift+Y'), click: act('trails') },
        { label: 'Paper', accelerator: acc('paper', 'CmdOrCtrl+Shift+P'), click: act('paper') },
        { label: 'Show Downloads', accelerator: acc('downloads', M.isMac ? 'Alt+Cmd+L' : 'Ctrl+J'), click: act('downloads') },
        ...M.recentMenuItems(inWindow),
        { type: 'separator' },
        { label: 'Clear Browsing Data…', accelerator: acc('clear-data', 'CmdOrCtrl+Shift+Backspace'), click: act('clear-data') },
      ],
    },
    {
      label: 'Bookmarks',
      submenu: [
        { label: 'Bookmark This Page…', accelerator: acc('bookmark', 'CmdOrCtrl+D'), click: act('bookmark') },
        {
          label: 'Show Bookmarks Bar',
          type: 'checkbox',
          checked: !!(M.store && M.store.data.settings.showBookmarksBar),
          accelerator: acc('bookmarks-bar', 'CmdOrCtrl+Shift+B'),
          click: () => settings.toggle('showBookmarksBar'),
        },
        { label: 'Bookmark All Tabs…', accelerator: acc('bookmark-all', 'CmdOrCtrl+Shift+D'), click: act('bookmark-all') },
        { label: 'Bookmark Manager', accelerator: acc('bookmarks', 'CmdOrCtrl+Shift+O'), click: act('bookmarks') },
        { type: 'separator' },
        { label: 'Save Page for Later', accelerator: acc('save-later', 'CmdOrCtrl+Shift+L'), click: act('save-later') },
        { label: 'Show Saved for Later', accelerator: acc('show-later', ''), click: act('show-later') },
        ...M.bookmarkMenuItems(inWindow),
      ],
    },
    {
      label: 'Tab',
      submenu: [
        { label: 'Select Next Tab', accelerator: acc('next-tab', M.isMac ? 'Cmd+Shift+]' : 'Ctrl+Tab'), click: act('next-tab') },
        { label: 'Select Previous Tab', accelerator: acc('prev-tab', M.isMac ? 'Cmd+Shift+[' : 'Ctrl+Shift+Tab'), click: act('prev-tab') },
        { label: 'Next Workspace', accelerator: acc('next-workspace', ''), click: act('next-workspace') },
        { label: 'Share This Space…', accelerator: acc('share-space', 'Ctrl+Alt+P'), click: act('share-space') },
        { label: 'Previous Workspace', accelerator: acc('prev-workspace', ''), click: act('prev-workspace') },
        { label: 'Step Back', accelerator: acc('step-back', 'CmdOrCtrl+Shift+\\'), click: act('step-back') },
        { label: 'Search Open Tabs…', accelerator: acc('tab-search', 'CmdOrCtrl+Shift+A'), click: act('tab-search') },
        { type: 'separator' },
        { label: 'Duplicate Tab', accelerator: acc('duplicate-tab', 'CmdOrCtrl+Shift+K'), click: act('duplicate-tab') },
        { label: 'Pin or Unpin Tab', accelerator: acc('pin-tab', ''), click: act('pin-tab') },
        { label: 'Mute Yourself in a Call', accelerator: acc('call-mute', 'Ctrl+Alt+M'), click: act('call-mute') },
        { label: 'Mute or Unmute Tab', accelerator: acc('mute-tab', 'Alt+CmdOrCtrl+M'), click: act('mute-tab') },
        { label: 'Mute or Unmute Site', accelerator: acc('mute-site', ''), click: act('mute-site') },
        { label: 'Move Tab to New Window', accelerator: acc('move-tab-window', ''), click: act('move-tab-window') },
        { type: 'separator' },
        { label: 'Close Other Tabs', accelerator: acc('close-other-tabs', ''), click: act('close-other-tabs') },
        { label: 'Close Tabs to the Right', accelerator: acc('close-tabs-right', ''), click: act('close-tabs-right') },
        { type: 'separator' },
        ...require('./tidy').appMenu(),
        { type: 'separator' },
        ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => ({
          label: n === 9 ? 'Select Last Tab' : `Select Tab ${n}`,
          accelerator: acc(`tab-${n}`, `CmdOrCtrl+${n}`),
          click: act(`tab-${n}`),
        })),
      ],
    },
    ...(M.isMac ? [{ role: 'windowMenu' }] : []),
    {
      role: 'help',
      submenu: [
        { label: 'Guide to Every Feature', accelerator: acc('guide', 'Alt+CmdOrCtrl+/'), click: act('guide') },
        { label: 'Keyboard Shortcuts', accelerator: acc('shortcuts-page', 'CmdOrCtrl+/'), click: act('shortcuts-page') },
        { label: "What's New", click: open('whatsnew') },
        { label: 'Welcome to Operecs', click: inWindow((w) => require('./welcome').open(w)) },
        {
          label: 'Report a Problem…',
          click: inWindow((w) => M.createTab(w, 'https://github.com/ezzeldinzozz-svg/operecs-browser/issues/new')),
        },
        { label: 'Privacy', click: open('privacy') },
        { label: 'Open-Source Licenses', click: open('licenses') },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

module.exports = { SHORTCUT_GROUPS, buildMenu, getShortcutAccelerator, handleShortcutBeforeInput, runShortcutAction };
Object.defineProperty(module.exports, 'shortcutRecordingWc', { get: () => shortcutRecordingWc, set: (v) => (shortcutRecordingWc = v), enumerable: true });
