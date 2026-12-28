'use strict';

const api = window.browserAPI;
// Settings' toolbar button ids -> the elements in #toolcluster
const TOOLBAR_ELEMENTS = {
  shield: 'shield', extensions: ['extensions', 'extensions-btn'], reader: 'reader', media: 'media', notifications: 'bell', star: 'star', notes: 'notes-btn', apps: 'apps-btn',
  split: 'split-btn', screenshot: 'screenshot-btn', device: 'device-btn', translate: 'translate-btn', readAloud: 'readaloud-btn',
  bookmarks: 'bookmarks-btn', history: 'history-btn', downloads: 'downloads', profile: 'profile', settings: 'settings-btn',
};
const $ = (id) => document.getElementById(id);
const tablist = $('tablist');
const address = $('address');

// The tab strip doubles as the title bar: room for the macOS traffic lights / Windows buttons.
document.body.classList.add(navigator.platform.startsWith('Mac') ? 'mac' : navigator.platform.startsWith('Win') ? 'win' : 'linux');
api.onWindowFullscreen((on) => document.body.classList.toggle('fullscreen', !!on));

const SPEAKER = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.75 6.25v3.5H5l3 2.5v-8.5l-3 2.5z"/><path d="M10.5 6.1a2.7 2.7 0 0 1 0 3.8M12.3 4.3a5.2 5.2 0 0 1 0 7.4"/></svg>';
const SPEAKER_MUTED = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.75 6.25v3.5H5l3 2.5v-8.5l-3 2.5z"/><path d="m10.5 6.25 3.25 3.5M13.75 6.25l-3.25 3.5"/></svg>';

let dragId = null;
const TAB_DRAG_TYPE = 'application/x-operecs-tab';

// Stroke icons for the address bar suggestions (same family as the toolbar's).
const icon = (d) => `<svg class="ico" viewBox="0 0 16 16" aria-hidden="true">${d}</svg>`;
const ICONS = {
  go: icon('<path d="m4.5 11.5 7-7M5.75 4.5h5.75v5.75"/>'),
  search: icon('<circle cx="7" cy="7" r="4.25"/><path d="m13 13-2.9-2.9"/>'),
  tab: icon('<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M2 6.25h12"/>'),
  star: icon('<path d="m8 2.25 1.75 3.6 3.95.55-2.87 2.77.7 3.93L8 11.23 4.47 13.1l.7-3.93L2.3 6.4l3.95-.55z"/>'),
  history: icon('<circle cx="8" cy="8" r="5.75"/><path d="M8 4.9V8l2.1 1.4"/>'),
  answer: icon('<path d="M3.5 6h9M3.5 10h9"/>'),
  command: icon('<path d="m3.25 4.75 3.25 3.25-3.25 3.25M8.25 11.25h4.5"/>'),
};

ICONS.folder = icon('<path d="M2.25 4.5a1 1 0 0 1 1-1h2.9l1.5 1.75h5.1a1 1 0 0 1 1 1v5.25a1 1 0 0 1-1 1h-9.5a1 1 0 0 1-1-1z"/>');
const bmIcon = (kind) => {
  const s = document.createElement('span');
  s.className = 'ic';
  s.innerHTML = ICONS[kind]; // fixed markup
  return s;
};

let previewTimer = null;
let renamingGroupId = null;

function hideTabPreview() {
  clearTimeout(previewTimer);
  previewTimer = null;
  const box = $('tabpreview');
  if (box && !box.hidden) {
    box.hidden = true;
    setOverlay();
  }
}

function scheduleTabPreview(tabEl, tabId) {
  clearTimeout(previewTimer);
  previewTimer = setTimeout(async () => {
    if (!tabEl.isConnected) return;
    const info = await api.tabPreview(tabId);
    if (!info || !tabEl.matches(':hover')) return;
    const box = $('tabpreview');
    const img = $('tp-img');
    if (info.image) {
      img.src = info.image;
      img.hidden = false;
    } else {
      img.hidden = true;
    }
    $('tp-title').textContent = info.title || 'New Tab';
    let domain = info.url || '';
    try {
      if (/^https?:\/\//i.test(domain)) domain = new URL(domain).hostname.replace(/^www\./, '');
    } catch {}
    const memory = info.sleeping ? 'Sleeping' : info.memoryMB ? `${info.memoryMB >= 1000 ? (info.memoryMB / 1024).toFixed(1) + ' GB' : info.memoryMB + ' MB'} memory` : '';
    $('tp-domain').textContent = [domain, memory].filter(Boolean).join(' · ');
    const r = tabEl.getBoundingClientRect();
    if (document.body.classList.contains('vertical')) {
      box.style.left = `${Math.round(r.right + 8)}px`;
      box.style.top = `${Math.max(8, Math.min(innerHeight - 190, Math.round(r.top)))}px`;
    } else {
      box.style.top = `${Math.round(r.bottom + 6)}px`;
      box.style.left = `${Math.max(8, Math.min(innerWidth - 232, Math.round(r.left)))}px`;
    }
    box.hidden = false;
    setOverlay();
  }, 350);
}

document.addEventListener('mousemove', (e) => {
  if (!$('tabpreview').hidden && !e.target.closest('.tab')) hideTabPreview();
});

function renderGroupHeader(g) {
  const chip = document.createElement('div');
  chip.className = 'tab-group' + (g.collapsed ? ' collapsed' : '');
  chip.style.setProperty('--group-color', g.color || '#9b6cff');
  chip.dataset.groupId = g.id;
  const dot = document.createElement('span');
  dot.className = 'dot';
  chip.append(dot);
  if (renamingGroupId === g.id) {
    const input = document.createElement('input');
    input.type = 'text';
    input.value = g.name || '';
    input.placeholder = 'Group name';
    const commit = () => {
      if (renamingGroupId !== g.id) return;
      renamingGroupId = null;
      api.updateGroup(g.id, { name: input.value.trim() || 'Group' });
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') commit();
      else if (e.key === 'Escape') {
        renamingGroupId = null;
        api.updateGroup(g.id, {});
      }
    });
    input.addEventListener('blur', commit);
    chip.append(input);
    setTimeout(() => {
      input.focus();
      input.select();
    }, 0);
  } else {
    const label = document.createElement('span');
    label.textContent = g.name || 'Group';
    chip.append(label);
  }
  chip.addEventListener('click', (e) => {
    if (e.target.tagName === 'INPUT') return;
    api.toggleGroup(g.id);
  });
  chip.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    api.groupMenu(g.id);
  });
  return chip;
}

api.onGroupRename((groupId) => {
  renamingGroupId = groupId;
  const chip = tablist.querySelector(`.tab-group[data-group-id="${groupId}"]`);
  if (!chip) return;
  const currentName = chip.querySelector('span:not(.dot)')?.textContent || '';
  const merged = renderGroupHeader({
    id: groupId,
    name: currentName,
    color: chip.style.getPropertyValue('--group-color') || '#9b6cff',
    collapsed: chip.classList.contains('collapsed'),
  });
  chip.replaceWith(merged);
});

function renderPageFrames(frames) {
  const container = $('page-frames');
  if (!container) return;
  const before = new Map([...container.children].filter((e) => e.dataset.id).map((e) => [e.dataset.id, e.getBoundingClientRect()]));
  container.textContent = '';
  renderDeviceBars((frames || []).filter((f) => f.device));
  if (!frames || !frames.length) return;
  for (const f of frames) {
    const el = document.createElement('div');
    el.className = 'page-frame' + (f.device ? ' device-stage' : '') + (f.front ? ' front' : '');
    el.style.left = `${f.x}px`;
    el.style.top = `${f.y}px`;
    el.style.width = `${f.width}px`;
    el.style.height = `${f.height}px`;
    el.dataset.id = f.id;
    container.append(el);
    const was = f.glide && before.get(String(f.id)); // the page is on its way there (lib/split.js)
    if (was) el.animate([{ left: `${was.x}px`, top: `${was.y}px`, width: `${was.width}px`, height: `${was.height}px` }, {}], { duration: 260, easing: 'ease-out' });
    // a hairline ring around each device's screen (the page views sit inside them)
    for (const d of f.device ? f.device.panes : []) {
      const ring = document.createElement('div');
      ring.className = 'device-ring ' + d.kind;
      ring.style.left = `${d.rect.x - 1}px`;
      ring.style.top = `${d.rect.y - 1}px`;
      ring.style.width = `${d.rect.width + 2}px`;
      ring.style.height = `${d.rect.height + 2}px`;
      ring.style.borderRadius = `${d.radius + 1}px`;
      container.append(ring);
    }
  }
}

// ---- device mode bar (lib/devices.js): one per tab shown as a device, kept while it stays so a
// focused size field isn't rebuilt under the cursor
let deviceList = null;
const deviceBars = new Map(); // tabId -> element
const deviceCaps = new Map(); // `${tabId}:${index}` -> caption above a device shown side by side
async function renderDeviceBars(list) {
  if (list.length && !deviceList) deviceList = await api.deviceList();
  const keep = new Set(list.map((f) => f.tabId));
  for (const [id, el] of deviceBars) if (!keep.has(id)) { el.remove(); deviceBars.delete(id); }
  const keepCaps = new Set();
  for (const f of list) {
    const panes = f.device.panes.length > 1 ? f.device.panes : [];
    panes.forEach((p, i) => {
      const key = `${f.tabId}:${i}`;
      keepCaps.add(key);
      let cap = deviceCaps.get(key);
      if (!cap) {
        cap = buildDeviceCaption(f.tabId, i);
        deviceCaps.set(key, cap);
        $('devicebars').append(cap);
      }
      cap.style.left = `${p.rect.x}px`;
      cap.style.top = `${p.rect.y - 30}px`;
      cap.style.width = `${p.rect.width}px`;
      const sel = cap.querySelector('select');
      if (sel) sel.value = p.id;
      else cap.querySelector('.dev-cap-name').textContent = p.name;
      cap.querySelector('.dev-cap-size').textContent = `${p.width}×${p.height}`;
    });
  }
  for (const [key, el] of deviceCaps) if (!keepCaps.has(key)) { el.remove(); deviceCaps.delete(key); }
  for (const f of list) {
    let bar = deviceBars.get(f.tabId);
    if (!bar) {
      bar = buildDeviceBar(f.tabId);
      deviceBars.set(f.tabId, bar);
      $('devicebars').append(bar);
    }
    const d = f.device;
    bar.style.left = `${f.x}px`;
    bar.style.top = `${f.y}px`;
    bar.style.width = `${f.width}px`;
    bar.querySelector('select').value = d.id;
    const [wIn, hIn] = bar.querySelectorAll('input');
    if (document.activeElement !== wIn) wIn.value = d.width;
    if (document.activeElement !== hIn) hIn.value = d.height;
    bar.querySelector('.dev-zoom').textContent = d.zoom < 100 ? `${d.zoom}%` : '';
    bar.querySelector('.dev-rotate').setAttribute('aria-pressed', String(d.rotated));
    bar.querySelector('.dev-add').disabled = !d.canAdd;
    const sync = bar.querySelector('.dev-sync');
    sync.hidden = d.panes.length < 2;
    sync.setAttribute('aria-pressed', String(d.sync));
  }
}

// Device picker, grouped by kind.
function deviceSelect() {
  const select = document.createElement('select');
  select.title = 'Device';
  const groups = { phone: 'Phones', tablet: 'Tablets', responsive: 'Other' };
  for (const [kind, label] of Object.entries(groups)) {
    const og = document.createElement('optgroup');
    og.label = label;
    for (const d of deviceList.filter((x) => x.kind === kind)) {
      const o = document.createElement('option');
      o.value = d.id;
      o.textContent = d.kind === 'responsive' ? 'Responsive (any size)' : d.name;
      og.append(o);
    }
    select.append(og);
  }
  return select;
}

