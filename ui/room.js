'use strict';

// Step back: the page you're on shrinks into a room, and every tab of the space lies there, the last
// used closest. Type to find one, click to go in, flick a page up to close it, right-click it for its
// tab's menu, or quiet the old ones.
// lib/stepback.js has the pictures and does the closing; this file is the room and how it moves. The
// tape at the bottom (past.js) takes the room back in time: then it shows cards of pages from that moment.
//
// Everything follows springs, so any movement can be turned around halfway. A card's place is the
// middle of its picture and its width in the window; `a` says how far back we are: 0 on the page,
// 1 in the room, and in between while the fingers pinch.

const room = (() => {
  const root = $('room');
  const q = $('room-q');
  const box = $('room-box');
  const acts = $('room-acts');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const cards = new Map(); // tab id -> card
  const BASE = 360; // a card's own width; its picture is twice that
  const FAR = 0.64; // how much smaller each row is than the one before it
  const FOG = [1, 0.94, 0.72, 0.42]; // rows further back than this aren't drawn
  const KEYS = ['x', 'y', 'w', 'o', 'r'];
  const FIND = 'Find a tab, a site or a command';
  const CLOCK = '<circle cx="8" cy="8" r="5.75"/><path d="M8 4.75V8l2.25 1.5"/>';
  const X = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>';

  let up = false; // the room is on screen (also on the way in and out)
  let out = false; // …and where we're heading: back in the room, or into a page
  let opening = null;
  let frames = new Map(); // tab id -> where its page is in the window
  let order = []; // the cards, last used first
  let old = [];
  let undo = false; // "Put them back"
  let g = 0; // how far back we are, following `aim`
  let gv = 0;
  let pull = null; // held there by the fingers
  let walk = 0; // rows walked past
  let walkTo = 0;
  let mouse = { x: 0, y: 0, tx: 0, ty: 0 };
  let drag = null;
  let two = null; // what two fingers are doing (movement())
  let natural = true; // …and whether what's on screen goes with them (a setting of the Mac)
  let found = null; // { cards, list, at } while something is typed
  let chosen = null; // the card the arrow keys are on
  let finding = null; // what the search box finds for the typed text, on its way
  let shownCount = 0;
  let running = false;
  let last = 0;
  let bars = [];
  let field = null; // the address bar's place
  let slow = 0;

  // ---------------------------------------------------------------- the cards

  function build(id) {
    const c = { id, p: { x: 0, y: 0, w: 0, o: 0, r: 0 }, v: { x: 0, y: 0, w: 0, o: 0, r: 0 }, wait: 0, bw: BASE, bh: BASE * 0.6, picture: 0, ready: true, sharp: false };
    c.el = document.createElement('div');
    c.el.className = 'room-card';
    c.el.id = `room-card-${id}`;
    c.el.setAttribute('role', 'option');
    c.face = el('div', 'room-face');
    c.blank = el('div', 'room-blank');
    c.img = document.createElement('img');
    c.img.alt = '';
    c.img.hidden = true;
    c.name = el('div', 'room-name');
    c.shut = document.createElement('button');
    c.shut.className = 'room-shut';
    c.shut.tabIndex = -1;
    c.shut.setAttribute('aria-label', 'Close this tab');
    c.shut.innerHTML = X; // fixed markup
    c.face.append(c.blank, c.img);
    c.el.append(c.face, c.name, c.shut);
    c.face.addEventListener('dragstart', (e) => e.preventDefault());
    c.face.addEventListener('mousedown', (e) => e.preventDefault()); // the box keeps the keyboard
    c.face.addEventListener('pointerdown', (e) => grab(c, e));
    c.face.addEventListener('auxclick', (e) => e.button === 1 && shut(c));
    c.el.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      if (out && Number.isInteger(c.id)) api.tabMenu(c.id); // (a page from another time that isn't open has none)
    });
    c.shut.addEventListener('mousedown', (e) => e.preventDefault());
    c.shut.addEventListener('click', () => shut(c));
    c.el.addEventListener('mouseenter', () => over(c, true));
    c.el.addEventListener('mouseleave', () => over(c, false));
    $('room-cards').append(c.el);
    cards.set(id, c);
    return c;
  }

  const ago = (t) => {
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return 'now';
    if (m < 60) return `${m} min ago`;
    if (m < 24 * 60) return `${Math.round(m / 60)} h ago`;
    const d = Math.round(m / 1440);
    return d === 1 ? 'yesterday' : d < 14 ? `${d} days ago` : `${Math.round(d / 7)} weeks ago`;
  };

  function dress(c, info) {
    const same = c.info && ['title', 'host', 'icon', 'tint', 'audible', 'note'].every((k) => c.info[k] === info[k]) && ago(c.info.seen) === ago(info.seen) && JSON.stringify(c.info.group) === JSON.stringify(info.group);
    c.info = info;
    if (same) return;
    c.el.setAttribute('aria-label', [info.title, info.host].filter(Boolean).join(', '));
    const title = document.createElement('b');
    if (info.group) {
      const mark = document.createElement('i');
      mark.style.setProperty('--group', info.group.color);
      title.append(mark);
    }
    title.append(el('span', '', info.title));
    if (info.audible) title.insertAdjacentHTML('beforeend', SPEAKER); // fixed markup
    c.name.replaceChildren(title, el('small', '', [info.host, info.note ?? ago(info.seen)].filter(Boolean).join(' · ')));
    c.face.style.setProperty('--tint', info.tint || (info.group && info.group.color) || '');
    const icon = info.icon ? document.createElement('img') : el('div', 'letter', (info.host || info.title).slice(0, 1).toUpperCase());
    if (info.icon) icon.src = info.icon;
    c.blank.replaceChildren(icon, el('b', '', info.host || info.title));
  }

  function size(c, width, ratio) {
    c.bw = width;
    c.bh = Math.round(width * ratio);
    c.face.style.width = `${c.bw}px`;
    c.face.style.height = `${c.bh}px`;
    c.corner = null;
  }

  async function picture(c, src, width, ratio) {
    c.ready = false;
    size(c, width, ratio);
    c.img.src = src;
    await c.img.decode().catch(() => {});
    if (c.img.src !== src) return;
    c.img.hidden = !c.img.naturalWidth;
    c.blank.hidden = !c.img.hidden;
    c.ready = true;
    run();
  }

  function sync(list) {
    const ids = new Set(list.map((x) => x.id));
    for (const c of [...cards.values()]) if (!ids.has(c.id)) gone(c);
    for (const info of list) dress(cards.get(info.id) || spawn(info.id), info);
    const first = (c) => !past.on && frames.has(c.id);
    order = [...cards.values()].sort((a, b) => first(b) - first(a) || b.info.seen - a.info.seen);
  }

  // Pictures arrive after the room has opened; each once, as long as it's the same picture.
  async function fetchPictures() {
    const missing = order.filter((c) => c.info.picture && c.info.picture !== c.picture && !c.sharp);
    for (const c of missing) c.ready = false;
    for (let i = 0; i < missing.length; i += 12) {
      const part = missing.slice(i, i + 12);
      const got = await api.roomPictures(part.map((c) => c.id));
      for (const { id, at, image } of got) {
        const c = cards.get(id);
        if (!c || c.sharp) continue;
        c.picture = at;
        picture(c, image, BASE, c.info.ratio || shape());
      }
      for (const c of part) if (!got.some((x) => x.id === c.id)) c.ready = true;
    }
  }

  // ---------------------------------------------------------------- where everything belongs

  const page = () => frames.values().next().value || { x: 8, y: 78, width: innerWidth - 16, height: innerHeight - 86 };
  const shape = () => Math.max(0.35, Math.min(1.1, (innerHeight - 86) / Math.max(1, innerWidth - 16)));

  let plans = new Map(); // places by [how many, row at the front]; they only change with the window
  let planned = '';
  function places(n, k) {
    const W = innerWidth;
    const H = innerHeight;
    const A = shape();
    if (planned !== `${W} ${H}`) {
      plans = new Map();
      planned = `${W} ${H}`;
    }
    const key = `${n} ${k}`;
    if (plans.has(key)) return plans.get(key);
    const F = W < 560 ? 1 : W < 820 ? 2 : 3;
    const top = 148;
    const foot = H - 140;
    const spots = [];
    const row = (from, count, w, pitch, bottom, d, o) => {
      for (let j = 0; j < count; j++) {
        const c = j - (count - 1) / 2;
        spots[from + j] = { x: W / 2 + c * pitch, bottom, w, d, o, r: (-c * 13) / Math.max(1, count) };
      }
    };
    if (n - k * F <= F + 1 && !k) {
      const w = Math.min((W - 72) / (Math.max(1, n) * 1.1), ((foot - top - 60) * (n === 1 ? 0.8 : 0.72)) / A, W * 0.42);
      row(0, n, w, w * 1.1, top + (foot - top + w * A) / 2 - 16, 0, 1);
    } else {
      const gaps = [46, 34, 13, 8]; // under each row; the first two have names there
      const cols = (d, w) => (d ? Math.max(F, Math.floor((W - 24) / (w * 1.085))) : F);
      const wide = (W - 88) / (F * 1.105);
      let rows = 0;
      for (let i = k * F; i < n && rows < FOG.length; rows++) i += cols(rows, wide * FAR ** rows);
      const tall = [...Array(rows).keys()].reduce((s, d) => s + FAR ** d, 0) * A;
      const room4 = foot - top - gaps.slice(0, rows).reduce((s, x) => s + x, 0);
      const w0 = Math.min(wide, Math.max(120, room4 / tall));
      let bottom = foot - gaps[0] - Math.max(0, (room4 - w0 * tall) / 2.2);
      for (let i = k * F - F, j = 0; i >= 0; i -= F, j++) row(i, F, w0 * 1.75, w0 * 2, bottom + w0 * A * 1.6, -1 - j, 0); // walked past
      for (let i = k * F, d = 0; i < n; d++) {
        const w = w0 * FAR ** d;
        const count = Math.min(cols(d, w), n - i);
        row(i, count, w, w * (d ? 1.085 : 1.105), bottom, d, FOG[d] || 0);
        bottom -= w * A + (gaps[d + 1] || 5);
        i += count;
      }
    }
    plans.set(key, spots);
    return spots;
  }
  const lastRow = () => Math.max(0, Math.ceil((order.length - 8) / (innerWidth < 560 ? 1 : innerWidth < 820 ? 2 : 3)));

  // A card's place in the room. Between two rows it's between both places.
  function spotOf(list, i, at) {
    const k = Math.floor(at);
    const a = places(list.length, k)[i];
    const f = at - k;
    if (!f) return a;
    const b = places(list.length, k + 1)[i];
    const mix = (key) => a[key] + (b[key] - a[key]) * f;
    return { x: mix('x'), bottom: mix('bottom'), w: mix('w'), d: mix('d'), o: mix('o'), r: mix('r') };
  }

  function aims() {
    const map = new Map();
    const A = shape();
    const stand = (c, s, faded) => {
      const ratio = c.bh / c.bw;
      const w = ratio > A ? (s.w * A) / ratio : s.w; // a page of another shape stands on the same line
      map.set(c, { x: s.x, y: s.bottom - (w * ratio) / 2, w, o: faded ? s.o * 0.07 : s.o, r: s.r, d: s.d });
    };
    if (found) {
      found.cards.forEach((c, i) => stand(c, spotOf(found.cards, i, 0)));
      order.forEach((c, i) => map.has(c) || stand(c, spotOf(order, i, 0), true));
    } else order.forEach((c, i) => stand(c, spotOf(order, i, walk)));
    return map;
  }

  // On the page: its picture covers the page exactly, from the top.
  function homeOf(c, f) {
    const ratio = c.bh / c.bw;
    const w = Math.max(f.width, f.height / ratio);
    return { x: f.x + f.width / 2, y: f.y + (w * ratio) / 2, w, o: 1, r: 0, d: 0 };
  }

  // ---------------------------------------------------------------- moving

  function run() {
    if (running || !up) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }

  function frame(t) {
    if (!up) return void (running = false);
    const real = Math.min(0.05, Math.max(0.001, (t - last) / 1000));
    last = t;
    const steps = Math.max(1, Math.round(real / 0.006));
    const dt = real / steps;
    const a = pull ?? (out ? 1 : 0);
    let still = pull === null;

    if (Math.abs(walkTo - walk) > 0.001) {
      walk += (walkTo - walk) * (1 - Math.exp(-real * 16));
      still = false;
    } else walk = walkTo;
    mouse.x += (mouse.tx - mouse.x) * (1 - Math.exp(-real * 5));
    mouse.y += (mouse.ty - mouse.y) * (1 - Math.exp(-real * 5));
    if (Math.abs(mouse.tx - mouse.x) + Math.abs(mouse.ty - mouse.y) > 0.004) still = false;

    const spots = aims();
    for (let i = 0; i < steps; i++) {
      gv += ((a - g) * (calm.matches ? 900 : 190) - gv * (calm.matches ? 60 : 25)) * dt;
      g += gv * dt;
    }
    if (Math.abs(a - g) > 0.0015 || Math.abs(gv) > 0.01) still = false;
    else [g, gv] = [a, 0];

    for (const c of order) {
      const spot = spots.get(c);
      const f = past.on ? null : frames.get(c.id);
      const rest = f ? homeOf(c, f) : { x: innerWidth / 2 + (spot.x - innerWidth / 2) * 0.72, y: spot.y - 40, w: spot.w * 0.6, o: 0, r: 0 };
      c.at = spot;
      if (c.wait > 0 || !c.ready) {
        c.wait -= real;
        still = false;
        if (c.building) { // its blocks are on their way to where it will stand
          Object.assign(c.p, { x: spot.x, y: spot.y, w: spot.w, o: spot.o, r: 0 });
          for (const k of KEYS) c.v[k] = 0;
        }
        continue;
      }
      c.building = false;
      const held = holds(c);
      const home = f && !out && pull === null;
      const [stiff, damp] = calm.matches ? [900, 60] : home ? [230, 29] : c.leaving ? [40, 12] : [165, 22];
      for (const k of KEYS) {
        let to = rest[k] + (spot[k] - rest[k]) * a;
        if (k === 'o' && !f) to = a > 0.04 ? spot.o : 0;
        if (k === 'w' && c === hovered && out && !found && spot.d > 1.5) to *= 1.55; // far away: come closer to be seen
        else if (k === 'w' && c === hovered && out) to *= 1.035;
        if (held || c.leaving) {
          if (k === 'x' || k === 'y') {
            if (held) continue;
            to = c.p[k];
          }
          if (k === 'w') to = spot.w * 1.06;
          if (k === 'r' && held) to = drag ? Math.max(-14, Math.min(14, drag.vx * 9)) : 0;
        }
        for (let i = 0; i < steps; i++) {
          c.v[k] += ((to - c.p[k]) * stiff - c.v[k] * damp) * dt;
          c.p[k] += c.v[k] * dt;
        }
        const tiny = k === 'o' ? 0.003 : 0.08;
        if (Math.abs(to - c.p[k]) < tiny && Math.abs(c.v[k]) < tiny * 12) [c.p[k], c.v[k]] = [to, 0];
        else still = false;
      }
    }
    if (out && g > 0.5 && past.step(real)) still = false;
    draw(aims());
    if (bits(real)) still = false;
    if (drag || (two && two.c)) still = false;
    if (still && !out) land();
    if (still) running = false;
    else requestAnimationFrame(frame);
  }

  function draw(spots) {
    const c01 = Math.max(0, Math.min(1, g));
    const swing = calm.matches ? 0 : c01;
    for (const c of order) {
      const { p } = c;
      const seen = p.o > 0.012 && c.ready && c.wait <= 0;
      if (c.seen !== seen) c.el.style.visibility = (c.seen = seen) ? 'visible' : 'hidden';
      if (!seen) continue;
      const d = spots.get(c).d;
      const near = Math.max(0.25, FAR ** Math.max(0, d));
      const x = p.x - mouse.x * 13 * near * swing;
      const y = p.y - mouse.y * 7 * near * swing;
      const s = p.w / c.bw;
      const h = p.w * (c.bh / c.bw);
      const left = x - p.w / 2;
      const top = y - h / 2;
      const turn = Math.abs(p.r) > 0.05 ? ` translate(${c.bw / 2}px, ${c.bh / 2}px) perspective(${Math.round(1500 / s)}px) rotateY(${p.r.toFixed(2)}deg) translate(${-c.bw / 2}px, ${-c.bh / 2}px)` : '';
      c.face.style.transform = `translate3d(${left.toFixed(2)}px, ${top.toFixed(2)}px, 0) scale(${s.toFixed(5)})${turn}`;
      c.face.style.opacity = Math.min(1, p.o).toFixed(3);
      const z = c === (drag && drag.c) || holds(c) || c.leaving ? 200 : c === hovered ? 160 : found ? (found.cards.includes(c) ? 150 : 50) : !past.on && frames.has(c.id) && !(out && g > 0.98) ? 140 : 100 - Math.round(d * 10);
      if (c.z !== z) c.el.style.zIndex = c.z = z;
      // corners and the hairline keep their size in the window (repainted only when it shows)
      const corner = Math.round((10 / Math.max(0.12, s)) / 2) * 2;
      if (c.corner !== corner) {
        c.corner = corner;
        c.face.style.borderRadius = `${corner}px`;
        c.face.style.setProperty('--hair', `${(corner / 10).toFixed(1)}px`);
      }
      clip(c, s);
      const far = d > 0.5;
      if (c.far !== far) c.el.classList.toggle('far', (c.far = far));
      const named = c === hovered || c === chosen || (found && found.cards.includes(c)) ? 1 : d > 1.4 ? 0 : 1;
      const shade = named * Math.max(0, Math.min(1, c01 * 2.4 - 1.4)) * Math.min(1, p.o * (found && !found.cards.includes(c) ? 0 : 1));
      if (c.shade !== shade) c.name.style.opacity = c.shade = shade;
      if (shade > 0.01) {
        c.name.style.transform = `translate3d(${left.toFixed(2)}px, ${(top + h + (far ? 5 : 8)).toFixed(2)}px, 0)`;
        const wide = Math.round(Math.max(c === hovered ? 170 : 0, p.w));
        if (Math.abs((c.wide || 0) - wide) > 3) c.name.style.width = `${(c.wide = wide)}px`;
      }
      if (c === hovered) c.shut.style.transform = `translate3d(${(left + p.w - 15).toFixed(2)}px, ${(top - 11).toFixed(2)}px, 0)`;
    }
    for (const b of bars) b.style.opacity = Math.max(0, 1 - c01 * 1.7).toFixed(3);
    $('room-light').style.opacity = c01.toFixed(3);
    const foot = Math.max(0, c01 * 2 - 1);
    $('room-foot').style.opacity = $('room-tape').style.opacity = foot.toFixed(3);
    $('room-foot').style.transform = `translateY(${((1 - foot) * 14).toFixed(1)}px)`;
    $('room-tape').style.transform = `translateY(${((1 - foot) * 34).toFixed(1)}px)`;
    // the address bar grows into the room's box
    const wide = Math.min(620, innerWidth - 80);
    const big = { x: (innerWidth - wide) / 2, y: Math.max(56, Math.min(84, innerHeight * 0.09)), w: wide, h: 54 };
    const mix = (from, to) => from + (to - from) * g;
    Object.assign(box.style, {
      transform: `translate3d(${mix(field.x, big.x).toFixed(1)}px, ${mix(field.y, big.y).toFixed(1)}px, 0)`,
      width: `${mix(field.w, big.w).toFixed(1)}px`, height: `${mix(field.h, big.h).toFixed(1)}px`,
      borderRadius: `${mix(8, 13).toFixed(1)}px`, fontSize: `${mix(13, 19).toFixed(2)}px`, opacity: field.none ? c01 : 1,
    });
    Object.assign(acts.style, { left: `${big.x - 60}px`, width: `${big.w + 120}px`, top: `${big.y + big.h + 12}px` });
  }

  // A picture of another shape than the page it becomes: what sticks out below goes as it lands.
  function clip(c, s) {
    const f = past.on ? null : frames.get(c.id);
    const over = f && !out ? Math.max(0, 1 - g) : 0;
    const extra = over ? Math.max(0, c.bh * s - f.height) : 0;
    const side = over ? Math.max(0, c.bw * s - f.width) / 2 : 0;
    const cut = extra > 1 || side > 1 ? `inset(0 ${((side * over) / s).toFixed(1)}px ${((extra * over) / s).toFixed(1)}px round ${c.corner}px)` : '';
    if (c.cut !== cut) c.face.style.clipPath = c.cut = cut;
  }

  // ---------------------------------------------------------------- in and out

  async function open() {
    if (opening || up) return opening;
    opening = (async () => {
      const began = performance.now();
      hideTabPreview();
      const data = await api.roomOpen();
      if (!data) return false;
      for (const close of [closePalette, closeSitePopup, closeSuggest]) close();
      for (const id of ['dlpanel', 'laterpopup', 'bmpopup']) $(id).hidden = true;
      frames = new Map(data.frames.map((f) => [f.id, f]));
      const r = $('omnibox').getBoundingClientRect();
      const bare = document.body.classList.contains('bare');
      field = bare ? { x: innerWidth / 2 - 240, y: -40, w: 480, h: 30, none: true } : { x: r.left, y: r.top, w: r.width, h: r.height };
      sync(data.cards);
      take(data);
      natural = data.natural;
      walk = walkTo = 0;
      two = null;
      found = chosen = hovered = null;
      past.open(theRoom);
      brought = 0;
      q.value = '';
      acts.replaceChildren();
      const sharp = [];
      for (const c of order) {
        const f = data.frames.find((x) => x.id === c.id);
        const was = c.sharp;
        c.sharp = !!f;
        for (const k of KEYS) c.v[k] = 0;
        c.leaving = false;
        if (f) {
          c.wait = 0;
          c.own = f.image ? { src: f.image, w: f.width, ratio: f.height / f.width } : null;
          c.stretch = 0;
          sharp.push(f.image ? picture(c, f.image, f.width, f.height / f.width) : size(c, f.width, f.height / f.width));
          Object.assign(c.p, { x: f.x + f.width / 2, y: f.y + f.height / 2, w: f.width, o: 1, r: 0 });
        } else {
          if (was) c.picture = 0; // it was sharp the last time: back to its small picture
          if (!c.info.picture) {
            c.img.hidden = true;
            c.blank.hidden = false;
            size(c, BASE, shape());
          }
          c.p.o = 0;
        }
      }
      await Promise.all(sharp);
      for (const c of order) c.picture = c.sharp ? 0 : c.picture;
      const spots = aims();
      order.forEach((c, i) => {
        if (c.sharp) return;
        const s = spots.get(c);
        Object.assign(c.p, { x: innerWidth / 2 + (s.x - innerWidth / 2) * 0.72, y: s.y - 40, w: s.w * 0.6, r: 0 });
        c.wait = calm.matches ? 0 : 0.03 + Math.min(i, 26) * 0.012;
      });
      bars = [...document.body.children].filter((e) => !/^(SCRIPT)$/.test(e.tagName) && !['room', 'room-floor', 'dialog', 'screenpicker', 'devicepicker', 'spacepill', 'palette', 'backdrop'].includes(e.id));
      up = true;
      g = gv = 0;
      root.hidden = $('room-floor').hidden = false;
      slow = performance.now() - began;
      setOverlay();
      fetchPictures();
      return true;
    })();
    const ok = await opening;
    opening = null;
    return ok;
  }

  async function back() {
    if (!(await open()) && !up) return;
    out = true;
    pull = null;
    root.classList.add('out');
    q.placeholder = FIND;
    q.focus({ preventScroll: true });
    run();
  }

  // Into a page: the one we came from, or another.
  function enter(c) {
    if (!up) return;
    if (past.on) {
      if (c && c.info.stretch) return bringBack([c.info.stretch], c);
      past.reset();
      theRoom.now();
    }
    if (c && !frames.has(c.id)) {
      const [first, ...rest] = [...frames.entries()];
      frames = new Map([[c.id, { ...page(), id: c.id }], ...rest.filter(() => first)]);
      api.selectTab(c.id);
    }
    out = false;
    pull = null;
    hovered = null;
    root.classList.remove('out');
    q.value = '';
    q.placeholder = '';
    q.blur();
    search();
    run();
  }

  let landing = false;
  async function land() {
    if (landing) return;
    landing = true;
    const id = frames.keys().next().value;
    await api.roomPainted(id); // a tab that slept shows its picture until its page is there
    landing = false;
    if (out || pull !== null || !up) return;
    up = false;
    setOverlay(true);
    api.focusPage();
    past.reset();
    setTimeout(() => {
      if (up) return;
      root.hidden = $('room-floor').hidden = true;
      for (const b of bars) b.style.opacity = '';
      sweep();
    }, 70); // the page is on top by then
  }

  const toggle = () => (up && out ? enter() : back());

  // Drawn once, unseen, a moment after the window opened: the graphics chip prepares each kind of shape
  // the first time it draws it, which would hold up the first step back for up to a second. The page
  // lies on top of this one, and only the part under it is drawn.
  let warm = false;
  async function warmUp() {
    if (warm || up || opening || document.hidden) return;
    const data = await api.roomNow().catch(() => null);
    const f = data && data.frames[0];
    if (!f || up || opening || document.body.classList.contains('app')) return;
    warm = true;
    sync(data.cards);
    for (const c of order) c.info.picture || size(c, BASE, shape());
    await fetchPictures();
    const stop = () => up || opening;
    if (stop()) return;
    root.style.clipPath = `inset(${f.y + 2}px ${innerWidth - f.x - f.width + 2}px ${innerHeight - f.y - f.height + 2}px ${f.x + 2}px)`;
    root.style.opacity = '0.01';
    root.inert = true;
    root.hidden = false;
    field = { x: 0, y: 0, w: 480, h: 30 };
    const spots = aims();
    for (let i = 0; i < 24 && !stop(); i++) {
      g = i / 23;
      for (const c of order) {
        const s = spots.get(c);
        Object.assign(c.p, { x: s.x, y: s.y, w: s.w * (1 + (1 - g)), o: Math.max(0.02, s.o * g), r: s.r * g });
        c.wait = 0;
      }
      draw(spots);
      await new Promise((r) => requestAnimationFrame(r));
    }
    root.style.clipPath = root.style.opacity = '';
    root.inert = false;
    if (stop()) return;
    g = 0;
    root.hidden = true;
  }
  const idle = () => requestIdleCallback(warmUp, { timeout: 4000 });
  setTimeout(idle, 5000);

  // ---------------------------------------------------------------- fingers and keys

  let hovered = null;
  function over(c, on) {
    if (on) hovered = c;
    else if (hovered === c) hovered = null;
    c.el.classList.toggle('over', on);
    run();
  }

  function grab(c, e) {
    if (!out || e.button) return;
    drag = { c, x: e.clientX, y: e.clientY, px: c.p.x, py: c.p.y, moved: false, vx: 0, vy: 0, last: [e.clientX, e.clientY, performance.now()] };
  }

  addEventListener('pointermove', (e) => {
    if (!up) return;
    mouse.tx = (e.clientX / innerWidth) * 2 - 1;
    mouse.ty = (e.clientY / innerHeight) * 2 - 1;
    run();
    if (!drag) return;
    const dx = e.clientX - drag.x;
    const dy = e.clientY - drag.y;
    if (Math.hypot(dx, dy) > 6) drag.moved = true;
    if (!drag.moved) return;
    const t = performance.now();
    const ms = Math.max(1, t - drag.last[2]);
    const mix = Math.min(1, ms / 24); // (over a few events: one alone says little)
    drag.vx += ((e.clientX - drag.last[0]) / ms - drag.vx) * mix;
    drag.vy += ((e.clientY - drag.last[1]) / ms - drag.vy) * mix;
    drag.last = [e.clientX, e.clientY, t];
    drag.c.p.x = drag.px + dx;
    drag.c.p.y = drag.py + dy;
  });
  addEventListener('pointerup', (e) => {
    if (!drag) return;
    const d = drag;
    drag = null;
    if (!d.moved) return enter(d.c);
    if (performance.now() - d.last[2] > 80) d.vx = d.vy = 0; // it was held still before it was let go
    d.c.v.x = d.vx * 700;
    d.c.v.y = d.vy * 700;
    if (flicked(e.clientY - d.y, d.vy)) shut(d.c);
    run();
  });
  addEventListener('pointercancel', () => (drag = null));
  $('room-cards').addEventListener('mousedown', (e) => e.preventDefault());
  root.addEventListener('click', (e) => out && ['room', 'room-cards', 'room-light', 'room-foot'].includes(e.target.id) && enter());

  const holds = (c) => (drag ? drag.c === c && drag.moved : !!two && two.c === c);
  const flicked = (dy, vy) => !past.on && (dy < -100 || (dy < -30 && vy < -0.55)); // far enough up, or fast enough

  // Two fingers: one movement does one thing, and how it starts decides which. Sideways is time, up and
  // down walks through the rows; and while everything is in view, the page under the pointer goes with
  // the fingers: up closes it. The trackpad goes on for a while after the fingers have left; a closed
  // page's movement is over for good, so that the next page doesn't go too.
  let fingersOff = null;
  function movement(e) {
    const now = performance.now();
    const size = Math.hypot(e.deltaX, e.deltaY);
    clearTimeout(fingersOff);
    fingersOff = setTimeout(() => {
      two = null;
      run();
    }, 140);
    // a new push while the last one still glides: it had died down, and is strong again
    if (two && two.way === 'over' && two.low < two.peak * 0.3 && size > two.low * 2 + 6) two = null;
    two ||= { way: '', x: 0, y: 0, c: null, dy: 0, vy: 0, at: now, low: Infinity, peak: 0 };
    two.peak = Math.max(two.peak, size);
    two.low = Math.min(two.low, size);
    if (two.way) return two.way;
    two.x += e.deltaX;
    two.y += e.deltaY;
    if (e.target.id === 'room-tape') return (two.way = 'time');
    if (Math.hypot(two.x, two.y) < 4) return '';
    if (Math.abs(two.x) > Math.abs(two.y) * 1.2) return (two.way = 'time');
    const el = !past.on && (found || !lastRow()) && Number.isInteger(e.deltaY) && e.target.closest('.room-card'); // (a mouse's wheel turns in fractions)
    two.c = (el && order.find((c) => c.el === el && !c.leaving)) || null;
    return (two.way = two.c ? 'page' : 'rows');
  }

  function carry(c, by) {
    if (cards.get(c.id) !== c || c.leaving) return;
    const now = performance.now();
    const dy = natural ? -by : by; // up is less
    two.vy += (dy / Math.max(8, now - two.at) - two.vy) * 0.5;
    two.at = now;
    two.dy += dy;
    c.p.y += two.dy > 0 ? dy * 0.25 : dy; // down is nowhere to go: it gives a little
    if (flicked(two.dy, two.vy)) {
      c.v.y = Math.min(-1, two.vy) * 700;
      Object.assign(two, { way: 'over', c: null });
      shut(c);
    }
    run();
  }

  let rest = null;
  root.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (out && (e.metaKey || (e.ctrlKey && e.target.id === 'room-tape'))) return past.stretchTape(e.deltaY, e.clientX);
    if (e.ctrlKey) return pinch(e.deltaY);
    if (!out) return;
    const way = movement(e);
    if (way === 'time') return past.swipe(Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY);
    if (way === 'page') return carry(two.c, e.deltaY);
    if (way !== 'rows' || found) return;
    const by = e.deltaY;
    const max = lastRow();
    walkTo = Math.max(-0.12, Math.min(max + 0.12, walkTo + by / 190));
    clearTimeout(rest);
    rest = setTimeout(() => {
      walkTo = Math.max(0, Math.min(max, Math.round(walkTo)));
      run();
    }, 140);
    run();
  }, { passive: false });

  let pinched = 0;
  let pinchEnd = null;
  async function pinch(by) {
    if (!up && !opening) {
      if (by <= 0) return; // apart: nothing to go into
      pinched = 0;
    }
    if (up && pull === null) pinched = g;
    pinched = Math.max(0, Math.min(1.06, pinched + by * 0.013));
    clearTimeout(pinchEnd);
    pinchEnd = setTimeout(async () => {
      if (opening) await opening;
      if (!up) return;
      const far = pinched > (out ? 0.75 : 0.3);
      pull = null;
      if (far) back();
      else enter(hovered && out ? hovered : null);
    }, 130);
    if (!up && !(await open())) return;
    if (!up) return;
    pull = pinched;
    run();
  }

  function keys(e) {
    if (!up) return;
    if (e.key === 'Escape') {
      if (q.value) {
        q.value = '';
        search();
      } else if (past.on) past.home();
      else enter();
    } else if (!out) return;
    else if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) past.hop(e.key === 'ArrowLeft' ? -1 : 1, e.shiftKey);
    else if (e.key === 'Enter') pick();
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || (e.key === 'Tab' && !e.metaKey && !e.ctrlKey)) step(e.key === 'ArrowUp' || e.shiftKey ? -1 : 1, true);
    else if (!q.value && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) step(e.key === 'ArrowLeft' ? -1 : 1);
    else if (!q.value && (e.key === 'Backspace' || e.key === 'Delete') && chosen) shut(chosen);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  q.addEventListener('keydown', keys);
  q.addEventListener('input', () => search());
  q.addEventListener('blur', () => out && setTimeout(() => out && $('dialog').hidden && document.hasFocus() && q.focus({ preventScroll: true }), 0));

  function step(by, rows) {
    if (found) {
      found.at = (found.at + by + found.list.length) % found.list.length;
      return mark();
    }
    const i = chosen ? order.indexOf(chosen) : -1;
    if (i < 0) chosen = order[Math.min(1, order.length - 1)];
    else if (!rows) chosen = order[Math.max(0, Math.min(order.length - 1, i + by))];
    else {
      // up and down: the nearest card of the next row
      const here = chosen.at;
      const far = order.filter((c) => (by < 0 ? c.at.d > here.d + 0.5 : c.at.d < here.d - 0.5) && c.at.d >= 0 && c.at.o > 0);
      const d = by < 0 ? Math.min(...far.map((c) => c.at.d)) : Math.max(...far.map((c) => c.at.d));
      const near = far.filter((c) => Math.abs(c.at.d - d) < 0.5).sort((a, b) => Math.abs(a.at.x - here.x) - Math.abs(b.at.x - here.x))[0];
      if (near) chosen = near;
    }
    if (chosen.at && (chosen.at.d > 1.5 || chosen.at.d < 0)) walkTo = Math.max(0, Math.min(lastRow(), Math.round(walkTo) + Math.sign(chosen.at.d)));
    mark();
  }

  // ---------------------------------------------------------------- typing

  // The cards that fit, and what the search box (lib/search.js) finds besides them
  async function search() {
    const text = q.value.trim();
    past.look(text);
    if (!text) {
      finding = found = null;
      acts.replaceChildren();
      return mark();
    }
    const mine = (finding = api.boxFind(text, { first: 'best' }));
    const others = (await mine).rows;
    if (mine !== finding) return;
    const low = text.toLowerCase();
    const here = order
      .map((c) => ({ c, score: Math.max(matchScore(c.info.title, low), matchScore(c.info.host, low) * 0.95, c.info.group ? matchScore(c.info.group.name, low) * 0.7 : 0) }))
      .filter((x) => x.score > (low.length < 3 ? 40 : 14))
      .sort((a, b) => b.score - a.score || b.c.info.seen - a.c.info.seen);
    const chips = [];
    const when = past.timeOf(text);
    if (when) chips.push({ kind: 'time', id: String(when), title: `Go back to ${past.label(when)}`, score: 100 });
    const most = { go: 1, command: 2, settings: 1, page: 3, later: 1, note: 1, tab: 2, answer: 0, task: 0 };
    const urls = new Set(order.map((c) => c.info.url));
    const listed = (it) => (it.kind === 'tab' && cards.has(it.id)) || (it.kind === 'page' && urls.has(it.url)) || (it.url && chips.some((x) => x.title === it.title));
    const full = (it) => chips.length >= (it.kind === 'go' || chips.some((x) => x.kind === 'go') ? 5 : 4); // there's always a place for your words
    for (const it of others) if (!full(it) && !listed(it) && (most[it.kind] = (most[it.kind] ?? 1) - 1) >= 0) chips.push(it);
    const list = [...here.slice(0, 11).map(({ c }) => ({ card: c })), ...chips.map((it) => ({ it }))];
    // what Enter does: go to a tab that fits, or run a command that fits better; else the address or the search
    const tab = here[0] ? here[0].score : 0;
    const first = chips.findIndex((x) => x.kind !== 'go');
    const fits = first < 0 ? 0 : chips[first].score || 0;
    const web = chips.findIndex((x) => x.kind === 'go');
    const chip = web >= 0 && chips[web].address && tab < 90 ? web : fits >= 60 && fits > tab + 8 ? first : tab >= 40 ? -1 : web;
    const best = chip < 0 ? 0 : here.slice(0, 11).length + chip;
    found = { cards: here.map((x) => x.c), list, at: best };
    acts.replaceChildren(...chips.map((it, i) => {
      const b = document.createElement('button');
      b.className = 'room-act';
      b.tabIndex = -1;
      b.style.animationDelay = `${i * 22}ms`;
      if (it.icon) {
        const img = document.createElement('img');
        img.src = it.icon;
        img.alt = '';
        b.append(img);
      } else b.innerHTML = it.kind === 'time' ? `<svg class="ico" viewBox="0 0 16 16" aria-hidden="true">${CLOCK}</svg>` : boxIcon(it.kind === 'go' && !it.address ? 'search' : it.kind); // fixed markup
      b.append(el('span', '', it.kind === 'go' ? (it.address ? `Go to ${it.title}` : `${it.sub} for “${it.title}”`) : it.title));
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => pick({ it }));
      return b;
    }));
    mark();
  }

  function mark() {
    const now = found ? found.list[found.at] : chosen && { card: chosen };
    for (const c of order) c.el.classList.toggle('sel', !!now && now.card === c);
    const from = found ? found.list.findIndex((x) => x.it) : 0;
    [...acts.children].forEach((b, i) => b.classList.toggle('sel', !!found && found.at === from + i));
    if (now && now.card) q.setAttribute('aria-activedescendant', now.card.el.id);
    else q.removeAttribute('aria-activedescendant');
    run();
  }

  async function pick(what) {
    if (!what && finding) await finding; // Enter right after the last letter waits for what it finds
    what ||= found ? found.list[found.at] : chosen && { card: chosen };
    if (!what) return enter();
    if (what.card) return enter(what.card);
    const { kind, id } = what.it;
    if (kind === 'time') {
      q.value = '';
      search();
      return past.go(Number(id));
    }
    api.boxRun({ kind, id }, 'tab');
    if (!['go', 'page', 'later'].includes(kind)) enter(); // (those open a tab, and we go into it)
  }

  // ---------------------------------------------------------------- closing

  // The page may want to keep you ("Leave site?"), so a card only falls apart once its tab is gone.
  function shut(c) {
    if (c.leaving || past.on) return;
    c.leaving = true;
    api.closeTab(c.id);
    setTimeout(() => {
      c.leaving = false;
      run();
    }, 700);
    run();
  }

  function gone(c) {
    cards.delete(c.id);
    if (hovered === c) hovered = null;
    if (chosen === c) chosen = null;
    if (drag && drag.c === c) drag = null;
    if (two && two.c === c) Object.assign(two, { way: 'over', c: null });
    for (const b of blocks) if (b.to === c) fall(b);
    if (found) {
      found.cards = found.cards.filter((x) => x !== c);
      found.list = found.list.filter((x) => x.card !== c);
      found.at = Math.min(found.at, Math.max(0, found.list.length - 1));
    }
    const seen = up && out && c.seen && c.p.o > 0.05 && !calm.matches;
    if (seen && (!past.on || (hurry < 900 && blocks.length < 420))) crumble(c);
    else {
      if (seen) return swallow(c);
      count();
    }
    c.el.remove();
  }

  let fromDot = 0;
  function spawn(id) {
    const c = build(id);
    size(c, BASE, shape());
    if (!up) return c;
    const [x, y] = dotAt();
    Object.assign(c.p, fromDot > performance.now() ? { x, y, w: 6, o: 0, r: 0 } : { x: innerWidth / 2, y: innerHeight * 0.6, w: innerWidth * 0.12, o: 0, r: 0 });
    c.wait = fromDot > performance.now() ? Math.random() * 0.25 : 0;
    c.fresh = past.on;
    return c;
  }

  // ---- blocks: a closed page falls apart, and the full stop swallows it
  const fx = $('room-fx');
  let ctx = null;
  let blocks = [];
  let gulp = 0;
  const dotAt = () => {
    const r = $('room-dot').getBoundingClientRect();
    return [r.x + r.width / 2, r.y + r.height / 2];
  };
  function canvas() {
    const px = Math.min(2, devicePixelRatio);
    fx.width = innerWidth * px;
    fx.height = innerHeight * px;
    fx.hidden = false;
    ctx = fx.getContext('2d');
    ctx.setTransform(px, 0, 0, px, 0, 0);
  }
  function crumble(c) {
    if (fx.hidden) canvas();
    const many = blocks.length > 700;
    const [nx, ny] = many ? [7, 4] : c.p.w > 160 ? [14, 8] : [9, 5];
    const cv = new OffscreenCanvas(nx, ny);
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.fillStyle = getComputedStyle(c.blank).backgroundColor || '#333';
    cx.fillRect(0, 0, nx, ny);
    if (!c.img.hidden) cx.drawImage(c.img, 0, 0, nx, ny);
    const px = cx.getImageData(0, 0, nx, ny).data;
    const w = c.p.w / nx;
    const h = (c.p.w * (c.bh / c.bw)) / ny;
    const x0 = c.p.x - c.p.w / 2;
    const y0 = c.p.y - (h * ny) / 2;
    for (let y = 0; y < ny; y++) {
      for (let x = 0; x < nx; x++) {
        const i = (y * nx + x) * 4;
        const lift = dark.matches && px[i] + px[i + 1] + px[i + 2] < 90 ? 34 : 0; // black on black would be gone at once
        blocks.push({
          x: x0 + (x + 0.5) * w, y: y0 + (y + 0.5) * h, w, h, k: 1, a: 0, va: (Math.random() - 0.5) * 9, age: -Math.random() * 0.12,
          vx: c.v.x * 0.35 + (x - nx / 2 + 0.5) * w * 0.7 + (Math.random() - 0.5) * 90, vy: c.v.y * 0.35 + (y - ny * 0.6) * h * 0.8 - 60 * Math.random(),
          c: `rgb(${Math.min(255, px[i] + lift)}, ${Math.min(255, px[i + 1] + lift * 0.9)}, ${Math.min(255, px[i + 2] + lift * 1.25)})`, last: x === nx - 1 && y === ny - 1,
        });
      }
    }
  }
  // The other way around: a page that was closed comes out of the full stop, block by block.
  function assemble(c, spot) {
    if (fx.hidden) canvas();
    const [nx, ny] = spot.w > 200 ? [14, 8] : [9, 5];
    const cv = new OffscreenCanvas(nx, ny);
    const cx = cv.getContext('2d', { willReadFrequently: true });
    cx.fillStyle = getComputedStyle(c.blank).backgroundColor || '#333';
    cx.fillRect(0, 0, nx, ny);
    if (!c.img.hidden && c.img.naturalWidth) cx.drawImage(c.img, 0, 0, nx, ny);
    const px = cx.getImageData(0, 0, nx, ny).data;
    const [dx, dy] = dotAt();
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const i = (y * nx + x) * 4;
      blocks.push({ to: c, u: (x + 0.5) / nx - 0.5, v: (y + 0.5) / ny - 0.5, nx, ny, x: dx, y: dy, age: -Math.random() * 0.16 - Math.hypot(x / nx - 0.5, y / ny - 0.5) * 0.08, bend: (Math.random() - 0.5) * 220, a: (Math.random() - 0.5) * 5, c: `rgb(${px[i]}, ${px[i + 1]}, ${px[i + 2]})` });
    }
    c.wait = BUILD;
    c.building = true;
  }
  const BUILD = 0.56;
  // …and when that time is left before the page is done, its blocks go back where they came from.
  function fall(b) {
    Object.assign(b, { to: null, w: b.w || 0, h: b.h || 0, k: 1, vx: 0, vy: 0, va: (Math.random() - 0.5) * 9, age: 0.2 + Math.random() * 0.1, last: false });
  }
  // Too many at once for blocks: a page just shrinks into the full stop.
  function swallow(c) {
    const [x, y] = dotAt();
    c.name.remove();
    c.shut.remove();
    c.el.style.zIndex = 90;
    const a = c.face.animate([{ transform: c.face.style.transform, opacity: c.face.style.opacity }, { transform: `translate3d(${x}px, ${y}px, 0) scale(0.01)`, opacity: 0.2 }], { duration: 300, easing: 'cubic-bezier(.45, 0, .85, .45)', fill: 'forwards' });
    a.onfinish = () => c.el.remove();
    count();
  }

  function sweep() {
    blocks = [];
    gulp = 0;
    if (fx.hidden) return;
    fx.hidden = true;
    fx.width = fx.height = 1; // (a window-sized canvas is 14 MB)
    $('room-dot').style.transform = '';
    count();
  }
  function bits(dt) {
    if (!blocks.length && gulp < 0.01) return void sweep();
    const [dx, dy] = dotAt();
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    blocks = blocks.filter((b) => {
      b.age += dt;
      if (b.to) {
        const k = Math.max(0, Math.min(1, b.age / 0.4));
        if (!b.to.building || (k === 1 && b.to.wait <= 0)) return false;
        const e = 1 - (1 - k) ** 3;
        const { p } = b.to;
        const [tw, th] = [p.w, p.w * (b.to.bh / b.to.bw)];
        const [tx, ty] = [p.x + b.u * tw, p.y + b.v * th];
        const arc = Math.sin(k * Math.PI) * b.bend * (1 - e * 0.5);
        const size = 0.12 + 0.88 * e;
        Object.assign(b, { x: dx + (tx - dx) * e + arc, y: dy + (ty - dy) * e - Math.abs(arc) * 0.35, w: (tw / b.nx) * size, h: (th / b.ny) * size });
        ctx.save();
        ctx.globalAlpha = Math.min(1, k * 5) * Math.min(1, p.o);
        ctx.translate(b.x, b.y);
        ctx.rotate(b.a * (1 - e));
        ctx.fillStyle = b.c;
        ctx.fillRect(-b.w / 2 - 0.3, -b.h / 2 - 0.3, b.w + 0.6, b.h + 0.6);
        ctx.restore();
        return true;
      }
      if (b.age > 0) {
        const t = Math.max(0, b.age - 0.2);
        const ex = dx - b.x;
        const ey = dy - b.y;
        const d = Math.hypot(ex, ey) || 1;
        if (t > 0) {
          const f = 1500 + t * 9500;
          b.vx = (b.vx + (ex / d) * f * dt) * (1 - 3.2 * dt);
          b.vy = (b.vy + (ey / d) * f * dt) * (1 - 3.2 * dt);
        }
        b.x += b.vx * dt;
        b.y += b.vy * dt;
        b.a += b.va * dt;
        if (t > 0.05 && (d < 26 || t > 1.3)) {
          gulp = Math.min(1.6, gulp + 0.05);
          if (b.last) count(true);
          return false;
        }
        b.k = Math.min(1, 0.25 + d / 420);
      }
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.a);
      const [w, h] = [b.w * b.k, b.h * b.k];
      ctx.fillStyle = b.c;
      ctx.fillRect(-w / 2, -h / 2, w, h);
      ctx.fillStyle = 'rgba(255, 255, 255, .16)';
      ctx.fillRect(-w / 2, -h / 2, w, Math.max(1, h * 0.12));
      ctx.restore();
      return true;
    });
    gulp *= 1 - 7 * dt;
    $('room-dot').style.transform = `scale(${(1 + gulp).toFixed(3)}) rotate(${(gulp * 45).toFixed(1)}deg)`;
    return true;
  }
  function count(one = false) {
    if (past.on) return;
    shownCount = one ? Math.max(shownCount - 1, cards.size) : cards.size;
    $('room-n').textContent = shownCount;
  }

  // ---------------------------------------------------------------- Quiet

  const quietButton = $('room-quiet');
  function take(data) {
    old = data.old;
    $('room-up').textContent = lastRow() ? 'Drag up' : 'Flick up'; // (two fingers walk through the rows then)
    undo = data.canPutBack && !old.length;
    if (past.on) return;
    quietButton.hidden = !old.length && !undo && !brought;
    quietButton.classList.toggle('undo', undo || !!brought);
    if (brought) {
      quietButton.textContent = brought === 1 ? 'Take it away again' : `Take the ${brought} away again`;
      return count();
    }
    quietButton.textContent = undo ? 'Put them back' : old.length === 1 ? 'Quiet the one from days ago' : `Quiet the ${old.length} from days ago`;
    if (!blocks.length) count();
  }
  // ---------------------------------------------------------------- back in time (past.js)

  let hurry = 0; // how fast the tape runs, px per second
  let bringing = false;
  let brought = 0; // pages just brought back, for "Take them away again"
  let hush = null;
  const liveKeys = () => new Map((theRoom.live || []).map((x) => [x.key, x.id]));

  const theRoom = {
    live: null, // the cards of now, while the room shows another time
    run,
    // The room as it was at that moment.
    show(m, changed, speed) {
      hurry = speed;
      when(m);
      if (!changed) return;
      if (!theRoom.live) {
        theRoom.live = [...cards.values()].map((c) => c.info);
        root.classList.add('past');
        q.placeholder = 'Find a page, or type a time like “yesterday 3pm”';
        walkTo = 0;
        chosen = null;
      }
      const ids = liveKeys();
      const icons = past.icons();
      const before = new Set(cards.keys());
      sync(m.list.map((s) => ({
        id: ids.get(s.key) ?? `p${s.key}`, key: s.key, title: s.title || s.site, url: s.url, host: s.site, seen: s.seen, icon: icons[s.site] || '', tint: s.tint, group: null, sleeping: false, audible: false,
        picture: 0, ratio: s.ratio, stretch: s.id, note: s.end === null ? 'still open' : '',
      })));
      const spots = aims();
      for (const c of order) {
        if (before.has(c.id) || !c.fresh) continue;
        c.fresh = false;
        const spot = spots.get(c);
        if (!calm.matches && hurry < 900 && blocks.length < 420 && spot.d < 2.5) assemble(c, spot);
        else {
          const [x, y] = dotAt();
          Object.assign(c.p, { x, y, w: 6, o: 0, r: 0 });
        }
      }
      pastPictures();
      if (found) search(true);
      run();
    },
    // …and back to now.
    now() {
      if (!theRoom.live) return;
      const live = theRoom.live;
      theRoom.live = null;
      root.classList.remove('past');
      if (out) q.placeholder = FIND;
      fromDot = performance.now() + 60; // what is open now comes out of the full stop
      sync(live);
      for (const c of order) {
        c.fresh = false;
        if (!c.stretch) continue;
        c.stretch = 0;
        if (c.own) picture(c, c.own.src, c.own.w, c.own.ratio);
        else {
          c.picture = 0;
          if (!c.info.picture) bare(c);
        }
      }
      fetchPictures();
      when(null);
      api.roomNow().then((d) => d && up && !past.on && (sync(d.cards), take(d), run()));
      run();
    },
  };

  function bare(c) {
    c.img.hidden = true;
    c.blank.hidden = false;
    size(c, BASE, shape());
  }

  // The pictures from that time; while the tape flies past, the ones there are.
  async function pastPictures() {
    for (const c of order) {
      if (!c.info.stretch || c.stretch === c.info.stretch) continue;
      c.stretch = c.info.stretch;
      c.sharp = false;
      if (c.info.ratio) size(c, BASE, c.info.ratio);
      c.img.hidden = true;
      c.blank.hidden = false;
    }
    clearTimeout(hush);
    hush = setTimeout(async () => {
      const want = order.filter((c) => c.info.stretch && c.info.ratio && c.img.hidden).slice(0, 40);
      const got = new Map((await past.pictures(want.map((c) => c.info.stretch))).map((p) => [p.id, p]));
      for (const c of want) {
        const p = got.get(c.info.stretch);
        if (!p || !past.on || !cards.has(c.id) || c.stretch !== p.id) continue;
        c.img.src = p.image;
        await c.img.decode().catch(() => {});
        if (c.stretch !== p.id || !past.on) continue;
        size(c, BASE, p.ratio);
        c.img.hidden = false;
        c.img.animate([{ opacity: 0 }, { opacity: 1 }], 180);
      }
      run();
    }, hurry > 1500 ? 140 : 30);
  }

  // What the foot says: how many are open, or the time you're looking at.
  let saying = '';
  function when(m) {
    const missing = m ? m.list.filter((s) => s.end !== null) : [];
    const text = m ? past.label(m.t) : '';
    const sig = m ? `${text}|${missing.length}|${m.list.length}|${m.here}|${[...m.spaces].join()}` : '';
    if (sig === saying) return;
    saying = sig;
    $('room-when').textContent = text;
    $('room-count').classList.toggle('then', !!m);
    $('room-back').hidden = !m || !missing.length;
    $('room-back').textContent = missing.length === m?.list.length ? `Bring all ${missing.length} back` : `Bring the ${missing.length} closed ones back`;
    if (missing.length === 1) $('room-back').textContent = 'Bring the closed one back';
    $('room-tonow').hidden = !m;
    if (m) quietButton.hidden = true;
    else if (!past.on) take({ old, canPutBack: undo });
    $('room-spaces').replaceChildren(...(m && m.spaces.size > 1 ? [...m.spaces].map(([name, n]) => {
      const b = document.createElement('button');
      b.tabIndex = -1;
      b.append(el('span', '', name), el('small', '', String(n)));
      b.classList.toggle('sel', name === m.here);
      b.addEventListener('mousedown', (e) => e.preventDefault());
      b.addEventListener('click', () => past.inSpace(name));
      return b;
    }) : []));
  }

  async function bringBack(ids, into) {
    if (bringing) return;
    bringing = true;
    const made = await api.roomBring(ids).catch(() => []);
    bringing = false;
    if (!made.length || !up) return;
    // the cards stay the same ones: they become the tabs that were just opened
    const byStretch = new Map(made.map((m) => [m.id, m.tab]));
    for (const c of [...cards.values()]) {
      const tab = byStretch.get(c.info.stretch);
      if (!tab || cards.has(tab)) continue;
      cards.delete(c.id);
      Object.assign(c, { id: tab, own: null });
      c.el.id = `room-card-${tab}`;
      cards.set(tab, c);
    }
    const kept = [...cards.values()].filter((c) => made.some((m) => m.tab === c.id));
    past.reset();
    theRoom.live = null;
    root.classList.remove('past');
    saying = 'x';
    when(null);
    const d = await api.roomNow();
    if (!d || !up) return;
    frames = new Map(d.frames.map((f) => [f.id, f]));
    fromDot = performance.now() + 60;
    sync(d.cards);
    brought = made.filter((m) => !m.there).length;
    take(d);
    for (const c of order) {
      c.fresh = false;
      if (!c.stretch || kept.includes(c)) continue;
      c.stretch = 0;
      if (c.own) picture(c, c.own.src, c.own.w, c.own.ratio);
      else (c.picture = 0), c.info.picture || bare(c);
    }
    for (const c of kept) (c.stretch = 0), (c.picture = c.info.picture);
    fetchPictures();
    const target = into && (cards.get(made[0].tab) || null);
    if (target) enter(target);
    else if (into) api.selectTab(made[0].tab); // in another space: update() goes into it
    run();
  }
  for (const id of ['room-back', 'room-tonow']) $(id).addEventListener('mousedown', (e) => e.preventDefault());
  $('room-back').addEventListener('click', () => past.moment && bringBack(past.moment.list.filter((s) => s.end !== null).map((s) => s.id)));
  $('room-tonow').addEventListener('click', () => past.home());

  // History → Time Machine: the room, and a first step back.
  async function goBack() {
    await back();
    setTimeout(() => up && out && past.hop(-1), calm.matches ? 0 : 420);
  }
  api.onRoomPast(goBack);

  quietButton.addEventListener('mousedown', (e) => e.preventDefault());
  quietButton.addEventListener('click', async () => {
    if (brought) {
      brought = 0;
      await api.roomTakeAway();
    } else if (undo) {
      fromDot = performance.now() + 1500;
      gulp = 1.2;
      if (fx.hidden) crumbleNothing();
      await api.roomPutBack();
    } else await api.roomQuiet();
    if (up) take(await api.roomNow());
  });
  const crumbleNothing = () => {
    fx.width = fx.height = 1;
    fx.hidden = false;
    ctx = fx.getContext('2d');
  };

  // ---------------------------------------------------------------- what happens to the tabs meanwhile

  let asked = 0;
  async function update(state) {
    if (!up) return;
    const front = [...frames.keys()][0];
    const activeId = state.activeId;
    if (past.on) {
      if (activeId === front || bringing) return;
      past.reset(); // something was opened from here: that's now
    }
    const closed = !state.tabs.some((t) => t.id === front);
    const known = new Set(state.tabs.map((t) => t.id));
    const changed = state.tabs.length !== cards.size || [...cards.keys()].some((id) => !known.has(id));
    const nth = ++asked;
    if (activeId !== front || changed) {
      const data = await api.roomNow();
      if (nth !== asked || !up || !data) return;
      frames = new Map(data.frames.map((f) => [f.id, f]));
      sync(data.cards);
      take(data);
      fetchPictures();
      walkTo = Math.min(walkTo, lastRow());
      if (found) search(true);
      // whatever was opened from here (a new tab, a link, another tab's key): go into it
      if (activeId !== front && !closed && out) return enter(cards.get(activeId));
      run();
    } else {
      for (const t of state.tabs) {
        const c = cards.get(t.id);
        if (c && (c.info.title !== t.title || c.info.icon !== t.favicon || c.info.audible !== (t.audible && !t.muted))) dress(c, { ...c.info, title: t.title, icon: t.favicon, audible: t.audible && !t.muted });
      }
    }
  }

  dark.addEventListener('change', () => past.restyle());
  addEventListener('resize', () => {
    if (!up || past.on) return void run();
    api.roomNow().then((d) => {
      if (!d || !up) return;
      frames = new Map(d.frames.map((f) => [f.id, f]));
      run();
    });
  });
  $('stepback').addEventListener('click', toggle);
  api.onRoomToggle(toggle);
  api.onRoomPinch(pinch);

  return { back, cards, goBack, enter, warmUp, pinch, shut, toggle, update, get up() { return up; }, get state() { return { up, out, g, walk, natural, open: cards.size, blocks: blocks.length, running, slow: Math.round(slow), found: found && { cards: found.cards.map((c) => c.id), at: found.at, list: found.list.length } }; } };
})();
