'use strict';

// What every tool in a page shares: a layer of its own over the page (closed shadow root, the
// browser's font and colors, nothing leaks either way), springs, and the lens for choosing a part.

const OUTFIT = require('../ui/fonts/outfit.woff2'); // bytes (esbuild's binary loader)

let font = null;
function useFont() {
  if (font) return;
  font = new FontFace('Operecs Outfit', OUTFIT.buffer, { weight: '100 900' }); // (from memory: a page's own rules for fonts don't apply)
  document.fonts.add(font);
  font.load().catch(() => {});
}

const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const LOOK = `
  :host { all: initial !important; position: fixed !important; inset: 0 !important; z-index: 2147483647 !important; pointer-events: none !important; color-scheme: dark !important; }
  * { box-sizing: border-box; margin: 0; font-family: 'Operecs Outfit', -apple-system, 'Segoe UI', sans-serif; }
  [hidden] { display: none !important; }
  .ov { position: fixed; inset: 0; pointer-events: auto; cursor: crosshair; }
  .bar { z-index: 2; position: fixed; bottom: 24px; left: 50%; translate: -50% 0; display: flex; align-items: center; gap: 6px; max-width: calc(100vw - 32px); padding: 6px; border-radius: 14px; background: #0c0b10; color: #f2eff6; border: 1px solid rgba(242, 239, 246, .16); box-shadow: 0 24px 60px -12px rgba(0, 0, 0, .65), 0 2px 8px rgba(0, 0, 0, .3); font-size: 14px; line-height: 20px; white-space: nowrap; pointer-events: auto; cursor: default; animation: rise .34s cubic-bezier(.2, .9, .25, 1.08); }
  @keyframes rise { from { opacity: 0; transform: translateY(18px) scale(.97); } }
  .bar .say { padding: 0 10px 0 12px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; }
  .bar .say i { font-style: normal; display: inline-block; width: 5px; height: 5px; margin-left: 1px; border-radius: 1px; background: #9b6cff; }
  .bar .keys { padding-right: 10px; color: #a8a3b2; font-size: 13px; }
  button { display: inline-flex; align-items: center; gap: 7px; height: 34px; padding: 0 14px; border: 0; border-radius: 9px; background: rgba(242, 239, 246, .09); color: #f2eff6; font-size: 13.5px; font-weight: 500; cursor: pointer; transition: background .14s, scale .14s; }
  button:hover { background: rgba(242, 239, 246, .17); }
  button:active { scale: .97; }
  button.main { background: #f2eff6; color: #0b0614; }
  button.main:hover { background: #fff; }
  button:focus-visible { outline: 2px solid #9b6cff; outline-offset: 2px; }
  button svg { flex: none; width: 16px; height: 16px; fill: none; stroke: currentColor; stroke-width: 1.5; stroke-linecap: round; stroke-linejoin: round; }
  .lens { position: fixed; left: 0; top: 0; pointer-events: none; border-radius: 10px; box-shadow: 0 0 0 1.5px rgba(255, 255, 255, .92), 0 0 0 200vmax rgba(7, 5, 12, .56), 0 18px 60px rgba(0, 0, 0, .5); opacity: 0; transition: opacity .2s; }
  .lens.on { opacity: 1; }
  .lens b { position: absolute; width: 8px; height: 8px; border-radius: 2px; background: #9b6cff; box-shadow: 0 0 0 1.5px #fff; }
  .lens b:nth-child(1) { left: -4px; top: -4px; } .lens b:nth-child(2) { right: -4px; top: -4px; }
  .lens b:nth-child(3) { left: -4px; bottom: -4px; } .lens b:nth-child(4) { right: -4px; bottom: -4px; }
  .tag { position: fixed; left: 0; top: 0; max-width: 320px; padding: 4px 10px; border-radius: 7px; background: #f2eff6; color: #0b0614; font-size: 12.5px; font-weight: 500; line-height: 18px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; pointer-events: none; opacity: 0; transition: opacity .16s; }
  .tag.on { opacity: 1; }
  @media (prefers-reduced-motion: reduce) { *, .bar { animation: none !important; transition: none !important; } }
`;

function make(tag, cls = '', text = '') {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}
// fixed drawings only, never anything from a page
function icon(paths) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 16 16');
  for (const d of [paths].flat()) {
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    svg.append(p);
  }
  return svg;
}
function button(label, onClick, { main = false, draw = null, title = '' } = {}) {
  const b = make('button', main ? 'main' : '');
  if (draw) b.append(icon(draw));
  if (label) b.append(label);
  if (title) { b.title = title; b.setAttribute('aria-label', title); }
  b.addEventListener('click', (e) => e.isTrusted && onClick(e)); // only the user's own clicks
  return b;
}

