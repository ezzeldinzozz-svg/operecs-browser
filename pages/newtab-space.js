'use strict';

// The space's look on the new tab page (lib/spaces.js): its part of the picture that runs through the
// whole window, and the panel where the look is chosen, for this space alone.

(() => {
  const canvas = document.getElementById('space');
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const WAVE = 620; // as in ui/spaces.js
  const $ = (id) => document.getElementById(id);
  let draw = null;
  let me = null; // { name, fixed, look, move, frame }
  let blend = null; // { look, way, move }
  let edge = { x: 0, y: 0, w: 0, h: 0 }; // what of the window lies around this page

  // ---- painting

  function paint() {
    if (!me || document.hidden) return;
    const from = me.wave ? me.wave.from : me.look;
    const next = me.wave ? { next: me.look, move: me.wave.p, way: me.wave.way } : blend ? { next: blend.look, move: blend.move, way: blend.way } : {};
    const picture = !!(me.look && me.look.image);
    const any = !picture && !!(from || me.look || next.next);
    canvas.hidden = !any;
    document.body.classList.toggle('look', !!me.look);
    if (!any) return;
    draw ||= spaceLook.painter(canvas);
    if (draw) draw({ look: from, ...next, dark: dark.matches, win: [innerWidth + edge.w, innerHeight + edge.h], at: [edge.x, edge.y], size: [innerWidth, innerHeight] });
  }
  const KEYS = ['--accent', '--accent-text', '--accent-soft', '--accent-line', '--glow', '--bg'];
  function colors() {
    const { style, dataset } = document.documentElement;
    if (!me.look) return KEYS.forEach((k) => style.removeProperty(k));
    const t = spaceLook.tones(me.look, dark.matches);
    const own = (dataset.accent || 'violet') === 'violet';
    const values = [t.accent, t.accentText, `rgba(${t.accentRgb}, .16)`, `rgba(${t.accentRgb}, .34)`, `rgba(${t.accentRgb}, .2)`, t.canvas];
    KEYS.forEach((k, i) => (own || k === '--bg' ? style.setProperty(k, values[i]) : style.removeProperty(k)));
  }

  function show(next) {
    const old = me;
    me = next;
    if (!me) return;
    blend = null;
    edge = { x: me.frame.x, y: me.frame.y, w: me.frame.W - me.frame.width, h: me.frame.H - me.frame.height };
    const since = me.move ? Date.now() - me.move.at : WAVE;
    if (me.move && since < WAVE && !calm.matches) {
      me.wave = { from: me.move.from, way: me.move.way, p: 0 };
      const step = () => {
        if (me !== next) return;
        const k = Math.min(1, (Date.now() - next.move.at) / WAVE);
        next.wave.p = 1 - (1 - k) ** 3;
        if (k === 1) next.wave = null;
        paint();
        if (k < 1) requestAnimationFrame(step);
      };
      step();
    }
    colors();
    paint();
    document.dispatchEvent(new CustomEvent('space', { detail: { image: (me.look || {}).image !== ((old && old.look) || {}).image || !old } }));
    if (!$('customize-panel').hidden) fill();
  }
  browserAPI.onSpaceLook(show);
  browserAPI.onSpaceBlend((b) => { blend = b; paint(); });
  browserAPI.space().then(show);
  window.addEventListener('resize', paint);
  document.addEventListener('visibilitychange', () => (document.hidden ? (canvas.width = canvas.height = 1) : browserAPI.space().then(show))); // (out of sight it needs no memory)
  dark.addEventListener('change', () => { if (me) { colors(); paint(); fill(); } });

  // ---- choosing

  const small = document.createElement('canvas');
  let paintSmall = null;
  // A swatch is a small window painted in that look
  function swatch(look, wide, high) {
    const c = document.createElement('canvas');
    const k = Math.min(2, devicePixelRatio || 1);
    c.width = wide * k;
    c.height = high * k;
    paintSmall ||= spaceLook.painter(small);
    if (paintSmall) {
      paintSmall({ look, dark: dark.matches, win: [wide, high], size: [wide, high] });
      c.getContext('2d').drawImage(small, 0, 0, c.width, c.height);
    }
    return c;
  }
  let sending = 0;
  let waiting = null;
  function set(look) { // at once here, and to the rest of the window as often as it can follow
    me.look = look;
    colors();
    paint();
    waiting = [look];
    sending ||= requestAnimationFrame(async () => {
      const [next] = waiting;
      waiting = null;
      await browserAPI.setSpaceLook(next);
      sending = 0;
      if (waiting) set(waiting[0]);
    });
  }
  const same = (a, b) => !!a && !!b && a.color === b.color && a.texture === b.texture && !a.image;
  function pick(label, on, content, act) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'look-pick';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.setAttribute('aria-pressed', String(!!on));
    b.append(content);
    b.addEventListener('click', act);
    return b;
  }
  const icon = (d) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', d);
    svg.append(p);
    return svg;
  };
  const NAMES = { clear: 'Smooth', grain: 'Grain', blocks: 'Blocks', lines: 'Lines', dots: 'Dots', contours: 'Contours' };

  function fill() {
    if (!me) return;
    const { look } = me;
    if (document.activeElement !== $('space-name')) $('space-name').value = me.name;
    $('space-name').disabled = me.fixed;
    const mine = look && !look.image && !spaceLook.PRESETS.some((p) => same(p, look));
    $('looks').replaceChildren(
      pick('No look', !look, icon('M3.5 12.5l9-9'), () => { set(null); $('space').hidden = true; browserAPI.space().then(show); fill(); }),
      ...spaceLook.PRESETS.map((p) => pick(p.name, look && !look.image && p.color === look.color, swatch(p, 56, 40), () => { set({ color: p.color, texture: p.texture, strength: p.strength }); fill(); })),
      pick('Another color', mine && !spaceLook.PRESETS.some((p) => p.color === look.color), icon('M8 3.500v9M3.500 8h9'), () => $('custom-color').click()),
      pick('A picture', look && look.image, icon('M2.500 4.500a1.250 1.250 0 0 1 1.250-1.250h8.500a1.250 1.250 0 0 1 1.250 1.250v7a1.250 1.250 0 0 1-1.250 1.250h-8.500a1.250 1.250 0 0 1-1.250-1.250zM3 11.500l3-3 2.250 2.250 1.750-1.750 3 3M10.250 6.250h.01'), () => browserAPI.chooseSpaceImage()),
      pick('Surprise me', false, icon('M8 2.500l1.300 4.200 4.200 1.300-4.200 1.300L8 13.500 6.700 9.300 2.500 8l4.200-1.300z'), () => {
        const h = Math.random() * 360;
        const c = Object.assign(document.createElement('canvas').getContext('2d'), { fillStyle: `hsl(${h} ${45 + Math.random() * 45}% ${45 + Math.random() * 18}%)` }).fillStyle;
        set({ color: c, texture: spaceLook.TEXTURES[1 + Math.floor(Math.random() * 5)], strength: 50 + Math.floor(Math.random() * 30) });
        fill();
      }),
    );
    const paintable = look && !look.image;
    $('look-more').hidden = !paintable;
    if (!paintable) return;
    $('custom-color').value = look.color;
    $('textures').replaceChildren(...spaceLook.TEXTURES.map((texture) => pick(NAMES[texture], look.texture === texture, swatch({ ...look, texture, strength: Math.max(70, look.strength) }, 36, 36), () => { set({ ...me.look, texture }); fill(); })));
    $('look-strength').value = look.strength;
  }
  document.addEventListener('customize', fill);
  $('custom-color').addEventListener('input', (e) => set({ texture: 'grain', strength: 62, ...(me.look && !me.look.image ? me.look : {}), color: e.target.value }));
  $('custom-color').addEventListener('change', fill);
  $('look-strength').addEventListener('input', (e) => set({ ...me.look, strength: Number(e.target.value) }));
  $('space-name').addEventListener('change', async (e) => {
    if (!(await browserAPI.renameSpace(e.target.value))) e.target.value = me.name;
  });
})();
