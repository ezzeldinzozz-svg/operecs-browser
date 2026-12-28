'use strict';

// One feature, mentioned once at the moment it would help (lib/hints.js decides when). It leaves by
// itself, unless the pointer is on it.

const $ = (id) => document.getElementById(id);
const STAYS = 14000;
let shown = null;
let timer = null;

const leave = (what) => {
  clearTimeout(timer);
  if (!shown) return;
  shown = null;
  document.body.classList.remove('in');
  browserAPI.hintDone(what);
};
const wait = () => {
  clearTimeout(timer);
  timer = setTimeout(() => leave('passed'), STAYS);
};

browserAPI.onHint(({ id, title, text, keys, accent }) => {
  const f = FEATURES.find((x) => x.id === id);
  document.documentElement.dataset.accent = accent || 'violet';
  shown = f;
  $('picture').replaceChildren(scene(id));
  $('title').textContent = title;
  $('text').textContent = '';
  for (const part of text.split(/(\{[^}]+\})/)) $('text').append(part.startsWith('{') ? capsEl(keys[part.slice(1, -1)]) : part);
  $('try').hidden = !f.cmd || id === 'peek';
  requestAnimationFrame(() => document.body.classList.add('in'));
  wait();
});
$('hint').addEventListener('pointerenter', () => clearTimeout(timer));
$('hint').addEventListener('pointerleave', () => shown && wait());
$('close').addEventListener('click', () => leave('closed'));
$('try').addEventListener('click', () => leave('try'));
$('more').addEventListener('click', (e) => (e.preventDefault(), leave('more')));
