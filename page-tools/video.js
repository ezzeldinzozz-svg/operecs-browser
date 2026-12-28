'use strict';

// Video tools (lib/video.js): the video as a strip of film along the bottom of the page. Its pictures
// come as the video plays, or all at once where the video is a file or the site has them ready. Speed is
// a tape to pull, a loop opens the strip up around itself, a frame is saved at its full size, and a
// moment gets a note that leads back to it. Also skips the parts others marked as advertising.

const { bar, button, calm, clamp, icon, layer, make, spring } = require('./kit');
const { ipc } = globalThis.operecsPage;

const ICONS = {
  play: ['M5 3.250v9.500l7.750-4.750z'],
  pause: ['M5.500 3.500v9M10.500 3.500v9'],
  loop: ['M3 7.500V6.250a2 2 0 0 1 2-2h7.500M10.250 2l2.500 2.250-2.500 2.250M13 8.500v1.250a2 2 0 0 1-2 2H3.500M5.750 14l-2.500-2.250 2.500-2.250'],
  moment: ['M3 3.250h10v7.500H8.500L5.500 13v-2.250H3z'],
  frame: ['M2.750 5V2.750H5M11 2.750h2.250V5M13.250 11v2.250H11M5 13.250H2.750V11', 'M6 8a2 2 0 1 0 4 0 2 2 0 1 0-4 0'],
  skip: ['M3.500 3.750v8.500L9.500 8zM12.250 3.750v8.500'],
  close: ['m4 4 8 8M12 4l-8 8'],
};

const CSS = `
  :host { display: block !important; }
  .film { position: fixed; bottom: 24px; left: 50%; translate: -50% 0; width: min(880px, calc(100vw - 32px)); padding: 8px 8px 7px; border-radius: 16px; background: #0c0b10; color: #f2eff6; border: 1px solid rgba(242, 239, 246, .16); box-shadow: 0 30px 80px -16px rgba(0, 0, 0, .75), 0 2px 8px rgba(0, 0, 0, .3); font-size: 13.5px; line-height: 20px; pointer-events: auto; cursor: default; user-select: none; animation: rise .4s cubic-bezier(.2, .9, .25, 1.06); transition: opacity .3s, transform .3s; }
  .film.rest { opacity: 0; transform: translateY(14px); pointer-events: none; }
  .strip { position: relative; height: 60px; cursor: pointer; touch-action: none; }
  .strip canvas { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 9px; }
  .head { position: absolute; top: -4px; bottom: -4px; left: 0; width: 2px; margin-left: -1px; border-radius: 1px; background: #fff; box-shadow: 0 0 0 1px rgba(7, 5, 12, .35); pointer-events: none; }
  .head::before { content: ''; position: absolute; left: -4px; top: -3px; width: 10px; height: 10px; border-radius: 2.5px; background: #9b6cff; box-shadow: 0 0 0 1.5px #fff; }
  .peek { position: absolute; top: 0; bottom: 0; left: 0; width: 1px; background: rgba(255, 255, 255, .7); pointer-events: none; opacity: 0; transition: opacity .12s; }
  .peek span { position: absolute; bottom: calc(100% + 10px); left: 0; translate: -50% 0; padding: 3px 8px; border-radius: 6px; background: #f2eff6; color: #0b0614; font: 500 12px/16px ui-monospace, Menlo, monospace; }
  .strip:hover .peek { opacity: 1; }
  .loop { position: absolute; top: 0; bottom: 0; left: 0; border-radius: 9px; box-shadow: inset 0 0 0 2px #9b6cff; pointer-events: none; }
  .grip { position: absolute; top: 0; bottom: 0; left: 0; width: 26px; margin-left: -13px; cursor: ew-resize; touch-action: none; }
  .grip::before { content: ''; position: absolute; left: 7px; top: 0; bottom: 0; width: 12px; border-radius: 4px; background: #9b6cff; transition: background .14s; }
  .grip::after { content: ''; position: absolute; left: 12px; top: 22px; bottom: 22px; width: 2px; border-radius: 1px; background: #fff; }
  .grip:hover::before { background: #b08aff; }
  .grip:focus-visible { outline: 2px solid #fff; border-radius: 6px; }
  .moment { position: absolute; top: -9px; left: 0; width: 18px; height: 18px; margin-left: -9px; padding: 0; border-radius: 0; background: none; }
  .moment::before { content: ''; width: 10px; height: 10px; margin: auto; border-radius: 2.5px; background: #ffd166; box-shadow: 0 0 0 1.5px #0c0b10; transition: scale .18s cubic-bezier(.2, 1.7, .4, 1); }
  .moment:hover { background: none; } .moment:hover::before { scale: 1.45; }
  .moment.new::before { animation: land .5s cubic-bezier(.2, 1.6, .4, 1); }
  @keyframes land { from { scale: 4; opacity: 0; translate: 0 -26px; } }
  .deck { display: flex; align-items: center; gap: 6px; padding-top: 8px; }
  .deck button { padding: 0 11px; }
  .deck button.icon { width: 34px; padding: 0; justify-content: center; }
  .deck button.on { background: #7c4dff; color: #fff; } .deck button.on:hover { background: #8f66ff; }
  .deck .play { background: #f2eff6; color: #0b0614; } .deck .play:hover { background: #fff; }
  .deck .play svg { stroke-width: 2; } .deck .play.go svg { fill: currentColor; stroke-width: 1.5; }
  .clock { padding: 0 6px 0 4px; font: 500 13px/20px ui-monospace, Menlo, monospace; white-space: nowrap; font-variant-numeric: tabular-nums; }
  .clock span { font: inherit; color: #a8a3b2; }
  .gap { flex: 1; }
  .speed { display: flex; align-items: center; gap: 2px; height: 34px; border-radius: 9px; background: rgba(242, 239, 246, .06); }
  .speed canvas { width: 158px; height: 34px; cursor: ew-resize; touch-action: none; }
  .deck .speed button { width: 62px; padding: 0; justify-content: center; background: none; font: 500 13px/20px ui-monospace, Menlo, monospace; }
  .deck .speed button:hover { background: rgba(242, 239, 246, .12); }
  .up { position: absolute; bottom: calc(100% + 14px); left: 0; border-radius: 14px; background: #0c0b10; border: 1px solid rgba(242, 239, 246, .16); box-shadow: 0 24px 60px -12px rgba(0, 0, 0, .65); animation: pop .3s cubic-bezier(.2, 1.25, .35, 1); }
  @keyframes pop { from { opacity: 0; scale: .9; translate: 0 10px; } }
  .card { width: 340px; }
  .card .top { display: flex; gap: 12px; padding: 10px 10px 4px; }
  .card canvas { flex: none; width: 112px; height: 63px; border-radius: 7px; background: #1a1820; }
  .card textarea { flex: 1; min-width: 0; min-height: 63px; max-height: 180px; padding: 1px 0; border: 0; background: none; color: #f2eff6; font-size: 15px; line-height: 21px; resize: none; outline: 0; field-sizing: content; }
  .card textarea::placeholder { color: #948fa0; }
  .card .foot { display: flex; align-items: center; gap: 6px; padding: 6px; }
  .card .foot span { flex: 1; padding-left: 6px; color: #a8a3b2; font: 500 12.5px/16px ui-monospace, Menlo, monospace; }
  .tell { display: flex; align-items: center; gap: 6px; left: 50%; translate: -50% 0; padding: 6px; white-space: nowrap; }
  .tell span { padding: 0 10px; font-weight: 500; }
  .tell p { max-width: 380px; padding: 6px 10px; white-space: normal; color: #d3cedd; font-size: 13.5px; line-height: 19px; }
  @keyframes pop-mid { from { opacity: 0; scale: .92; } } .tell { animation-name: pop-mid; }
  .flash { position: fixed; left: 0; top: 0; pointer-events: none; border-radius: 6px; background: #fff; }
  .print { position: fixed; left: 0; top: 0; pointer-events: none; border-radius: 6px; box-shadow: 0 0 0 5px #fff, 0 24px 70px rgba(0, 0, 0, .55); transform-origin: 0 0; }
  .words { display: contents; }
  @media (max-width: 760px) { .words { display: none; } .deck button { padding: 0 9px; } .speed canvas { width: 96px; } }
  @media (max-width: 520px) { .speed canvas { display: none; } .clock span { display: none; } .strip { height: 46px; } .film { bottom: 10px; width: calc(100vw - 16px); } }
`;

