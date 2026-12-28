'use strict';

// Settings: its pages, the search over single settings, and "at a glance". Runs last: opening a section
// or a site from the address uses everything above it.

const panels = [...document.querySelectorAll('.settings-panel')];
const navButtons = [...document.querySelectorAll('#settings-tabs button')];
const searchBox = document.getElementById('settings-search');
const found = document.getElementById('found');
const calmNav = matchMedia('(prefers-reduced-motion: reduce)');

// ---------------------------------------------------------------- pages

function selectSettingsTab(tab, { top = true } = {}) {
  if (!panels.some((p) => p.dataset.tab === tab)) tab = 'general';
  stopRecording();
  activeTabId = tab;
  if (searchBox.value) searchBox.value = '';
  endSearch();
  if (top) window.scrollTo(0, 0);
  if (tab === 'general') drawGlance();
  if (tab === 'appearance') drawLive();
  if (tab === 'shortcuts') drawBoard();
}
function showActive() {
  for (const p of panels) p.hidden = p.dataset.tab !== activeTabId;
  for (const b of navButtons) {
    if (b.dataset.tab === activeTabId) {
      b.setAttribute('aria-current', 'page');
      b.parentElement.scrollLeft = b.offsetLeft - 80; // (narrow windows: the pages are a row)
    } else b.removeAttribute('aria-current');
  }
}
for (const b of navButtons) {
  b.addEventListener('click', () => {
    history.replaceState(null, '', `#${b.dataset.tab}`);
    selectSettingsTab(b.dataset.tab);
  });
}
document.getElementById('settings-tabs').addEventListener('keydown', (e) => {
  const step = { ArrowDown: 1, ArrowUp: -1 }[e.key];
  const all = navButtons.filter((b) => !b.hidden);
  if (!step || !all.includes(document.activeElement)) return;
  e.preventDefault();
  all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus();
});

// One setting, brought to where you look and lit up for a moment
function showRow(el) {
  const panel = el.closest('.settings-panel');
  selectSettingsTab(panel.dataset.tab, { top: false });
  for (let d = el.closest('details'); d; d = d.parentElement.closest('details')) d.open = true;
  const row = el.closest('.set') || el.closest('details') || el.closest('.group') || el;
  requestAnimationFrame(() => {
    row.scrollIntoView({ block: row.offsetHeight > innerHeight * 0.6 ? 'start' : 'center', behavior: calmNav.matches ? 'auto' : 'smooth' });
    row.classList.add('here');
    setTimeout(() => row.classList.remove('here'), 2200);
  });
}

function openFromAddress() {
  const h = decodeURIComponent(location.hash.slice(1));
  if (h.startsWith('site=')) {
    selectSettingsTab('sites');
    showSite(h.slice(5));
  } else if (h === 'clear') showRow(document.getElementById('clear'));
  else if (panels.some((p) => p.dataset.tab === h)) selectSettingsTab(h);
  else if (h && document.getElementById(h) && document.getElementById(h).closest('.settings-panel')) showRow(document.getElementById(h));
  else selectSettingsTab(h ? 'general' : activeTabId);
}
window.addEventListener('hashchange', openFromAddress);

// ---------------------------------------------------------------- search

