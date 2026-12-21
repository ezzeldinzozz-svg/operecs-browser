'use strict';

// Draw on a screenshot: arrows, boxes, pen, text and blur. The picture stays in memory (tab.shot in
// main.js) until it's copied or saved. Marks are kept as a list and drawn again on every change, so
// undo is just taking the last one off. All positions are in the picture's own pixels.

const $ = (id) => document.getElementById(id);
const svg = (d) => `<svg viewBox="0 0 16 16" aria-hidden="true">${d}</svg>`;
const TOOLS = [
  ['arrow', 'Arrow', 'a', '<path d="M3 13 12.500 3.500M6.500 3.500h6v6"/>'],
  ['box', 'Box', 'r', '<rect x="2.500" y="3.500" width="11" height="9" rx="1.500"/>'],
  ['pen', 'Pen', 'p', '<path d="m3 13 .75-3L11 2.750a1.400 1.400 0 0 1 2.250 2.250L6 12.250z"/>'],
  ['text', 'Text', 't', '<path d="M3.500 4.500V3.250h9V4.500M8 3.250v9.500M6.250 12.750h3.500"/>'],
  ['blur', 'Blur', 'b', '<path d="M8 2.250c2.500 2.750 4 4.750 4 6.750a4 4 0 0 1-8 0c0-2 1.500-4 4-6.750z"/><path d="M6.250 9.500A1.900 1.900 0 0 0 8 11.250"/>'],
];
const COLORS = ['#ff3b30', '#ff9f0a', '#34c759', '#0a84ff', '#9b6cff', '#111111', '#ffffff'];
const canvas = $('canvas');
const ctx = canvas.getContext('2d');
let picture = null;
let scale = 1; // picture pixels per point on a normal screen: lines look the same on a Retina capture
let marks = [];
let drawing = null;
let tool = 'arrow';
let color = COLORS[0];
let typing = null;

const box = (m) => ({ x: Math.min(m.x1, m.x2), y: Math.min(m.y1, m.y2), w: Math.abs(m.x2 - m.x1), h: Math.abs(m.y2 - m.y1) });

// What was under it can't be brought back: each block is one averaged color, taken from the picture alone.
function blur(m) {
  const { x, y, w, h } = box(m);
  if (w < 2 || h < 2) return;
  const block = Math.max(10 * scale, Math.min(w, h) / 6);
  const small = new OffscreenCanvas(Math.max(1, Math.round(w / block)), Math.max(1, Math.round(h / block)));
  const s = small.getContext('2d');
  // halving step by step averages every pixel; one big jump would only sample a few
  let from = new OffscreenCanvas(Math.max(1, Math.ceil(w)), Math.max(1, Math.ceil(h)));
  from.getContext('2d').drawImage(picture, x, y, w, h, 0, 0, from.width, from.height);
  while (from.width > small.width * 2 || from.height > small.height * 2) {
    const half = new OffscreenCanvas(Math.max(small.width, Math.ceil(from.width / 2)), Math.max(small.height, Math.ceil(from.height / 2)));
    half.getContext('2d').drawImage(from, 0, 0, half.width, half.height);
    from = half;
  }
  s.drawImage(from, 0, 0, small.width, small.height);
  ctx.save();
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(small, x, y, w, h);
  ctx.restore();
}

function draw(m) {
  ctx.save();
  ctx.strokeStyle = ctx.fillStyle = m.color;
  ctx.lineWidth = 3 * scale;
  ctx.lineCap = ctx.lineJoin = 'round';
  if (m.tool === 'blur') blur(m);
  else if (m.tool === 'box') {
    const { x, y, w, h } = box(m);
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, Math.min(6 * scale, w / 2, h / 2));
    ctx.stroke();
  } else if (m.tool === 'pen') {
    ctx.beginPath();
    m.points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.stroke();
  } else if (m.tool === 'arrow') {
    const angle = Math.atan2(m.y2 - m.y1, m.x2 - m.x1);
    const long = Math.hypot(m.x2 - m.x1, m.y2 - m.y1);
    const head = Math.min(16 * scale, long * 0.6);
    ctx.beginPath();
    ctx.moveTo(m.x1, m.y1);
    ctx.lineTo(m.x2 - Math.cos(angle) * head * 0.7, m.y2 - Math.sin(angle) * head * 0.7);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(m.x2, m.y2);
    for (const side of [-1, 1]) ctx.lineTo(m.x2 - Math.cos(angle + side * 0.45) * head, m.y2 - Math.sin(angle + side * 0.45) * head);
    ctx.closePath();
    ctx.fill();
  } else if (m.tool === 'text') {
    ctx.font = `600 ${m.size}px Outfit, sans-serif`;
    ctx.textBaseline = 'top';
    ctx.lineWidth = m.size / 7;
    ctx.strokeStyle = m.color === '#111111' ? 'rgba(255,255,255,.85)' : m.color === '#ffffff' ? 'rgba(0,0,0,.6)' : 'rgba(255,255,255,.9)';
    m.text.split('\n').forEach((line, i) => {
      ctx.strokeText(line, m.x1, m.y1 + i * m.size * 1.2);
      ctx.fillText(line, m.x1, m.y1 + i * m.size * 1.2);
    });
  }
  ctx.restore();
}

function render() {
  if (!picture) return;
  ctx.drawImage(picture, 0, 0);
  // blurred parts first, so an arrow or a note over one stays sharp
  const all = drawing ? [...marks, drawing] : marks;
  all.filter((m) => m.tool === 'blur').forEach(draw);
  all.filter((m) => m.tool !== 'blur').forEach(draw);
  $('undo').disabled = !marks.length;
}