const deviceButton = (cls, title, path, onClick) => {
  const b = document.createElement('button');
  b.className = cls;
  b.title = title;
  b.setAttribute('aria-label', title);
  b.innerHTML = `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
  b.addEventListener('click', onClick);
  return b;
};
const ICON_CLOSE = '<path d="M6 6l12 12M18 6L6 18"/>';

// Caption above one of the devices shown side by side: the tab's own (index 0) is changed from the
// bar; the others get a picker and a remove button.
function buildDeviceCaption(tabId, index) {
  const cap = document.createElement('div');
  cap.className = 'devicecap';
  if (index === 0) {
    const name = document.createElement('span');
    name.className = 'dev-cap-name';
    cap.append(name);
  } else {
    const select = deviceSelect();
    select.addEventListener('change', () => api.setDevice(tabId, { mirror: index - 1, id: select.value }));
    cap.append(select);
  }
  const size = document.createElement('span');
  size.className = 'dev-cap-size';
  cap.append(size);
  if (index > 0) cap.append(deviceButton('dev-cap-close', 'Remove this device', ICON_CLOSE, () => api.setDevice(tabId, { mirror: index - 1, remove: true })));
  return cap;
}

function buildDeviceBar(tabId) {
  const bar = document.createElement('div');
  bar.className = 'devicebar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Device mode');
  const set = (spec) => api.setDevice(tabId, spec);
  const select = deviceSelect();
  select.addEventListener('change', () => set({ id: select.value }));
  const size = document.createElement('span');
  size.className = 'dev-size';
  const field = (label) => {
    const i = document.createElement('input');
    i.type = 'number';
    i.min = '200';
    i.max = '4000';
    i.setAttribute('aria-label', label);
    i.title = `${label} in CSS pixels`;
    return i;
  };
  const wIn = field('Width');
  const hIn = field('Height');
  const applySize = () => set({ width: Number(wIn.value), height: Number(hIn.value) });
  for (const i of [wIn, hIn]) {
    i.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { applySize(); i.blur(); }
      if (e.key === 'Escape') i.blur();
    });
    i.addEventListener('change', applySize);
  }
  const times = document.createElement('span');
  times.textContent = '×';
  times.className = 'dev-times';
  size.append(wIn, times, hIn);
  const zoom = document.createElement('span');
  zoom.className = 'dev-zoom';
  zoom.title = 'Scaled down to fit the window';
  const btn = deviceButton;
  const rotate = btn('dev-rotate', 'Rotate', '<rect x="7" y="3" width="10" height="18" rx="2"/><path d="M3 9a9 9 0 0 1 4-5M21 15a9 9 0 0 1-4 5"/>', () => set({ rotate: true }));
  const add = btn('dev-add', 'Add a device side by side', '<rect x="3" y="6" width="8" height="14" rx="1.5"/><path d="M17 9v8M13 13h8"/>', () => set({ add: true }));
  const sync = btn('dev-sync', 'Mirror scrolling, clicks and typing', '<path d="M4 8h13l-3-3M20 16H7l3 3"/>', () => set({ sync: sync.getAttribute('aria-pressed') !== 'true' }));
  const close = btn('dev-close', api.keys('Exit device mode (⇧⌘M)'), ICON_CLOSE, () => set(null));
  bar.append(select, size, zoom, rotate, add, sync, close);
  return bar;
}
if (api.onPageFrames) api.onPageFrames(renderPageFrames);

// ---- motion: a new tab grows in, and the others glide to their new places. The strip is built anew
// on every change, so each animation starts from where things were on the screen.
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const SPRING = 'linear(0, 0.04, 0.135, 0.257, 0.385, 0.509, 0.621, 0.717, 0.796, 0.86, 0.909, 0.945, 0.972, 0.99, 1.002, 1.009, 1.013, 1.014, 1.014, 1.013, 1.011, 1.009, 1.007, 1.006, 1)'; // as in style.css
const GLIDE = { duration: 360, easing: SPRING, id: 'glide' };
const GO = { duration: 110, easing: 'ease-out' };
let movingTimer = null;
let seenTabs = null; // id → when it first showed up (0: was there from the start)

const tabEls = () => [...tablist.querySelectorAll('.tab:not(.ghost)')];

function tabPlaces() {
  if (calm.matches || document.hidden || !tablist.offsetParent) return null;
  const places = new Map();
  for (const el of tabEls()) {
    const r = el.getBoundingClientRect();
    places.set(el.dataset.id, { x: r.left, y: r.top, w: r.width, h: r.height, el });
  }
  const active = tablist.querySelector('.tab.active:not(.ghost)');
  const lit = active && active.querySelector('.lit').getBoundingClientRect(); // (where it is now, also midway)
  const after = [...$('tabstrip').children].filter((el) => el !== tablist && el.offsetParent).map((el) => [el, el.getBoundingClientRect()]); // the buttons behind the tabs
  return { places, after, from: active && { id: active.dataset.id, x: lit.left, y: lit.top, w: lit.width, h: lit.height, tab: active.offsetWidth }, vertical: document.body.classList.contains('vertical'), scroll: tablist.scrollLeft + tablist.scrollTop };
}

// New tabs come in, the others glide to where they belong, the highlight slides to the active one,
// and a closed tab fades where it was. (The tabs keep their elements, so a glide can be caught midway.)
function moveTabs(before) {
  const now = performance.now();
  const first = !seenTabs;
  const seen = new Map();
  const els = tabEls();
  for (const el of els) seen.set(el.dataset.id, first ? 0 : (seenTabs.get(el.dataset.id) ?? now));
  seenTabs = seen;
  if (first || !before || !before.places.size || tablist.scrollLeft + tablist.scrollTop !== before.scroll) return;
  const vertical = document.body.classList.contains('vertical');
  if (before.vertical !== vertical) return;
  if (els.filter((el) => before.places.has(el.dataset.id)).length < Math.min(els.length, before.places.size) / 2) return; // another space
  for (const el of [...els, ...before.after.map(([e]) => e)]) for (const a of el.getAnimations()) if (a.id === 'glide') a.cancel();
  const from = before.from;
  for (const [el, was] of before.after) {
    const r = el.getBoundingClientRect();
    const [dx, dy] = [Math.round(was.left - r.left), Math.round(was.top - r.top)];
    if (r.width && (dx || dy)) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], GLIDE);
  }
  // a tab on its way may reach past the end of the strip: not cut off there (unless the strip scrolls)
  tablist.classList.toggle('moving', tablist.scrollWidth <= tablist.clientWidth && tablist.scrollHeight <= tablist.clientHeight);
  clearTimeout(movingTimer);
  movingTimer = setTimeout(() => tablist.classList.remove('moving'), GLIDE.duration);
  for (const el of els) {
    const age = now - seen.get(el.dataset.id);
    const was = before.places.get(el.dataset.id);
    const r = el.getBoundingClientRect();
    if (seen.get(el.dataset.id) && age < GLIDE.duration) {
      if (el.getAnimations().some((a) => a.id === 'come')) continue; // still coming in
      const a = el.animate([{ opacity: 0, transform: vertical ? 'translateY(-10px) scale(0.96)' : 'scale(0.86)' }, { opacity: 1, transform: 'none' }], { ...GLIDE, id: 'come' });
      a.currentTime = age;
    } else if (was) {
      const dx = Math.round(was.x - r.left);
      const dy = Math.round(was.y - r.top);
      if (dx || dy) el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], GLIDE);
    }
    if (el.classList.contains('active') && from && was && (from.id !== el.dataset.id || from.tab !== el.offsetWidth)) {
      const [left, top] = [from.x - was.x, from.y - was.y]; // (the tab itself starts from where it was)
      const lit = el.querySelector('.lit');
      for (const a of lit.getAnimations()) a.cancel();
      lit.animate([{ inset: `${top}px ${r.width - left - from.w}px ${r.height - top - from.h}px ${left}px` }, { inset: '0px' }], { duration: 360, easing: SPRING });
    }
  }
  const box = tablist.getBoundingClientRect();
  for (const [id, p] of before.places) {
    if (seen.has(id) || p.w < 1) continue;
    const ghost = p.el;
    ghost.classList.add('ghost');
    ghost.classList.remove('active');
    ghost.removeAttribute('data-id');
    ghost.setAttribute('aria-hidden', 'true');
    Object.assign(ghost.style, { left: `${p.x - box.left + tablist.scrollLeft}px`, top: `${p.y - box.top + tablist.scrollTop}px`, width: `${p.w}px`, height: `${p.h}px` });
    tablist.append(ghost);
    ghost.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.88)' }], { ...GO, fill: 'forwards' }).finished.catch(() => {}).then(() => ghost.remove());
  }
}

// Only what changed is made again: a page that loads tells about itself several times a second, and a
// full strip has hundreds of elements.
const LOOK = ['id', 'title', 'loading', 'favicon', 'pinned', 'account', 'groupId', 'split', 'multi', 'sleeping', 'burner', 'veiled', 'capture', 'audible', 'muted', 'with'];
function renderTabs(state) {
  const have = new Map([...tablist.children].filter((e) => !e.classList.contains('ghost')).map((e) => [e.dataset.id ? `t${e.dataset.id}` : `g${e.dataset.groupId}`, e]));
  const want = [];
  const use = (key, look, make) => {
    const old = have.get(key);
    if (old && old.look === look) return void want.push(old);
    const e = make();
    e.look = look;
    const lit = old && old.querySelector('.lit');
    if (lit) e.querySelector('.lit').replaceWith(lit); // it may be sliding: a tab that starts loading doesn't stop it
    want.push(e);
  };
  const groups = new Map((state.groups || []).map((g) => [g.id, g]));
  const seen = new Set();
  for (const t of state.tabs) {
    const g = t.groupId ? groups.get(t.groupId) : null;
    if (g && !seen.has(g.id)) {
      seen.add(g.id);
      use(`g${g.id}`, JSON.stringify([g, renamingGroupId === g.id]), () => renderGroupHeader(g));
    }
    const active = t.id === state.activeId;
    if (g && g.collapsed && !active && !(state.split && state.split.includes(t.id))) continue;
    use(`t${t.id}`, JSON.stringify([LOOK.map((k) => t[k]), g ? g.color : null]), () => renderTab(t, g ? g.color : null));
    const e = want[want.length - 1];
    e.classList.toggle('active', active);
    e.setAttribute('aria-selected', String(active || !!t.multi));
    e.tabIndex = active ? 0 : -1;
  }
  const keep = new Set(want);
  for (const e of have.values()) if (!keep.has(e)) e.remove();
  let at = tablist.firstElementChild;
  for (const e of want) {
    if (e === at) at = at.nextElementSibling;
    else tablist.insertBefore(e, at);
  }
}

function renderTab(t, groupColor) {
  const el = document.createElement('div');
  const split = t.split ? JSON.parse(t.split) : null; // its place among up to four pages (lib/split.js)
  el.className =
    'tab' +
    (t.pinned ? ' pinned' : '') +
    (t.sleeping ? ' sleeping' : '') +
    (t.multi ? ' multi' : '') +
    (t.burner ? ' burner' : '') +
    (split ? ' split' + (split.on ? ' together' : '') + (split.first ? ' split-first' : '') + (split.last ? ' split-last' : '') : '') +
    (t.groupId ? ' grouped' : '');
  if (groupColor) el.style.setProperty('--group-color', groupColor);
  if (t.account) {
    el.classList.add('account');
    el.style.setProperty('--account-color', t.account.color);
  }
  el.setAttribute('role', 'tab');
  el.setAttribute('aria-label', t.title + (t.account ? `, ${t.account.name}` : '') + (t.burner ? ', burner tab' : '') + (t.audible ? ', playing audio' : '') + (t.muted ? ', muted' : ''));
  el.draggable = true;
  const lit = document.createElement('i');
  lit.className = 'lit';
  el.append(lit);

  const makeLetter = () => {
    const dot = document.createElement('span');
    dot.className = 'letter';
    dot.textContent = (t.title || '?').trim().charAt(0).toUpperCase();
    return dot;
  };
  if (t.loading) {
    const s = document.createElement('div');
    s.className = 'spinner';
    el.append(s);
  } else if (t.favicon) {
    const img = document.createElement('img');
    img.src = t.favicon;
    img.onerror = () => img.replaceWith(makeLetter());
    el.append(img);
  } else {
    el.append(makeLetter());
  }
  if (t.veiled) el.querySelector('.letter, .spinner').replaceWith(Object.assign(document.createElement('span'), { className: 'letter blank' }));

  if (!t.pinned) {
    const title = document.createElement('span');
    title.className = 'title';
    if (t.veiled) title.append(calling.veil(t.veiled, t.id)); // others are watching (lib/sharing.js)
    else title.textContent = t.title;
    el.append(title);
  }

  if (t.burner) el.append(burning.flame());
  if (t.with) el.append(crowd.onTab(t.with));
  if (split) {
    const badge = document.createElement('span');
    badge.className = 'split-badge';
    badge.innerHTML = `<svg viewBox="0 0 16 11" aria-hidden="true">${split.cells.map(([x, y, w, h, mine]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="1.2"${mine ? ' class="mine"' : ''}/>`).join('')}</svg>`;
    badge.title = 'Beside other pages: drag it onto the page to move it';
    el.append(badge);
  }

  if (t.capture) {
    const rec = document.createElement('span');
    rec.className = 'rec';
    rec.title = 'Using ' + [t.capture.camera && 'camera', t.capture.microphone && 'microphone', t.capture.screen && 'screen'].filter(Boolean).join(', ');
    el.append(rec);
  }
  if (t.audible || t.muted) {
    const audio = document.createElement('button');
    audio.className = 'audio' + (t.muted ? ' muted' : '');
    audio.innerHTML = t.muted ? SPEAKER_MUTED : SPEAKER;
    audio.title = t.muted ? 'Unmute tab' : 'Mute tab';
    audio.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      if (e.button === 0) api.muteTab(t.id);
    });
    audio.setAttribute('aria-label', `${audio.title}: ${t.title}`);
    audio.addEventListener('click', (e) => e.detail === 0 && api.muteTab(t.id)); // Enter or Space
    el.append(audio);
  }

  if (!t.pinned) {
    const close = document.createElement('button');
    close.className = 'close';
    close.innerHTML = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>';
    close.title = 'Close tab';
    close.addEventListener('mousedown', (e) => {
      e.stopPropagation();
      if (e.button === 0) api.closeTab(t.id);
    });
    close.setAttribute('aria-label', `${close.title}: ${t.title}`);
    close.addEventListener('click', (e) => e.detail === 0 && api.closeTab(t.id)); // Enter or Space
    el.append(close);
  }

  el.addEventListener('mouseenter', () => scheduleTabPreview(el, t.id));
  el.addEventListener('mouseleave', () => hideTabPreview());

  el.addEventListener('mousedown', (e) => {
    hideTabPreview();
    if (e.button === 1) {
      e.preventDefault();
      api.closeTab(t.id);
    } else if (e.button === 0) {
      // Cmd (Mac) / Ctrl-click adds or removes a tab from the selection; Shift-click selects a range
      api.selectTab(t.id, { toggle: navigator.platform.startsWith('Mac') ? e.metaKey : e.ctrlKey, range: e.shiftKey });
    }
  });
  el.addEventListener('contextmenu', (e) => {
    hideTabPreview();
    e.preventDefault();
    api.tabMenu(t.id);
  });

  // Drag to reorder: drop before or after a tab depending on which half the cursor is over.
  el.addEventListener('dragstart', (e) => {
    hideTabPreview();
    dragId = t.id;
    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData(TAB_DRAG_TYPE, String(t.id)); // lets another Operecs window take it
    el.classList.add('dragging');
    if (!document.body.classList.contains('app')) splits.drag(t.id); // the page takes it too (split.js)
  });
  el.addEventListener('dragend', (e) => {
    // dropped where nothing took it (outside the window): open the tab in a new window
    if (!splits.dragEnd() && e.dataTransfer.dropEffect === 'none') api.tearOffTab(t.id);
    dragId = null;
    el.classList.remove('dragging');
    for (const x of tablist.querySelectorAll('.drop-before, .drop-after')) x.classList.remove('drop-before', 'drop-after');
  });
  el.addEventListener('dragover', (e) => {
    const isVert = document.body.classList.contains('vertical');
    if (dragId === null && [...e.dataTransfer.types].includes(TAB_DRAG_TYPE)) {
      // a tab from another window
      e.preventDefault();
      e.dataTransfer.dropEffect = 'move';
      const after = isVert ? e.offsetY > el.offsetHeight / 2 : e.offsetX > el.offsetWidth / 2;
      el.classList.toggle('drop-after', after);
      el.classList.toggle('drop-before', !after);
      return;
    }
    if (dragId === null || dragId === t.id) return;
    e.preventDefault();
    const after = isVert ? e.offsetY > el.offsetHeight / 2 : e.offsetX > el.offsetWidth / 2;
    el.classList.toggle('drop-after', after);
    el.classList.toggle('drop-before', !after);
  });
  el.addEventListener('dragleave', () => el.classList.remove('drop-before', 'drop-after'));
  el.addEventListener('drop', (e) => {
    e.preventDefault();
    const behind = el.classList.contains('drop-after');
    if (dragId === null && [...e.dataTransfer.types].includes(TAB_DRAG_TYPE)) {
      el.classList.remove('drop-before', 'drop-after');
      api.adoptTab(e.dataTransfer.getData(TAB_DRAG_TYPE), t.id, behind);
    } else if (dragId !== null && dragId !== t.id) api.moveTab(dragId, t.id, behind);
  });
  el.dataset.id = String(t.id);
  return el;
}

