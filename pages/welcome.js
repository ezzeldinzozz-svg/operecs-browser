'use strict';

// The welcome window: loud, quiet, then a few choices that change the real browser behind it.
// Scenes are the <section>s of welcome.html, in SCENES' order; go() moves between them, and STAGE
// says what the blocks (welcome-blocks.js) are and where they stand in each. The window itself is
// lib/welcome.js; the pop-ups around it are welcome-swarm.js, in a see-through window of their own.

const $ = (id) => document.getElementById(id);
const all = (s, el = document) => [...el.querySelectorAll(s)];
const api = window.browserAPI;
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const darkness = matchMedia('(prefers-color-scheme: dark)');
const wait = (ms) => new Promise((r) => setTimeout(r, calm ? Math.min(ms, 30) : ms));
const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const el = (tag, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });

let SCENES = ['loud', 'quiet', 'bring', 'yours', 'shield', 'search', 'moves'];
let at = 'loud';
let moving = false;
let settings = {};

// Without WebGL 2 there are no blocks; everything else still works.
const nothing = new Proxy({}, { get: (_t, name) => () => (['square', 'project'].includes(name) ? null : undefined) });
const blocks = createBlocks($('blocks'), { calm }) || nothing;

// ---------------------------------------------------------------- the stage

const accent = () => ((settings.accentColors || []).find((c) => c.id === settings.accentColor) || { hex: '#9b6cff' }).hex;
const middle = () => ({ x: innerWidth / 2, y: innerHeight / 2 });
const KEY = 72; // the size of the three keys
const STAGE = {
  loud: () => ['loud', {}, { x: innerWidth / 2, y: 172, unit: 66, flat: 0 }],
  quiet: () => ['face', {}, { ...middle(), unit: 0.72 * Math.max(innerWidth, innerHeight), flat: 1 }],
  bring: () => ['crate', { state: brought ? 'closed' : 'waits' }, { x: 654, y: 326, unit: 88, flat: 0 }],
  yours: () => ['browser', { side: !!settings.verticalTabs }, { x: 644, y: 276, unit: 98, flat: 0 }],
  shield: () => ['shield', { level: $('shield').dataset.level }, { x: 646, y: 262, unit: 100, flat: 0 }],
  search: () => ['lens', {}, { x: 648, y: 250, unit: 100, flat: 0 }],
  moves: () => ['keys', keyboard(), { x: innerWidth / 2, y: 80, unit: KEY, flat: 0 }],
};
function stage({ shape = true, quick = 6 } = {}) {
  const [name, options, view] = STAGE[at]();
  if (shape) blocks.show(name, options);
  blocks.view(view, quick);
}
let covered = false; // the cube's side fills the window: what's behind it can change unseen
function paint() {
  const hex = accent();
  document.documentElement.style.setProperty('--dot', hex);
  const loud = !covered && (at === 'loud' || at === 'quiet');
  const dark = darkness.matches;
  blocks.paint({ accent: hex, dark: !loud && dark, bg: loud ? '#ecebf1' : dark ? '#08070b' : '#f4f3f8', day: loud || !dark ? 1 : 0 });
}
darkness.addEventListener('change', paint);
addEventListener('resize', () => {
  stage({ shape: false, quick: 14 });
  if (at === 'moves') blocks.change(keyboard());
});
// They look at the pointer, wherever it is, and swing when the window is moved.
let pointer = { x: 430, y: 280 };
api.onWelcomePointer((p) => {
  pointer = p;
  const from = blocks.project([0, 0, 0]) || middle();
  blocks.point(clamp((p.x - from.x) / 520, -1, 1), clamp((p.y - from.y) / 420, -1, 1));
});
let wasAt = null;
(function follow() {
  const now = { x: screenX, y: screenY };
  if (wasAt && (now.x !== wasAt.x || now.y !== wasAt.y) && Math.hypot(now.x - wasAt.x, now.y - wasAt.y) < 260) blocks.drag(now.x - wasAt.x, now.y - wasAt.y);
  wasAt = now;
  if (at === 'moves' && !$('moves').hidden) legends();
  if (calm) return;
  if (blocks.running()) requestAnimationFrame(follow);
  else setTimeout(follow, 120); // all is still: look now and then
})();

