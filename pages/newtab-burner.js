'use strict';

// The new tab page in a burner tab (the class comes with the page: lib/burner.js): the search box over
// a bed of embers. They glow in blocks, breathe, wake where the pointer is, and throw sparks when you type.
if (document.body.classList.contains('burner')) (() => {
  document.title = 'Burner Tab';
  const note = document.createElement('p');
  note.className = 'burner-note';
  note.append('Nothing here is kept.', document.createElement('br'), 'Close the tab and its cookies, history and permissions burn with it.');
  document.getElementById('f').after(note);

  const canvas = document.createElement('canvas');
  canvas.id = 'embers';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.prepend(canvas);
  const g = canvas.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const B = 15; // a block, with its gap
  const ROWS = 15;
  let cols = 0;
  let seeds = [];
  let sparks = [];
  let pointer = { x: -999, y: -999, warm: 0 };
  let puff = 0;

  function size() {
    const k = Math.min(2, devicePixelRatio || 1);
    canvas.width = innerWidth * k;
    canvas.height = (ROWS * B + 260) * k;
    canvas.style.height = `${ROWS * B + 260}px`;
    g.setTransform(k, 0, 0, k, 0, 0);
    cols = Math.ceil(innerWidth / B) + 1;
    seeds = Array.from({ length: cols * ROWS }, () => Math.random());
  }
  const wave = (x, t) => 0.5 + 0.22 * Math.sin(x * 0.21 + t * 0.5) + 0.16 * Math.sin(x * 0.083 - t * 0.31 + 2) + 0.12 * Math.sin(x * 0.47 + t * 0.9 + 5);
  const STOPS = [[0, [70, 14, 6]], [0.35, [168, 38, 10]], [0.65, [255, 104, 36]], [0.88, [255, 178, 84]], [1, [255, 236, 190]]];
  function color(h, a) {
    const i = Math.max(1, STOPS.findIndex(([at]) => at >= h));
    const [[a0, c0], [a1, c1]] = [STOPS[i - 1], STOPS[i]];
    const u = (h - a0) / (a1 - a0);
    return `rgba(${c0.map((c, n) => Math.round(c + (c1[n] - c) * u)).join(',')},${a})`;
  }

  let last = 0;
  function draw(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    const t = now / 1000;
    const W = innerWidth;
    const H = ROWS * B + 260;
    const top = innerHeight - H;
    g.clearRect(0, 0, W, H);
    const glow = g.createLinearGradient(0, H, 0, H - 300);
    glow.addColorStop(0, dark.matches ? 'rgba(255, 92, 30, .20)' : 'rgba(255, 120, 50, .20)');
    glow.addColorStop(1, 'rgba(255, 92, 30, 0)');
    g.fillStyle = glow;
    g.fillRect(0, 0, W, H);
    pointer.warm *= 0.96;
    puff *= 0.93;
    for (let x = 0; x < cols; x++) {
      const near = Math.exp(-(((x + 0.5) * B - pointer.x) ** 2) / 14000) * pointer.warm;
      const high = (wave(x, t) * 0.75 + 0.12 + near * 0.55 + puff * 0.3) * ROWS * 0.72;
      for (let y = 0; y < ROWS; y++) { // from the ground up
        const s = seeds[y * cols + x];
        const left = high - y - s * 3.2;
        if (left <= 0) continue;
        const beat = 0.5 + 0.5 * Math.sin(t * (0.7 + s * 1.9) + s * 40);
        const h = Math.min(1, Math.max(0, (left / ROWS) * 1.15 + beat * 0.26 - y * 0.022 + near * 0.25 + puff * 0.2));
        const a = Math.min(1, left * 0.55) * (0.35 + 0.65 * h);
        const w = (B - 3) * Math.min(1, 0.45 + left * 0.3);
        g.fillStyle = color(h, a);
        g.beginPath();
        g.roundRect(x * B + (B - w) / 2, H - (y + 1) * B + (B - w) / 2, w, w, 2);
        g.fill();
        if (y > 2 && left < 1.4 && Math.random() < dt * (0.028 + near * 0.35 + puff * 1.4)) sparks.push({ x: (x + 0.5) * B, y: H - (y + 1) * B, vx: (Math.random() - 0.5) * 26, vy: -40 - Math.random() * 90, s: 2 + Math.random() * 4, age: 0, life: 1.4 + Math.random() * 1.8, n: Math.random() * 9 });
      }
    }
    sparks = sparks.filter((p) => (p.age += dt) < p.life).slice(-240);
    for (const p of sparks) {
      const u = p.age / p.life;
      p.x += (p.vx + Math.sin(p.age * 3 + p.n) * 22) * dt;
      p.y += p.vy * dt * (1 - u * 0.4);
      const w = p.s * (1 - u * 0.7);
      g.fillStyle = color(1 - u * 0.8, (1 - u) ** 1.4);
      g.fillRect(p.x - w / 2, p.y - w / 2, w, w);
    }
    canvas.dataset.top = String(Math.round(top));
    if (!calm.matches && !document.hidden) requestAnimationFrame(draw);
  }
  addEventListener('resize', () => { size(); if (calm.matches) draw(4000); });
  addEventListener('pointermove', (e) => { pointer = { x: e.clientX, y: e.clientY, warm: Math.min(1, pointer.warm + 0.08) }; }, { passive: true });
  document.getElementById('q').addEventListener('input', () => { puff = Math.min(1, puff + 0.45); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden && !calm.matches) requestAnimationFrame(draw); });
  size();
  if (calm.matches) draw(4000);
  else requestAnimationFrame(draw);
})();