const time = (s, exact = false) => {
  const n = Math.max(0, Number.isFinite(s) ? s : 0);
  const [h, m, x] = [Math.floor(n / 3600), Math.floor(n / 60) % 60, Math.floor(n % 60)];
  return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(x).padStart(2, '0')}${exact ? `.${Math.floor((n % 1) * 10)}` : ''}`;
};
const size = (v) => { const r = v.getBoundingClientRect(); return r.width * r.height; };
const best = () => [...document.querySelectorAll('video')].filter((v) => v.readyState >= 1 && size(v) > 5000).sort((a, b) => (!b.paused - !a.paused) || size(b) - size(a))[0] || null;
const writing = () => { const a = document.activeElement; return !!a && (a.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)); };
function copyOf(source, w, h, [sx, sy, sw, sh] = []) { // drawn to fill w × h
  const c = document.createElement('canvas');
  c.width = Math.round(w);
  c.height = Math.round(h);
  const [iw, ih] = [sw || source.videoWidth || source.width, sh || source.videoHeight || source.height];
  const k = Math.max(c.width / iw, c.height / ih);
  const [cw, ch] = [c.width / k, c.height / k];
  c.getContext('2d').drawImage(source, (sx || 0) + (iw - cw) / 2, (sy || 0) + (ih - ch) / 2, cw, ch, 0, 0, c.width, c.height);
  return c;
}

// The pictures of the strip: what was seen, and what can be had without playing
function album(v, fresh) {
  const all = []; // { t, c }, by time
  const tried = new Set();
  let board = null; // pictures the site keeps ready: { count, every, cols, rows, w, h, sheets: [url] }
  const sheets = new Map();
  let twin = null; // the same file, muted and out of sight, to look ahead in
  let looking = null;
  const queue = [];
  const near = (t, within) => {
    let a = 0;
    let b = all.length;
    while (a < b) { const m = (a + b) >> 1; if (all[m].t < t) a = m + 1; else b = m; }
    const x = [all[a - 1], all[a]].filter(Boolean).sort((p, q) => Math.abs(p.t - t) - Math.abs(q.t - t))[0];
    return x && Math.abs(x.t - t) <= within ? x : null;
  };
  const put = (t, c) => {
    all.push({ t, c, at: performance.now() });
    all.sort((a, b) => a.t - b.t);
    if (all.length > 260) all.splice(all.indexOf([...all].sort((a, b) => a.at - b.at)[0]), 1);
    fresh();
  };
  const small = (source, cut) => copyOf(source, 220, 220 / ratio(), cut);
  const ratio = () => (v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : 16 / 9);
  function next() {
    if (looking || !twin || !queue.length) return;
    looking = queue.shift();
    twin.currentTime = looking.t;
  }
  function lookAhead() {
    if (twin || navigator.connection?.saveData || !/^https?:/.test(v.currentSrc) || /\.m3u8|\.mpd/i.test(v.currentSrc) || !Number.isFinite(v.duration)) return;
    twin = document.createElement('video');
    Object.assign(twin, { muted: true, preload: 'auto', playsInline: true });
    if (v.crossOrigin !== null) twin.crossOrigin = v.crossOrigin;
    twin.addEventListener('seeked', () => {
      if (!looking) return;
      try { put(looking.t, small(twin)); } catch { /* not a picture yet */ }
      looking = null;
      next();
    });
    twin.addEventListener('error', () => { queue.length = 0; looking = null; });
    twin.src = v.currentSrc;
  }
  return {
    ratio, near,
    seen(within) { if (v.readyState >= 2 && !v.seeking && !near(v.currentTime, within)) try { put(v.currentTime, small(v)); } catch { /* not a picture yet */ } },
    ready(b) { board = b; tried.clear(); fresh(); },
    want(t, within) { // a picture around this time, if there is a way to get one
      const id = `${t.toFixed(2)}`;
      if (tried.has(id)) return;
      tried.add(id);
      if (board && within >= board.every / 3) {
        const n = clamp(Math.round(t / board.every), 0, board.count - 1);
        const each = board.cols * board.rows;
        const url = board.sheets[Math.floor(n / each)];
        if (!url) return;
        if (!sheets.has(url)) sheets.set(url, new Promise((yes, no) => { const i = new Image(); i.onload = () => yes(i); i.onerror = no; i.src = url; }));
        sheets.get(url).then((i) => {
          const at = n % each;
          put(t, small(i, [(at % board.cols) * board.w, Math.floor(at / board.cols) * board.h, board.w, board.h]));
        }, () => {});
        return;
      }
      lookAhead();
      if (twin && queue.length < 80) { queue.push({ t }); next(); }
    },
    end() { queue.length = 0; if (twin) { twin.removeAttribute('src'); twin.load(); } },
  };
}

function video(_options, ended) {
  let v = best();
  let card = null;
  let told = null;
  const l = layer({ css: CSS, keys: (e) => onKey(e) });
  const finish = () => { l.close(); ended(); };
  if (!v) {
    bar(l, 'There is no video on this page', button('Close', finish));
    const t = setTimeout(finish, 3500);
    l.onClose(() => clearTimeout(t));
    return () => l.close();
  }
  // above everything, a video that fills the screen too
  l.host.popover = 'manual';
  const raise = () => { try { if (l.host.matches(':popover-open')) l.host.hidePopover(); l.host.showPopover(); } catch { /* a page being taken down */ } };
  raise();
  document.addEventListener('fullscreenchange', raise);

  let info = { moments: [], skip: null, board: null, keep: true };
  let parts = []; // advertising others have marked: [from, to]
  let view = [0, 1];
  let loop = null;
  let dirty = true;
  let step = 1 / 30;
  const length = () => (Number.isFinite(v.duration) ? v.duration : Math.max(v.currentTime + 1, v.seekable.length ? v.seekable.end(v.seekable.length - 1) : 1));

  const film = make('div', 'film');
  film.setAttribute('role', 'toolbar');
  film.setAttribute('aria-label', 'Video tools');
  const strip = make('div', 'strip');
  const canvas = make('canvas');
  const head = make('div', 'head');
  const peek = make('div', 'peek');
  const peekAt = make('span');
  peek.append(peekAt);
  const range = make('div', 'loop');
  const grips = [0, 1].map((n) => {
    const g = make('div', 'grip');
    g.tabIndex = 0;
    g.setAttribute('role', 'slider');
    g.setAttribute('aria-label', n ? 'End of the loop' : 'Start of the loop');
    return g;
  });
  range.hidden = grips[0].hidden = grips[1].hidden = true;
  strip.append(canvas, range, peek, head, ...grips);
  strip.setAttribute('role', 'slider');
  strip.setAttribute('aria-label', 'Where the video is');
  let pictures = album(v, () => (dirty = true));

  const xOf = (t) => ((t - view[0]) / (view[1] - view[0])) * strip.clientWidth;
  const tOf = (x) => clamp(view[0] + (x / strip.clientWidth) * (view[1] - view[0]), 0, length());

  // ---- the strip
  function draw() {
    const [w, h] = [strip.clientWidth, strip.clientHeight];
    if (!w) return;
    const k = devicePixelRatio;
    if (canvas.width !== Math.round(w * k) || canvas.height !== Math.round(h * k)) { canvas.width = Math.round(w * k); canvas.height = Math.round(h * k); }
    const c = canvas.getContext('2d');
    c.setTransform(k, 0, 0, k, 0, 0);
    c.fillStyle = '#07060a';
    c.fillRect(0, 0, w, h);
    const n = Math.max(2, Math.round(w / clamp(h * pictures.ratio(), 34, 150)));
    const each = w / n;
    const span = (view[1] - view[0]) / n;
    for (let i = 0; i < n; i++) {
      const t = view[0] + (i + 0.5) * span;
      const p = pictures.near(t, span * 0.75) || (pictures.want(t, span), pictures.near(t, span * 3));
      const x = i * each;
      if (!p) { c.fillStyle = i % 2 ? '#16141c' : '#131118'; c.fillRect(x, 0, each - 1, h); continue; }
      const age = calm() ? 1 : Math.min(1, (performance.now() - p.at) / 420);
      const s = Math.max((each - 1) / p.c.width, h / p.c.height);
      const [sw, sh] = [(each - 1) / s, h / s];
      c.globalAlpha = age;
      c.drawImage(p.c, (p.c.width - sw) / 2, (p.c.height - sh) / 2, sw, sh, x, 0, each - 1, h);
      c.globalAlpha = 1;
      if (age < 1) dirty = true;
    }
    c.fillStyle = 'rgba(7, 5, 12, .5)'; // what is still to come lies in the shade
    const now = clamp(xOf(v.currentTime), 0, w);
    c.fillRect(now, 0, w - now, h);
    if (loop) { c.fillStyle = 'rgba(7, 5, 12, .55)'; c.fillRect(0, 0, Math.max(0, xOf(loop[0])), h); c.fillRect(xOf(loop[1]), 0, w, h); }
    for (const [a, b] of parts) { // hatched: skipped
      const [x1, x2] = [clamp(xOf(a), 0, w), clamp(xOf(b), 0, w)];
      if (x2 - x1 < 1) continue;
      c.save();
      c.beginPath();
      c.rect(x1, 0, x2 - x1, h);
      c.clip();
      c.fillStyle = 'rgba(7, 5, 12, .62)';
      c.fillRect(x1, 0, x2 - x1, h);
      c.strokeStyle = 'rgba(255, 255, 255, .34)';
      c.lineWidth = 1.5;
      c.beginPath();
      for (let x = x1 - h; x < x2; x += 7) { c.moveTo(x, h); c.lineTo(x + h, 0); }
      c.stroke();
      c.restore();
    }
  }
  let zoom = null;
  function look(to) { // the strip opens up around a part, or closes to the whole
    if (zoom) zoom.stop();
    const from = [...view];
    const [w0, w1] = [from[1] - from[0], to[1] - to[0]];
    zoom = spring(([p]) => {
      const f = p / 1000;
      const w = w0 * (w1 / w0) ** f;
      const s = Math.abs(w1 - w0) < 1e-6 ? f : (w - w0) / (w1 - w0);
      view = [from[0] + (to[0] - from[0]) * s, from[0] + (to[0] - from[0]) * s + w];
      dirty = true;
    }, 190, 27);
    zoom.to([0], true);
    zoom.to([1000]);
  }
  const whole = () => [0, Math.max(0.5, length())];

  // ---- speed: a tape under a fixed mark
  const speed = make('div', 'speed');
  const tape = make('canvas');
  tape.tabIndex = 0;
  tape.setAttribute('role', 'slider');
  tape.setAttribute('aria-label', 'Speed');
  const rate = button('1\u00d7', () => setRate(v.playbackRate === 1 ? lastRate : 1), { title: 'Back to 1\u00d7, and again to where it was' });
  speed.append(tape, rate);
  let lastRate = 1.5;
  let shownRate = v.playbackRate;
  const EACH = 78; // pixels for 1×
  const slide = spring(([x]) => {
    shownRate = x / 100;
    const [w, h, k] = [tape.clientWidth, tape.clientHeight, devicePixelRatio];
    if (!w) return;
    tape.width = w * k;
    tape.height = h * k;
    const c = tape.getContext('2d');
    c.scale(k, k);
    c.textAlign = 'center';
    c.font = "500 10.5px ui-monospace, Menlo, monospace";
    for (let i = 1; i <= 160; i++) {
      const r = i / 10;
      const px = w / 2 + (r - shownRate) * EACH;
      if (px < -20 || px > w + 20) continue;
      const fade = 1 - (Math.abs(px - w / 2) / (w / 2)) ** 1.6;
      const main = i % 5 === 0;
      c.fillStyle = `rgba(242, 239, 246, ${Math.max(0, fade) * (main ? 0.85 : 0.32)})`;
      c.fillRect(px - 0.5, h - 6 - (main ? 9 : 5), 1, main ? 9 : 5);
      if (main) c.fillText(String(r), px, 13);
    }
    c.fillStyle = '#9b6cff';
    c.beginPath();
    c.roundRect(w / 2 - 1.25, h - 19, 2.5, 15, 1);
    c.fill();
  }, 520, 40);
  function showRate(jump = false) {
    const r = v.playbackRate;
    rate.lastChild.textContent = `${Number(r.toFixed(2))}\u00d7`;
    tape.setAttribute('aria-valuenow', r.toFixed(2));
    slide.to([r * 100], jump);
  }
  function setRate(r, jump = false) {
    const next = clamp(Math.round(r * 100) / 100, 0.1, 16);
    if (next !== 1) lastRate = next;
    v.preservesPitch = true;
    v.playbackRate = next;
    showRate(jump);
  }
  let pull = null;
  tape.addEventListener('pointerdown', (e) => { if (!e.isTrusted) return; tape.setPointerCapture(e.pointerId); pull = { x: e.clientX, r: v.playbackRate, moved: false }; });
  tape.addEventListener('pointermove', (e) => {
    if (!pull) return;
    if (Math.abs(e.clientX - pull.x) > 3) pull.moved = true;
    if (!pull.moved) return;
    const raw = pull.r - (e.clientX - pull.x) / EACH;
    const stop = Math.round(raw * 4) / 4;
    setRate(Math.abs(raw - stop) < 0.035 ? stop : Math.round(raw * 20) / 20, true); // it catches at the quarters
  });
  tape.addEventListener('pointerup', (e) => {
    if (pull && !pull.moved) { const r = tape.getBoundingClientRect(); setRate(Math.round((v.playbackRate + (e.clientX - r.x - r.width / 2) / EACH) * 10) / 10); }
    pull = null;
  });
  let rolled = 0;
  tape.addEventListener('wheel', (e) => { e.preventDefault(); rolled += e.deltaX || -e.deltaY; const n = Math.trunc(rolled / 8); if (n) { rolled -= n * 8; setRate(v.playbackRate + n * 0.05, true); } }, { passive: false });

  // ---- going somewhere
  const go = (t) => { v.currentTime = clamp(t, 0, length()); dirty = true; };
  const play = () => (v.paused ? v.play().catch(() => {}) : v.pause());
  let scrub = null;
  strip.addEventListener('pointerdown', (e) => {
    if (!e.isTrusted || e.button || e.target.closest('.grip, .moment')) return;
    strip.setPointerCapture(e.pointerId);
    scrub = { was: !v.paused };
    go(tOf(e.clientX - strip.getBoundingClientRect().x));
  });
  strip.addEventListener('pointermove', (e) => {
    const x = e.clientX - strip.getBoundingClientRect().x;
    peek.style.transform = `translateX(${clamp(x, 0, strip.clientWidth)}px)`;
    peekAt.textContent = time(tOf(x), view[1] - view[0] < 90);
    if (scrub) { if (scrub.was && !v.paused) v.pause(); go(tOf(x)); }
  });
  strip.addEventListener('pointerup', () => { if (scrub && scrub.was) v.play().catch(() => {}); scrub = null; });
  strip.addEventListener('wheel', (e) => { // two fingers move along the strip; pinching opens it
    e.preventDefault();
    if (zoom) zoom.stop();
    const all = whole()[1];
    const w = view[1] - view[0];
    if (e.ctrlKey) {
      const t = tOf(e.clientX - strip.getBoundingClientRect().x);
      const next = clamp(w * Math.exp(e.deltaY * 0.012), Math.min(2, all), all);
      const a = clamp(t - ((t - view[0]) / w) * next, 0, all - next);
      view = [a, a + next];
    } else {
      const a = clamp(view[0] + ((e.deltaX || e.deltaY) / strip.clientWidth) * w, 0, all - w);
      view = [a, a + w];
    }
    dirty = true;
  }, { passive: false });

  // ---- a loop
  const loopButton = button('', () => toggleLoop(), { draw: ICONS.loop, title: 'Repeat a part (L)' });
  loopButton.append(Object.assign(make('span', 'words'), { textContent: 'Loop' }));
  function toggleLoop() {
    if (loop) loop = null;
    else {
      const all = length();
      const some = Math.min(10, all / 4);
      const a = clamp(v.currentTime, 0, Math.max(0, all - some));
      loop = [a, Math.min(all, a + some)];
    }
    frameLoop();
  }
  function frameLoop() {
    loopButton.classList.toggle('on', !!loop);
    loopButton.setAttribute('aria-pressed', String(!!loop));
    range.hidden = grips[0].hidden = grips[1].hidden = !loop;
    if (!loop) return look(whole());
    const all = whole()[1];
    const w = Math.min(all, Math.max(2, (loop[1] - loop[0]) * 2.1));
    const a = clamp((loop[0] + loop[1]) / 2 - w / 2, 0, all - w);
    look([a, a + w]);
  }
  grips.forEach((g, n) => {
    let held = false;
    const set = (t) => {
      const other = loop[1 - n];
      loop[n] = n ? clamp(t, other + 0.3, length()) : clamp(t, 0, other - 0.3);
      go(n ? Math.max(loop[0], loop[1] - 1) : loop[0]);
      peekAt.textContent = time(loop[n], true);
    };
    g.addEventListener('pointerdown', (e) => { if (!e.isTrusted) return; e.stopPropagation(); g.setPointerCapture(e.pointerId); held = true; });
    g.addEventListener('pointermove', (e) => held && set(tOf(e.clientX - strip.getBoundingClientRect().x)));
    g.addEventListener('pointerup', () => { if (held) frameLoop(); held = false; });
    g.addEventListener('keydown', (e) => { const d = { ArrowLeft: -0.1, ArrowRight: 0.1 }[e.key]; if (d && loop) set(loop[n] + d); });
  });
  const again = () => { if (loop && !scrub && !v.seeking && (v.currentTime >= loop[1] - 0.03 || v.currentTime < loop[0] - 0.4)) { v.currentTime = loop[0]; if (v.ended) v.play().catch(() => {}); } };

  // ---- a frame
  const say = (text, ...buttons) => {
    if (told) told.remove();
    told = make('div', 'up tell');
    told.setAttribute('role', 'status');
    told.append(typeof text === 'string' ? make('span', '', text) : text, ...buttons);
    film.append(told);
    const mine = told;
    if (typeof text === 'string') setTimeout(() => { mine.remove(); if (told === mine) told = null; }, 4500);
  };
  const box = () => { // where its picture is, without the black around it
    const r = v.getBoundingClientRect();
    if (!v.videoWidth || getComputedStyle(v).objectFit === 'cover') return { x: r.x, y: r.y, width: r.width, height: r.height };
    const k = Math.min(r.width / v.videoWidth, r.height / v.videoHeight);
    return { x: r.x + (r.width - v.videoWidth * k) / 2, y: r.y + (r.height - v.videoHeight * k) / 2, width: v.videoWidth * k, height: v.videoHeight * k };
  };
  async function bytesOf(type, width) { // null: the site doesn't let its pictures be read
    try {
      const c = copyOf(v, width || v.videoWidth, width ? width / pictures.ratio() : v.videoHeight);
      const blob = await new Promise((r) => c.toBlob(r, type, 0.8));
      return blob && new Uint8Array(await blob.arrayBuffer());
    } catch { return null; }
  }
  async function grab(width = 0) { // then the page itself is photographed, without this on it
    if (window.top !== window) return null;
    const was = !v.paused;
    v.pause();
    l.host.style.setProperty('visibility', 'hidden', 'important');
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const bytes = await ipc.invoke('video:grab', box(), width).catch(() => null);
    l.host.style.removeProperty('visibility');
    if (was) v.play().catch(() => {});
    return bytes;
  }
  let saving = false;
  async function saveFrame() {
    if (saving) return;
    saving = true;
    for (let i = 0; i < 40 && (v.seeking || v.readyState < 2); i++) await new Promise((r) => setTimeout(r, 50)); // on its way to one
    const r = box();
    const at = v.currentTime;
    const print = copyOf(v, Math.min(960, r.width), Math.min(960, r.width) / pictures.ratio());
    const png = (await bytesOf('image/png')) || (await grab());
    if (!calm() && png) {
      const flash = make('div', 'flash');
      Object.assign(flash.style, { transform: `translate(${r.x}px, ${r.y}px)`, width: `${r.width}px`, height: `${r.height}px` });
      print.className = 'print';
      Object.assign(print.style, { width: `${r.width}px`, height: `${r.height}px` });
      l.root.insertBefore(print, l.root.firstChild);
      l.root.insertBefore(flash, print.nextSibling);
      flash.animate([{ opacity: 0.95 }, { opacity: 0 }], { duration: 420, easing: 'ease-out', fill: 'forwards' }).finished.then(() => flash.remove(), () => {});
      const to = [innerWidth - 170, -r.height * 0.1 - 40];
      print.animate([
        { transform: `translate(${r.x}px, ${r.y}px)`, opacity: 1 },
        { transform: `translate(${r.x + r.width * 0.19}px, ${r.y + r.height * 0.14}px) rotate(-2.5deg) scale(.62)`, opacity: 1, offset: 0.36, easing: 'cubic-bezier(.5, 0, .8, .4)' },
        { transform: `translate(${to[0]}px, ${to[1]}px) rotate(7deg) scale(.1)`, opacity: 1 },
      ], { duration: 980, easing: 'cubic-bezier(.2, 1, .4, 1)', fill: 'forwards' }).finished.then(() => print.remove(), () => {});
    }
    const saved = png ? await ipc.invoke('video:save', png, at).catch(() => null) : null;
    saving = false;
    if (!saved) return say('This video doesn\u2019t let its pictures be saved');
    say(`Saved, ${saved.width} \u00d7 ${saved.height}`, button('Copy', () => { ipc.invoke('video:last', 'copy'); say('Copied'); }), button('Show', () => ipc.invoke('video:last', 'show')));
  }

  // ---- a moment, with a note
  const dots = new Map();
  function drawMoments(landed = '') {
    for (const d of dots.values()) d.remove();
    dots.clear();
    for (const m of info.moments) {
      const d = button('', () => { go(m.t); write(m); }, { title: `${time(m.t)}${m.note ? `  ${m.note.slice(0, 120)}` : ''}` });
      d.className = `moment${m.id === landed ? ' new' : ''}`;
      dots.set(m, d);
      strip.append(d);
    }
  }
  async function write(m = null) {
    if (card) card.close(true);
    if (told) { told.remove(); told = null; }
    const was = !v.paused;
    v.pause();
    const t = m ? m.t : v.currentTime;
    const at = m ? m.id : [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, '0')).join('');
    const c = make('div', 'up card');
    c.setAttribute('role', 'dialog');
    c.setAttribute('aria-label', `Note at ${time(t)}`);
    const top = make('div', 'top');
    const area = make('textarea');
    area.placeholder = 'What happens here?';
    area.setAttribute('aria-label', 'What happens here?');
    area.maxLength = 4000;
    area.value = m ? m.note : '';
    const near = pictures.near(t, 2);
    const shown = m && !near ? null : m ? near.c : v;
    let pic = make('canvas');
    if (shown) try { pic = copyOf(shown, 224, 126); } catch { /* none */ }
    top.append(pic, area);
    const foot = make('div', 'foot');
    foot.append(make('span', '', time(t)), ...(m ? [button('Remove', () => close(false, true))] : []), button('Save', () => close(true), { main: true }));
    c.append(top, foot);
    film.append(c);
    c.style.left = `${clamp(xOf(t) + 8 - 24, 0, film.clientWidth - 342)}px`;
    c.style.transformOrigin = `${clamp(xOf(t) + 8 - parseFloat(c.style.left), 0, 340)}px 100%`;
    const picture = m ? null : bytesOf('image/jpeg', 480);
    area.focus();
    async function close(keep, remove = false) {
      if (!card) return;
      card = null;
      c.remove();
      if (was) v.play().catch(() => {});
      if (remove) { info.moments = info.moments.filter((x) => x !== m); ipc.invoke('video:unmoment', m.id); return drawMoments(); }
      if (!keep) return;
      const note = area.value.trim();
      if (m) m.note = note;
      else info.moments.push((m = { id: at, t, note }));
      drawMoments(at);
      const jpeg = picture ? (await picture) || (await grab(480)) : null;
      ipc.invoke('video:moment', { id: at, t, note }, jpeg);
    }
    card = { close };
  }

  // ---- advertising that others have marked
  const skip = button('', () => askSkip(), { draw: ICONS.skip, title: 'Skip sponsors' });
  skip.append(Object.assign(make('span', 'words'), { textContent: 'Sponsors' }));
  skip.hidden = true;
  function drawSkip() {
    skip.hidden = info.skip === null;
    skip.classList.toggle('on', !!info.skip);
    skip.setAttribute('aria-pressed', String(!!info.skip));
    parts = info.skip ? info.parts || [] : [];
    dirty = true;
  }
  async function setSkip(on) {
    const x = await ipc.invoke('video:skip', on).catch(() => null);
    if (x) { info.skip = x.skip; info.parts = x.parts; drawSkip(); }
    if (on) say(info.parts && info.parts.length ? `${info.parts.length} marked in this video` : 'None marked in this video');
  }
  function askSkip() {
    if (info.skip) return setSkip(false);
    if (info.asked) return setSkip(true);
    const p = make('p', '', 'Viewers mark sponsored parts in SponsorBlock, a free service outside Operecs. It gets four characters that thousands of videos share, so it can\u2019t tell which one you watch.');
    say(p, button('Skip them', () => setSkip(true), { main: true }), button('Not now', () => { told.remove(); told = null; }));
  }

  // ---- the row below
  const playButton = button('', play, { draw: ICONS.play, title: 'Play or pause' });
  playButton.classList.add('icon', 'play');
  const clock = make('span', 'clock');
  const nowText = document.createTextNode('');
  const allText = make('span');
  clock.append(nowText, allText);
  const momentButton = button('', () => write(), { draw: ICONS.moment, title: 'Note at this moment (N)' });
  momentButton.append(Object.assign(make('span', 'words'), { textContent: 'Moment' }));
  const frameButton = button('', saveFrame, { draw: ICONS.frame, title: 'Save this frame (S). , and . go frame by frame' });
  frameButton.append(Object.assign(make('span', 'words'), { textContent: 'Frame' }));
  const closeButton = button('', finish, { draw: ICONS.close, title: 'Close (Esc)' });
  closeButton.classList.add('icon');
  const deck = make('div', 'deck');
  deck.append(playButton, clock, speed, make('div', 'gap'), loopButton, momentButton, frameButton, skip, closeButton);
  film.append(strip, deck);
  l.add(film);
  if (window !== window.top) { film.tabIndex = -1; film.style.outline = 'none'; film.focus({ preventScroll: true }); } // (its keys are the frame's)

  function onKey(e) {
    if (e.key === 'Escape') { if (card) card.close(false); else if (told) { told.remove(); told = null; } else finish(); return true; }
    if (card) { if (e.key === 'Enter' && !e.shiftKey) { card.close(true); return true; } return false; }
    if (e.metaKey || e.ctrlKey || e.altKey || writing()) return false;
    const on = l.root.activeElement;
    const does = { l: toggleLoop, n: () => info.keep && write(), s: saveFrame, '[': () => setRate(v.playbackRate - 0.1), ']': () => setRate(v.playbackRate + 0.1), ',': () => { v.pause(); go(v.currentTime - step); }, '.': () => { v.pause(); go(v.currentTime + step); } }[e.key.toLowerCase()];
    if (does) { does(); return true; }
    if (on === tape && /^Arrow(Left|Right)$/.test(e.key)) { setRate(v.playbackRate + (e.key === 'ArrowRight' ? 0.05 : -0.05)); return true; }
    if (e.key === ' ' && (!on || on === tape)) { play(); return true; }
    return false;
  }

  // ---- all the time
  let playing = null;
  let id = 0;
  let lastFrame = 0;
  let count = 0;
  function tick() {
    if (!v.isConnected) { const next = best(); if (!next) return finish(); take(next); }
    again();
    const n = Math.max(2, Math.round(strip.clientWidth / clamp(strip.clientHeight * pictures.ratio(), 34, 150)));
    pictures.seen(((view[1] - view[0]) / n) * 0.5);
    const x = xOf(v.currentTime);
    head.style.transform = `translateX(${clamp(x, 0, strip.clientWidth)}px)`;
    head.style.opacity = x < -2 || x > strip.clientWidth + 2 ? 0 : 1;
    if (loop) {
      range.style.transform = `translateX(${xOf(loop[0])}px)`;
      range.style.width = `${xOf(loop[1]) - xOf(loop[0])}px`;
      grips.forEach((g, i) => { g.style.transform = `translateX(${xOf(loop[i])}px)`; g.setAttribute('aria-valuetext', time(loop[i], true)); });
    }
    for (const [m, d] of dots) { const at = xOf(m.t); d.style.transform = `translateX(${at}px)`; d.hidden = at < -4 || at > strip.clientWidth + 4; }
    nowText.data = time(v.currentTime, view[1] - view[0] < 90 || v.paused);
    allText.textContent = ` / ${time(length())}`;
    if (playing !== !v.paused) {
      playing = !v.paused;
      playButton.replaceChildren(icon(playing ? ICONS.pause : ICONS.play));
      playButton.classList.toggle('go', !playing);
      playButton.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    }
    if (dirty || (playing && count++ % 3 === 0)) { dirty = false; draw(); }
    id = requestAnimationFrame(tick);
  }
  const onFrame = (_now, m) => { const d = m.mediaTime - lastFrame; if (d > 0.005 && d < 0.09) step = step * 0.8 + d * 0.2; lastFrame = m.mediaTime; v.requestVideoFrameCallback(onFrame); };
  let lastTold = v.playbackRate;
  const onRate = () => { if (Math.abs(v.playbackRate - lastTold) > 0.001) { lastTold = v.playbackRate; showRate(!!pull); } };
  async function begin() {
    const src = v.currentSrc;
    const x = await ipc.invoke('video:begin').catch(() => null);
    if (!x || v.currentSrc !== src) return;
    info = x;
    momentButton.hidden = !x.keep;
    if (x.board) pictures.ready(x.board);
    drawMoments();
    drawSkip();
  }
  const onNew = () => { // another video in the same player
    if (card) card.close(false);
    loop = null;
    pictures.end();
    pictures = album(v, () => (dirty = true));
    if (zoom) zoom.stop();
    view = whole();
    frameLoop();
    begin();
  };
  const EVENTS = { ratechange: onRate, loadedmetadata: onNew, timeupdate: again, seeked: () => (dirty = true) };
  function take(next) {
    if (next !== v) { for (const [k, f] of Object.entries(EVENTS)) v.removeEventListener(k, f); v = next; onNew(); }
    for (const [k, f] of Object.entries(EVENTS)) v.addEventListener(k, f);
    v.requestVideoFrameCallback(onFrame);
  }
  // on a full screen it goes away with the pointer, as the player's own buttons do
  let resting = 0;
  const awake = () => { film.classList.remove('rest'); clearTimeout(resting); if (document.fullscreenElement) resting = setTimeout(() => { if (!card && !told && !v.paused && !film.matches(':hover')) film.classList.add('rest'); }, 2600); };
  window.addEventListener('pointermove', awake, true);
  document.addEventListener('fullscreenchange', awake);
  const onSize = () => { dirty = true; showRate(true); };
  window.addEventListener('resize', onSize);
  l.onClose(() => {
    cancelAnimationFrame(id);
    if (zoom) zoom.stop();
    slide.stop();
    pictures.end();
    for (const [k, f] of Object.entries(EVENTS)) v.removeEventListener(k, f);
    window.removeEventListener('pointermove', awake, true);
    window.removeEventListener('resize', onSize);
    document.removeEventListener('fullscreenchange', awake);
    document.removeEventListener('fullscreenchange', raise);
    clearTimeout(resting);
  });
  take(v);
  view = whole();
  begin();
  requestAnimationFrame(() => { showRate(true); tick(); });
  return () => l.close();
}

// ---------------------------------------------------------------- skipping, with or without the strip

let skipping = null;
function skips({ parts = [] }) {
  if (skipping) skipping();
  skipping = null;
  if (!parts.length) return;
  const spared = new Set(); // the ones gone back to
  let note = null;
  const on = (e) => {
    const v = e.target;
    if (!(v instanceof HTMLVideoElement) || v.paused || size(v) < 5000) return;
    const p = parts.find((x) => !spared.has(x) && v.currentTime >= x[0] && v.currentTime < x[1] - 0.4);
    if (!p || document.querySelector('.ad-showing')) return; // (an advertisement of the site's own runs on another clock)
    v.currentTime = p[1];
    if (note) note.close();
    const l = layer();
    note = l;
    const b = bar(l, `Skipped a sponsor, ${time(p[1] - p[0])}`, button('Go back', () => { spared.add(p); v.currentTime = p[0]; l.close(); }));
    b.box.style.bottom = '88px';
    setTimeout(() => l.close(), 4200);
  };
  document.addEventListener('timeupdate', on, true);
  skipping = () => { document.removeEventListener('timeupdate', on, true); if (note) note.close(); };
}

module.exports = { skips, video };
