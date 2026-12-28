'use strict';

// Restyle any site (lib/restyle.js keeps what was chosen): other colors, type and spacing, with
// everything in the page keeping its place. The site's own background and text are the two ends of a
// scale; every color found on that scale moves to the same place on the chosen one, and what has a
// color of its own (buttons, links) turns toward the chosen accent. Each distinct combination of
// colors and type becomes one rule in a user style sheet, which no page can overrule or see blocked.

const { button, calm, clamp, layer, make, useFont } = require('./kit');
const { fromLch, toLch } = require('../pages/space-look');
const { ipc, webFrame } = globalThis.operecsPage;

const MARK = 'data-operecs-r';
const MOST = 14000; // elements looked at in one go
const FONTS = {
  page: '', outfit: "'Operecs Outfit'", system: 'system-ui', rounded: 'ui-rounded, system-ui', serif: "'New York', ui-serif, Georgia", book: "'Iowan Old Style', 'Palatino', Georgia", mono: 'ui-monospace, Menlo',
};
const THEMES = [
  { name: 'Paper', bg: '#f7f3ea', fg: '#2b2620', accent: '#b4532a' },
  { name: 'Snow', bg: '#fbfbfd', fg: '#1b1b22', accent: '#3a63e8' },
  { name: 'Sage', bg: '#e9efe6', fg: '#22301f', accent: '#2f7d4f' },
  { name: 'Blush', bg: '#fbeeee', fg: '#3b1f28', accent: '#c93a68' },
  { name: 'Ink', bg: '#0b0a0f', fg: '#ece9f2', accent: '#9b6cff' },
  { name: 'Midnight', bg: '#0c1524', fg: '#dfe8f5', accent: '#56a8f5' },
  { name: 'Forest', bg: '#0d1a14', fg: '#dcebe0', accent: '#4fc58a' },
  { name: 'Ember', bg: '#1a100c', fg: '#f3e4d9', accent: '#f08a4b' },
];
const PLAIN = { theme: null, font: 'page', size: 100, line: 100, letters: 0, corners: -1, pictures: 'full' };

// ---- the page's colors as numbers

