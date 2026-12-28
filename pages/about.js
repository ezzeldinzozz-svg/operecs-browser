'use strict';

// browser://about: which version this is and how its updates stand. The full stop of the logo is alive: it
// falls into place, walks over the letters while Operecs looks for an update, and rides at the end of the
// line while one comes in. A click on it looks for one, like the button.

const $ = (id) => document.getElementById(id);
const mark = $('mark');
const dot = mark.querySelector('.dot');
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const spring = 'cubic-bezier(.3, 1.8, .5, 1)';

// ---- the letters, each on its own (the logo is one shape: outlines with their holes)

const letters = (() => {
  const whole = mark.querySelector('path');
  const found = [];
  for (const d of whole.getAttribute('d').match(/M[^Z]*Z/g)) {
    const p = whole.cloneNode();
    p.setAttribute('d', d);
    mark.insertBefore(p, whole);
    const { x, y, width } = p.getBBox();
    const last = found[found.length - 1];
    if (last && x < last.x + last.width - 1) { // a hole of the one before
      last.el.setAttribute('d', last.el.getAttribute('d') + d);
      p.remove();
    } else found.push({ el: p, x, width, top: y });
  }
  whole.remove();
  return found;
})();
const press = (l, by) => l && l.el.animate([{ transform: 'none' }, { transform: `translateY(${by}px)`, offset: 0.25 }, { transform: 'none' }], { duration: 420, easing: spring });

// ---- the dot: where it is, in the logo's own units, away from its place

const size = dot.getBBox();
const place = (x, y, turn = 0, flat = 1) => {
  const [cx, cy] = [size.x + size.width / 2, size.y + size.height / 2];
  dot.setAttribute('transform', `translate(${x} ${y}) rotate(${turn} ${cx} ${cy}) translate(0 ${(1 - flat) * (size.y + size.height)}) scale(1 ${flat})`);
};
const over = (l) => [l.x + l.width / 2 - size.x - size.width / 2, l.top - size.y - size.height];
let at = [0, 0];

// One jump to [x, y], turning over once on the way; resolves where it lands
function jump(to, { high = 34, ms = 300, turns = 90 } = {}) {
  if (still) return Promise.resolve();
  const from = at;
  const way = Math.sign(to[0] - from[0]) || 1;
  const began = performance.now();
  return new Promise((done) => {
    const step = (now) => {
      const k = Math.min(1, Math.max(0, (now - began) / ms));
      const up = Math.min(from[1], to[1]) - high;
      // up to the top and down again, whatever the two heights are
      const rise = Math.sqrt(from[1] - up);
      const part = rise / (rise + Math.sqrt(to[1] - up));
      const y = up + (k < part ? ((part - k) / part) ** 2 * (from[1] - up) : ((k - part) / (1 - part)) ** 2 * (to[1] - up));
      place(from[0] + (to[0] - from[0]) * k, y, way * turns * k);
      if (k < 1) return requestAnimationFrame(step);
      at = to;
      place(...to);
      done();
    };
    requestAnimationFrame(step);
  });
}
async function land() {
  if (still) return;
  const began = performance.now();
  await new Promise((done) => {
    const step = (now) => {
      const k = Math.min(1, (now - began) / 190);
      place(...at, 0, 1 - 0.34 * Math.sin(k * Math.PI) * (1 - k * 0.4));
      if (k < 1) requestAnimationFrame(step);
      else (place(...at), done());
    };
    requestAnimationFrame(step);
  });
}

// ---- what it does: one thing at a time, and always home at the end

let wants = 'home';
let busy = false;
async function live() {
  if (busy) return;
  busy = true;
  while (wants === 'walk') {
    for (const l of [...letters].reverse()) {
      if (wants !== 'walk') break;
      await jump(over(l));
      press(l, 5);
      await land();
    }
    if (wants === 'walk') await jump([0, 0], { high: 60, ms: 760, turns: 360 });
    if (wants === 'walk') await land();
  }
  if (at[0] || at[1]) {
    const far = Math.abs(at[0]);
    await jump([0, 0], { high: 40 + far * 0.06, ms: 320 + far * 0.6, turns: 90 * (1 + Math.round(far / 220)) });
    await land();
  }
  busy = false;
  if (wants === 'walk') live();
}

async function enter() {
  if (still) return mark.classList.add('in');
  busy = true;
  at = [0, -230];
  place(...at);
  letters.forEach((l, i) => l.el.animate([{ transform: 'translateY(46px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 520, delay: i * 34, easing: 'cubic-bezier(.2, .9, .3, 1)', fill: 'backwards' }));
  mark.classList.add('in');
  await new Promise((r) => setTimeout(r, 260));
  await jump([0, 0], { high: 0, ms: 380, turns: 180 });
  [...letters].reverse().forEach((l, i) => setTimeout(() => press(l, 7 - i * 0.7), i * 38)); // it's felt along the word
  await land();
  busy = false;
  live();
}

// ---- how the update stands

let update = null;
let looked = 0; // when a look began: a quick answer still lets it walk a little
function show(info) {
  const says = updateWords(info.update);
  update = info.update;
  $('version').textContent = `Version ${info.version}`;
  if ($('status').textContent !== says.text) $('status').textContent = says.text;
  $('action').hidden = !says.action;
  $('action').disabled = says.busy;
  $('action').textContent = says.action;
  $('facts').textContent = `Operecs ${info.version} · Chromium ${info.chromium} · Electron ${info.electron} · ${info.system}`;
  const coming = update.status === 'downloading';
  $('line').classList.toggle('on', coming || update.status === 'ready');
  $('line').firstElementChild.style.transform = `scaleX(${coming ? Math.max(0, update.progress || 0) : 1})`;
  wants = update.status === 'checking' || Date.now() - looked < 1500 ? 'walk' : 'home';
  live();
}
const refresh = async () => show(await browserAPI.getAbout());

async function act() {
  if (update && update.status === 'ready') return browserAPI.installUpdateFromSettings();
  if (!update || updateWords(update).busy || !updateWords(update).action) return;
  looked = Date.now();
  const pending = browserAPI.checkForUpdates();
  await refresh();
  await pending;
  refresh();
}
$('action').addEventListener('click', act);
dot.addEventListener('click', act);
$('copy').addEventListener('click', async () => {
  await navigator.clipboard.writeText($('facts').textContent);
  $('copy').textContent = 'Copied';
  setTimeout(() => ($('copy').textContent = 'Copy'), 1400);
});

enter();
refresh();
setInterval(refresh, 1000);
