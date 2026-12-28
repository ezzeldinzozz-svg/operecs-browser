'use strict';

// Trails: the history as a map of how you got from page to page. Every search or typed address starts
// a trail; every link followed from there is a branch. Far out the pages are blocks in their site's
// color, closer they get names, and up close they are the pages themselves, as they looked.
//
// World units are screen pixels at zoom 1. model → build(), place(); camera → fly(), step(); drawing → draw().

const $ = (id) => document.getElementById(id);
const map = $('map');
const cx = map.getContext('2d');
const strip = $('strip');
const sx = strip.getContext('2d');
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const night = matchMedia('(prefers-color-scheme: dark)');

const CARD = { w: 248, h: 156 }; // a page up close
const COL = 330; // from a page to the next one along a trail
const ROW = 236; // between branches
const ROWS = 6; // branches a day may stack before it grows wider
const DAY_GAP = 420;
const LINE_GAP = 560; // between two lines of days
const [FAR, NEAR] = [0.32, 0.42]; // up to here the pages are blocks, and from here on they are pages
const [MIN_ZOOM, MAX_ZOOM] = [0.03, 1.8];

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const plural = (n, one, many = `${one}s`) => `${n.toLocaleString()} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------- the trails

let trails = []; // { nodes, root, name, start, end, day, box, x, y }, oldest first
let days = []; // { key, label, x0, x1 }
let bounds = { x0: 0, y0: 0, x1: 1, y1: 1 };
let visits = [];
let from = 0; // how far back what is loaded goes
let more = false;
const icons = new Map(); // site -> { img, color }

const isRoot = (n) => !n.from;
const keyOf = (url) => url.replace(/#.*$/, '');
const dayOf = (time) => new Date(time).setHours(0, 0, 0, 0);

function dayName(time) {
  const back = Math.round((dayOf(Date.now()) - dayOf(time)) / 86400000);
  if (back === 0) return 'Today';
  if (back === 1) return 'Yesterday';
  if (back < 7) return new Date(time).toLocaleDateString('en-US', { weekday: 'long' });
  return new Date(time).toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(new Date(time).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
}

// The visits as trees. A page that comes up again within a trail is the same block, not a new one.
function build() {
  const old = new Map(trails.flatMap((t) => t.nodes).map((n) => [n.id, n]));
  const wanted = new Set(visits.map((v) => v.parent).filter(Boolean));
  const at = new Map(); // visit id -> node
  const starts = new Map(); // day + address -> the trail that started there
  const recent = new Map(); // site -> { node, time }, for visits from before the browser kept where they came from
  let search = null;
  trails = [];
  for (const v of visits) {
    if (v.how === 'open' && !wanted.has(v.id)) continue; // a tab that came back after a restart
    let parent = at.get(v.parent) || null;
    let guess = false;
    if (!parent && !v.how) {
      const near = recent.get(v.site);
      if (near && v.time - near.time < 600000) parent = near.node;
      else if (search && !v.query && v.time - search.time < 180000) parent = search.node;
      guess = !!parent;
    }
    const key = keyOf(v.url);
    const start = `${dayOf(v.time)} ${key}`;
    const trail = parent ? parent.trail : starts.get(start);
    let node = trail && trail.at.get(key);
    if (node) {
      node.times++;
      node.when.push(v.time);
      node.last = v.time;
      if (v.title && v.title !== v.url) node.title = v.title;
    } else {
      const was = old.get(v.id);
      node = { id: v.id, url: v.url, title: v.title || v.url, site: v.site, query: v.query || '', time: v.time, last: v.time, when: [v.time], times: 1, from: parent, to: [], guess, lit: was ? was.lit : 1, up: was ? was.up : 0, born: was ? was.born : 0, photo: was ? was.photo : null, texts: new Map() };
      if (parent) parent.to.push(node);
      node.trail = trail || { nodes: [], root: node, start: v.time, day: dayOf(v.time), at: new Map() };
      if (!trail) {
        trails.push(node.trail);
        starts.set(start, node.trail);
      }
      node.trail.nodes.push(node);
      node.trail.at.set(key, node);
    }
    node.trail.end = Math.max(node.trail.end || 0, v.time);
    at.set(v.id, node);
    recent.set(v.site, { node, time: v.time });
    if (v.query) search = { node, time: v.time };
  }
  for (const t of trails) t.name = t.root.query ? `\u201c${t.root.query}\u201d` : t.nodes.length > 1 ? t.root.site : t.root.title;
}

// One trail: the longest way through it runs straight, the side ways leave it for the nearest free row.
function shape(trail) {
  const long = new Map();
  for (let i = trail.nodes.length - 1; i >= 0; i--) {
    const n = trail.nodes[i]; // children always come after their parents
    long.set(n, 1 + Math.max(0, ...n.to.map((c) => long.get(c))));
  }
  const taken = new Map(); // row -> [[from, to]]
  const free = (row, a, b) => (taken.get(row) || []).every(([c, d]) => b < c || a > d);
  const queue = [[trail.root, 0, 0]];
  while (queue.length) {
    const [head, depth, near] = queue.shift();
    const end = depth + long.get(head) - 1;
    let row = near;
    for (let k = 1; !free(row, depth - 0.5, end); k++) row = near + (k % 2 ? (k + 1) / 2 : -k / 2);
    if (!taken.has(row)) taken.set(row, []);
    taken.get(row).push([depth, end]);
    const side = [];
    for (let n = head, d = depth; n; d++) {
      const h = hash(n.url);
      Object.assign(n, { col: d, row, dx: ((h % 41) - 20) * 1.1, dy: Math.sin(d * 0.85 + (hash(trail.root.url) % 7)) * 13 + (((h >> 8) % 11) - 5) });
      const [on, ...rest] = [...n.to].sort((a, b) => long.get(b) - long.get(a) || a.time - b.time);
      for (const c of rest) side.unshift([c, d + 1, row]);
      n = on;
    }
    queue.push(...side);
  }
  const rows = trail.nodes.map((n) => n.row);
  trail.top = Math.min(...rows);
  trail.tall = Math.max(...rows) - trail.top + 1;
}

// Every day is a stretch of the map; its trails move up against each other, in the order they began.
// The days follow each other like words: when a line is full the next one starts below it.
let lineWide = 0;
function place() {
  days = [];
  for (const trail of trails) {
    shape(trail);
    let day = days[days.length - 1];
    if (!day || day.key !== trail.day) {
      days.push((day = { key: trail.day, label: dayName(trail.day), x0: 0, x1: 0, sky: [], trails: [], begin: 0 }));
    }
    const rows = Math.max(ROWS, trail.tall, day.sky.length);
    while (day.sky.length < rows) day.sky.push(day.x0);
    const span = new Map(); // row -> [first column, last column]
    for (const n of trail.nodes) {
      const s = span.get(n.row - trail.top);
      if (s) { s[0] = Math.min(s[0], n.col); s[1] = Math.max(s[1], n.col); } else span.set(n.row - trail.top, [n.col, n.col]);
    }
    let best = null;
    for (let top = 0; top + trail.tall <= rows; top++) {
      let at = day.begin;
      for (const [r, [a]] of span) at = Math.max(at, day.sky[top + r] - Math.max(0, a - 0.4) * COL);
      const score = at + Math.abs(top + trail.tall / 2 - rows / 2) * 30;
      if (!best || score < best.score) best = { top, at, score };
    }
    for (const [r, [, b]] of span) day.sky[best.top + r] = best.at + (b + 1) * COL + (trail.nodes.length > 1 ? 90 : 30);
    day.begin = Math.max(day.begin, best.at);
    trail.x = best.at;
    trail.lane = best.top;
    trail.rows = rows;
    day.trails.push(trail);
    day.x1 = Math.max(day.x1, ...[...span.values()].map(([, b]) => best.at + b * COL + CARD.w));
  }
  for (const day of days) {
    let [lo, hi] = [Infinity, -Infinity];
    for (const t of day.trails) { lo = Math.min(lo, t.lane); hi = Math.max(hi, t.lane + t.tall); }
    Object.assign(day, { lo, tall: (hi - lo) * ROW, wide: day.x1 });
  }
  // lines as wide as makes the whole map fill the window; filled from today backwards, so that
  // earlier weeks can join above without moving anything
  const long = days.reduce((s, d) => s + d.wide + DAY_GAP, 0);
  lineWide ||= Math.max(4200, Math.sqrt(long * (ROW * 4.6 + LINE_GAP) * (view().w / view().h)));
  const lines = [];
  for (const day of [...days].reverse()) {
    const line = lines[lines.length - 1];
    if (line && line.wide + DAY_GAP + day.wide <= lineWide) { line.days.unshift(day); line.wide += DAY_GAP + day.wide; } else lines.push({ days: [day], wide: day.wide });
  }
  let y = 0;
  for (const [i, line] of lines.entries()) {
    const tall = Math.max(...line.days.map((d) => d.tall));
    y -= tall + (i ? LINE_GAP : 0);
    // the days of a full line reach both edges
    const loose = line.wide > lineWide * 0.72 && line.days.length > 1 ? Math.min(700, Math.max(0, lineWide - line.wide) / (line.days.length - 1)) : 0;
    let x = 0;
    for (const day of line.days) {
      Object.assign(day, { line: i, dx: x, y, x0: x, x1: x + day.wide });
      x += day.wide + DAY_GAP + loose;
    }
  }
  bounds = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const day of days) {
    for (const t of day.trails) {
      const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
      for (const n of t.nodes) {
        n.x = day.dx + t.x + n.col * COL + n.dx + CARD.w / 2;
        n.y = day.y + (t.lane - t.top + n.row - day.lo + 0.5) * ROW + n.dy;
        box.x0 = Math.min(box.x0, n.x - CARD.w / 2);
        box.x1 = Math.max(box.x1, n.x + CARD.w / 2);
        box.y0 = Math.min(box.y0, n.y - CARD.h / 2 - 40);
        box.y1 = Math.max(box.y1, n.y + CARD.h / 2 + 44);
      }
      t.box = box;
      for (const k of ['x0', 'y0']) bounds[k] = Math.min(bounds[k], box[k]);
      for (const k of ['x1', 'y1']) bounds[k] = Math.max(bounds[k], box[k]);
    }
    day.top = day.y;
  }
  bounds.y0 -= 160; // the first line's days
}

const everyNode = () => trails.flatMap((t) => t.nodes);
const pathTo = (n) => { const way = []; for (; n; n = n.from) way.unshift(n); return way; };

// ---------------------------------------------------------------- colors and pictures

const css = {};
const glows = new Map(); // color -> a soft round light, drawn once
function readColors() {
  const s = getComputedStyle(document.documentElement);
  css.night = night.matches;
  glows.clear();
  for (const k of ['bg', 'fg', 'dim', 'quiet', 'card', 'border', 'border-strong', 'accent', 'ink', 'on-ink']) css[k] = s.getPropertyValue(`--${k}`).trim();
}

const PALETTE = [[265, 85], [216, 85], [158, 60], [34, 88], [352, 75], [190, 72], [318, 66], [96, 46]];
function tone([h, s], l = 0) {
  const light = night.matches ? 66 : 50;
  return `hsl(${Math.round(h)} ${Math.round(night.matches ? s : Math.min(s, 72))}% ${light + l}%)`;
}
const siteLook = (site) => icons.get(site) || { hue: PALETTE[hash(site) % PALETTE.length] };
const colorOf = (n) => (n.query ? (night.matches ? 'hsl(262 30% 92%)' : 'hsl(262 22% 14%)') : tone(siteLook(n.site).hue));

const probe = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
probe.canvas.width = probe.canvas.height = 16;
// The color an icon is known for: its colorful pixels count for more than its white and gray ones.
function hueOf(img) {
  probe.clearRect(0, 0, 16, 16);
  probe.drawImage(img, 0, 0, 16, 16);
  const { data } = probe.getImageData(0, 0, 16, 16);
  let [x, y, sat, weight, seen] = [0, 0, 0, 0, 0];
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 100) continue;
    seen++;
    const [r, g, b] = [data[i] / 255, data[i + 1] / 255, data[i + 2] / 255];
    const [hi, lo] = [Math.max(r, g, b), Math.min(r, g, b)];
    const d = hi - lo;
    if (d < 0.12) continue;
    const s = d / (1 - Math.abs(hi + lo - 1) || 1);
    const h = ((hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4) * Math.PI) / 3;
    const w = d * d;
    x += Math.cos(h) * w; y += Math.sin(h) * w; sat += s * w; weight += w;
  }
  if (weight < seen * 0.012) return [262, 8]; // black, white and gray icons
  return [((Math.atan2(y, x) * 180) / Math.PI + 360) % 360, clamp((sat / weight) * 100, 45, 90)];
}

async function learnIcons(found) {
  await Promise.all(Object.entries(found).filter(([site, src]) => src && !icons.has(site)).map(async ([site, src]) => {
    const img = new Image();
    img.src = src;
    try {
      await img.decode();
      icons.set(site, { img, hue: hueOf(img) });
    } catch {} // keeps its stand-in color
  }));
  glows.clear();
  wake();
}

function glow(color) {
  let g = glows.get(color);
  if (g) return g;
  g = document.createElement('canvas');
  g.width = g.height = 96;
  const c = g.getContext('2d');
  const light = c.createRadialGradient(48, 48, 0, 48, 48, 48);
  light.addColorStop(0, color.replace(')', ' / 0.5)'));
  light.addColorStop(0.35, color.replace(')', ' / 0.16)'));
  light.addColorStop(1, color.replace(')', ' / 0)'));
  c.fillStyle = light;
  c.fillRect(0, 0, 96, 96);
  glows.set(color, g);
  return g;
}

// Pictures of the pages in view, a handful at a time; the ones out of sight longest go first.
let asking = false;
const shown = new Set();
async function photos(list) {
  if (asking) return;
  const want = list.filter((n) => !n.photo && !n.query).slice(0, 16);
  if (!want.length) return;
  asking = true;
  for (const n of want) n.photo = { img: null, seen: 0, in: 0 };
  const got = await browserAPI.trailPictures(want.map((n) => [n.url, n.last])).catch(() => []);
  await Promise.all(got.map(async (p, i) => {
    if (!p.image) return;
    const img = new Image();
    img.src = p.image;
    try { await img.decode(); } catch { return; }
    Object.assign(want[i].photo, { img, in: performance.now() });
    shown.add(want[i]);
  }));
  asking = false;
  if (shown.size > 160) {
    for (const n of [...shown].sort((a, b) => a.photo.seen - b.photo.seen).slice(0, shown.size - 130)) {
      n.photo = null;
      shown.delete(n);
    }
  }
  wake();
}

// ---------------------------------------------------------------- the camera

let [W, H, dpr] = [1, 1, 1];
const cam = { x: 0, y: 0, z: 0.1 };
const aim = { x: 0, y: 0, z: 0.1 }; // where the hand has pulled it
let flight = null; // { path, start, ms, done }
let slide = null; // the speed left after letting go
let held = null; // { x, y, moved, node }
let running = false;
let last = 0;
let began = 0; // when the map started drawing itself
let revealed = false;

// The words at the bottom and the search box cover the edges: the view's middle is a bit above the window's.
const view = () => ({ x: W / 2, y: (92 + (H - 214)) / 2, w: W - 120, h: H - 92 - 214 });
const toScreen = (x, y) => [(x - cam.x) * cam.z + view().x, (y - cam.y) * cam.z + view().y];
const toWorld = (px, py, c = cam) => [(px - view().x) / c.z + c.x, (py - view().y) / c.z + c.y];

function fitTo(box, most = 1) {
  const v = view();
  const z = clamp(Math.min(v.w / (box.x1 - box.x0), v.h / (box.y1 - box.y0)), MIN_ZOOM, most);
  // (never at rest halfway between a block and a page)
  return { x: (box.x0 + box.x1) / 2, y: (box.y0 + box.y1) / 2, z: z > FAR && z < NEAR ? (z > 0.375 ? NEAR : FAR) : z };
}
const around = (nodes) => nodes.reduce((b, n) => ({ x0: Math.min(b.x0, n.x - CARD.w / 2), x1: Math.max(b.x1, n.x + CARD.w / 2), y0: Math.min(b.y0, n.y - CARD.h / 2 - 40), y1: Math.max(b.y1, n.y + CARD.h / 2 + 44) }), { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });

// Van Wijk and Nuij's path: rises, crosses and lands, so the eye never loses the way.
function pathBetween(a, b) {
  const rho = 1.25;
  const wide = view().w;
  const [w0, w1] = [wide / a.z, wide / b.z];
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const d2 = dx * dx + dy * dy;
  const d = Math.sqrt(d2);
  if (d < w0 * 1e-4) {
    const S = Math.abs(Math.log(w1 / w0)) / rho;
    return { S, at: (t) => ({ x: a.x + dx * t, y: a.y + dy * t, z: wide / (w0 * Math.exp(Math.log(w1 / w0) * t)) }) };
  }
  const r2 = rho * rho;
  const b0 = (w1 * w1 - w0 * w0 + r2 * r2 * d2) / (2 * w0 * r2 * d);
  const b1 = (w1 * w1 - w0 * w0 - r2 * r2 * d2) / (2 * w1 * r2 * d);
  const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0);
  const S = (Math.log(Math.sqrt(b1 * b1 + 1) - b1) - r0) / rho;
  return { S, at: (t) => {
    const s = t * S;
    const u = (w0 / (r2 * d)) * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0));
    return { x: a.x + u * dx, y: a.y + u * dy, z: wide / ((w0 * Math.cosh(r0)) / Math.cosh(rho * s + r0)) };
  } };
}

function fly(to, ms) {
  slide = null;
  if (calm.matches) {
    Object.assign(cam, to);
    Object.assign(aim, to);
    flight = null;
    return wake();
  }
  const path = pathBetween({ ...cam }, to);
  flight = { path, to, start: performance.now(), ms: ms || clamp(path.S * 420, 380, 1500) };
  Object.assign(aim, to);
  wake();
}
const land = () => { if (flight) { flight = null; Object.assign(aim, cam); } };

function zoomAt(px, py, by) {
  land();
  slide = null;
  const [wx, wy] = toWorld(px, py, aim);
  aim.z = clamp(aim.z * by, MIN_ZOOM, MAX_ZOOM);
  aim.x = wx - (px - view().x) / aim.z;
  aim.y = wy - (py - view().y) / aim.z;
  wake();
}
function panBy(dx, dy) {
  land();
  aim.x += dx / aim.z;
  aim.y += dy / aim.z;
  keepIn();
  wake();
}
function keepIn() {
  const [mx, my] = [view().w / aim.z / 2.6, view().h / aim.z / 2.6];
  aim.x = clamp(aim.x, bounds.x0 - mx + CARD.w, bounds.x1 + mx - CARD.w);
  aim.y = clamp(aim.y, bounds.y0 - my + CARD.h, bounds.y1 + my - CARD.h);
}

// ---------------------------------------------------------------- what is pointed at, picked and found

let hot = null; // the page under the pointer
let key = null; // the page the keyboard is on
let picked = null; // the trail in the words below
let found = null; // null, or the pages that match what is typed
let foundAt = -1;

const focusNode = () => hot || key;
// How bright a page should be: its own way back lights up, the rest steps aside.
function wantLit(n, way) {
  if (way) return way.has(n) ? 1 : n.trail === way.trail ? 0.5 : 0.16;
  if (found) return found.has(n) ? 1 : 0.1;
  if (picked) return n.trail === picked ? 1 : 0.24;
  return 1;
}

function nodeAt(px, py) {
  if (py < 84 || py > H - 176) return null; // under the search box or the words
  let best = null;
  let near = Infinity;
  for (const n of seenNow) {
    const pad = Math.max(0, 11 - n.sw / 2);
    const [dx, dy] = [Math.abs(px - n.sx), Math.abs(py - n.sy)];
    if (dx > n.sw / 2 + pad || dy > n.sh / 2 + pad) continue;
    const d = dx + dy;
    if (d < near) [near, best] = [d, n];
  }
  return best;
}

const minutes = (ms) => {
  const m = Math.round(ms / 60000);
  if (m < 1) return 'under a minute';
  if (m < 60) return plural(m, 'minute');
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
};
const clock = (time) => new Date(time).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
const label = (n) => (n.query ? `\u201c${n.query}\u201d` : n.site);

let said = '';
function words() {
  const n = focusNode();
  const trail = n ? n.trail : picked;
  const now = n ? `n${n.id}` : trail ? `t${trail.root.id}` : found ? `f${found.size}` : `all${trails.length}`;
  if (now === said) return;
  said = now;
  const path = $('path');
  path.textContent = '';
  $('acts').hidden = !picked || (n && n.trail !== picked);
  if (picked) {
    const one = picked.nodes.length === 1;
    $('open-all').textContent = one ? 'Open it' : `Open all ${picked.nodes.length}`;
    $('forget').textContent = one ? 'Forget this page' : 'Forget these pages';
  }
  if (n) {
    const way = pathTo(n);
    $('name').textContent = n.query ? label(n) : n.title;
    const steps = way.length > 6 ? [...way.slice(0, 2), null, ...way.slice(-3)] : way;
    steps.forEach((s, i) => {
      if (i) { const arrow = document.createElement('i'); arrow.textContent = '\u2192'; path.append(arrow); }
      const b = document.createElement(s === n ? 'b' : 'span');
      // (within one site its pages say more than its name again)
      const name = s && (s.from && !s.query && s.from.site === s.site ? s.title : label(s));
      b.textContent = !s ? '\u2026' : name.length > 30 ? `${name.slice(0, 28).trimEnd()}\u2026` : name;
      path.append(b);
    });
    const tail = document.createElement('span');
    tail.textContent = way.length > 1 ? `  \u00b7  ${plural(way.length - 1, 'step')}, ${minutes(n.time - (way[0].when.findLast((t) => t <= n.time) || way[0].time))}  \u00b7  ${dayName(n.time)} ${clock(n.time)}` : `  \u00b7  ${dayName(n.time)} ${clock(n.time)}`;
    path.append(tail);
  } else if (trail) {
    $('name').textContent = trail.name;
    path.textContent = `${plural(trail.nodes.length, 'page')}  \u00b7  ${dayName(trail.start)} ${clock(trail.start)}${trail.end - trail.start > 60000 ? `  \u00b7  ${minutes(trail.end - trail.start)}` : ''}`;
  } else if (found) {
    $('name').textContent = found.size ? plural(found.size, 'page') : 'Nothing by that name';
    path.textContent = found.size ? 'Enter goes from one to the next' : 'Try another word from its title or address';
  } else {
    $('name').textContent = plural(trails.length, 'trail');
    path.textContent = `${plural(trails.reduce((s, t) => s + t.nodes.length, 0), 'page')} since ${dayName(trails[0].start).replace('Today', 'this morning').replace('Yesterday', 'yesterday')}`;
  }
}

function pick(trail, go = true) {
  picked = trail;
  said = '';
  if (trail && go) fly(fitTo(trail.box, 0.82));
  wake();
}

function openPage(n, e = {}) {
  if (e.metaKey || e.ctrlKey || e.button === 1) {
    const a = document.createElement('a'); // so that it opens like any link: ⌘ in the background, ⇧⌘ in front
    a.href = n.url;
    a.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: e.metaKey, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey, button: e.button || 0 }));
    return;
  }
  remember();
  location.href = n.url;
}

// ---------------------------------------------------------------- drawing

let seenNow = [];
let fading = false; // a picture is still appearing
const names = []; // the trail names already written in this frame, so none lands on another

function cut(n, slot, text, wide, font) {
  const k = `${slot}${Math.round(wide / 6)}`;
  let t = n.texts.get(k);
  if (t === undefined) {
    cx.font = font;
    t = text;
    if (cx.measureText(t).width > wide) {
      let [a, b] = [0, t.length];
      while (a < b) { const m = (a + b + 1) >> 1; if (cx.measureText(`${t.slice(0, m).trimEnd()}\u2026`).width <= wide) a = m; else b = m - 1; }
      t = a ? `${t.slice(0, a).trimEnd()}\u2026` : '';
    }
    if (n.texts.size > 24) n.texts.clear();
    n.texts.set(k, t);
  }
  return t;
}

const FONT = "'Outfit', system-ui, sans-serif";
const box = (x, y, w, h, r) => { cx.beginPath(); cx.roundRect(x, y, w, h, Math.min(r, w / 2, h / 2)); };

function curve(a, b) {
  const [ax, bx] = [a.sx + a.sw / 2, b.sx - b.sw / 2];
  const bend = Math.max(Math.abs(bx - ax) * 0.5, Math.abs(b.sy - a.sy) * 0.35);
  return [ax, a.sy, ax + bend, a.sy, bx - bend, b.sy, bx, b.sy];
}
const onCurve = ([x0, y0, x1, y1, x2, y2, x3, y3], t) => {
  const u = 1 - t;
  const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t];
  return [a * x0 + b * x1 + c * x2 + d * x3, a * y0 + b * y1 + c * y2 + d * y3];
};

function draw(now, dt) {
  const z = cam.z;
  const near = smooth(FAR, NEAR, z); // 0: blocks, 1: pages
  const dark = night.matches;
  if (dark !== css.night) readColors();
  const v = view();
  cx.setTransform(dpr, 0, 0, dpr, 0, 0);
  cx.globalAlpha = 1;
  cx.fillStyle = css.bg;
  cx.fillRect(0, 0, W, H);
  ground(z);

  // where everything is on the screen
  const n0 = focusNode();
  const way = n0 && new Set(pathTo(n0));
  if (way) way.trail = n0.trail;
  const dot = clamp(46 * z + 5, 6, 21);
  seenNow = [];
  let moving = false;
  fading = false;
  const ease = calm.matches ? 1 : 1 - Math.exp(-dt / 90);
  const age = now - began;
  for (const t of trails) {
    const [x0, y0] = [(t.box.x0 - cam.x) * z + v.x, (t.box.y0 - cam.y) * z + v.y];
    const [x1, y1] = [(t.box.x1 - cam.x) * z + v.x, (t.box.y1 - cam.y) * z + v.y];
    t.near = x1 > -80 && x0 < W + 80 && y1 > -80 && y0 < H + 80;
    if (!t.near) continue;
    for (const n of t.nodes) {
      const lit = wantLit(n, way);
      const up = n === n0 ? 1 : 0;
      n.lit = Math.abs(lit - n.lit) < 0.01 ? lit : n.lit + (lit - n.lit) * ease;
      n.up = Math.abs(up - n.up) < 0.01 ? up : n.up + (up - n.up) * ease;
      if (n.lit !== lit || n.up !== up) moving = true;
      const grown = calm.matches || !began ? 1 : clamp((age - n.born) / 420, 0, 1);
      n.on = grown === 1 ? 1 : 1 - Math.pow(1 - grown, 3);
      if (grown < 1) moving = true;
      const s = dot * (isRoot(n) && n.to.length ? 1.35 : 1) * (1 + Math.min(n.times - 1, 6) * 0.05);
      const pop = (grown < 1 ? n.on * (1 + Math.sin(grown * Math.PI) * 0.25) : 1) * (1 + n.up * mix(0.35, 0.035, near));
      n.sx = (n.x - cam.x) * z + v.x;
      n.sy = (n.y - cam.y) * z + v.y;
      n.sw = Math.max(0.01, mix(s, CARD.w * z, near) * pop);
      n.sh = Math.max(0.01, mix(s, (n.query ? CARD.h * 0.42 : CARD.h) * z, near) * pop);
      if (n.on > 0 && n.sx > -n.sw && n.sx < W + n.sw && n.sy > -n.sh - 40 && n.sy < H + n.sh + 40) seenNow.push(n);
    }
  }

  // the ways between them
  cx.lineCap = 'round';
  for (const t of trails) {
    if (!t.near) continue;
    for (const n of t.nodes) {
      if (!n.from || n.on <= 0) continue;
      const c = curve(n.from, n);
      if (Math.max(c[0], c[6]) < -40 || Math.min(c[0], c[6]) > W + 40) continue;
      const lit = Math.min(n.lit, n.from.lit);
      const on = way && way.has(n);
      cx.globalAlpha = (on ? 1 : dark ? 0.5 : 0.55) * lit * (n.guess ? 0.7 : 1);
      cx.lineWidth = (on ? 1.6 : 1) * clamp(2.4 * z + 0.7, 0.9, 2.6);
      const [a, b] = [colorOf(n.from), colorOf(n)];
      if (a === b || z < 0.09) cx.strokeStyle = b;
      else {
        const g = cx.createLinearGradient(c[0], c[1], c[6], c[7]);
        g.addColorStop(0, a);
        g.addColorStop(1, b);
        cx.strokeStyle = g;
      }
      cx.setLineDash(n.guess ? [5 * z + 2, 9 * z + 3] : []);
      cx.beginPath();
      cx.moveTo(c[0], c[1]);
      if (n.on < 1) for (let i = 1; i <= 14; i++) cx.lineTo(...onCurve(c, (i / 14) * n.on)); // still on its way
      else cx.bezierCurveTo(...c.slice(2));
      cx.stroke();
    }
  }
  cx.setLineDash([]);

  // light around the blocks from far away, and the light that walks the way back to a page
  if (near < 1) {
    cx.globalCompositeOperation = dark ? 'lighter' : 'source-over';
    for (const n of seenNow) {
      const r = n.sw * (dark ? 5.2 : 3.6);
      cx.globalAlpha = (1 - near) * n.lit * (dark ? 0.75 : 0.5);
      cx.drawImage(glow(colorOf(n)), n.sx - r / 2, n.sy - r / 2, r, r);
    }
    cx.globalCompositeOperation = 'source-over';
  }
  for (const n of seenNow) near < 1 ? block(n, near) : 0;
  if (near > 0) for (const n of seenNow) page(n, near, now);
  if (way && n0.from) {
    const steps = pathTo(n0);
    if (!calm.matches) {
      moving = true;
      const lap = ((now / 420) % (steps.length + 1.5)) - 0.2;
      for (let k = 0; k < 3; k++) {
        const at = lap - k * 0.09;
        const i = Math.floor(at);
        if (i < 0 || i >= steps.length - 1) continue;
        const [x, y] = onCurve(curve(steps[i], steps[i + 1]), at - i);
        const s = clamp(9 * z + 3.5, 4, 8) * (1 - k * 0.22);
        cx.globalAlpha = 1 - k * 0.3;
        cx.fillStyle = css.fg;
        box(x - s / 2, y - s / 2, s, s, s * 0.24);
        cx.fill();
      }
    }
  }
  if (key && !hot && seenNow.includes(key)) {
    cx.globalAlpha = 1;
    cx.strokeStyle = css.accent;
    cx.lineWidth = 2;
    box(key.sx - key.sw / 2 - 5, key.sy - key.sh / 2 - 5, key.sw + 10, key.sh + 10, mix(8, 15 * z + 3, near));
    cx.stroke();
  }
  dayPlaces(z);
  titles(z, near);
  edges();
  if (near > 0.3 && !flight) photos(seenNow);
  cx.globalAlpha = 1;
  return moving || fading;
}

// The ground: a grid of small blocks that keeps its density.
function ground(z) {
  const v = view();
  let gap = 165;
  while (gap * z < 34) gap *= 2;
  const s = gap * z;
  const strength = clamp((s - 34) / 34, 0.25, 1);
  const [ox, oy] = [(((v.x - cam.x * z) % s) + s) % s, (((v.y - cam.y * z) % s) + s) % s];
  cx.fillStyle = css.fg;
  cx.globalAlpha = (night.matches ? 0.075 : 0.09) * strength;
  cx.beginPath();
  for (let x = ox - s; x < W + s; x += s) for (let y = oy - s; y < H + s; y += s) cx.rect(x - 0.75, y - 0.75, 1.5, 1.5);
  cx.fill();
}

// The map fades out under the search box and the words, and the days stand on top.
function edges() {
  for (const [y, h, a, b] of [[0, 118, 0.94, 0], [H - 250, 250, 0, 1]]) {
    const g = cx.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, `rgb(from ${css.bg} r g b / ${a})`);
    g.addColorStop(a ? 0.5 : 0.38, `rgb(from ${css.bg} r g b / ${a ? a * 0.8 : b * 0.92})`);
    g.addColorStop(1, `rgb(from ${css.bg} r g b / ${b})`);
    cx.globalAlpha = 1;
    cx.fillStyle = g;
    cx.fillRect(0, y, W, h);
  }
  for (const d of days) {
    if (!d.at) continue;
    const [x, y, size] = d.at;
    cx.font = `600 ${size}px ${FONT}`;
    cx.letterSpacing = `${-0.045 * size}px`;
    cx.globalAlpha = 1;
    cx.fillStyle = css.fg;
    cx.fillText(d.label, x, y);
    cx.letterSpacing = '0px';
    cx.fillStyle = css.accent;
    box(x + d.wideText + size * 0.02, y - size * 0.2, size * 0.2, size * 0.2, size * 0.03);
    cx.fill();
  }
}

// Where the days' names go: over their day, or beside the search box once the day is taller than the view.
function dayPlaces(z) {
  const v = view();
  for (const d of days) {
    d.at = null;
    const [x0, x1] = [(d.x0 - cam.x) * z + v.x, (d.x1 - cam.x) * z + v.x];
    const [top, end] = [(d.top - cam.y) * z + v.y, (d.top + d.tall - cam.y) * z + v.y];
    if (x1 < 0 || x0 > W || end < 110 || top > H) continue;
    const size = clamp(150 * z, 15, 30);
    cx.font = `600 ${size}px ${FONT}`;
    cx.letterSpacing = `${-0.045 * size}px`;
    d.wideText = cx.measureText(d.label).width;
    cx.letterSpacing = '0px';
    const y = Math.max(top - 26 - 40 * z, 62);
    const x = clamp(40, x0, Math.max(x0, x1 - d.wideText)); // stays in sight while its day is
    if (y < 120 && x + d.wideText > (W > 760 ? W / 2 - 280 : 0)) continue;
    d.at = [x, y, size];
  }
}

function block(n, near) {
  const { sx: x, sy: y, sw: w, sh: h } = n;
  cx.globalAlpha = (1 - near) * n.lit;
  cx.fillStyle = colorOf(n);
  box(x - w / 2, y - h / 2, w, h, mix(w * 0.26, 12, near));
  cx.fill();
  const look = icons.get(n.site);
  const s = Math.min(w, h);
  if (n.query && s > 9) {
    cx.globalAlpha *= 1 - smooth(0, 0.4, near);
    lens(x - s * 0.05, y - s * 0.05, s * 0.2, night.matches ? '#17141f' : '#ffffff');
    cx.globalAlpha = (1 - near) * n.lit;
  } else if (look && s > 13 && near < 0.6) {
    cx.globalAlpha *= smooth(13, 18, s);
    cx.fillStyle = css.card;
    cx.fill();
    cx.drawImage(look.img, x - s * 0.36, y - s * 0.36, s * 0.72, s * 0.72);
  }
  if (cam.z > 0.19 && near < 1) {
    const wide = COL * cam.z - 8;
    const a = smooth(0.19, 0.25, cam.z) * (1 - smooth(0, 0.35, near)) * n.lit;
    if (a > 0.02 && wide > 40 && !n.query) {
      cx.globalAlpha = a;
      cx.fillStyle = css.dim;
      cx.textAlign = 'center';
      const font = `400 11px ${FONT}`;
      const t = cut(n, 's', n.title, wide, font);
      cx.font = font;
      cx.fillText(t, x, y + h / 2 + 15);
      cx.textAlign = 'left';
    }
  }
}

function page(n, near, now) {
  const z = cam.z;
  const { sx: x, sy: y, sw: w, sh: h } = n;
  const [l, t] = [x - w / 2, y - h / 2];
  const r = clamp(13 * z, 5, 14);
  const look = siteLook(n.site);
  if (n.up > 0.02 && n.lit > 0.5) {
    const g = Math.max(w, h) * 1.5;
    cx.globalAlpha = near * n.up * (night.matches ? 0.5 : 0.4);
    cx.drawImage(glow(colorOf(n)), x - g * 0.75, y - g * 0.6, g * 1.5, g * 1.2);
  }
  cx.globalAlpha = near * n.lit;
  if (n.query) return question(n, l, t, w, h, z);
  box(l, t, w, h, r);
  cx.fillStyle = css.card;
  cx.fill();
  const p = n.photo;
  const fresh = p && p.img ? (calm.matches ? 1 : clamp((now - p.in) / 260, 0, 1)) : 0;
  if (p) p.seen = now;
  if (fresh < 1) {
    // no picture (yet): the site's color and its icon
    const g = cx.createLinearGradient(l, t, l + w, t + h);
    g.addColorStop(0, tone(look.hue).replace(')', ` / ${night.matches ? 0.3 : 0.26})`));
    g.addColorStop(1, tone(look.hue).replace(')', ` / ${night.matches ? 0.08 : 0.07})`));
    cx.fillStyle = g;
    cx.fill();
    const s = clamp(40 * z, 14, 52);
    if (look.img) cx.drawImage(look.img, x - s / 2, y - s / 2, s, s);
    else {
      cx.fillStyle = colorOf(n);
      cx.font = `600 ${s}px ${FONT}`;
      cx.textAlign = 'center';
      cx.fillText((n.site || '?').charAt(0).toUpperCase(), x, y + s * 0.35);
      cx.textAlign = 'left';
    }
  }
  if (fresh > 0) {
    cx.globalAlpha = near * n.lit * fresh;
    cx.save();
    cx.clip();
    const k = Math.max(w / p.img.width, h / p.img.height);
    cx.drawImage(p.img, x - (p.img.width * k) / 2, t, p.img.width * k, p.img.height * k);
    cx.restore();
    if (fresh < 1) fading = true;
  }
  cx.globalAlpha = near * n.lit;
  box(l + 0.5, t + 0.5, w - 1, h - 1, r);
  cx.lineWidth = 1;
  cx.strokeStyle = n.up > 0.5 ? colorOf(n) : css['border-strong'];
  cx.stroke();
  // its name, and where it is from
  const size = clamp(15 * z, 10.5, 17);
  const s = size * 1.25;
  const icon = look.img && z > 0.5 ? s + 6 : 0;
  const wide = Math.max(w - 4, COL * z - 14);
  cx.globalAlpha *= smooth(0.6, 1, near);
  if (icon) cx.drawImage(look.img, l + 2, t + h + 9, s, s);
  const main = `500 ${size}px ${FONT}`;
  const text = cut(n, 't', n.title, wide - icon, main);
  cx.font = main;
  cx.fillStyle = css.fg;
  cx.fillText(text, l + 2 + icon, t + h + 9 + s * 0.8);
  if (z > 0.6) {
    const small = `400 ${size * 0.82}px ${FONT}`;
    const line = cut(n, 'u', `${n.site}  \u00b7  ${clock(n.time)}${n.times > 1 ? `  \u00b7  ${n.times} times` : ''}`, wide - icon, small);
    cx.font = small;
    cx.globalAlpha *= smooth(0.6, 0.72, z);
    cx.fillStyle = css.quiet;
    cx.fillText(line, l + 2 + icon, t + h + 9 + s * 0.8 + size * 1.3);
  }
}

function lens(x, y, r, color) {
  cx.strokeStyle = color;
  cx.lineWidth = Math.max(1.2, r * 0.26);
  cx.beginPath();
  cx.arc(x, y, r, 0, 7);
  cx.moveTo(x + r * 0.74, y + r * 0.74);
  cx.lineTo(x + r * 1.4, y + r * 1.4);
  cx.stroke();
}

// A search is what was asked, not a picture of the answers.
function question(n, l, t, w, h, z) {
  box(l, t, w, h, h * 0.24);
  cx.fillStyle = css.ink;
  cx.fill();
  const size = clamp(22 * z, 10, 30);
  const s = size * 0.4;
  const ix = l + h * 0.36;
  lens(ix, t + h / 2 - s * 0.16, s, css['on-ink']);
  const font = `500 ${size}px ${FONT}`;
  const x = ix + s * 1.35 + h * 0.2;
  const text = cut(n, 'q', n.query, l + w - x - h * 0.2, font);
  cx.font = font;
  cx.fillStyle = css['on-ink'];
  cx.fillText(text, x, t + h / 2 + size * 0.34);
}

// The names of the trails from far away; the longest trails go first, and a name without room waits for you to come closer.
function titles(z, near) {
  if (near >= 0.5) return;
  names.length = 0;
  for (const d of days) if (d.at) names.push([d.at[0] - 6, d.at[1] - d.at[2], d.at[0] + d.wideText + 14, d.at[1] + 6]);
  const size = clamp(9 + z * 34, 12, 17);
  cx.font = `500 ${size}px ${FONT}`;
  const list = trails.filter((t) => t.near && t.root.on > 0.6 && (t.nodes.length > 1 || z > 0.19) && (t.root.query || t.nodes.length > 1)).sort((a, b) => (b === picked) - (a === picked) || b.nodes.length - a.nodes.length).slice(0, 60);
  for (const t of list) {
    const text = t.name.length > 34 ? `${t.name.slice(0, 32).trimEnd()}\u2026` : t.name;
    t.wide ??= {};
    const w = (t.wide[Math.round(size * 2)] ??= cx.measureText(text).width);
    const [x, y] = [t.root.sx - t.root.sw / 2, t.root.sy - t.root.sh / 2 - 8];
    const mine = [x - 6, y - size, x + w + 10, y + 5];
    if (names.some((o) => mine[0] < o[2] && mine[2] > o[0] && mine[1] < o[3] && mine[3] > o[1])) continue;
    if (t !== picked && seenNow.some((n) => mine[0] < n.sx + n.sw / 2 && mine[2] > n.sx - n.sw / 2 && y - size * 0.7 < n.sy + n.sh / 2 && y > n.sy - n.sh / 2)) continue;
    names.push(mine);
    cx.globalAlpha = (1 - smooth(0, 0.5, near)) * t.root.lit * clamp((t.root.on - 0.6) / 0.4, 0, 1);
    cx.fillStyle = css.bg;
    cx.strokeStyle = css.bg;
    cx.lineWidth = 4;
    cx.lineJoin = 'round';
    cx.strokeText(text, x, y);
    cx.fillStyle = css.fg;
    cx.fillText(text, x, y);
  }
}

// ---- the strip: every trail as a bar, as tall as it is long, in the order they began

const BAR = 5;
const STEP = 8;
let bars = []; // { t, x, h }
let stripAt = 0; // how far it is scrolled
function layStrip() {
  bars = [];
  let x = 0;
  let day = null;
  for (const t of trails) {
    if (day !== null && t.day !== day) x += 22;
    day = t.day;
    bars.push({ t, x, h: clamp(5 + Math.log2(t.nodes.length + 1) * 6.4, 8, 36) });
    x += STEP;
  }
  layStrip.wide = x;
}
function drawStrip(dt) {
  const tall = 66;
  sx.setTransform(dpr, 0, 0, dpr, 0, 0);
  sx.clearRect(0, 0, W, tall);
  const v = view();
  const [l, r] = [cam.x - v.w / 2 / cam.z, cam.x + v.w / 2 / cam.z];
  const [u, d] = [cam.y - v.h / 2 / cam.z, cam.y + v.h / 2 / cam.z];
  const inSight = ({ t }) => t.box.x1 > l && t.box.x0 < r && t.box.y1 > u && t.box.y0 < d;
  const inView = bars.filter(inSight);
  const mid = inView.length ? (inView[0].x + inView[inView.length - 1].x) / 2 : layStrip.wide;
  const want = layStrip.wide <= W - 80 ? (layStrip.wide - W) / 2 : clamp(mid - W / 2, -40, layStrip.wide - W + 40);
  stripAt += (want - stripAt) * (calm.matches || Math.abs(want - stripAt) < 0.3 ? 1 : 1 - Math.exp(-dt / 120));
  const starts = bars.filter((b, i) => !i || bars[i - 1].t.day !== b.t.day);
  sx.font = `500 12px ${FONT}`;
  const short = starts.some((b, i) => starts[i + 1] && sx.measureText(dayName(b.t.day)).width + 12 > starts[i + 1].x - b.x);
  let next = W + 20; // where the label to the right begins
  for (let i = bars.length - 1; i >= 0; i--) {
    const b = bars[i];
    const x = b.x - stripAt;
    if (x < -160 || x > W + 20) continue;
    const seen = inSight(b);
    const fade = clamp(Math.min(x, W - x) / 90, 0, 1);
    const strong = picked ? b.t === picked : focusNode() ? b.t === focusNode().trail : found ? b.t.nodes.some((n) => found.has(n)) : seen;
    sx.globalAlpha = fade * (strong ? 1 : seen ? 0.42 : 0.24) * (began && !calm.matches ? clamp((performance.now() - began - b.t.root.born) / 300, 0, 1) : 1);
    sx.fillStyle = colorOf(b.t.nodes[1] || b.t.root);
    sx.beginPath();
    sx.roundRect(x, 42 - b.h, BAR, b.h, 1.6);
    sx.fill();
    if (i && bars[i - 1].t.day === b.t.day) continue;
    sx.font = `500 12px ${FONT}`;
    const text = [...(short && b.t.day !== dayOf(Date.now()) ? [] : [dayName(b.t.day)]), new Date(b.t.day).toLocaleDateString('en-US', { weekday: 'short' }), new Date(b.t.day).toLocaleDateString('en-US', { day: 'numeric' })].find((l) => x + sx.measureText(l).width + 12 < next);
    if (!text) continue;
    sx.globalAlpha = fade * 0.9;
    sx.fillStyle = seen ? css.fg : css.quiet;
    sx.fillText(text, x, 59);
    next = x;
  }
  return Math.abs(want - stripAt) > 0.3;
}
const barAt = (px) => bars.reduce((best, b) => (!best || Math.abs(b.x - stripAt - px) < Math.abs(best.x - stripAt - px) ? b : best), null);

// ---- one frame

function step(now) {
  const dt = Math.min(50, now - (last || now - 16));
  last = now;
  let moving = false;
  if (flight) {
    const t = clamp((now - flight.start) / flight.ms, 0, 1);
    const e = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
    Object.assign(cam, t === 1 ? flight.to : flight.path.at(e));
    moving = true;
    if (t === 1) flight = null;
  } else {
    if (slide && !held) {
      aim.x -= (slide.x * dt) / aim.z;
      aim.y -= (slide.y * dt) / aim.z;
      slide.x *= Math.exp(-dt / 260);
      slide.y *= Math.exp(-dt / 260);
      keepIn();
      if (Math.hypot(slide.x, slide.y) < 0.02) slide = null;
    }
    const k = calm.matches || (held && held.moved) ? 1 : 1 - Math.exp(-dt / 62);
    const z = Math.exp(mix(Math.log(cam.z), Math.log(aim.z), k));
    cam.x = mix(cam.x, aim.x, k);
    cam.y = mix(cam.y, aim.y, k);
    cam.z = z;
    if (Math.abs(aim.x - cam.x) * z + Math.abs(aim.y - cam.y) * z < 0.2 && Math.abs(aim.z / z - 1) < 0.0008) Object.assign(cam, aim);
    else moving = true;
  }
  if (draw(now, dt)) moving = true;
  if (drawStrip(dt)) moving = true;
  words();
  if (more && !older.busy && cam.y - (view().h * 0.7) / cam.z < bounds.y0) older();
  if (moving || slide) requestAnimationFrame(step);
  else {
    running = false;
    last = 0;
  }
}
function wake() {
  if (running || !trails.length) return;
  running = true;
  requestAnimationFrame(step);
}

function size() {
  [W, H, dpr] = [innerWidth, innerHeight, devicePixelRatio || 1];
  map.width = W * dpr;
  map.height = H * dpr;
  strip.width = W * dpr;
  strip.height = 66 * dpr;
  wake();
}

// ---------------------------------------------------------------- hands and keys

let pointer = null;
map.addEventListener('pointerdown', (e) => {
  if (e.button > 1) return;
  map.setPointerCapture(e.pointerId);
  map.focus({ preventScroll: true });
  land();
  slide = null;
  Object.assign(aim, cam);
  held = { x: e.clientX, y: e.clientY, moved: false, node: nodeAt(e.clientX, e.clientY), trace: [] };
});
map.addEventListener('pointermove', (e) => {
  pointer = [e.clientX, e.clientY];
  if (held) {
    const [dx, dy] = [e.clientX - held.x, e.clientY - held.y];
    if (!held.moved && Math.hypot(dx, dy) < 5) return;
    held.moved = true;
    map.classList.add('held');
    hot = null;
    [held.x, held.y] = pointer;
    held.trace.push([performance.now(), dx, dy]);
    panBy(-dx, -dy);
    return;
  }
  const n = nodeAt(...pointer);
  if (n !== hot) {
    hot = n;
    if (n) key = null;
    map.classList.toggle('hot', !!n);
    wake();
  }
});
map.addEventListener('pointerup', (e) => {
  const was = held;
  held = null;
  map.classList.remove('held');
  if (!was) return;
  if (was.moved) {
    const now = performance.now();
    const late = was.trace.filter(([t]) => now - t < 90);
    if (late.length > 1) slide = { x: late.reduce((s, p) => s + p[1], 0) / 90, y: late.reduce((s, p) => s + p[2], 0) / 90 };
    return wake();
  }
  const n = was.node;
  if (!n) return picked ? pick(null) : undefined;
  if (cam.z < (FAR + NEAR) / 2 && e.button === 0 && !e.metaKey) pick(n.trail); // from far away: come closer first
  else openPage(n, e);
});
map.addEventListener('pointercancel', () => { held = null; map.classList.remove('held'); });
map.addEventListener('pointerleave', () => { pointer = null; if (hot) { hot = null; wake(); } });
map.addEventListener('dblclick', (e) => { if (!nodeAt(e.clientX, e.clientY)) zoomAt(e.clientX, e.clientY, 2); });
map.addEventListener('wheel', (e) => {
  e.preventDefault();
  if (e.ctrlKey || e.metaKey) zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * (e.ctrlKey ? 0.011 : 0.004)));
  else panBy(e.deltaX, e.deltaY);
  hot = null;
}, { passive: false });

const scrub = (e) => {
  const b = barAt(e.clientX);
  if (b && b.t !== picked) pick(b.t);
};
strip.addEventListener('pointerdown', (e) => { strip.setPointerCapture(e.pointerId); scrub(e); });
strip.addEventListener('pointermove', (e) => { if (e.buttons) scrub(e); });

const home = () => { picked = null; key = null; said = ''; fly(fitTo(bounds, 0.6)); };
$('fit').addEventListener('click', home);
$('in').addEventListener('click', () => zoomAt(view().x, view().y, 1.7));
$('out').addEventListener('click', () => zoomAt(view().x, view().y, 1 / 1.7));

function goKey(n) {
  if (!n) return;
  key = n;
  hot = null;
  picked = n.trail;
  said = '';
  const [x, y] = toScreen(n.x, n.y);
  const v = view();
  if (cam.z < NEAR || Math.abs(x - v.x) > v.w * 0.36 || Math.abs(y - v.y) > v.h * 0.32) fly({ x: n.x, y: n.y, z: Math.max(cam.z, 0.72) }, 420);
  wake();
  $('say').textContent = `${label(n)}, ${n.title}. ${n.from ? `From ${label(n.from)}. ` : 'Start of a trail. '}${n.to.length ? `${plural(n.to.length, 'way', 'ways')} on.` : 'The trail ends here.'} ${dayName(n.time)} ${clock(n.time)}.`;
}
// The next page in that direction: along the trail if there is one, else the nearest
function toward(dir) {
  const n = key || (picked && picked.root) || trails[trails.length - 1].root;
  if (!key) return n;
  if (dir === 'ArrowLeft' && n.from) return n.from;
  if (dir === 'ArrowRight' && n.to.length) return n.to[0];
  const [ux, uy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[dir];
  let best = null;
  let least = Infinity;
  for (const o of everyNode()) {
    const [dx, dy] = [o.x - n.x, o.y - n.y];
    const along = dx * ux + dy * uy;
    if (along < 40) continue;
    const cost = along + Math.abs(dx * uy + dy * ux) * 2.4;
    if (cost < least) [least, best] = [cost, o];
  }
  return best;
}
map.addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) { if (e.key !== 'Enter') return; }
  if (e.key.startsWith('Arrow')) goKey(toward(e.key));
  else if (e.key === 'Enter' && key) openPage(key, e);
  else if (e.key === 'Escape') { if (key || picked) { key = null; pick(null); } else home(); }
  else if (e.key === '+' || e.key === '=') zoomAt(view().x, view().y, 1.4);
  else if (e.key === '-') zoomAt(view().x, view().y, 1 / 1.4);
  else if (e.key === '0') home();
  else if (e.key === '/') q.focus();
  else if (e.key.length === 1 && /\S/.test(e.key) && !e.metaKey && !e.ctrlKey) { q.focus(); return; } // typing looks for a page
  else return;
  e.preventDefault();
});

// ---- search

const q = $('q');
let foundList = [];
function look() {
  const parts = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  key = null;
  picked = null;
  said = '';
  if (!parts.length) {
    found = null;
    foundList = [];
    $('found').textContent = '';
    return wake();
  }
  foundList = everyNode().filter((n) => { const t = `${n.title} ${n.url} ${n.query}`.toLowerCase(); return parts.every((p) => t.includes(p)); }).reverse();
  found = new Set(foundList);
  foundAt = -1;
  $('found').textContent = foundList.length ? `${foundList.length}` : '0';
  if (foundList.length) fly(fitTo(around(foundList), 0.7));
  wake();
}
function nextFound(by) {
  if (!foundList.length) return;
  foundAt = (foundAt + by + foundList.length) % foundList.length;
  goKey(foundList[foundAt]);
  picked = null;
  $('found').textContent = `${foundAt + 1} of ${foundList.length}`;
}
let typing = null;
q.addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(look, 120); });
q.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { clearTimeout(typing); if (!found) look(); if (e.metaKey && key) openPage(key, e); else nextFound(e.shiftKey ? -1 : 1); }
  else if (e.key === 'Escape') { q.value = ''; look(); home(); map.focus(); }
  else if (e.key === 'ArrowDown') { map.focus(); if (foundAt < 0) nextFound(1); }
  else return;
  e.preventDefault();
});

// ---- a whole trail

$('open-all').addEventListener('click', () => picked && browserAPI.openTrail({ name: picked.root.query || picked.root.site, urls: picked.nodes.map((n) => ({ url: n.url, title: n.title })) }));
$('forget').addEventListener('click', async () => {
  const gone = picked;
  if (!gone) return;
  const urls = new Set(gone.nodes.map((n) => n.url));
  await browserAPI.forgetTrail([...urls]);
  visits = visits.filter((v) => !urls.has(v.url));
  picked = hot = key = null;
  said = '';
  arrange();
  if (trails.length) fly(fitTo(bounds, 0.6));
});

// ---------------------------------------------------------------- start

function arrange() {
  build();
  $('none').hidden = trails.length > 0;
  if (!trails.length) return;
  place();
  layStrip();
}

const remember = () => { try { sessionStorage.setItem('at', JSON.stringify({ cam, from })); } catch {} };
const recall = () => { try { return JSON.parse(sessionStorage.getItem('at')); } catch { return null; } };

// Draws the map again with other visits, while the view stays on what it was showing.
function redraw(next, found) {
  const [mx, my] = [cam.x, cam.y];
  const had = everyNode().reduce((a, b) => (!a || Math.hypot(b.x - mx, b.y - my) < Math.hypot(a.x - mx, a.y - my) ? b : a), null);
  const [pickedId, keyId] = [picked && picked.root.id, key && key.id];
  visits = next;
  hot = null;
  said = '';
  arrange();
  if (!trails.length) return;
  const now = new Map(everyNode().map((n) => [n.id, n]));
  key = now.get(keyId) || null;
  picked = (now.get(pickedId) || { trail: null }).trail;
  const same = had && now.get(had.id);
  if (same) for (const c of [cam, aim]) { c.x += same.x - had.x; c.y += same.y - had.y; }
  if (flight) land();
  learnIcons(found);
  if (q.value.trim()) look();
  wake();
}

// Earlier weeks join above.
async function older() {
  older.busy = true;
  const got = await browserAPI.trails(from).catch(() => null);
  if (got) {
    ({ from, more } = got);
    redraw([...got.visits, ...visits], got.icons);
  } else more = false;
  older.busy = false;
}

// Back on this tab: the pages visited (or forgotten) in the meantime
document.addEventListener('visibilitychange', async () => {
  if (document.hidden) return;
  const got = await browserAPI.trails().catch(() => null);
  if (!got) return;
  const next = [...visits.filter((v) => v.time < got.from), ...got.visits];
  if (next.length === visits.length && next.length && next.at(-1).id === visits.at(-1).id) return;
  if (!trails.length) return location.reload();
  redraw(next, got.icons);
});

async function start() {
  readColors();
  size();
  await Promise.all(['500 16px Outfit', '600 40px Outfit', '400 12px Outfit'].map((f) => document.fonts.load(f)));
  const got = await browserAPI.trails();
  ({ visits, from, more } = got);
  arrange();
  if (!trails.length) return;
  learnIcons(got.icons);
  const back = recall();
  const today = days[days.length - 1];
  // arrive at the latest day, with the ones before it when there is little on it
  const latest = [];
  for (const d of [...days].reverse()) if (d.line === today.line && latest.reduce((s, x) => s + x.trails.reduce((k, t) => k + t.nodes.length, 0), 0) < 12) latest.push(d);
  const area = around(latest.flatMap((d) => d.trails.flatMap((t) => t.nodes)));
  area.y0 -= 120;
  if (back && back.cam) {
    Object.assign(cam, back.cam);
    Object.assign(aim, back.cam);
    revealed = true;
    return wake();
  }
  const all = fitTo(bounds, 0.3);
  Object.assign(cam, { ...all, z: all.z * 0.86 });
  if (!calm.matches) {
    // the map draws itself in the order it happened, then the view comes down to the latest day
    const nodes = everyNode().sort((a, b) => a.time - b.time);
    nodes.forEach((n, i) => { n.born = (i / nodes.length) * 1050; });
    began = performance.now();
    fly(all, 1100);
    setTimeout(() => { if (!revealed) { revealed = true; fly(fitTo(area, 0.75), 1100); } }, 1250);
  } else Object.assign(cam, fitTo(area, 0.75));
  Object.assign(aim, calm.matches ? cam : all);
  for (const kind of ['pointerdown', 'wheel', 'keydown']) addEventListener(kind, () => { revealed = true; }, { once: true, capture: true, passive: true });
  wake();
}

addEventListener('resize', size);
addEventListener('pagehide', remember);
night.addEventListener('change', wake);
start();
