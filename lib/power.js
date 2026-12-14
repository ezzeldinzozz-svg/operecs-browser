'use strict';

// Turning the computer off, restarting it, putting it to sleep or locking it, now or later, for
// the phone remote (lib/remote.js). Only the fixed commands below exist, run without a shell;
// nothing the phone sends ever becomes part of a command.
//
// Before anything but locking, a small always-on-top window counts down on the computer, so whoever
// sits at it can cancel. Shutting down is the system's normal shutdown: apps with unsaved work can
// still hold it up and ask.

const { execFile } = require('child_process');
const path = require('path');
const { BrowserWindow, powerSaveBlocker, screen } = require('electron');

const system32 = (file) => path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', file);
const psSuspend = "Add-Type -AssemblyName System.Windows.Forms; [void][System.Windows.Forms.Application]::SetSuspendState('Suspend', $false, $false)";
const tell = (what) => ['/usr/bin/osascript', ['-e', `tell application "System Events" to ${what}`]];
const COMMANDS = {
  win32: {
    shutdown: () => [system32('shutdown.exe'), ['/s', '/t', '0']],
    restart: () => [system32('shutdown.exe'), ['/r', '/t', '0']],
    sleep: () => [system32('WindowsPowerShell\\v1.0\\powershell.exe'), ['-NoProfile', '-NonInteractive', '-Command', psSuspend]],
    lock: () => [system32('rundll32.exe'), ['user32.dll,LockWorkStation']],
  },
  darwin: {
    shutdown: () => tell('shut down'), // macOS asks once to let Operecs control System Events
    restart: () => tell('restart'),
    sleep: () => ['/usr/bin/pmset', ['sleepnow']],
    lock: () => ['/usr/bin/pmset', ['displaysleepnow']], // locks when the Mac asks for a password after sleep
  },
  linux: {
    shutdown: () => ['/usr/bin/systemctl', ['poweroff']],
    restart: () => ['/usr/bin/systemctl', ['reboot']],
    sleep: () => ['/usr/bin/systemctl', ['suspend']],
    lock: () => ['/usr/bin/loginctl', ['lock-session']],
  },
};
const ACTIONS = ['shutdown', 'restart', 'sleep', 'lock'];
const COUNTDOWN = { shutdown: 60, restart: 60, sleep: 15, lock: 0 }; // seconds
const WORDS = { shutdown: 'shuts down', restart: 'restarts', sleep: 'goes to sleep', lock: 'locks' };
const MAX_DELAY = 24 * 60 * 60 * 1000;

let runCommand = (file, args, done) => execFile(file, args, { windowsHide: true, timeout: 20000 }, done);
let changed = () => {}; // told whenever the timer or countdown changes
let failed = () => {};
let timer = null; // { action, at?: Unix ms, media?: title, check? }
let timeout = null;
let awake = null;
let countdown = null; // { action, at, win }

function run(action) {
  const [file, args] = COMMANDS[process.platform][action]();
  runCommand(file, args, (err) => {
    if (err) failed(action, err);
  });
}