const at = (e) => {
  const r = canvas.getBoundingClientRect();
  return [((e.clientX - r.left) * canvas.width) / r.width, ((e.clientY - r.top) * canvas.height) / r.height];
};

function finishText() {
  if (!typing) return;
  const { area, mark } = typing;
  typing = null;
  const text = area.value.replace(/\s+$/, '');
  area.remove();
  if (text) marks.push({ ...mark, text });
  render();
}

function startText(e) {
  const [x, y] = at(e);
  const r = canvas.getBoundingClientRect();
  const shown = r.width / canvas.width;
  const area = document.createElement('textarea');
  const mark = { tool: 'text', color, x1: x, y1: y, size: 22 * scale };
  area.rows = 1;
  area.setAttribute('aria-label', 'Text');
  Object.assign(area.style, { left: `${x * shown}px`, top: `${y * shown}px`, color, fontSize: `${mark.size * shown}px` });
  area.addEventListener('input', () => (area.rows = area.value.split('\n').length));
  area.addEventListener('keydown', (k) => {
    k.stopPropagation();
    if (k.key === 'Escape') area.value = '';
    if (k.key === 'Escape' || (k.key === 'Enter' && !k.shiftKey && !k.isComposing)) {
      k.preventDefault();
      finishText();
    }
  });
  area.addEventListener('blur', finishText);
  typing = { area, mark };
  $('paper').append(area);
  area.focus();
}

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !picture) return;
  if (typing) return finishText();
  if (tool === 'text') {
    e.preventDefault(); // the click would take the focus away again
    return startText(e);
  }
  const [x, y] = at(e);
  canvas.setPointerCapture(e.pointerId);
  drawing = { tool, color, x1: x, y1: y, x2: x, y2: y, points: [[x, y]] };
});
canvas.addEventListener('pointermove', (e) => {
  if (!drawing) return;
  [drawing.x2, drawing.y2] = at(e);
  if (drawing.tool === 'pen') drawing.points.push([drawing.x2, drawing.y2]);
  render();
});
const stop = () => {
  if (!drawing) return;
  const m = drawing;
  drawing = null;
  if (m.tool === 'pen' ? m.points.length > 1 : Math.hypot(m.x2 - m.x1, m.y2 - m.y1) > 4 * scale) marks.push(m);
  render();
};
canvas.addEventListener('pointerup', stop);
canvas.addEventListener('pointercancel', stop);

function choose(id) {
  finishText();
  tool = id;
  for (const b of $('tools').children) b.setAttribute('aria-pressed', String(b.dataset.tool === id));
  canvas.style.cursor = id === 'text' ? 'text' : 'crosshair';
}
for (const [id, label, key, path] of TOOLS) {
  const b = document.createElement('button');
  b.className = 'icon';
  b.dataset.tool = id;
  b.title = `${label} (${key.toUpperCase()})`;
  b.setAttribute('aria-label', label);
  b.innerHTML = svg(path); // fixed markup
  b.addEventListener('click', () => choose(id));
  $('tools').append(b);
}
for (const c of COLORS) {
  const b = document.createElement('button');
  b.style.background = c;
  b.setAttribute('role', 'radio');
  b.setAttribute('aria-label', c);
  b.setAttribute('aria-checked', String(c === color));
  b.addEventListener('click', () => {
    color = c;
    for (const x of $('colors').children) x.setAttribute('aria-checked', String(x === b));
  });
  $('colors').append(b);
}
$('undo').innerHTML = svg('<path d="M5.750 3 2.750 6l3 3"/><path d="M2.750 6h6.500a3.500 3.500 0 0 1 0 7H6"/>');
const undo = () => {
  marks.pop();
  render();
};

let saidTimer = null;
function say(text) {
  $('said').textContent = text;
  clearTimeout(saidTimer);
  saidTimer = setTimeout(() => ($('said').textContent = ''), 4000);
}
async function give(how) {
  if (!picture) return;
  finishText();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
  const done = await browserAPI.giveShot(how, new Uint8Array(await blob.arrayBuffer()));
  say(!done ? 'That didn’t work' : how === 'copy' ? 'Copied' : `Saved to Downloads as ${done}`);
}
$('undo').addEventListener('click', undo);
$('copy').addEventListener('click', () => give('copy'));
$('save').addEventListener('click', () => give('save'));
addEventListener('keydown', (e) => {
  if (typing) return;
  const cmd = e.metaKey || e.ctrlKey;
  const key = e.key.toLowerCase();
  if (cmd && !e.shiftKey && ['z', 'c', 's'].includes(key)) {
    e.preventDefault();
    return key === 'z' ? undo() : give(key === 'c' ? 'copy' : 'save');
  }
  const t = !cmd && !e.altKey && TOOLS.find((x) => x[2] === key);
  if (t) choose(t[0]);
});

(async () => {
  choose('arrow');
  const shot = await browserAPI.getShot();
  if (!shot) {
    $('gone').hidden = false;
    $('paper').hidden = true;
    $('bar').hidden = true;
    return;
  }
  await document.fonts.load('600 20px Outfit').catch(() => {});
  picture = await createImageBitmap(new Blob([shot.png], { type: 'image/png' }));
  scale = shot.scale || 1;
  canvas.width = picture.width;
  canvas.height = picture.height;
  canvas.style.width = `${picture.width / scale}px`;
  render();
})();
window.__shot = { get marks() { return marks; }, canvas, render }; // for scripts/tools-test.js