// A layer over the page. keys: (e) => true when the key was for the tool
function layer({ css = '', keys = null } = {}) {
  useFont();
  const host = document.createElement('operecs-layer');
  const root = host.attachShadow({ mode: 'closed' });
  const style = new CSSStyleSheet(); // (made in memory: a site's rules against added styles don't reach it)
  style.replaceSync(LOOK + css);
  root.adoptedStyleSheets = [style];
  document.documentElement.append(host);
  const ends = [];
  const typing = () => root.activeElement && /^(TEXTAREA|INPUT)$/.test(root.activeElement.tagName);
  const onKey = (e) => {
    if (!e.isTrusted) return;
    if (e.type === 'keydown' && keys && !e.isComposing && keys(e, root.activeElement)) e.preventDefault();
    else if (!typing()) return; // (what is typed into the tool isn't the page's either)
    e.stopImmediatePropagation();
  };
  const KEYS = ['keydown', 'keypress', 'keyup'];
  for (const type of KEYS) window.addEventListener(type, onKey, true);
  return {
    host, root,
    add: (...els) => { root.append(...els); return els[0]; },
    onClose: (fn) => ends.push(fn),
    close() {
      for (const type of KEYS) window.removeEventListener(type, onKey, true);
      host.remove();
      for (const fn of ends.splice(0)) fn();
    },
  };
}

// The words and buttons at the bottom; say(text) ends in the violet full stop
function bar(l, text, ...buttons) {
  const box = make('div', 'bar');
  box.setAttribute('role', 'status');
  const words = make('span', 'say');
  const keys = make('span', 'keys');
  const say = (t, k = '') => {
    words.textContent = t;
    if (!/[?!]$/.test(t)) words.append(make('i'));
    keys.textContent = k;
    keys.hidden = !k;
  };
  say(text);
  box.append(words, keys, ...buttons);
  l.add(box);
  return { box, say, set: (...next) => box.replaceChildren(words, keys, ...next) };
}

// Moves numbers toward others like something with weight. step(values) is called for each frame.
function spring(step, stiff = 420, damp = 36) {
  let now = null;
  let to = null;
  let speed = null;
  let last = 0;
  let id = 0;
  const run = (t) => {
    const dt = Math.min(0.032, (t - (last || t - 16)) / 1000);
    last = t;
    let still = true;
    for (let k = 0; k < 2; k++) {
      now.forEach((v, i) => {
        speed[i] += ((to[i] - v) * stiff - speed[i] * damp) * (dt / 2);
        now[i] = v + speed[i] * (dt / 2);
      });
    }
    now.forEach((v, i) => { if (Math.abs(to[i] - v) > 0.2 || Math.abs(speed[i]) > 2) still = false; });
    if (still) now = [...to];
    step(now);
    id = still ? 0 : requestAnimationFrame(run);
    if (still) last = 0;
  };
  return {
    to(next, jump = false) {
      to = [...next];
      if (!now || jump || calm()) {
        now = [...next];
        speed = next.map(() => 0);
        cancelAnimationFrame(id);
        id = 0;
        last = 0;
        step(now);
      } else if (!id) id = requestAnimationFrame(run);
    },
    stop() { cancelAnimationFrame(id); id = 0; },
    get at() { return now; },
  };
}

// What a part of a page is called, in the page's own words
function nameOf(el) {
  const tidy = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const label = tidy(el.getAttribute('aria-label')) || tidy(el.getAttribute('alt')) || tidy(el.getAttribute('title'));
  if (label) return label.slice(0, 60);
  const head = el.querySelector('h1, h2, h3, h4, h5, h6, [role=heading], legend, caption, th, figcaption, strong');
  const text = tidy(head && head.innerText) || tidy(el.innerText).slice(0, 60);
  if (text) return text.length > 44 ? `${text.slice(0, 42).trimEnd()}\u2026` : text;
  return { IMG: 'Picture', PICTURE: 'Picture', SVG: 'Drawing', VIDEO: 'Video', CANVAS: 'Chart', IFRAME: 'Embedded page', TABLE: 'Table', FORM: 'Form' }[el.tagName.toUpperCase()] || 'Part of the page';
}

