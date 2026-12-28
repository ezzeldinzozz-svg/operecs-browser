'use strict';

// browser://routines: say a routine in a sentence and see it understood, move it about in the week, or
// open it and set every part by hand; below, the tasks recorded to be repeated (lib/replay.js).

const $ = (id) => document.getElementById(id);
const api = window.browserAPI;
const W = routineWords;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const mac = /Mac/.test(navigator.platform);

const ICONS = {
  days: 'M3 4.25h10v9H3zM3 7h10M5.75 2.5v2.25M10.25 2.5v2.25',
  at: 'M8 2.25a5.75 5.75 0 1 1 0 11.5 5.75 5.75 0 0 1 0-11.5zM8 5v3.25l2 1.25',
  pages: 'M2.5 3.75h11v8.5h-11zM2.5 6.5h11',
  block: 'M8 2.25a5.75 5.75 0 1 1 0 11.5 5.75 5.75 0 0 1 0-11.5zM4 4l8 8',
  quiet: 'M4.25 11V7a3.75 3.75 0 0 1 5.5-3.3M11.75 7.25V11H4.25M6.75 13.25h2.5M2.75 2.75l10.5 10.5',
  look: 'M8 2.5a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11zM8 2.5v11',
  space: 'M2.75 2.75h4.5v4.5h-4.5zM8.75 8.75h4.5v4.5h-4.5zM8.75 2.75h4.5v4.5h-4.5zM2.75 8.75h4.5v4.5h-4.5z',
  replay: 'M13 8a5 5 0 1 1-1.6-3.65M13.25 2.5v2.75H10.5M6.75 6v4l3.25-2z',
  tidy: 'M3 5.5h10l-1 7.75H4zM6 5.5V3.25h4V5.5',
  x: 'm4.5 4.5 7 7M11.5 4.5l-7 7',
  go: 'M8 2.25a5.75 5.75 0 1 1 0 11.5 5.75 5.75 0 0 1 0-11.5zM2.25 8h11.5M8 2.25c3.3 3.2 3.3 8.3 0 11.5-3.3-3.2-3.3-8.3 0-11.5z',
  click: 'm6.25 6.25 7 2.5-3 1.5-1.5 3zM5 2.25v1.5M2.25 5h1.5M3 3l1 1M7.5 2.75 7 4M2.75 7.5 4 7',
  type: 'M2.25 4.25h11.5v7.5H2.25zM4.75 6.75v2.5M7 9.25h4.25',
  choose: 'M2.75 4.5h10.5M2.75 8h10.5M2.75 11.5h6',
  key: 'M12.75 3.75v3.5a1.5 1.5 0 0 1-1.5 1.5H3.5M6 6 3.25 8.75 6 11.5',
};
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  svg.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', ICONS[name]);
  svg.append(p);
  return svg;
}
function el(tag, cls = '', ...inside) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  e.append(...inside);
  return e;
}
function press(text, fn, cls = '') {
  const b = el('button', cls, text);
  b.type = 'button';
  b.addEventListener('click', fn);
  return b;
}
const cross = (label, fn) => { const b = press('', fn); b.append(icon('x')); b.ariaLabel = b.title = label; return b; };

let data = { routines: [], replays: [], spaces: [], known: [], tabs: [], key: '' };
let open = null; // the one being changed
const tapeName = (id) => (data.replays.find((r) => r.id === id) || {}).name || '';

// ---- saying one

const field = $('words');
let read = null;
let when = {}; // chosen with a click because the sentence didn't say it
const IDEAS = [
  'weekdays at 9, open gmail and calendar, and close social media until 5',
  'every day at 9 pm, go dark and hold notifications for 2 hours',
  'when the browser opens, show the paper',
];

