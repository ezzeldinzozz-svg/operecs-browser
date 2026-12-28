'use strict';

// Settings → Appearance: the little window that looks like yours, the toolbar's buttons and the accent
// colors. Also the choices drawn as segments: a <select data-seg> stays the real control underneath.

const ACCENT_SWATCHES = [
  ['violet', 'Violet', '#9b6cff'],
  ['blue', 'Blue', '#4f8cff'],
  ['emerald', 'Emerald', '#2ecc8f'],
  ['amber', 'Amber', '#f5a524'],
  ['rose', 'Rose', '#f76a8a'],
  ['cyan', 'Cyan', '#36c2d6'],
];

const TOOLBAR_ICONS = {
  back: '<path d="M9.75 3.75 5.5 8l4.25 4.25"/>',
  forward: '<path d="M6.25 3.75 10.5 8l-4.25 4.25"/>',
  reload: '<path d="M13 8a5 5 0 1 1-1.46-3.54L13 5.9"/><path d="M13 2.75V5.9H9.85"/>',
  home: '<path d="M2.75 7.25 8 2.75l5.25 4.5v5.25a1 1 0 0 1-1 1h-8.5a1 1 0 0 1-1-1z"/>',
  shield: '<path d="M8 2 3.25 3.75v3.9c0 2.9 1.95 5.2 4.75 6.35 2.8-1.15 4.75-3.45 4.75-6.35v-3.9z"/>',
  extensions: '<rect x="2.5" y="2.5" width="4.25" height="4.25" rx="1.1"/><rect x="2.5" y="9.25" width="4.25" height="4.25" rx="1.1"/><rect x="9.25" y="9.25" width="4.25" height="4.25" rx="1.1"/><path d="m11.375 1.9 2.725 2.725-2.725 2.725L8.65 4.625z"/>',
  reader: '<path d="M3 4.25h10M3 8h10M3 11.75h6"/>',
  media: '<path d="M3 6.5v3M6.35 4v8M9.65 5.5v5M13 7v2"/>',
  apps: '<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M9.5 3v10"/><path d="M11.6 6h.4M11.6 8.25h.4"/>',
  notes: '<rect x="3" y="2.5" width="10" height="11" rx="1.75"/><path d="M5.75 6h4.5M5.75 9h2.75"/>',
  star: '<path d="m8 2.25 1.75 3.6 3.95.55-2.87 2.77.7 3.93L8 11.23 4.47 13.1l.7-3.93L2.3 6.4l3.95-.55z"/>',
  later: '<path d="M8 4.5C6.8 3.6 5 3.25 2.5 3.25v8.5c2.5 0 4.3.35 5.5 1.25 1.2-.9 3-1.25 5.5-1.25v-8.5C11 3.25 9.2 3.6 8 4.5z"/><path d="M8 4.5V13"/>',
  split: '<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M8 3v10"/>',
  device: '<rect x="4.5" y="2" width="7" height="12" rx="1.75"/><path d="M7.25 11.75h1.5"/>',
  screenshot: '<path d="M2.5 5.5V4A1.5 1.5 0 0 1 4 2.5h1.5M10.5 2.5H12A1.5 1.5 0 0 1 13.5 4v1.5M13.5 10.5V12a1.5 1.5 0 0 1-1.5 1.5h-1.5M5.5 13.5H4A1.5 1.5 0 0 1 2.5 12v-1.5"/><circle cx="8" cy="8" r="1.75"/>',
  translate: '<path d="M2 4h6.25M5.125 2.5V4M7 4c-.5 2.4-2 4.2-4.5 5.25M3.5 4c.5 1.9 1.7 3.3 3.3 4.2"/><path d="M8 13.5l2.75-6.25 2.75 6.25M8.9 11.5h3.7"/>',
  readAloud: '<path d="M2.75 6.25v3.5H5l3 2.5v-8.5l-3 2.5z"/><path d="M10.5 6.1a2.7 2.7 0 0 1 0 3.8M12.3 4.3a5.2 5.2 0 0 1 0 7.4"/>',
  bookmarks: '<path d="M4.75 2.5h6.5a1 1 0 0 1 1 1v10L8 10.75 3.75 13.5v-10a1 1 0 0 1 1-1z"/>',
  history: '<circle cx="8" cy="8" r="5.75"/><path d="M8 4.9V8l2.1 1.4"/>',
  notifications: '<path d="M4 6.75a4 4 0 0 1 8 0V9.5l1.25 2H2.75L4 9.5z"/><path d="M6.6 13.4a1.5 1.5 0 0 0 2.8 0"/>',
  downloads: '<path d="M8 2.5v7.5M4.75 6.75 8 10l3.25-3.25M3 13.25h10"/>',
  profile: '<circle cx="8" cy="5.5" r="2.6"/><path d="M3 13.25c.4-2.5 2.4-4 5-4s4.6 1.5 5 4"/>',
  settings: '<path d="M2.25 5h6M11.75 5h2M2.25 11h2M7.75 11h6"/><circle cx="10" cy="5" r="1.75"/><circle cx="6" cy="11" r="1.75"/>',
};