// ---------------------------------------------------------------- loud

const HOLD_MS = 2600;
let pressed = 0; // when the hold began
let auto = false; // a tap does it by itself
let hush = 0; // how far it is, 0 to 1
let things = 23;
let corner = null; // where this window is in the see-through one
const talk = new BroadcastChannel('welcome');
talk.onmessage = ({ data }) => {
  if (!data.hello) return;
  things = data.count;
  tell(true);
};
let told = '';
function tell(again = false) {
  if (!corner) return;
  const news = { at: corner, hush, into: blocks.project([0, 0, 0]) || middle() };
  const key = JSON.stringify(news);
  if (key !== told || again) talk.postMessage(news);
  told = key;
}

function startLoud() {
  count();
  if (calm) {
    $('hold').querySelector('span').textContent = 'Make it quiet';
    $('hold').addEventListener('click', () => go('quiet'));
    $('hold').focus({ preventScroll: true });
    return;
  }
  const press = () => ((pressed = performance.now()), $('hold').classList.add('down'));
  const lift = () => {
    if (!pressed) return;
    if (performance.now() - pressed < 260) auto = true; // a tap is enough
    pressed = 0;
    $('hold').classList.remove('down');
  };
  $('hold').addEventListener('pointerdown', (e) => at === 'loud' && !moving && !e.button && press());
  addEventListener('pointerup', lift);
  addEventListener('pointercancel', lift);
  addEventListener('blur', () => ((pressed = 0), $('hold').classList.remove('down')));
  addEventListener('keydown', (e) => {
    if (at !== 'loud' || ![' ', 'Enter'].includes(e.key) || e.target.closest('#foot')) return;
    e.preventDefault();
    if (!e.repeat && !pressed && !moving) press();
  });
  addEventListener('keyup', (e) => at === 'loud' && [' ', 'Enter'].includes(e.key) && lift());
  let before = performance.now();
  let weight = 0;
  const frame = (now) => {
    if (at !== 'loud' || moving) return;
    const dt = Math.min(400, now - before); // real time, so a busy Mac's few frames don't make the hold longer
    before = now;
    const was = hush;
    // it goes back a little faster than it came
    hush = clamp(hush + (pressed && now - pressed > 60 ? dt / HOLD_MS : auto ? dt / (HOLD_MS * 0.7) : -dt / (HOLD_MS * 0.55)));
    if (hush !== was) blocks.hush(hush);
    tell();
    $('hold-fill').style.transform = `scaleX(${hush})`;
    const w = Math.round(800 - 540 * clamp(hush * 1.1));
    if (w !== weight) $('loud-h').style.fontWeight = weight = w;
    const word = hush > 0.62 ? 'quiet' : 'loud';
    if ($('word').textContent !== word) $('word').textContent = word;
    // it all trembles while it's being pulled in
    const shake = hush > 0 && hush < 1 ? hush * 4 : 0;
    $('loud-h').style.translate = shake ? `${(Math.random() - 0.5) * shake}px ${(Math.random() - 0.5) * shake}px` : '';
    const left = Math.ceil(things * clamp(1 - (hush - 0.14) / 0.82));
    if (left < shown && hush > was) blocks.hit(0.1);
    count(left);
    if (hush === 1) return void go('quiet');
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);
}
let shown = -1;
function count(left = things) {
  if (left === shown) return;
  shown = left;
  $('loud-count').replaceChildren(el('b', '', String(left)), ` ${left === 1 ? 'thing wants' : 'things want'} your attention right now.`);
}

// ---------------------------------------------------------------- between scenes

// The headline comes in letter by letter, and ends with a small block.
function letters(h) {
  if (h.dataset.text) return;
  const text = (h.dataset.text = h.textContent);
  h.ariaLabel = text;
  h.role = 'heading';
  let i = 0;
  const words = text.split(' ').map((word) => {
    const w = el('span', 'nb');
    w.ariaHidden = 'true';
    w.append(...[...word].map((c) => {
      const l = el('span', 'l', c);
      l.style.setProperty('--i', i++);
      return l;
    }));
    return w;
  });
  if (!/[?!]$/.test(text)) words.at(-1).append(el('i', 'stop'));
  h.replaceChildren(...words.flatMap((w, n) => (n ? [' ', w] : [w])));
}

