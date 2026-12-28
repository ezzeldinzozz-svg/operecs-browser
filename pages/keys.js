'use strict';

// Keyboard shortcuts as people read them: "Alt+CmdOrCtrl+B" → ⌥ ⌘ B. Used by Settings, the Guide,
// What's new and the hints. (capsOf also runs in Node, for the tests.)

const KEY_SIGNS = {
  LEFT: '←', RIGHT: '→', UP: '↑', DOWN: '↓', BACKSPACE: '⌫', DELETE: '⌦', TAB: '⇥', ENTER: '↩', ESC: 'esc', SPACE: 'Space',
};
const MOD_SIGNS = [['Ctrl', '⌃'], ['Alt', '⌥'], ['Shift', '⇧'], ['Cmd', '⌘']]; // in the order macOS writes them

// One way of writing for each shortcut: "Cmd+Alt+B"
function normalizeAcc(acc) {
  if (!acc || typeof acc !== 'string') return '';
  const mods = new Set();
  let key = '';
  for (const part of acc.split('+').map((p) => p.trim()).filter(Boolean)) {
    const p = part.toLowerCase();
    if (['cmdorctrl', 'commandorcontrol', 'cmd', 'command', 'meta', 'super'].includes(p)) mods.add('Cmd');
    else if (p === 'ctrl' || p === 'control') mods.add('Ctrl');
    else if (p === 'alt' || p === 'option') mods.add('Alt');
    else if (p === 'shift') mods.add('Shift');
    else key = part;
  }
  if (!key) return '';
  const same = { ARROWLEFT: 'Left', ARROWRIGHT: 'Right', ARROWUP: 'Up', ARROWDOWN: 'Down', ESCAPE: 'Esc', RETURN: 'Enter', SPACEBAR: 'Space', PLUS: '=' };
  key = same[key.toUpperCase()] || (key.length === 1 ? key.toUpperCase() : key);
  return [...['Cmd', 'Ctrl', 'Alt', 'Shift'].filter((m) => mods.has(m)), key].join('+');
}

// ['⌥', '⌘', 'B']
function capsOf(acc) {
  const parts = normalizeAcc(acc).split('+').filter(Boolean);
  if (!parts.length) return [];
  const key = parts.pop();
  return [...MOD_SIGNS.filter(([m]) => parts.includes(m)).map(([, sign]) => sign), KEY_SIGNS[key.toUpperCase()] || key];
}

function capsEl(acc, cls = 'caps') {
  const box = document.createElement('span');
  box.className = cls;
  for (const cap of capsOf(acc)) {
    const k = document.createElement('kbd');
    k.textContent = browserAPI.keys(cap);
    box.append(k);
  }
  return box;
}

// The keys a command has now: the ones chosen in Settings, else its own. `s`: browserAPI.getSettings()
function accOf(s, id) {
  if (Object.hasOwn(s.shortcuts || {}, id)) return s.shortcuts[id] || '';
  for (const g of s.shortcutGroups || []) for (const c of g.items) if (c.id === id) return c.defaultAcc || '';
  return '';
}

if (typeof module !== 'undefined') module.exports = { accOf, capsOf, normalizeAcc };
