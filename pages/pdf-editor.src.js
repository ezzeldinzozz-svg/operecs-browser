// browser://pdf: highlight, draw, type and sign on a PDF, then save a copy.
// Bundled by scripts/build.js into pages/vendor/pdf-editor.js (pdf.js shows the pages, pdf-lib
// writes the marks into the file). Everything happens on this computer.
//
// Marks are kept in "page units": the page as shown at 100%, so zooming never moves them. They're
// drawn as SVG over the page, and turned into real PDF drawing when saved.

import * as pdfjs from 'pdfjs-dist';
import { PDFDocument, StandardFonts, BlendMode, LineCapStyle, rgb, degrees, pushGraphicsState, popGraphicsState, setLineWidth, setLineCap, setLineJoin, setStrokingColor, moveTo, lineTo, stroke, LineJoinStyle } from 'pdf-lib';

const $ = (id) => document.getElementById(id);
const api = window.browserAPI;
const BASE = 'browser://pdf/vendor/';
pdfjs.GlobalWorkerOptions.workerSrc = `${BASE}pdf.worker.js`;

const COLORS = ['#111111', '#d93025', '#1a73e8', '#188038', '#fbc02d'];
const FONT = 'Helvetica, Arial, sans-serif';
const marks = []; // { page, kind: 'highlight'|'draw'|'text'|'sign', ... }
const undo = []; // functions that take the last change back
const sheets = []; // { page, viewport, el, canvas, svg, text }
let bytes = null;
let name = 'document.pdf';
let tool = 'select';
let color = COLORS[0];
let scale = 1;
let selected = null;
let signature = null; // { strokes: [[[x, y]…]…] in 0..1 of its width, ratio }
let dirty = false;