function understand() {
  const text = field.value;
  read = W.read(text, data);
  // the marks behind the words
  const old = new Set([...$('echo').querySelectorAll('mark')].map((m) => m.dataset.k));
  $('echo').replaceChildren();
  let i = 0;
  for (const s of read.spans) {
    if (s.i < i) continue;
    const mark = el('mark', '', text.slice(s.i, s.i + s.n));
    mark.dataset.k = `${s.kind}${s.i}`;
    if (old.has(mark.dataset.k)) mark.classList.add('old');
    $('echo').append(text.slice(i, s.i), mark);
    i = s.i + s.n;
  }
  $('echo').append(text.slice(i), '\u200b');
  $('ghost').hidden = !!text;
  $('ideas').hidden = !!text || !!data.routines.length;
  $('got').classList.toggle('on', !!text.trim());
  parts();
}
function routine() {
  if (!read) return null;
  const r = { ...read, days: read.days || W.ALL, at: read.at || when.at || null, pages: read.pages.map((url) => ({ url, name: read.names[url] || '' })) };
  if (read.these) r.pages.push(...data.tabs.filter((t) => !r.pages.some((p) => p.url === t.url)).map((t) => ({ url: t.url, name: t.name })));
  delete r.spans;
  delete r.names;
  return r;
}
let shownParts = '';
function parts() {
  const r = routine();
  const list = [];
  if (read.does || read.days || read.at) list.push(['days', W.daysIn(read.days)]);
  if (r.at) list.push(['at', r.at === 'start' ? 'When Operecs opens' : r.till ? `${W.short(r.at)} \u2192 ${W.short(r.till)}` : W.short(r.at)]);
  if (r.pages.length > 4) list.push(['pages', `${r.pages.length} pages`]);
  else for (const p of r.pages) list.push(['pages', p.name || W.siteOf(p.url)]);
  for (const b of r.block) list.push(['block', `No ${W.blockName(b)}`]);
  if (r.quiet) list.push(['quiet', 'Notifications wait']);
  if (r.look) list.push(['look', r.look === 'dark' ? 'Dark' : 'Light']);
  if (r.space) list.push(['space', r.space]);
  if (r.replay) list.push(['replay', tapeName(r.replay)]);
  if (r.tidy) list.push(['tidy', 'Its tabs go away after']);
  const key = JSON.stringify([list, r.at, read.does]);
  if (key === shownParts) return;
  const had = new Set([...$('parts').querySelectorAll('.part')].map((p) => p.textContent));
  shownParts = key;
  $('parts').replaceChildren(...list.map(([kind, text]) => el('span', `part${had.has(text) ? ' old' : ''}`, icon(kind), el('span', '', text))));
  if (!r.at && read.does) for (const [at, text] of [['09:00', 'At 9:00'], ['start', 'When Operecs opens']]) $('parts').append(press(text, () => { when = { at }; shownParts = ''; parts(); field.focus(); }, 'part want'));
  if (!read.does && field.value.trim()) $('parts').append(el('span', 'none', list.length ? 'And what should happen?' : 'Say when, and what to open or close'));
  $('add').disabled = !(r.at && read.does);
}
field.addEventListener('input', () => { if (!field.value) when = {}; understand(); });
field.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('say').requestSubmit(); }
  if (e.key === 'Tab' && !field.value && !e.shiftKey) { e.preventDefault(); field.value = ghost.text; understand(); }
});
$('say').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('add').disabled) return;
  const saved = await api.saveRoutine(routine());
  if (!saved) return;
  field.value = '';
  when = {};
  understand();
  await load();
  light(saved.id, true);
});
// Sentences that write themselves while the field is empty
const ghost = { n: 0, text: IDEAS[0] };
function writeGhost(i = 0) {
  clearTimeout(ghost.timer);
  if (field.value) return void (ghost.timer = setTimeout(writeGhost, 1500));
  if (calm.matches) return void $('ghost').replaceChildren(ghost.text);
  const done = i >= ghost.text.length;
  $('ghost').replaceChildren(ghost.text.slice(0, i), el('b'));
  ghost.timer = setTimeout(() => {
    if (!done) return writeGhost(i + 1);
    ghost.n = (ghost.n + 1) % IDEAS.length;
    ghost.text = IDEAS[ghost.n];
    writeGhost();
  }, done ? 3600 : 26 + (ghost.text[i] === ',' ? 260 : 0));
}
$('ideas').append(...IDEAS.map((text) => press(text[0].toUpperCase() + text.slice(1), () => { field.value = text; field.focus(); understand(); })));

