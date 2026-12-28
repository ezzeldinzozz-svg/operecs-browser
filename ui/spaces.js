'use strict';

// Each space's look behind the tabs, the toolbar and around the page (lib/spaces.js), and moving from
// one space to the next: two fingers on the tabs pull the next one in, as far as they go; let go past
// the middle and it stays. The painting itself: pages/space-look.js.

const spaces = (() => {
  const canvas = $('space-canvas');
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const WAVE = 620; // ms, as in pages/newtab-space.js
  const REACH = 300; // how far the fingers go for a whole wave
  let draw = null;
  let now = null; // { name, look }
  let list = [];
  let newtabUp = false;
  let move = null; // { name, look, way, p, from: performance.now() or 0 while the fingers lead }
  let frame = 0;

  // ---- painting

  function paint() {
    const any = !!(now && now.look) || !!(move && move.look);
    canvas.hidden = !any;
    document.body.classList.toggle('look', any);
    if (!any) return;
    draw ||= spaceLook.painter(canvas);
    if (!draw) return void document.body.classList.remove('look');
    const size = [innerWidth, innerHeight];
    draw({ look: now.look, ...(move ? { next: move.look, move: move.p, way: move.way } : {}), dark: dark.matches, win: size, size });
  }
  // What stands on it takes the space's color too, unless another accent was chosen in Settings
  const KEYS = ['--violet', '--violet-text', '--violet-soft', '--violet-line', '--glow', '--gradient'];
  function colors(look) {
    const { style, dataset } = document.documentElement;
    if (!look || (dataset.accent || 'violet') !== 'violet') return KEYS.forEach((k) => style.removeProperty(k));
    const t = spaceLook.tones(look, dark.matches);
    const values = [t.accent, t.accentText, `rgba(${t.accentRgb}, .16)`, `rgba(${t.accentRgb}, .34)`, `rgba(${t.accentRgb}, .2)`, `linear-gradient(135deg, ${t.glow}, ${t.accent})`];
    KEYS.forEach((k, i) => style.setProperty(k, values[i]));
  }

  const ease = (t) => 1 - (1 - t) ** 3;
  function run(t) {
    frame = 0;
    if (!move || !move.from) return;
    const k = Math.min(1, (t - move.from) / move.time);
    move.p = move.start + (move.goal - move.start) * ease(k);
    if (move.led) api.blendSpace({ way: move.way, move: move.p });
    if (k < 1) {
      paint();
      frame = requestAnimationFrame(run);
    } else finish();
  }
  function go(goal, time) {
    move.start = move.p;
    move.goal = goal;
    move.from = performance.now();
    move.time = calm.matches ? 1 : Math.max(140, time * Math.abs(goal - move.p));
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(run);
  }
  function finish() {
    const m = move;
    move = null;
    if (m.goal === 1) {
      now = { name: m.name, look: m.look };
      colors(m.look);
      if (m.after) m.after();
    } else {
      tabsAt(0);
      hidePill();
      if (m.led) api.blendSpace(null);
    }
    paint();
  }

  // ---- what the window says is so

  function update(state) {
    const w = state.workspace;
    list = w.list;
    newtabUp = !!w.newtab;
    const here = list.find((x) => x.name === w.current) || { name: w.current, look: null };
    if (move && move.goal !== 0 && move.name === here.name) return void (move.look = here.look); // on its way already
    if (now && now.name !== here.name && list.some((x) => x.name === now.name) && !document.hidden) {
      const way = list.indexOf(here) > list.findIndex((x) => x.name === now.name) ? 1 : -1;
      move = { name: here.name, look: here.look, way, p: 0 };
      return go(1, WAVE);
    }
    const same = now && JSON.stringify(now) === JSON.stringify({ name: here.name, look: here.look });
    if (move || same) return;
    now = { name: here.name, look: here.look };
    colors(now.look);
    paint();
  }

  // ---- two fingers

  const tabs = $('tablist');
  const upright = () => document.body.classList.contains('vertical');
  function tabsAt(p, way = 1, animate = false) {
    tabs.style.transition = animate ? 'transform .3s var(--ease), opacity .2s' : p ? '' : 'transform .26s var(--ease), opacity .2s';
    tabs.style.transform = p ? `translateX(${-way * p * (upright() ? 60 : 46)}px)` : '';
    tabs.style.opacity = p ? String(Math.max(0.12, 1 - p * 1.7)) : '';
  }
  const DECIDED = 0.4;
  let sum = 0;
  let spent = false; // one step per swipe, however long it keeps rolling
  let quiet = null;
  $('tabstrip').addEventListener('wheel', (e) => {
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.3 || e.ctrlKey || e.shiftKey) return; // (Shift turns a mouse wheel sideways)
    const more = e.deltaX > 0 ? tabs.scrollLeft + tabs.clientWidth < tabs.scrollWidth - 1 : tabs.scrollLeft > 0;
    clearTimeout(quiet);
    quiet = setTimeout(() => {
      if (move && !move.from) go(0, 260); // not far enough: back
      sum = 0;
      spent = false;
    }, 130);
    if (more && !sum && tabs.contains(e.target)) spent = true; // the tabs themselves scroll first
    if (spent || (move && move.from)) return;
    sum += e.deltaX;
    const way = sum > 0 ? 1 : -1;
    const next = list[list.findIndex((x) => x.name === now.name) + way];
    if (!next) return void tabsAt(Math.min(0.22, (Math.abs(sum) / REACH) * 0.3), way); // the last one: it gives a little, no more
    if (!move || move.name !== next.name) {
      move = { name: next.name, look: next.look, way, p: 0, led: newtabUp };
      pill(next.name);
    }
    move.p = Math.min(1, Math.abs(sum) / REACH);
    tabsAt(move.p, way);
    if (move.led) api.blendSpace({ way, move: move.p });
    if (move.p < DECIDED) return void paint();
    spent = true;
    const step = () => api.stepWorkspace(way);
    if (move.led) move.after = step; // the page shows the wave itself, and is changed once it's through
    else step();
    go(1, WAVE);
  }, { passive: true });

  // ---- its name, for a moment

  let timer = null;
  function hidePill(after = 0) {
    clearTimeout(timer);
    timer = setTimeout(() => $('spacepill').classList.remove('on'), after);
  }
  function pill(name) {
    const dots = el('span');
    for (const x of list) {
      const dot = el('i', x.name === name ? 'here' : '');
      if (x.look) dot.style.setProperty('--c', spaceLook.tones(x.look, dark.matches).accent);
      dots.append(dot);
    }
    $('spacepill').replaceChildren(document.createTextNode(name), dots);
    $('spacepill').classList.add('on');
    clearTimeout(timer);
  }
  api.onWorkspaceShown(({ name, way }) => {
    pill(name);
    hidePill(1300);
    // the tabs of the new space come in from its side
    tabsAt(0);
    if (!calm.matches && way) tabs.animate([{ transform: `translateX(${way * 40}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: SPRING });
  });

  // ---- where the pages are, there is nothing to paint (and with a popup open the page shows through)

  function holes(frames) {
    const R = 11;
    const hole = ({ x, y, width: w, height: h }) => `M${x + 1 + R} ${y + 1}h${w - 2 - 2 * R}a${R} ${R} 0 0 1 ${R} ${R}v${h - 2 - 2 * R}a${R} ${R} 0 0 1 ${-R} ${R}h${2 * R + 2 - w}a${R} ${R} 0 0 1 ${-R} ${-R}v${2 * R + 2 - h}a${R} ${R} 0 0 1 ${R} ${-R}z`;
    canvas.style.clipPath = `path(evenodd, "M0 0H9999V9999H0Z ${(frames || []).filter((f) => f.width > 40 && f.height > 40).map(hole).join(' ')}")`;
  }
  api.onPageFrames(holes);
  window.addEventListener('resize', paint);
  dark.addEventListener('change', () => { if (now) { colors(now.look); paint(); } });

  return { update, get now() { return now; }, get move() { return move; } };
})();