// When the time comes: count down on the computer's screen, then do it.
function begin(action) {
  cancel(true);
  if (!COUNTDOWN[action]) return run(action);
  const seconds = COUNTDOWN[action];
  const area = screen.getPrimaryDisplay().workArea;
  const [width, height] = [420, 190];
  const win = new BrowserWindow({
    width, height, x: Math.round(area.x + (area.width - width) / 2), y: area.y + 48,
    frame: false, resizable: false, minimizable: false, maximizable: false, fullscreenable: false, skipTaskbar: true,
    alwaysOnTop: true, show: false, title: 'Operecs', backgroundColor: '#0c0b10',
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'power' },
  });
  win.setAlwaysOnTop(true, 'screen-saver'); // above full-screen video
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  const mine = { action, at: Date.now() + seconds * 1000, win };
  countdown = mine;
  // the page has no scripts: its two buttons are links, caught here
  win.webContents.on('will-navigate', (e, url) => {
    e.preventDefault();
    if (countdown !== mine) return;
    cancel();
    if (url === 'https://now.invalid/') run(action);
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('closed', () => {
    if (countdown === mine) cancel();
  });
  win.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(countdownPage(action, seconds))}`).catch(() => {});
  win.once('ready-to-show', () => win.showInactive());
  timeout = setTimeout(() => {
    if (countdown !== mine) return;
    cancel();
    run(action);
  }, seconds * 1000);
  changed();
}

function countdownPage(action, seconds) {
  const what = process.platform === 'darwin' ? 'This Mac' : 'This computer';
  const now = { shutdown: 'Shut down now', restart: 'Restart now', sleep: 'Sleep now' }[action];
  return `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><style>
    @property --n { syntax: '<integer>'; inherits: false; initial-value: ${seconds}; }
    @keyframes n { to { --n: 0; } } @keyframes bar { to { transform: scaleX(0); } }
    body { margin: 0; height: 100vh; box-sizing: border-box; padding: 26px 28px; background: #0c0b10; color: #f2eff6; font: 15px/1.5 system-ui, sans-serif; display: flex; flex-direction: column; user-select: none; overflow: hidden; -webkit-app-region: drag; }
    h1 { margin: 0; font-size: 19px; font-weight: 600; } h1 b::after { counter-reset: n var(--n); content: counter(n); } h1 b { --n: ${seconds}; animation: n ${seconds}s linear forwards; font-variant-numeric: tabular-nums; }
    p { margin: 4px 0 0; color: #a8a3b2; } div { margin-top: auto; display: flex; gap: 10px; -webkit-app-region: no-drag; }
    a { flex: 1; text-align: center; padding: 10px; border-radius: 999px; text-decoration: none; color: #f2eff6; border: 1px solid #ffffff2b; } a:first-child { background: #f2eff6; color: #0c0b10; font-weight: 600; }
    i { position: fixed; inset: 0 0 auto; height: 3px; background: #9b6cff; transform-origin: left; animation: bar ${seconds}s linear forwards; }
  </style><i></i><h1>${what} ${WORDS[action]} in <b></b> s</h1><p>Asked for from your phone.</p>
  <div><a href="https://cancel.invalid/">Cancel</a><a href="https://now.invalid/">${now}</a></div>`;
}

// when: { minutes } from now, or { media: title, check } (check() resolves true once it has ended,
// null when what was playing is gone)
function schedule(action, when) {
  if (!ACTIONS.includes(action)) return;
  cancel(true);
  const minutes = Number(when && when.minutes) || 0;
  if (when && when.check) {
    const mine = { action, media: String(when.media || '') };
    timer = mine;
    const poll = async () => {
      const ended = await when.check().catch(() => false);
      if (timer !== mine) return;
      if (ended) return begin(action);
      if (ended === null) return cancel();
      timeout = setTimeout(poll, 2000);
    };
    timeout = setTimeout(poll, 2000);
  } else if (minutes > 0) {
    const delay = Math.min(MAX_DELAY, minutes * 60000);
    timer = { action, at: Date.now() + delay };
    timeout = setTimeout(() => begin(action), delay);
  } else return begin(action);
  // an idle computer would go to sleep and never reach the end of the timer
  awake = powerSaveBlocker.start('prevent-app-suspension');
  changed();
}

function cancel(quiet = false) {
  clearTimeout(timeout);
  timer = null;
  if (awake !== null) powerSaveBlocker.stop(awake);
  awake = null;
  const c = countdown;
  countdown = null;
  if (c && !c.win.isDestroyed()) c.win.destroy();
  if (!quiet) changed();
}

const state = () =>
  countdown ? { action: countdown.action, at: countdown.at, now: true } : timer ? { action: timer.action, at: timer.at || 0, media: timer.media || '' } : null;

module.exports = {
  ACTIONS,
  schedule,
  cancel,
  state,
  onChange: (fn) => (changed = fn),
  onFail: (fn) => (failed = fn),
  _test: { COMMANDS, setRunner: (fn) => (runCommand = fn), setCountdown: (a, s) => (COUNTDOWN[a] = s) },
};
