'use strict';

// The one search box, the same in every place: in the address bar and in the middle of the window
// (ui/find.js), on a new tab (pages/newtab-box.js) and in the launcher (ui/launcher.js). lib/search.js
// finds; this draws the rows, follows the keyboard and the pointer, and hands over what was picked.
//
//   searchBox({ input, card, shell, first, onOpen, onClose, onDone, tabs, below, engine })
//
// The list goes into `card`; `shell` is what gets shown and hidden (the card, unless there is more
// around it). first: 'words' or 'best', see lib/search.js. tabs: false where every page opens in a new
// tab anyway. below: how far down the look beside the box has to stay (under the toolbar's buttons).
// engine: may ask the search engine for its suggestions, if that's turned on. Only the address bar does:
// Settings and the privacy page promise that nothing typed anywhere else is sent.

const BOX_ICONS = {
  go: '<path d="m4.5 11.5 7-7M5.75 4.5h5.75v5.75"/>',
  search: '<circle cx="7" cy="7" r="4.25"/><path d="m13 13-2.9-2.9"/>',
  page: '<circle cx="8" cy="8" r="5.75"/><path d="M8 4.9V8l2.1 1.4"/>',
  star: '<path d="m8 2.25 1.75 3.6 3.95.55-2.87 2.77.7 3.93L8 11.23 4.47 13.1l.7-3.93L2.3 6.4l3.95-.55z"/>',
  tab: '<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M2 6.25h12"/>',
  command: '<path d="m3.25 4.75 3.25 3.25-3.25 3.25M8.25 11.25h4.5"/>',
  settings: '<path d="M2.25 5h6M11.75 5h2M2.25 11h2M7.75 11h6"/><circle cx="10" cy="5" r="1.75"/><circle cx="6" cy="11" r="1.75"/>',
  inside: '<path d="M8 2.5 9.4 6.6 13.5 8 9.4 9.4 8 13.5 6.6 9.4 2.5 8l4.1-1.4z"/>',
  replay: '<path d="M13 8a5 5 0 1 1-1.6-3.65"/><path d="M13.25 2.5v2.75H10.5M6.75 6v4l3.25-2z"/>',
  routine: '<rect x="2.25" y="3" width="3" height="3" rx=".75"/><rect x="2.25" y="10" width="3" height="3" rx=".75"/><path d="M8 4.5h5.75M8 11.5h5.75"/>',
  later: '<path d="M8 4.5C6.8 3.6 5 3.25 2.5 3.25v8.5c2.5 0 4.3.35 5.5 1.25 1.2-.9 3-1.25 5.5-1.25v-8.5C11 3.25 9.2 3.6 8 4.5z"/><path d="M8 4.5V13"/>',
  note: '<rect x="3" y="2.5" width="10" height="11" rx="1.75"/><path d="M5.75 6h4.5M5.75 9h2.75"/>',
  task: '<circle cx="8" cy="8" r="5.75"/><path d="m5.75 8.1 1.6 1.6 2.9-3.2"/>',
  answer: '<path d="M4 6h8M4 10h8"/>',
};
const boxIcon = (kind) => `<svg class="ico" viewBox="0 0 16 16" aria-hidden="true">${BOX_ICONS[kind] || BOX_ICONS.command}</svg>`; // fixed markup

