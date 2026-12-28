'use strict';

// The highlighter (lib/marks.js): a pen for the text of any page. What it marks stays marked: a mark is
// kept as its words and the words around it, and found again when the page is opened the next time, also
// when the page has changed around it. The page itself is never touched: marks are painted by the
// browser (CSS highlights), only the stroke of the pen is drawn over the page.

const { button, calm, clamp, icon, layer, make } = require('./kit');
const { ipc, webFrame } = globalThis.operecsPage;

const INKS = { honey: [255, 200, 0], fern: [40, 200, 110], rose: [255, 84, 140], violet: [150, 100, 255] };
const NAMES = { honey: 'Honey', fern: 'Fern', rose: 'Rose', violet: 'Violet' };
const STRONG = { honey: [0.46, 0.34], fern: [0.36, 0.32], rose: [0.32, 0.38], violet: [0.3, 0.46] }; // on a light and on a dark page
const solid = (ink) => `rgb(${INKS[ink]})`;
const wash = (ink, dark) => `rgba(${INKS[ink]}, ${STRONG[ink][dark ? 1 : 0]})`;
const MOST = 6000; // characters in one mark
const AROUND = 40; // characters kept from before and after it

const ICONS = {
  note: ['M3 3.750a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v5.500l-3.750 4H4a1 1 0 0 1-1-1z', 'M9.250 13v-3a.750.750 0 0 1 .750-.750h3'],
  copy: ['M5.750 5.750h7.500v7.500h-7.500z', 'M10.250 5.500V2.750h-7.500v7.500H5.500'],
  bin: ['M2.750 4.500h10.500M6.250 4.250v-1.500h3.500v1.500M4 4.500l.600 8.750h6.800L12 4.500'],
  list: ['M3 4h10M3 8h10M3 12h6'],
};

const marks = new Map(); // id -> { mark, range | null }
let ink = 'honey'; // the last one used
let painted = false;

// ---------------------------------------------------------------- finding words in a page

// All text of the page without its spaces and line breaks, and which text node each part of it is from
function textOf() {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement && !/^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|TEMPLATE|OPTION)$/.test(n.parentElement.tagName) && /\S/.test(n.data) ? 1 : 2) });
  const nodes = [];
  const starts = [];
  const parts = [];
  let length = 0;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const t = n.data.replace(/\s+/g, '');
    nodes.push(n);
    starts.push(length);
    parts.push(t);
    length += t.length;
  }
  return { nodes, starts, all: parts.join(''), length };
}
function nodeAt(text, at) { // the text node the at-th character is in
  let [a, b] = [0, text.nodes.length - 1];
  while (a < b) {
    const m = (a + b + 1) >> 1;
    if (text.starts[m] <= at) a = m;
    else b = m - 1;
  }
  return a;
}
function offsetIn(node, n) { // where its n-th character that isn't a space is
  const { data } = node;
  for (let i = 0; i < data.length; i++) if (!/\s/.test(data[i]) && n-- === 0) return i;
  return data.length;
}
function rangeOf(text, from, to) {
  if (!(from >= 0 && to > from && to <= text.length)) return null;
  const [a, b] = [nodeAt(text, from), nodeAt(text, to - 1)];
  const range = document.createRange();
  range.setStart(text.nodes[a], offsetIn(text.nodes[a], from - text.starts[a]));
  range.setEnd(text.nodes[b], offsetIn(text.nodes[b], to - 1 - text.starts[b]) + 1);
  return range;
}
function placeOf(text, range) { // [from, to] of a selection
  const touched = [];
  text.nodes.forEach((n, i) => { if (range.intersectsNode(n)) touched.push(i); });
  if (!touched.length) return null;
  const count = (i, offset) => text.starts[i] + text.nodes[i].data.slice(0, offset).replace(/\s+/g, '').length;
  const [a, b] = [touched[0], touched.at(-1)];
  const from = count(a, text.nodes[a] === range.startContainer ? range.startOffset : 0);
  const to = count(b, text.nodes[b] === range.endContainer ? range.endOffset : text.nodes[b].length);
  return to > from ? [from, to] : null;
}
const alike = (a, b) => { let n = 0; while (n < a.length && n < b.length && a[n] === b[n]) n++; return n; };
const back = (s) => [...s].reverse().join('');

