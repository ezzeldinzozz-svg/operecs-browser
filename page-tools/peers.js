'use strict';

// On a page others of a shared space are looking at too (lib/shared.js): each one's pointer, with their
// name, where it is on their copy of the page. It is told as "this far into that element", so it lands
// right in windows of other sizes. And a line for what someone did to the page you are reading.

const { bar, button, calm, clamp, layer, make, spring } = require('./kit');

const { ipc, selectorFor } = globalThis.operecsPage;
const EVERY = 90; // ms between two positions sent
const IDLE = 6000; // then a pointer fades

let here = null; // { l, them: Map(id -> pointer) }

const CSS = `
  .pt { position: fixed; left: 0; top: 0; pointer-events: none; transition: opacity .35s; will-change: transform; }
  .pt svg { display: block; width: 22px; height: 22px; margin: -2px 0 0 -2px; fill: var(--who); stroke: #fff; stroke-width: 1.4; stroke-linejoin: round; filter: drop-shadow(0 2px 5px rgba(0, 0, 0, .35)); overflow: visible; }
  .pt b { position: absolute; left: 15px; top: 17px; max-width: 160px; padding: 3px 9px 4px; border-radius: 4px 9px 9px 9px; background: var(--who); color: #fff; font-size: 12px; font-weight: 600; line-height: 15px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; box-shadow: 0 4px 14px rgba(0, 0, 0, .25); }
  .pt.idle { opacity: 0; }
  .pt.out svg { visibility: hidden; }
  .rip { position: fixed; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 4px; background: var(--who); pointer-events: none; animation: rip .55s ease-out forwards; }
  @keyframes rip { to { scale: 4.5; opacity: 0; } }
  button.edge { position: fixed; left: 50%; translate: -50% 0; height: 30px; padding: 0 13px 0 6px; gap: 8px; border-radius: 999px; background: #0c0b10; border: 1px solid rgba(242, 239, 246, .16); font-size: 12.5px; pointer-events: auto; box-shadow: 0 12px 30px -8px rgba(0, 0, 0, .5); animation: rise .3s cubic-bezier(.2, .9, .25, 1.08); }
  button.edge i { display: grid; place-items: center; width: 19px; height: 19px; border-radius: 6px; background: var(--who); font-style: normal; font-size: 10.5px; font-weight: 600; }
`;
const point = 'M3 2.5 13 7.25 8.5 8.75 6.5 13z';
function arrow() {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  p.setAttribute('d', point);
  svg.append(p);
  return svg;
}

// ---- yours, for them

let sent = 0;
let later = null;
let last = null;
const names = new WeakMap(); // element -> its selector (looking for one takes a moment)
function tell(e, click = false) {
  last = { x: e.clientX, y: e.clientY, over: e.target, c: click };
  if (click) return say();
  if (!later) later = setTimeout(say, Math.max(0, EVERY - (performance.now() - sent)));
}
function say() {
  clearTimeout(later);
  later = null;
  if (!here || !last) return;
  sent = performance.now();
  const { x, y, over, c } = last;
  last.c = false;
  const root = document.documentElement;
  const at = { X: (x + scrollX) / Math.max(1, root.scrollWidth), Y: (y + scrollY) / Math.max(1, root.scrollHeight), c };
  if (over instanceof Element && over !== root && over !== document.body) {
    if (!names.has(over)) names.set(over, (selectorFor(over) || {}).s || '');
    const s = names.get(over);
    const r = over.getBoundingClientRect();
    if (s && r.width && r.height) Object.assign(at, { s, x: (x - r.left) / r.width, y: (y - r.top) / r.height });
  }
  ipc.send('shared:point', at);
}
const onMove = (e) => e.isTrusted && tell(e);
const onDown = (e) => e.isTrusted && tell(e, true);

// ---- theirs, for you

