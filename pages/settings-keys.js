'use strict';

// Settings → Keyboard shortcuts: a keyboard that shows what every key does with the modifiers you hold
// (or click), and the list, where each shortcut can be changed.

const CODE_KEYS = {
  BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backquote: '`', Minus: '-', Equal: '=',
  Space: 'Space', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete', Enter: 'Enter', Escape: 'Esc', ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
};
const isFKey = (k) => /^F([1-9]|1\d|2[0-4])$/.test(k);
function keyOfEvent(e) {
  const code = e.code || '';
  if (/^Key[A-Z]$/.test(code)) return code.slice(3);
  if (/^Digit\d$/.test(code)) return code.slice(5);
  if (isFKey(code)) return code;
  return CODE_KEYS[code] || (e.key && e.key.length === 1 ? e.key.toUpperCase() : e.key) || '';
}
function accOfEvent(e) {
  if (['Meta', 'Control', 'Alt', 'Shift', 'CapsLock'].includes(e.key)) return null;
  const key = keyOfEvent(e);
  const mods = [e.metaKey && 'CmdOrCtrl', e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean);
  return key && (mods.length || isFKey(key)) ? [...mods, key].join('+') : null;
}

const allCommands = () => latestShortcutGroups.flatMap((g) => g.items || []);
const accNow = (item) => (Object.hasOwn(customShortcuts, item.id) ? customShortcuts[item.id] || '' : item.defaultAcc || '');

// ---------------------------------------------------------------- the keyboard

// [key, width in keys, what's on it]
const BOARD = [
  [['`'], ['1'], ['2'], ['3'], ['4'], ['5'], ['6'], ['7'], ['8'], ['9'], ['0'], ['-'], ['='], ['Backspace', 1.6, 'delete']],
  [['Tab', 1.6, 'tab'], ...'QWERTYUIOP'.split('').map((k) => [k]), ['['], [']'], ['\\']],
  [['', 1.85, 'caps lock'], ...'ASDFGHJKL'.split('').map((k) => [k]), [';'], ["'"], ['Enter', 1.85, 'return']],
  [['Shift', 2.4, '⇧'], ...'ZXCVBNM'.split('').map((k) => [k]), [','], ['.'], ['/'], ['Shift', 2.4, '⇧']],
  [['Esc', 1, 'esc'], ['Ctrl', 1, '⌃'], ['Alt', 1, '⌥'], ['Cmd', 1.3, '⌘'], ['Space', 5.2, ''], ['Cmd', 1.3, '⌘'], ['Alt', 1, '⌥'], ['Left', 1, '←'], ['UpDown', 1, ''], ['Right', 1, '→']],
];
const MODS = ['Ctrl', 'Alt', 'Shift', 'Cmd'];
const boardBox = document.getElementById('board');
const readout = document.createElement('p');
readout.className = 'board-says';
let heldMods = new Set(); // held down on the real keyboard
let chosenMods = new Set(['Cmd']); // clicked here
let chosenKey = ''; // …a key: the list shows only what it does
let boardFilter = false; // the list follows the board only after a click on it

function key(name, wide = 1, label = name) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'k';
  b.style.setProperty('--w', wide);
  b.textContent = label;
  if (!name) return Object.assign(b, { disabled: true });
  b.dataset.key = name;
  if (MODS.includes(name)) b.classList.add('mod');
  return b;
}
for (const row of BOARD) {
  const r = document.createElement('div');
  r.className = 'k-row';
  for (const [name, wide, label] of row) {
    if (name === 'UpDown') {
      const two = document.createElement('span');
      two.className = 'k-two';
      two.append(key('Up', 1, '↑'), key('Down', 1, '↓'));
      r.append(two);
    } else r.append(key(name, wide, label));
  }
  boardBox.append(r);
}
boardBox.after(readout);