function find(text, m) {
  let best = null;
  const weigh = (from, to) => {
    const score = alike(back(text.all.slice(Math.max(0, from - AROUND), from)), back(m.before)) + alike(text.all.slice(to, to + AROUND), m.after) - Math.min(20, Math.abs(from - m.at) / 500);
    if (!best || score > best.score) best = { from, to, score };
  };
  for (let i = text.all.indexOf(m.exact), n = 0; i >= 0 && n < 200; i = text.all.indexOf(m.exact, i + 1), n++) weigh(i, i + m.exact.length);
  if (!best && m.exact.length > 60) { // something in the middle was rewritten: how it begins and ends will do
    const [head, tail] = [m.exact.slice(0, 24), m.exact.slice(-24)];
    for (let i = text.all.indexOf(head), n = 0; i >= 0 && n < 50; i = text.all.indexOf(head, i + 1), n++) {
      const end = text.all.indexOf(tail, i + 24);
      const long = end + 24 - i;
      if (end > 0 && long > m.exact.length * 0.6 && long < m.exact.length * 1.5) weigh(i, end + 24);
    }
  }
  return best && rangeOf(text, best.from, best.to);
}

// ---------------------------------------------------------------- painting

function onDark(range) { // is the writing there light, so the ground dark?
  const el = range.startContainer.parentElement;
  const [r, g, b] = (el && getComputedStyle(el).color.match(/[\d.]+/g) || [0, 0, 0]).map(Number);
  return /^rgb/.test(getComputedStyle(el).color) ? r * 0.3 + g * 0.59 + b * 0.11 > 140 : matchMedia('(prefers-color-scheme: dark)').matches;
}
// Chromium takes the colors of highlights and of the selection only from the page's own style sheets, so
// this one joins them, in memory; a page that sets its list anew gets it again with the next paint.
const sheet = new CSSStyleSheet();
let selection = '';
function wear() {
  if (!document.adoptedStyleSheets.includes(sheet)) document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
}
function selecting(color) { // the color of the selection while the pen is out
  if (selection) sheet.deleteRule(sheet.cssRules.length - 1);
  selection = color;
  if (color) sheet.insertRule(`::selection { background-color: ${color} !important; }`, sheet.cssRules.length);
  wear();
}
function paint(but = null) {
  if (!painted) {
    painted = true;
    const rules = Object.keys(INKS).flatMap((k) => [false, true].map((dark) => `::highlight(operecs-${k}${dark ? '-dark' : ''}) { background-color: ${wash(k, dark)}; }`));
    rules.push('::highlight(operecs-noted) { text-decoration: underline 2px rgba(150, 100, 255, .9); }');
    rules.forEach((r, i) => sheet.insertRule(r, i));
  }
  wear();
  const sets = new Map();
  const into = (name, range) => { if (!sets.has(name)) sets.set(name, new Highlight()); sets.get(name).add(range); };
  for (const { mark, range } of marks.values()) {
    if (!range || range.collapsed || mark.id === but) continue;
    into(`operecs-${mark.ink}${onDark(range) ? '-dark' : ''}`, range);
    if (mark.note) into('operecs-noted', range);
  }
  for (const k of Object.keys(INKS)) for (const name of [`operecs-${k}`, `operecs-${k}-dark`]) if (sets.has(name)) CSS.highlights.set(name, sets.get(name)); else CSS.highlights.delete(name);
  if (sets.has('operecs-noted')) CSS.highlights.set('operecs-noted', sets.get('operecs-noted')); else CSS.highlights.delete('operecs-noted');
}