const ENTER = { bring: enterBring, yours: enterYours, shield: enterShield, search: enterSearch, moves: enterMoves };
async function go(name) {
  if (moving || name === at) return;
  moving = true;
  const from = $(at);
  const to = $(name);
  const was = at;
  if (name === 'quiet') {
    // the cube is whole: a moment of silence, its colors fade into one, and it takes the window
    $('hold').classList.add('full');
    blocks.hush(1);
    blocks.settleColors(true);
    count(0);
    $('word').textContent = 'quiet';
    api.welcomeDo('swarm', false);
    await wait(1150);
  }
  from.classList.add('leaving');
  if (name !== 'quiet') await wait(190);
  at = name;
  document.body.dataset.at = name;
  await ENTER[name]?.();
  const compact = name === 'moves';
  if (compact || was === 'moves') api.welcomeDo('shape', compact ? 'compact' : 'large');
  paint();
  stage({ quick: name === 'quiet' ? 7 : 6 });
  if (name === 'quiet') await wait(420);
  from.hidden = true;
  from.classList.remove('leaving');
  if (to.matches('.step')) letters(to.querySelector('h1'));
  [...to.children].forEach((c, i) => c.style.setProperty('--n', i));
  if (compact || was === 'moves') await wait(320);
  to.hidden = false;
  if (compact) legends();
  ticks();
  moving = false;
  if (name === 'quiet') setTimeout(() => {
    covered = true;
    paint();
  }, calm ? 0 : 700);
  const main = to.querySelector('.cta') || $('finish');
  if (name !== 'quiet') main.focus({ preventScroll: true });
  else setTimeout(() => at === 'quiet' && main.focus({ preventScroll: true }), calm ? 0 : 1800);
}
const step = (by) => {
  const next = SCENES[SCENES.indexOf(at) + by];
  if (next && next !== 'loud' && next !== 'quiet') go(next);
};
function ticks() {
  const steps = SCENES.slice(2);
  $('ticks').replaceChildren(...steps.map((s) => el('li', s === at ? 'on' : '')));
  $('back').style.visibility = SCENES.indexOf(at) > 2 ? '' : 'hidden';
  $('foot').ariaLabel = steps.includes(at) ? `Setup, step ${steps.indexOf(at) + 1} of ${steps.length}` : 'Setup';
}
for (const b of all('[data-next]')) b.addEventListener('click', () => step(1));
$('back').addEventListener('click', () => step(-1));
$('skip').addEventListener('click', () => api.welcomeDo('close'));

// ---------------------------------------------------------------- bring your things

let sources = [];
let loaded = false;
let brought = false;
const chosen = new Set();
const icons = new Map();
const PARTS = ['bookmarks', 'history', 'cookies'];
const BITS = {
  bookmarks: '<path d="M8 6h8v12l-4-3-4 3z"/>',
  history: '<circle cx="12" cy="12" r="6"/><path d="M12 9v3l2 1.4"/>',
  cookies: '<circle cx="9" cy="12" r="2.8"/><path d="M11.8 12H18M16 12v2.6"/>',
};
const iconOf = (s) => (icons.get(s.browser) ? Object.assign(el('img'), { src: icons.get(s.browser), alt: '' }) : el('span', 'letter', s.name[0]));