function searchBox({ input, card, shell = card, first = 'words', tabs = true, engine = false, below = () => 0, onOpen = () => {}, onClose = () => {}, onDone = () => {} }) {
  const api = window.browserAPI;
  const SPRING = 'linear(0, 0.04, 0.135, 0.257, 0.385, 0.509, 0.621, 0.717, 0.796, 0.86, 0.909, 0.945, 0.972, 0.99, 1.002, 1.009, 1.013, 1.014, 1.014, 1.013, 1.011, 1.009, 1.007, 1.006, 1)'; // as in style.css
  const DOES = { go: 'Search', search: 'Search', tab: 'Switch', command: 'Run', replay: 'Repeat', routine: 'Start', later: 'Read', task: 'Add', answer: 'Copy' };
  const still = matchMedia('(prefers-reduced-motion: reduce)');
  const make = (tag, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });

  let on = false;
  let mode = first; // for as long as it's open
  let only = '';
  let typed = ''; // what you typed yourself, without the completion
  let rows = [];
  let at = -1; // the chosen row; -1: none, Enter takes the text as it is
  let seq = 0;
  let busy = null; // looking: Enter waits for what it finds
  let saidTimer = 0;

  // ---------------------------------------------------------------- the card

  const line = make('div', 'bx-line');
  const list = make('div', 'bx-list');
  const inner = make('div', 'bx-in');
  const lit = make('i', 'bx-lit'); // the highlight: one piece that glides from row to row
  const foot = make('div', 'bx-foot');
  line.append(make('i'));
  list.id = `${card.id}-rows`;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', 'Results');
  lit.hidden = true;
  list.append(lit, inner);
  card.append(line, list, foot);
  for (const [name, value] of Object.entries({ role: 'combobox', 'aria-autocomplete': 'list', 'aria-controls': list.id, 'aria-expanded': 'false' })) input.setAttribute(name, value);

  const keyOf = (r) => (['go', 'answer', 'task'].includes(r.kind) ? r.kind : `${r.kind}:${r.id}`);
  const does = (r) => (r.kind === 'go' && r.address ? 'Open' : DOES[r.kind] || 'Open');

  function marked(text, q) {
    const span = make('span', 't');
    const low = text.toLowerCase();
    const whole = !q ? -1 : q.length > 1 ? low.indexOf(q) : low.search(new RegExp(`(?<![\\p{L}\\d])${q.replace(/\W/, '\\$&')}`, 'u')); // (one letter: where a word begins)
    const hits = whole >= 0 ? [[whole, q.length]] : q.split(/\s+/).filter((x) => x.length > 1 && low.includes(x)).map((x) => [low.indexOf(x), x.length]).sort((a, b) => a[0] - b[0]);
    let done = 0;
    for (const [from, long] of hits) {
      if (from < done) continue;
      span.append(text.slice(done, from), make('mark', '', text.slice(from, from + long)));
      done = from + long;
    }
    span.append(text.slice(done));
    return span;
  }

  function fill(el, r, i, q) {
    el.className = i === at ? 'bx-row sel' : 'bx-row';
    el.dataset.kind = r.kind;
    el.id = `${card.id}-${i}`;
    el.dataset.key = keyOf(r);
    el.dataset.i = i;
    el.setAttribute('role', 'option');
    el.setAttribute('aria-selected', String(i === at));
    const kind = r.icon ? '' : r.kind === 'go' && !r.address ? 'search' : r.kind === 'page' && r.marked ? 'star' : r.kind;
    let icon = el.querySelector('.ic');
    if (!icon || icon.dataset.is !== (kind || r.icon)) {
      icon = make('span', 'ic');
      icon.dataset.is = kind || r.icon;
      if (r.icon) icon.append(Object.assign(document.createElement('img'), { src: r.icon, alt: '' }));
      else icon.innerHTML = boxIcon(kind);
    }
    const parts = [icon, r.kind === 'answer' ? make('span', 't', r.title) : marked(r.title, q)];
    if (r.kind === 'page' && r.marked && r.icon) parts.push(Object.assign(make('span', 'st'), { innerHTML: boxIcon('star') }));
    parts.push(make('span', 's', r.sub || ''));
    if (r.keys && r.keys.length) parts.push(keysOf(r.keys));
    else parts.push(Object.assign(make('span', 'do', does(r)), { ariaHidden: 'true' }));
    el.replaceChildren(...parts);
    return el;
  }
  function keysOf(keys) {
    const span = make('span', 'ks');
    span.append(...keys.map((k) => make('kbd', '', k)));
    return span;
  }

  // Rows that stay glide to their new place; new ones come in
  function draw() {
    const q = typed.trim().toLowerCase();
    const had = new Map([...inner.querySelectorAll('.bx-row')].map((el) => [el.dataset.key, { el, top: el.offsetTop }]));
    const out = [];
    const fresh = [];
    const kept = [];
    let section = '';
    rows.forEach((r, i) => {
      if ((r.section || '') !== section) {
        section = r.section || '';
        out.push(section ? make('div', 'bx-sec', section) : make('div', 'bx-gap'));
      }
      const old = had.get(keyOf(r));
      had.delete(keyOf(r));
      const el = fill(old ? old.el : make('div'), r, i, q);
      (old ? kept : fresh).push(old || { el });
      out.push(el);
    });
    if (!rows.length) out.push(make('div', 'bx-none', only ? 'No open tab fits' : 'Nothing found'));
    inner.replaceChildren(...out);
    grow();
    if (!still.matches) {
      for (const { el, top } of kept) {
        const by = top - el.offsetTop;
        if (by) el.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: 300, easing: SPRING });
      }
      const opening = !kept.length;
      fresh.forEach(({ el }, i) => el.animate([{ opacity: 0, transform: `translateY(${opening ? -8 : 5}px)` }, { opacity: 1, transform: 'none' }], { duration: opening ? 260 : 160, delay: opening ? Math.min(i, 10) * 16 : 0, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)', fill: 'backwards' }));
    }
    choose(at, false);
  }
  function grow() {
    list.style.height = `${inner.offsetHeight}px`;
    requestAnimationFrame(fade);
  }
  // (against the height the list is growing to, not the one it has on the way)
  const fade = () => list.classList.toggle('more', list.scrollTop + Math.min(inner.offsetHeight, parseFloat(getComputedStyle(list).maxHeight)) < inner.offsetHeight - 4);
  list.addEventListener('scroll', fade, { passive: true });

  function choose(i, scroll = true) {
    at = rows.length ? Math.min(i, rows.length - 1) : -1;
    const els = inner.querySelectorAll('.bx-row');
    els.forEach((el, n) => {
      el.classList.toggle('sel', n === at);
      el.setAttribute('aria-selected', String(n === at));
    });
    const el = els[at];
    if (el) {
      const came = lit.hidden; // no gliding in from where it was last time
      if (came) lit.style.transition = 'none';
      lit.hidden = false;
      lit.style.transform = `translateY(${el.offsetTop}px)`;
      lit.style.height = `${el.offsetHeight}px`;
      if (came) lit.offsetHeight, (lit.style.transition = '');
      input.setAttribute('aria-activedescendant', el.id);
      if (scroll) {
        if (at === 0) list.scrollTo({ top: 0 });
        else el.scrollIntoView({ block: 'nearest' });
      }
    } else {
      lit.hidden = true;
      input.removeAttribute('aria-activedescendant');
    }
    hints(rows[at]);
    glance(rows[at]);
    light();
  }

  // What the keys do with the chosen row
  function hints(r) {
    const all = [
      r ? ['↵', does(r)] : null,
      r && tabs && ['go', 'search', 'page', 'later'].includes(r.kind) ? ['⌘↵', 'New tab'] : null,
      /\S\s+\S/.test(typed) && !only && rows.tasks && !(r && r.kind === 'task') ? ['⌥↵', 'Add as a task'] : null,
      r && r.forget && at > 0 ? ['⇧⌫', 'Forget'] : null,
      !r ? ['↑↓', 'Choose'] : null,
    ].filter(Boolean);
    foot.replaceChildren(...all.map(([key, what]) => {
      const span = make('span', '', what);
      span.prepend(make('kbd', '', api.keys(key)));
      return span;
    }));
  }

  // The light on the line under the field stands below what you type
  const pen = document.createElement('canvas').getContext('2d');
  function light() {
    const style = getComputedStyle(input);
    pen.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const wide = pen.measureText(input.value.slice(0, input.selectionStart ?? input.value.length)).width;
    const field = input.getBoundingClientRect();
    const x = field.left - card.getBoundingClientRect().left + parseFloat(style.paddingLeft) + wide - input.scrollLeft;
    line.style.setProperty('--x', `${Math.round(Math.min(x, card.offsetWidth - 20))}px`);
  }

  // ---------------------------------------------------------------- a look before you go

  let glanceTimer = 0;
  let pane = null;
  function glance(r) {
    clearTimeout(glanceTimer);
    if (!on || !r || !['tab', 'note', 'later'].includes(r.kind)) return away();
    glanceTimer = setTimeout(async () => {
      const got = await api.boxPeek(r.kind, r.id).catch(() => null);
      if (!on || !rows[at] || keyOf(rows[at]) !== keyOf(r)) return;
      if (got) show(got, r);
      else away();
    }, pane && !pane.hidden ? 50 : 200);
  }
  function show(got, r) {
    const box = card.getBoundingClientRect();
    const wide = Math.min(300, innerWidth - box.right - 32);
    if (wide < 200) return away();
    if (!pane) {
      pane = make('div', 'bx-peek');
      pane.setAttribute('aria-hidden', 'true');
      pane.hidden = true;
      document.body.append(pane);
    }
    const came = pane.hidden;
    const inside = make('div', 'bx-peek-in');
    if (got.image) inside.append(Object.assign(document.createElement('img'), { src: got.image, alt: '' }));
    if (got.text) inside.append(make('p', '', got.text));
    const words = make('div', 'bx-peek-name', r.title);
    words.append(make('small', '', got.note || (r.kind === 'note' ? 'Note' : r.sub)));
    inside.append(words);
    pane.style.width = `${wide}px`;
    pane.style.left = `${box.right + 16}px`;
    pane.replaceChildren(inside);
    if (came) pane.style.transition = 'none';
    pane.hidden = false;
    const place = () => {
      const row = inner.querySelector('.bx-row.sel');
      if (!row || pane.hidden) return;
      const y = row.getBoundingClientRect();
      pane.style.transform = `translateY(${Math.round(Math.max(box.top, below(), Math.min(innerHeight - pane.offsetHeight - 16, y.top + y.height / 2 - pane.offsetHeight / 2)))}px)`;
    };
    place();
    if (got.image) inside.firstChild.decode().then(place, () => {}); // its height is known now
    if (came) {
      pane.offsetHeight;
      pane.style.transition = '';
      if (!still.matches) inside.animate([{ opacity: 0, transform: 'translateX(-14px) scale(0.94)' }, { opacity: 1, transform: 'none' }], { duration: 360, easing: SPRING });
    } else if (!still.matches) inside.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 160 });
  }
  function away() {
    if (pane) pane.hidden = true;
  }

  // ---------------------------------------------------------------- looking

  function begin() {
    clearTimeout(saidTimer);
    if (on) return;
    on = true;
    rows = [];
    lit.hidden = true;
    inner.replaceChildren();
    foot.replaceChildren();
    list.style.transition = 'none';
    list.style.height = '0px';
    shell.hidden = false;
    card.classList.add('on');
    input.setAttribute('aria-expanded', 'true');
    onOpen();
    list.offsetHeight;
    list.style.transition = '';
  }
  function open({ first: how = first, text = '', only: just = '' } = {}) {
    [mode, only, typed] = [how, just, text];
    begin();
    return look();
  }
  function close(why = '') {
    clearTimeout(saidTimer);
    seq++;
    busy = null;
    if (!on) return;
    on = false;
    const text = typed;
    [mode, only, typed, rows, at] = [first, '', '', [], -1];
    clearTimeout(glanceTimer);
    away();
    list.style.height = '0px';
    card.classList.remove('on');
    shell.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    onClose(why, text);
  }

  // complete: finish the address while it's being typed. keep: stay on the row you were on.
  function look(complete = false, keep = -1) {
    const mine = ++seq;
    const text = typed;
    const job = (async () => {
      const got = await api.boxFind(text, { first: mode, only, complete });
      if (mine !== seq || !on) return;
      if (got.inline && got.inline.toLowerCase().startsWith(text.toLowerCase())) {
        input.value = text + got.inline.slice(text.length);
        input.setSelectionRange(text.length, input.value.length);
      }
      rows = Object.assign(got.rows, { tasks: got.tasks });
      // (before you type, only the tab you came from is one Enter away, never a command)
      at = keep >= 0 ? keep : text.trim() || (mode === 'best' && rows[0] && rows[0].kind === 'tab') ? 0 : -1;
      draw();
      const go = rows.findIndex((r) => r.kind === 'go');
      if (engine && go >= 0 && !rows[go].address) more(mine, text);
    })();
    busy = job;
    job.finally(() => busy === job && (busy = null)).catch(() => {});
    return job;
  }
  // The search engine's own suggestions (only if that's turned on) come later, below your words
  async function more(mine, text) {
    const extra = await api.boxMore(text).catch(() => []);
    if (mine !== seq || !on || !extra.length) return;
    const chosen = rows[at];
    const go = rows.findIndex((r) => r.kind === 'go');
    rows.splice(go + 1, 0, ...extra.map((q) => ({ kind: 'search', id: q, title: q, sub: '' })));
    at = Math.max(0, rows.indexOf(chosen));
    draw();
  }

  // ---------------------------------------------------------------- picking

  function said(what, about = '') {
    seq++;
    [rows, at] = [[], -1];
    choose(-1);
    const el = make('div', 'bx-said');
    el.setAttribute('role', 'status');
    el.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path pathLength="1" d="m7.5 12.4 3.1 3.1 6-6.6"/></svg>'; // fixed markup
    el.append(make('b', '', what), make('span', '', about));
    inner.replaceChildren(el);
    foot.replaceChildren();
    grow();
    saidTimer = setTimeout(() => {
      close('said');
      onDone({ kind: 'said' });
    }, 1100);
  }
  async function addTask() {
    const text = typed.trim();
    const made = text && (await api.boxTask(text));
    if (made && on) said(made.when ? `I’ll remind you ${made.when}` : 'Added to your tasks', made.text);
  }
  function pick(r, how = '') {
    if (r.kind === 'task') return addTask();
    if (r.kind === 'answer') {
      navigator.clipboard.writeText(r.id).catch(() => {});
      return said('Copied', r.title);
    }
    close('picked');
    onDone(r);
    api.boxRun({ kind: r.kind, id: r.id }, how);
  }
  async function enter(how) {
    if (busy) await busy.catch(() => {});
    const r = on ? rows[at] : null;
    if (r && r.kind !== 'go') return pick(r, how);
    const text = input.value.trim();
    if (text && !only) pick({ kind: 'go', id: text }, how);
  }

  // Walking through the rows shows an address or a search in the field, where you can go on typing
  function step(by) {
    if (!rows.length) return;
    choose(at < 0 ? (by > 0 ? 0 : rows.length - 1) : (at + by + rows.length) % rows.length);
    if (!typed.trim() || only) return;
    const r = rows[at];
    input.value = r.kind === 'page' || r.kind === 'search' || r.kind === 'go' ? r.id : typed;
    light();
  }

  input.addEventListener('input', (e) => {
    typed = input.value;
    begin();
    look(e.inputType === 'insertText' && input.selectionStart === input.value.length); // completes only while typing on
  });
  input.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const by = e.key === 'ArrowDown' || (e.ctrlKey && e.key === 'n') ? 1 : e.key === 'ArrowUp' || (e.ctrlKey && e.key === 'p') ? -1 : 0;
    const completed = typed && input.value !== typed && input.selectionStart !== input.selectionEnd && input.selectionEnd === input.value.length;
    if (by) {
      if (on) step(by);
      else open();
    } else if (e.key === 'Enter') {
      if (e.altKey || (!tabs && (e.metaKey || e.ctrlKey))) addTask();
      else enter(e.metaKey || e.ctrlKey ? 'tab' : '');
    } else if (e.key === 'Escape' && on) {
      if (typed) input.value = typed;
      close('escape');
    } else if (on && e.shiftKey && rows[at] && rows[at].forget && (e.key === 'Delete' || (e.key === 'Backspace' && at > 0))) {
      // the page is forgotten: a line of history, or the one behind the completion
      api.boxForget(rows[at].forget).then(() => on && look(false, at));
      input.value = typed;
    } else if ((e.key === 'Backspace' || e.key === 'Delete') && completed) {
      input.value = typed; // the first one only takes the completion away
      look();
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });

  const rowAt = (e) => rows[Number((e.target.closest('.bx-row') || { dataset: {} }).dataset.i ?? -1)];
  // (rows that come or move under a pointer at rest aren't pointed at)
  let was = null;
  document.addEventListener('mousemove', (e) => {
    const moved = was && (was.x !== e.screenX || was.y !== e.screenY);
    was = { x: e.screenX, y: e.screenY };
    const i = moved && on && inner.contains(e.target) ? rows.indexOf(rowAt(e)) : -1;
    if (i >= 0 && i !== at) choose(i, false);
  }, true);
  card.addEventListener('mousedown', (e) => e.target !== input && e.preventDefault()); // the field keeps the keyboard
  inner.addEventListener('click', (e) => rowAt(e) && pick(rowAt(e), e.metaKey || e.ctrlKey ? 'tab' : ''));
  inner.addEventListener('auxclick', (e) => e.button === 1 && rowAt(e) && pick(rowAt(e), 'tab'));

  return { open, close, get on() { return on; }, get typed() { return typed; }, get rows() { return rows; }, get at() { return at; } };
}
