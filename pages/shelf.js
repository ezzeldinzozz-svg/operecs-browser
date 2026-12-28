'use strict';

// The shelf: what was dropped on it, last first. Everything in it can be dragged out: files as files
// (lib/shelf.js starts that drag), links and text as themselves. How tall it is decides how large its
// view is, so nothing of the page beside it is covered.

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const SPRING = getComputedStyle(document.documentElement).getPropertyValue('--spring');
const svg = (d) => `<svg viewBox="0 0 16 16" aria-hidden="true">${d}</svg>`;
const X = svg('<path d="m4.5 4.5 7 7M11.5 4.5l-7 7"/>');
$('close').innerHTML = X;
$('clear').innerHTML = svg('<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5"/>');
$('all').innerHTML = svg('<rect x="5" y="5" width="8" height="8" rx="1.75"/><path d="M3 10.5V4.25C3 3.55 3.55 3 4.25 3h6.25"/>');

let items = [];
let mode = 'away';
let mine = false; // the drag over us started here
let landed = null; // where the last drop was
let leaving = null;
const node = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text !== undefined) e.textContent = text; return e; };
const bytes = (n) => (n > 1e6 ? `${(n / 1e6).toFixed(1)} MB` : n > 1e3 ? `${Math.round(n / 1e3)} KB` : `${n} bytes`);
const picture = (src, cls) => { const i = node('img', cls); i.src = src; i.alt = ''; i.draggable = false; return i; };

function draw(i) {
  const e = node('div', `it ${i.kind}${i.missing ? ' missing' : ''}`);
  e.dataset.id = i.id;
  e.draggable = !i.missing;
  e.tabIndex = 0;
  e.setAttribute('role', 'listitem');
  e.ariaLabel = `${i.title}${i.site ? `, from ${i.site}` : ''}`;
  if (i.kind === 'image' && i.picture) {
    const cap = node('span', 'cap');
    cap.append(node('b', '', i.title), node('small', '', i.missing ? 'The file isn’t there any more' : i.site || bytes(i.size)));
    e.append(picture(i.picture), cap);
  } else if (i.kind === 'text') {
    e.append(node('p', '', i.text));
    if (i.site) e.append(node('small', '', i.site));
  } else {
    e.classList.replace('image', 'file');
    const mark = node('span', 'mark');
    const src = i.icon || i.picture;
    if (src) mark.append(picture(src));
    else mark.textContent = (i.site || i.title || '?').charAt(0).toUpperCase();
    const words = node('span');
    words.append(node('b', '', i.title), node('small', '', i.missing ? 'The file isn’t there any more' : i.kind === 'link' ? i.site : bytes(i.size)));
    e.append(mark, words);
  }
  const off = node('button', 'off');
  off.innerHTML = X;
  off.title = off.ariaLabel = 'Take off the shelf';
  off.addEventListener('click', (ev) => { ev.stopPropagation(); remove([i.id]); });
  e.append(off);
  e.addEventListener('click', () => browserAPI.shelfOpen(i.id));
  e.addEventListener('dragstart', (ev) => take(ev, i));
  e.addEventListener('dragend', () => { mine = false; e.classList.remove('taken'); });
  e.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') browserAPI.shelfOpen(i.id);
    else if (ev.key === 'Backspace' || ev.key === 'Delete') { (e.nextSibling || e.previousSibling || $('close')).focus(); remove([i.id]); }
    else if (ev.key === 'c' && (ev.metaKey || ev.ctrlKey)) browserAPI.shelfCopy(i.id);
    else if (ev.key === 'ArrowDown' && e.nextSibling) e.nextSibling.focus();
    else if (ev.key === 'ArrowUp' && e.previousSibling) e.previousSibling.focus();
    else return;
    ev.preventDefault();
  });
  return e;
}

// What is new lands from where it was let go, and the others make room
async function show(fresh = null) {
  items = await browserAPI.shelfList();
  const list = $('list');
  const had = new Map([...list.children].map((e) => [e.dataset.id, e]));
  const before = new Map([...had.values()].map((e) => [e, e.getBoundingClientRect().y]));
  list.replaceChildren(...items.map((i) => (had.get(i.id) && !i.missing ? had.get(i.id) : draw(i))));
  $('all').hidden = items.filter((i) => !i.missing).length < 2;
  $('clear').hidden = !items.length;
  $('fan').replaceChildren(...(items.length ? items.slice(0, 3) : [null]).map((i, n) => {
    const c = node('span', i ? '' : 'none');
    c.style.setProperty('--n', n);
    if (!i) c.innerHTML = svg('<path d="M8 3.5v9M3.5 8h9" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>');
    else if (i.picture || i.icon) c.append(picture(i.picture || i.icon, i.kind === 'image' ? '' : 'small'));
    else c.textContent = (i.title || '?').charAt(0).toUpperCase();
    return c;
  }));
  measure();
  if (calm.matches || mode !== 'open') return;
  for (const [e, y] of before) {
    const by = y - e.getBoundingClientRect().y;
    if (e.isConnected && Math.abs(by) > 1) e.animate([{ transform: `translateY(${by}px)` }, { transform: 'none' }], { duration: 480, easing: SPRING });
  }
  const e = fresh && list.querySelector(`[data-id="${fresh}"]`);
  if (!e) return;
  list.scrollTop = 0;
  const r = e.getBoundingClientRect();
  const from = landed || { x: r.right, y: r.y + r.height / 2 };
  landed = null;
  e.animate([{ transform: `translate(${from.x - r.x - r.width / 2}px, ${from.y - r.y - r.height / 2}px) scale(0.5) rotate(-6deg)`, opacity: 0.4 }, { opacity: 1, offset: 0.2 }, { transform: 'none', opacity: 1 }], { duration: 640, easing: SPRING });
}
let told = 0;
function measure() {
  const tall = $('shelf').querySelector('header').offsetHeight + ($('undo').hidden ? 0 : $('undo').offsetHeight) + (items.length ? $('list').scrollHeight : $('empty').offsetHeight) + 48;
  if (tall !== told) browserAPI.shelfHeight((told = tall));
}
$('list').addEventListener('load', measure, true); // (a picture's height)