// ---- the week

// The night takes less room than the day
const NIGHT = 0.1;
const across = (m) => (m < 360 ? (m / 360) * NIGHT : NIGHT + ((m - 360) / 1080) * (1 - NIGHT));
const minuteAt = (x) => (x < NIGHT ? (x / NIGHT) * 360 : 360 + ((x - NIGHT) / (1 - NIGHT)) * 1080);
for (const h of [0, 6, 9, 12, 15, 18, 21]) {
  const at = `${across(h * 60) * 100}%`;
  const word = el('span', '', String(h));
  const line = el('i');
  word.style.left = line.style.left = at;
  if (!h) word.style.translate = 'none';
  $('hours').append(word, line);
}
const span = (r) => (r.till ? (W.minutes(r.till) - W.minutes(r.at) + 1440) % 1440 || 1440 : 0);
function week() {
  const today = new Date().getDay();
  $('week').hidden = !data.routines.length;
  $('days').replaceChildren(...WEEK.map((d) => {
    const row = el('div', `day${d === today ? ' this' : ''}`, el('span', '', innerWidth < 760 ? W.DAYS[d].slice(0, 3) : W.DAYS[d]));
    // what lies at the same time shares the height
    const pieces = [];
    for (const r of data.routines) {
      if (r.at === 'start') { if (r.days.includes(d)) pieces.push({ r, a: 0, b: 0 }); continue; }
      const [a, long] = [W.minutes(r.at), span(r)];
      if (r.days.includes(d)) pieces.push({ r, a, b: long ? Math.min(1440, a + long) : a });
      if (r.days.includes((d + 6) % 7) && a + long > 1440) pieces.push({ r, a: 0, b: a + long - 1440, rest: true });
    }
    let lanes = [];
    for (const p of pieces.sort((x, y) => x.a - y.a)) {
      if (lanes.length && lanes.every((e) => e <= p.a)) lanes = []; // nothing is left over from before
      const end = Math.max(p.b, p.a + (p.b > p.a ? 0 : 60));
      const lane = lanes.findIndex((e) => e <= p.a);
      p.lane = lane < 0 ? lanes.push(end) - 1 : ((lanes[lane] = end), lane);
      p.lanes = lanes;
    }
    for (const p of pieces) row.append(block(p, p.lanes.length));
    return row;
  }));
  clockHand();
}
function block({ r, a, b, lane, rest }, lanes) {
  const dot = b <= a;
  const e = el('button', `bk${dot ? ' dot' : ''}${r.on ? '' : ' off'}${r.until ? ' on' : ''}`, el('span', '', r.name));
  e.type = 'button';
  e.dataset.id = r.id;
  e.ariaLabel = `${r.name}: ${W.whenIn(r)}`;
  const high = 33 / lanes;
  Object.assign(e.style, { left: `${across(a) * 100}%`, width: dot ? '' : `calc(${(across(b) - across(a)) * 100}% - 1px)`, top: `${4 + lane * high}px`, height: dot && lanes === 1 ? '14px' : `${high - (lanes > 1 ? 1 : 0)}px`, lineHeight: `${high}px` });
  if (dot) Object.assign(e.style, lanes === 1 ? { top: '14px', lineHeight: '14px' } : { height: `${Math.min(14, high - 1)}px` });
  if (lanes > 2) e.style.fontSize = '10px';
  if (!dot && !rest) e.append(el('div', 'edge'));
  if (r.at !== 'start' && !rest) e.addEventListener('pointerdown', (ev) => move(ev, r, e, dot));
  e.addEventListener('click', () => !e.moved && toggle(r.id, true));
  e.addEventListener('pointerenter', () => light(r.id));
  e.addEventListener('pointerleave', () => light(null));
  return e;
}
// Dragging a block changes its time on all its days; its right edge changes the end
function move(ev, r, e, dot) {
  if (ev.button) return;
  const box = $('days').getBoundingClientRect();
  const all = [...$('days').querySelectorAll(`.bk[data-id="${r.id}"]`)];
  const edge = ev.target.className === 'edge';
  const [from, long] = [W.minutes(r.at), span(r)];
  const grip = minuteAt((ev.clientX - box.left) / box.width) - from;
  let [at, till] = [from, from + long];
  e.moved = false;
  const go = (m) => {
    if (!e.moved && Math.abs(m.clientX - ev.clientX) < 4) return;
    if (!e.moved) { e.setPointerCapture(ev.pointerId); for (const x of all) x.classList.add('held', 'lit'); }
    e.moved = true;
    const here = Math.round(minuteAt(Math.max(0, Math.min(0.9999, (m.clientX - box.left) / box.width))) / 5) * 5;
    if (edge) till = Math.max(from + 10, Math.min(1440, here));
    else { at = Math.max(0, Math.min(1435, Math.round((here - grip) / 5) * 5)); till = at + long; }
    for (const x of all) {
      x.style.left = `${across(at) * 100}%`;
      if (!dot) x.style.width = `calc(${(across(Math.min(1440, till)) - across(at)) * 100}% - 1px)`;
    }
    $('tip').hidden = false;
    $('tip').textContent = dot ? W.short(W.clock(at)) : `${W.short(W.clock(at))} \u2192 ${W.short(W.clock(till))}`;
    $('tip').style.left = `${m.clientX - $('week').getBoundingClientRect().left}px`;
  };
  const drop = async () => {
    removeEventListener('pointermove', go);
    removeEventListener('pointerup', drop);
    removeEventListener('pointercancel', drop);
    $('tip').hidden = true;
    if (!e.moved) return;
    await api.saveRoutine({ ...r, at: W.clock(at), till: dot ? r.till : W.clock(till) });
    setTimeout(load, 0);
  };
  addEventListener('pointermove', go);
  addEventListener('pointerup', drop);
  addEventListener('pointercancel', drop);
}
function clockHand() {
  const d = new Date();
  const left = parseFloat(getComputedStyle($('week')).paddingLeft);
  $('now').style.left = `calc(${left}px + (100% - ${left}px) * ${across(d.getHours() * 60 + d.getMinutes())})`;
}
setInterval(clockHand, 30000);