function render(state) {
  if (typeof spaces !== 'undefined') spaces.update(state); // (once the accent is set)
  if (typeof room !== 'undefined') room.update(state);
  const active = state.tabs.find((t) => t.id === state.activeId);
  document.body.classList.toggle('private', state.private);
  // an installed web app: one page, a slim bar with its title (and the site, when it left its own)
  document.body.classList.toggle('app', !!state.app);
  $('app-title').hidden = !state.app;
  if (state.app) {
    const page = (active && active.title) || state.app.title;
    $('app-title').textContent = state.app.away ? `${state.app.away} — ${page}` : page;
    $('app-title').classList.toggle('away', !!state.app.away);
  }
  const tb = (state.uiPrefs && state.uiPrefs.toolbarButtons) || {};
  if (state.uiPrefs) {
    document.documentElement.dataset.accent = state.uiPrefs.accentColor || 'violet';
    document.body.classList.toggle('compact', !!state.uiPrefs.compactMode);
    document.body.classList.toggle('compact-toolbar', !!(state.app || state.uiPrefs.compactToolbar || state.uiPrefs.compactMode));
    isBookmarksHoverMode = !!state.uiPrefs.bookmarksBarHover;
    document.body.classList.toggle('bmbar-hover-mode', isBookmarksHoverMode);
    if (!isBookmarksHoverMode) bmShow(false);
    document.body.classList.toggle('bare', !!state.uiPrefs.bare);
    if (!state.uiPrefs.bare) setBarePeek(false);
    if (state.uiPrefs.canvas) document.body.style.setProperty('--canvas', state.uiPrefs.canvas);
    const vert = !!(state.app || state.uiPrefs.verticalTabs);
    const collapsed = vert && !state.app && !!state.uiPrefs.verticalTabsCollapsed;
    const expandHover = state.uiPrefs.verticalTabsExpandOnHover !== false;
    const newtabUnder = state.uiPrefs.verticalNewTabUnderTabs !== false;
    document.body.classList.toggle('vertical', vert);
    document.body.classList.toggle('collapsed', collapsed);
    document.body.classList.toggle('expand-on-hover', expandHover);
    document.body.classList.toggle('newtab-under', newtabUnder);
    if (!collapsed || !expandHover) {
      document.body.classList.remove('sidebar-hover');
      setOverlay();
    }
    const toggleBtn = $('sidebar-toggle');
    if (toggleBtn) {
      toggleBtn.title = collapsed ? 'Expand vertical tabs' : 'Collapse vertical tabs to icons';
      toggleBtn.ariaLabel = toggleBtn.title;
    }
  }
  if (state.pageFrames) renderPageFrames(state.pageFrames);
  // extension buttons follow the active tab; private windows have no extensions
  const ext = $('extensions');
  ext.hidden = state.private;
  if (state.activeWebContentsId && ext.getAttribute('tab') !== String(state.activeWebContentsId)) {
    ext.setAttribute('tab', String(state.activeWebContentsId));
  }
  hideExtensionButtons(state.hiddenActions || []);
  $('private-badge').hidden = !state.private;
  $('burner-badge').hidden = !state.burner;
  document.body.classList.toggle('burner', !!state.burner);
  $('private-badge').textContent = state.agent ? 'Agent' : 'Private';

  const shield = state.shield;
  $('shield').hidden = !shield.available || tb.shield === false;
  $('shield').classList.toggle('off', !shield.on);
  $('shield-count').textContent = shield.on && shield.blocked ? String(shield.blocked) : '';
  $('shield').title = $('shield').ariaLabel = shield.on
    ? `Blocked ${shield.blocked} ads and trackers on ${shield.site}. Click for details.`
    : `Ad blocking is off for ${shield.site}. Click for details.`;

  const focusedTab = tablist.contains(document.activeElement) ? document.activeElement.dataset.id : null;
  const before = tabPlaces();
  crowd.before();
  renderTabs(state);
  crowd.show(state.shared);
  if (focusedTab) tablist.querySelector(`.tab[data-id="${focusedTab}"]`)?.focus(); // keep keyboard focus across re-renders
  const activeEl = tablist.querySelector('.tab.active');
  if (activeEl) activeEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  moveTabs(before);
  crowd.after();

  $('back').disabled = !active || !active.canGoBack;
  $('forward').disabled = !active || !active.canGoForward;
  $('reload').classList.toggle('loading', !!(active && active.loading));
  $('reload').title = active && active.loading ? 'Stop' : 'Reload';
  lastMedia = state.media || [];
  $('media').hidden = lastMedia.length === 0 || tb.media === false;
  $('media').classList.toggle('on', lastMedia.some((m) => m.playing));
  if (!$('sitepopup').hidden && $('sitepopup').classList.contains('media')) renderMediaPopup();
  const news = state.notifications || { count: 0, unread: 0 };
  $('bell').hidden = !news.count || tb.notifications === false;
  $('bell-count').textContent = news.unread ? (news.unread > 99 ? '99+' : String(news.unread)) : '';
  $('bell').title = $('bell').ariaLabel = news.unread ? `Notifications: ${news.unread} unread` : 'Notifications';
  $('quietask').hidden = !state.quietAsk;
  $('quietask').title = $('quietask').ariaLabel = `${state.quietAsk} wants to send you notifications. Click to decide.`;
  if (state.profile) {
    $('profile-initial').textContent = state.profile.initial;
    $('profile').style.setProperty('--profile-color', state.profile.color);
    $('profile').title = `Profile: ${state.profile.name}`;
    $('profile').ariaLabel = `Profile ${state.profile.name}. Switch or add profiles`;
  }
  $('reader').hidden = !state.reader || !tb.reader;
  $('reader').classList.toggle('on', state.reader === 'on');
  $('reader').title = state.reader === 'on' ? 'Leave reader mode' : 'Reader mode';
  $('star').hidden = tb.star === false;
  $('star').disabled = !state.canBookmark;
  $('star').classList.toggle('on', state.bookmarked);
  laterState = { saved: !!state.savedForLater, can: !!state.canSaveForLater };
  $('later').hidden = tb.later === false || state.private;
  $('later').disabled = false; // on pages that can't be saved it still opens the list
  $('later').classList.toggle('on', laterState.saved);
  $('later').title = laterState.saved ? 'Saved for later — show the list' : laterState.can ? api.keys('Save for later (⇧⌘L)') : 'Saved for later';
  $('split-btn').hidden = !tb.split;
  $('split-btn').classList.toggle('on', !!state.split);
  $('shelf-edge').hidden = !state.shelf;
  $('screenshot-btn').hidden = !tb.screenshot;
  $('device-btn').hidden = !tb.device;
  $('device-btn').classList.toggle('on', !!state.deviceMode);
  $('translate-btn').hidden = !tb.translate;
  $('readaloud-btn').hidden = !tb.readAloud;
  $('bookmarks-btn').hidden = !tb.bookmarks;
  $('history-btn').hidden = !tb.history;
  $('extensions-btn').hidden = tb.extensions === false || state.private;
  $('downloads').hidden = tb.downloads === false;
  $('profile').hidden = tb.profile === false;
  $('settings-btn').hidden = tb.settings === false;
  $('markup').hidden = !state.pdf;
  $('notes-btn').hidden = tb.notes === false || state.private || state.app;
  $('notes-btn').classList.toggle('on', !!state.notes);
  $('apps-btn').hidden = tb.apps === false || state.private || !!state.app;
  // the order chosen in Settings (buttons not in the list keep their place after the others)
  const order = (state.uiPrefs && state.uiPrefs.toolbarOrder) || [];
  for (const [id, el] of Object.entries(TOOLBAR_ELEMENTS)) {
    const i = order.indexOf(id);
    for (const sel of [].concat(el)) if ($(sel)) $(sel).style.order = i === -1 ? '' : String(i - 100);
  }

  renderBookmarkBar(state.bookmarkBar);
  calling.sharing(state.sharing);
  routineNow.show(state.routine, state.replay);
  if (state.sharing) for (const e of document.querySelectorAll('.tab, #bmbar .bm')) if (!e.style.getPropertyValue('--at')) e.style.setProperty('--at', String(Math.round((e.getBoundingClientRect().left / innerWidth) * 520)));
  // (a call and the shared screen have their own place in the toolbar)
  const inCall = calling.here && calling.here.id === state.activeId;
  const cap = state.capture && !(state.capture.screen ? state.sharing : inCall) ? state.capture : null;
  $('capture').hidden = !cap;
  if (cap) {
    const what = [cap.camera && 'Camera', cap.microphone && 'Microphone', cap.screen && 'Screen'].filter(Boolean).join(' + ');
    $('capture').textContent = `\u25CF ${what} \u00B7 Stop`;
    $('capture').title = `This page is using your ${what.toLowerCase()}. Click to stop.`;
  }
  $('zoom').hidden = state.zoom === 100;
  $('zoom').textContent = `${state.zoom}%`;

  shownUrl = active ? active.url : '';
  if (document.activeElement !== address) address.value = shownUrl;
  renderAddressView();
  if (!$('dlpanel').hidden) renderDownloadPanel();
  renderSiteButton(state.security);

  $('restorebar').hidden = !state.restoreOffer;
  $('home').hidden = !(tb.home !== undefined ? tb.home : state.showHome);

  currentWarning = state.downloadWarning;
  $('dlwarn').hidden = !currentWarning;
  $('dlwarn-text').textContent = currentWarning
    ? `“${currentWarning.filename}” can harm your computer if it isn't from a source you trust. Keep it?`
    : '';

  currentPrompt = state.prompt;
  $('prompt').hidden = !currentPrompt;
  $('prompt-text').textContent = currentPrompt ? currentPrompt.text : '';
  $('prompt-allow').textContent = (currentPrompt && currentPrompt.allowLabel) || 'Allow';
  $('prompt-block').textContent = (currentPrompt && currentPrompt.blockLabel) || 'Block';

  const find = state.find || { open: false, text: '', active: 0, matches: 0 };
  $('findbar').hidden = !find.open;
  if (document.activeElement !== findInput) findInput.value = find.text;
  $('find-count').textContent = find.text ? `${find.active} of ${find.matches}` : '';
  findInput.classList.toggle('none', !!find.text && find.matches === 0);

  const dl = state.downloads;
  const btn = $('downloads');
  btn.classList.toggle('active', dl.active > 0);
  btn.dataset.badge = dl.progress >= 0 ? `${Math.floor(dl.progress * 100)}%` : String(dl.active);
  btn.title = dl.active ? `Downloads (${dl.active} in progress)` : 'Downloads';

  const auth = state.auth;
  if ((auth && auth.id) !== (currentAuth && currentAuth.id)) {
    $('auth-user').value = '';
    $('auth-pass').value = '';
  }
  currentAuth = auth;
  $('authbar').hidden = !auth;
  const authText = $('auth-text');
  authText.textContent = '';
  if (auth) {
    authText.append(`Sign in to ${auth.proxy ? 'proxy ' : ''}${auth.host}${auth.realm ? ` (“${auth.realm}”)` : ''}`);
    if (auth.insecure) {
      const warn = document.createElement('span');
      warn.className = 'warn';
      warn.textContent = ' · not secure: your password will be sent unencrypted';
      authText.append(warn);
    }
  }

  // Quiet while checking; a small pill while downloading; a button once it's ready.
  const update = state.update || {};
  const pill = $('update');
  const downloading = update.status === 'downloading';
  pill.hidden = !(downloading || update.status === 'ready');
  pill.disabled = downloading;
  pill.classList.toggle('downloading', downloading);
  pill.textContent = downloading
    ? `Updating… ${update.progress >= 0 ? Math.floor(update.progress * 100) + '%' : ''}`.trim()
    : 'Restart to update';
  pill.title = downloading
    ? `Downloading Operecs ${update.version}`
    : update.version ? `Operecs ${update.version} is ready. Restart to finish updating.` : '';
}

const findInput = $('find-input');
api.onFocusFind(() => {
  findInput.focus();
  findInput.select();
});
findInput.addEventListener('input', () => api.find(findInput.value, { newSession: true }));
findInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') api.find(findInput.value, { forward: !e.shiftKey });
  else if (e.key === 'Escape') api.closeFind();
});
$('find-next').addEventListener('click', () => api.find(findInput.value, { forward: true }));
$('find-prev').addEventListener('click', () => api.find(findInput.value, { forward: false }));
$('find-close').addEventListener('click', () => api.closeFind());
$('update').addEventListener('click', () => api.installUpdate());
$('shield').addEventListener('mousedown', (e) => e.preventDefault());
$('shield').addEventListener('click', () => ($('sitepopup').hidden ? openShieldPopup() : closeSitePopup()));

let currentAuth = null;
api.onFocusAuth(() => $('auth-user').focus());
$('authbar').addEventListener('submit', (e) => {
  e.preventDefault();
  if (currentAuth) api.respondAuth(currentAuth.id, $('auth-user').value, $('auth-pass').value);
});
$('auth-cancel').addEventListener('click', () => currentAuth && api.respondAuth(currentAuth.id, null));
$('authbar').addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && currentAuth) api.respondAuth(currentAuth.id, null);
});

let currentWarning = null;
$('dlwarn-keep').addEventListener('click', () => currentWarning && api.decideDownloadWarning(currentWarning.id, 'keep'));
$('dlwarn-discard').addEventListener('click', () => currentWarning && api.decideDownloadWarning(currentWarning.id, 'discard'));

let currentPrompt = null;
const respond = (decision) => currentPrompt && api.respondPermission(currentPrompt.id, decision);
$('prompt-allow').addEventListener('click', () => respond('allow'));
$('prompt-block').addEventListener('click', () => respond('block'));
$('prompt-close').addEventListener('click', () => respond('dismiss'));

api.onTabs(render);
api.onFocusAddress(() => {
  address.focus();
  address.select();
});