// ---------------------------------------------------------------- dropping on it

function read(t) {
  const out = { files: [...t.files], link: '', image: '', title: '', text: t.getData('text/plain') };
  const uri = t.getData('text/uri-list').split(/\r?\n/).find((l) => l && !l.startsWith('#')) || '';
  const html = t.getData('text/html');
  if (html) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const img = doc.querySelector('img[src]');
    const words = doc.body.textContent.replace(/\s+/g, ' ').trim();
    out.title = words;
    if (img && !words) Object.assign(out, { image: /^(https?|data):/i.test(img.getAttribute('src')) ? img.getAttribute('src') : uri, title: img.alt || '' });
  }
  if (/^https?:/i.test(uri)) out.link = uri;
  else if (/^https?:\/\/\S+$/i.test(out.text.trim())) out.link = out.text.trim();
  return out;
}
let depth = 0;
addEventListener('dragenter', (e) => {
  if (mine) return;
  e.preventDefault();
  if (!depth++) { document.body.classList.add('over'); browserAPI.shelfOver(); }
});
addEventListener('dragover', (e) => { if (mine) return; e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
addEventListener('dragleave', () => {
  if (mine) return;
  depth = Math.max(0, depth - 1);
  if (!depth) { document.body.classList.remove('over'); soonAway(500); }
});
addEventListener('drop', async (e) => {
  e.preventDefault();
  depth = 0;
  document.body.classList.remove('over');
  if (mine) return;
  landed = { x: e.clientX, y: e.clientY };
  const what = read(e.dataTransfer);
  what.files = await Promise.all(what.files.map(async (f) => {
    const path = browserAPI.filePath(f);
    return { name: f.name, type: f.type, path, bytes: path || f.size > 6e7 ? null : new Uint8Array(await f.arrayBuffer()) };
  }));
  await browserAPI.shelfDrop(what);
  soonAway(2600);
});

// ---------------------------------------------------------------- taking things off it

function take(e, i) {
  mine = true;
  clearTimeout(leaving);
  if (i.kind === 'image' || i.kind === 'file') {
    e.preventDefault(); // the Mac's own drag of the file takes over
    browserAPI.shelfTake([i.id]);
    return void setTimeout(() => (mine = false), 1500);
  }
  const t = e.dataTransfer;
  t.effectAllowed = 'copyLink';
  if (i.kind === 'link') {
    const a = node('a', '', i.title);
    a.href = i.url;
    t.setData('text/uri-list', i.url);
    t.setData('text/plain', i.url);
    t.setData('text/html', a.outerHTML);
  } else t.setData('text/plain', i.text);
  e.currentTarget.classList.add('taken');
}
$('all').addEventListener('dragstart', (e) => {
  e.preventDefault();
  mine = true;
  browserAPI.shelfTake(items.filter((i) => !i.missing).map((i) => i.id));
  setTimeout(() => (mine = false), 1500);
});
let undoTimer = null;
function remove(ids) {
  browserAPI.shelfRemove(ids);
  $('undo').hidden = false;
  $('undo').querySelector('span').textContent = ids.length > 1 ? `${ids.length} things taken off` : 'Taken off';
  clearTimeout(undoTimer);
  undoTimer = setTimeout(() => { $('undo').hidden = true; measure(); }, 8000);
}
$('undo').querySelector('button').addEventListener('click', () => { clearTimeout(undoTimer); $('undo').hidden = true; browserAPI.shelfBack(); });
$('clear').addEventListener('click', () => remove(items.map((i) => i.id)));

// ---------------------------------------------------------------- coming and going

const away = (focus = false) => { clearTimeout(leaving); browserAPI.shelfAway(focus); };
let brief = false; // it came by itself, so it leaves by itself
function soonAway(ms) {
  brief = true;
  clearTimeout(leaving);
  leaving = setTimeout(() => { if (!depth && !document.querySelector('#shelf:hover')) away(); }, ms);
}
document.documentElement.addEventListener('pointerleave', () => brief && !mine && soonAway(900));
document.documentElement.addEventListener('pointerenter', () => clearTimeout(leaving));
$('close').addEventListener('click', () => away(true));
addEventListener('keydown', (e) => { if (e.key === 'Escape') away(true); });
browserAPI.onShelfMode(async ({ mode: next, brief: soon, first }) => {
  if (next === 'pocket') document.querySelector('#pocket > span').textContent = first ? 'Drop it here for later' : 'Shelf';
  if (next !== 'away') await show();
  mode = next;
  brief = soon;
  document.body.dataset.mode = next;
  depth = next === 'away' ? 0 : depth;
});
browserAPI.onShelfLinger(() => soonAway(2600));
browserAPI.onShelfChanged((fresh) => show(fresh));
show();