// The lines a mark covers on the screen
function linesOf(range) {
  const lines = [];
  for (const r of range.getClientRects()) {
    if (r.width < 1 || r.height < 4) continue;
    const l = lines.find((x) => Math.min(x.bottom, r.bottom) - Math.max(x.top, r.top) > Math.min(x.bottom - x.top, r.height) * 0.6 && r.left - x.right < 12 && x.left - r.right < 12);
    if (l) Object.assign(l, { left: Math.min(l.left, r.left), right: Math.max(l.right, r.right), top: Math.min(l.top, r.top), bottom: Math.max(l.bottom, r.bottom) });
    else lines.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
  }
  return lines;
}

// The pen goes over the words, line by line; then the browser's own paint takes its place
async function stroke(id) {
  const it = marks.get(id);
  if (!it || !it.range) return paint();
  const lines = linesOf(it.range).filter((l) => l.bottom > 0 && l.top < innerHeight);
  if (calm() || !lines.length) return paint();
  paint(id);
  const dark = onDark(it.range);
  const l = layer({ css: '.line { position: fixed; }' });
  l.host.style.setProperty('mix-blend-mode', dark ? 'screen' : 'multiply', 'important');
  const widths = lines.map((x) => x.right - x.left);
  const speed = Math.max(1.7, widths.reduce((a, b) => a + b, 0) / 620); // px a millisecond
  let at = 0;
  const strokes = lines.map((x, i) => {
    const e = make('div', 'line');
    Object.assign(e.style, { left: `${x.left}px`, top: `${x.top}px`, width: `${widths[i]}px`, height: `${x.bottom - x.top}px`, background: wash(it.mark.ink, dark) });
    l.add(e);
    const time = widths[i] / speed;
    const a = e.animate([{ clipPath: 'polygon(0 0, 0 0, 0 100%, 0 100%)' }, { clipPath: 'polygon(0 0, calc(100% + 9px) 0, 100% 100%, 0 100%)' }], { duration: Math.max(90, time), delay: at, easing: lines.length > 1 ? 'linear' : 'cubic-bezier(.3,.1,.2,1)', fill: 'both' });
    at += time * 0.92;
    return a;
  });
  const end = () => strokes.forEach((a) => a.finish());
  addEventListener('scroll', end, { capture: true, once: true });
  await Promise.all(strokes.map((a) => a.finished.catch(() => {})));
  removeEventListener('scroll', end, { capture: true });
  paint();
  l.close();
}

// ---------------------------------------------------------------- the marks of this page

