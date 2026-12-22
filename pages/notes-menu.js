'use strict';

// While writing a note: "/" at the start of a line offers headings, lists, to-dos and code;
// "@" links an open tab or another note. Both put plain Markdown in the text, nothing else.
// Uses $ , api, notes and openNote from notes.js.

const area = $('text');
const BLOCKS = [
  ['H1', 'Heading', '# ', 'title h1'],
  ['H2', 'Smaller heading', '## ', 'subtitle h2'],
  ['•', 'List', '- ', 'bullets points'],
  ['1.', 'Numbered list', '1. ', 'steps ol'],
  ['☐', 'To-do', '- [ ] ', 'task checkbox todo'],
  ['❝', 'Quote', '> ', 'blockquote'],
  ['{ }', 'Code', '```\n|\n```', 'block snippet'],
  ['—', 'Line', '---\n', 'divider rule'],
  ['31', 'Today’s date', () => new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }), 'date day'],
];
let menu = null; // { kind, from: where the "/" or "@" is, items, at }

const close = () => {
  menu = null;
  $('slash').hidden = true;
};

// Where the caret is on the screen: the same text in an invisible copy of the field.
function caret(pos) {
  const cs = getComputedStyle(area);
  const twin = document.createElement('div');
  for (const p of ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderLeftWidth', 'tabSize']) twin.style[p] = cs[p];
  Object.assign(twin.style, { position: 'fixed', visibility: 'hidden', whiteSpace: 'pre-wrap', overflowWrap: 'break-word', boxSizing: 'border-box', left: 0, top: 0, width: `${area.clientWidth}px` });
  twin.textContent = area.value.slice(0, pos);
  const mark = document.createElement('span');
  mark.textContent = '\u200b';
  twin.append(mark);
  document.body.append(twin);
  const at = { x: mark.offsetLeft, y: mark.offsetTop, h: mark.offsetHeight };
  twin.remove();
  const r = area.getBoundingClientRect();
  return { x: r.left + at.x - area.scrollLeft, y: r.top + at.y - area.scrollTop, h: at.h };
}

function draw2() {
  const box = $('slash');
  box.replaceChildren(
    ...menu.items.map((it, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('role', 'option');
      b.setAttribute('aria-selected', String(i === menu.at));
      for (const [tag, text] of [['b', it.mark], ['span', it.label], ['small', it.side || '']]) b.append(Object.assign(document.createElement(tag), { textContent: text }));
      b.addEventListener('mousedown', (e) => e.preventDefault()); // the text keeps the focus
      b.addEventListener('click', () => pick2(i));
      return b;
    }),
  );
  box.hidden = false;
  const c = caret(menu.from);
  box.style.left = `${Math.max(12, Math.min(c.x, innerWidth - box.offsetWidth - 12))}px`;
  const below = c.y + c.h + 6;
  box.style.top = `${below + box.offsetHeight > innerHeight - 8 ? Math.max(8, c.y - box.offsetHeight - 6) : below}px`;
  box.children[menu.at].scrollIntoView({ block: 'nearest' });
}

function pick2(i) {
  const it = menu.items[i];
  let text = typeof it.put === 'function' ? it.put() : it.put;
  const cursor = text.indexOf('|');
  if (cursor >= 0) text = text.replace('|', '');
  area.setRangeText(text, menu.from, area.selectionStart, 'end');
  if (cursor >= 0) area.setSelectionRange(menu.from + cursor, menu.from + cursor);
  close();
  area.focus();
  area.dispatchEvent(new Event('input', { bubbles: true })); // saved like typing
}

let round2 = 0;
async function look() {
  const pos = area.selectionStart;
  if (area.selectionEnd !== pos || area.readOnly) return close();
  const line = area.value.slice(area.value.lastIndexOf('\n', pos - 1) + 1, pos);
  const slash = /^(\s*)\/([\p{L}\p{N}]{0,20})$/u.exec(line);
  const at = /(?:^|[\s(])@([^\s@][^@\n]{0,30}|)$/u.exec(line);
  const mine = ++round2;
  const words = (slash ? slash[2] : at ? at[1] : '').toLowerCase();
  const kind = slash ? '/' : '@';
  const from = pos - words.length - 1;
  let items = [];
  if (slash) items = BLOCKS.filter(([, label, , more]) => `${label} ${more}`.toLowerCase().split(' ').some((w) => w.startsWith(words)) || label.toLowerCase().includes(words)).map(([mark, label, put]) => ({ mark, label, put }));
  else if (at) {
    const tabs = await api.notesTabs().catch(() => []);
    if (mine !== round2) return;
    const clean = (s) => s.replace(/[[\]]/g, '').replace(/\s+/g, ' ').trim();
    items = [
      ...tabs.sort((a, b) => b.active - a.active).map((t) => ({ mark: '↗', label: clean(t.title) || t.url, side: 'Tab', put: `[${clean(t.title) || new URL(t.url).hostname}](${t.url.replace(/\(/g, '%28').replace(/\)/g, '%29')})` })),
      ...notes.filter((n) => !open || n.file !== open.file).map((n) => ({ mark: '¶', label: n.title, side: 'Note', put: `[[${n.title}]]` })),
    ].filter((x) => x.label.toLowerCase().includes(words)).slice(0, 12);
  }
  if (!items.length) return close();
  menu = { kind, from, items, at: 0 };
  draw2();
}

area.addEventListener('input', (e) => (e.isTrusted || e.inputType ? look() : null));
area.addEventListener('keydown', (e) => {
  if (!menu || e.isComposing) return;
  const n = menu.items.length;
  if (e.key === 'ArrowDown') menu.at = (menu.at + 1) % n;
  else if (e.key === 'ArrowUp') menu.at = (menu.at + n - 1) % n;
  else if (e.key === 'Enter' || e.key === 'Tab') {
    e.preventDefault();
    return pick2(menu.at);
  } else if (e.key === 'Escape') {
    e.preventDefault();
    return close();
  } else return;
  e.preventDefault();
  draw2();
});
// Enter carries a list on ("- ", "1. ", "- [ ] "); on an empty item it ends the list.
area.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing || e.shiftKey || e.metaKey || e.ctrlKey || e.altKey) return;
  const pos = area.selectionStart;
  if (pos !== area.selectionEnd) return;
  const start = area.value.lastIndexOf('\n', pos - 1) + 1;
  const m = /^(\s*)(?:([-*+]) (\[[ xX]\] )?|(\d{1,4})([.)]) )(.*)$/.exec(area.value.slice(start, pos));
  if (!m) return;
  e.preventDefault();
  if (!m[6].trim()) area.setRangeText('', start, pos, 'end');
  else area.setRangeText(`\n${m[1]}${m[2] ? `${m[2]} ${m[3] ? '[ ] ' : ''}` : `${Number(m[4]) + 1}${m[5]} `}`, pos, pos, 'end');
  area.dispatchEvent(new Event('input', { bubbles: true }));
});
area.addEventListener('blur', close);
area.addEventListener('scroll', () => menu && close());
area.addEventListener('click', () => menu && look());