function find(at) { // where it is in this window
  let hit = null;
  try {
    hit = at.s && document.querySelector(at.s);
  } catch {
    // not a selector here
  }
  const r = hit && hit.getBoundingClientRect();
  if (r && r.width) return [r.left + r.width * at.x, r.top + r.height * at.y];
  const root = document.documentElement;
  return [at.X * root.scrollWidth - scrollX, at.Y * root.scrollHeight - scrollY];
}
function place(p, jump = false) {
  if (!p.at) return;
  const [x, y] = find(p.at);
  const out = y < 0 ? 'up' : y > innerHeight ? 'down' : '';
  if (out && p.who.follow && !p.going) {
    p.going = true;
    scrollBy({ top: y - innerHeight / 2, behavior: calm() ? 'auto' : 'smooth' });
    setTimeout(() => (p.going = false), 700);
  }
  p.box.classList.toggle('out', !!out);
  p.box.style.visibility = out ? 'hidden' : '';
  if (out !== p.out) {
    p.out = out;
    if (p.edge) p.edge.remove();
    p.edge = null;
    if (out && !p.who.follow) {
      const i = make('i', '', (p.who.name.trim()[0] || '?').toUpperCase());
      p.edge = button('', () => { const [, now] = find(p.at); scrollBy({ top: now - innerHeight / 2, behavior: calm() ? 'auto' : 'smooth' }); });
      p.edge.className = 'edge';
      p.edge.style.setProperty('--who', p.who.color);
      p.edge.style[out === 'up' ? 'top' : 'bottom'] = '14px';
      p.edge.append(i, `${p.who.name} is ${out === 'up' ? 'further up' : 'further down'}`);
      here.l.add(p.edge);
    }
  }
  p.to([clamp(x, -30, innerWidth), clamp(y, -30, innerHeight)], jump);
}
function hear(_e, at) {
  const p = here && here.them.get(at.id);
  if (!p) return;
  const first = !p.at;
  p.at = at;
  p.box.classList.remove('idle');
  if (p.edge) p.edge.hidden = false;
  clearTimeout(p.quiet);
  p.quiet = setTimeout(() => { p.box.classList.add('idle'); if (p.edge) p.edge.hidden = true; }, IDLE);
  place(p, first);
  if (!at.c || p.out) return;
  const rip = make('div', 'rip');
  const [x, y] = find(at);
  Object.assign(rip.style, { left: `${x}px`, top: `${y}px` });
  rip.style.setProperty('--who', p.who.color);
  here.l.add(rip);
  setTimeout(() => rip.remove(), 600);
}
const onScroll = () => { for (const p of here ? here.them.values() : []) place(p, true); };

// Who else is on this page (nobody: everything goes away)
function peers({ people }) {
  if (!people.length) {
    if (!here) return true;
    ipc.off('peers:at', hear);
    for (const [type, fn] of [['pointermove', onMove], ['pointerdown', onDown], ['scroll', onScroll], ['resize', onScroll]]) window.removeEventListener(type, fn, true);
    here.l.close();
    here = null;
    return true;
  }
  if (!here) {
    here = { l: layer({ css: CSS }), them: new Map() };
    ipc.on('peers:at', hear);
    for (const [type, fn] of [['pointermove', onMove], ['pointerdown', onDown], ['scroll', onScroll], ['resize', onScroll]]) window.addEventListener(type, fn, { capture: true, passive: true });
  }
  for (const [id, p] of here.them) {
    if (people.some((x) => x.id === id)) continue;
    p.box.remove();
    if (p.edge) p.edge.remove();
    here.them.delete(id);
  }
  for (const who of people) {
    const old = here.them.get(who.id);
    if (old) {
      old.who = who;
      old.box.style.setProperty('--who', who.color);
      old.box.lastChild.textContent = who.name;
      continue;
    }
    const box = make('div', 'pt idle');
    box.style.setProperty('--who', who.color);
    box.append(arrow(), make('b', '', who.name));
    here.l.add(box);
    const move = spring(([x, y]) => { box.style.transform = `translate(${x}px, ${y}px)`; }, 260, 30);
    here.them.set(who.id, { who, box, out: '', edge: null, at: null, to: (v, jump) => move.to(v, jump || calm()) });
  }
  return true;
}

// ---- what someone did to this page

let line = null;
function news({ who, gone, title }) {
  if (line) line.close();
  const l = layer({ css: `.bar i.f { display: grid; place-items: center; flex: none; width: 26px; height: 26px; margin-left: 5px; border-radius: 8px; font-style: normal; font-size: 13px; font-weight: 600; } .bar .say { max-width: 420px; }` });
  line = l;
  const end = (what) => { ipc.send('shared:answer', what); l.close(); if (line === l) line = null; };
  const b = bar(l, gone ? `${who.name} closed this tab. You still have it` : `${who.name} went on${title ? ` to \u201c${title}\u201d` : ''}`);
  const f = make('i', 'f', (who.name.trim()[0] || '?').toUpperCase());
  f.style.background = who.color;
  const buttons = gone
    ? [button('Close it too', () => end('close')), button('Put it back for all', () => end('back'), { main: true })]
    : [button('Stay here', () => end('stay')), button('Go there too', () => end('go'), { main: true })];
  b.set(...buttons);
  b.box.prepend(f);
  return true;
}

// (for scripts/shared-test.js: the layer is closed)
const whereNow = () => [...(here ? here.them.values() : [])].map((p) => { const [x, y] = p.at ? find(p.at) : [-1, -1]; return { name: p.who.name, idle: p.box.classList.contains('idle'), over: (document.elementsFromPoint(x, y).find((e) => e.id) || {}).id || '' }; });

module.exports = { ask: { peers, 'peer-news': news, 'peers-where': whereNow } };
