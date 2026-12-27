'use strict';

// Phone remote, second part: a touchpad and keyboard for the page in front, and the computer's own
// volume. Names from main.js are reached through M (lib/context.js).
//
// By default the touchpad works inside Operecs (the whole computer: lib/pointer.js, when the user
// turned that on and the phone asks for it). A pointer is drawn on the page in front
// (capture-preload.js, "remote:pointer") and clicks, scrolling and typing go to that page.

const { execFile } = require('child_process');
const { awake } = require('./tabs');
const M = require('./context');
const wholeComputer = require('./pointer');

const number = (v, min, max) => Math.min(max, Math.max(min, Number(v) || 0));

// The page in front: the active tab of the last browser window used (never a private one).
function frontTab() {
  const w = [M.focusedWindow(), ...M.windows].find((x) => x && !x.private && !x.agent && !x.app && !x.win.isDestroyed() && x.win.isVisible());
  const tab = w && M.activeTab(w);
  return awake(tab) ? tab : null;
}

const pointers = new WeakMap(); // tab -> { x, y } in the page's coordinates
function pointerOf(tab) {
  const { width, height } = tab.view.getBounds();
  let p = pointers.get(tab);
  if (!p) pointers.set(tab, (p = { x: Math.round(width / 2), y: Math.round(height / 2) }));
  p.x = Math.round(Math.min(width - 1, Math.max(0, p.x)));
  p.y = Math.round(Math.min(height - 1, Math.max(0, p.y)));
  return p;
}
const showPointer = (tab, p) => tab.wc.send('remote:pointer', { x: p.x, y: p.y });

const KEYS = { Enter: 'Enter', Backspace: 'Backspace', Tab: 'Tab', Escape: 'Escape', Space: 'Space', Up: 'Up', Down: 'Down', Left: 'Left', Right: 'Right' };

const COMMANDS = {
  pointer: ({ dx, dy }) => {
    const tab = frontTab();
    if (!tab) return;
    const p = pointerOf(tab);
    p.x += number(dx, -3000, 3000);
    p.y += number(dy, -3000, 3000);
    pointerOf(tab);
    tab.wc.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y });
    showPointer(tab, p);
  },
  click: ({ button }) => {
    const tab = frontTab();
    if (!tab) return;
    const p = pointerOf(tab);
    const b = button === 'right' ? 'right' : 'left';
    tab.wc.focus();
    tab.wc.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y, button: b, clickCount: 1 });
    tab.wc.sendInputEvent({ type: 'mouseUp', x: p.x, y: p.y, button: b, clickCount: 1 });
    showPointer(tab, p);
  },
  scroll: ({ dx, dy }) => {
    const tab = frontTab();
    if (!tab) return;
    const p = pointerOf(tab);
    // a finger moving up scrolls the page down, like a touchpad
    tab.wc.sendInputEvent({ type: 'mouseWheel', x: p.x, y: p.y, deltaX: -number(dx, -3000, 3000), deltaY: -number(dy, -3000, 3000) });
  },
  type: ({ text }) => {
    const tab = frontTab();
    const t = String(text || '').slice(0, 500);
    if (tab && t) tab.wc.insertText(t);
  },
  key: ({ key }) => {
    const tab = frontTab();
    const code = Object.hasOwn(KEYS, key) ? KEYS[key] : null;
    if (!tab || !code) return;
    tab.wc.sendInputEvent({ type: 'keyDown', keyCode: code });
    if (code === 'Space' || code === 'Enter') tab.wc.sendInputEvent({ type: 'char', keyCode: code === 'Space' ? ' ' : '\r' });
    tab.wc.sendInputEvent({ type: 'keyUp', keyCode: code });
  },
  // the computer's own volume: a level on the Mac; louder, quieter or mute on Windows
  'computer-volume': ({ to, step, mute }) => {
    if (process.platform === 'darwin') {
      const script = mute ? `set volume output muted not (output muted of (get volume settings))` : `set volume output volume ${Math.round(number(to, 0, 1) * 100)} without output muted`;
      execFile('/usr/bin/osascript', ['-e', script], { timeout: 4000 }, () => refreshVolume(true));
    } else if (process.platform === 'win32') {
      const key = mute ? 173 : Number(step) > 0 ? 175 : 174; // volume mute / up / down keys, 2% each
      const times = mute ? 1 : Math.round(number(Math.abs(step), 1, 25));
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `$w = New-Object -ComObject WScript.Shell; 1..${times} | % { $w.SendKeys([char]${key}) }`], { timeout: 6000, windowsHide: true }, () => {});
    }
  },
};

// The Mac's volume, read now and then for the phone's slider (null elsewhere: Windows can only step).
let volume = null; // { level: 0..1, muted }
let readAt = 0;
function refreshVolume(force) {
  if (process.platform !== 'darwin' || (!force && Date.now() - readAt < 5000)) return;
  readAt = Date.now();
  execFile('/usr/bin/osascript', ['-e', 'set v to get volume settings', '-e', 'return (output volume of v as text) & "," & (output muted of v as text)'], { timeout: 4000 }, (err, out) => {
    const [level, muted] = String(out || '').trim().split(',');
    if (!err && Number.isFinite(Number(level))) volume = { level: Number(level) / 100, muted: muted === 'true' };
  });
}
function computerVolume() {
  refreshVolume(false);
  return process.platform === 'darwin' ? volume : process.platform === 'win32' ? { steps: true } : null;
}

for (const c of ['pointer', 'click', 'scroll', 'type', 'key']) {
  const inPage = COMMANDS[c];
  COMMANDS[c] = (args) => wholeComputer.run(c, args) || inPage(args);
}

module.exports = { COMMANDS, computerVolume };