// Choosing a part of the page: the lens glides from part to part and leaves the rest in the dark.
// ↑ and ↓ take more or less, dragging draws a part by hand; fine: begins with the smallest part. done({ el, rect, free }) or done(null).
function choose(l, { free = true, fine = false, onMove = null, done }) {
  const ov = make('div', 'ov');
  const lens = make('div', 'lens');
  lens.append(make('b'), make('b'), make('b'), make('b'));
  const tag = make('div', 'tag');
  l.add(ov, lens, tag);
  const glide = spring(([x, y, w, h]) => {
    Object.assign(lens.style, { transform: `translate(${x}px, ${y}px)`, width: `${Math.max(0, w)}px`, height: `${Math.max(0, h)}px` });
    const above = y > 34;
    tag.style.transform = `translate(${clamp(x, 8, Math.max(8, innerWidth - tag.offsetWidth - 8))}px, ${above ? y - 34 : Math.min(innerHeight - 34, y + h + 8)}px)`;
  });
  let chain = []; // the part under the pointer, then what it is in
  let depth = 0;
  let mouse = null;
  let from = null; // where a drag began
  let drawn = null;
  const rectOf = (el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; };
  const show = (r, name, jump) => {
    lens.classList.toggle('on', !!r);
    tag.classList.toggle('on', !!r);
    if (!r) return;
    tag.textContent = `${name}  ${Math.round(r.w)} \u00d7 ${Math.round(r.h)}`;
    const pad = drawn ? 0 : 4;
    lens.style.borderRadius = drawn ? '4px' : `${(parseFloat(getComputedStyle(chain[depth]).borderTopLeftRadius) || 4) + pad}px`; // the shape of the part itself
    glide.to([r.x - pad, r.y - pad, r.w + pad * 2, r.h + pad * 2], jump || !lens.classList.contains('on'));
    if (onMove) onMove(r);
  };
  const aim = (x, y, force) => {
    const under = document.elementsFromPoint(x, y).find((el) => el !== l.host && el !== document.documentElement && el !== document.body);
    if (!force && under === chain[0]) return;
    chain = [];
    for (let el = under; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      const r = el.getBoundingClientRect();
      const last = chain.at(-1) && chain.at(-1).getBoundingClientRect();
      if (r.width < 8 || r.height < 8 || (last && Math.abs(last.width - r.width) < 3 && Math.abs(last.height - r.height) < 3)) continue; // (a box around the same thing adds nothing)
      chain.push(el);
    }
    // a word or an icon is rarely what is meant: begin with the first part of some size
    depth = fine ? 0 : Math.max(0, chain.findIndex((el) => { const r = el.getBoundingClientRect(); return r.width >= 90 && r.height >= 44; }));
    show(chain[depth] && rectOf(chain[depth]), chain[depth] && nameOf(chain[depth]), !lens.classList.contains('on'));
  };
  const more = (by) => {
    depth = clamp(depth + by, 0, Math.max(0, chain.length - 1));
    if (chain[depth]) show(rectOf(chain[depth]), nameOf(chain[depth]));
  };
  const take = () => {
    if (drawn && drawn.w > 24 && drawn.h > 24) return done({ el: null, rect: drawn, free: true });
    if (chain[depth]) done({ el: chain[depth], rect: rectOf(chain[depth]), free: false });
  };
  ov.addEventListener('pointermove', (e) => {
    mouse = [e.clientX, e.clientY];
    if (free && from && (drawn || Math.hypot(e.clientX - from[0], e.clientY - from[1]) > 8)) {
      drawn = { x: Math.min(from[0], e.clientX), y: Math.min(from[1], e.clientY), w: Math.abs(e.clientX - from[0]), h: Math.abs(e.clientY - from[1]) };
      return show(drawn, 'Your own cut', true);
    }
    if (!from) aim(...mouse);
  });
  ov.addEventListener('pointerdown', (e) => { if (e.isTrusted && !e.button) { ov.setPointerCapture(e.pointerId); from = [e.clientX, e.clientY]; drawn = null; } });
  ov.addEventListener('pointerup', (e) => {
    if (!e.isTrusted || !from) return;
    from = null;
    if (!drawn) aim(e.clientX, e.clientY, !chain.length);
    take();
    drawn = null;
  });
  ov.addEventListener('wheel', (e) => {
    // the page still scrolls, and so does a list inside it
    let el = document.elementsFromPoint(e.clientX, e.clientY).find((x) => x !== l.host);
    for (; el && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      if (el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) {
        const was = el.scrollTop;
        el.scrollTop += e.deltaY;
        if (el.scrollTop !== was) { e.preventDefault(); break; }
      }
    }
    requestAnimationFrame(() => mouse && aim(...mouse, true));
  }, { passive: false });
  return {
    lens, tag, ov, more, take,
    key(e) { // the keys choosing understands
      if (e.key === 'ArrowUp') more(1);
      else if (e.key === 'ArrowDown') more(-1);
      else if (e.key === 'Enter') take();
      else return false;
      return true;
    },
    end() { glide.stop(); ov.remove(); lens.remove(); tag.remove(); },
  };
}

module.exports = { bar, button, calm, choose, clamp, icon, layer, make, nameOf, spring, useFont };