const toolbarIcon = (id) => `<svg viewBox="0 0 16 16" aria-hidden="true">${TOOLBAR_ICONS[id] || ''}</svg>`;

// ---- segments

for (const select of document.querySelectorAll('select[data-seg]')) {
  const seg = document.createElement('span');
  seg.className = 'seg';
  seg.setAttribute('role', 'radiogroup');
  seg.setAttribute('aria-label', select.closest('.set').querySelector('b').textContent);
  for (const o of select.options) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset.value = o.value;
    b.setAttribute('role', 'radio');
    b.textContent = o.textContent;
    b.addEventListener('click', (e) => {
      e.preventDefault();
      if (select.value === o.value) return;
      select.value = o.value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
      syncSegments();
    });
    seg.append(b);
  }
  seg.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
    if (!step) return;
    e.preventDefault();
    const all = [...seg.children];
    const next = all[(all.findIndex((b) => b.dataset.value === select.value) + step + all.length) % all.length];
    next.click();
    next.focus();
  });
  select.hidden = true;
  select.after(seg);
}
function syncSegments() {
  for (const select of document.querySelectorAll('select[data-seg]')) {
    for (const b of select.nextElementSibling.children) {
      const on = b.dataset.value === select.value;
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
    }
  }
}

// ---- the little window

const live = document.getElementById('live');
live.innerHTML = `
  <div class="lw">
    <div class="lw-tabs"><span class="lw-lights"><i></i><i></i><i></i></span><span class="lw-tab on"><i></i><b>Harbour</b></span><span class="lw-tab"><i></i><b>Recipes</b></span><span class="lw-tab"><i></i><b>Tickets</b></span><span class="lw-plus"></span></div>
    <div class="lw-bar"><span class="lw-nav">${['back', 'forward', 'reload'].map(toolbarIcon).join('')}</span><span class="lw-address">harbour.example</span><span class="lw-buttons"></span></div>
    <div class="lw-marks"><span><i></i>News</span><span><i></i>Work</span><span><i></i>Music</span></div>
    <div class="lw-page"><div class="lw-sea"></div><h5>Boats leave at nine</h5><p></p><p></p><p></p></div>
  </div>`;
const lw = live.firstElementChild;
const calmLook = matchMedia('(prefers-reduced-motion: reduce)');
const pick = (id) => document.getElementById(id);
const byOrder = (defs, order) => {
  const rank = (d) => (order.includes(d.id) ? order.indexOf(d.id) : 100 + defs.indexOf(d));
  return [...defs].sort((a, b) => rank(a) - rank(b));
};

let lookNow = '';
function drawLive() {
  // what the switches on this page say, so it changes together with them
  const side = pick('vertical-tabs').checked;
  const look = {
    side,
    icons: side && pick('vertical-tabs-collapsed').checked,
    under: side && pick('vertical-newtab-under').checked,
    density: pick('density').value,
    marks: pick('show-bookmarks-bar').checked && !pick('bookmarks-bar-hover').checked,
    tint: pick('tint-bar').checked,
    dark: pick('force-dark').checked,
    home: !!latestToolbarButtons.home,
    buttons: byOrder(latestToolbarDefs, latestToolbarOrder).filter((d) => latestToolbarButtons[d.id] && d.id !== 'home').map((d) => d.id),
  };
  const key = JSON.stringify(look);
  if (key === lookNow) return;
  const paint = () => {
    for (const c of ['side', 'icons', 'under', 'marks', 'tint', 'dark']) lw.classList.toggle(c, look[c]);
    lw.dataset.density = look.density;
    lw.querySelector('.lw-nav').innerHTML = [...['back', 'forward', 'reload'], ...(look.home ? ['home'] : [])].map(toolbarIcon).join('');
    lw.querySelector('.lw-buttons').innerHTML = look.buttons.map((id) => `<span style="view-transition-name: lw-${id.toLowerCase()}">${toolbarIcon(id)}</span>`).join('');
  };
  const first = !lookNow;
  lookNow = key;
  if (first || calmLook.matches || !document.startViewTransition || live.offsetParent === null) paint();
  else document.startViewTransition(paint).finished.catch(() => {});
}
for (const id of ['vertical-tabs', 'vertical-tabs-collapsed', 'vertical-newtab-under', 'density', 'show-bookmarks-bar', 'bookmarks-bar-hover', 'tint-bar', 'force-dark', 'show-home']) {
  pick(id).addEventListener('change', () => requestAnimationFrame(drawLive));
}