const size = () => Number($('size').value);
const penWidth = () => [1, 1.8, 3, 5, 8][size() - 1];
const textSize = () => [10, 13, 17, 24, 34][size() - 1];
const svgEl = (tag, attrs = {}) => {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
};
const path = (points) => (points.length === 1 ? `M${points[0]}L${points[0][0] + 0.01} ${points[0][1]}` : points.map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(2)} ${p[1].toFixed(2)}`).join(''));

// ---- marks on screen

function drawMark(m) {
  if (m.el) m.el.remove();
  const g = svgEl('g', { class: `mark${m === selected ? ' sel' : ''}${m.kind === 'highlight' ? ' hl' : ''}`, transform: `translate(${m.dx || 0} ${m.dy || 0})` });
  if (m.kind === 'highlight') for (const r of m.rects) g.append(svgEl('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: m.color, 'fill-opacity': 0.45 }));
  if (m.kind === 'draw') g.append(svgEl('path', { d: path(m.points), fill: 'none', stroke: m.color, 'stroke-width': m.width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  if (m.kind === 'sign') for (const s of m.strokes) g.append(svgEl('path', { d: path(s.map(([x, y]) => [m.x + x * m.w, m.y + y * m.w])), fill: 'none', stroke: m.color, 'stroke-width': 1.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
  if (m.kind === 'text') {
    const t = svgEl('text', { 'font-family': FONT, 'font-size': m.size, fill: m.color });
    m.text.split('\n').forEach((line, i) => {
      const span = svgEl('tspan', { x: m.x, y: m.y + m.size * (0.93 + i * 1.2) });
      span.textContent = line || ' ';
      t.append(span);
    });
    g.append(t);
  }
  g.addEventListener('pointerdown', (e) => {
    if (tool !== 'select') return;
    e.stopPropagation();
    select(m);
    const start = [e.clientX, e.clientY, m.dx || 0, m.dy || 0];
    const move = (ev) => {
      m.dx = start[2] + (ev.clientX - start[0]) / scale;
      m.dy = start[3] + (ev.clientY - start[1]) / scale;
      m.el.setAttribute('transform', `translate(${m.dx} ${m.dy})`);
    };
    const up = () => {
      removeEventListener('pointermove', move);
      removeEventListener('pointerup', up);
      if (m.dx !== start[2] || m.dy !== start[3]) changed(() => Object.assign(m, { dx: start[2], dy: start[3] }) && drawMark(m));
    };
    addEventListener('pointermove', move);
    addEventListener('pointerup', up);
  });
  if (m.kind === 'text') g.addEventListener('dblclick', () => {
    const { page, text, size: s, color: c } = m;
    removeMark(m);
    typeAt(sheets[page], m.x + (m.dx || 0), m.y + (m.dy || 0), { text, size: s, color: c });
  });
  m.el = g;
  sheets[m.page].svg.append(g);
}
function select(m) {
  const before = selected;
  selected = m;
  if (before && before.el) before.el.classList.remove('sel');
  if (m) m.el.classList.add('sel');
  $('remove').disabled = !m;
}
function changed(back) {
  dirty = true;
  undo.push(back);
  $('undo').disabled = false;
  $('save').disabled = false;
}
function addMark(m) {
  marks.push(m);
  drawMark(m);
  changed(() => {
    marks.splice(marks.indexOf(m), 1);
    if (selected === m) select(null);
    m.el.remove();
  });
}
function removeMark(m) {
  marks.splice(marks.indexOf(m), 1);
  if (selected === m) select(null);
  m.el.remove();
  changed(() => {
    marks.push(m);
    drawMark(m);
  });
}

// ---- tools

// The page's words as boxes, so a highlight hugs the lines under it.
async function words(sheet) {
  if (sheet.text) return sheet.text;
  const { items } = await sheet.page.getTextContent();
  sheet.text = items
    .filter((i) => i.str && i.str.trim())
    .map((i) => {
      const [a, b, c, d, e, f] = pdfjs.Util.transform(sheet.viewport.transform, i.transform);
      const h = Math.hypot(c, d);
      return Math.abs(b) > Math.abs(a) ? null : { x: e, y: f - h * 0.85, w: i.width, h: h * 1.1 };
    })
    .filter(Boolean);
  return sheet.text;
}
function highlightRects(all, a, b) {
  const box = { x: Math.min(a[0], b[0]), y: Math.min(a[1], b[1]), w: Math.abs(a[0] - b[0]), h: Math.abs(a[1] - b[1]) };
  const hit = all
    .filter((r) => r.y < box.y + box.h && r.y + r.h > box.y && r.x < box.x + box.w && r.x + r.w > box.x)
    .map((r) => {
      const x = Math.max(r.x, box.x);
      return { x, y: r.y, w: Math.min(r.x + r.w, box.x + box.w) - x, h: r.h };
    });
  return hit.length ? hit : box.w > 3 && box.h > 3 ? [box] : [];
}

function typeAt(sheet, x, y, { text = '', size: s = textSize(), color: c = color } = {}) {
  const box = document.createElement('textarea');
  box.className = 'typing';
  box.value = text;
  box.setAttribute('aria-label', 'Text on the page');
  Object.assign(box.style, { left: `${x * scale}px`, top: `${y * scale}px`, fontSize: `${s * scale}px`, color: c });
  const fit = () => {
    box.style.width = box.style.height = '0';
    box.style.width = `${box.scrollWidth + s * scale}px`;
    box.style.height = `${box.scrollHeight}px`;
  };
  box.addEventListener('input', fit);
  box.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') box.blur();
  });
  box.addEventListener('blur', () => {
    const value = box.value.replace(/\s+$/, '');
    box.remove();
    if (value) addMark({ page: sheets.indexOf(sheet), kind: 'text', x, y, text: value, size: s, color: c });
  }, { once: true });
  sheet.el.append(box);
  fit();
  setTimeout(() => box.focus());
}

function wire(sheet, index) {
  const at = (e) => {
    const r = sheet.svg.getBoundingClientRect();
    return [(e.clientX - r.left) / scale, (e.clientY - r.top) / scale];
  };
  sheet.svg.addEventListener('pointerdown', async (e) => {
    if (e.button) return;
    const start = at(e);
    if (tool === 'select') return select(null);
    if (tool === 'text') {
      e.preventDefault();
      if (document.activeElement && document.activeElement.className === 'typing') return document.activeElement.blur();
      return typeAt(sheet, start[0], start[1] - textSize() * 0.6);
    }
    if (tool === 'sign') {
      if (!signature) return openPad();
      const w = Math.min(180, sheet.viewport.width * 0.35);
      addMark({ page: index, kind: 'sign', strokes: signature.strokes, x: start[0] - w / 2, y: start[1] - (w * signature.ratio) / 2, w, color });
      return setTool('select');
    }
    sheet.svg.setPointerCapture(e.pointerId);
    const temp = svgEl('g', { class: tool === 'highlight' ? 'hl' : '' });
    sheet.svg.append(temp);
    const points = [start];
    const all = tool === 'highlight' ? await words(sheet) : null;
    const draw = () => {
      temp.replaceChildren();
      if (all) for (const r of highlightRects(all, start, points.at(-1))) temp.append(svgEl('rect', { x: r.x, y: r.y, width: r.w, height: r.h, fill: color, 'fill-opacity': 0.45 }));
      else temp.append(svgEl('path', { d: path(points), fill: 'none', stroke: color, 'stroke-width': penWidth(), 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    };
    const move = (ev) => {
      const steps = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [];
      for (const c of steps.length ? steps : [ev]) points.push(at(c));
      draw();
    };
    const end = () => {
      sheet.svg.removeEventListener('pointermove', move);
      sheet.svg.removeEventListener('pointerup', end);
      sheet.svg.removeEventListener('pointercancel', end);
      temp.remove();
      if (all) {
        const rects = highlightRects(all, start, points.at(-1));
        if (rects.length) addMark({ page: index, kind: 'highlight', rects, color });
      } else addMark({ page: index, kind: 'draw', points, color, width: penWidth() });
    };
    sheet.svg.addEventListener('pointermove', move);
    sheet.svg.addEventListener('pointerup', end);
    sheet.svg.addEventListener('pointercancel', end);
  });
}

function setTool(t) {
  if (t === 'sign' && !signature) openPad();
  if (t === 'highlight' && color === COLORS[0]) setColor('#fbc02d');
  else if (t !== 'highlight' && t !== 'select' && tool === 'highlight') setColor(COLORS[0]);
  tool = t;
  document.body.dataset.tool = t;
  if (t !== 'select') select(null);
  for (const b of document.querySelectorAll('[data-tool]')) if (b.tagName === 'BUTTON') b.setAttribute('aria-pressed', String(b.dataset.tool === t));
}
function setColor(c) {
  color = c;
  for (const b of $('colors').children) b.setAttribute('aria-checked', String(b.dataset.color === c));
}
for (const c of COLORS) {
  const b = document.createElement('button');
  Object.assign(b, { type: 'button', className: 'swatch' });
  b.dataset.color = c;
  b.style.background = c;
  b.setAttribute('role', 'radio');
  b.setAttribute('aria-label', { '#111111': 'Black', '#d93025': 'Red', '#1a73e8': 'Blue', '#188038': 'Green', '#fbc02d': 'Yellow' }[c]);
  b.addEventListener('click', () => setColor(c));
  $('colors').append(b);
}
setColor(color);
for (const b of document.querySelectorAll('button[data-tool]')) b.addEventListener('click', () => setTool(b.dataset.tool));
document.body.dataset.tool = tool;
const takeBack = () => {
  const back = undo.pop();
  if (back) back();
  $('undo').disabled = !undo.length;
};
$('undo').addEventListener('click', takeBack);
$('remove').addEventListener('click', () => selected && removeMark(selected));
addEventListener('keydown', (e) => {
  if ($('pad').open) return;
  const mod = e.metaKey || e.ctrlKey;
  if (mod && e.key.toLowerCase() === 'z') return e.preventDefault(), takeBack();
  if (mod && e.key.toLowerCase() === 's') return e.preventDefault(), save();
  if (mod || e.altKey) return;
  if ((e.key === 'Backspace' || e.key === 'Delete') && selected) return e.preventDefault(), removeMark(selected);
  const t = { v: 'select', h: 'highlight', d: 'draw', t: 'text', s: 'sign', Escape: 'select' }[e.key];
  if (t) setTool(t);
});

// ---- signature

let padStrokes = [];
function openPad() {
  padStrokes = [];
  paintPad();
  $('pad').showModal();
}
function paintPad() {
  const c = $('ink').getContext('2d');
  c.clearRect(0, 0, 960, 320);
  Object.assign(c, { lineWidth: 6, lineCap: 'round', lineJoin: 'round', strokeStyle: '#111' });
  for (const s of padStrokes) {
    c.beginPath();
    s.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    if (s.length === 1) c.lineTo(s[0][0] + 0.1, s[0][1]);
    c.stroke();
  }
}
$('ink').addEventListener('pointerdown', (e) => {
  const r = $('ink').getBoundingClientRect();
  const at = (ev) => [((ev.clientX - r.left) / r.width) * 960, ((ev.clientY - r.top) / r.height) * 320];
  const s = [at(e)];
  padStrokes.push(s);
  $('ink').setPointerCapture(e.pointerId);
  const move = (ev) => (s.push(at(ev)), paintPad());
  $('ink').addEventListener('pointermove', move);
  $('ink').addEventListener('pointerup', () => $('ink').removeEventListener('pointermove', move), { once: true });
  paintPad();
});
$('pad-clear').addEventListener('click', () => ((padStrokes = []), paintPad()));
$('pad-cancel').addEventListener('click', () => $('pad').close());
$('pad').addEventListener('close', () => !signature && tool === 'sign' && setTool('select'));
$('pad-use').addEventListener('click', () => {
  const all = padStrokes.flat();
  if (!all.length) return;
  const x0 = Math.min(...all.map((p) => p[0]));
  const y0 = Math.min(...all.map((p) => p[1]));
  const w = Math.max(40, Math.max(...all.map((p) => p[0])) - x0);
  const h = Math.max(...all.map((p) => p[1])) - y0;
  signature = { strokes: padStrokes.map((s) => s.map(([x, y]) => [(x - x0) / w, (y - y0) / w])), ratio: h / w };
  $('pad').close();
  say('Click where the signature should go.');
});

// ---- pages

let sayTimer = 0;
function say(text, stay) {
  $('place').textContent = text;
  clearTimeout(sayTimer);
  if (!stay) sayTimer = setTimeout(place, 4000);
}
function place() {
  const mid = innerHeight / 2;
  const i = sheets.findIndex((s) => s.el.getBoundingClientRect().bottom > mid);
  $('place').textContent = sheets.length ? `Page ${(i === -1 ? sheets.length - 1 : i) + 1} of ${sheets.length}` : '';
}
addEventListener('scroll', place, { passive: true });

async function paint(sheet) {
  if (sheet.painted === scale || sheet.painting) return;
  sheet.painting = true;
  const want = scale;
  const ratio = Math.min(3, (devicePixelRatio || 1) * want);
  const viewport = sheet.page.getViewport({ scale: ratio });
  const canvas = document.createElement('canvas');
  canvas.width = Math.floor(viewport.width);
  canvas.height = Math.floor(viewport.height);
  try {
    await sheet.page.render({ canvas, viewport }).promise;
    if (sheet.canvas) sheet.canvas.remove();
    sheet.canvas = canvas;
    sheet.el.prepend(canvas);
    sheet.painted = want;
  } finally {
    sheet.painting = false;
  }
  if (sheet.near && sheet.painted !== scale) paint(sheet);
}
const near = new IntersectionObserver((entries) => {
  for (const e of entries) {
    const sheet = sheets[Number(e.target.dataset.i)];
    sheet.near = e.isIntersecting;
    if (e.isIntersecting) paint(sheet);
    else if (sheet.canvas) {
      // pages far away give their picture's memory back
      sheet.canvas.remove();
      sheet.canvas = null;
      sheet.painted = 0;
    }
  }
}, { rootMargin: '1200px 0px' });

function zoomTo(next) {
  const was = scale;
  scale = Math.min(4, Math.max(0.25, next));
  const mid = (scrollY + innerHeight / 2) * (scale / was);
  for (const s of sheets) {
    s.el.style.width = `${s.viewport.width * scale}px`;
    s.el.style.height = `${s.viewport.height * scale}px`;
    if (s.near) paint(s);
  }
  scrollTo(0, mid - innerHeight / 2);
  $('zoom').textContent = `${Math.round(scale * 100)}%`;
}
$('in').addEventListener('click', () => zoomTo(scale * 1.2));
$('out').addEventListener('click', () => zoomTo(scale / 1.2));

async function open() {
  const doc = await api.loadPdf();
  if (!doc) return void ($('message').textContent = 'This PDF is no longer open here. Open it again and click Mark up.');
  bytes = new Uint8Array(doc.data);
  name = doc.name;
  document.title = `Mark up ${name}`;
  const pdf = await pdfjs.getDocument({ data: bytes.slice(), isEvalSupported: false, cMapUrl: `${BASE}cmaps/`, cMapPacked: true, standardFontDataUrl: `${BASE}standard_fonts/`, wasmUrl: `${BASE}wasm/` }).promise;
  for (let i = 0; i < pdf.numPages; i++) {
    const page = await pdf.getPage(i + 1);
    const viewport = page.getViewport({ scale: 1 });
    const el = document.createElement('div');
    el.className = 'sheet';
    el.dataset.i = i;
    const svg = svgEl('svg', { viewBox: `0 0 ${viewport.width} ${viewport.height}` });
    el.append(svg);
    const sheet = { page, viewport, el, svg, painted: 0 };
    sheets.push(sheet);
    $('pages').append(el);
    wire(sheet, i);
  }
  zoomTo(Math.min(1.5, (innerWidth - 60) / Math.max(...sheets.map((s) => s.viewport.width))));
  sheets.forEach((s) => near.observe(s.el));
  $('message').hidden = true;
  place();
}

// ---- saving: the marks become part of the PDF's pages

const toRgb = (hex) => rgb(...[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255));

// Text the PDF's built-in font can't write (Arabic, emoji…) goes in as a sharp picture.
function textPicture(m) {
  const k = 4;
  const lines = m.text.split('\n');
  const c = document.createElement('canvas').getContext('2d');
  c.font = `${m.size * k}px ${FONT}`;
  const w = Math.max(...lines.map((l) => c.measureText(l).width)) / k + 2;
  const h = m.size * 1.2 * lines.length + m.size * 0.3;
  c.canvas.width = Math.ceil(w * k);
  c.canvas.height = Math.ceil(h * k);
  c.font = `${m.size * k}px ${FONT}`;
  c.fillStyle = m.color;
  lines.forEach((l, i) => c.fillText(l, 0, m.size * k * (0.93 + i * 1.2)));
  return { url: c.canvas.toDataURL('image/png'), w, h };
}

export async function build() {
  const pdf = await PDFDocument.load(bytes);
  const pages = pdf.getPages();
  let font = null;
  for (const m of marks) {
    const page = pages[m.page];
    const { viewport } = sheets[m.page];
    const dx = m.dx || 0;
    const dy = m.dy || 0;
    const to = (x, y) => viewport.convertToPdfPoint(x + dx, y + dy);
    // which way "right" is on this page (pages can be turned)
    const [ox, oy] = to(0, 0);
    const [rx, ry] = to(1, 0);
    const unit = Math.hypot(rx - ox, ry - oy);
    const turn = degrees((Math.atan2(ry - oy, rx - ox) * 180) / Math.PI);
    const ink = toRgb(m.color);
    const strokes = (lists, width) => {
      page.pushOperators(pushGraphicsState(), setLineWidth(width * unit), setLineCap(LineCapStyle.Round), setLineJoin(LineJoinStyle.Round), setStrokingColor(ink));
      for (const points of lists) {
        page.pushOperators(moveTo(...points[0]), ...(points.length > 1 ? points.slice(1) : [[points[0][0] + 0.01, points[0][1]]]).map((p) => lineTo(...p)), stroke());
      }
      page.pushOperators(popGraphicsState());
    };
    if (m.kind === 'highlight') {
      for (const r of m.rects) {
        const [x1, y1] = to(r.x, r.y);
        const [x2, y2] = to(r.x + r.w, r.y + r.h);
        page.drawRectangle({ x: Math.min(x1, x2), y: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1), color: ink, opacity: 0.45, blendMode: BlendMode.Multiply });
      }
    } else if (m.kind === 'draw') strokes([m.points.map((p) => to(...p))], m.width);
    else if (m.kind === 'sign') strokes(m.strokes.map((s) => s.map(([x, y]) => to(m.x + x * m.w, m.y + y * m.w))), 1.6);
    else if (m.kind === 'text') {
      font ||= await pdf.embedFont(StandardFonts.Helvetica);
      const lines = m.text.split('\n');
      let plain = true;
      try {
        lines.forEach((l) => font.encodeText(l));
      } catch {
        plain = false;
      }
      if (plain) {
        lines.forEach((l, i) => {
          const [x, y] = to(m.x, m.y + m.size * (0.93 + i * 1.2));
          if (l) page.drawText(l, { x, y, size: m.size * unit, font, color: ink, rotate: turn });
        });
      } else {
        const pic = textPicture(m);
        const [x, y] = to(m.x, m.y + pic.h);
        page.drawImage(await pdf.embedPng(pic.url), { x, y, width: pic.w * unit, height: pic.h * unit, rotate: turn });
      }
    }
  }
  return pdf.save();
}

async function save() {
  if (!marks.length && !dirty) return;
  if (document.activeElement && document.activeElement.className === 'typing') document.activeElement.blur();
  $('save').disabled = true;
  try {
    const result = await api.savePdf(await build());
    if (result) {
      dirty = false;
      say(`Saved ${result}`);
    } else $('save').disabled = false;
  } catch (err) {
    $('save').disabled = false;
    say(/encrypt/i.test(err.message) ? 'This PDF is password-protected, so a marked copy can’t be saved.' : `Couldn’t save: ${err.message}`, true);
  }
}
$('save').addEventListener('click', save);

// closing with unsaved marks asks first (and so does quitting: main.js asks through the symbol)
addEventListener('beforeunload', (e) => dirty && e.preventDefault());
window[Symbol.for('operecs.wouldWarnOnUnload')] = () => dirty;
window.__pdf = { marks, sheets, build, addMark }; // for scripts/tools-test.js

open().catch((err) => {
  $('message').hidden = false;
  $('message').textContent = /password/i.test(err.name + err.message) ? 'This PDF needs a password, so it can’t be marked up here.' : `This PDF couldn’t be opened (${err.message}).`;
});