function enterBring() {
  if (brought || $('browsers').childElementCount) return;
  $('browsers').replaceChildren(...sources.map((s, i) => {
    const b = el('button', 'browser');
    b.type = 'button';
    b.append(iconOf(s), el('span', '', s.name));
    if (!i) chosen.add(s.id);
    b.ariaPressed = String(!i);
    b.dataset.id = s.id;
    b.addEventListener('click', () => {
      if (brought) return;
      chosen[chosen.has(s.id) ? 'delete' : 'add'](s.id);
      b.ariaPressed = String(chosen.has(s.id));
      blocks.hit(0.15);
      bringState();
    });
    return b;
  }));
  bringState();
}
const picked = () => sources.filter((s) => chosen.has(s.id));
function bringState() {
  const from = picked();
  for (const p of PARTS) $(`part-${p}`).disabled = !from.some((s) => s.has[p]);
  const wants = (s, p) => s.has[p] && $(`part-${p}`).checked;
  $('bring-go').disabled = !from.some((s) => PARTS.some((p) => wants(s, p)));
  const keys = [...new Set(from.filter((s) => s.keychain && wants(s, 'cookies')).map((s) => `“${s.keychain}”`))];
  const safari = from.some((s) => s.kind === 'safari');
  $('bring-note').textContent = [
    keys.length ? `For sign-ins, your Mac will ask once whether Operecs may use ${keys.join(' and ')}. Choose Allow.` : '',
    safari ? 'Safari keeps its sign-ins to itself, and needs Full Disk Access for the rest.' : '',
    from.some((s) => s.spaces) ? 'Your Arc favorites and spaces come along, as bookmark folders.' : '',
  ].filter(Boolean).join(' ');
}
for (const p of PARTS) $(`part-${p}`).addEventListener('change', bringState);