const known = new Map();
let pen = null;
function read(text) { // 'rgb(…)' and whatever else a computed color can be → [r, g, b, alpha]
  let c = known.get(text);
  if (c) return c;
  const m = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/.exec(text);
  if (m) c = [m[1], m[2], m[3], m[4] ?? 1].map(Number);
  else {
    pen ||= new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true });
    pen.clearRect(0, 0, 1, 1);
    pen.fillStyle = 'rgba(0, 0, 0, 0)';
    pen.fillStyle = text;
    pen.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = pen.getImageData(0, 0, 1, 1).data;
    c = [r, g, b, a / 255];
  }
  if (known.size > 4000) known.clear();
  known.set(text, c);
  return c;
}
const COLORS = /(?:rgba?|oklch|oklab|lab|lch|color)\([^()]*\)/g;
const middle = (list) => { const all = list.map((x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16))); return hex([0, 1, 2].map((i) => all.reduce((n, c) => n + c[i], 0) / all.length)); };
const hex = (c) => `#${c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const lch = (c) => toLch(hex(c));

// How the page is without us: its background, its text, and the color it uses most for links and buttons
function basis() {
  const look = (el) => el && read(getComputedStyle(el).backgroundColor);
  const under = [document.body, document.documentElement].map(look).find((c) => c && c[3] > 0.5);
  const dark = /dark/.test(getComputedStyle(document.documentElement).colorScheme) && matchMedia('(prefers-color-scheme: dark)').matches;
  const bg = under || (dark ? [18, 18, 18, 1] : [255, 255, 255, 1]);
  const text = [...document.querySelectorAll('body, main, article, h1, h2, h3, h4, p, li, td, strong, label, span')].slice(0, 160).map((el) => read(getComputedStyle(el).color));
  const apart = (c) => Math.abs(lch(c).l - lch(bg).l);
  let fg = text.reduce((a, b) => (apart(b) > apart(a) ? b : a), read(getComputedStyle(document.body).color));
  if (Math.abs(lch(fg).l - lch(bg).l) < 0.3) fg = lch(bg).l > 0.5 ? [20, 20, 20, 1] : [240, 240, 240, 1];
  const hues = new Map();
  for (const el of [...document.querySelectorAll('a, button, [role=button], input[type=submit]')].slice(0, 300)) {
    const s = getComputedStyle(el);
    for (const c of [read(s.backgroundColor), read(s.color)]) {
      const { c: chroma, h } = lch(c);
      if (c[3] > 0.5 && chroma > 0.07) { const k = Math.round(h * 4); hues.set(k, (hues.get(k) || 0) + 1); }
    }
  }
  const top = [...hues].sort((a, b) => b[1] - a[1])[0];
  return { bg: hex(bg), fg: hex(fg), hue: top ? top[0] / 4 : null };
}

// color → its place in the chosen theme. over: what the text stands on, already moved
function mover(theme, base) {
  const [B, F, b, f, A] = [toLch(theme.bg), toLch(theme.fg), toLch(base.bg), toLch(base.fg), toLch(theme.accent)];
  const span = f.l - b.l;
  const made = new Map();
  return (c, kind, over) => {
    if (c[3] === 0) return null;
    const key = `${c}|${kind}|${over || ''}`;
    if (made.has(key)) return made.get(key);
    const { l, c: chroma, h } = lch(c);
    const t = (l - b.l) / span;
    let L = t >= 0 ? B.l + (F.l - B.l) * Math.min(1.08, t) : B.l + (B.l - F.l) * Math.max(-0.5, t) * -0.42;
    let C = B.c + (F.c - B.c) * clamp(t, 0, 1);
    let H = t < 0.5 ? B.h : F.h;
    if (chroma > 0.04) {
      const strong = Math.min(1, (chroma - 0.04) / 0.06);
      const turn = base.hue === null ? 0 : Math.atan2(Math.sin(h - base.hue), Math.cos(h - base.hue));
      H = A.h + turn * 0.4;
      const solid = kind === 'bg' && chroma > 0.09;
      C = strong * Math.min(A.c * 1.1, chroma * 1.1) + (1 - strong) * C;
      L = solid ? A.l * 0.6 + l * 0.4 : kind === 'bg' ? L : L * 0.4 + A.l * 0.6;
    }
    if (over) { // text is always readable on what it stands on
      const o = toLch(over).l;
      const need = chroma > 0.04 ? 0.36 : t > 0.75 ? 0.52 : 0.38;
      if (Math.abs(L - o) < need) L = o > 0.58 ? Math.max(0.08, o - need) : Math.min(0.98, o + need);
    }
    const [r, g, bl] = fromLch(clamp(L, 0, 1), C, H).map((v) => Math.round(v * 255));
    const out = { css: c[3] < 1 ? `rgba(${r}, ${g}, ${bl}, ${c[3]})` : `rgb(${r}, ${g}, ${bl})`, hex: hex([r, g, bl]) };
    made.set(key, out);
    return out;
  };
}

// ---- wearing it

const ICONS = /icon|awesome|symbol|glyph|fontello|material/i;
const SKIP = new Set(['SCRIPT', 'STYLE', 'LINK', 'META', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'TITLE', 'BR', 'OPERECS-LAYER']);

function wearer() {
  let style = null; // { …PLAIN, base }
  let move = null;
  let key = null; // of the inserted style sheet
  let rules = new Map(); // combination → its number
  let text = '';
  const roots = new Set(); // the document and every open shadow root in it
  const pending = new Set();
  let timer = 0;
  let cost = 0;
  let still = 0;

  const insert = (css) => { const next = css ? webFrame.insertCSS(css, { cssOrigin: 'user' }) : null; if (key) webFrame.removeInsertedCSS(key); key = next; };
  const everything = () => {
    const { theme, corners, pictures } = style;
    const own = "operecs-layer { view-transition-name: operecs-tool; }\n";
    return own
      + (theme ? `html { background-color: ${theme.bg} !important; color-scheme: ${toLch(theme.bg).l > 0.5 ? 'light' : 'dark'} !important; }\n::selection { background: ${theme.accent}55 !important; }\n` : '')
      + (corners >= 0 ? `:where(button, input:not([type=radio]), select, textarea, img, video, [class*=card i], [class*=btn i], [class*=button i], [class*=box i]) { border-radius: ${corners}px !important; }\n` : '')
      + (pictures === 'soft' ? ':where(img, video, picture, canvas) { filter: brightness(.82) saturate(.8) !important; }\n' : pictures === 'grey' ? ':where(img, video, canvas) { filter: grayscale(1) !important; }\n' : '')
      + text;
  };

  function* walk(root) {
    if (root.nodeType === 1) yield root;
    for (const el of root.querySelectorAll ? root.querySelectorAll('*') : []) yield el;
  }

  // One combination of colors and type → the declarations for it
  function dress(s, el, back) {
    const out = [];
    const { theme } = style;
    let over = back.get(el);
    if (theme) {
      const bg = read(s.backgroundColor);
      const image = s.backgroundImage;
      if (bg[3] > 0) out.push(`background-color:${move(bg, 'bg').css}`);
      if (image !== 'none' && !/url\(/.test(image)) out.push(`background-image:${image.replace(COLORS, (c) => (move(read(c), 'bg') || { css: c }).css)}`);
      if (over !== 'picture') {
        const c = move(read(s.color), 'text', over);
        if (c) out.push(`color:${c.css}`, `-webkit-text-fill-color:${s.webkitTextFillColor === s.color ? 'currentcolor' : s.webkitTextFillColor}`);
      }
      for (const side of ['Top', 'Right', 'Bottom', 'Left']) {
        if (parseFloat(s[`border${side}Width`]) > 0 && s[`border${side}Style`] !== 'none') { const c = move(read(s[`border${side}Color`]), 'line'); if (c) out.push(`border-${side.toLowerCase()}-color:${c.css}`); }
      }
      if (el.localName === 'img' && el.offsetHeight < 100 && /\.svg(\?|#|$)|^data:image\/svg/i.test(el.currentSrc) && toLch(theme.bg).l > 0.5 !== toLch(style.base.bg).l > 0.5) out.push('filter:invert(1) hue-rotate(180deg)'); // a drawn logo made for the other ground
      if (el.namespaceURI === 'http://www.w3.org/2000/svg') {
        for (const p of ['fill', 'stroke']) if (/^rgb/.test(s[p]) && over !== 'picture') { const c = move(read(s[p]), 'text', over); if (c) out.push(`${p}:${c.css}`); }
      }
    }
    const mono = /mono|courier|consolas|menlo/i.test(s.fontFamily);
    if (!ICONS.test(s.fontFamily) && !(el.localName === 'i' && !el.textContent.trim())) {
      if (style.font !== 'page' && !mono) out.push(`font-family:${FONTS[style.font]}, sans-serif`);
      if (style.size !== 100) out.push(`font-size:${Math.round(parseFloat(s.fontSize) * style.size) / 100}px`);
      if (style.letters) out.push(`letter-spacing:${style.letters / 100}em`);
      if (style.line !== 100 && s.display !== 'inline') {
        const size = parseFloat(s.fontSize);
        const now = s.lineHeight === 'normal' ? 1.25 : parseFloat(s.lineHeight) / size;
        if (now > 0.95 && now < 3) out.push(`line-height:${(Math.round(now * style.line / 5) * 5 / 100).toFixed(2)}`);
      }
    }
    return out.length ? out.join(';') : '';
  }

  // Reads how the elements are without us, then marks each with its combination. Everything is read
  // first and written after, so the page is laid out twice at most.
  function dressAll(list) {
    const begun = performance.now();
    insert('*, ::before, ::after { transition: none !important; }'); // (a color on its way to another would be read midway)
    for (const el of list) if (el.hasAttribute(MARK)) el.removeAttribute(MARK);
    const back = new Map();
    const got = [];
    const underOf = (el) => { // what an element's text stands on
      if (!el) return style.theme.bg;
      if (back.has(el)) return back.get(el);
      const s = getComputedStyle(el);
      const c = read(s.backgroundColor);
      const up = el.parentElement || (el.getRootNode().host ?? null);
      const image = s.backgroundImage;
      const shades = image.includes('gradient') && !/url\(/.test(image) ? (image.match(COLORS) || []).map(read).filter((x) => x[3] > 0.5) : [];
      const own = /url\(/.test(image) && el.offsetHeight > 60 && el !== document.body ? 'picture' : shades.length ? middle(shades.map((x) => move(x, 'bg').hex)) : c[3] > 0.5 ? move(c, 'bg').hex : underOf(up);
      back.set(el, own);
      return own;
    };
    let n = 0;
    for (const el of list) {
      if (SKIP.has(el.tagName) || !el.isConnected) continue;
      if (++n > MOST) break;
      if (el.shadowRoot && !roots.has(el.shadowRoot)) watch(el.shadowRoot);
      const s = getComputedStyle(el);
      if (s.display === 'none' && !el.shadowRoot) { continue; }
      if (style.theme) underOf(el);
      got.push([el, dress(s, el, back)]);
      for (const which of ['::before', '::after']) {
        const p = getComputedStyle(el, which);
        if (p.content === 'none' || p.content === 'normal') continue;
        const d = style.theme ? dress(p, { namespaceURI: '', localName: '', textContent: 'x' }, { get: () => back.get(el) }).replace(/font-family:[^;]*;?/, ICONS.test(p.fontFamily) || /["'][\ue000-\uf8ff]/.test(p.content) ? '' : '$&') : '';
        if (d) got.at(-1)[1] += `|${which}|${d}`;
      }
    }
    for (const [el, d] of got) {
      if (!d) continue;
      let id = rules.get(d);
      if (!id) {
        id = rules.size + 1;
        rules.set(d, id);
        const [own, ...parts] = d.split('|');
        if (own) text += `[${MARK}="${id}"]{${own.replace(/;|$/g, ' !important;')}}\n`;
        for (let i = 0; i < parts.length; i += 2) text += `[${MARK}="${id}"]${parts[i]}{${parts[i + 1].replace(/;|$/g, ' !important;')}}\n`;
      }
      el.setAttribute(MARK, id);
    }
    insert(everything());
    cost = performance.now() - begun;
  }

  const watcher = new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === 'childList') for (const n of m.addedNodes) { if (n.nodeType === 1 && !SKIP.has(n.tagName)) pending.add(n); }
      else if (!m.target.closest || !m.target.closest('operecs-layer')) pending.add(m.target);
    }
    if (pending.size) soon();
  });
  function watch(root) {
    roots.add(root);
    watcher.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'style', 'hidden', 'aria-expanded', 'open'] });
  }
  function soon() {
    if (timer || !style) return;
    const wait = cost < 6 ? 0 : Math.min(900, cost * 7); // busy pages are followed less closely, never slowed down
    timer = setTimeout(() => requestAnimationFrame(() => {
      timer = 0;
      const list = new Set();
      for (const el of pending) if (el.isConnected) for (const x of walk(el)) list.add(x);
      pending.clear();
      if (list.size && style) dressAll([...list]);
      watcher.takeRecords();
    }), wait);
  }
  function all() {
    if (!style) return;
    pending.clear();
    rules = new Map();
    text = '';
    const list = [...walk(document)];
    for (const r of roots) if (r !== document && r.host.isConnected) list.push(...walk(r));
    dressAll(list);
    watcher.takeRecords();
  }
  document.addEventListener('load', (e) => { if (style && e.target.tagName === 'LINK') { clearTimeout(still); still = setTimeout(all, 30); } }, true);

  return {
    get style() { return style; },
    set(next) {
      const base = (next && next.base) || (style && style.base) || basis();
      const plain = !next || Object.keys(PLAIN).every((k) => JSON.stringify(next[k]) === JSON.stringify(PLAIN[k]));
      if (plain) {
        style = null;
        watcher.disconnect();
        roots.clear();
        insert('');
        for (const el of document.querySelectorAll(`[${MARK}]`)) el.removeAttribute(MARK);
        return;
      }
      if (next.font === 'outfit') useFont();
      style = { ...PLAIN, ...next, base };
      move = style.theme && mover(style.theme, base);
      if (!roots.size) watch(document);
      all();
    },
    original(on) { insert(on ? '' : everything()); }, // to compare
    basis,
  };
}
let worn = null;
const wear = () => (worn ||= wearer());

// The site was restyled before: worn from the start, then once more when everything is there
function start(style) {
  const w = wear();
  const go = () => { w.set(style); (globalThis.operecsDressed || (() => {}))(); };
  if (document.body) go();
  else new MutationObserver((_l, o) => { if (document.body) { o.disconnect(); go(); } }).observe(document.documentElement, { childList: true });
  for (const [target, event] of [[document, 'DOMContentLoaded'], [window, 'load']]) target.addEventListener(event, () => w.style && w.set(w.style), { once: true });
  return null;
}

// ---- the panel

function panel({ site, style: saved }, ended) {
  const w = wear();
  const base = (w.style && w.style.base) || (saved && saved.base) || w.basis();
  let now = { ...PLAIN, ...(w.style || saved || {}), base };
  const was = structuredClone(now);
  const l = layer({
    css: `
      .pane { position: fixed; top: 16px; right: 16px; width: 316px; max-height: calc(100vh - 32px); overflow: auto; scrollbar-width: none; padding: 18px; border-radius: 20px; background: #0c0b10; color: #f2eff6; border: 1px solid rgba(242, 239, 246, .15); box-shadow: 0 40px 90px -20px rgba(0, 0, 0, .75), 0 2px 10px rgba(0, 0, 0, .3); font-size: 14px; line-height: 20px; pointer-events: auto; animation: come .42s cubic-bezier(.2, .9, .25, 1.06); }
      @keyframes come { from { opacity: 0; transform: translateX(30px) scale(.98); } }
      .pane header { display: flex; align-items: baseline; gap: 8px; cursor: grab; }
      .pane h1 { font-size: 20px; font-weight: 600; letter-spacing: -.02em; line-height: 26px; }
      .pane h1 i { display: inline-block; width: 5px; height: 5px; margin-left: 1.5px; border-radius: 1px; background: #9b6cff; }
      .pane header span { min-width: 0; margin-left: auto; overflow: hidden; color: #a8a3b2; font-size: 13px; white-space: nowrap; text-overflow: ellipsis; }
      .themes { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin: 16px 0 12px; }
      .theme { display: block; height: 58px; padding: 9px 8px; border-radius: 11px; box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .12); text-align: left; transition: scale .2s cubic-bezier(.2, 1.5, .4, 1), box-shadow .14s; }
      .theme:hover { scale: 1.06; } .theme:active { scale: .97; }
      .theme.on, .fonts button.on { box-shadow: 0 0 0 2px #0c0b10, 0 0 0 4px #9b6cff; }
      .theme i { display: block; height: 3px; border-radius: 2px; margin-bottom: 5px; }
      .theme i:nth-child(1) { width: 78%; height: 5px; } .theme i:nth-child(2) { width: 92%; opacity: .55; } .theme i:nth-child(3) { width: 60%; opacity: .55; }
      .theme i:nth-child(4) { width: 34%; height: 8px; border-radius: 3px; margin: 7px 0 0; }
      .wells { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
      .wells label { display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 10px 0 6px; border-radius: 10px; background: rgba(242, 239, 246, .07); color: #c9c4d2; font-size: 13px; cursor: pointer; }
      .wells input { appearance: none; width: 24px; height: 24px; padding: 0; border: 0; border-radius: 7px; background: none; overflow: hidden; cursor: pointer; }
      .wells input::-webkit-color-swatch-wrapper { padding: 0; } .wells input::-webkit-color-swatch { border: 1px solid rgba(255, 255, 255, .2); border-radius: 7px; }
      .fonts { display: flex; gap: 8px; margin: 18px 0 6px; }
      .fonts button { flex: 1; justify-content: center; height: 42px; padding: 0; border-radius: 11px; font-size: 18px; }
      .row { display: grid; grid-template-columns: 96px 1fr 44px; align-items: center; gap: 10px; height: 36px; }
      .row span { color: #c9c4d2; font-size: 13.5px; } .row output { color: #a8a3b2; font-size: 13px; text-align: right; font-variant-numeric: tabular-nums; }
      input[type=range] { appearance: none; width: 100%; height: 20px; margin: 0; background: none; cursor: pointer; }
      input[type=range]::-webkit-slider-runnable-track { height: 4px; border-radius: 2px; background: linear-gradient(90deg, #9b6cff var(--at), rgba(242, 239, 246, .18) var(--at)); }
      input[type=range]::-webkit-slider-thumb { appearance: none; width: 16px; height: 16px; margin-top: -6px; border-radius: 5px; background: #f2eff6; box-shadow: 0 2px 6px rgba(0, 0, 0, .4); transition: scale .16s; }
      input[type=range]:active::-webkit-slider-thumb { scale: 1.18; }
      input:focus-visible { outline: 2px solid #9b6cff; outline-offset: 2px; border-radius: 7px; }
      .three { display: flex; gap: 2px; grid-column: 2 / 4; padding: 2px; border-radius: 9px; background: rgba(242, 239, 246, .07); }
      .three button { flex: 1; justify-content: center; height: 28px; padding: 0; border-radius: 7px; background: none; color: #c9c4d2; font-size: 12.5px; }
      .three button.on { background: #f2eff6; color: #0b0614; }
      .pane footer { display: flex; gap: 8px; margin-top: 16px; } .pane footer button { flex: none; } .pane footer .main { flex: 1; justify-content: center; }
    `,
    keys(e) {
      if (e.key !== 'Escape') return false;
      now = was;
      put();
      finish(false);
      return true;
    },
  });
  const pane = make('div', 'pane');
  pane.setAttribute('role', 'dialog');
  pane.setAttribute('aria-label', `Restyle ${site}`);
  const head = make('header');
  const title = make('h1', '', 'Restyle');
  title.append(make('i'));
  head.append(title, make('span', '', site));
  const refresh = [];
  let queued = 0;
  const put = () => { queued = 0; w.set(now); };
  // point: where the new look spreads from
  function change(part, point = null) {
    now = { ...now, ...part };
    refresh.forEach((f) => f());
    if (!point || calm() || !document.startViewTransition) return void (queued ||= requestAnimationFrame(put));
    // in percent: these snapshots don't measure pixels the way the page does
    const spot = `${(point[0] / innerWidth) * 100}% ${(point[1] / innerHeight) * 100}%`;
    const ground = webFrame.insertCSS('::view-transition-group(root), ::view-transition-old(root), ::view-transition-new(root) { animation: none !important; mix-blend-mode: normal !important; } ::view-transition-group(operecs-tool) { z-index: 9; animation-duration: 0s !important; }', { cssOrigin: 'user' });
    const t = document.startViewTransition(put);
    t.ready.then(() => document.documentElement.animate({ clipPath: [`circle(0% at ${spot})`, `circle(145% at ${spot})`] }, { duration: 720, easing: 'cubic-bezier(.45, 0, .2, 1)', pseudoElement: '::view-transition-new(root)' }), () => {});
    t.finished.finally(() => webFrame.removeInsertedCSS(ground)).catch(() => {});
  }

  const themes = make('div', 'themes');
  for (const t of THEMES) {
    const b = make('button', 'theme');
    b.title = t.name;
    b.setAttribute('aria-label', t.name);
    b.style.background = t.bg;
    for (const c of [t.fg, t.fg, t.fg, t.accent]) { const i = make('i'); i.style.background = c; b.append(i); }
    b.addEventListener('click', (e) => {
      if (!e.isTrusted) return;
      const on = now.theme && now.theme.bg === t.bg && now.theme.accent === t.accent;
      change({ theme: on ? null : { bg: t.bg, fg: t.fg, accent: t.accent } }, [e.clientX || innerWidth - 160, e.clientY || 80]);
    });
    refresh.push(() => b.classList.toggle('on', !!now.theme && now.theme.bg === t.bg && now.theme.fg === t.fg && now.theme.accent === t.accent));
    themes.append(b);
  }
  const wells = make('div', 'wells');
  const own = () => now.theme || { bg: base.bg, fg: base.fg, accent: base.hue === null ? '#6e3ce0' : `#${fromLch(0.55, 0.16, base.hue).map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}` };
  for (const [k, name] of [['bg', 'Page'], ['fg', 'Text'], ['accent', 'Accent']]) {
    const label = make('label');
    const input = make('input');
    input.type = 'color';
    input.addEventListener('input', () => change({ theme: { ...own(), [k]: input.value } }));
    refresh.push(() => { input.value = own()[k]; });
    label.append(input, name);
    wells.append(label);
  }
  const fonts = make('div', 'fonts');
  for (const [k, name] of [['page', 'As it is'], ['outfit', 'Outfit'], ['system', 'System'], ['rounded', 'Rounded'], ['serif', 'New York'], ['book', 'Iowan'], ['mono', 'Mono']]) {
    const b = button(k === 'page' ? '' : 'Ag', () => change({ font: k }), { title: name, ...(k === 'page' ? { draw: 'M3.500 12.500l9-9' } : {}) });
    b.style.fontFamily = FONTS[k];
    refresh.push(() => b.classList.toggle('on', now.font === k));
    fonts.append(b);
  }
  const rows = [];
  const slider = (name, k, min, max, step, say, none = null) => {
    const row = make('label', 'row');
    const input = make('input');
    const out = make('output');
    Object.assign(input, { type: 'range', min, max, step });
    input.addEventListener('input', () => change({ [k]: Number(input.value) === none ? PLAIN[k] : Number(input.value) }));
    refresh.push(() => { const v = none !== null && now[k] === PLAIN[k] ? none : now[k]; input.value = v; out.textContent = say(v); input.style.setProperty('--at', `${((v - min) / (max - min)) * 100}%`); });
    row.append(make('span', '', name), input, out);
    rows.push(row);
  };
  slider('Text size', 'size', 75, 160, 5, (v) => `${v}%`);
  slider('Line spacing', 'line', 80, 180, 5, (v) => `${v}%`);
  slider('Letters', 'letters', -4, 12, 1, (v) => (v ? `${v > 0 ? '+' : ''}${v}` : '0'));
  slider('Corners', 'corners', -1, 28, 1, (v) => (v < 0 ? 'own' : `${v}`));
  const pictures = make('div', 'row');
  const three = make('div', 'three');
  for (const [k, name] of [['full', 'Full'], ['soft', 'Softer'], ['grey', 'Grey']]) {
    const b = button(name, () => change({ pictures: k }));
    refresh.push(() => b.classList.toggle('on', now.pictures === k));
    three.append(b);
  }
  pictures.append(make('span', '', 'Pictures'), three);
  const foot = make('footer');
  const compare = button('', () => {}, { title: 'Hold to see the page as it was', draw: ['M1.750 8S4 3.750 8 3.750 14.250 8 14.250 8 12 12.250 8 12.250 1.750 8 1.750 8z', 'M8 9.750a1.750 1.750 0 1 0 0-3.500 1.750 1.750 0 0 0 0 3.500z'] });
  compare.addEventListener('pointerdown', (e) => { if (!w.style) return; compare.setPointerCapture(e.pointerId); w.original(true); });
  compare.addEventListener('pointerup', () => w.style && w.original(false));
  foot.append(compare, button('Start over', (e) => change({ ...PLAIN }, [e.clientX, e.clientY])), button('Done', () => finish(true), { main: true }));
  pane.append(head, themes, wells, fonts, ...rows, pictures, foot);
  l.add(pane);
  refresh.forEach((f) => f());

  // out of the way: the panel can be put on the other side
  head.addEventListener('pointerdown', (e) => {
    if (!e.isTrusted) return;
    head.setPointerCapture(e.pointerId);
    const r = pane.getBoundingClientRect();
    const from = [e.clientX - r.x, e.clientY - r.y];
    const drag = (m) => Object.assign(pane.style, { left: `${clamp(m.clientX - from[0], 8, innerWidth - r.width - 8)}px`, top: `${clamp(m.clientY - from[1], 8, Math.max(8, innerHeight - 120))}px`, right: 'auto' });
    head.addEventListener('pointermove', drag);
    head.addEventListener('pointerup', () => head.removeEventListener('pointermove', drag), { once: true });
  });

  function finish(keep) {
    if (keep) ipc.send('restyle:keep', w.style);
    l.close();
    ended();
  }
  return () => finish(true);
}

module.exports = { panel, start };