let ignoreSidebarHoverUntilLeave = false;
$('sidebar-toggle').addEventListener('click', () => {
  if (!document.body.classList.contains('collapsed')) ignoreSidebarHoverUntilLeave = true;
  document.body.classList.remove('sidebar-hover');
  setOverlay();
  hideTabPreview();
  api.toggleSidebarCollapse();
});
$('tabstrip').addEventListener('mouseenter', () => {
  if (ignoreSidebarHoverUntilLeave) return;
  if (
    document.body.classList.contains('vertical') &&
    document.body.classList.contains('collapsed') &&
    document.body.classList.contains('expand-on-hover')
  ) {
    document.body.classList.add('sidebar-hover');
    setOverlay();
  }
});
$('tabstrip').addEventListener('mouseleave', () => {
  ignoreSidebarHoverUntilLeave = false;
  if (document.body.classList.contains('sidebar-hover') && !renamingGroupId) {
    document.body.classList.remove('sidebar-hover');
    hideTabPreview();
    setOverlay();
  }
});
$('tabstrip').addEventListener('contextmenu', (e) => {
  if (e.target.closest('.tab, .tab-group')) return;
  e.preventDefault();
  api.tabstripMenu();
});


$('notes-btn').addEventListener('click', () => api.toggleNotes());
$('markup').addEventListener('click', () => api.markUpPdf());
$('newtab').addEventListener('click', () => api.newTab());
$('back').addEventListener('click', () => api.back());
$('forward').addEventListener('click', () => api.forward());
$('reload').addEventListener('click', () => api.reload());
$('star').addEventListener('click', () => api.starPage());
$('reader').addEventListener('click', () => api.toggleReader());
$('split-btn').addEventListener('click', () => splits.arrange());
$('shelf-edge').addEventListener('click', () => api.toggleShelf());
let edgeTimer = null; // resting on it is enough
$('shelf-edge').addEventListener('pointerenter', () => (edgeTimer = setTimeout(() => api.toggleShelf(true), 220)));
$('shelf-edge').addEventListener('pointerleave', () => clearTimeout(edgeTimer));
$('shelf-edge').addEventListener('pointerdown', () => clearTimeout(edgeTimer));
$('screenshot-btn').addEventListener('click', () => api.takeScreenshot('ask'));
$('device-btn').addEventListener('click', () => api.toggleDevice());
$('translate-btn').addEventListener('click', () => api.translatePage());
$('readaloud-btn').addEventListener('click', () => api.readAloud());
$('bookmarks-btn').addEventListener('click', () => api.openPage('bookmarks'));
$('history-btn').addEventListener('click', () => api.openPage('history'));
$('extensions-btn').addEventListener('click', () => api.extensionsMenu());
$('settings-btn').addEventListener('click', () => api.openPage('settings'));
$('toolbar').addEventListener('contextmenu', (e) => {
  if (e.target.closest('#omnibox, #back, #forward, browser-action-list')) return;
  e.preventDefault();
  api.toolbarMenu();
});

// ---- overlay: the toolbar view stretches over the page while a dropdown or popup is open

let overlayOpen = false;
let overlayTimer = null;
const LEAVING = 130; // how long a panel takes to go (style.css): until then the page stays underneath
function setOverlay(now = false) {
  const open =
    document.body.classList.contains('sidebar-hover') ||
    document.body.classList.contains('bmbar-hovered') ||
    document.body.classList.contains('bare-peek') ||
    (typeof room !== 'undefined' && room.up) || // Step back (room.js)
    (typeof splits !== 'undefined' && splits.up) || // arranging pages, or a tab over them (split.js)
    (typeof burning !== 'undefined' && burning.up) || // a burner tab going up in flames (burner.js)
    ['suggest', 'sitepopup', 'screenpicker', 'devicepicker', 'dialog', 'palette', 'dlpanel', 'bmpopup', 'laterpopup', 'tabpreview', 'sidesize', 'side-drop'].some((id) => !$(id).hidden);
  // a field in a panel that is on its way out no longer gets what is typed
  const typing = document.activeElement;
  if (typing && typing !== document.body && typing.closest('[hidden]')) typing.blur();
  if (open === overlayOpen) {
    clearTimeout(overlayTimer);
    overlayTimer = null;
    return;
  }
  const set = () => {
    clearTimeout(overlayTimer);
    overlayTimer = null;
    overlayOpen = open;
    api.setOverlay(open);
  };
  if (open || now === true || calm.matches) set();
  else overlayTimer ??= setTimeout(set, LEAVING); // (asked again meanwhile: the wait doesn't start over)
}

// ---- "hide everything": the bars slide in over the page when the pointer touches the window's edge,
// or while the address bar is in use

let bareTimer = null;
const POPUPS = ['suggest', 'sitepopup', 'dlpanel', 'bmpopup', 'laterpopup', 'palette', 'dialog', 'screenpicker', 'devicepicker', 'sidesize'];
function setBarePeek(on) {
  clearTimeout(bareTimer);
  if (on && !document.body.classList.contains('bare')) return;
  if (on === document.body.classList.contains('bare-peek')) return;
  if (!on && !document.body.classList.contains('bare')) {
    document.body.classList.remove('bare-peek');
    return setOverlay();
  }
  if (on) {
    document.body.classList.add('bare-peek');
    return setOverlay();
  }
  document.body.classList.remove('bare-peek');
  bareTimer = setTimeout(setOverlay, 180); // the page comes back on top once they've slid away
}
const bareBusy = () => document.activeElement === $('address') || dragId !== null || POPUPS.some((id) => !$(id).hidden);
function barePointer(x, y) {
  if (!document.body.classList.contains('bare') || (x < 0 && !document.body.classList.contains('bare-peek'))) return;
  const side = document.body.classList.contains('vertical');
  if (!document.body.classList.contains('bare-peek')) {
    if (y <= 8 || (side && x <= 8)) setBarePeek(true);
    return;
  }
  const away = y > $('toolbar').getBoundingClientRect().bottom + 16 && (!side || x > $('tabstrip').getBoundingClientRect().right + 16);
  if (away && !bareBusy()) setBarePeek(false);
}
document.addEventListener('mousemove', (e) => barePointer(e.clientX, e.clientY));
document.addEventListener('mouseleave', () => {
  if (!document.body.classList.contains('bare-peek')) return;
  clearTimeout(bareTimer);
  bareTimer = setTimeout(() => !bareBusy() && setBarePeek(false), 700);
});
document.addEventListener('mouseenter', () => clearTimeout(bareTimer));

// ---- address bar: suggestions from history and bookmarks, inline completion

let shownUrl = '';
let typed = ''; // what the user actually typed (without inline completion)
let rows = []; // [{ kind: 'typed' | 'page', url?, ... }]
let selected = 0;
let suggestSeq = 0;

const looksLikeAddress = (t) =>
  /^[a-z][\w+.-]*:\/\//i.test(t) || /^(localhost|(\d{1,3}\.){3}\d{1,3}|([\w-]+\.)+[a-z]{2,})(:\d+)?([/?#]\S*)?$/i.test(t);

function closeSuggest() {
  $('suggest').hidden = true;
  address.setAttribute('aria-expanded', 'false');
  address.removeAttribute('aria-activedescendant');
  rows = [];
  setOverlay();
}

function renderSuggest(engine) {
  const box = $('suggest');
  box.textContent = '';
  rows.forEach((r, i) => {
    const row = document.createElement('div');
    row.className = 'sg' + (i === selected ? ' sel' : '');
    row.id = `sg-${i}`;
    row.setAttribute('role', 'option');
    row.setAttribute('aria-selected', String(i === selected));
    const icon = document.createElement('span');
    icon.className = 'ic';
    const title = document.createElement('span');
    title.className = 'tt';
    const url = document.createElement('span');
    url.className = 'uu';
    if (r.kind === 'typed') {
      const go = looksLikeAddress(r.text);
      icon.innerHTML = go ? ICONS.go : ICONS.search;
      title.textContent = go ? r.text : `${r.text}`;
      url.textContent = go ? '' : `— Search ${engine}`;
      url.style.color = 'var(--fg-dim)';
    } else if (r.kind === 'search') {
      icon.innerHTML = ICONS.search;
      title.textContent = r.text;
    } else if (r.kind === 'answer') {
      icon.innerHTML = ICONS.answer;
      title.textContent = r.title;
      url.textContent = `\u2014 Copy`;
      url.style.color = 'var(--fg-dim)';
    } else if (r.kind === 'command') {
      icon.innerHTML = ICONS.command;
      title.textContent = r.label;
      url.textContent = `\u2014 Operecs`;
      url.style.color = 'var(--fg-dim)';
    } else if (r.kind === 'tab') {
      icon.innerHTML = ICONS.tab;
      title.textContent = r.title;
      url.textContent = `\u2014 Switch to tab`;
      url.style.color = 'var(--fg-dim)';
    } else {
      icon.innerHTML = r.bookmarked ? ICONS.star : ICONS.history;
      title.textContent = r.title;
      url.textContent = r.display;
    }
    row.append(icon, title, url);
    // mousedown (not click) so the address bar doesn't blur first
    row.addEventListener('mousedown', (e) => {
      e.preventDefault();
      navigate(r);
    });
    row.addEventListener('mousemove', () => {
      if (selected !== i) {
        selected = i;
        renderSuggest(engine);
      }
    });
    box.append(row);
  });
  box.hidden = rows.length === 0;
  address.setAttribute('aria-expanded', String(!box.hidden));
  if (rows.length) address.setAttribute('aria-activedescendant', `sg-${selected}`);
  else address.removeAttribute('aria-activedescendant');
  setOverlay();
}

let lastEngine = '';
let inlineUrl = null;
async function updateSuggestions(allowInline) {
  const seq = ++suggestSeq;
  const text = typed;
  if (!text.trim()) return closeSuggest();
  const res = await api.suggest(text);
  if (seq !== suggestSeq || document.activeElement !== address) return; // stale
  lastEngine = res.engine;
  inlineUrl = null;
  if (allowInline && res.inline && res.inline.toLowerCase().startsWith(text.toLowerCase())) {
    address.value = text + res.inline.slice(text.length);
    address.setSelectionRange(text.length, address.value.length);
    inlineUrl = res.items[0] ? res.items[0].url : null; // the page the completion came from
  }
  rows = [
    { kind: 'typed', text: address.value },
    ...(res.answer ? [res.answer] : []),
    ...(res.command ? [{ kind: 'command', id: res.command.id, label: res.command.label, text }] : []),
    ...(res.tabs || []).map((t) => ({ kind: 'tab', ...t })),
    ...res.items.map((p) => ({ kind: 'page', ...p })),
  ];
  // don't list the inline-completed page twice
  rows = rows.filter((r, i) => i === 0 || !sameAddress(r.url, rows[0].text));
  selected = 0;
  renderSuggest(res.engine);

  // Search engine suggestions arrive later (when turned on); add them below the typed row.
  if (looksLikeAddress(text.trim())) return;
  const extra = await api.suggestSearch(text);
  if (seq !== suggestSeq || document.activeElement !== address || !extra.length) return;
  const have = new Set(rows.map((r) => (r.text || '').toLowerCase()));
  const searches = extra.filter((q) => !have.has(q.toLowerCase())).map((q) => ({ kind: 'search', text: q }));
  rows.splice(1, 0, ...searches);
  if (selected > 0) selected += searches.length;
  renderSuggest(res.engine);
}

const bare = (u) => String(u).replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '').toLowerCase();
const sameAddress = (url, text) => bare(url) === bare(text);

function navigate(row) {
  if (row.kind === 'tab') api.switchToTab(row.tabId);
  else if (row.kind === 'command') api.runCommand(row.id);
  else if (row.kind === 'answer') {
    navigator.clipboard?.writeText(row.text).catch(() => {});
    address.value = row.text;
    typed = row.text;
    closeSuggest();
    return;
  } else if (row.kind === 'search') api.search(row.text);
  else api.go(row.kind === 'page' ? row.url : row.text);
  closeSuggest();
  address.blur();
}

address.addEventListener('focus', () => address.select());
address.addEventListener('input', (e) => {
  typed = address.value;
  // only complete inline while typing forward at the end, never while deleting
  const atEnd = address.selectionStart === address.value.length;
  updateSuggestions(atEnd && e.inputType === 'insertText');
});
address.addEventListener('keydown', (e) => {
  const open = !$('suggest').hidden && rows.length > 0;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (!open) return;
    e.preventDefault();
    selected = (selected + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
    const r = rows[selected];
    address.value = r.kind === 'page' ? r.url : r.kind === 'tab' ? r.display : r.text;
    renderSuggest(lastEngine);
  } else if (e.key === 'Enter') {
    e.preventDefault();
    if (open && rows[selected] && rows[selected].kind !== 'typed' && !(rows[selected].kind === 'search' && address.value !== rows[selected].text)) navigate(rows[selected]);
    else navigate({ kind: 'typed', text: address.value });
  } else if (e.key === 'Escape') {
    if (open) {
      closeSuggest();
      address.value = typed;
    } else {
      address.value = shownUrl;
      address.blur();
    }
  } else if (e.key === 'Delete' && e.shiftKey && open && rows[selected] && (rows[selected].kind === 'page' ? !rows[selected].bookmarked : selected === 0 && inlineUrl)) {
    // Shift+Delete removes the selected history suggestion (or the page behind the inline completion)
    e.preventDefault();
    api.removeSuggestion(rows[selected].kind === 'page' ? rows[selected].url : inlineUrl);
    address.value = typed;
    updateSuggestions(false);
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    // first Backspace removes the inline completion, like other browsers
    if (address.selectionStart !== address.selectionEnd && address.selectionEnd === address.value.length && address.value !== typed) {
      e.preventDefault();
      address.value = typed;
      updateSuggestions(false);
    }
  }
});
function leaveAddressBar() {
  getSelection().removeAllRanges();
  closeSuggest();
  address.value = shownUrl;
}
address.addEventListener('blur', leaveAddressBar);
address.addEventListener('focus', () => setBarePeek(true));
address.addEventListener('blur', () => setTimeout(() => !bareBusy() && setBarePeek(false), 150));
// While the dropdown is open the toolbar covers the page, so a click "on the page" lands here.
document.addEventListener('mousedown', (e) => {
  if (!$('suggest').hidden && !$('omnibox').contains(e.target)) {
    leaveAddressBar();
    address.blur();
  }
});
window.addEventListener('blur', () => {
  if (!$('suggest').hidden) leaveAddressBar();
});

// ---- site info popup (lock icon)

const LOCK = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><rect x="3.75" y="7" width="8.5" height="6.25" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>';
const INFO = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="5.75"/><path d="M8 7.5v3.25M8 5.25h.01"/></svg>';

