'use strict';

// browser://guide: every feature (features.js) as a card, to look through, search and try.
// #shelf leads to one of them, #q=words starts with a search.

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let cards = []; // { f, card, text }

function progress(tried) {
  const n = tried.length;
  $('progress').textContent = n ? `You’ve used ${n} of ${FEATURES.length}. ${n === FEATURES.length ? 'That’s all of it. Really.' : 'The rest is here whenever you need it.'}` : `${FEATURES.length} things, how to start each one, and a button to try it.`;
}

function search() {
  const words = $('q').value.toLowerCase().split(/\s+/).filter(Boolean);
  let any = false;
  for (const c of cards) {
    const hit = words.every((w) => c.text.includes(w));
    c.card.hidden = !hit;
    any ||= hit;
  }
  for (const s of document.querySelectorAll('.part')) s.hidden = ![...s.querySelectorAll('.fcard')].some((c) => !c.hidden);
  document.body.classList.toggle('searching', words.length > 0);
  $('none').hidden = any;
}

function goTo(hash) {
  const h = decodeURIComponent(hash.slice(1));
  if (h.startsWith('q=')) {
    $('q').value = h.slice(2);
    return search();
  }
  const el = h && document.getElementById(h);
  if (!el) return;
  if ($('q').value) ($('q').value = '', search());
  el.scrollIntoView({ block: el.matches('.fcard') ? 'center' : 'start', behavior: calm.matches ? 'auto' : 'smooth' });
  if (!el.matches('.fcard')) return;
  el.classList.add('here');
  setTimeout(() => el.classList.remove('here'), 2400);
}

(async () => {
  const [state, s] = await Promise.all([browserAPI.guideState(), browserAPI.getSettings()]);
  document.documentElement.dataset.accent = s.accentColor || 'violet';
  const words = new Map(s.shortcutGroups.flatMap((g) => g.items).map((c) => [c.id, `${c.label} ${(c.keywords || []).join(' ')}`]));
  for (const [id, title, line] of GUIDE_GROUPS) {
    const part = make('section', 'part');
    part.id = `part-${id}`;
    const head = make('header');
    head.append(make('h2', '', title), ...(line ? [make('p', '', line)] : []));
    const grid = make('div', 'cards');
    for (const f of FEATURES.filter((x) => x.group === id)) {
      const card = featureCard(f, state, s);
      grid.append(card);
      cards.push({ f, card, text: `${f.name} ${f.line} ${f.how} ${words.get(f.cmd) || ''} ${title}`.toLowerCase() });
    }
    part.append(head, grid);
    $('groups').append(part);
    const a = make('a', '', title);
    a.href = `#part-${id}`;
    $('jump').append(a);
  }
  progress(state.tried);
  goTo(location.hash);
})();

$('q').addEventListener('input', search);
$('q').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') ($('q').value = '', search());
  if (e.key === 'Enter') { const first = cards.find((c) => !c.card.hidden); if (first) first.card.querySelector('.try')?.focus(); }
});
window.addEventListener('hashchange', () => goTo(location.hash));
// back from trying something: it's ticked off
window.addEventListener('focus', async () => {
  const { tried } = await browserAPI.guideState();
  for (const c of cards) c.card.classList.toggle('tried', tried.includes(c.f.id));
  progress(tried);
});
