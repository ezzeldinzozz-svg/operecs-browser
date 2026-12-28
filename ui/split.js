'use strict';

// Up to four pages in one window. This file has what is seen of it in the toolbar's own page:
//   - the lines between the pages, which can be pulled (the pages follow live: lib/split.js);
//   - dropping a tab on the page: the pages step back a little and make room for it where it would go;
//   - the scene to arrange them in (⌥⌘G or the split button): shapes, the other tabs, layouts by name.
// The shapes and their sizes are ui/split-shape.js. In both scenes the pages are pictures of themselves,
// placed by springs in the window's own coordinates and seen through one camera (how far back we are).

const splits = (() => {
  const shape = globalThis.splitShape;
  const root = $('split');
  const stage = $('split-stage');
  const ground = $('split-ground');
  const catcher = $('split-catch');
  const shapesRow = $('split-shapes');
  const tray = $('split-tray');
  const kept = $('split-kept');
  const say = $('split-say');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const line = (d) => icon(d);
  const X = line('<path d="m4.5 4.5 7 7M11.5 4.5l-7 7"/>');
  const PLUS = line('<path d="M8 3.5v9M3.5 8h9"/>');
  const KEEP = line('<path d="M4.25 2.75h7.5v10.5L8 10.5l-3.75 2.75z"/>');
  const STARTS = { 2: 'cols2', 3: 'left3', 4: 'grid' }; // the shape a page more makes

  let mode = null; // 'drop' (a tab from the strip) | 'arrange'
  let area, gap, split, first, active;
  let info = new Map(); // tab id -> its card (title, icon, picture)
  let panes = new Map(); // tab id -> pane
  let cam = { p: 0, v: 0, to: 0 }; // 0: exactly where the pages are, 1: stepped back
  let far = { x: 0, y: 0, k: 1 }; // where the camera goes at 1
  let held = null; // the pane under the pointer: { pane, x, y, vx, dx, dy, from, base, moved }
  let pulling = null;
  let running = false;
  let last = 0;
  let made = -1; // ids of tabs that don't exist yet count down
  let start = null; // the tab that was active
  let leaving = null;
  let layouts = [];
  let turn = 0; // which opening this is

  const make = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
  const btn = (cls, html, title, run) => {
    const b = make('button', cls);
    b.type = 'button';
    b.innerHTML = html;
    if (title) b.title = b.ariaLabel = title;
    b.addEventListener('click', run);
    return b;
  };
  // a drawing of a split; mine: the cell to fill in
  function glyph(s, mine = null, w = 22, h = 15, space = 2) {
    const cells = shape.rects(s, { x: 0, y: 0, width: w * 10, height: h * 10 }, space * 10).map((r) => `<rect x="${r.x / 10}" y="${r.y / 10}" width="${r.width / 10}" height="${r.height / 10}" rx="1.6"${r.id === mine ? ' class="mine"' : ''}/>`);
    return `<svg class="split-glyph" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">${cells.join('') || `<rect width="${w}" height="${h}" rx="1.6"/>`}</svg>`;
  }

  // ---------------------------------------------------------------- the lines between the live pages

  const grips = new Map(); // 'lane:cell' -> element
  api.onPageGrips((list) => {
    const seen = new Set();
    for (const g of list) {
      const key = `${g.lane}:${g.cell}`;
      seen.add(key);
      let e = grips.get(key);
      if (!e) {
        e = make('div', 'page-grip');
        e.append(make('i'));
        e.tabIndex = 0;
        e.setAttribute('role', 'separator');
        e.ariaLabel = 'Size of the pages beside this line';
        gripOf(e);
        grips.set(key, e);
        $('page-grips').append(e);
      }
      e.grip = { lane: g.lane, cell: g.cell };
      e.upright = g.upright;
      e.classList.toggle('upright', g.upright);
      e.ariaOrientation = g.upright ? 'vertical' : 'horizontal';
      Object.assign(e.style, { left: `${g.x}px`, top: `${g.y}px`, width: `${g.width}px`, height: `${g.height}px` });
    }
    for (const [key, e] of grips) if (!seen.has(key)) { e.remove(); grips.delete(key); }
  });
  function gripOf(e) {
    let pull = null;
    let wait = false;
    const move = async (at, how) => {
      const caught = await api.pullSplit(e.grip, at, how);
      if (pull) e.classList.toggle('caught', caught);
    };
    e.addEventListener('pointerdown', (ev) => {
      if (ev.button) return;
      ev.preventDefault();
      const r = e.getBoundingClientRect();
      pull = { off: e.upright ? ev.clientX - r.x - r.width / 2 : ev.clientY - r.y - r.height / 2, at: null, how: '' };
      e.setPointerCapture(ev.pointerId);
      e.classList.add('on');
    });
    e.addEventListener('pointermove', (ev) => {
      if (!pull) return;
      pull.at = (e.upright ? ev.clientX : ev.clientY) - pull.off;
      pull.how = ev.altKey ? 'free' : '';
      if (wait) return;
      wait = true;
      requestAnimationFrame(() => { wait = false; if (pull && pull.at !== null) move(pull.at, pull.how); });
    });
    const letGo = () => { if (pull && pull.at !== null) move(pull.at, pull.how); pull = null; e.classList.remove('on', 'caught'); };
    e.addEventListener('pointerup', letGo);
    e.addEventListener('lostpointercapture', letGo);
    e.addEventListener('dblclick', () => api.pullSplit(e.grip, 0, 'even'));
    e.addEventListener('contextmenu', (ev) => { ev.preventDefault(); arrange(); });
    e.addEventListener('keydown', (ev) => {
      const step = (e.upright ? { ArrowLeft: -24, ArrowRight: 24 } : { ArrowUp: -24, ArrowDown: 24 })[ev.key];
      const r = e.getBoundingClientRect();
      if (step) api.pullSplit(e.grip, (e.upright ? r.x + r.width / 2 : r.y + r.height / 2) + step, 'free');
      else if (ev.key === 'Enter' || ev.key === ' ') api.pullSplit(e.grip, 0, 'even');
      else return;
      ev.preventDefault();
    });
  }

  // ---------------------------------------------------------------- the pages, as pictures

  const NEW = { title: 'New Tab', host: '', icon: '', tint: '' };
  function pane(id) {
    let p = panes.get(id);
    if (p) return p;
    const e = make('div', 'split-pane');
    const face = make('div', 'split-face');
    const blank = make('div', 'split-blank');
    const img = make('img');
    img.alt = '';
    img.draggable = false;
    img.hidden = true;
    face.append(blank, img);
    const name = make('div', 'split-name');
    e.append(face, name);
    const shut = btn('split-out', X, 'Take out', (ev) => { ev.stopPropagation(); remove(id); });
    e.append(shut);
    p = { id, e, img, blank, name, x: 0, y: 0, w: 0, h: 0, o: 1, vx: 0, vy: 0, vw: 0, vh: 0, vo: 0, to: null, r: 0, vr: 0, gone: false };
    dress(p);
    e.addEventListener('pointerdown', (ev) => ev.target.closest('.split-out') || grab(ev, p));
    panes.set(id, p);
    stage.append(e);
    return p;
  }
  function dress(p) {
    const i = info.get(p.id) || NEW;
    const mark = i.icon ? make('img') : make('span', 'letter', p.id < 0 && !i.host ? '' : (i.title || '?').trim().charAt(0).toUpperCase());
    if (i.icon) { mark.src = i.icon; mark.alt = ''; mark.draggable = false; }
    else if (p.id < 0 && !i.host) mark.innerHTML = PLUS;
    p.blank.replaceChildren(mark, make('b', '', i.title));
    p.blank.style.setProperty('--tint', i.tint || 'var(--violet)');
    const small = mark.cloneNode(true);
    p.name.replaceChildren(small, make('span', '', i.title));
    if (i.image) { p.img.src = i.image; p.img.hidden = false; }
  }
  // Where everything goes, in the window's own coordinates
  function aim(s = split, only = active) {
    const boxes = s ? shape.rects(s, area, gap) : [{ id: only, ...area }];
    const now = new Set(boxes.map((b) => b.id));
    for (const b of boxes) {
      const p = panes.get(b.id) || born(b);
      p.to = b;
      p.gone = false;
    }
    for (const p of panes.values()) if (!now.has(p.id) && !(held && held.pane === p)) p.gone = true;
    drawShapes(s);
    drawTray(now);
    drawPulls(s);
    run();
    return boxes;
  }
  // A page comes in: from its card in the tray, or growing where it will be
  function born(b) {
    const p = pane(b.id);
    const from = tray.querySelector(`[data-id="${b.id}"] .split-thumb`);
    if (from && mode === 'arrange') {
      const r = from.getBoundingClientRect();
      const c = camera();
      Object.assign(p, { x: (r.x - c.x) / c.k, y: (r.y - c.y) / c.k, w: r.width / c.k, h: r.height / c.k, o: 1 });
    } else Object.assign(p, { x: b.x + b.width * 0.12, y: b.y + b.height * 0.12, w: b.width * 0.76, h: b.height * 0.76, o: 0 });
    return p;
  }
  const camera = () => ({ k: 1 + (far.k - 1) * cam.p, x: far.x * cam.p, y: far.y * cam.p });
  const inArea = (x, y) => { const c = camera(); return [(x - c.x) / c.k, (y - c.y) / c.k]; };

  function run() {
    if (running) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  }
  function frame(t) {
    if (!mode) return void (running = false);
    const real = Math.min(0.05, Math.max(0.001, (t - last) / 1000));
    last = t;
    const steps = Math.max(1, Math.round(real / 0.006));
    const dt = real / steps;
    let still = true;
    const [stiff, damp] = calm.matches ? [900, 60] : [210, 25];
    const ease = (o, k, v, to, tiny, s = stiff, d = damp) => {
      for (let i = 0; i < steps; i++) { o[v] += ((to - o[k]) * s - o[v] * d) * dt; o[k] += o[v] * dt; }
      if (Math.abs(to - o[k]) < tiny && Math.abs(o[v]) < tiny * 12) { o[k] = to; o[v] = 0; } else still = false;
    };
    ease(cam, 'p', 'v', cam.to, 0.0008, calm.matches ? 900 : 190, calm.matches ? 60 : 26);
    const c = camera();
    for (const p of panes.values()) {
      const mine = held && held.pane === p && held.moved;
      if (mine) {
        const [x, y] = inArea(held.x, held.y);
        const w = Math.min(held.w, 380 / c.k);
        const h = w * (held.h / held.w);
        ease(p, 'w', 'vw', w, 0.2, 260, 28);
        ease(p, 'h', 'vh', h, 0.2, 260, 28);
        p.x = x - p.w * held.u; p.y = y - p.h * held.v;
        held.vx *= Math.exp(-real * 9);
        ease(p, 'r', 'vr', calm.matches ? 0 : Math.max(-7, Math.min(7, held.vx * 0.35)), 0.02, 180, 18);
        still = false;
      } else if (p.to) {
        ease(p, 'x', 'vx', p.to.x, 0.12);
        ease(p, 'y', 'vy', p.to.y, 0.12);
        ease(p, 'w', 'vw', p.to.width, 0.12);
        ease(p, 'h', 'vh', p.to.height, 0.12);
        ease(p, 'r', 'vr', 0, 0.02);
      }
      ease(p, 'o', 'vo', p.gone ? 0 : 1, 0.01, 260, 32);
      if (p.gone && p.o < 0.02) { p.e.remove(); panes.delete(p.id); continue; }
      const grow = p.gone ? 0.94 + 0.06 * p.o : 1;
      const [w, h] = [p.w * c.k, p.h * c.k];
      p.e.style.width = `${w}px`;
      p.e.style.height = `${h}px`;
      p.e.style.opacity = Math.max(0, Math.min(1, p.o)).toFixed(3);
      p.e.style.transform = `translate(${(c.x + p.x * c.k).toFixed(2)}px, ${(c.y + p.y * c.k).toFixed(2)}px)${p.r || grow !== 1 ? ` rotate(${p.r.toFixed(2)}deg) scale(${grow.toFixed(3)})` : ''}`;
    }
    root.style.setProperty('--p', Math.max(0, Math.min(1, cam.p)).toFixed(3));
    ground.style.transform = `translate(${c.x + area.x * c.k}px, ${c.y + area.y * c.k}px) scale(${c.k})`;
    placePulls(c);
    if (still && leaving && !held) return void land();
    if (still) running = false;
    else requestAnimationFrame(frame);
  }

  // ---------------------------------------------------------------- in and out

  async function open(as) {
    if (mode) return mode === as;
    const id = ++turn;
    mode = as; // (asked for once)
    const data = await api.splitScene();
    if (!data || id !== turn) { if (id === turn) mode = null; return false; }
    hideTabPreview();
    ({ area, gap, split, active, layouts } = data);
    [first, start] = [split, active];
    info = new Map(data.cards.map((c) => [c.id, c]));
    for (const p of data.pictures) info.get(p.id).image = p.image;
    for (const f of data.frames) if (info.has(f.id)) info.get(f.id).image = f.image || info.get(f.id).image;
    for (const p of panes.values()) p.e.remove();
    panes = new Map();
    held = pulling = leaving = null;
    made = -1;
    cam = { p: 0, v: 0, to: 1 };
    root.dataset.mode = as;
    kept.replaceChildren();
    say.textContent = '';
    fit();
    Object.assign(ground.style, { width: `${area.width}px`, height: `${area.height}px` });
    const boxes = split ? shape.rects(split, area, gap) : [{ id: active, ...area }];
    for (const b of boxes) Object.assign(pane(b.id), { x: b.x, y: b.y, w: b.width, h: b.height, to: b });
    await Promise.all([...panes.values()].map((p) => (p.img.hidden ? 0 : p.img.decode().catch(() => {}))));
    if (id !== turn || mode !== as) return false;
    root.hidden = false;
    root.classList.remove('out');
    setOverlay();
    if (as === 'arrange') {
      drawKept();
      root.focus({ preventScroll: true });
    }
    run();
    return true;
  }
  // How small the pages get: a little for a drop, as far as the shapes and the tray need when arranging
  function fit() {
    const [W, H] = [innerWidth, innerHeight];
    if (mode === 'drop') {
      const k = 0.955;
      far = { k, x: (area.x + area.width / 2) * (1 - k), y: (area.y + area.height / 2) * (1 - k) };
      Object.assign(catcher.style, { left: `${area.x}px`, top: `${area.y}px`, width: `${W - area.x}px`, height: `${H - area.y}px` });
      return;
    }
    const [top, bottom] = [62, 214];
    const k = Math.max(0.2, Math.min(0.8, (H - top - bottom) / area.height, (W - 120) / area.width));
    far = { k, x: W / 2 - (area.x + area.width / 2) * k, y: top + (H - top - bottom - area.height * k) / 2 - area.y * k };
  }
  // The pages grow back to where they are now, then the live ones show through
  let landed = null;
  function leave(done) {
    if (!mode || leaving) return;
    leaving = done || (() => {});
    held = null;
    cam.to = 0;
    root.classList.add('out');
    run();
  }
  function land() {
    running = false;
    const done = leaving;
    leaving = null;
    done();
    root.classList.add('gone');
    clearTimeout(landed);
    landed = setTimeout(close, calm.matches ? 0 : 170);
  }
  function close() {
    root.hidden = true;
    root.classList.remove('gone', 'out');
    mode = null;
    for (const p of panes.values()) p.e.remove();
    panes = new Map();
    setOverlay(true);
    api.focusPage();
  }
  function cancel() {
    if (!mode || leaving) return;
    [split, active] = [first, start];
    aim();
    leave();
  }
  function done(front = null) {
    if (!mode || leaving) return;
    const only = split ? null : active;
    api.setSplit(split, front || only || (split && shape.has(split, start) ? start : shape.ids(split)[0]));
    leave();
  }

  // ---------------------------------------------------------------- a tab dropped on the page

  let tab = null;
  function drag(id) { // from the tab strip (ui.js): the page's area takes drops from now on
    tab = { id, over: false };
    setTimeout(() => { if (tab) setOverlay(); }, 0); // (not during dragstart: moving views then ends the drag)
  }
  const overPage = (e) => {
    const f = document.querySelector('.page-frame');
    if (!f) return false;
    const r = [...document.querySelectorAll('.page-frame')].map((x) => x.getBoundingClientRect());
    return e.clientY > Math.min(...r.map((b) => b.top)) + 6 && e.clientX > Math.min(...r.map((b) => b.left)) - 8 && e.clientX < Math.max(...r.map((b) => b.right)) + 8 && e.clientY < Math.max(...r.map((b) => b.bottom)) + 8;
  };
  document.addEventListener('dragover', async (e) => {
    if (!tab || leaving) return;
    if (!overPage(e)) return tab.over && dropOff();
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'move';
    tab.at = [e.clientX, e.clientY];
    tab.over = true;
    if (mode === 'drop' && !root.hidden) return hint();
    if (!mode && (await open('drop'))) { if (tab && tab.over) hint(); else leave(); }
  }, true);
  function dropOff() {
    tab.over = false;
    tab.next = null;
    if (mode === 'drop' && !root.hidden) { say.textContent = ''; aim(first, start); cam.to = 0; }
  }
  // Room is made for it where the pointer is
  function hint() {
    if (!tab || !tab.at) return;
    cam.to = 1;
    const [x, y] = inArea(...tab.at);
    const at = shape.zone(first ? shape.rects(first, area, gap) : [{ id: start, ...area }], area, x, y);
    const key = at ? `${at.target}:${at.side}` : '';
    if (key === tab.key) return;
    tab.key = key;
    const next = at && at.target !== tab.id ? place(first, tab.id, at, start) : null;
    tab.next = next;
    for (const p of panes.values()) p.e.classList.remove('new');
    aim(next || first, start);
    const p = panes.get(tab.id);
    if (next && p) p.e.classList.add('new');
    root.classList.toggle('away', !next);
    say.textContent = next ? '' : 'Drop for a new window';
  }
  // At the side the pointer is on; in the middle of a page they change places, and so when four are open
  // already. at: seen on the pages as they were when it was lifted, so nothing moves away from the pointer
  const place = (s, id, at, alone) => (!s && alone === id ? null : shape.put(s, id, at, alone) || (at.target !== null ? shape.put(s, id, { target: at.target, side: 'on' }, alone) : null));
  document.addEventListener('drop', (e) => {
    if (!tab || !tab.over) return;
    e.preventDefault();
    e.stopPropagation();
    const { id, next } = tab;
    tab.taken = true;
    if (mode !== 'drop' || root.hidden) return void api.toggleSplit(id); // let go before the pages had stepped back
    say.textContent = '';
    root.classList.remove('away');
    if (!next) { aim(first, start); return leave(() => api.tearOffTab(id)); }
    split = next;
    done(id);
  }, true);
  function dragEnd() {
    const taken = !!(tab && tab.taken);
    tab = null;
    if (mode === 'drop' && !leaving) { if (root.hidden) { turn++; mode = null; } else { say.textContent = ''; aim(first, start); leave(); } }
    setOverlay(true);
    return taken;
  }

  // ---------------------------------------------------------------- arranging them

  const ONE = { id: 'one', name: 'Only this page', dir: 'cols', lanes: [[1, 1]] };
  async function arrange() {
    if (mode === 'arrange') return done();
    if (!(await open('arrange'))) return;
    if (split) aim();
    else use(shape.SHAPES[0]); // a page beside this one is what it was opened for; Esc leaves it as it was
  }
  const pages = () => (split ? shape.ids(split) : [active]);
  const others = (without) => [...info.values()].filter((c) => !c.layout && !without.includes(c.id)).map((c) => c.id);
  function newTab() {
    const id = made--;
    info.set(id, { ...NEW, id, layout: true });
    return id;
  }
  function use(want, list = pages()) {
    const n = shape.countOf(want);
    let ids = list.length > n ? [...list.filter((i) => i !== active).slice(0, n - (list.includes(active) ? 1 : 0))] : [...list];
    if (list.length > n && list.includes(active)) ids = list.filter((i) => i === active || ids.includes(i));
    const more = others(ids);
    while (ids.length < n) ids.push(more.shift() ?? newTab());
    if (n === 1) [active] = ids;
    split = n === 1 ? null : shape.fill(want, ids);
    aim();
  }
  function add(id) {
    const list = pages();
    if (list.length < shape.MOST) return use(shape.SHAPES.find((s) => s.id === STARTS[list.length + 1]), [...list, id]);
    const last = list.filter((i) => i !== start).at(-1);
    split = shape.put(split, id, { target: last, side: 'on' });
    aim();
  }
  function remove(id) {
    const rest = pages().filter((i) => i !== id);
    if (!rest.length) return;
    if (active === id) [active] = rest;
    split = shape.without(split, id);
    aim();
  }

  function drawShapes(s) {
    if (mode !== 'arrange') return;
    const now = s ? (shape.shapeOf(s) || {}).id : 'one';
    if (!shapesRow.childElementCount) {
      const group = make('div', 'split-group');
      for (const want of [ONE, ...shape.SHAPES]) {
        const s2 = want === ONE ? null : shape.fill(want, [1, 2, 3, 4]);
        const b = btn('split-shape', glyph(s2, null, 24, 16), want.name, () => use(want));
        b.dataset.shape = want.id;
        group.append(b);
      }
      const keep = btn('split-keep', `${KEEP}<span>Keep this layout</span>`, '', () => naming(keep));
      const go = btn('split-done', '<span>Done</span><kbd>↩</kbd>', '', () => done());
      shapesRow.append(group, keep, go);
    }
    for (const b of shapesRow.querySelectorAll('.split-shape')) b.setAttribute('aria-pressed', String(b.dataset.shape === now));
    shapesRow.querySelector('.split-keep').hidden = !s || layouts === null;
  }
  // The other tabs, last used first, and an empty one
  function drawTray(on) {
    if (mode !== 'arrange') return;
    const want = ['new', ...others([...on])];
    const had = new Map([...tray.children].map((e) => [e.dataset.id, e]));
    const before = calm.matches ? null : new Map([...had.values()].map((e) => [e, e.offsetLeft]));
    let at = tray.firstChild;
    for (const id of want) {
      let e = had.get(String(id));
      had.delete(String(id));
      if (!e) {
        const i = id === 'new' ? { ...NEW } : info.get(id);
        e = btn('split-card', '', '', () => (e.moved ? 0 : add(id === 'new' ? newTab() : id)));
        e.dataset.id = id;
        e.title = i.title;
        const thumb = make('span', 'split-thumb');
        if (id === 'new') thumb.innerHTML = PLUS;
        else if (i.image) { const m = make('img'); m.src = i.image; m.alt = ''; m.draggable = false; thumb.append(m); }
        else { const m = i.icon ? make('img', 'mark') : make('span', 'letter', (i.title || '?').charAt(0).toUpperCase()); if (i.icon) m.src = i.icon; thumb.append(m); }
        thumb.style.setProperty('--tint', i.tint || 'var(--violet)');
        const name = make('span', 'split-title');
        if (i.icon) { const m = make('img'); m.src = i.icon; m.alt = ''; name.append(m); }
        name.append(make('span', '', i.title));
        e.append(thumb, name);
        e.addEventListener('pointerdown', (ev) => lift(ev, e, id));
      }
      if (e === at) at = at.nextSibling;
      else tray.insertBefore(e, at);
    }
    for (const e of had.values()) e.remove();
    if (before) for (const [e, was] of before) {
      const by = was - e.offsetLeft;
      if (e.isConnected && by) e.animate([{ transform: `translateX(${by}px)` }, { transform: 'none' }], { duration: 320, easing: 'cubic-bezier(0.2, 0.9, 0.25, 1)' });
    }
  }

  // ---- pages moved by hand

  function grab(e, p) {
    if (e.button || mode !== 'arrange' || leaving) return;
    e.preventDefault();
    const r = p.e.getBoundingClientRect();
    held = { pane: p, x: e.clientX, y: e.clientY, ox: e.clientX, oy: e.clientY, u: (e.clientX - r.x) / r.width, v: (e.clientY - r.y) / r.height, w: p.w, h: p.h, vx: 0, from: split, only: active, moved: false, key: '' };
    root.setPointerCapture(e.pointerId);
  }
  // …and from the tray: a page of its own once it has left its card
  function lift(e, card, id) {
    if (e.button || leaving) return;
    card.moved = false;
    const [x0, y0] = [e.clientX, e.clientY];
    const move = (ev) => {
      if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < 7 || (Math.abs(ev.clientX - x0) > Math.abs(ev.clientY - y0) * 1.6 && tray.scrollWidth > tray.clientWidth)) return;
      off();
      card.moved = true;
      const real = id === 'new' ? newTab() : id;
      const r = card.querySelector('.split-thumb').getBoundingClientRect();
      const c = camera();
      const p = pane(real);
      Object.assign(p, { x: (r.x - c.x) / c.k, y: (r.y - c.y) / c.k, w: r.width / c.k, h: r.height / c.k, o: 1, gone: false });
      held = { pane: p, x: ev.clientX, y: ev.clientY, ox: x0, oy: y0, u: (x0 - r.x) / r.width, v: (y0 - r.y) / r.height, w: 260 / c.k, h: 260 / c.k / (area.width / area.height), vx: 0, from: split, only: active, moved: false, key: '', card: true };
      root.setPointerCapture(e.pointerId);
      follow(ev);
    };
    const off = () => { document.removeEventListener('pointermove', move); document.removeEventListener('pointerup', off); };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', off);
  }
  function follow(e) {
    if (pulling) return pullTo(e);
    if (!held) return;
    held.vx += (e.clientX - held.x) * 0.5;
    held.x = e.clientX;
    held.y = e.clientY;
    if (!held.moved) {
      if (Math.hypot(e.clientX - held.ox, e.clientY - held.oy) < 6) return;
      held.moved = true;
      held.pane.e.classList.add('held');
      root.classList.add('moving');
    }
    const id = held.pane.id;
    if (!held.card && !held.from) return run(); // the only page there is
    const at = shape.zone(held.from ? shape.rects(held.from, area, gap) : [{ id: held.only, ...area }], area, ...inArea(held.x, held.y));
    const key = at ? `${at.target}:${at.side}` : 'off';
    if (key !== held.key) {
      held.key = key;
      held.next = !at ? null : at.target === id ? held.from : place(held.from, id, at, held.only) || held.from;
      split = at ? held.next : shape.without(held.from, id); // let go outside, it is taken out
      active = split ? held.only : held.from ? shape.ids(held.from).find((i) => i !== id) ?? held.only : held.only;
      aim();
      const slot = held.next && shape.rects(held.next, area, gap).find((r) => r.id === id);
      drawSlot(slot);
    }
    run();
  }
  const slotBox = $('split-slot');
  function drawSlot(r) {
    slotBox.hidden = !r;
    if (!r) return;
    const c = { k: far.k, x: far.x, y: far.y };
    Object.assign(slotBox.style, { left: `${c.x + r.x * c.k}px`, top: `${c.y + r.y * c.k}px`, width: `${r.width * c.k}px`, height: `${r.height * c.k}px` });
  }
  function drop() {
    if (pulling) { pulling = null; root.classList.remove('pulling'); return; }
    if (!held) return;
    const h = held;
    held = null;
    h.pane.e.classList.remove('held');
    root.classList.remove('moving');
    drawSlot(null);
    if (!h.moved) { if (!h.card) { active = split ? active : h.pane.id; done(h.pane.id); } return; }
    aim();
  }
  root.addEventListener('pointermove', (e) => { if (mode === 'arrange') follow(e); });
  root.addEventListener('pointerup', drop);
  root.addEventListener('pointercancel', drop);

  // ---- the lines between them, here
  function drawPulls(s) {
    if (mode !== 'arrange') return;
    const list = shape.grips(s, area, gap);
    const box = $('split-pulls');
    while (box.children.length > list.length) box.lastChild.remove();
    while (box.children.length < list.length) {
      const e = make('div', 'split-pull');
      e.append(make('i'));
      e.addEventListener('pointerdown', (ev) => {
        if (ev.button || leaving) return;
        ev.preventDefault();
        ev.stopPropagation();
        pulling = { grip: e.grip };
        root.classList.add('pulling');
        root.setPointerCapture(ev.pointerId);
      });
      e.addEventListener('dblclick', () => { split = shape.even(split, e.grip); aim(); });
      box.append(e);
    }
    list.forEach((g, i) => { box.children[i].grip = g; box.children[i].classList.toggle('upright', g.upright); });
  }
  function placePulls(c) {
    for (const e of $('split-pulls').children) {
      const { x, y, width, height, upright } = e.grip;
      const [w, h] = upright ? [16, height * c.k] : [width * c.k, 16];
      Object.assign(e.style, { left: `${c.x + (x + width / 2) * c.k - w / 2}px`, top: `${c.y + (y + height / 2) * c.k - h / 2}px`, width: `${w}px`, height: `${h}px` });
    }
  }
  function pullTo(e) {
    const [x, y] = inArea(e.clientX, e.clientY);
    const { grip } = pulling;
    split = shape.pull(split, area, gap, grip, grip.upright ? x : y, e.altKey).split;
    aim();
    for (const p of panes.values()) if (p.to && !p.gone) Object.assign(p, { x: p.to.x, y: p.to.y, w: p.to.width, h: p.to.height, vx: 0, vy: 0, vw: 0, vh: 0 }); // under the hand: no spring
  }

  // ---- layouts by name

  function drawKept(fresh = null) {
    kept.replaceChildren();
    if (!layouts || !layouts.length) {
      kept.append(make('p', '', 'Drag pages where you want them, and pull the lines between them'));
      return;
    }
    for (const l of layouts) {
      const e = make('div', 'split-chip');
      const b = btn('', `${glyph(l.split, null, 18, 12, 1.6)}`, l.tabs.map((t) => t.title || t.site).join('\n'), () => openKept(l));
      b.append(make('span', '', l.name));
      const x = btn('split-forget', X, `Forget “${l.name}”`, async () => { layouts = await api.forgetLayout(l.id); drawKept(); });
      e.append(b, x);
      if (l.name === fresh) e.classList.add('fresh');
      kept.append(e);
    }
  }
  function naming(keep) {
    const input = make('input', 'split-naming');
    input.type = 'text';
    input.maxLength = 40;
    input.placeholder = 'Name, like “Mornings”';
    input.ariaLabel = 'Name of the layout';
    keep.replaceWith(input);
    input.focus();
    let over = false;
    const end = async (save) => {
      if (over) return;
      over = true;
      const name = input.value.trim();
      input.replaceWith(keep);
      root.focus({ preventScroll: true });
      if (!save) return;
      const had = new Set(layouts.map((l) => l.id));
      layouts = await api.keepLayout(name, split);
      const mine = layouts.find((l) => !had.has(l.id)) || layouts.find((l) => l.name.toLowerCase() === name.toLowerCase());
      drawKept(mine && mine.name);
    };
    input.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      end(e.key === 'Enter');
    });
    input.addEventListener('blur', () => end(!!input.value.trim()));
  }
  // Its pages come together here first; the ones that aren't open yet are their icon and name
  function openKept(l) {
    if (leaving) return;
    const used = new Set();
    const ids = l.tabs.map((t) => {
      const open = [...info.values()].find((c) => !c.layout && !used.has(c.id) && c.url && c.url.split('#')[0] === t.url.split('#')[0]);
      const id = open ? open.id : newTab();
      if (!open) info.set(id, { id, title: t.title || t.site, host: t.site, icon: t.icon, layout: true });
      used.add(id);
      return id;
    });
    split = shape.revive(l.split, (n) => ids[n] ?? null);
    if (!split) return;
    aim();
    const id = turn;
    setTimeout(() => {
      if (id !== turn || leaving || mode !== 'arrange') return;
      api.openLayout(l.id);
      leave();
    }, calm.matches ? 0 : 420);
  }

  root.addEventListener('keydown', (e) => {
    if (e.target.closest('input')) return;
    if (e.key === 'Escape') cancel();
    else if (e.key === 'Enter' && !e.target.closest('button')) done();
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      const all = [ONE, ...shape.SHAPES];
      const now = split ? all.findIndex((s) => s.id === (shape.shapeOf(split) || {}).id) : 0;
      use(all[(Math.max(0, now) + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length]);
    } else return;
    e.preventDefault();
    e.stopPropagation();
  });
  $('split-back').addEventListener('click', cancel);
  tray.addEventListener('wheel', (e) => { if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) tray.scrollLeft += e.deltaY; }, { passive: true });
  addEventListener('resize', () => { if (mode === 'arrange' && !leaving) cancel(); else if (mode && !leaving) leave(); });
  api.onSplitScene(() => arrange());

  return { arrange, drag, dragEnd, glyph, get up() { return !!tab || (!!mode && !root.hidden); }, get state() { return { mode, split, active, cam: cam.p, leaving: !!leaving }; } };
})();