const wordsOf = (el) => {
  const options = [...el.querySelectorAll('option')].map((o) => o.textContent).join(' ');
  return `${el.textContent} ${el.dataset.w || ''} ${options}`.toLowerCase();
};
function endSearch() {
  document.body.classList.remove('searching');
  found.hidden = true;
  for (const el of document.querySelectorAll('.out')) el.classList.remove('out');
  if (CSS.highlights) CSS.highlights.delete('found');
  for (const b of navButtons) delete b.dataset.count;
  showActive();
}
function search() {
  const words = searchBox.value.toLowerCase().split(/\s+/).filter(Boolean).map((w) => (w.length > 3 ? w.replace(/s$/, '') : w)); // ("cookies" finds "cookie banners")
  if (!words.length) return endSearch();
  stopRecording();
  document.body.classList.add('searching');
  let total = 0;
  for (const panel of panels) {
    const nav = navButtons.find((b) => b.dataset.tab === panel.dataset.tab);
    const page = panel.dataset.title.toLowerCase();
    let here = 0;
    for (const group of panel.querySelectorAll('.group')) {
      const heading = `${page} ${[...group.querySelectorAll(':scope > h3, :scope > p')].map((e) => e.textContent).join(' ')} ${group.dataset.w || ''}`.toLowerCase();
      const rows = [...group.querySelectorAll('.set:not(.flat):not(.sub), .sub, .box > details, .key-row')].filter((r) => !r.closest('details') || r.matches('details') || r.matches('.key-row'));
      const whole = words.every((w) => heading.includes(w));
      let hits = 0;
      for (const r of rows) {
        const hit = !r.hidden && (whole || words.every((w) => `${heading} ${wordsOf(r)}`.includes(w)) && words.some((w) => wordsOf(r).includes(w)));
        r.classList.toggle('out', !hit);
        if (hit) hits++;
      }
      // groups that are a list or a form rather than rows
      if (!rows.length || (!hits && group.querySelector('.box.pad') && words.every((w) => `${heading} ${wordsOf(group)}`.includes(w)))) hits = words.every((w) => `${heading} ${wordsOf(group)}`.includes(w)) ? 1 : 0;
      const off = group.hidden || (group.parentElement.hidden && !group.parentElement.matches('.settings-panel'));
      group.classList.toggle('out', !hits || off);
      if (!off) here += hits;
    }
    if (nav.hidden) here = 0;
    panel.hidden = !here;
    if (here) nav.dataset.count = String(here);
    else delete nav.dataset.count;
    nav.removeAttribute('aria-current');
    total += here;
  }
  found.hidden = false;
  found.textContent = total ? `${total} setting${total === 1 ? '' : 's'} for “${searchBox.value.trim()}”` : `No setting for “${searchBox.value.trim()}”. `;
  if (!total) {
    const a = document.createElement('a');
    a.href = `browser://guide/#q=${encodeURIComponent(searchBox.value.trim())}`;
    a.textContent = 'Look in the guide';
    found.append(a);
  }
  markWords(words);
  window.scrollTo(0, 0);
}
function markWords(words) {
  if (!CSS.highlights) return;
  const ranges = [];
  for (const el of document.querySelectorAll('.settings-panel:not([hidden]) .group:not(.out) :is(b, i, h3)')) {
    if (el.closest('.out')) continue;
    for (const node of el.childNodes) {
      if (node.nodeType !== Node.TEXT_NODE) continue;
      const text = node.nodeValue.toLowerCase();
      for (const w of words) {
        for (let i = text.indexOf(w); i >= 0; i = text.indexOf(w, i + w.length)) {
          const r = new Range();
          r.setStart(node, i);
          r.setEnd(node, i + w.length);
          ranges.push(r);
        }
      }
    }
  }
  CSS.highlights.set('found', new Highlight(...ranges));
}
searchBox.addEventListener('input', search);
searchBox.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    searchBox.value = '';
    endSearch();
  } else if (e.key === 'Enter') {
    const first = document.querySelector('.settings-panel:not([hidden]) .group:not(.out) .set:not(.out)') || document.querySelector('.settings-panel:not([hidden]) .group:not(.out)');
    if (first) showRow(first);
  }
});
// a page's name above what was found there leads to it
for (const p of panels) p.querySelector('header h2').addEventListener('click', () => document.body.classList.contains('searching') && selectSettingsTab(p.dataset.tab));

// ---------------------------------------------------------------- rows

// what a row's switch belongs to, off: the row waits
function drawSubRows() {
  for (const row of document.querySelectorAll('.set[data-of]')) {
    const off = !document.getElementById(row.dataset.of).checked;
    row.classList.toggle('waits', off);
    const control = row.querySelector('input, select');
    control.disabled = off;
    for (const b of row.querySelectorAll('.seg button')) b.disabled = off;
  }
}
document.addEventListener('change', () => requestAnimationFrame(drawSubRows));