const modsNow = () => (heldMods.size ? heldMods : chosenMods);
const comboOf = (k, mods = modsNow()) => normalizeAcc([...mods, k].join('+'));
function drawBoard() {
  const mods = modsNow();
  const taken = new Map();
  for (const c of allCommands()) {
    const acc = normalizeAcc(accNow(c));
    if (acc) taken.set(acc, [...(taken.get(acc) || []), c]);
  }
  let lit = 0;
  for (const b of boardBox.querySelectorAll('.k[data-key]')) {
    if (b.classList.contains('mod')) {
      b.setAttribute('aria-pressed', String(mods.has(b.dataset.key)));
      continue;
    }
    const does = taken.get(comboOf(b.dataset.key));
    b.classList.toggle('lit', !!does);
    b.classList.toggle('on', boardFilter && b.dataset.key === chosenKey);
    b.dataset.does = does ? does.map((c) => c.label).join(', ') : '';
    b.setAttribute('aria-label', `${b.textContent || 'space'}${does ? `: ${b.dataset.does}` : ''}`);
    if (does) lit++;
  }
  boardBox.dataset.lit = String(lit);
  say();
}
function say(b = boardBox.querySelector('.k:hover:not(.mod)')) {
  const mods = modsNow();
  readout.textContent = '';
  if (b && b.dataset.does) {
    readout.append(capsEl(comboOf(b.dataset.key)), ` ${b.dataset.does}`);
  } else if (b && b.dataset.key && mods.size) {
    readout.append(capsEl(comboOf(b.dataset.key)), ' is free');
  } else {
    const n = Number(boardBox.dataset.lit);
    const caps = document.createElement('span');
    caps.className = 'caps';
    for (const [m, sign] of MOD_SIGNS) if (mods.has(m)) caps.append(Object.assign(document.createElement('kbd'), { textContent: browserAPI.keys(sign) }));
    readout.append(caps, `${mods.size ? ' and ' : ''}${n ? `a lit key: ${n} shortcut${n === 1 ? '' : 's'}` : 'any key: nothing yet, all free'}`);
  }
}
boardBox.addEventListener('pointerover', (e) => say(e.target.closest('.k:not(.mod)')));
boardBox.addEventListener('focusin', (e) => say(e.target.closest('.k:not(.mod)')));
boardBox.addEventListener('pointerleave', () => say(null));
boardBox.addEventListener('mousedown', (e) => e.preventDefault()); // (recording a shortcut goes on)
boardBox.addEventListener('click', (e) => {
  const b = e.target.closest('.k[data-key]');
  if (!b) return;
  const name = b.dataset.key;
  if (b.classList.contains('mod')) {
    if (!chosenMods.delete(name)) chosenMods.add(name);
    chosenKey = '';
    boardFilter = true;
  } else {
    boardFilter = !(boardFilter && chosenKey === name);
    chosenKey = boardFilter ? name : '';
  }
  renderShortcutsEditor();
});
const heldOf = (e) => new Set([e.metaKey && 'Cmd', e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift'].filter(Boolean));
function holding(e) {
  if (activeTabId !== 'shortcuts') return;
  const now = heldOf(e);
  if ([...now].join() === [...heldMods].join()) return;
  heldMods = now;
  drawBoard();
}

// ---------------------------------------------------------------- the list

let recording = null; // the id of the command waiting for its keys

function stopRecording() {
  if (!recording) return;
  recording = null;
  browserAPI.setShortcutRecording(false);
}
function record(id) {
  const again = recording === id;
  stopRecording();
  if (!again) {
    recording = id;
    browserAPI.setShortcutRecording(true);
  }
  renderShortcutsEditor();
}
async function saveShortcuts() {
  await browserAPI.setSetting('shortcuts', customShortcuts);
  renderShortcutsEditor();
  drawRowKeys();
}

function shortcutRow(item, sharers) {
  const row = document.createElement('div');
  row.className = 'set key-row';
  row.dataset.id = item.id;
  const text = document.createElement('span');
  const name = document.createElement('b');
  name.textContent = item.label;
  text.append(name);
  if (sharers.length) {
    const also = document.createElement('i');
    also.className = 'error';
    also.textContent = `Also used by ${sharers.map((c) => c.label).join(', ')}`;
    text.append(also);
  }
  const side = document.createElement('span');
  side.className = 'key-side';
  if (Object.hasOwn(customShortcuts, item.id)) {
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'plain';
    back.textContent = 'Restore';
    back.title = `Back to ${capsOf(item.defaultAcc).join('') || 'no shortcut'}`;
    back.addEventListener('click', () => {
      stopRecording();
      delete customShortcuts[item.id];
      saveShortcuts();
    });
    side.append(back);
  }
  const acc = accNow(item);
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'key-btn';
  if (recording === item.id) {
    btn.classList.add('recording');
    btn.textContent = 'Press the keys…';
  } else if (acc) btn.append(capsEl(acc));
  else {
    btn.classList.add('none');
    btn.textContent = 'Add';
  }
  btn.setAttribute('aria-label', `${item.label}: ${acc ? capsOf(acc).join(' ') : 'no shortcut'}. Change`);
  btn.addEventListener('click', (e) => (e.stopPropagation(), record(item.id)));
  side.append(btn);
  row.append(text, side);
  return row;
}

function renderShortcutsEditor() {
  const list = document.getElementById('shortcuts-list');
  const words = document.getElementById('shortcuts-search').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  document.getElementById('shortcuts-restore-all').hidden = !Object.keys(customShortcuts).length;

  const byAcc = new Map();
  for (const c of allCommands()) {
    const acc = normalizeAcc(accNow(c));
    if (acc) byAcc.set(acc, [...(byAcc.get(acc) || []), c]);
  }
  const wanted = (item, group) => {
    const acc = normalizeAcc(accNow(item));
    if (boardFilter && item.id !== recording) {
      const parts = acc.split('+');
      const key = parts.pop();
      if (chosenKey ? key !== chosenKey : !acc || [...chosenMods].sort().join() !== parts.sort().join()) return false;
    }
    const text = `${group.category} ${item.label} ${(item.keywords || []).join(' ')} ${capsOf(acc).join('')} ${acc}`.toLowerCase();
    return words.every((w) => text.includes(w));
  };

  const keep = window.scrollY;
  list.textContent = '';
  if (boardFilter) {
    const chip = document.createElement('p');
    chip.className = 'board-filter';
    if (chosenKey) chip.append('Everything on ', capsEl(chosenKey));
    else chip.append(chosenMods.size ? 'Only with ' : 'Only keys on their own', ...(chosenMods.size ? [Object.assign(capsEl(`${[...chosenMods].join('+')}+A`), {})] : []));
    if (!chosenKey && chosenMods.size) chip.querySelector('.caps').lastChild.remove();
    const all = document.createElement('button');
    all.type = 'button';
    all.textContent = 'Show all';
    all.addEventListener('click', () => {
      boardFilter = false;
      chosenKey = '';
      chosenMods = new Set(['Cmd']);
      renderShortcutsEditor();
    });
    chip.append(all);
    list.append(chip);
  }
  let shown = 0;
  for (const group of latestShortcutGroups) {
    const items = (group.items || []).filter((i) => wanted(i, group));
    if (!items.length) continue;
    shown += items.length;
    const box = document.createElement('div');
    box.className = 'group';
    const h = document.createElement('h3');
    h.textContent = group.category;
    const rows = document.createElement('div');
    rows.className = 'box tight';
    const others = (item) => (byAcc.get(normalizeAcc(accNow(item))) || []).filter((c) => c.id !== item.id);
    // tabs 1 to 8 and tasks 1 to 9 fold into one line, unless they're what was asked for
    const numbered = (i) => /^(tab|replay)-[1-9]$/.test(i.id);
    const folded = words.length || boardFilter ? [] : items.filter(numbered);
    for (const item of items) if (!folded.includes(item)) rows.append(shortcutRow(item, others(item)));
    if (folded.length) {
      const more = document.createElement('details');
      more.open = folded.some((i) => i.id === recording || Object.hasOwn(customShortcuts, i.id));
      const s = document.createElement('summary');
      s.append(Object.assign(document.createElement('b'), { textContent: folded[0].id.startsWith('tab') ? 'Select a tab by its number' : 'Repeat a recorded task by its number' }));
      s.append(Object.assign(document.createElement('i'), { textContent: `${capsOf(accNow(folded[0])).join('')} to ${capsOf(accNow(folded.at(-1))).join('')}` }));
      more.append(s, ...folded.map((i) => shortcutRow(i, others(i))));
      rows.append(more);
    }
    box.append(h, rows);
    list.append(box);
  }
  if (!shown) list.append(Object.assign(document.createElement('p'), { className: 'empty', textContent: boardFilter ? 'Nothing uses that yet.' : 'No shortcut by that name.' }));
  window.scrollTo(0, keep);
  drawBoard();
}

document.getElementById('shortcuts-search').addEventListener('input', () => {
  stopRecording();
  boardFilter = false;
  renderShortcutsEditor();
});
document.getElementById('shortcuts-restore-all').addEventListener('click', () => {
  stopRecording();
  customShortcuts = {};
  saveShortcuts();
});

window.addEventListener('keydown', (e) => {
  holding(e);
  if (!recording) return;
  e.preventDefault();
  e.stopPropagation();
  const id = recording;
  if (e.key === 'Escape') {
    stopRecording();
    return renderShortcutsEditor();
  }
  if ((e.key === 'Backspace' || e.key === 'Delete') && !heldOf(e).size) {
    stopRecording();
    customShortcuts[id] = '';
    return void saveShortcuts();
  }
  const acc = accOfEvent(e);
  if (!acc) return;
  stopRecording();
  const item = allCommands().find((c) => c.id === id);
  if (item && normalizeAcc(acc) === normalizeAcc(item.defaultAcc)) delete customShortcuts[id];
  else customShortcuts[id] = acc;
  saveShortcuts();
}, true);
window.addEventListener('keyup', holding, true);
window.addEventListener('mousedown', (e) => {
  if (!recording || e.target.closest('.recording, #board')) return;
  stopRecording();
  renderShortcutsEditor();
});
window.addEventListener('blur', () => {
  heldMods = new Set();
  const was = recording;
  stopRecording();
  if (was) renderShortcutsEditor();
  else if (activeTabId === 'shortcuts') drawBoard();
});
