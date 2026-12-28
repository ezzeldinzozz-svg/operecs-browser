'use strict';

// The Highlights part of the notes panel (lib/marks.js): everything marked with the highlighter, page by
// page, in the inks it was marked with. Uses $ and api from notes.js.

const MARK_ICONS = {
  copy: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5.750 5.750h7.500v7.500h-7.500zM10.250 5.500V2.750h-7.500v7.500H5.500"/></svg>',
  note: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.250 2.750h6l3.500 3.500v7h-9.500zM9 2.750V6.500h3.750M5.750 9h4.500M5.750 11h3"/></svg>',
};
const MARK_INKS = { honey: 'Honey', fern: 'Fern', rose: 'Rose', violet: 'Violet' };
let marksShown = new Set(Object.keys(MARK_INKS));
let marksUndo = 0;

for (const [ink, name] of Object.entries(MARK_INKS)) {
  const b = Object.assign(document.createElement('button'), { title: name });
  b.dataset.ink = ink;
  b.setAttribute('aria-label', name);
  b.setAttribute('aria-pressed', 'true');
  b.addEventListener('click', () => {
    // the first click shows only this one; clicking the only one shows all of them again
    const all = Object.keys(MARK_INKS);
    if (marksShown.size === all.length) marksShown = new Set([ink]);
    else if (marksShown.has(ink)) marksShown.delete(ink);
    else marksShown.add(ink);
    if (!marksShown.size) marksShown = new Set(all);
    for (const x of $('mark-inks').children) x.setAttribute('aria-pressed', String(marksShown.has(x.dataset.ink)));
    drawMarks();
  });
  $('mark-inks').append(b);
}

function markTool(label, svg, fn) {
  const b = Object.assign(document.createElement('button'), { className: 'x', innerHTML: svg, title: label }); // fixed markup
  b.setAttribute('aria-label', label);
  b.addEventListener('click', (e) => { e.stopPropagation(); fn(b); });
  return b;
}

// A moment of a video: its picture and its time instead of words
function momentFace(m) {
  const go = Object.assign(document.createElement('button'), { className: 'mark-moment', title: 'Go to this moment' });
  const pic = document.createElement('span');
  pic.className = 'moment-pic';
  pic.append(Object.assign(document.createElement('b'), { textContent: m.clock }));
  api.markPicture(m.id).then((src) => src && pic.prepend(Object.assign(document.createElement('img'), { src, alt: '' })));
  go.append(pic, Object.assign(document.createElement('span'), { className: 'moment-note', textContent: m.note || 'No note' }));
  go.classList.toggle('bare', !m.note);
  go.addEventListener('click', () => api.openMark(m.id));
  return go;
}

function markRow(m, nth) {
  const row = Object.assign(document.createElement('div'), { className: 'mark' });
  row.setAttribute('role', 'listitem');
  row.style.setProperty('--nth', Math.min(nth, 14));
  if (m.clock) row.append(momentFace(m));
  const go = Object.assign(document.createElement('button'), { className: 'mark-text', title: 'Show it in the page' });
  const words = document.createElement('span');
  words.dataset.ink = m.ink;
  words.textContent = m.text.replace(/\s*\n\s*/g, ' \u00b6 ');
  go.append(words);
  go.addEventListener('click', () => api.openMark(m.id));
  if (!m.clock) row.append(go);
  if (m.note && !m.clock) row.append(Object.assign(document.createElement('p'), { className: 'mark-note', textContent: m.note }));
  const acts = Object.assign(document.createElement('div'), { className: 'mark-acts' });
  acts.append(
    markTool('Copy', MARK_ICONS.copy, async (b) => { await navigator.clipboard.writeText(m.clock ? `${m.clock} ${m.note}`.trim() : m.text).catch(() => {}); b.classList.add('did'); setTimeout(() => b.classList.remove('did'), 900); }),
    markTool('Remove', NOTE_X, async () => {
      const h = row.offsetHeight;
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) await row.animate([{ height: `${h}px`, opacity: 1 }, { height: 0, paddingBlock: 0, opacity: 0 }], { duration: 190, easing: 'cubic-bezier(.4,0,.2,1)' }).finished.catch(() => {});
      await api.removeMark(m.id);
      $('mark-undo').hidden = false;
      clearTimeout(marksUndo);
      marksUndo = setTimeout(() => ($('mark-undo').hidden = true), 7000);
    }),
  );
  row.append(acts);
  return row;
}

async function drawMarks(first = false) {
  if ($('marks-view').hidden) return;
  const pages = await api.marksList();
  const words = $('mark-find').value.toLowerCase().split(/\s+/).filter(Boolean);
  const box = $('marks');
  box.classList.toggle('fresh', first);
  let nth = 0;
  const groups = pages.map((p) => {
    const found = p.marks.filter((m) => marksShown.has(m.ink) && words.every((w) => `${m.clock || ''} ${m.text} ${m.note} ${p.title} ${p.site}`.toLowerCase().includes(w)));
    if (!found.length) return null;
    const g = Object.assign(document.createElement('div'), { className: 'mark-page' });
    const head = document.createElement('header');
    if (p.icon) head.append(Object.assign(document.createElement('img'), { src: p.icon, alt: '' }));
    const t = document.createElement('div');
    t.append(Object.assign(document.createElement('b'), { textContent: p.title, title: p.title }), Object.assign(document.createElement('small'), { textContent: `${p.site.replace(/^www\./, '')} \u00b7 ${ago(p.last)}` }));
    head.append(t, markTool('Make a note of these', MARK_ICONS.note, async () => { const file = await api.marksToNote(p.page); if (file) { await half('notes'); openNote(file); } }));
    g.append(head, ...found.map((m) => markRow(m, nth++)));
    return g;
  }).filter(Boolean);
  $('mark-inks').hidden = $('mark-find').hidden = !pages.length;
  if (groups.length) return box.replaceChildren(...groups);
  const none = Object.assign(document.createElement('div'), { className: 'marks-none' });
  if (pages.length) none.append(Object.assign(document.createElement('p'), { textContent: 'Nothing found.' }));
  else {
    const line = document.createElement('p');
    const s = Object.assign(document.createElement('span'), { textContent: 'The words worth keeping' });
    s.dataset.ink = 'honey';
    line.append(s);
    none.append(line, Object.assign(document.createElement('small'), { textContent: `Select text on any page and press ${api.keys('⇧⌘U')}. It stays marked there and is kept here.` }));
  }
  box.replaceChildren(none);
}

$('mark-find').addEventListener('input', () => drawMarks());
$('mark-undo').addEventListener('click', async () => { $('mark-undo').hidden = true; await api.undoMark(); });
$('mark-pen').addEventListener('click', () => api.startMarker());
api.onMarksChanged(() => drawMarks());
api.onNotesHalf((name) => half(name));