function renderSiteButton(security) {
  const btn = $('site');
  const omni = $('omnibox');
  const show = security === 'secure' || security === 'mixed' || security === 'insecure' || security === 'internal';
  btn.hidden = !show;
  omni.classList.toggle('has-site', show);
  omni.classList.toggle('insecure', security === 'insecure');
  btn.classList.toggle('insecure', security === 'insecure');
  btn.classList.toggle('mixed', security === 'mixed');
  if (security === 'secure') {
    btn.innerHTML = LOCK;
    btn.title = 'Connection is secure. Click for site settings.';
  } else if (security === 'mixed') {
    btn.innerHTML = INFO;
    btn.title = 'Parts of this page are not secure. Click for details.';
  } else if (security === 'insecure') {
    btn.innerHTML = INFO + '<span>Not secure</span>';
    btn.title = 'Connection is not secure. Click for site settings.';
  } else if (security === 'internal') {
    btn.innerHTML = INFO;
    btn.title = 'Operecs page';
  }
}

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}

function closeSitePopup() {
  if ($('sitepopup').contains(document.activeElement)) ($('sitepopup').classList.contains('media') ? $('media') : $('site')).focus({ preventScroll: true });
  $('sitepopup').hidden = true;
  $('backdrop').hidden = true;
  setOverlay();
}

async function openSitePopup() {
  const info = await api.siteInfo();
  if (!info) return;
  const pop = $('sitepopup');
  pop.textContent = '';
  pop.classList.remove('right', 'media');
  if (info.kind !== 'web') {
    pop.append(el('h3', '', info.title), el('div', 'line', "This is one of the browser's own pages."));
  } else {
    pop.append(el('h3', '', info.host));
    if (info.secure) {
      const cert = info.certificate;
      pop.append(el('div', cert && !cert.ok ? 'line bad' : 'line', cert && !cert.ok ? 'Certificate problem' : 'Connection is secure'));
      if (info.mixedContent) pop.append(el('div', 'line bad', 'Parts of this page (such as images or media) were loaded without encryption, so others on your network could see or change them.'));
      if (cert) {
        pop.append(
          el('div', 'line', `Certificate issued by ${cert.issuer}`),
          el('div', 'line', `Valid until ${new Date(cert.validExpiry).toLocaleDateString()}`),
        );
        if (cert.details) pop.append(certificateSection(cert));
      } else {
        pop.append(el('div', 'line', 'Certificate details are shown after the site is loaded over a new connection.'));
      }
    } else {
      pop.append(el('div', 'line bad', "Connection is not secure. Don't enter passwords or card details on this site."));
    }

    const perms = el('div', 'sec');
    perms.append(el('div', 'sec-title', 'Permissions'));
    const quiet = el('div'); // the ones never touched on this site
    quiet.hidden = true;
    for (const p of info.permissions) {
      const row = el('div', 'perm');
      const select = document.createElement('select');
      select.setAttribute('aria-label', p.name);
      for (const [v, label] of [['ask', p.default === 'block' ? 'Default (Block)' : 'Ask'], ['allow', 'Allow'], ['block', 'Block']]) select.append(new Option(label, v));
      select.value = p.value;
      select.addEventListener('change', () => api.setSitePermission(info.origin, p.key, select.value));
      row.append(el('span', '', p.name), select);
      (p.value === 'ask' && !p.used ? quiet : perms).append(row);
    }
    if (quiet.children.length) {
      const all = quiet.children.length === info.permissions.length;
      const show = el('button', 'linkish', all ? 'Camera, microphone, notifications…' : 'All permissions');
      show.setAttribute('aria-expanded', 'false');
      show.addEventListener('click', () => {
        quiet.hidden = !quiet.hidden;
        show.setAttribute('aria-expanded', String(!quiet.hidden));
        if (!quiet.hidden) show.hidden = true;
        quiet.querySelector('select')?.focus();
      });
      perms.append(show, quiet);
    }
    pop.append(perms);

    if (info.adblock.available) {
      const ab = el('div', 'sec');
      const row = el('div', 'perm');
      const btn = el('button', 'btn', info.adblock.on ? 'Turn off' : 'Turn on');
      btn.addEventListener('click', () => {
        api.toggleSiteBlocking();
        closeSitePopup();
      });
      row.append(el('span', '', info.adblock.on ? `Ad blocking: on (${info.adblock.blocked} blocked)` : 'Ad blocking: off'), btn);
      ab.append(row);
      pop.append(ab);
    }

    const tools = el('div', 'sec');
    tools.append(el('div', 'sec-title', 'Page tools'));
    const grid = el('div', 'actions-grid');
    const addTool = (label, fn) => {
      const b = el('button', 'btn', label);
      b.addEventListener('click', () => {
        closeSitePopup();
        fn();
      });
      grid.append(b);
    };
    addTool('Translate', () => api.translatePage());
    addTool('Read aloud', () => api.readAloud());
    addTool('Screenshot', () => api.takeScreenshot('visible'));
    if (!info.private && !document.body.classList.contains('app')) addTool('Install as app', () => api.installSiteAsApp());
    if (info.qr) {
      const qrBtn = el('button', 'btn', 'QR code');
      const qrBox = el('div', 'qr-box');
      qrBox.hidden = true;
      qrBox.innerHTML = info.qr;
      qrBtn.addEventListener('click', () => {
        qrBox.hidden = !qrBox.hidden;
      });
      grid.append(qrBtn);
      tools.append(grid, qrBox);
    } else {
      tools.append(grid);
    }
    pop.append(tools);

    const data = el('div', 'sec');
    const clear = el('button', 'btn', 'Clear cookies and site data');
    clear.addEventListener('click', async () => {
      await api.clearSiteData();
      closeSitePopup();
    });
    const settings = el('button', 'btn', 'Site settings');
    settings.addEventListener('click', () => {
      closeSitePopup();
      api.openSiteSettings();
    });
    const row = el('div', 'actions-grid');
    row.append(settings, clear);
    data.append(row);
    if (info.private) data.append(el('div', 'note', 'Changes here last until this private window closes.'));
    pop.append(data);
  }
  anchorPopup(pop, $('site'));
  pop.hidden = false;
  $('backdrop').hidden = false;
  setOverlay();
  pop.tabIndex = -1;
  pop.focus({ preventScroll: true });
}

// "sha256/<base64>" -> "AB:CD:…", the way certificate viewers show it
function hexFingerprint(fp) {
  try {
    return [...atob(String(fp).replace(/^sha256\//, ''))].map((c) => c.charCodeAt(0).toString(16).padStart(2, '0')).join(':').toUpperCase();
  } catch {
    return String(fp || '');
  }
}

// Site popup: the full certificate, shown on request.
function certificateSection(cert) {
  const d = cert.details;
  const box = el('div', 'sec cert');
  const toggle = el('button', 'linkish', 'Show certificate');
  const body = el('div', 'cert-body');
  body.hidden = true;
  const name = (n) => (n ? [n.commonName, ...(n.organizations || [])].filter(Boolean).join(', ') : '');
  const fmt = (t) => new Date(t).toLocaleString();
  const rows = [
    ['Issued to', name(d.subject) || cert.subject],
    ['Issued by', name(d.issuer) || cert.issuer],
    ['Valid from', fmt(cert.validStart)],
    ['Valid until', fmt(cert.validExpiry)],
    ['Check', cert.ok ? 'Trusted' : cert.verification || 'Not trusted'],
    ['Chain', d.chain.length ? d.chain.join(' \u2192 ') : '(none sent)'],
    ['Serial number', d.serialNumber],
    ['SHA-256 fingerprint', hexFingerprint(d.fingerprint)],
  ];
  for (const [k, v] of rows) {
    const row = el('div', 'cert-row');
    row.append(el('div', 'k', k), el('div', 'v', v || '\u2014'));
    body.append(row);
  }
  const exp = el('button', 'btn', 'Export…');
  exp.addEventListener('click', () => api.exportCertificate());
  body.append(exp);
  toggle.addEventListener('click', () => {
    body.hidden = !body.hidden;
    toggle.textContent = body.hidden ? 'Show certificate' : 'Hide certificate';
  });
  box.append(toggle, body);
  return box;
}

// Extension buttons the user chose to hide (Extensions page). The list element's shadow root is
// open; its buttons carry the extension id.
function hideExtensionButtons(ids) {
  const root = $('extensions').shadowRoot;
  if (!root) return;
  let style = root.getElementById('operecs-hidden');
  if (!style) {
    style = document.createElement('style');
    style.id = 'operecs-hidden';
    root.append(style);
  }
  const css = ids.filter((id) => /^[a-p]{32}$/.test(id)).map((id) => `#${id}`).join(', ');
  style.textContent = css ? `${css} { display: none !important; }` : '';
}

// Popups open under the button that opened them, on whichever side it is (the toolbar is
// mirrored in right-to-left languages).
function anchorPopup(pop, button) {
  const r = button && button.getBoundingClientRect();
  if (!r || !r.width) return;
  pop.style.top = `${Math.round(r.bottom + 6)}px`;
  if (r.left + r.width / 2 > innerWidth / 2) {
    const right = Math.max(8, Math.round(innerWidth - r.right));
    pop.style.right = `${right}px`;
    pop.style.left = 'auto';
    pop.style.setProperty('--from', `calc(100% - ${Math.round(innerWidth - right - r.left - r.width / 2)}px) -10px`);
  } else {
    const left = Math.max(8, Math.round(r.left));
    pop.style.left = `${left}px`;
    pop.style.right = 'auto';
    pop.style.setProperty('--from', `${Math.round(r.left + r.width / 2 - left)}px -10px`);
  }
}

// Media hub: every tab playing (or paused) audio/video, with play/pause and a jump to the tab.
let lastMedia = [];
const PLAY = icon('<path d="M5.5 3.75v8.5L12 8z" fill="currentColor"/>');
const PAUSE = icon('<path d="M5.75 4v8M10.25 4v8"/>');
const FILM = icon('<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M5.250 3v10M10.750 3v10M2 6.330h3.250M2 9.670h3.250M10.750 6.330H14M10.750 9.670H14"/>');
const PIP = icon('<rect x="2" y="3" width="12" height="10" rx="2"/><rect x="8" y="7.5" width="4" height="3.25" rx=".75" fill="currentColor" stroke="none"/>');
function renderMediaPopup() {
  const pop = $('sitepopup');
  if (pop.querySelector('input:active')) return; // a volume is being dragged: it's drawn again after
  const focused = pop.contains(document.activeElement) ? document.activeElement.dataset.volume : '';
  pop.textContent = '';
  pop.append(el('div', 'sec-title', 'Playing'));
  if (!lastMedia.length) pop.append(el('div', 'line', 'Nothing is playing.'));
  for (const m of lastMedia) {
    const row = el('div', 'media-row');
    const info = el('button', 'media-info');
    info.title = 'Go to this tab';
    info.append(el('span', 'media-title', m.title), el('span', 'media-site', m.site + (m.current ? ' \u00b7 this tab' : m.app ? ' \u00b7 side panel' : '')));
    info.addEventListener('click', () => {
      api.switchToTab(m.id);
      closeSitePopup();
    });
    const pip = el('button', 'media-btn');
    pip.innerHTML = PIP;
    pip.title = 'Picture in Picture';
    pip.addEventListener('click', () => api.togglePip(m.id));
    const btn = el('button', 'media-btn');
    btn.innerHTML = m.playing ? PAUSE : PLAY;
    btn.title = m.playing ? 'Pause' : 'Play';
    btn.addEventListener('click', () => api.toggleMedia(m.id));
    const film = el('button', 'media-btn');
    film.innerHTML = FILM;
    film.title = 'Video tools';
    film.hidden = !!m.app;
    film.addEventListener('click', () => { closeSitePopup(); api.videoTools(m.id); });
    row.append(info, film, pip, btn);
    pop.append(row, volumeRow(m));
  }
  if (focused) pop.querySelector(`[data-volume="${focused}"]`)?.focus();
}
// How loud this tab is: up to three times its own volume (lib/volume.js). It rests at 100%.
function volumeRow(m) {
  const row = el('div', 'media-volume');
  const slider = el('input');
  Object.assign(slider, { type: 'range', min: 0, max: 300, step: 5, value: m.volume, ariaLabel: `Volume of ${m.title}` });
  slider.dataset.volume = m.id;
  const value = el('button', 'media-level');
  const show = () => {
    const v = Number(slider.value);
    row.style.setProperty('--at', `${v / 3}%`);
    row.classList.toggle('loud', v > 100);
    value.textContent = `${v}%`;
    value.title = v === 100 ? 'The tab\u2019s own volume' : 'Back to 100%';
    slider.ariaValueText = `${v} percent`;
  };
  slider.addEventListener('input', () => {
    if (Math.abs(slider.value - 100) <= 8) slider.value = 100;
    show();
    api.setVolume(m.id, Number(slider.value));
  });
  value.addEventListener('click', () => {
    slider.value = 100;
    show();
    api.setVolume(m.id, 100);
  });
  show();
  row.append(slider, value);
  return row;
}
function openMediaPopup() {
  const pop = $('sitepopup');
  pop.classList.add('right', 'media');
  renderMediaPopup();
  anchorPopup(pop, $('media'));
  pop.hidden = false;
  $('backdrop').hidden = false;
  setOverlay();
}
$('media').addEventListener('mousedown', (e) => e.preventDefault());
$('media').addEventListener('click', () => ($('sitepopup').hidden ? openMediaPopup() : closeSitePopup()));

// Notifications: what sites (and web apps) sent, newest first. Opening the list marks it read.
const when = (at) => {
  const min = Math.round((Date.now() - at) / 60000);
  return min < 1 ? 'now' : min < 60 ? `${min} min ago` : new Date(at).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' });
};
async function openNotifications() {
  const items = await api.notifications();
  const pop = $('sitepopup');
  pop.textContent = '';
  pop.classList.add('right');
  pop.classList.remove('media');
  const head = el('div', 'news-head');
  const clear = el('button', 'linkish', 'Clear all');
  clear.addEventListener('click', () => {
    api.clearNotifications();
    closeSitePopup();
  });
  head.append(el('div', 'sec-title', 'Notifications'), clear);
  const list = el('div', 'news');
  for (const n of items) {
    const row = el('div', n.read ? 'news-row' : 'news-row new');
    const open = el('button', 'media-info');
    open.append(el('span', 'media-title', n.title));
    if (n.body) open.append(el('span', 'news-body', n.body));
    open.append(el('span', 'media-site', `${n.site} \u00b7 ${when(n.at)}`));
    open.addEventListener('click', () => {
      closeSitePopup();
      api.openNotification(n.id);
    });
    const off = el('button', 'linkish', 'Turn off');
    off.title = `No more notifications from ${n.site}`;
    off.setAttribute('aria-label', off.title);
    off.addEventListener('click', () => {
      api.blockNotifications(n.origin);
      closeSitePopup();
    });
    row.append(open, off);
    list.append(row);
  }
  pop.append(head, list);
  anchorPopup(pop, $('bell'));
  pop.hidden = false;
  $('backdrop').hidden = false;
  setOverlay();
}
$('bell').addEventListener('mousedown', (e) => e.preventDefault());
$('bell').addEventListener('click', () => ($('sitepopup').hidden ? openNotifications() : closeSitePopup()));
$('quietask').addEventListener('click', () => api.askForNotifications());

// Shield: what was blocked on this page, and the switch for the site.
async function openShieldPopup() {
  const info = await api.adblockDetails();
  if (!info) return;
  const pop = $('sitepopup');
  pop.textContent = '';
  pop.classList.add('right');
  pop.classList.remove('media');
  pop.append(el('h3', '', info.site));
  if (!info.available) {
    pop.append(el('div', 'line', 'Ad and tracker blocking is turned off in Settings.'));
  } else {
    pop.append(el('div', 'line', info.on ? `Blocked ${info.blocked} ad and tracker request${info.blocked === 1 ? '' : 's'} on this page` : 'Blocking is off for this site'));
    if (info.on && info.hosts.length) {
      const list = el('div', 'sec blocked-list');
      list.append(el('div', 'sec-title', 'Blocked from'));
      for (const [host, count] of info.hosts) {
        const row = el('div', 'perm');
        row.append(el('span', 'host', host), el('span', 'count', String(count)));
        list.append(row);
      }
      if (info.more) list.append(el('div', 'note', `and ${info.more} more`));
      pop.append(list);
    }
    const sec = el('div', 'sec');
    const btn = el('button', 'btn', info.on ? `Turn off for ${info.site}` : `Turn on for ${info.site}`);
    btn.addEventListener('click', () => {
      api.toggleSiteBlocking();
      closeSitePopup();
    });
    sec.append(btn, el('div', 'note', info.on ? 'Turn off if the site doesn\u2019t work right. The page reloads.' : 'The page reloads.'));
    pop.append(sec);
  }
  if (info.youtube !== null && info.youtube !== undefined && info.on) {
    const yt = el('div', 'sec');
    const b = el('button', 'btn', info.youtube ? 'Let YouTube\u2019s video ads play' : 'Block YouTube\u2019s video ads');
    b.addEventListener('click', () => {
      api.setYoutubeAds(!info.youtube);
      closeSitePopup();
    });
    yt.append(b, el('div', 'note', info.youtube ? 'Video ads are blocked; YouTube makes some videos wait 5 to 20 seconds.' : 'Video ads play so videos start right away. Blocking them makes YouTube hold some videos back.'));
    pop.append(yt);
  }
  const hide = el('div', 'sec');
  const pick = el('button', 'btn', 'Hide something on this page');
  pick.addEventListener('click', () => {
    closeSitePopup();
    api.hideElements();
  });
  hide.append(pick);
  if (info.hidden) {
    const show = el('button', 'btn', 'Show everything again');
    show.addEventListener('click', () => {
      api.showHiddenElements();
      closeSitePopup();
    });
    hide.append(show, el('div', 'note', `You hid ${info.hidden} thing${info.hidden === 1 ? '' : 's'} on ${info.site}.`));
  }
  pop.append(hide);
  anchorPopup(pop, $('shield'));
  pop.hidden = false;
  $('backdrop').hidden = false;
  setOverlay();
}

$('site').addEventListener('mousedown', (e) => e.preventDefault()); // keep address bar focus logic out of it
$('site').addEventListener('click', () => ($('sitepopup').hidden ? openSitePopup() : closeSitePopup()));
$('backdrop').addEventListener('mousedown', closeSitePopup);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('sitepopup').hidden) closeSitePopup();
});