// ---- the list, and changing one by hand

function light(id, look = false) {
  for (const e of document.querySelectorAll('.bk, .rt')) e.classList.toggle('lit', !!id && e.dataset.id === id);
  if (!id || !look) return;
  const row = document.querySelector(`.rt[data-id="${id}"]`);
  if (row) row.scrollIntoView({ block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth' });
  setTimeout(() => light(null), 2200);
}
const time = (t) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

function toggle(id, look = false) {
  open = open === id ? null : id;
  for (const e of document.querySelectorAll('.edit')) {
    const mine = e.parentNode.dataset.id === open;
    if (mine && !e.firstChild.childNodes.length) e.firstChild.append(e.parentNode.make());
    e.getBoundingClientRect();
    e.classList.toggle('open', mine);
    e.parentNode.querySelector('.what').setAttribute('aria-expanded', String(mine));
  }
  if (look && open) document.querySelector(`[data-id="${id}"].rt`).scrollIntoView({ block: 'nearest', behavior: calm.matches ? 'auto' : 'smooth' });
}
function shell(item, cls, make, ...inside) {
  const row = el('div', `rt ${cls}`, el('div', 'head', ...inside));
  row.dataset.id = item.id;
  row.make = make;
  const edit = el('div', `edit${open === item.id ? ' open' : ''}`, el('div'));
  if (open === item.id) edit.firstChild.append(make());
  row.append(edit);
  row.addEventListener('pointerenter', () => light(item.id));
  row.addEventListener('pointerleave', () => light(null));
  return row;
}
function opener(item, ...inside) {
  const b = el('button', 'what', ...inside);
  b.type = 'button';
  b.setAttribute('aria-expanded', String(open === item.id));
  b.addEventListener('click', () => toggle(item.id));
  return b;
}
function card(r) {
  const on = el('input', 'switch');
  on.type = 'checkbox';
  on.checked = r.on;
  on.ariaLabel = `${r.name}, on`;
  on.addEventListener('change', () => api.turnRoutine(r.id, on.checked));
  const does = W.doesIn(r, { replayName: tapeName(r.replay) }).map((d) => d.text);
  const words = el('small', '', el('em', '', `${W.whenIn(r)}: `), does.length > 1 ? `${does.slice(0, -1).join(', ')} and ${does.at(-1)}` : does.join(''));
  const now = r.until ? [el('span', 'live', el('i'), `until ${time(r.until)}`), press('End now', () => api.endRoutine(r.id))] : [press('Start now', () => api.runRoutine(r.id))];
  return shell(r, r.on ? '' : 'off', () => editor(r), on, opener(r, el('b', '', r.name), words), ...now);
}

const save = async (r, changes) => { const next = await api.saveRoutine({ ...r, ...changes }); if (next) Object.assign(r, next); else load(); return next; };
function editor(r) {
  const grid = el('div', 'grid');
  const line = (name, ...inside) => { const l = el('div', 'line', ...inside); l.setAttribute('role', 'group'); l.ariaLabel = name; grid.append(el('div', 'lb', name), l); return l; };
  const input = (value, type, fn, label) => { const i = el('input'); i.type = type; i.value = value; i.ariaLabel = label; i.addEventListener('change', () => fn(i.value)); return i; };

  const name = line('Name', input(r.name, 'text', (v) => save(r, { name: v }), 'Name'));
  name.firstChild.maxLength = 40;
  const days = line('Days');
  days.classList.add('dayset');
  days.append(...WEEK.map((d) => {
    const b = press(W.DAYS[d][0], () => {
      const next = r.days.includes(d) ? r.days.filter((x) => x !== d) : [...r.days, d];
      if (next.length) save(r, { days: next });
    });
    b.ariaLabel = b.title = W.DAYS[d];
    b.setAttribute('aria-pressed', String(r.days.includes(d)));
    return b;
  }));
  const start = r.at === 'start';
  const at = line('When');
  const which = el('select');
  which.ariaLabel = 'When';
  which.append(new Option('At a time', 'time', false, !start), new Option('When Operecs opens', 'start', false, start));
  which.addEventListener('change', () => save(r, which.value === 'start' ? { at: 'start', long: W.sitesOf(r.block).length || r.quiet ? span(r) || 60 : null, till: null } : { at: '09:00', till: r.long ? W.clock(540 + r.long) : null, long: null }));
  at.append(which);
  if (!start) at.append(input(r.at, 'time', (v) => v && save(r, { at: v }), 'Starts'), el('span', 'none', 'until'), input(r.till || '', 'time', (v) => save(r, { till: v || null }), 'Ends'));
  else if (r.long) at.append(el('span', 'none', 'for'), input(r.long, 'number', (v) => save(r, { long: Math.max(1, Math.round(Number(v))) || 60 }), 'Minutes'), el('span', 'none', 'minutes'));

  const chip = (text, off, img) => { const t = el('span', 'tag'); if (img) { const i = el('img'); i.src = img; i.alt = ''; t.append(i); } t.append(el('span', '', text), cross(`Take off ${text}`, off)); return t; };
  const adder = (hint, fn) => {
    const i = el('input');
    i.placeholder = hint;
    i.ariaLabel = hint;
    i.spellcheck = false;
    i.addEventListener('keydown', (e) => { if (e.key === 'Enter' && i.value.trim()) { e.preventDefault(); fn(i.value.trim()); i.value = ''; } });
    i.addEventListener('blur', () => { if (i.value.trim()) fn(i.value.trim()); });
    return i;
  };
  const pages = line('Opens', ...r.pages.map((p, k) => chip(p.name || p.url.replace(/^https?:\/\/(www\.)?|\/$/g, ''), () => save(r, { pages: r.pages.filter((_, j) => j !== k) }), p.icon)));
  pages.append(adder('Add a page', (v) => { const got = W.read(`open ${v}`, data); if (got.pages.length) save(r, { pages: [...r.pages, ...got.pages.map((url) => ({ url, name: got.names[url] || '' }))] }); }));
  const have = new Set(r.pages.map((p) => p.url));
  const extra = data.tabs.filter((t) => !have.has(t.url));
  if (extra.length) pages.append(press(extra.length === 1 ? 'Add the open tab' : `Add the ${extra.length} open tabs`, () => save(r, { pages: [...r.pages, ...extra] })));

  const block = line('Keeps closed');
  block.append(...Object.entries(W.GROUPS).map(([id, g]) => { const on = r.block.includes(`@${id}`); const b = press(g.name[0].toUpperCase() + g.name.slice(1), () => save(r, { block: on ? r.block.filter((x) => x !== `@${id}`) : [...r.block, `@${id}`] })); b.setAttribute('aria-pressed', String(on)); return b; }));
  block.classList.add('seg');
  block.append(...r.block.filter((b) => b[0] !== '@').map((b) => chip(b, () => save(r, { block: r.block.filter((x) => x !== b) }))), adder('Add a site', (v) => save(r, { block: [...r.block, v.toLowerCase()] })));

  const check = (label, key) => { const c = el('input', 'switch'); c.type = 'checkbox'; c.checked = r[key]; c.ariaLabel = label; c.addEventListener('change', () => save(r, { [key]: c.checked })); return c; };
  line('Notifications wait', check('Notifications wait', 'quiet'));
  if (r.till || r.long) line('Closes its tabs after', check('Closes its tabs after', 'tidy'));
  const look = line('Look');
  look.classList.add('seg');
  look.append(...[[null, 'As it is'], ['dark', 'Dark'], ['light', 'Light']].map(([v, text]) => { const b = press(text, () => save(r, { look: v })); b.setAttribute('aria-pressed', String((r.look || null) === v)); return b; }));
  const pick = (label, key, none, options) => { const s = el('select'); s.ariaLabel = label; s.append(new Option(none, ''), ...options.map(([v, t]) => new Option(t, v, false, r[key] === v))); s.addEventListener('change', () => save(r, { [key]: s.value || null })); line(label, s); };
  if (data.spaces.length) pick('Goes to space', 'space', 'Stays where you are', data.spaces.map((s) => [s, s]));
  if (data.replays.length) pick('Repeats', 'replay', 'Nothing', data.replays.map((x) => [x.id, x.name]));
  grid.append(el('div', 'foot', press('Delete', async () => { open = null; await api.removeRoutine(r.id); }, 'danger'), press('Done', () => toggle(r.id))));
  return grid;
}

// ---- recorded tasks

const keysOf = (acc) => (acc || '').split('+').filter(Boolean).map((k) => (mac ? { ctrl: '\u2303', alt: '\u2325', shift: '\u21e7', cmdorctrl: '\u2318', cmd: '\u2318' }[k.toLowerCase()] || k : k));
const TEXT = {
  go: (s) => `Open ${s.name}`, click: (s) => (s.name ? `Click \u201c${s.name}\u201d` : 'Click'), choose: (s) => `Choose \u201c${s.label || s.value}\u201d${s.name ? ` in ${s.name}` : ''}`,
  type: (s) => (s.ask === 'secret' ? `You type your ${s.name || 'password'}` : `Type${s.name ? ` in ${s.name}` : ''}`), key: (s) => `Press ${{ Enter: 'Enter', Escape: 'Esc', ArrowDown: '\u2193', ArrowUp: '\u2191', ArrowLeft: '\u2190', ArrowRight: '\u2192' }[s.key] || s.key}`,
};
function tape(r) {
  const face = r.icon ? el('img') : el('span', 'letter', (r.site || '?')[0].toUpperCase());
  if (r.icon) { face.src = r.icon; face.alt = ''; }
  const strip = el('span', 'strip', ...r.steps.slice(0, 60).map((s) => el('i', `${s.do}${s.stop || s.ask === 'ask' || s.ask === 'secret' ? ' hold' : ''}`)));
  const key = el('select', 'keys');
  key.ariaLabel = `Key for ${r.name}`;
  key.append(new Option('No key', ''), ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => new Option(mac ? `\u2303\u2325${n}` : `Ctrl+Alt+${n}`, n, false, r.key === n)));
  key.addEventListener('change', () => api.updateReplay(r.id, { key: Number(key.value) || null }));
  const n = r.steps.length;
  return shell(r, 'tape', () => steps(r), face, opener(r, el('b', '', r.name), el('small', '', `${r.site} \u00b7 ${n} step${n === 1 ? '' : 's'}${r.runs ? ` \u00b7 done ${r.runs === 1 ? 'once' : `${r.runs} times`}` : ''}`), strip), key, press('Play', () => api.playReplay(r.id), 'primary'));
}
function steps(r) {
  const change = (i, s) => api.updateReplay(r.id, { steps: s ? r.steps.map((x, k) => (k === i ? s : x)) : r.steps.filter((_, k) => k !== i) });
  const list = el('ol', 'steps', ...r.steps.map((s, i) => {
    const t = el('span', 't', TEXT[s.do](s));
    const row = el('li', 'step', icon(s.do), t);
    if (s.do === 'type' && s.ask !== 'secret') {
      if (!s.ask || s.ask === 'ask') { const v = el('input'); v.value = s.value; v.ariaLabel = 'What is typed'; v.addEventListener('change', () => change(i, { ...s, value: v.value })); t.append(v); }
      const from = el('select');
      from.ariaLabel = 'Where the text comes from';
      from.append(...[['', 'Same each time'], ['ask', 'Ask me'], ['date', 'Today\u2019s date'], ['copied', 'What I copied']].map(([v, text]) => new Option(text, v, false, (s.ask || '') === v)));
      from.addEventListener('change', () => change(i, { ...s, ask: from.value || undefined }));
      row.append(from);
    } else row.append(el('span'));
    if (s.do !== 'go' && s.ask !== 'secret') { const b = press('Check with me first', () => change(i, { ...s, stop: !s.stop }), 'hold'); b.setAttribute('aria-pressed', String(!!s.stop)); row.append(b); } else row.append(el('span'));
    const x = cross('Take this step out', () => change(i, null));
    x.className = 'icon';
    x.disabled = r.steps.length < 2;
    row.append(x);
    return row;
  }));
  const name = el('input');
  name.value = r.name;
  name.maxLength = 60;
  name.ariaLabel = 'Name';
  name.addEventListener('change', () => api.updateReplay(r.id, { name: name.value }));
  return el('div', '', list, el('div', 'foot', name, press('Delete', () => { open = null; api.removeReplay(r.id); }, 'danger')));
}

// ---- all of it

let last = '';
async function load() {
  data = await api.routines();
  const now = JSON.stringify([data.routines, data.replays]);
  if (now === last) return;
  last = now;
  const y = scrollY;
  const at = document.activeElement && document.activeElement.closest('.edit') ? [...document.querySelectorAll('.edit.open :is(input, button, select)')].indexOf(document.activeElement) : -1;
  week();
  $('ideas').hidden = !!field.value || !!data.routines.length;
  $('list').hidden = !data.routines.length;
  $('list').replaceChildren(...data.routines.map(card));
  $('recs').replaceChildren(...data.replays.map(tape));
  const keys = keysOf(data.key).map((k) => el('kbd', '', k));
  $('how').replaceChildren(...(keys.length ? ['On any site, press ', ...keys, ', do something once and press it again. From then on one key does it for you, and stops for a look before it pays, sends or deletes.'] : ['On any site, choose Record a Task from the menu, do something once, and one key does it from then on.']));
  scrollTo(0, y);
  if (at >= 0) [...document.querySelectorAll('.edit.open :is(input, button, select)')][at]?.focus({ preventScroll: true });
}
api.onRoutines(load);
const asked = () => { const id = location.hash.slice(1); if (id && document.querySelector(`.rt[data-id="${CSS.escape(id)}"]`) && open !== id) toggle(id, true); };
addEventListener('hashchange', asked);
addEventListener('resize', () => data.routines.length && clockHand());
load().then(() => { understand(); writeGhost(); asked(); if (!location.hash) field.focus({ preventScroll: true }); });
