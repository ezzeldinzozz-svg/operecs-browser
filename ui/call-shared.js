'use strict';

// What the toolbar's call button and the floating window (callfloat.html) share: the icons, the clock,
// and the voice as a strip of blocks that wanders left as you speak.

const callKit = (() => {
  const svg = (inner) => `<svg class="ico" viewBox="0 0 16 16" aria-hidden="true">${inner}</svg>`;
  const SLASH = '<path class="slash" d="m2.5 2.5 11 11"/>';
  const icons = {
    mic: svg(`<path d="M8 2.25a1.9 1.9 0 0 1 1.9 1.9v3.6a1.9 1.9 0 0 1-3.8 0v-3.6A1.9 1.9 0 0 1 8 2.25z"/><path d="M3.9 7.5a4.1 4.1 0 0 0 8.2 0M8 11.6v2.15"/>${SLASH}`),
    cam: svg(`<rect x="1.75" y="4.25" width="8.25" height="7.5" rx="1.6"/><path d="m10 7.1 4.25-2.2v6.2L10 8.9"/>${SLASH}`),
    go: svg('<path d="M9 3h4v4M13 3 8.25 7.75M11.5 9.25v2.25a1.5 1.5 0 0 1-1.5 1.5H4.5A1.5 1.5 0 0 1 3 11.5V6a1.5 1.5 0 0 1 1.5-1.5h2.25"/>'),
    leave: svg('<path d="M2.6 9.9c-.9-1-.6-2.3.5-3C5 5.7 6.4 5.4 8 5.4s3 .3 4.9 1.5c1.1.7 1.4 2 .5 3l-.4.4c-.3.3-.7.3-1 .1l-1.6-1c-.3-.2-.4-.5-.4-.8V7.7C9.4 7.5 8.7 7.4 8 7.4s-1.4.1-2 .3v.9c0 .3-.1.6-.4.8l-1.6 1c-.3.2-.7.2-1-.1z" fill="currentColor" stroke="none"/>'),
    screen: svg('<rect x="2" y="3" width="12" height="8.25" rx="1.6"/><path d="M5.75 13.6h4.5"/>'),
    eye: svg(`<path d="M1.75 8S4 3.9 8 3.9 14.25 8 14.25 8 12 12.1 8 12.1 1.75 8 1.75 8z"/><circle cx="8" cy="8" r="1.75"/>${SLASH}`),
  };
  function clock(since) {
    const s = Math.max(0, Math.floor((Date.now() - since) / 1000));
    const two = (n) => String(n).padStart(2, '0');
    return s < 3600 ? `${Math.floor(s / 60)}:${two(s % 60)}` : `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`;
  }

  // cols × rows blocks; the newest sound is on the right. feed(0…1), quiet(muted), talking(muted and speaking)
  function voice(canvas, { cols, rows, size, gap, both = false }) {
    const g = canvas.getContext('2d');
    const k = Math.min(3, devicePixelRatio || 1);
    const [w, h] = [cols * (size + gap) - gap, rows * (size + gap) - gap];
    canvas.width = w * k;
    canvas.height = h * k;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    g.scale(k, k);
    let heard = new Array(cols).fill(0);
    let muted = false;
    let warn = false;
    let queued = false;
    function draw() {
      queued = false;
      const css = getComputedStyle(canvas);
      const on = warn ? css.getPropertyValue('--warn') : css.getPropertyValue('--on');
      const off = css.getPropertyValue('--off');
      g.clearRect(0, 0, w, h);
      for (let x = 0; x < cols; x++) {
        const v = muted && !warn ? 0 : heard[x];
        const high = both ? Math.max(1, Math.round(v * rows)) : Math.max(1, Math.round(v * rows));
        const age = x / cols;
        for (let i = 0; i < high; i++) {
          const y = both ? Math.floor(rows / 2) + (i % 2 ? (i + 1) / 2 : -i / 2) : rows - 1 - i;
          if (y < 0 || y >= rows) continue;
          g.globalAlpha = v < 0.08 ? 1 : 0.35 + 0.65 * age;
          g.fillStyle = v < 0.08 ? off : on;
          g.fillRect(x * (size + gap), y * (size + gap), size, size);
        }
      }
      g.globalAlpha = 1;
    }
    const soon = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
    soon();
    return {
      feed(v) { heard = [...heard.slice(1), v]; soon(); },
      set(nextMuted, nextWarn) { if (nextMuted === muted && nextWarn === warn) return; muted = nextMuted; warn = nextWarn; soon(); },
      draw: soon,
    };
  }
  return { clock, icons, voice };
})();