// ---- screen-sharing picker (Windows/Linux; macOS 15+ uses the system picker)

let screenPick = null;
let screenChoice = null;

function closeScreenPicker(sourceId) {
  if (screenPick) api.chooseScreen(screenPick.id, sourceId);
  screenPick = null;
  $('screenpicker').hidden = true;
  $('sp-grid').replaceChildren(); // (pictures of your tabs and windows)
  setOverlay();
}

api.onScreenPicker((pick) => {
  screenPick = pick;
  screenChoice = null;
  if (!pick) {
    $('screenpicker').hidden = true;
    return setOverlay();
  }
  $('sp-title').textContent = `Choose what to share with ${pick.site}`;
  const grid = $('sp-grid');
  grid.textContent = '';
  const KINDS = { screen: 'Screens', window: 'Windows', tab: 'Tabs' };
  const sorted = Object.keys(KINDS).flatMap((kind) => pick.sources.filter((s) => s.kind === kind));
  for (const [i, s] of sorted.entries()) {
    if (!i || sorted[i - 1].kind !== s.kind) grid.append(el('div', 'sp-kind', KINDS[s.kind]));
    const item = el('div', 'sp-item');
    if (s.thumbnail) {
      const img = document.createElement('img');
      img.src = s.thumbnail;
      item.append(img);
    } else {
      item.append(el('div', 'ph'));
    }
    item.append(el('div', 'nm', s.name));
    item.addEventListener('click', () => {
      screenChoice = s.id;
      for (const x of grid.children) x.classList.toggle('sel', x === item);
      const seen = s.kind !== 'tab'; // only a tab: there is nothing else to see
      $('sp-safe').closest('label').classList.toggle('idle', !seen);
      $('sp-share').disabled = false;
    });
    item.addEventListener('dblclick', () => closeScreenPicker(s.id));
    grid.append(item);
  }
  $('sp-share').disabled = true;
  $('sp-safe').checked = pick.safe !== false;
  $('screenpicker').hidden = false;
  setOverlay();
});
$('sp-safe').addEventListener('change', (e) => api.setSafeSharing(e.target.checked));
$('sp-cancel').addEventListener('click', () => closeScreenPicker(null));
$('sp-share').addEventListener('click', () => screenChoice && closeScreenPicker(screenChoice));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && screenPick) closeScreenPicker(null);
});

// ---- back/forward: right-click or long-press shows the history list

for (const [id, dir] of [['back', 'back'], ['forward', 'forward']]) {
  const btn = $(id);
  let pressTimer = null;
  btn.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    api.historyMenu(dir);
  });
  btn.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    pressTimer = setTimeout(() => {
      pressTimer = 'fired';
      api.historyMenu(dir);
    }, 450);
  });
  btn.addEventListener('mouseup', () => {
    if (pressTimer !== 'fired') clearTimeout(pressTimer);
  });
  btn.addEventListener('mouseleave', () => {
    if (pressTimer !== 'fired') clearTimeout(pressTimer);
  });
  // a long press opens the list instead of navigating
  btn.addEventListener('click', (e) => {
    if (pressTimer === 'fired') e.stopImmediatePropagation();
    pressTimer = null;
  }, true);
}

$('zoom').addEventListener('click', () => api.resetZoom());
$('capture').addEventListener('click', () => api.stopCapture());

// ---- unfocused address bar: show "example.com/path" with the site highlighted

function renderAddressView() {
  const view = $('addrview');
  const omni = $('omnibox');
  let parsed = null;
  try {
    parsed = /^https?:\/\//i.test(shownUrl) ? new URL(shownUrl) : null;
  } catch {
    parsed = null;
  }
  const show = !!parsed && document.activeElement !== address;
  view.hidden = !show;
  omni.classList.toggle('formatted', show);
  if (!show) return;
  const host = parsed.host.replace(/^www\./, '');
  let rest = shownUrl.slice(shownUrl.indexOf(parsed.host) + parsed.host.length);
  if (rest === '/') rest = '';
  view.textContent = '';
  view.append(el('span', 'host', host), el('span', 'rest', rest));
}
address.addEventListener('focus', renderAddressView);
address.addEventListener('blur', renderAddressView);

// ---- downloads panel

// "2.4 MB/s · 3 min left"
function speedText(d) {
  if (!d.speed) return '';
  const rate = d.speed >= 1048576 ? `${(d.speed / 1048576).toFixed(1)} MB/s` : `${Math.max(1, Math.round(d.speed / 1024))} KB/s`;
  const s = d.secondsLeft;
  const left = s == null ? '' : s < 60 ? `${Math.max(1, s)} s left` : s < 3600 ? `${Math.round(s / 60)} min left` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min left`;
  return [rate, left].filter(Boolean).join(' · ');
}

function sizeText(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`;
}

async function renderDownloadPanel() {
  const items = await api.recentDownloads();
  const panel = $('dlpanel');
  panel.textContent = '';
  if (items.length === 0) panel.append(el('div', 'empty', 'No downloads yet.'));
  for (const d of items) {
    const row = el('div', 'dl');
    const main = el('div', 'main');
    main.append(el('div', 'nm', d.filename));
    const action = (label, name) => {
      const b = el('button', '', label);
      b.addEventListener('click', async () => {
        await api.downloadAction(d.id, name);
        renderDownloadPanel();
      });
      return b;
    };
    if (d.state === 'progressing') {
      const pct = d.total ? Math.floor((d.received / d.total) * 100) : null;
      main.append(el('div', 'st', [`${sizeText(d.received)}${d.total ? ` of ${sizeText(d.total)}` : ''}`, speedText(d)].filter(Boolean).join(' · ')));
      const bar = el('div', 'bar');
      const fill = document.createElement('span');
      fill.style.width = `${pct ?? 30}%`;
      bar.append(fill);
      main.append(bar);
      row.append(main, action('Cancel', 'cancel'));
    } else if (d.state === 'dangerous') {
      main.append(el('div', 'st bad', 'Can harm your computer'));
      row.append(main, action('Keep', 'keep'), action('Discard', 'discard'));
    } else if (d.state === 'completed') {
      main.append(el('div', 'st', sizeText(d.received)));
      row.append(main, action('Open', 'open'), action('Show', 'show'));
    } else {
      main.append(el('div', 'st', d.discarded ? 'Discarded' : d.state === 'cancelled' ? 'Cancelled' : 'Failed'));
      row.append(main);
    }
    panel.append(row);
  }
  const foot = el('div', 'foot');
  const all = el('button', 'all', 'Show all downloads');
  all.addEventListener('click', () => {
    closeDownloadPanel();
    api.openDownloads();
  });
  foot.append(all);
  panel.append(foot);
}

function closeDownloadPanel() {
  $('dlpanel').hidden = true;
  $('backdrop').hidden = $('sitepopup').hidden;
  setOverlay();
}

$('downloads').addEventListener('click', async () => {
  if (!$('dlpanel').hidden) return closeDownloadPanel();
  await renderDownloadPanel();
  anchorPopup($('dlpanel'), $('downloads'));
  $('dlpanel').hidden = false;
  $('backdrop').hidden = false;
  setOverlay();
});
$('backdrop').addEventListener('mousedown', () => {
  if (!$('dlpanel').hidden) closeDownloadPanel();
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('dlpanel').hidden) closeDownloadPanel();
});
api.onDownloadStarted(() => {
  const b = $('downloads');
  b.classList.remove('pulse');
  void b.offsetWidth; // restart the animation
  b.classList.add('pulse');
});

// ---- bookmarks bar

let bmDragId = null;
let lastBarJson = '';
let isBookmarksHoverMode = false;
let overflowBookmarkIds = [];

// "Bookmarks bar only when pointed at". It comes when the pointer rests on the toolbar, a little
// later over the address field (people go there to type), and leaves when the pointer does. While
// you type an address, or right after picking a bookmark, it stays away until the pointer has
// left the toolbar once. The pointer's place comes from lib/pointer-watch.js.
const bmHover = { shown: false, quiet: false, menu: false, x: -1, y: -1, timer: 0, next: '' };
const inside = (r, x, y, more = 0) => x >= r.left - more && x <= r.right + more && y >= r.top - more && y <= r.bottom + more;

function bmShow(on) {
  clearTimeout(bmHover.timer);
  bmHover.next = '';
  if (bmHover.shown === on) return;
  bmHover.shown = on;
  document.body.classList.toggle('bmbar-hovered', on);
  if (on) {
    setOverlay();
    updateBookmarkOverflow();
  } else setTimeout(setOverlay, 170); // the page comes back on top once it has faded
}
function bmLater(what, ms) {
  if (bmHover.next === what) return; // already on its way: moving about doesn't start the wait again
  clearTimeout(bmHover.timer);
  bmHover.next = what;
  bmHover.timer = setTimeout(() => bmShow(what === 'show'), ms);
}
function bmPointer(x = bmHover.x, y = bmHover.y) {
  Object.assign(bmHover, { x, y });
  if (!isBookmarksHoverMode || $('bmbar').hidden) return bmShow(false);
  const bar = $('bmbar').getBoundingClientRect();
  const over = x >= 0 && (inside($('toolbar').getBoundingClientRect(), x, y) || (bmHover.shown && inside(bar, x, y, 10)));
  if (!over) bmHover.quiet = false;
  if (bmHover.menu || bmDragId) return;
  const typing = document.activeElement === address;
  if (typing || POPUPS.some((id) => !$(id).hidden)) return bmShow(false);
  if (over && !bmHover.quiet) {
    if (bmHover.shown) {
      clearTimeout(bmHover.timer);
      bmHover.next = '';
    } else bmLater('show', inside($('omnibox').getBoundingClientRect(), x, y) ? 500 : 120);
  } else if (bmHover.shown) bmLater('hide', 220);
  else {
    clearTimeout(bmHover.timer);
    bmHover.next = '';
  }
}
function bmQuiet() {
  bmHover.quiet = true;
  bmShow(false);
}
// A menu opened from the bar keeps it there until the menu closes.
function bmMenu(closed) {
  bmHover.menu = true;
  Promise.resolve(closed).catch(() => {}).finally(() => {
    bmHover.menu = false;
    bmPointer();
  });
}
api.onPointerAt(({ x, y }) => {
  bmPointer(x, y);
  barePointer(x, y);
});
address.addEventListener('focus', bmQuiet);
$('omnibox').addEventListener('pointerdown', bmQuiet);