let seeking = 0;
let tries = 0;
function seek() { // finds every mark that has no place (yet, or any more)
  seeking = 0;
  const missing = [...marks.values()].filter((x) => !x.range || x.range.collapsed || !x.range.startContainer.isConnected);
  if (!missing.length || !document.body) return;
  const text = textOf();
  for (const x of missing) x.range = find(text, x.mark);
  paint();
}
let watching = false;
function watch() {
  if (watching) return;
  watching = true;
  new MutationObserver(() => {
    if (seeking || tries > 60 || ![...marks.values()].some((x) => !x.range || x.range.collapsed || !x.range.startContainer.isConnected)) return;
    seeking = setTimeout(() => { tries++; seek(); }, Math.min(4000, 250 + tries * 150));
  }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
  let was = 0;
  addEventListener('click', (e) => {
    if (!e.isTrusted || e.button || !marks.size || (pen && pen.busy)) return;
    if (e.target.closest && e.target.closest('operecs-layer, input, textarea, select, button') || !getSelection().isCollapsed) return;
    if (!pen && e.target.closest && e.target.closest('a[href]')) return; // a link stays a link
    const id = under(e.clientX, e.clientY);
    if (id) chip(id);
  }, true);
  addEventListener('pointermove', (e) => {
    if (e.timeStamp - was < 60 || e.buttons || card || ![...marks.values()].some((x) => x.mark.note)) return;
    was = e.timeStamp;
    const id = under(e.clientX, e.clientY);
    hint(id && marks.get(id).mark.note ? id : null);
  }, { capture: true, passive: true });
}
function under(x, y) {
  return [...marks.values()].reverse().find(({ range }) => range && !range.collapsed && [...range.getClientRects()].some((r) => x >= r.left - 1 && x <= r.right + 1 && y >= r.top - 1 && y <= r.bottom + 1))?.mark.id;
}
const keep = (mark) => ipc.send('marks:put', mark);
function drop(id) {
  const it = marks.get(id);
  marks.delete(id);
  paint();
  ipc.send('marks:drop', id);
  return it;
}

// A pen rarely stops exactly where a word does
function wholeWords(range) {
  const letter = /[\p{L}\p{N}\p{M}'\u2019]/u;
  const { startContainer: a, endContainer: b } = range;
  let [i, j] = [range.startOffset, range.endOffset];
  if (a.nodeType === 3 && letter.test(a.data[i] || '')) while (i > 0 && letter.test(a.data[i - 1])) i--;
  if (b.nodeType === 3 && letter.test(b.data[j - 1] || '')) while (j < b.length && letter.test(b.data[j])) j++;
  range.setStart(a, i);
  range.setEnd(b, j);
  return range;
}

// Marks what is selected. Marks in the same ink that it touches become one with it.
function markSelection() {
  const s = getSelection();
  if (!s.rangeCount || s.isCollapsed) return null;
  const text = textOf();
  let place = placeOf(text, wholeWords(s.getRangeAt(0).cloneRange()));
  if (!place) return null;
  let note = '';
  for (const { mark, range } of [...marks.values()]) {
    if (mark.ink !== ink || !range || range.collapsed) continue;
    const p = placeOf(text, range);
    if (!p || p[0] > place[1] || p[1] < place[0]) continue;
    place = [Math.min(p[0], place[0]), Math.max(p[1], place[1])];
    note = [mark.note, note].filter(Boolean).join('\n');
    drop(mark.id);
  }
  place[1] = Math.min(place[1], place[0] + MOST);
  const range = rangeOf(text, ...place);
  s.removeAllRanges();
  s.addRange(range);
  const words = s.toString().trim(); // (with the line breaks between paragraphs)
  s.removeAllRanges();
  const id = [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
  const [from, to] = place;
  const mark = { id, text: words.slice(0, MOST), exact: text.all.slice(from, to), before: text.all.slice(Math.max(0, from - AROUND), from), after: text.all.slice(to, to + AROUND), at: from, ink, note };
  marks.set(id, { mark, range });
  keep(mark);
  watch();
  stroke(id);
  if (pen) pen.count();
  return id;
}

// ---------------------------------------------------------------- the card at a mark

const CARD = `
  .card { position: fixed; left: 0; top: 0; min-width: 218px; max-width: 340px; border-radius: 13px; background: #0c0b10; color: #f2eff6; border: 1px solid rgba(242, 239, 246, .16); box-shadow: 0 20px 50px -12px rgba(0, 0, 0, .6), 0 2px 8px rgba(0, 0, 0, .28); pointer-events: auto; transform-origin: 24px 100%; animation: pop .26s cubic-bezier(.2, 1.3, .35, 1); }
  .card.low { transform-origin: 24px 0; }
  @keyframes pop { from { opacity: 0; transform: scale(.86) translateY(6px); } }
  .row { display: flex; align-items: center; gap: 2px; padding: 5px; }
  .ink { position: relative; width: 32px; height: 32px; padding: 0; justify-content: center; background: none; border-radius: 9px; }
  .ink::before { content: ''; width: 16px; height: 16px; border-radius: 5px; background: var(--ink); transition: scale .18s cubic-bezier(.2, 1.6, .4, 1); }
  .ink:hover::before { scale: 1.15; }
  .ink[aria-pressed=true]::before { box-shadow: 0 0 0 2px #0c0b10, 0 0 0 3.5px var(--ink); }
  .row .gap { width: 1px; height: 18px; margin: 0 5px; background: rgba(242, 239, 246, .16); }
  .row .tool { width: 32px; height: 32px; padding: 0; justify-content: center; background: none; color: #c9c4d3; }
  .row .tool:hover { background: rgba(242, 239, 246, .1); color: #fff; }
  .words { padding: 10px 13px 2px; font-size: 13.5px; line-height: 19px; color: #f2eff6; white-space: pre-wrap; overflow-wrap: anywhere; max-height: 30vh; overflow: auto; cursor: text; }
  textarea { display: block; width: calc(100% - 12px); min-height: 60px; margin: 6px 6px 0; padding: 8px 9px; border: 0; border-radius: 8px; background: rgba(242, 239, 246, .08); color: #f2eff6; font-size: 13.5px; line-height: 19px; resize: none; outline: 0; field-sizing: content; max-height: 34vh; }
  textarea:focus { box-shadow: 0 0 0 1.5px #9b6cff; }
  textarea::placeholder { color: #948fa0; }
  .say { padding: 0 8px 0 9px; font-size: 13.5px; font-weight: 500; }
`;
let card = null;
function chip(id, { fresh = false } = {}) {
  if (card) card.close();
  hint(null);
  const it = marks.get(id);
  if (!it || !it.range) return;
  let open = false; // is the note being written?
  const l = layer({ css: CARD, keys(e) {
    if (e.key === 'Escape') { close(); return true; }
    if (open && e.key === 'Enter' && !e.shiftKey) { close(); return true; }
    if (open || e.metaKey || e.ctrlKey || e.altKey) return false;
    if (e.key === 'Backspace' || e.key === 'Delete') { remove(); return true; }
    const nth = Object.keys(INKS)['1234'.indexOf(e.key)];
    if (nth) { recolor(nth); return true; }
    if (e.key === 'n') { write(); return true; }
    if (e.key === 'c') { copy(); return true; }
    return false;
  } });
  const box = make('div', 'card');
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Highlight');
  l.add(box);
  const place = () => {
    const lines = it.range.collapsed ? [] : linesOf(it.range);
    if (!lines.length) return close();
    const [first, last] = [lines[0], lines.at(-1)];
    const h = box.offsetHeight;
    const low = first.top - h - 10 < 8;
    box.classList.toggle('low', low);
    const y = low ? Math.min(innerHeight - h - 8, last.bottom + 10) : first.top - h - 10;
    box.style.left = `${clamp(first.left - 8, 8, Math.max(8, innerWidth - box.offsetWidth - 8))}px`;
    box.style.top = `${y}px`;
    if (last.bottom < -20 || first.top > innerHeight + 20) close();
  };
  const tool = (label, draw, fn) => { const b = button('', fn, { draw, title: label }); b.className = 'tool'; return b; };
  const row = make('div', 'row');
  const inks = Object.keys(INKS).map((k, i) => {
    const b = button('', () => recolor(k), { title: `${NAMES[k]} (${i + 1})` });
    b.className = 'ink';
    b.style.setProperty('--ink', solid(k));
    b.dataset.ink = k;
    return b;
  });
  const words = make('div', 'words');
  const area = make('textarea');
  area.placeholder = 'Add a note';
  area.setAttribute('aria-label', 'Note');
  area.maxLength = 4000;
  row.append(...inks, make('div', 'gap'), tool('Note (N)', ICONS.note, () => write()), tool('Copy (C)', ICONS.copy, () => copy()), tool('Remove (\u232b)', ICONS.bin, () => remove()));
  const draw = () => {
    for (const b of inks) b.setAttribute('aria-pressed', String(b.dataset.ink === it.mark.ink));
    words.textContent = it.mark.note;
    box.replaceChildren(...(open ? [area] : it.mark.note ? [words] : []), row);
    place();
  };
  words.addEventListener('click', () => write());
  function recolor(k) {
    ink = it.mark.ink = k;
    keep(it.mark);
    draw();
    stroke(id);
    if (pen) pen.draw();
  }
  function write() {
    open = true;
    area.value = it.mark.note;
    draw();
    area.focus();
    area.setSelectionRange(area.value.length, area.value.length);
  }
  function save() {
    const note = area.value.trim();
    if (!open || note === it.mark.note) return;
    it.mark.note = note;
    keep(it.mark);
    paint();
  }
  function copy() {
    ipc.send('marks:copy', it.mark.text);
    say('Copied');
    setTimeout(close, 900);
  }
  function remove() {
    drop(id);
    if (pen) pen.count();
    say('Removed', button('Undo', () => { marks.set(id, it); keep(it.mark); stroke(id); close(); if (pen) pen.count(); }));
    setTimeout(close, 5000);
  }
  function say(text, ...more) {
    open = false;
    const line = make('div', 'row');
    line.append(make('span', 'say', text), ...more);
    box.replaceChildren(line);
  }
  const outside = (e) => { if (e.isTrusted && !e.composedPath().includes(l.host)) close(); };
  addEventListener('pointerdown', outside, true);
  addEventListener('scroll', place, { capture: true, passive: true });
  addEventListener('resize', place);
  function close() {
    if (card !== me) return;
    save();
    card = null;
    removeEventListener('pointerdown', outside, true);
    removeEventListener('scroll', place, { capture: true });
    removeEventListener('resize', place);
    if (calm()) return l.close();
    box.animate([{ opacity: 1 }, { opacity: 0, transform: 'scale(.96)' }], { duration: 110, fill: 'forwards' }).finished.then(() => l.close(), () => l.close());
  }
  const me = { close, id };
  card = me;
  draw();
  if (fresh) setTimeout(() => { if (card === me && !open && !box.matches(':hover')) close(); }, 6000);
}

// A note shows when the pointer rests on its mark
let hinting = null;
function hint(id) {
  if ((hinting && hinting.id) === (id || null)) return;
  if (hinting) { clearTimeout(hinting.timer); if (hinting.l) hinting.l.close(); hinting = null; }
  if (!id) return;
  const me = { id, l: null };
  me.timer = setTimeout(() => {
    const it = marks.get(id);
    const first = it && it.range && linesOf(it.range)[0];
    if (!first || card) return;
    me.l = layer({ css: `${CARD} .card { pointer-events: none; min-width: 0; padding-bottom: 10px; }` });
    const box = make('div', 'card');
    box.append(make('div', 'words', it.mark.note));
    me.l.add(box);
    const low = first.top - box.offsetHeight - 10 < 8;
    box.classList.toggle('low', low);
    box.style.left = `${clamp(first.left - 8, 8, Math.max(8, innerWidth - box.offsetWidth - 8))}px`;
    box.style.top = `${low ? first.bottom + 10 : first.top - box.offsetHeight - 10}px`;
  }, 220);
  hinting = me;
}

// ---------------------------------------------------------------- the pen in the hand

let pen = null;
function marker({ now = false } = {}, ended) {
  watch();
  if (now || !getSelection().isCollapsed) {
    const id = markSelection();
    if (id) { chip(id, { fresh: true }); return null; }
    if (now) return null;
  }
  const l = layer({
    css: `
      .pen { position: fixed; left: 0; top: 0; width: 60px; height: 60px; margin: -57px 0 0 -3px; pointer-events: none; transform-origin: 3px 57px; opacity: 0; transition: opacity .14s; filter: drop-shadow(0 6px 8px rgba(0, 0, 0, .35)); }
      .pen.on { opacity: 1; }
      .bar .ink { width: 34px; height: 34px; } .bar .ink::before { width: 18px; height: 18px; }
      .bar .inks { display: flex; gap: 0; }
      ${CARD.slice(CARD.indexOf('  .ink {'), CARD.indexOf('  .row .gap'))}
      .bar .ink[aria-pressed=true]::before { box-shadow: 0 0 0 2px #0c0b10, 0 0 0 3.5px var(--ink); }
      .ticks { position: fixed; right: 3px; top: 0; bottom: 0; width: 18px; pointer-events: none; }
      .tick { position: absolute; right: 0; width: 16px; height: 5px; padding: 0; border-radius: 2px; background: var(--ink); pointer-events: auto; box-shadow: 0 0 0 1px rgba(0, 0, 0, .18); animation: tick .3s cubic-bezier(.2, 1.4, .4, 1); transition: width .14s; }
      .tick:hover { width: 22px; background: var(--ink); }
      @keyframes tick { from { transform: scaleX(0); transform-origin: 100% 50%; } }
    `,
    keys(e) {
      if (card) return false;
      if (e.key === 'Escape') { finish(); return true; }
      const nth = !e.metaKey && !e.ctrlKey && !e.altKey && Object.keys(INKS)['1234'.indexOf(e.key)];
      if (nth) { ink = nth; draw(); return true; }
      if (e.key.toLowerCase() === 'z' && e.metaKey && !e.shiftKey && done.length) { const id = done.pop(); if (marks.has(id)) drop(id); count(); return true; }
      return false;
    },
  });
  const done = []; // for ⌘Z
  // what a site forbids (selecting) or does itself (dragging links) waits while the pen is out
  let css = null;
  const dress = () => {
    if (css) webFrame.removeInsertedCSS(css);
    css = webFrame.insertCSS(`*, *::before, *::after { cursor: none !important; user-select: text !important; -webkit-user-drag: none !important; } operecs-layer, operecs-layer * { cursor: default !important; }`, { cssOrigin: 'user' });
    selecting(wash(ink, onDark({ startContainer: { parentElement: document.querySelector('p') || document.body } })));
  };
  const nib = make('div', 'pen');
  const svg = icon([]);
  svg.setAttribute('viewBox', '0 0 60 60');
  const shape = (d, fill) => { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); p.setAttribute('fill', fill); svg.append(p); return p; };
  const tip = shape('M2 58 9 41l10 10z', '');
  shape('M8.500 42.500 17 34l9 9-8.500 8.500z', '#d9d5e2');
  shape('M16 35 45 6a4 4 0 0 1 5.600 0l3.400 3.400a4 4 0 0 1 0 5.600L25 44z', '#17151d');
  shape('M20 34.500 46 8.500a1.500 1.500 0 0 1 2 2l-25 25z', 'rgba(255,255,255,.16)');
  const band = shape('M37 14l9 9-3 3-9-9z', '');
  nib.append(svg);
  const inks = make('div', 'inks');
  const dots = Object.keys(INKS).map((k, i) => {
    const b = button('', () => { ink = k; draw(); }, { title: `${NAMES[k]} (${i + 1})` });
    b.className = 'ink';
    b.style.setProperty('--ink', solid(k));
    b.dataset.ink = k;
    return b;
  });
  inks.append(...dots);
  const box = make('div', 'bar');
  const words = make('span', 'say');
  words.setAttribute('role', 'status');
  box.append(words, inks, button('All highlights', () => { ipc.send('marks:show'); finish(); }, { draw: ICONS.list }), button('Done', () => finish(), { main: true }));
  const ticks = make('div', 'ticks');
  l.add(ticks, box, nib);

  const count = () => {
    const n = [...marks.values()].filter((x) => x.range).length;
    words.textContent = n ? `${n} highlight${n > 1 ? 's' : ''}` : 'Go over any text';
    words.append(make('i'));
    const tall = document.documentElement.scrollHeight;
    ticks.replaceChildren(...(tall < innerHeight * 1.4 ? [] : [...marks.values()].filter((x) => x.range).map(({ mark, range }) => {
      const b = button('', () => reveal(mark.id), { title: mark.text.slice(0, 60) });
      b.className = 'tick';
      b.style.setProperty('--ink', solid(mark.ink));
      b.style.top = `${clamp(((range.getBoundingClientRect().top + scrollY) / tall) * 100, 0, 99)}%`;
      return b;
    })));
  };
  const draw = () => {
    for (const b of dots) b.setAttribute('aria-pressed', String(b.dataset.ink === ink));
    tip.setAttribute('fill', solid(ink));
    band.setAttribute('fill', solid(ink));
    dress();
    count();
  };
  let last = null;
  let lean = 0;
  const move = (e) => {
    const over = e.composedPath().includes(l.host) || (card && e.composedPath()[0].localName === 'operecs-layer');
    nib.classList.toggle('on', !over);
    if (last) lean = lean * 0.8 + clamp((e.clientX - last[0]) * 0.7, -14, 14) * 0.2;
    last = [e.clientX, e.clientY];
    nib.style.transform = `translate(${e.clientX}px, ${e.clientY}px) rotate(${(calm() ? 0 : lean) + (e.buttons ? 6 : 0)}deg)`;
  };
  const up = (e) => {
    if (!e.isTrusted || e.button || e.composedPath().includes(l.host)) return;
    requestAnimationFrame(() => { // (the selection of a double click is there by then)
      const id = !card && markSelection();
      if (id) done.push(id);
    });
  };
  const still = (e) => { if (e.isTrusted && !e.composedPath().some((x) => x.localName === 'operecs-layer')) e.preventDefault(); }; // links don't open under the pen
  const away = () => nib.classList.remove('on');
  addEventListener('pointermove', move, { capture: true, passive: true });
  addEventListener('pointerdown', move, { capture: true, passive: true });
  addEventListener('mouseup', up, true);
  addEventListener('click', still, true);
  document.documentElement.addEventListener('pointerleave', away);
  pen = { busy: false, count, draw };
  draw();
  const finish = () => { stop(); ended(); };
  const stop = () => {
    removeEventListener('pointermove', move, { capture: true });
    removeEventListener('pointerdown', move, { capture: true });
    removeEventListener('mouseup', up, true);
    removeEventListener('click', still, true);
    document.documentElement.removeEventListener('pointerleave', away);
    if (css) webFrame.removeInsertedCSS(css);
    selecting('');
    pen = null;
    if (card) card.close();
    l.close();
  };
  return stop;
}

// ---------------------------------------------------------------- what was marked before

function reveal(id) {
  const it = marks.get(id);
  if (!it || !it.range) return false;
  const el = it.range.startContainer.parentElement;
  for (let up = el; up; up = up.parentElement) if (up.localName === 'details') up.open = true;
  const r = it.range.getBoundingClientRect();
  if (r.top < 80 || r.bottom > innerHeight - 80) el.scrollIntoView({ block: 'center', behavior: calm() ? 'instant' : 'smooth' });
  setTimeout(() => stroke(id), r.top < 80 || r.bottom > innerHeight - 80 ? 420 : 0);
  return true;
}

// The marks this page has; worn from the start and whenever they change elsewhere
function marked({ marks: list = [], show = '' }) {
  const kept = new Map(marks);
  marks.clear();
  for (const m of list) {
    const old = kept.get(m.id);
    marks.set(m.id, { mark: m, range: old ? old.range : null });
  }
  tries = 0;
  const go = () => {
    seek();
    paint();
    watch();
    if (pen) pen.count();
    if (!show) return;
    let n = 0;
    const look = () => { if (!reveal(show) && n++ < 12) { seek(); setTimeout(look, 400); } };
    look();
  };
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', go, { once: true });
  else go();
}

module.exports = { marked, marker };