// The browser's icon flies over the crate, tips, and its things fall in until it's called back.
function pour(button, source, kinds) {
  const mouth = blocks.project([0, 0.7, 0]);
  if (calm || !mouth) return async () => {};
  const small = button.querySelector('img, .letter').getBoundingClientRect();
  const big = iconOf(source);
  $('bits').append(big);
  const over = { x: mouth.x - 22, y: mouth.y - 168 };
  const place = (x, y, turn, size) => `translate(${x - 38}px, ${y - 38}px) rotate(${turn}deg) scale(${size})`;
  const home = place(small.x + small.width / 2, small.y + small.height / 2, 0, small.width / 76);
  const above = place(over.x, over.y, 0, 1);
  const tipped = place(over.x, over.y, 148, 1);
  const come = big.animate([{ transform: home }, { transform: above, offset: 0.62 }, { transform: tipped }], { duration: 900, easing: 'cubic-bezier(.4, 0, .2, 1)', fill: 'forwards' });
  let n = 0;
  let timer = 0;
  const drop = () => {
    if (document.hidden) return;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.innerHTML = BITS[kinds[n++ % kinds.length]];
    $('bits').append(svg);
    const side = (((n * 53) % 100) / 50 - 1) * 26;
    const turn = side * 9;
    const from = { x: over.x + 12 + side * 0.4, y: over.y + 34 };
    const run = svg.animate([0, 0.25, 0.5, 0.75, 1].map((t) => {
      const x = from.x + (mouth.x - from.x) * t + Math.sin(t * Math.PI) * side;
      const y = from.y - Math.sin(t * Math.PI) * 14 + (mouth.y + 6 - from.y) * t * t;
      return { transform: `translate(${x - 12}px, ${y - 12}px) rotate(${turn * t * 3}deg) scale(${1 - t * 0.35})`, opacity: t === 1 ? 0 : 1 };
    }), { duration: 460 + ((n * 91) % 160) });
    run.onfinish = () => (svg.remove(), blocks.hit(0.05));
    run.oncancel = () => svg.remove();
  };
  come.finished.then(() => (timer = setInterval(drop, 48))).catch(() => {});
  return async () => {
    await come.finished.catch(() => {});
    clearInterval(timer);
    await wait(260);
    await big.animate([{ transform: tipped }, { transform: above, offset: 0.3 }, { transform: home }], { duration: 620, easing: 'cubic-bezier(.4, 0, .2, 1)' }).finished.catch(() => {});
    big.remove();
  };
}
function roll(id, to) {
  const node = $(id);
  const from = Number(node.dataset.n || 0);
  node.dataset.n = to;
  if (calm || document.hidden) return void (node.textContent = to.toLocaleString('en-US'));
  const t0 = performance.now();
  const draw = (now) => {
    const k = clamp((now - t0) / 1100);
    node.textContent = Math.round(from + (Number(node.dataset.n) - from) * (1 - (1 - k) ** 4)).toLocaleString('en-US');
    if (k < 1) requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}

$('bring-go').addEventListener('click', async () => {
  if (brought) return step(1);
  brought = true;
  const want = Object.fromEntries(PARTS.map((p) => [p, $(`part-${p}`).checked && !$(`part-${p}`).disabled]));
  $('bring-go').disabled = true;
  $('bring-skip').hidden = true;
  $('back').disabled = true;
  $('parts').hidden = true;
  $('counts').hidden = false;
  for (const p of PARTS) $(`n-${p}`).parentElement.classList.toggle('none', !want[p]);
  blocks.change({ state: 'fills' });
  const total = { bookmarks: 0, history: 0, cookies: 0 };
  const trouble = [];
  let access = false;
  for (const s of picked()) {
    const b = all('.browser').find((x) => x.dataset.id === s.id);
    const kinds = PARTS.filter((p) => want[p] && s.has[p]);
    if (!kinds.length) continue;
    $('bring-note').textContent = `Bringing over ${s.name}…${s.keychain && want.cookies && s.has.cookies ? ' If your Mac asks about its key, choose Allow.' : ''}`;
    b.scrollIntoView({ block: 'nearest' });
    const back = pour(b, s, kinds);
    b.classList.add('giving');
    const [r] = await Promise.all([api.runImport(s.id, want).catch((err) => ({ failed: err.message })), wait(2300)]);
    if (r.failed) trouble.push(`${s.name}: ${r.failed}`);
    for (const p of PARTS) {
      if (!r[p]) continue;
      if (r[p].error) trouble.push(`${s.name}: ${r[p].error}`), (access ||= !!r[p].needsAccess);
      else roll(`n-${p}`, (total[p] += r[p].count));
    }
    await back();
    b.classList.remove('giving');
    b.classList.add('gave');
  }
  blocks.change({ state: 'closed' });
  setTimeout(() => at === 'bring' && blocks.hit(0.3), 420);
  const any = PARTS.some((p) => total[p]);
  $('bring-note').textContent = trouble.length ? [...new Set(trouble)].join(' ') : any ? 'All here. They’re copies: your other browsers keep theirs.' : 'There was nothing to bring.';
  if (access) {
    const open = el('button', '', 'Open Full Disk Access settings');
    open.addEventListener('click', () => api.openFullDiskAccess());
    $('bring-note').append(el('br'), open);
  }
  $('bring-go').textContent = 'Continue';
  $('bring-go').disabled = $('back').disabled = false;
  $('bring-go').focus({ preventScroll: true });
});

// ---------------------------------------------------------------- make it yours

const set = (key, value) => ((settings[key] = value), api.setSetting(key, value));
function enterYours() {
  if ($('colors').childElementCount) return;
  $('colors').append(...settings.accentColors.map(({ id, hex }) => {
    const label = el('label');
    const input = Object.assign(el('input'), { type: 'radio', name: 'accent', value: id, ariaLabel: id[0].toUpperCase() + id.slice(1) });
    const swatch = el('span', 'sw');
    swatch.style.background = swatch.style.color = hex;
    label.append(input, swatch);
    input.addEventListener('change', () => {
      set('accentColor', id);
      paint();
      blocks.hit(0.4);
    });
    return label;
  }));
  for (const [name, value] of [['theme', settings.theme], ['tabs', settings.verticalTabs ? 'side' : 'top'], ['accent', settings.accentColor]]) {
    const input = document.querySelector(`input[name="${name}"][value="${value}"]`);
    if (input) input.checked = true;
  }
}
for (const i of all('input[name=theme]')) i.addEventListener('change', () => (set('theme', i.value), blocks.hit(0.25)));
for (const i of all('input[name=tabs]')) i.addEventListener('change', () => (set('verticalTabs', i.value === 'side'), blocks.change({ side: i.value === 'side' }, 0.12)));

// ---------------------------------------------------------------- how quiet?

const LEVELS = {
  off: 'Nothing is blocked. The web, exactly as loud as it likes. Dangerous sites are still stopped.',
  standard: 'Ads and trackers are gone before they load, and cookie banners get a “no” from you. Right for nearly everyone.',
  custom: 'You’ve made your own mix in Settings, and it stays as it is. Picking one of these replaces it.',
  strict: 'All of that, only secure connections, and sites learn less about where you came from. Some may need an exception.',
};
function enterShield() {
  const level = settings.protectionLevel in LEVELS ? settings.protectionLevel : 'custom';
  for (const i of all('input[name=level]')) i.checked = i.value === level;
  $('shield').dataset.level = level;
  $('level-text').textContent = LEVELS[level];
}
for (const i of all('input[name=level]')) i.addEventListener('change', () => {
  const level = i.value;
  if ($('shield').dataset.level === level) return;
  $('shield').dataset.level = settings.protectionLevel = level;
  $('level-text').textContent = LEVELS[level];
  api.setProtection(level);
  blocks.change({ level }, level === 'off' ? 1 : 0.3);
});

// ---------------------------------------------------------------- search, and the default browser

const ABOUT = { duckduckgo: 'Doesn’t follow you', google: 'The usual one', bing: 'From Microsoft', brave: 'Its own index', ecosia: 'Plants trees', kagi: 'Paid, no ads', startpage: 'Google’s, privately' };
async function defaultState() {
  const { supported, isDefault } = await api.getDefaultBrowser();
  $('default-text').textContent = !supported ? 'Once Operecs is in your Applications folder, it can also open the links you click in other apps.' : isDefault ? 'Links from other apps open in Operecs. You’re all set.' : 'Links you click in Mail, Messages and other apps can open here, too.';
  $('default-set').hidden = !supported || isDefault;
}
function enterSearch() {
  defaultState();
  if ($('engines').querySelector('label')) return;
  $('engines').append(...settings.searchEngines.filter((e) => !e.custom).map((e) => {
    const label = el('label');
    const input = Object.assign(el('input'), { type: 'radio', name: 'engine', value: e.id, checked: e.id === settings.searchEngine });
    input.addEventListener('change', () => (set('searchEngine', e.id), blocks.hit(0.2)));
    label.append(input, e.name, el('small', '', ABOUT[e.id] || ''));
    return label;
  }));
}
$('default-set').addEventListener('click', async () => {
  await api.setDefaultBrowser();
  setTimeout(defaultState, 1500);
});
addEventListener('focus', () => at === 'search' && defaultState());

// ---------------------------------------------------------------- three moves

const MOVES = [
  ['command-palette', 'Find anything', 'Tabs, history and every command, in one box.'],
  ['side-apps', 'Apps beside your page', 'WhatsApp, Spotify or any site, in a panel.'],
  ['launcher', 'From any app', 'Even when Operecs is in the background.'],
];
const CAPS = { CmdOrCtrl: '⌘', Cmd: '⌘', Command: '⌘', Ctrl: '⌃', Control: '⌃', Alt: '⌥', Option: '⌥', Shift: '⇧' };
const HELD = { '⌘': 'Meta', '⌃': 'Control', '⌥': 'Alt', '⇧': 'Shift' };
const rows = () => all('#keys li');
const down = new Set();
function keyboard() {
  const n = rows().length || 1;
  return { count: n, spread: innerWidth / n / (KEY * 1.065), down: rows().map((r) => down.has(r.dataset.id)), done: rows().map((r) => r.classList.contains('tried')) };
}
function enterMoves() {
  if (rows().length) return;
  const items = settings.shortcutGroups.flatMap((g) => g.items || []);
  for (const [id, name, text] of MOVES) {
    const acc = (settings.shortcuts || {})[id] ?? (items.find((i) => i.id === id) || {}).defaultAcc;
    if (!acc || (id === 'launcher' && settings.launcher === false)) continue; // switched off
    const row = el('li');
    row.dataset.id = id;
    const caps = el('div', 'caps');
    caps.role = 'img';
    caps.ariaLabel = acc.replace(/CmdOrCtrl/, 'Command').replaceAll('+', ' ');
    const parts = acc.split('+').map((k) => CAPS[k] || k);
    const order = ['⌃', '⌥', '⇧', '⌘'];
    parts.sort((a, b) => (order.indexOf(a) + 1 || 9) - (order.indexOf(b) + 1 || 9));
    caps.append(...parts.map((k) => el('kbd', '', k)));
    caps.classList.toggle('long', parts.join('').length > 4);
    row.append(caps, el('b', '', name), el('span', '', text));
    $('keys').append(row);
  }
  const n = rows().length;
  if (n < 3) $('moves-title').textContent = n === 1 ? 'One move. Go on, press it.' : 'Two moves. Go on, press one.';
}
// what's written on the keys goes where they are
function legends() {
  const { spread, count: n } = keyboard();
  rows().forEach((r, k) => {
    const p = blocks.project([(k - (n - 1) / 2) * spread, down.has(r.dataset.id) ? -0.13 : 0.17, 0]) || { x: (innerWidth / n) * (k + 0.5), y: 80 };
    const caps = r.querySelector('.caps');
    caps.style.left = `${p.x}px`;
    caps.style.top = `${p.y}px`;
    caps.classList.toggle('down', down.has(r.dataset.id));
  });
}
function press(id, on) {
  if (down.has(id) === on) return;
  down[on ? 'add' : 'delete'](id);
  blocks.change(keyboard());
  if (calm) legends();
}
// a key goes down once everything that has to be held for it is
const held = (e) => at === 'moves' && rows().forEach((r) => {
  const needs = all('kbd', r).map((k) => HELD[k.textContent]).filter(Boolean);
  press(r.dataset.id, needs.length > 0 && Object.values(HELD).every((m) => needs.includes(m) === e.getModifierState(m)));
});
addEventListener('keydown', held);
addEventListener('keyup', held);
api.onWelcomeTried((id) => {
  const row = rows().find((r) => r.dataset.id === id);
  if (at !== 'moves' || !row) return;
  row.classList.add('tried');
  for (const r of rows()) press(r.dataset.id, false);
  press(id, true);
  setTimeout(() => press(id, false), 260);
  if (rows().every((r) => r.classList.contains('tried'))) $('moves-title').textContent = 'You’re a natural.';
});

// ---------------------------------------------------------------- the end

// All of it becomes the cube again, one flat side of it, and that leaves for the new tab's logo.
$('finish').addEventListener('click', async () => {
  if (moving) return;
  moving = true;
  document.body.classList.add('over');
  blocks.show('face');
  blocks.view({ ...middle(), unit: 44, flat: 1 }, 7);
  await wait(900);
  const s = blocks.square();
  api.welcomeDo('finish', s && { ...s, color: accent() });
});

// Enter goes on, wherever the focus is; Esc does nothing here on purpose (closing is always there)
addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.defaultPrevented || ['loud', 'bring'].includes(at) || (e.target !== document.body && e.target.tagName !== 'INPUT')) return;
  ($(at).querySelector('.cta') || $('finish')).click();
});

(async () => {
  if (!(await api.welcomeDo('begin'))) return; // in a tab: that turned into the window
  settings = await api.getSettings();
  paint();
  const [shape, options, view] = STAGE.loud();
  blocks.show(shape, options);
  blocks.jump(view);
  $('loud').hidden = false;
  ticks();
  await document.fonts.ready;
  blocks.draw();
  api.welcomeDo('ready');
  startLoud();
  const load = api.importSources().then(async (found) => {
    sources = found;
    if (!sources.length) SCENES = SCENES.filter((s) => s !== 'bring');
    await Promise.all([...new Set(sources.map((s) => s.browser))].map(async (b) => icons.set(b, await api.browserIcon(b).catch(() => ''))));
  }).catch(() => (SCENES = SCENES.filter((s) => s !== 'bring'))).then(() => (loaded = true));
  await wait(620);
  if (at === 'loud' && !moving) corner = await api.welcomeDo('swarm', true);
  tell();
  await load;
})();