function updateBookmarkOverflow() {
  const bar = $('bmbar');
  const itemsWrap = $('bmbar-items');
  const overflowBtn = $('bmbar-overflow');
  if (!bar || bar.hidden || !itemsWrap) return;

  const itemEls = Array.from(itemsWrap.children).filter((el) => el.classList.contains('bm'));
  if (itemEls.length === 0) {
    if (overflowBtn) overflowBtn.hidden = true;
    overflowBookmarkIds = [];
    return;
  }

  // Restore visibility to measure true widths
  for (const el of itemEls) el.style.display = '';
  if (overflowBtn) overflowBtn.hidden = true;

  // the floating one is as wide as its bookmarks, up to the window's edge
  const availWidth = isBookmarksHoverMode ? innerWidth - bar.getBoundingClientRect().left - 20 : bar.clientWidth - 16;
  const totalWidth = itemsWrap.scrollWidth;

  if (totalWidth <= availWidth) {
    if (overflowBtn) overflowBtn.hidden = true;
    overflowBookmarkIds = [];
    return;
  }

  if (overflowBtn) overflowBtn.hidden = false;
  const btnWidth = (overflowBtn && overflowBtn.offsetWidth) || 24;
  const maxW = availWidth - btnWidth - 4;

  let currentW = 0;
  let overflowing = false;
  const overflowIds = [];

  for (let i = 0; i < itemEls.length; i++) {
    const el = itemEls[i];
    const elW = el.offsetWidth + 2;
    if (!overflowing && currentW + elW <= maxW) {
      currentW += elW;
      el.style.display = '';
    } else {
      overflowing = true;
      el.style.display = 'none';
      if (el.dataset.id) overflowIds.push(el.dataset.id);
    }
  }

  overflowBookmarkIds = overflowIds;
  if (overflowBtn) overflowBtn.hidden = overflowIds.length === 0;
}

function renderBookmarkBar(items) {
  const bar = $('bmbar');
  const itemsWrap = $('bmbar-items') || bar;
  bar.hidden = !items;
  if (!items) return;
  const json = JSON.stringify(items);
  if (json === lastBarJson) {
    updateBookmarkOverflow();
    return; // don't rebuild under the cursor on every tab update
  }
  lastBarJson = json;
  itemsWrap.textContent = '';
  if (items.length === 0) {
    itemsWrap.append(el('span', 'hint', 'Bookmarks you add to the bookmarks bar appear here.'));
    if ($('bmbar-overflow')) $('bmbar-overflow').hidden = true;
    overflowBookmarkIds = [];
    return;
  }
  items.forEach((b, i) => {
    const item = el('button', 'bm');
    item.title = b.type === 'folder' ? b.title : `${b.title}\n${b.url}`;
    item.draggable = true;
    item.dataset.id = b.id;
    if (b.type !== 'folder' && b.icon && /^data:image\//.test(b.icon)) {
      const img = document.createElement('img');
      img.src = b.icon;
      img.width = img.height = 14;
      img.alt = '';
      item.append(img, el('span', '', b.title));
    } else if (b.veiled) {
      item.append(calling.veil(Math.ceil(b.veiled / 3), i));
      item.title = 'Hidden while you share your screen';
    } else {
      item.append(bmIcon(b.type === 'folder' ? 'folder' : 'star'), el('span', '', b.title));
    }
    item.addEventListener('mousedown', (e) => {
      if (e.button === 1 && b.type === 'bookmark') {
        e.preventDefault();
        api.openBookmark(b.id, 'background');
      }
    });
    item.addEventListener('click', (e) => {
      if (b.type === 'folder') {
        return bmMenu(api.bookmarkFolderMenu(b.id));
      }
      api.openBookmark(b.id, e.metaKey || e.ctrlKey ? 'background' : e.shiftKey ? 'window' : 'current');
      if (!e.metaKey && !e.ctrlKey) bmQuiet();
    });
    item.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      e.stopPropagation();
      bmMenu(api.bookmarkContextMenu(b.id));
    });
    // drag to reorder, or drop onto a folder's middle to move it inside
    item.addEventListener('dragstart', (e) => {
      bmDragId = b.id;
      e.dataTransfer.effectAllowed = 'move';
    });
    item.addEventListener('dragend', () => {
      bmDragId = null;
      for (const x of itemsWrap.querySelectorAll('.bm')) x.classList.remove('drop-before', 'drop-after', 'drop-into');
    });
    item.addEventListener('dragover', (e) => {
      if (!bmDragId || bmDragId === b.id) return;
      e.preventDefault();
      const r = e.offsetX / item.offsetWidth;
      const into = b.type === 'folder' && r > 0.25 && r < 0.75;
      item.classList.toggle('drop-into', into);
      item.classList.toggle('drop-before', !into && r <= 0.5);
      item.classList.toggle('drop-after', !into && r > 0.5);
    });
    item.addEventListener('dragleave', () => item.classList.remove('drop-before', 'drop-after', 'drop-into'));
    item.addEventListener('drop', (e) => {
      e.preventDefault();
      if (!bmDragId || bmDragId === b.id) return;
      if (item.classList.contains('drop-into')) api.moveBookmark(bmDragId, b.id);
      else api.moveBookmark(bmDragId, 'bar', i + (item.classList.contains('drop-after') ? 1 : 0));
    });
    itemsWrap.append(item);
  });
  updateBookmarkOverflow();
}

$('bmbar').addEventListener('contextmenu', (e) => {
  e.preventDefault();
  bmMenu(api.bookmarkContextMenu(null));
});

$('bmbar-overflow')?.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!overflowBookmarkIds.length) return;
  const rect = $('bmbar-overflow').getBoundingClientRect();
  bmMenu(api.bookmarkOverflowMenu(overflowBookmarkIds, {
    x: rect.left,
    y: rect.top,
    width: rect.width,
    height: rect.height,
    bottom: rect.bottom,
  }));
});

if (window.ResizeObserver && $('bmbar')) {
  new ResizeObserver(() => requestAnimationFrame(updateBookmarkOverflow)).observe($('bmbar'));
}

// ---- star / edit bookmark popup

let bmEditing = null;

function showBookmarkPopup(info) {
  if (!info) return;
  bmEditing = info;
  $('bm-heading').textContent = info.isNew ? 'Bookmark added' : info.type === 'folder' ? 'Edit folder' : 'Edit bookmark';
  $('bm-name').value = info.title;
  const select = $('bm-folder');
  select.textContent = '';
  for (const f of info.folders) select.append(new Option(' '.repeat(f.depth) + f.title, f.id));
  select.value = info.parentId || 'bar';
  $('bm-folder-row').hidden = !info.parentId;
  $('bm-remove').textContent = info.type === 'folder' ? 'Delete' : 'Remove';
  anchorPopup($('bmpopup'), $('star'));
  $('bmpopup').hidden = false;
  $('backdrop').hidden = false;
  setOverlay();
  $('bm-name').focus();
  $('bm-name').select();
}

function closeBookmarkPopup(save) {
  if (bmEditing && save) {
    api.updateBookmark(bmEditing.id, { title: $('bm-name').value, parentId: $('bm-folder').value });
  }
  bmEditing = null;
  $('bmpopup').hidden = true;
  $('backdrop').hidden = $('sitepopup').hidden && $('dlpanel').hidden;
  setOverlay();
}

api.onBookmarkEdit(showBookmarkPopup);
$('bmpopup').addEventListener('submit', (e) => {
  e.preventDefault();
  closeBookmarkPopup(true);
});
$('bm-remove').addEventListener('click', () => {
  if (bmEditing) api.removeBookmarkNode(bmEditing.id);
  closeBookmarkPopup(false);
});
$('backdrop').addEventListener('mousedown', () => {
  if (!$('bmpopup').hidden) closeBookmarkPopup(true); // clicking away keeps the changes, like other browsers
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('bmpopup').hidden) closeBookmarkPopup(false);
});

// ---- command palette (⌘K): commands, open tabs, bookmarks, saved for later, settings, history

// PAL_ICONS: ui/pal-score.js
const PAL_GROUPS = [
  ['search', ''],
  ['command', 'Commands'],
  ['tab', 'Open tabs'],
  ['later', 'Saved for later'],
  ['bookmark', 'Bookmarks'],
  ['history', 'History'],
];
const PAL_LIMIT = { command: 7, tab: 6, later: 4, bookmark: 6, history: 8 };
let pal = null; // { items, results, sel, seq, history }

// palScore: ui/pal-score.js, shared with the launcher

function palAccKeys(acc, mac) {
  if (!acc) return [];
  return acc.split('+').map((k) => {
    if (k === 'CmdOrCtrl' || k === 'CommandOrControl') return mac ? '⌘' : 'Ctrl';
    if (k === 'Cmd' || k === 'Command') return '⌘';
    if (k === 'Shift') return mac ? '⇧' : 'Shift';
    if (k === 'Alt' || k === 'Option') return mac ? '⌥' : 'Alt';
    if (k === 'Ctrl' || k === 'Control') return mac ? '⌃' : 'Ctrl';
    if (k === 'Plus') return '+';
    if (k === 'Backspace') return mac ? '⌫' : 'Backspace';
    if (k === 'Left') return '←';
    if (k === 'Right') return '→';
    return k;
  });
}

// (also for what's typed in Step back, room.js)
function palRank(text = $('pal-input').value.trim(), items = pal.items, history = pal.history) {
  const q = text.toLowerCase();
  const scored = (list, extra = () => 0) =>
    list
      .map((it) => {
        let score = Math.max(palScore(it.title, q), palScore(it.sub, q) * 0.6, ...(it.keywords || []).map((k) => palScore(k, q) * 0.8));
        if (score) score += extra(it);
        return { it, score };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => ({ ...x.it, score: x.score }));
  let groups;
  if (!q) {
    // nothing typed yet: other open tabs, what's waiting to be read, and handy commands
    const handy = ['new-tab', 'reopen-tab', 'save-later', 'find', 'bookmarks', 'history', 'downloads', 'clear-data', 'settings'];
    groups = {
      tab: items.tabs.slice(0, 5),
      later: items.later.slice(0, 3),
      command: handy.map((id) => items.commands.find((c) => c.id === id)).filter(Boolean),
    };
  } else {
    groups = {
      command: scored(items.commands),
      tab: scored(items.tabs),
      later: scored(items.later),
      bookmark: scored(items.bookmarks),
      history: (history || []).filter((h) => !items.bookmarks.some((b) => b.id === h.id)),
      search: [{ kind: 'search', id: q, title: looksLikeAddress(text) ? `Go to ${text}` : `Search for “${text}”`, sub: 'Address bar' }],
    };
  }
  const results = [];
  const order = q ? PAL_GROUPS : [PAL_GROUPS[2], PAL_GROUPS[3], PAL_GROUPS[1]];
  for (const [kind, label] of order) {
    const list = (groups[kind] || []).slice(0, PAL_LIMIT[kind] || 1);
    if (list.length) results.push({ label, list });
  }
  // a strong command or tab match goes before "Search for …"
  if (q && results[0] && results[0].list[0].kind === 'search' && results.slice(1).some((r) => r.list[0].score >= 60)) {
    // strong matches go before "Search for …", the best group first
    const search = results.shift();
    results.sort((a, b) => (b.list[0].score || 0) - (a.list[0].score || 0));
    results.push(search);
  }
  return results;
}

function palMark(text, q) {
  const span = el('div', 't');
  const t = String(text || '');
  const at = q ? t.toLowerCase().indexOf(q) : -1;
  if (at < 0) span.textContent = t;
  else {
    const m = el('mark', '', t.slice(at, at + q.length));
    span.append(document.createTextNode(t.slice(0, at)), m, document.createTextNode(t.slice(at + q.length)));
  }
  return span;
}

function palRender() {
  const box = $('pal-list');
  box.textContent = '';
  const q = $('pal-input').value.trim().toLowerCase();
  const sections = palRank();
  pal.flat = [];
  for (const sec of sections) {
    if (sec.label) box.append(el('div', 'pal-sec section-label', sec.label));
    for (const it of sec.list) {
      const i = pal.flat.length;
      pal.flat.push(it);
      const row = el('div', 'pal-item');
      row.id = `pal-${i}`;
      row.setAttribute('role', 'option');
      const pi = el('span', 'pi');
      if (it.icon) {
        const img = el('img');
        img.src = it.icon;
        img.alt = '';
        pi.append(img);
      } else pi.innerHTML = `<svg class="ico" viewBox="0 0 16 16" aria-hidden="true">${PAL_ICONS[it.kind] || PAL_ICONS.command}</svg>`; // fixed markup
      const txt = el('div', 'txt');
      txt.append(palMark(it.title, q));
      if (it.sub && it.kind !== 'command') txt.append(el('div', 's', it.sub));
      row.append(pi, txt);
      if (it.acc) {
        const acc = el('span', 'acc');
        for (const k of palAccKeys(it.acc, pal.items.mac)) acc.append(el('kbd', '', k));
        row.append(acc);
      }
      row.addEventListener('mousemove', () => palSelect(i, false));
      row.addEventListener('click', () => palRun(i));
      box.append(row);
    }
  }
  if (!pal.flat.length) box.append(el('div', 'pal-empty', 'No matches'));
  palSelect(0, true);
}

function palSelect(i, scroll) {
  if (!pal || !pal.flat.length) return;
  pal.sel = (i + pal.flat.length) % pal.flat.length;
  for (const r of $('pal-list').querySelectorAll('.pal-item')) r.classList.toggle('sel', r.id === `pal-${pal.sel}`);
  $('pal-input').setAttribute('aria-activedescendant', `pal-${pal.sel}`);
  if (scroll) $(`pal-${pal.sel}`)?.scrollIntoView({ block: 'nearest' });
}

function palRun(i) {
  const it = pal && pal.flat[i];
  if (!it) return;
  const text = $('pal-input').value.trim();
  closePalette();
  api.runPalette(it.kind, it.id, text);
}

async function openPalette() {
  if (pal) return $('pal-input').focus();
  pal = { items: { commands: [], tabs: [], bookmarks: [], later: [], mac: true }, flat: [], sel: 0, seq: 0, history: [] };
  $('pal-input').value = '';
  $('palette').hidden = false;
  setOverlay();
  $('pal-input').focus();
  pal.items = await api.paletteItems();
  if (pal) palRender();
}

function closePalette() {
  if (!pal) return;
  pal = null;
  $('palette').hidden = true;
  setOverlay();
}

$('pal-input').addEventListener('input', async () => {
  if (!pal) return;
  palRender();
  const seq = ++pal.seq;
  const text = $('pal-input').value;
  const found = await api.paletteHistory(text);
  if (pal && seq === pal.seq) {
    pal.history = found;
    const keep = pal.flat[pal.sel];
    palRender();
    const again = keep ? pal.flat.findIndex((x) => x.kind === keep.kind && x.id === keep.id) : -1;
    if (again > 0) palSelect(again, true);
  }
});
$('pal-input').addEventListener('keydown', (e) => {
  if (!pal) return;
  if (e.key === 'ArrowDown' || (e.key === 'n' && e.ctrlKey)) palSelect(pal.sel + 1, true);
  else if (e.key === 'ArrowUp' || (e.key === 'p' && e.ctrlKey)) palSelect(pal.sel - 1, true);
  else if (e.key === 'Enter') palRun(pal.sel);
  else if (e.key === 'Escape') closePalette();
  else return;
  e.preventDefault();
  e.stopPropagation();
});
$('pal-input').addEventListener('blur', () => setTimeout(() => pal && !$('palette').contains(document.activeElement) && closePalette(), 120));
$('palette').addEventListener('mousedown', (e) => {
  if (e.target === $('palette')) closePalette();
  else if (e.target !== $('pal-input')) e.preventDefault(); // keep typing focus
});
api.onPaletteShow(() => (pal ? closePalette() : openPalette()));

// ---- Save for later: the glasses button at the end of the address bar. A click saves the page
// (or shows the list when it's already saved, or when there's nothing to save); the list opens
// with the page's save button on top.

let laterState = { saved: false, can: false };
const LATER_X = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>';

function laterAgo(t) {
  const m = Math.round((Date.now() - t) / 60000);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  return d < 30 ? `${d} d ago` : new Date(t).toLocaleDateString();
}

function renderLater(list) {
  const save = $('later-save');
  save.disabled = !laterState.can;
  save.classList.toggle('saved', laterState.saved);
  save.classList.toggle('primary', !laterState.saved);
  save.textContent = laterState.saved ? 'Remove this page' : 'Save this page';
  const box = $('later-list');
  box.textContent = '';
  if (!list.length) {
    const empty = el('div', 'later-empty');
    empty.append(el('b', '', 'Nothing saved yet'), document.createTextNode('Save pages you want to read later. They stay here until you remove them.'));
    box.append(empty);
  }
  const unread = list.filter((x) => !x.read);
  const read = list.filter((x) => x.read);
  const section = (label, items) => {
    if (!items.length) return;
    if (read.length && unread.length) box.append(el('div', 'later-sec section-label', label));
    for (const item of items) {
      const row = el('div', 'later-item' + (item.read ? ' read' : ''));
      row.setAttribute('role', 'listitem');
      row.tabIndex = 0;
      row.title = item.url;
      if (item.icon) {
        const img = el('img');
        img.src = item.icon;
        img.alt = '';
        row.append(img);
      } else row.append(el('span', 'ph'));
      const txt = el('div', 'txt');
      txt.append(el('div', 't', item.title || item.url), el('div', 'u', `${item.host} · ${laterAgo(item.added)}`));
      const x = el('button', 'x');
      x.title = 'Remove';
      x.setAttribute('aria-label', `Remove ${item.title || item.url}`);
      x.innerHTML = LATER_X; // our own fixed markup
      x.addEventListener('click', async (e) => {
        e.stopPropagation();
        renderLater(await api.removeLater(item.id));
      });
      row.append(txt, x);
      const open = (e) => {
        const where = e.metaKey || e.ctrlKey || e.button === 1 ? (e.shiftKey ? 'tab' : 'background') : null;
        api.openLater(item.id, where);
        if (!where) closeLater();
        else api.laterList().then(renderLater);
      };
      row.addEventListener('click', open);
      row.addEventListener('auxclick', (e) => e.button === 1 && open(e));
      row.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') open(e);
        if (e.key === 'Delete' || e.key === 'Backspace') x.click();
      });
      box.append(row);
    }
  };
  section('To read', unread);
  section('Read', read);
  $('later-clear').hidden = !read.length;
  $('later-paper').hidden = !unread.length;
}