// ---- toolbar buttons

function renderToolbarButtons(defs, state) {
  const grid = document.getElementById('toolbar-buttons-grid');
  grid.textContent = '';
  const sorted = byOrder(defs, latestToolbarOrder);
  const move = async (id, before) => {
    const ids = sorted.map((d) => d.id).filter((x) => x !== id && x !== 'home');
    ids.splice(before === null ? ids.length : ids.indexOf(before), 0, id);
    latestToolbarOrder = ids;
    await browserAPI.setSetting('toolbarOrder', ids);
    renderToolbarButtons(latestToolbarDefs, latestToolbarButtons);
    const again = grid.querySelector(`[data-id="${id}"]`);
    if (again) again.focus();
  };
  for (const d of sorted) {
    const isOn = !!state[d.id];
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'tool-chip' + (isOn ? ' on' : '');
    chip.setAttribute('aria-pressed', String(isOn));
    chip.dataset.id = d.id;
    chip.innerHTML = toolbarIcon(d.id);
    chip.append(d.label);
    if (d.id !== 'home') {
      // the Home button sits at the start of the toolbar, the rest can be put in any order
      chip.draggable = true;
      chip.title = browserAPI.keys('Click to show or hide. Drag, or ⌥ and the arrow keys, to move.');
      chip.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('text/x-operecs-button', d.id);
        chip.classList.add('dragging');
      });
      chip.addEventListener('dragend', () => chip.classList.remove('dragging'));
      chip.addEventListener('dragover', (e) => {
        if (!e.dataTransfer.types.includes('text/x-operecs-button')) return;
        e.preventDefault();
        chip.classList.add('drop-before');
      });
      chip.addEventListener('dragleave', () => chip.classList.remove('drop-before'));
      chip.addEventListener('drop', (e) => {
        e.preventDefault();
        const id = e.dataTransfer.getData('text/x-operecs-button');
        if (id && id !== d.id) move(id, d.id);
      });
      chip.addEventListener('keydown', (e) => {
        if (!e.altKey || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        const ids = sorted.map((x) => x.id).filter((x) => x !== 'home');
        const i = ids.indexOf(d.id) + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 2);
        if (i >= 0 && i <= ids.length) move(d.id, ids[i] === undefined ? null : ids[i]);
      });
    }
    chip.addEventListener('click', async () => {
      latestToolbarButtons = { ...latestToolbarButtons, [d.id]: !isOn };
      if (d.id === 'home') document.getElementById('show-home').checked = !isOn;
      await browserAPI.setSetting('toolbarButtons', latestToolbarButtons);
      renderToolbarButtons(latestToolbarDefs, latestToolbarButtons);
      grid.querySelector(`[data-id="${d.id}"]`).focus();
    });
    grid.append(chip);
  }
  drawLive();
}

document.getElementById('toolbar-reset').addEventListener('click', async () => {
  latestToolbarButtons = Object.fromEntries(latestToolbarDefs.map((d) => [d.id, !!d.defaultOn]));
  latestToolbarOrder = [];
  document.getElementById('show-home').checked = !!latestToolbarButtons.home;
  await browserAPI.setSetting('toolbarOrder', []);
  await browserAPI.setSetting('toolbarButtons', latestToolbarButtons);
  renderToolbarButtons(latestToolbarDefs, latestToolbarButtons);
});

// ---- accent colors

function renderAccentSwatches(current) {
  const box = document.getElementById('accent-swatches');
  box.textContent = '';
  for (const [id, label, hex] of ACCENT_SWATCHES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'accent-swatch' + (id === current ? ' sel' : '');
    btn.style.background = hex;
    btn.title = label;
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-label', label);
    btn.setAttribute('aria-checked', String(id === current));
    btn.addEventListener('click', async () => {
      document.documentElement.dataset.accent = id;
      await browserAPI.setSetting('accentColor', id);
      renderAccentSwatches(id);
    });
    box.append(btn);
  }
}