// a feature's keys, and the way to its place in the guide
function drawRowKeys() {
  const s = { shortcuts: customShortcuts, shortcutGroups: latestShortcutGroups };
  for (const row of document.querySelectorAll('.set[data-k], .set[data-f]')) {
    const name = row.querySelector('b');
    for (const old of row.querySelectorAll('.caps, .how')) old.remove();
    const acc = row.dataset.k && accOf(s, row.dataset.k);
    if (row.dataset.f) {
      const a = document.createElement('a');
      a.className = 'how';
      a.href = `browser://guide/#${row.dataset.f}`;
      a.textContent = 'How it works';
      name.after(a);
    }
    if (acc) row.querySelector(':scope > span').after(capsEl(acc));
  }
  document.getElementById('hide-keys').replaceChildren(capsEl(accOf(s, 'hide-element')));
}

// ---------------------------------------------------------------- at a glance

const ICON = (tab) => navButtons.find((b) => b.dataset.tab === tab).querySelector('svg').outerHTML;
const GUIDE_ICON = document.querySelector('.to-guide svg').outerHTML;
async function drawGlance() {
  const [s, def, sync, about, guide, phones] = await Promise.all([
    browserAPI.getSettings(), browserAPI.getDefaultBrowser(), browserAPI.syncStatus(), browserAPI.getAbout(), browserAPI.guideState(), browserAPI.remoteStatus(),
  ]);
  const level = { off: 'Off', standard: 'Standard', strict: 'Strict', custom: 'Your own mix' }[s.protectionLevel];
  const u = about.update;
  const here = phones.phones.filter((p) => p.here).length;
  const tiles = [
    [ICON('privacy'), 'Protection', level, s.protectionLevel === 'off' ? 'warn' : 'good', '#privacy'],
    [ICON('sync'), 'Sync', !sync.on ? 'Off' : sync.lastError ? 'Last sync failed' : `On, ${sync.devices.length + 1} device${sync.devices.length ? 's' : ''}`, sync.on ? (sync.lastError ? 'warn' : 'good') : '', '#sync'],
    [ICON('system'), `Version ${about.version}`, u.status === 'ready' ? `${u.version} is ready` : u.status === 'none' ? 'Up to date' : u.status === 'downloading' ? `Getting ${u.version}…` : 'Updates by itself', u.status === 'ready' ? 'new' : u.status === 'none' ? 'good' : '', '#system'],
    def.supported && [ICON('sites'), 'Default browser', def.isDefault ? 'Operecs' : 'Not Operecs', def.isDefault ? 'good' : 'warn', '#default-status'],
    !navButtons.find((b) => b.dataset.tab === 'remote').hidden && [ICON('remote'), 'Phone remote', !phones.on ? 'Off' : here ? `${here} connected` : `${phones.phones.length} phone${phones.phones.length === 1 ? '' : 's'}`, here ? 'good' : '', '#remote'],
    [GUIDE_ICON, 'Features tried', `${guide.tried.length} of ${guide.total}`, '', 'browser://guide/'],
  ].filter(Boolean);
  const box = document.getElementById('glance');
  const key = JSON.stringify(tiles);
  if (box.dataset.key === key) return;
  box.dataset.key = key;
  box.replaceChildren(...tiles.map(([icon, name, value, mood, href]) => {
    const a = document.createElement('a');
    a.href = href;
    a.className = `glance-tile ${mood}`;
    a.innerHTML = icon;
    a.append(Object.assign(document.createElement('small'), { textContent: name }), Object.assign(document.createElement('b'), { textContent: value }));
    return a;
  }));
}

// ---------------------------------------------------------------- the guide's card

for (const id of ['shelf', 'search', 'step-back']) document.getElementById('guide-scenes').append(scene(id));

afterSettings = () => {
  drawRowKeys();
  drawSubRows();
  syncSegments();
  if (activeTabId === 'general') drawGlance();
};
openFromAddress();
settingsReady.then(afterSettings);