async function openLater() {
  renderLater(await api.laterList());
  anchorPopup($('laterpopup'), $('later'));
  $('laterpopup').hidden = false;
  $('backdrop').hidden = false;
  setOverlay();
  $('later-save').focus();
}

function closeLater() {
  if ($('laterpopup').hidden) return;
  $('laterpopup').hidden = true;
  $('backdrop').hidden = $('sitepopup').hidden && $('dlpanel').hidden && $('bmpopup').hidden;
  setOverlay();
}

$('later').addEventListener('click', async () => {
  if (!$('laterpopup').hidden) return closeLater();
  if (laterState.can && !laterState.saved) {
    // first click saves right away, with a little confirmation, and shows the list
    const r = await api.toggleLater();
    laterState.saved = r.saved;
    $('later').classList.remove('pop');
    void $('later').offsetWidth;
    $('later').classList.add('pop');
  }
  openLater();
});
$('later-paper').addEventListener('click', () => { closeLater(); api.openPaper(); });
$('later-save').addEventListener('click', async () => {
  const r = await api.toggleLater();
  laterState.saved = r.saved;
  renderLater(r.list);
});
$('later-clear').addEventListener('click', async () => renderLater(await api.removeLater('read')));
$('backdrop').addEventListener('mousedown', closeLater);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('laterpopup').hidden) closeLater();
});
api.onLaterShow(() => openLater());

// ---- keyboard: arrows move between tabs, Enter/Space selects, Delete closes

tablist.addEventListener('keydown', (e) => {
  const tabs = tabEls();
  const i = tabs.indexOf(document.activeElement);
  if (i === -1) return;
  const id = Number(tabs[i].dataset.id);
  const [back, on] = document.body.classList.contains('vertical') ? ['ArrowUp', 'ArrowDown'] : ['ArrowLeft', 'ArrowRight'];
  const move = { [back]: i - 1, [on]: i + 1, Home: 0, End: tabs.length - 1 }[e.key];
  if (move !== undefined) {
    e.preventDefault();
    tabs[(move + tabs.length) % tabs.length].focus();
  } else if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    api.selectTab(id);
  } else if (e.key === 'Delete' || e.key === 'Backspace') {
    e.preventDefault();
    api.closeTab(id);
  }
});

// F6 from the address bar goes to the page (the menu shortcut handles page -> address bar)
document.addEventListener('keydown', (e) => {
  if (e.key === 'F6') {
    e.preventDefault();
    api.focusPage();
  }
});

$('home').addEventListener('click', () => api.goHome());
$('more').addEventListener('click', () => api.moreMenu(window.innerWidth <= 620));
$('restore-yes').addEventListener('click', () => api.restorePages());
$('restore-no').addEventListener('click', () => api.dismissRestore());

// Right-click in the address bar: edit menu with Paste and Go (built by the main process).
address.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  api.addressMenu();
});

// Dropping a link (or text) onto the tab strip opens it in a new tab.
$('tabstrip').addEventListener('dragover', (e) => {
  if (dragId !== null) {
    e.preventDefault(); // dropping on the strip's empty space isn't a tear-off
    return;
  }
  if ([...e.dataTransfer.types].includes(TAB_DRAG_TYPE)) {
    e.preventDefault(); // another window's tab: goes to the end
    e.dataTransfer.dropEffect = 'move';
    return;
  }
  if ([...e.dataTransfer.types].some((t) => t === 'text/uri-list' || t === 'text/plain')) e.preventDefault();
});

// Files dragged in from Finder onto the tab strip or toolbar open in new tabs. (Dropped onto a
// page they open in that tab: navigateOnDragDrop.)
const hasFiles = (e) => [...e.dataTransfer.types].includes('Files');
document.addEventListener('dragover', (e) => {
  if (dragId === null && hasFiles(e)) {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }
});
document.addEventListener('drop', (e) => {
  if (dragId !== null || !hasFiles(e)) return;
  e.preventDefault();
  for (const file of e.dataTransfer.files) {
    const url = api.fileUrl(file);
    if (url) api.openInNewTab(url);
  }
});
$('tabstrip').addEventListener('drop', (e) => {
  if (dragId !== null || hasFiles(e)) return; // files: the document's handler below
  if ([...e.dataTransfer.types].includes(TAB_DRAG_TYPE)) {
    e.preventDefault();
    if (!e.target.closest('.tab')) api.adoptTab(e.dataTransfer.getData(TAB_DRAG_TYPE)); // at the end
    return;
  }
  const text = (e.dataTransfer.getData('text/uri-list') || e.dataTransfer.getData('text/plain') || '').split('\n')[0].trim();
  if (!text) return;
  e.preventDefault();
  api.openInNewTab(text);
});

// ---- device chooser (WebHID / Serial / USB / Bluetooth)

let devicePick = null;
let deviceChoice = null;
function closeDevicePicker(deviceId) {
  if (devicePick) api.chooseDevice(devicePick.id, deviceId);
  devicePick = null;
  $('devicepicker').hidden = true;
  setOverlay();
}
api.onDevicePicker((pick) => {
  if (!pick) {
    devicePick = null;
    $('devicepicker').hidden = true;
    return setOverlay();
  }
  if (!devicePick || devicePick.id !== pick.id) deviceChoice = null;
  devicePick = pick;
  $('dp-title').textContent = pick.title;
  const list = $('dp-list');
  list.textContent = '';
  for (const d of pick.devices) {
    const item = el('button', 'dp-item' + (d.id === deviceChoice ? ' sel' : ''), d.name);
    item.setAttribute('role', 'option');
    item.addEventListener('click', () => {
      deviceChoice = d.id;
      for (const x of list.children) x.classList.toggle('sel', x === item);
      $('dp-connect').disabled = false;
    });
    item.addEventListener('dblclick', () => closeDevicePicker(d.id));
    list.append(item);
  }
  if (!pick.devices.some((d) => d.id === deviceChoice)) deviceChoice = null;
  $('dp-connect').disabled = !deviceChoice;
  $('dp-status').textContent = pick.devices.length ? (pick.scanning ? 'Still looking for devices\u2026' : '') : pick.scanning ? 'Looking for devices\u2026' : 'No compatible devices found.';
  $('devicepicker').hidden = false;
  setOverlay();
});
$('dp-cancel').addEventListener('click', () => closeDevicePicker(null));
$('dp-connect').addEventListener('click', () => deviceChoice && closeDevicePicker(deviceChoice));
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && devicePick) closeDevicePicker(null);
});

// ---- in-window dialogs: the main process's message boxes ("Close 5 tabs?", "Leave site?", …)
// drawn here in our own design. Enter = the default button, Esc = the cancel button.

const DIALOG_ICONS = {
  question: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M9.7 9.5a2.4 2.4 0 0 1 4.6.9c0 1.6-2.3 2-2.3 3.4M12 17h.01"/></svg>',
  warning: '<svg viewBox="0 0 24 24"><path d="M12 4 2.8 19.5h18.4z"/><path d="M12 10v4.2M12 17h.01"/></svg>',
  info: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5M12 7.8h.01"/></svg>',
};
DIALOG_ICONS.error = DIALOG_ICONS.warning;
DIALOG_ICONS.none = DIALOG_ICONS.info;
let openDialog = null;
function answerOpenDialog(response) {
  if (!openDialog) return;
  const { id } = openDialog;
  openDialog = null;
  $('dialog').hidden = true;
  setOverlay();
  api.answerDialog(id, response, $('dlg-check').checked);
}
api.onDialog((d) => {
  openDialog = d;
  const badge = $('dlg-badge');
  badge.className = 'dlg-badge ' + d.kind;
  badge.innerHTML = DIALOG_ICONS[d.kind] || DIALOG_ICONS.info; // our own fixed markup
  $('dlg-message').textContent = d.message;
  $('dlg-detail').textContent = d.detail;
  $('dlg-check-row').hidden = !d.checkboxLabel;
  $('dlg-check-label').textContent = d.checkboxLabel;
  $('dlg-check').checked = d.checkboxChecked;
  const actions = $('dlg-actions');
  actions.textContent = '';
  // the default action sits on the right, like the platform's own dialogs
  const order = d.buttons.map((label, i) => ({ label, i })).sort((a, b) => (a.i === d.defaultId) - (b.i === d.defaultId));
  for (const { label, i } of order) {
    const b = el('button', i === d.defaultId ? 'primary' : '', label);
    b.dataset.index = i;
    b.addEventListener('click', () => answerOpenDialog(i));
    actions.append(b);
  }
  $('dialog').hidden = false;
  setOverlay();
  requestAnimationFrame(() => actions.querySelector('.primary')?.focus());
});
$('dialog').addEventListener('mousedown', (e) => {
  // a click outside the box doesn't dismiss it (it may be a question with consequences); nudge instead
  if (e.target === $('dialog')) {
    e.preventDefault();
    const box = $('dialog').firstElementChild;
    box.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.02)' }, { transform: 'scale(1)' }], { duration: 160 });
  }
});
document.addEventListener(
  'keydown',
  (e) => {
    if (!openDialog) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      answerOpenDialog(openDialog.cancelId);
    } else if (e.key === 'Enter' && !(document.activeElement && document.activeElement.closest('#dlg-actions'))) {
      e.preventDefault();
      e.stopImmediatePropagation();
      answerOpenDialog(openDialog.defaultId);
    } else if (e.key === 'Tab') {
      // keep focus inside the dialog
      const items = [...document.querySelectorAll('#dialog input:not([hidden]), #dlg-actions button')].filter((x) => x.offsetParent);
      const at = items.indexOf(document.activeElement);
      e.preventDefault();
      items[(at + (e.shiftKey ? -1 : 1) + items.length) % items.length]?.focus();
    }
  },
  true,
);

$('profile').addEventListener('click', () => api.profileMenu());

// ---- the bubble with a hovered link's address: drawn here, shown by main.js above the page (statusDrawn)

const statusCanvas = new OffscreenCanvas(8, 8);
let statusSeq = 0;
api.onStatusDraw(async ({ text, max, height, scale }) => {
  const mine = ++statusSeq;
  const x = statusCanvas.getContext('2d');
  const font = "12px 'Outfit', -apple-system, 'Segoe UI', sans-serif";
  x.font = font;
  let shown = text.length > 600 ? `${text.slice(0, 600)}…` : text;
  const room = max - 25;
  if (x.measureText(shown).width > room) {
    let [lo, hi] = [0, shown.length];
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (x.measureText(`${shown.slice(0, mid)}…`).width <= room) lo = mid;
      else hi = mid - 1;
    }
    shown = `${shown.slice(0, lo)}…`;
  }
  const width = Math.ceil(x.measureText(shown).width) + 25;
  statusCanvas.width = width * scale;
  statusCanvas.height = height * scale;
  x.scale(scale, scale);
  const css = getComputedStyle(document.body);
  x.beginPath();
  x.roundRect(0.5, 0.5, width - 1, height - 1, [0, 8, 0, 11]);
  x.fillStyle = css.getPropertyValue('--panel');
  x.fill();
  x.strokeStyle = css.getPropertyValue('--line-strong');
  x.stroke();
  x.font = font;
  x.fillStyle = css.getPropertyValue('--fg-dim');
  x.textBaseline = 'middle';
  x.fillText(shown, 12, height / 2 + 0.5);
  const png = new Uint8Array(await (await statusCanvas.convertToBlob()).arrayBuffer());
  if (mine === statusSeq) api.statusDrawn({ text, png, width, scale });
});
