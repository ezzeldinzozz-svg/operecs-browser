'use strict';

const CALL_CHECKS = [['call-mode', 'callMode'], ['call-float', 'callFloat'], ['call-quiet', 'callQuiet'], ['safe-sharing', 'safeSharing']];

const NAMES = {
  camera: 'Camera',
  microphone: 'Microphone',
  geolocation: 'Location',
  notifications: 'Notifications',
  'clipboard-read': 'Clipboard',
  midi: 'MIDI devices',
  midiSysex: 'MIDI full control',
  openExternal: 'Open apps',
  'automatic-downloads': 'Automatic downloads',
  autoplay: 'Autoplay',
};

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

const list = document.getElementById('list');
const adblock = document.getElementById('adblock');
const allowlist = document.getElementById('allowlist');
const engine = document.getElementById('engine');

// ---- Reusable pagination helper for settings lists

const listPageState = {};

function renderPaginatedList(container, items, pageSize, renderRow, emptyText, key = container.id) {
  container.textContent = '';
  if (!items || items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = emptyText;
    container.append(empty);
    return;
  }
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  let page = listPageState[key] || 1;
  if (page > totalPages) page = totalPages;
  if (page < 1) page = 1;
  listPageState[key] = page;

  const start = (page - 1) * pageSize;
  const slice = items.slice(start, start + pageSize);
  for (const item of slice) {
    container.append(renderRow(item));
  }

  if (totalPages > 1) {
    const pager = document.createElement('div');
    pager.className = 'list-pager';

    const prev = document.createElement('button');
    prev.type = 'button';
    prev.textContent = '← Previous';
    prev.disabled = page <= 1;
    prev.addEventListener('click', () => {
      listPageState[key] = page - 1;
      renderPaginatedList(container, items, pageSize, renderRow, emptyText, key);
    });

    const pagesWrap = document.createElement('div');
    pagesWrap.className = 'pager-pages';
    for (let p = 1; p <= totalPages; p++) {
      if (totalPages > 7 && p !== 1 && p !== totalPages && Math.abs(p - page) > 1) {
        if (p === 2 || p === totalPages - 1) {
          const dots = document.createElement('span');
          dots.className = 'pager-info';
          dots.textContent = '…';
          pagesWrap.append(dots);
        }
        continue;
      }
      const numBtn = document.createElement('button');
      numBtn.type = 'button';
      numBtn.className = 'pager-num' + (p === page ? ' active' : '');
      numBtn.textContent = String(p);
      numBtn.addEventListener('click', () => {
        listPageState[key] = p;
        renderPaginatedList(container, items, pageSize, renderRow, emptyText, key);
      });
      pagesWrap.append(numBtn);
    }

    const info = document.createElement('span');
    info.className = 'pager-info';
    info.textContent = `Page ${page} of ${totalPages} · ${items.length} items`;

    const next = document.createElement('button');
    next.type = 'button';
    next.textContent = 'Next →';
    next.disabled = page >= totalPages;
    next.addEventListener('click', () => {
      listPageState[key] = page + 1;
      renderPaginatedList(container, items, pageSize, renderRow, emptyText, key);
    });

    pager.append(prev, pagesWrap, info, next);
    container.append(pager);
  }
}

// ---- Category Tabs & Tab Footer Pagination

const TAB_ORDER = ['general', 'appearance', 'shortcuts', 'privacy', 'sites', 'profiles', 'sync', 'remote', 'system'];
const TAB_TITLES = {
  general: 'General & Search',
  appearance: 'Appearance & Toolbar',
  shortcuts: 'Keyboard Shortcuts',
  privacy: 'Privacy & Security',
  sites: 'Sites & Permissions',
  profiles: 'Profiles & Autofill',
  sync: 'Sync & Notes',
  remote: 'Phone remote',
  system: 'Apps, System & About',
};
let activeTabId = 'general';

function selectSettingsTab(tabId, { scrollTop = true } = {}) {
  if (!TAB_ORDER.includes(tabId)) tabId = 'general';
  if (typeof stopShortcutRecording === 'function') stopShortcutRecording();
  activeTabId = tabId;
  const searchInput = document.getElementById('settings-search');
  if (searchInput && searchInput.value.trim()) {
    searchInput.value = '';
    clearSearchFilter();
  }
  for (const btn of document.querySelectorAll('.settings-tab')) {
    const active = btn.dataset.tab === tabId;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  }
  for (const panel of document.querySelectorAll('.settings-panel')) {
    const active = panel.dataset.tab === tabId;
    panel.classList.toggle('active', active);
    panel.hidden = !active;
  }
  updateTabPager();
  if (scrollTop) window.scrollTo({ top: 0, behavior: 'smooth' });
}

function updateTabPager() {
  const idx = TAB_ORDER.indexOf(activeTabId);
  const prevBtn = document.getElementById('tab-prev');
  const nextBtn = document.getElementById('tab-next');
  const dotsBox = document.getElementById('tab-dots');
  if (!prevBtn || !nextBtn || !dotsBox) return;

  if (idx > 0) {
    prevBtn.disabled = false;
    prevBtn.textContent = `← ${TAB_TITLES[TAB_ORDER[idx - 1]]}`;
  } else {
    prevBtn.disabled = true;
    prevBtn.textContent = '← Previous';
  }
  if (idx < TAB_ORDER.length - 1) {
    nextBtn.disabled = false;
    nextBtn.textContent = `${TAB_TITLES[TAB_ORDER[idx + 1]]} →`;
  } else {
    nextBtn.disabled = true;
    nextBtn.textContent = 'Next →';
  }

  dotsBox.textContent = '';
  TAB_ORDER.forEach((id, i) => {
    const dot = document.createElement('button');
    dot.type = 'button';
    dot.className = 'tab-dot' + (id === activeTabId ? ' active' : '');
    dot.title = `${i + 1}. ${TAB_TITLES[id]}`;
    dot.setAttribute('aria-label', TAB_TITLES[id]);
    dot.textContent = String(i + 1);
    dot.addEventListener('click', () => selectSettingsTab(id));
    dotsBox.append(dot);
  });
}

for (const btn of document.querySelectorAll('.settings-tab')) {
  btn.addEventListener('click', () => selectSettingsTab(btn.dataset.tab));
}
document.getElementById('tab-prev').addEventListener('click', () => {
  const idx = TAB_ORDER.indexOf(activeTabId);
  if (idx > 0) selectSettingsTab(TAB_ORDER[idx - 1]);
});
document.getElementById('tab-next').addEventListener('click', () => {
  const idx = TAB_ORDER.indexOf(activeTabId);
  if (idx < TAB_ORDER.length - 1) selectSettingsTab(TAB_ORDER[idx + 1]);
});

// (here, not with the shortcuts code below: opening Settings at a section uses them right away)
let recordingShortcutId = null;
let recordingShortcutEl = null;

function handleHashNavigation() {
  const h = (location.hash || '').replace(/^#/, '');
  if (!h) return updateTabPager();
  if (h === 'clear') {
    selectSettingsTab('privacy', { scrollTop: false });
    setTimeout(() => document.getElementById('clear')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  } else if (h.startsWith('site=')) {
    selectSettingsTab('sites', { scrollTop: false });
    showSite(decodeURIComponent(h.slice(5)));
  } else if (h === 'profiles') {
    selectSettingsTab('profiles', { scrollTop: false });
  } else if (TAB_ORDER.includes(h)) {
    selectSettingsTab(h, { scrollTop: false });
  } else {
    const target = document.getElementById(h);
    const panel = target && target.closest('.settings-panel');
    if (panel && panel.dataset.tab) {
      selectSettingsTab(panel.dataset.tab, { scrollTop: false });
      setTimeout(() => target.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    }
  }
}
window.addEventListener('hashchange', handleHashNavigation);
handleHashNavigation();

// ---- Settings loading & rendering

let latestToolbarButtons = {};
let latestToolbarOrder = [];
let latestToolbarDefs = [];
let latestShortcutGroups = [];
let customShortcuts = {};

async function loadSettings() {
  const s = await browserAPI.getSettings();
  document.documentElement.dataset.accent = s.accentColor || 'violet';
  for (const r of document.querySelectorAll('input[name="startup"]')) r.checked = r.value === s.startupMode;
  document.getElementById('startup-pages-box').hidden = s.startupMode !== 'pages';
  document.getElementById('startup-pages').value = (s.startupPages || []).join('\n');
  document.getElementById('show-home').checked = !!(s.toolbarButtons ? s.toolbarButtons.home : s.showHomeButton);
  document.getElementById('show-bookmarks-bar').checked = s.showBookmarksBar !== false;
  document.getElementById('bookmarks-bar-hover').checked = !!s.bookmarksBarHover;
  document.getElementById('tint-bar').checked = s.tintBar !== false;
  document.getElementById('bookmarks-bar-hover-wrap').hidden = s.showBookmarksBar === false;
  document.getElementById('theme').value = s.theme || 'system';
  document.getElementById('force-dark').checked = !!s.forceDarkPages;
  document.getElementById('force-dark-restart').hidden = !!s.forceDarkPages === !!s.forceDarkNow;
  document.getElementById('density').value = s.compactMode ? 'all' : s.compactToolbar ? 'toolbar' : 'normal';
  document.getElementById('vertical-tabs').checked = !!s.verticalTabs;
  document.getElementById('vertical-tabs-collapsed').checked = !!s.verticalTabsCollapsed;
  document.getElementById('vertical-tabs-hover').checked = s.verticalTabsExpandOnHover !== false;
  document.getElementById('vertical-newtab-under').checked = s.verticalNewTabUnderTabs !== false;
  document.getElementById('reject-cookies').checked = s.rejectCookies !== false;
  document.getElementById('fingerprinting-protection').checked = s.fingerprintingProtection !== false;
  renderAccentSwatches(s.accentColor || 'violet');
  latestToolbarButtons = s.toolbarButtons || {};
  latestToolbarOrder = s.toolbarOrder || [];
  document.getElementById('tab-preview').checked = s.tabPreview !== false;
  document.getElementById('tab-preview-memory').checked = s.tabPreviewMemory !== false;
  document.getElementById('tab-preview-memory-row').hidden = s.tabPreview === false;
  latestToolbarDefs = s.toolbarButtonDefs || [];
  renderToolbarButtons(latestToolbarDefs, latestToolbarButtons);
  if (s.shortcutGroups) latestShortcutGroups = s.shortcutGroups;
  customShortcuts = { ...(s.shortcuts || {}) };
  renderShortcutsEditor();
  renderProtocolHandlers(s.protocolHandlers || {});
  renderInstalledApps(s.installedApps || []);
  document.getElementById('strip-tracking').checked = s.stripTracking !== false;
  document.getElementById('energy-saver').checked = s.energySaver !== false;
  document.getElementById('start-at-login').checked = !!s.startAtLogin;
  document.getElementById('run-in-background').checked = !!s.runInBackground;
  document.getElementById('run-in-background-row').hidden = !document.documentElement.dataset.platform; // a Mac app always stays open
  document.getElementById('history-keep').value = String(s.historyKeepDays || 0);
  document.getElementById('time-machine').checked = s.timeMachine !== false;
  document.getElementById('time-machine-days').value = String(s.timeMachineDays || 30);
  document.getElementById('time-machine-keep').hidden = s.timeMachine === false;
  for (const k of ['history', 'downloads', 'cookies', 'cache']) document.getElementById(`quit-${k}`).checked = !!(s.clearOnQuit && s.clearOnQuit[k]);
  const uiSelect = document.getElementById('ui-language');
  if (uiSelect.options.length === 1) for (const l of s.uiLanguages) uiSelect.append(new Option(l.name, l.id));
  uiSelect.value = s.uiLanguage || 'auto';
  document.getElementById('confirm-close').checked = s.confirmClose;
  document.getElementById('gpc').checked = s.gpc;
  document.getElementById('search-suggestions').checked = s.searchSuggestions;
  document.getElementById('https-only').checked = s.httpsOnly;
  document.getElementById('danger-warnings').checked = s.dangerWarnings !== false;
  document.getElementById('memory-saver').checked = s.memorySaver;
  document.getElementById('put-away-days').value = String(s.putAwayDays || 0);
  document.getElementById('memory-saver-minutes').value = String(s.memorySaverMinutes);
  document.getElementById('languages').value = s.languages.join(', ');
  document.getElementById('languages-hint').textContent = s.languages.length
    ? 'Sites can use these to pick a language. Leave empty to use your system languages.'
    : `Using your system languages: ${s.systemLanguages.join(', ')}. Type a list to change it.`;
  document.getElementById('spellcheck').checked = s.spellcheck;
  document.getElementById('autoplay').value = s.autoplay;
  const zoomSelect = document.getElementById('default-zoom');
  if (!zoomSelect.options.length) for (const z of [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200]) zoomSelect.append(new Option(`${z}%`, String(z)));
  zoomSelect.value = String(s.defaultZoom);
  document.getElementById('dns').value = s.dns;
  document.getElementById('proxy-mode').value = s.proxyMode || 'system';
  document.getElementById('proxy-server').value = s.proxyServer || '';
  document.getElementById('proxy-bypass').value = s.proxyBypass || '';
  document.getElementById('proxy-pac-url').value = s.proxyPac || '';
  document.getElementById('proxy-manual').hidden = s.proxyMode !== 'manual';
  document.getElementById('proxy-pac').hidden = s.proxyMode !== 'pac';
  document.getElementById('dns-custom').value = s.dnsCustom || '';
  document.getElementById('dns-custom').hidden = s.dns !== 'custom';
  document.getElementById('home-page').value = s.homePage || '';
  engine.textContent = '';
  for (const e of s.searchEngines) engine.append(new Option(e.name, e.id));
  engine.value = s.searchEngine;
  renderEngines(s.searchEngines);
  document.getElementById('tpc').checked = s.blockThirdPartyCookies;
  document.getElementById('tpc-restart').hidden = s.blockThirdPartyCookies === s.thirdPartyCookiesBlockedNow;
  document.getElementById('crash-reports-row').hidden = !s.crashReportsAvailable;
  document.getElementById('crash-reports').checked = !!s.crashReports;
  document.getElementById('crash-reports-restart').hidden = !s.crashReportsAvailable || !!s.crashReports === s.crashReportsNow;
  document.getElementById('download-dir').textContent = s.downloadDirShown;
  document.getElementById('ask-download').checked = s.askDownloadLocation;
  adblock.checked = s.adblock;
  showProtection(s.protectionLevel);
  document.getElementById('trim-referrer').checked = !!s.trimReferrer;
  document.getElementById('hide-local-address').checked = !!s.hideLocalAddress;
  document.getElementById('float-video').checked = s.floatVideo !== false;
  document.getElementById('shelf-on-drag').checked = s.shelfOnDrag !== false;
  for (const [id, key] of CALL_CHECKS) document.getElementById(id).checked = s[key] !== false;
  document.getElementById('passwords-card').hidden = !s.applePasswordsHere;
  document.getElementById('apple-passwords').checked = !!s.applePasswordsOn;
  document.getElementById('newtab-typing').value = s.newtabTyping === 'address' ? 'address' : 'page';
  document.getElementById('launcher').checked = s.launcher !== false;
  document.getElementById('draw-shots').checked = s.drawOnShots !== false;
  document.getElementById('one-sound').checked = s.oneSound !== false;
  document.getElementById('youtube-ads').checked = s.youtubeAds === true;
  document.getElementById('skip-sponsors').checked = s.skipSponsors === true;
  document.getElementById('hide-keys').textContent = /Mac/.test(navigator.platform) ? '⇧⌘H' : 'Ctrl+Shift+H';
  renderPaginatedList(
    document.getElementById('hidden-elements'),
    Object.entries(s.hiddenElements || {}).sort((a, b) => a[0].localeCompare(b[0])),
    8,
    ([site, rules]) => {
      const row = document.createElement('div');
      row.className = 'row';
      const main = document.createElement('div');
      main.className = 'main t';
      main.textContent = `${site} (${rules.length})`;
      const remove = document.createElement('button');
      remove.textContent = 'Show again';
      remove.addEventListener('click', async () => {
        await browserAPI.clearHiddenElements(site);
        loadSettings();
      });
      row.append(main, remove);
      return row;
    },
    'None.',
  );
  renderPaginatedList(
    allowlist,
    s.adblockAllowlist || [],
    8,
    (site) => {
      const row = document.createElement('div');
      row.className = 'row';
      const main = document.createElement('div');
      main.className = 'main t';
      main.textContent = site;
      const remove = document.createElement('button');
      remove.textContent = 'Turn blocking back on';
      remove.addEventListener('click', async () => {
        await browserAPI.removeAdblockException(site);
        loadSettings();
      });
      row.append(main, remove);
      return row;
    },
    'None.',
  );
}

function renderToolbarButtons(defs, state) {
  const grid = document.getElementById('toolbar-buttons-grid');
  if (!grid) return;
  grid.textContent = '';
  const order = latestToolbarOrder;
  const rank = (d) => (order.includes(d.id) ? order.indexOf(d.id) : 100 + defs.indexOf(d));
  const sorted = [...defs].sort((a, b) => rank(a) - rank(b));
  const move = async (id, before) => {
    const ids = sorted.map((d) => d.id).filter((x) => x !== id && x !== 'home');
    ids.splice(before === null ? ids.length : ids.indexOf(before), 0, id);
    latestToolbarOrder = ids;
    await browserAPI.setSetting('toolbarOrder', ids);
    renderToolbarButtons(latestToolbarDefs, latestToolbarButtons);
    const again = grid.querySelector(`[data-id="${id}"]`);
    if (again) again.focus();
  };
  // what the toolbar looks like with these buttons, in this order
  const preview = document.getElementById('toolbar-preview');
  const ico = (id) => `<svg viewBox="0 0 16 16" aria-hidden="true">${TOOLBAR_ICONS[id] || ''}</svg>`;
  const shown = sorted.filter((d) => state[d.id] && d.id !== 'home' && d.id !== 'later');
  preview.innerHTML = `<span class="tp-nav">${['back', 'forward', 'reload'].map(ico).join('')}${state.home ? ico('home') : ''}</span><span class="tp-address">Search or enter address${state.later ? `<i>${ico('later')}</i>` : ''}</span><span class="tp-buttons"></span>`;
  for (const d of shown) {
    const b = document.createElement('span');
    b.title = d.label;
    b.innerHTML = ico(d.id);
    preview.querySelector('.tp-buttons').append(b);
  }
  for (const d of sorted) {
    const isOn = !!state[d.id];
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'toolbar-btn-card' + (isOn ? ' on' : '');
    card.setAttribute('aria-pressed', String(isOn));

    const iconWrap = document.createElement('span');
    iconWrap.className = 'toolbar-btn-ico';
    iconWrap.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true">${TOOLBAR_ICONS[d.id] || ''}</svg>`;

    const meta = document.createElement('span');
    meta.className = 'toolbar-btn-meta';
    const title = document.createElement('span');
    title.className = 'toolbar-btn-name';
    title.textContent = d.label;
    const badge = document.createElement('span');
    badge.className = 'toolbar-btn-state';
    badge.textContent = isOn ? 'Shown in toolbar' : 'Hidden';
    meta.append(title, badge);

    card.append(iconWrap, meta);
    card.dataset.id = d.id;
    if (d.id !== 'home') {
      // the Home button sits at the start of the toolbar, the rest can be put in any order
      card.draggable = true;
      card.title = 'Click to show or hide. Drag (or Alt+arrow keys) to move.';
      card.addEventListener('dragstart', (e) => {
        e.dataTransfer.setData('text/x-operecs-button', d.id);
        card.classList.add('dragging');
      });
      card.addEventListener('dragend', () => card.classList.remove('dragging'));
      card.addEventListener('dragover', (e) => {
        if (!e.dataTransfer.types.includes('text/x-operecs-button')) return;
        e.preventDefault();
        card.classList.add('drop-before');
      });
      card.addEventListener('dragleave', () => card.classList.remove('drop-before'));
      card.addEventListener('drop', (e) => {
        e.preventDefault();
        const id = e.dataTransfer.getData('text/x-operecs-button');
        if (id && id !== d.id) move(id, d.id);
      });
      card.addEventListener('keydown', (e) => {
        if (!e.altKey || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
        e.preventDefault();
        const ids = sorted.map((x) => x.id).filter((x) => x !== 'home');
        const i = ids.indexOf(d.id) + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 2);
        if (i >= 0 && i <= ids.length) move(d.id, ids[i] === undefined ? null : ids[i]);
      });
    }
    card.addEventListener('click', async () => {
      const next = { ...latestToolbarButtons, [d.id]: !isOn };
      latestToolbarButtons = next;
      if (d.id === 'home') document.getElementById('show-home').checked = !!next.home;
      await browserAPI.setSetting('toolbarButtons', next);
      renderToolbarButtons(latestToolbarDefs, latestToolbarButtons);
    });
    grid.append(card);
  }
}

document.getElementById('toolbar-reset').addEventListener('click', async () => {
  const defaults = {};
  for (const d of latestToolbarDefs) defaults[d.id] = !!d.defaultOn;
  latestToolbarButtons = defaults;
  latestToolbarOrder = [];
  await browserAPI.setSetting('toolbarOrder', []);
  document.getElementById('show-home').checked = !!defaults.home;
  await browserAPI.setSetting('toolbarButtons', defaults);
  renderToolbarButtons(latestToolbarDefs, latestToolbarButtons);
});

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

function renderProtocolHandlers(handlers) {
  const box = document.getElementById('protocol-handlers');
  box.textContent = '';
  const entries = Object.entries(handlers);
  if (!entries.length) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = 'No protocol handlers registered.';
    box.append(empty);
    return;
  }
  for (const [scheme, h] of entries) {
    const row = document.createElement('div');
    row.className = 'row';
    const main = document.createElement('div');
    main.className = 'main';
    const t = document.createElement('div');
    t.className = 't';
    const code = document.createElement('code');
    code.textContent = `${scheme}:`;
    t.append(code, ` → ${h.site || h.url}`);
    main.append(t);
    const remove = document.createElement('button');
    remove.textContent = 'Remove';
    remove.addEventListener('click', async () => {
      renderProtocolHandlers(await browserAPI.removeProtocolHandler(scheme));
    });
    row.append(main, remove);
    box.append(row);
  }
}

function renderInstalledApps(apps) {
  const box = document.getElementById('installed-apps');
  renderPaginatedList(
    box,
    apps || [],
    6,
    (a) => {
      const row = document.createElement('div');
      row.className = 'row';
      const main = document.createElement('div');
      main.className = 'main';
      const t = document.createElement('div');
      t.className = 't';
      t.textContent = a.name || a.title || a.url;
      const u = document.createElement('div');
      u.className = 'u';
      u.textContent = a.url;
      main.append(t, u);
      if (/^data:image\//.test(a.icon || '')) {
        const img = document.createElement('img');
        img.className = 'site-icon';
        img.src = a.icon;
        img.alt = '';
        row.append(img);
      }
      const keep = document.createElement('label');
      keep.className = 'check';
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.checked = !!a.background;
      box.addEventListener('change', () => browserAPI.setAppBackground(a.id, box.checked));
      keep.append(box, ' Run in background');
      const open = document.createElement('button');
      open.textContent = 'Open';
      open.addEventListener('click', () => browserAPI.openInstalledApp(a.id));
      const remove = document.createElement('button');
      remove.textContent = 'Uninstall';
      remove.addEventListener('click', async () => {
        renderInstalledApps(await browserAPI.removeInstalledApp(a.id));
      });
      row.append(main, keep, open, remove);
      return row;
    },
    'No installed web apps.',
  );
}

adblock.addEventListener('change', () => browserAPI.setSetting('adblock', adblock.checked));
engine.addEventListener('change', () => browserAPI.setSetting('searchEngine', engine.value));
loadSettings();

let permissionNames = NAMES;

async function load() {
  const [sites, defaults] = await Promise.all([browserAPI.getPermissions(), browserAPI.getPermissionDefaults()]);
  permissionNames = { ...NAMES, ...defaults.names };

  // per-type defaults
  const grid = document.getElementById('perm-defaults');
  grid.textContent = '';
  for (const d of defaults.keys) {
    const label = document.createElement('label');
    label.textContent = d.name;
    const select = document.createElement('select');
    select.append(new Option('Ask', 'ask'), new Option('Block', 'block'));
    select.value = d.value;
    select.addEventListener('change', () => browserAPI.setPermissionDefault(d.key, select.value));
    label.append(select);
    grid.append(label);
  }
  const addKey = document.getElementById('perm-add-key');
  if (!addKey.options.length) for (const d of defaults.keys) addKey.append(new Option(d.name, d.key));

  // exceptions: one row per site, paginated
  const origins = Object.keys(sites).sort();
  renderPaginatedList(
    list,
    origins,
    6,
    (origin) => {
      const row = document.createElement('div');
      row.className = 'row perm-row';
      const main = document.createElement('div');
      main.className = 'main';
      const t = document.createElement('div');
      t.className = 't';
      t.textContent = origin;
      main.append(t);
      const perms = document.createElement('div');
      perms.className = 'perm-list';
      for (const [key, value] of Object.entries(sites[origin])) {
        const label = document.createElement('label');
        label.textContent = permissionNames[key] || key;
        const select = document.createElement('select');
        select.append(new Option('Allow', 'allow'), new Option('Block', 'block'), new Option('Ask (remove)', 'ask'));
        select.value = value;
        select.addEventListener('change', async () => {
          await browserAPI.setSitePermissionFromSettings(origin, key, select.value);
          load();
        });
        label.append(select);
        perms.append(label);
      }
      main.append(perms);

      const reset = document.createElement('button');
      reset.textContent = 'Remove all';
      reset.addEventListener('click', async () => {
        await browserAPI.resetPermissions(origin);
        load();
      });
      row.append(main, reset);
      return row;
    },
    'No exceptions yet.',
  );
}

document.getElementById('perm-add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const site = document.getElementById('perm-add-site');
  const ok = await browserAPI.setSitePermissionFromSettings(
    site.value.trim(),
    document.getElementById('perm-add-key').value,
    document.getElementById('perm-add-value').value,
  );
  if (ok) site.value = '';
  else site.setCustomValidity('Enter a site like example.com');
  site.reportValidity();
  setTimeout(() => site.setCustomValidity(''), 1500);
  load();
});

load();

// ---- About / updates

const aboutStatus = document.getElementById('about-status');
const aboutAction = document.getElementById('about-action');
let aboutState = null;

function when(ts) {
  if (!ts) return '';
  const mins = Math.round((Date.now() - ts) / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  return new Date(ts).toLocaleString();
}

function renderAbout({ version, update }) {
  aboutState = update;
  document.getElementById('about-version').textContent = `Version ${version}`;
  const checked = update.checkedAt ? ` · Last checked ${when(update.checkedAt)}` : '';
  const percent = update.progress >= 0 ? `${Math.floor(update.progress * 100)}%` : '';
  const text = {
    idle: 'Checks for updates automatically',
    checking: 'Checking for updates…',
    downloading: `Downloading version ${update.version}… ${percent}`,
    ready: `Version ${update.version} is ready. Restart to finish updating.`,
    none: `You're up to date${checked}`,
    error: `Couldn't check for updates: ${update.error || 'unknown error'}${checked}`,
    unsupported: update.error || "Automatic updates aren't available here.",
  }[update.status] || '';
  aboutStatus.textContent = text;
  aboutAction.hidden = update.status === 'unsupported';
  aboutAction.disabled = update.status === 'checking' || update.status === 'downloading';
  aboutAction.textContent = update.status === 'ready' ? 'Restart to update' : 'Check for updates';
  aboutAction.classList.toggle('primary', update.status === 'ready');
}

async function refreshAbout() {
  renderAbout(await browserAPI.getAbout());
}

aboutAction.addEventListener('click', async () => {
  if (aboutState && aboutState.status === 'ready') return browserAPI.installUpdateFromSettings();
  const pending = browserAPI.checkForUpdates();
  refreshAbout();
  await pending;
  refreshAbout();
});

refreshAbout();
setInterval(refreshAbout, 1000);

// ---- Clear browsing data

document.getElementById('clear-go').addEventListener('click', async () => {
  const done = document.getElementById('clear-done');
  const checked = (id) => document.getElementById(id).checked;
  done.textContent = 'Clearing…';
  await browserAPI.clearBrowsingData({
    range: document.getElementById('clear-range').value,
    history: checked('clear-history'),
    downloads: checked('clear-downloads'),
    cookies: checked('clear-cookies'),
    cache: checked('clear-cache'),
  });
  done.textContent = 'Done.';
});

// ---- Default browser

async function refreshDefault() {
  const { supported, isDefault } = await browserAPI.getDefaultBrowser();
  const status = document.getElementById('default-status');
  const btn = document.getElementById('default-set');
  status.textContent = !supported
    ? 'Only the installed app can be the default browser.'
    : isDefault
      ? 'Operecs is your default browser.'
      : 'Operecs is not your default browser.';
  btn.hidden = !supported || isDefault;
}

document.getElementById('default-set').addEventListener('click', async () => {
  await browserAPI.setDefaultBrowser();
  setTimeout(refreshDefault, 1500);
});
refreshDefault();
window.addEventListener('focus', refreshDefault);

// ---- Downloads

document.getElementById('download-dir-change').addEventListener('click', async () => {
  const dir = await browserAPI.chooseDownloadFolder();
  if (dir) document.getElementById('download-dir').textContent = dir;
});
document.getElementById('ask-download').addEventListener('change', (e) =>
  browserAPI.setSetting('askDownloadLocation', e.target.checked),
);

// ---- Protection slider: sets the switches below it together

const LEVELS = ['off', 'standard', 'strict'];
const LEVEL_NOTES = {
  off: 'Sites can track you and show ads. Warnings about dangerous sites stay on.',
  standard: 'Blocks ads, trackers, cookie banners and fingerprinting. Works with nearly every site.',
  strict: 'Standard, and other sites learn less: no page addresses when you follow a link, no network addresses, and a warning before any site without a secure connection. A few sites may not work right.',
  custom: 'Your own mix of the switches below. Move the slider to go back to a preset.',
};
const protection = document.getElementById('protection');
function showProtection(level) {
  if (level !== 'custom') protection.value = String(LEVELS.indexOf(level));
  protection.classList.toggle('custom', level === 'custom');
  protection.setAttribute('aria-valuetext', level === 'custom' ? 'Custom' : level[0].toUpperCase() + level.slice(1));
  document.getElementById('protection-note').textContent = LEVEL_NOTES[level];
}
const setProtection = async () => {
  await browserAPI.setProtection(LEVELS[Number(protection.value)]);
  loadSettings();
};
protection.addEventListener('change', setProtection);
// from "Custom", clicking the stop the handle is already on changes nothing by itself
protection.addEventListener('click', () => protection.classList.contains('custom') && setProtection());
// the switches move the slider
for (const id of ['adblock', 'reject-cookies', 'fingerprinting-protection', 'gpc', 'strip-tracking', 'https-only', 'trim-referrer', 'hide-local-address']) {
  document.getElementById(id).addEventListener('change', () => setTimeout(async () => showProtection((await browserAPI.getSettings()).protectionLevel))); // after the switch itself is saved
}
document.getElementById('trim-referrer').addEventListener('change', (e) => browserAPI.setSetting('trimReferrer', e.target.checked));
document.getElementById('hide-local-address').addEventListener('change', (e) => browserAPI.setSetting('hideLocalAddress', e.target.checked));
for (const [id, key] of CALL_CHECKS) document.getElementById(id).addEventListener('change', (e) => browserAPI.setSetting(key, e.target.checked));
document.getElementById('shelf-on-drag').addEventListener('change', (e) => browserAPI.setSetting('shelfOnDrag', e.target.checked));
document.getElementById('float-video').addEventListener('change', (e) => browserAPI.setSetting('floatVideo', e.target.checked));

// ---- Third-party cookies

document.getElementById('tpc').addEventListener('change', async (e) => {
  await browserAPI.setSetting('blockThirdPartyCookies', e.target.checked);
  loadSettings();
});
document.getElementById('tpc-restart-now').addEventListener('click', () => browserAPI.relaunch());

// ---- Crash reports (opt-in)

document.getElementById('crash-reports').addEventListener('change', async (e) => {
  await browserAPI.setSetting('crashReports', e.target.checked);
  loadSettings();
});
document.getElementById('crash-reports-restart-now').addEventListener('click', () => browserAPI.relaunch());

// ---- On startup / home

for (const r of document.querySelectorAll('input[name="startup"]')) {
  r.addEventListener('change', async () => {
    await browserAPI.setSetting('startup', r.value);
    loadSettings();
  });
}

async function saveStartupPages() {
  const urls = document
    .getElementById('startup-pages')
    .value.split('\n')
    .map((u) => u.trim())
    .filter(Boolean)
    .map((u) => (/^[a-z]+:\/\//i.test(u) ? u : `https://${u}`));
  await browserAPI.setSetting('startupPages', urls);
  document.getElementById('startup-pages-saved').textContent = 'Saved.';
}
document.getElementById('startup-pages').addEventListener('change', saveStartupPages);
document.getElementById('startup-use-current').addEventListener('click', async () => {
  document.getElementById('startup-pages').value = (await browserAPI.currentPagesForStartup()).join('\n');
  saveStartupPages();
});
document.getElementById('show-home').addEventListener('change', async (e) => {
  await browserAPI.setSetting('showHomeButton', e.target.checked);
  latestToolbarButtons = { ...latestToolbarButtons, home: e.target.checked };
  renderToolbarButtons(latestToolbarDefs, latestToolbarButtons);
});
document.getElementById('show-bookmarks-bar').addEventListener('change', (e) => {
  browserAPI.setSetting('showBookmarksBar', e.target.checked);
  document.getElementById('bookmarks-bar-hover-wrap').hidden = !e.target.checked;
});
document.getElementById('bookmarks-bar-hover').addEventListener('change', (e) =>
  browserAPI.setSetting('bookmarksBarHover', e.target.checked),
);
// (two switches underneath, where compact mode included the other, which then did nothing)
document.getElementById('density').addEventListener('change', async (e) => {
  await browserAPI.setSetting('compactMode', e.target.value === 'all');
  await browserAPI.setSetting('compactToolbar', e.target.value !== 'normal');
});
document.getElementById('tint-bar').addEventListener('change', (e) => browserAPI.setSetting('tintBar', e.target.checked));
document.getElementById('theme').addEventListener('change', (e) => browserAPI.setSetting('theme', e.target.value));
document.getElementById('force-dark').addEventListener('change', async (e) => {
  await browserAPI.setSetting('forceDarkPages', e.target.checked);
  const s = await browserAPI.getSettings();
  document.getElementById('force-dark-restart').hidden = !!s.forceDarkPages === !!s.forceDarkNow;
});
document.getElementById('force-dark-restart-now').addEventListener('click', () => browserAPI.relaunch());
document.getElementById('home-page').addEventListener('change', (e) => {
  let v = e.target.value.trim();
  if (v && !/^[a-z]+:\/\//i.test(v)) v = `https://${v}`;
  e.target.value = v;
  browserAPI.setSetting('homePage', v);
});
document.getElementById('confirm-close').addEventListener('change', (e) => browserAPI.setSetting('confirmClose', e.target.checked));

// ---- Privacy: GPC and secure DNS
document.getElementById('gpc').addEventListener('change', (e) => browserAPI.setSetting('gpc', e.target.checked));
document.getElementById('search-suggestions').addEventListener('change', (e) => browserAPI.setSetting('searchSuggestions', e.target.checked));
document.getElementById('dns').addEventListener('change', async (e) => {
  const custom = document.getElementById('dns-custom');
  custom.hidden = e.target.value !== 'custom';
  if (e.target.value !== 'custom' || /^https:\/\//i.test(custom.value)) await browserAPI.setSetting('dns', e.target.value);
  if (e.target.value === 'custom') custom.focus();
});
document.getElementById('dns-custom').addEventListener('change', async (e) => {
  const value = e.target.value.trim();
  if (!/^https:\/\/\S+$/i.test(value)) {
    e.target.setCustomValidity('Enter an https:// DNS-over-HTTPS address');
    e.target.reportValidity();
    return;
  }
  e.target.setCustomValidity('');
  await browserAPI.setSetting('dnsCustom', value);
  await browserAPI.setSetting('dns', 'custom');
});

// ---- Sites: autoplay and default zoom
document.getElementById('autoplay').addEventListener('change', (e) => browserAPI.setSetting('autoplay', e.target.value));
document.getElementById('default-zoom').addEventListener('change', (e) => browserAPI.setSetting('defaultZoom', Number(e.target.value)));

// ---- Reset
document.getElementById('reset-settings').addEventListener('click', async (e) => {
  if (e.target.dataset.confirm !== '1') {
    e.target.dataset.confirm = '1';
    e.target.textContent = 'Click again to reset every setting';
    return;
  }
  await browserAPI.resetSettings();
  location.reload();
});

// ---- Cross-tab Search Filtering
function clearSearchFilter() {
  document.getElementById('settings-search-empty').hidden = true;
  document.getElementById('settings-tab-pager').hidden = false;
  for (const card of document.querySelectorAll('.settings-card')) {
    card.classList.remove('filtered-out');
  }
  for (const panel of document.querySelectorAll('.settings-panel')) {
    const active = panel.dataset.tab === activeTabId;
    panel.classList.toggle('active', active);
    panel.hidden = !active;
  }
}

(() => {
  const cards = [...document.querySelectorAll('.settings-card')].filter((c) => c.id !== 'settings-search-empty');
  const cardText = (c) =>
    (c.textContent + ' ' + [...c.querySelectorAll('option, input')].map((el) => el.textContent || el.placeholder || '').join(' ')).toLowerCase();

  document.getElementById('settings-search').addEventListener('input', (e) => {
    const words = e.target.value.toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) {
      clearSearchFilter();
      return;
    }
    document.getElementById('settings-tab-pager').hidden = true;
    let totalShown = 0;
    for (const panel of document.querySelectorAll('.settings-panel')) {
      const panelCards = [...panel.querySelectorAll('.settings-card')];
      let panelMatches = 0;
      for (const card of panelCards) {
        const match = words.every((w) => cardText(card).includes(w));
        card.classList.toggle('filtered-out', !match);
        if (match) {
          panelMatches++;
          totalShown++;
        }
      }
      panel.hidden = panelMatches === 0;
    }
    document.getElementById('settings-search-empty').hidden = totalShown > 0;
  });
})();

// ---- HTTPS-Only, memory saver, languages
document.getElementById('https-only').addEventListener('change', (e) => browserAPI.setSetting('httpsOnly', e.target.checked));
document.getElementById('danger-warnings').addEventListener('change', (e) => browserAPI.setSetting('dangerWarnings', e.target.checked));
document.getElementById('memory-saver').addEventListener('change', (e) => browserAPI.setSetting('memorySaver', e.target.checked));
document.getElementById('put-away-days').addEventListener('change', (e) => browserAPI.setSetting('putAwayDays', Number(e.target.value)));
document.getElementById('memory-saver-minutes').addEventListener('change', (e) => browserAPI.setSetting('memorySaverMinutes', Number(e.target.value)));
document.getElementById('spellcheck').addEventListener('change', (e) => browserAPI.setSetting('spellcheck', e.target.checked));
document.getElementById('languages').addEventListener('change', async (e) => {
  const list = e.target.value.split(/[,\s]+/).map((l) => l.trim()).filter(Boolean);
  const valid = list.every((l) => /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(l));
  e.target.setCustomValidity(valid ? '' : 'Use language codes like en-US, fr or ar');
  e.target.reportValidity();
  if (valid) {
    await browserAPI.setSetting('languages', list);
    loadSettings();
  }
});

// ---- cookies and site data (paginated)
let siteData = null;
const siteDataBox = document.getElementById('sitedata');
const siteDataSearch = document.getElementById('sitedata-search');

function renderSiteData() {
  if (!siteData) {
    siteDataBox.textContent = '';
    return;
  }
  const q = siteDataSearch.value.trim().toLowerCase();
  const shown = siteData.filter((d) => !q || d.site.includes(q) || d.hosts.some((h) => h.includes(q)));
  document.getElementById('sitedata-all').hidden = siteData.length === 0;
  renderPaginatedList(
    siteDataBox,
    shown,
    10,
    (d) => {
      const row = document.createElement('div');
      row.className = 'row';
      const main = document.createElement('div');
      main.className = 'main t';
      main.textContent = d.site;
      const meta = document.createElement('span');
      meta.className = 'hint';
      meta.textContent = ` ${d.cookies} cookie${d.cookies === 1 ? '' : 's'}`;
      main.title = d.hosts.join('\n');
      main.append(meta);
      const remove = document.createElement('button');
      remove.textContent = 'Remove';
      remove.addEventListener('click', async () => {
        remove.disabled = true;
        await browserAPI.removeSiteData(d.site);
        siteData = siteData.filter((x) => x !== d);
        renderSiteData();
      });
      row.append(main, remove);
      return row;
    },
    siteData.length ? 'No matching sites.' : 'No sites have stored cookies.',
  );
}

async function loadSiteData() {
  siteData = await browserAPI.getSiteData();
  document.getElementById('sitedata-load').textContent = 'Refresh';
  listPageState.sitedata = 1;
  renderSiteData();
}
document.getElementById('sitedata-load').addEventListener('click', loadSiteData);
siteDataSearch.addEventListener('input', () => {
  listPageState.sitedata = 1;
  if (siteData) renderSiteData();
  else loadSiteData();
});
document.getElementById('sitedata-all').addEventListener('click', async () => {
  if (!confirm('Remove cookies and site data for every site? This signs you out of all sites.')) return;
  await browserAPI.removeAllSiteData();
  loadSiteData();
});

// ---- search engines and keywords (paginated)
function renderEngines(engines) {
  const box = document.getElementById('engines');
  renderPaginatedList(
    box,
    engines || [],
    6,
    (e) => {
      const row = document.createElement('div');
      row.className = 'row';
      const main = document.createElement('div');
      main.className = 'main t';
      main.textContent = e.name;
      const kw = document.createElement('code');
      kw.textContent = e.keyword;
      kw.style.marginLeft = '8px';
      main.append(kw);
      main.title = e.url;
      row.append(main);
      if (e.custom) {
        const remove = document.createElement('button');
        remove.textContent = 'Remove';
        remove.addEventListener('click', async () => {
          await browserAPI.removeSearchEngine(e.keyword);
          loadSettings();
        });
        row.append(remove);
      }
      return row;
    },
    'No search engines configured.',
  );
}

document.getElementById('engine-add').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const name = document.getElementById('engine-name').value.trim();
  const keyword = document.getElementById('engine-keyword').value.trim();
  const url = document.getElementById('engine-url').value.trim();
  const result = await browserAPI.addSearchEngine(name, keyword, url);
  const error = document.getElementById('engine-error');
  error.hidden = result === 'ok';
  error.textContent = {
    invalid: 'Fill in a name, a keyword without spaces, and an http(s) address containing %s where the search words go.',
    'keyword-taken': `Another search engine already uses the keyword "${keyword}".`,
    'too-many': 'You can add up to 30 search engines.',
  }[result] || '';
  if (result === 'ok') {
    for (const id of ['engine-name', 'engine-keyword', 'engine-url']) document.getElementById(id).value = '';
    loadSettings();
  }
});

// ---- custom spellcheck dictionary (paginated)
async function loadDictionary() {
  const box = document.getElementById('dictionary');
  const words = await browserAPI.getDictionaryWords();
  renderPaginatedList(
    box,
    words || [],
    8,
    (word) => {
      const row = document.createElement('div');
      row.className = 'row';
      const main = document.createElement('div');
      main.className = 'main t';
      main.textContent = word;
      const remove = document.createElement('button');
      remove.textContent = 'Remove';
      remove.addEventListener('click', async () => {
        await browserAPI.removeDictionaryWord(word);
        loadDictionary();
      });
      row.append(main, remove);
      return row;
    },
    'No words added yet.',
  );
}
loadDictionary();

// ---- proxy
const proxySaved = () => {
  const note = document.getElementById('proxy-saved');
  note.hidden = false;
  setTimeout(() => (note.hidden = true), 2500);
};
document.getElementById('proxy-mode').addEventListener('change', async (e) => {
  const mode = e.target.value;
  document.getElementById('proxy-manual').hidden = mode !== 'manual';
  document.getElementById('proxy-pac').hidden = mode !== 'pac';
  if (mode === 'system' || mode === 'direct') {
    await browserAPI.setSetting('proxyMode', mode);
    proxySaved();
  }
});
document.getElementById('proxy-manual').addEventListener('submit', async (e) => {
  e.preventDefault();
  await browserAPI.setSetting('proxyServer', document.getElementById('proxy-server').value.trim());
  await browserAPI.setSetting('proxyBypass', document.getElementById('proxy-bypass').value.trim());
  await browserAPI.setSetting('proxyMode', 'manual');
  proxySaved();
});
document.getElementById('proxy-pac').addEventListener('submit', async (e) => {
  e.preventDefault();
  await browserAPI.setSetting('proxyPac', document.getElementById('proxy-pac-url').value.trim());
  await browserAPI.setSetting('proxyMode', 'pac');
  proxySaved();
});

document.getElementById('import-browser').addEventListener('click', () => {
  location.href = 'browser://import/';
});
document.getElementById('export-all').addEventListener('click', async () => {
  const dir = await browserAPI.exportAllData();
  document.getElementById('export-result').textContent = dir ? `Saved to ${dir}` : '';
});

document.getElementById('restore-data').addEventListener('click', async () => {
  const r = await browserAPI.restoreData();
  if (!r) return;
  if (!r.error) await loadSettings();
  const n = (count, one, many) => `${count.toLocaleString()} ${count === 1 ? one : many}`;
  document.getElementById('export-result').textContent = r.error || `Restored. Added ${n(r.history, 'visit', 'visits')}, ${n(r.bookmarks, 'bookmark', 'bookmarks')} and ${n(r.made, 'other thing', 'other things')} you made.`;
});

// ---- interface language (applies after a restart)
document.getElementById('ui-language').addEventListener('change', async (e) => {
  await browserAPI.setSetting('uiLanguage', e.target.value);
  document.getElementById('ui-language-restart').hidden = false;
});
document.getElementById('ui-language-restart-now').addEventListener('click', () => browserAPI.relaunch());

// ---- history retention and clear on quit
document.getElementById('history-keep').addEventListener('change', (e) => browserAPI.setSetting('historyKeepDays', Number(e.target.value)));
document.getElementById('time-machine').addEventListener('change', (e) => {
  browserAPI.setSetting('timeMachine', e.target.checked);
  document.getElementById('time-machine-keep').hidden = !e.target.checked;
});
document.getElementById('time-machine-days').addEventListener('change', (e) => browserAPI.setSetting('timeMachineDays', Number(e.target.value)));
for (const k of ['history', 'downloads', 'cookies', 'cache']) {
  document.getElementById(`quit-${k}`).addEventListener('change', () => {
    const value = {};
    for (const x of ['history', 'downloads', 'cookies', 'cache']) value[x] = document.getElementById(`quit-${x}`).checked;
    browserAPI.setSetting('clearOnQuit', value);
  });
}

// ---- addresses (autofill, paginated)
const ADDRESS_KEYS = ['name', 'organization', 'street', 'street2', 'city', 'region', 'postal', 'country', 'email', 'phone'];
let editingAddress = null;
function renderAddresses(addrList) {
  const box = document.getElementById('addresses');
  renderPaginatedList(
    box,
    addrList || [],
    6,
    (a) => {
      const row = document.createElement('div');
      row.className = 'row';
      const main = document.createElement('div');
      main.className = 'main';
      const t = document.createElement('div');
      t.className = 't';
      t.textContent = a.name;
      const u = document.createElement('div');
      u.className = 'u';
      u.textContent = [a.street, a.city, a.country, a.email, a.phone].filter(Boolean).join(' · ');
      main.append(t, u);
      const edit = document.createElement('button');
      edit.textContent = 'Edit';
      edit.addEventListener('click', () => openAddressForm(a));
      const remove = document.createElement('button');
      remove.textContent = 'Remove';
      remove.addEventListener('click', async () => renderAddresses(await browserAPI.removeAddress(a.id)));
      row.append(main, edit, remove);
      return row;
    },
    'No saved addresses.',
  );
}
function openAddressForm(a) {
  editingAddress = a ? a.id : null;
  for (const k of ADDRESS_KEYS) document.getElementById(`addr-${k}`).value = (a && a[k]) || '';
  document.getElementById('address-form').hidden = false;
  document.getElementById('addr-name').focus();
}
document.getElementById('address-add').addEventListener('click', () => openAddressForm(null));
document.getElementById('address-cancel').addEventListener('click', () => (document.getElementById('address-form').hidden = true));
document.getElementById('address-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const a = { id: editingAddress };
  for (const k of ADDRESS_KEYS) a[k] = document.getElementById(`addr-${k}`).value;
  if (!a.name.trim()) return document.getElementById('addr-name').focus();
  renderAddresses(await browserAPI.saveAddress(a));
  e.target.hidden = true;
});
browserAPI.getAddresses().then(renderAddresses);

// ---- profiles
function renderProfiles({ list: profList, current, colors }) {
  const box = document.getElementById('profile-list');
  box.textContent = '';
  for (const p of profList) {
    const row = document.createElement('div');
    row.className = 'row profile-row';
    const dot = document.createElement('button');
    dot.className = 'profile-dot';
    dot.style.background = p.color;
    dot.title = 'Change color';
    dot.setAttribute('aria-label', `Change color of ${p.name}`);
    dot.addEventListener('click', async () => {
      const next = colors[(colors.indexOf(p.color) + 1) % colors.length];
      renderProfiles(await browserAPI.updateProfile(p.id, { color: next }));
    });
    const name = document.createElement('input');
    name.value = p.name;
    name.setAttribute('aria-label', 'Profile name');
    name.className = 'profile-name';
    name.addEventListener('change', async () => renderProfiles(await browserAPI.updateProfile(p.id, { name: name.value })));
    const main = document.createElement('div');
    main.className = 'main';
    main.append(name);
    row.append(dot, main);
    if (p.id === current) {
      const here = document.createElement('span');
      here.className = 'hint';
      here.textContent = 'This window';
      row.append(here);
    } else {
      const open = document.createElement('button');
      open.textContent = 'Open';
      open.addEventListener('click', () => browserAPI.openProfile(p.id));
      row.append(open);
    }
    if (p.id !== 'main' && p.id !== current) {
      const remove = document.createElement('button');
      remove.textContent = 'Delete';
      remove.addEventListener('click', async () => renderProfiles(await browserAPI.removeProfile(p.id)));
      row.append(remove);
    }
    box.append(row);
  }
}
document.getElementById('profile-add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('profile-name');
  if (!input.value.trim()) return input.focus();
  renderProfiles(await browserAPI.addProfile(input.value));
  input.value = '';
});
browserAPI.getProfiles().then(renderProfiles);

// ---- accounts: tabs with their own sign-ins
function renderAccounts({ list: accountList, colors }) {
  const box = document.getElementById('account-list');
  box.textContent = '';
  for (const a of accountList) {
    const row = document.createElement('div');
    row.className = 'row profile-row';
    const dot = document.createElement('button');
    dot.className = 'profile-dot';
    dot.style.background = a.color;
    dot.title = 'Change color';
    dot.setAttribute('aria-label', `Change color of ${a.name}`);
    dot.addEventListener('click', async () => renderAccounts(await browserAPI.updateAccount(a.id, { color: colors[(colors.indexOf(a.color) + 1) % colors.length] })));
    const name = document.createElement('input');
    name.value = a.name;
    name.setAttribute('aria-label', 'Account name');
    name.className = 'profile-name';
    name.addEventListener('change', async () => renderAccounts(await browserAPI.updateAccount(a.id, { name: name.value })));
    const main = document.createElement('div');
    main.className = 'main';
    main.append(name);
    const remove = document.createElement('button');
    remove.textContent = 'Delete';
    remove.addEventListener('click', async () => renderAccounts(await browserAPI.removeAccount(a.id)));
    row.append(dot, main, remove);
    box.append(row);
  }
}
document.getElementById('account-add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('account-name');
  if (!input.value.trim()) return input.focus();
  renderAccounts(await browserAPI.addAccount(input.value));
  input.value = '';
});
browserAPI.getAccounts().then(renderAccounts);

// ---- link rules: sites that open in a workspace or account (lib/linkrules.js)
const ruleOptions = (select, value, options) => {
  select.replaceChildren(...options.map(([v, label]) => new Option(label, v)));
  select.value = value || '';
};
async function renderLinkRules() {
  const { rules, spaces, accounts, usual } = await browserAPI.linkRules();
  const spaceOptions = [['', 'Any workspace'], ...spaces.map((s) => [s, s])];
  const accountOptions = [['', 'Any sign-ins'], [usual, 'Usual sign-ins'], ...accounts.map((a) => [a.id, a.name])];
  const save = async (next) => {
    await browserAPI.setSetting('linkRules', next);
    renderLinkRules();
  };
  const picker = (rule, key, options, label) => {
    const select = document.createElement('select');
    select.setAttribute('aria-label', `${label} for ${rule.site}`);
    ruleOptions(select, rule[key], options);
    select.addEventListener('change', () => {
      const changed = { ...rule, [key]: select.value || null };
      save(rules.map((r) => (r === rule ? changed : r)).filter((r) => r.space || r.account));
    });
    return select;
  };
  document.getElementById('link-rule-list').replaceChildren(
    ...[...rules].sort((a, b) => a.site.localeCompare(b.site)).map((rule) => {
      const row = document.createElement('div');
      row.className = 'row link-rule';
      const main = document.createElement('div');
      main.className = 'main';
      main.textContent = rule.site;
      const remove = document.createElement('button');
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', `Remove the rule for ${rule.site}`);
      remove.addEventListener('click', () => save(rules.filter((r) => r !== rule)));
      row.append(main, picker(rule, 'space', spaceOptions, 'Workspace'));
      if (accounts.length || rule.account) row.append(picker(rule, 'account', accountOptions, 'Account'));
      row.append(remove);
      return row;
    }),
  );
  const space = document.getElementById('link-rule-space');
  const account = document.getElementById('link-rule-account');
  ruleOptions(space, space.value, spaceOptions);
  ruleOptions(account, account.value, accountOptions);
  account.hidden = !accounts.length;
}
document.getElementById('link-rule-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('link-rule-site');
  const space = document.getElementById('link-rule-space');
  const account = document.getElementById('link-rule-account');
  let site = '';
  try {
    site = new URL(/^\w+:\/\//.test(input.value.trim()) ? input.value.trim() : `https://${input.value.trim()}`).hostname.replace(/^(\*\.|%2a\.)?(www\.)?/i, '');
  } catch {
    // said below
  }
  input.setCustomValidity(site.includes('.') || site === 'localhost' ? '' : 'Type a site’s address, like figma.com.');
  if (!input.reportValidity()) return;
  space.setCustomValidity(space.value || account.value ? '' : 'Choose where it should open.');
  if (!space.reportValidity()) return;
  const { rules } = await browserAPI.linkRules();
  await browserAPI.setSetting('linkRules', [...rules.filter((r) => r.site !== site), { site, space: space.value || null, account: account.value || null }]);
  input.value = space.value = account.value = '';
  await renderLinkRules();
  input.focus();
});
document.getElementById('link-rule-form').addEventListener('input', (e) => {
  for (const f of e.currentTarget.querySelectorAll('input, select')) f.setCustomValidity('');
});
renderLinkRules();
window.addEventListener('focus', () => !document.activeElement?.closest('#link-rule-list, #link-rule-form') && renderLinkRules()); // (a tab's menu can add one)

document.getElementById('strip-tracking').addEventListener('change', (e) => browserAPI.setSetting('stripTracking', e.target.checked));
document.getElementById('energy-saver').addEventListener('change', (e) => browserAPI.setSetting('energySaver', e.target.checked));
document.getElementById('start-at-login').addEventListener('change', (e) => browserAPI.setSetting('startAtLogin', e.target.checked));
document.getElementById('run-in-background').addEventListener('change', (e) => browserAPI.setSetting('runInBackground', e.target.checked));
document.getElementById('vertical-tabs').addEventListener('change', (e) => browserAPI.setSetting('verticalTabs', e.target.checked));
document.getElementById('vertical-tabs-collapsed').addEventListener('change', (e) => browserAPI.setSetting('verticalTabsCollapsed', e.target.checked));
document.getElementById('vertical-tabs-hover').addEventListener('change', (e) => browserAPI.setSetting('verticalTabsExpandOnHover', e.target.checked));
document.getElementById('vertical-newtab-under').addEventListener('change', (e) => browserAPI.setSetting('verticalNewTabUnderTabs', e.target.checked));
document.getElementById('reject-cookies').addEventListener('change', (e) => browserAPI.setSetting('rejectCookies', e.target.checked));
document.getElementById('fingerprinting-protection').addEventListener('change', (e) => browserAPI.setSetting('fingerprintingProtection', e.target.checked));

// ---- Keyboard Shortcuts (Phi-style full customizer)

const CODE_TO_SHORTCUT_KEY = {
  BracketLeft: '[',
  BracketRight: ']',
  Backslash: '\\',
  Semicolon: ';',
  Quote: "'",
  Comma: ',',
  Period: '.',
  Slash: '/',
  Backquote: '`',
  Minus: '-',
  Equal: '=',
  Space: 'Space',
  Tab: 'Tab',
  Backspace: 'Backspace',
  Delete: 'Delete',
  Enter: 'Enter',
  Escape: 'Esc',
  ArrowUp: 'Up',
  ArrowDown: 'Down',
  ArrowLeft: 'Left',
  ArrowRight: 'Right',
  Home: 'Home',
  End: 'End',
  PageUp: 'PageUp',
  PageDown: 'PageDown',
};

const KEY_SYMBOL_MAP = {
  LEFT: '←',
  RIGHT: '→',
  UP: '↑',
  DOWN: '↓',
  BACKSPACE: '⌫',
  DELETE: '⌦',
  TAB: '⇥',
  ENTER: '↩',
  RETURN: '↩',
  ESC: '⎋',
  ESCAPE: '⎋',
  SPACE: 'Space',
  PLUS: '+',
};

function normalizeShortcutAcc(acc) {
  if (!acc || typeof acc !== 'string') return '';
  const parts = acc.split('+').map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return '';
  let cmd = false;
  let ctrl = false;
  let alt = false;
  let shift = false;
  let key = '';
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i].toLowerCase();
    if (p === 'cmdorctrl' || p === 'commandorcontrol' || p === 'cmd' || p === 'command' || p === 'meta' || p === 'super') {
      cmd = true;
    } else if (p === 'ctrl' || p === 'control') {
      ctrl = true;
    } else if (p === 'alt' || p === 'option') {
      alt = true;
    } else if (p === 'shift') {
      shift = true;
    } else {
      key = parts[i];
    }
  }
  if (!key) return '';
  const ku = key.toUpperCase();
  if (ku === 'ARROWLEFT') key = 'Left';
  else if (ku === 'ARROWRIGHT') key = 'Right';
  else if (ku === 'ARROWUP') key = 'Up';
  else if (ku === 'ARROWDOWN') key = 'Down';
  else if (ku === 'ESCAPE') key = 'Esc';
  else if (ku === 'RETURN') key = 'Enter';
  else if (ku === 'SPACEBAR' || key === ' ') key = 'Space';
  else if (ku === 'PLUS') key = '=';
  else if (key.length === 1) key = key.toUpperCase();
  const out = [];
  if (cmd) out.push('Cmd');
  if (ctrl) out.push('Ctrl');
  if (alt) out.push('Alt');
  if (shift) out.push('Shift');
  out.push(key);
  return out.join('+');
}

function formatShortcutBadge(acc) {
  const norm = normalizeShortcutAcc(acc);
  if (!norm) return '';
  const parts = norm.split('+');
  const key = parts[parts.length - 1];
  const mods = new Set(parts.slice(0, -1));
  let out = '';
  if (mods.has('Ctrl')) out += '⌃';
  if (mods.has('Alt')) out += '⌥';
  if (mods.has('Shift')) out += '⇧';
  if (mods.has('Cmd')) out += '⌘';
  const keySym = KEY_SYMBOL_MAP[key.toUpperCase()] || key;
  return browserAPI.keys(out + keySym);
}

function eventToShortcutAccelerator(e) {
  if (['Meta', 'Control', 'Alt', 'Shift', 'CapsLock'].includes(e.key)) return null;
  const parts = [];
  if (e.metaKey) parts.push('CmdOrCtrl');
  if (e.ctrlKey) parts.push('Ctrl');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');

  let key = '';
  const code = e.code || '';
  if (/^Key[A-Z]$/.test(code)) {
    key = code.slice(3);
  } else if (/^Digit[0-9]$/.test(code)) {
    key = code.slice(5);
  } else if (/^F([1-9]|1\d|2[0-4])$/.test(code)) {
    key = code;
  } else if (CODE_TO_SHORTCUT_KEY[code]) {
    key = CODE_TO_SHORTCUT_KEY[code];
  } else if (e.key && e.key.length === 1) {
    key = e.key.toUpperCase();
  } else if (e.key) {
    key = e.key;
  }
  if (!key) return null;
  if (!parts.length && !/^F([1-9]|1\d|2[0-4])$/.test(key)) return null;
  parts.push(key);
  return parts.join('+');
}


function stopShortcutRecording() {
  if (!recordingShortcutId && !recordingShortcutEl) return;
  recordingShortcutId = null;
  if (recordingShortcutEl) {
    recordingShortcutEl.classList.remove('recording');
    recordingShortcutEl = null;
  }
  if (window.browserAPI && browserAPI.setShortcutRecording) {
    browserAPI.setShortcutRecording(false);
  }
}

function startShortcutRecording(el, id) {
  if (recordingShortcutId === id) {
    stopShortcutRecording();
    renderShortcutsEditor();
    return;
  }
  stopShortcutRecording();
  recordingShortcutId = id;
  recordingShortcutEl = el;
  el.classList.add('recording');
  el.classList.remove('unassigned');
  el.textContent = 'Press shortcut…';
  if (window.browserAPI && browserAPI.setShortcutRecording) {
    browserAPI.setShortcutRecording(true);
  }
}

function getEffectiveShortcut(item) {
  if (Object.prototype.hasOwnProperty.call(customShortcuts, item.id)) {
    return customShortcuts[item.id] || '';
  }
  return item.defaultKey || '';
}

function renderShortcutsEditor() {
  const container = document.getElementById('shortcuts-list');
  const restoreAllBtn = document.getElementById('shortcuts-restore-all');
  const searchInput = document.getElementById('shortcuts-search');
  if (!container) return;

  const hasOverrides = Object.keys(customShortcuts).length > 0;
  if (restoreAllBtn) restoreAllBtn.hidden = !hasOverrides;

  // Build conflict map across all effective shortcuts
  const byNormKey = new Map();
  for (const group of latestShortcutGroups) {
    for (const item of group.items || []) {
      if (item.fixed) continue;
      const eff = getEffectiveShortcut(item);
      const norm = normalizeShortcutAcc(eff);
      if (!norm) continue;
      if (!byNormKey.has(norm)) byNormKey.set(norm, []);
      byNormKey.get(norm).push(item);
    }
  }

  const query = (searchInput ? searchInput.value : '').trim().toLowerCase();
  container.textContent = '';
  let visibleCount = 0;

  for (const group of latestShortcutGroups) {
    const matchingItems = (group.items || []).filter((item) => {
      if (!query) return true;
      const eff = item.fixed ? item.displayKey : getEffectiveShortcut(item);
      const badge = item.fixed ? item.displayKey : formatShortcutBadge(eff);
      const haystack = `${group.title} ${item.label} ${badge} ${eff}`.toLowerCase();
      return query.split(/\s+/).every((w) => haystack.includes(w));
    });
    if (!matchingItems.length) continue;
    visibleCount += matchingItems.length;

    const card = document.createElement('div');
    card.className = 'settings-card shortcuts-group-card';

    const h2 = document.createElement('h2');
    h2.textContent = group.title;
    card.append(h2);

    const rowsWrap = document.createElement('div');
    rowsWrap.className = 'shortcuts-rows';

    for (const item of matchingItems) {
      const row = document.createElement('div');
      row.className = 'row shortcut-row';

      const main = document.createElement('div');
      main.className = 'main shortcut-main';

      const title = document.createElement('div');
      title.className = 't';
      title.textContent = item.label;
      main.append(title);

      const actions = document.createElement('div');
      actions.className = 'shortcut-actions';

      if (item.fixed) {
        const kbd = document.createElement('kbd');
        kbd.className = 'shortcut-kbd fixed';
        kbd.textContent = item.displayKey;
        kbd.title = 'Built-in system shortcut';
        actions.append(kbd);
      } else {
        const isOverridden = Object.prototype.hasOwnProperty.call(customShortcuts, item.id);
        const eff = getEffectiveShortcut(item);
        const norm = normalizeShortcutAcc(eff);
        const conflicts = norm ? (byNormKey.get(norm) || []).filter((other) => other.id !== item.id) : [];

        if (conflicts.length > 0) {
          const conflictNote = document.createElement('div');
          conflictNote.className = 'shortcut-conflict';
          conflictNote.textContent = `Conflicts with: ${conflicts.map((c) => c.label).join(', ')}`;
          main.append(conflictNote);
        }

        if (isOverridden) {
          const restoreBtn = document.createElement('button');
          restoreBtn.type = 'button';
          restoreBtn.className = 'shortcut-restore';
          restoreBtn.textContent = 'Restore';
          restoreBtn.title = `Restore default (${formatShortcutBadge(item.defaultKey) || 'None'})`;
          restoreBtn.addEventListener('click', async () => {
            stopShortcutRecording();
            delete customShortcuts[item.id];
            await browserAPI.setSetting('shortcuts', customShortcuts);
            renderShortcutsEditor();
          });
          actions.append(restoreBtn);
        }

        const kbd = document.createElement('kbd');
        kbd.className = 'editable shortcut-kbd';
        if (!eff) {
          kbd.classList.add('unassigned');
          kbd.textContent = 'Add New';
        } else {
          kbd.textContent = formatShortcutBadge(eff);
        }
        if (conflicts.length > 0) {
          kbd.classList.add('conflict');
        }
        if (recordingShortcutId === item.id) {
          kbd.classList.add('recording');
          kbd.classList.remove('unassigned');
          kbd.textContent = 'Press shortcut…';
          recordingShortcutEl = kbd;
        }
        kbd.tabIndex = 0;
        kbd.setAttribute('role', 'button');
        kbd.setAttribute('aria-label', `${item.label} shortcut: ${kbd.textContent}. Click to record new shortcut.`);
        kbd.title = 'Click to record a new shortcut (⌫ to disable, Esc to cancel)';
        kbd.addEventListener('click', (e) => {
          e.stopPropagation();
          startShortcutRecording(kbd, item.id);
        });
        kbd.addEventListener('keydown', (e) => {
          if (!recordingShortcutId && (e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault();
            e.stopPropagation();
            startShortcutRecording(kbd, item.id);
          }
        });
        actions.append(kbd);
      }

      row.append(main, actions);
      rowsWrap.append(row);
    }

    card.append(rowsWrap);
    container.append(card);
  }

  if (visibleCount === 0) {
    const empty = document.createElement('div');
    empty.className = 'settings-card empty';
    empty.textContent = 'No keyboard shortcuts match your search.';
    container.append(empty);
  }
}

document.getElementById('shortcuts-search')?.addEventListener('input', () => {
  stopShortcutRecording();
  renderShortcutsEditor();
});

document.getElementById('shortcuts-restore-all')?.addEventListener('click', async () => {
  stopShortcutRecording();
  customShortcuts = {};
  await browserAPI.setSetting('shortcuts', {});
  renderShortcutsEditor();
});

window.addEventListener(
  'keydown',
  async (e) => {
    if (!recordingShortcutId) return;
    e.preventDefault();
    e.stopPropagation();

    if (e.key === 'Escape') {
      stopShortcutRecording();
      renderShortcutsEditor();
      return;
    }

    if ((e.key === 'Backspace' || e.key === 'Delete') && !e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey) {
      const id = recordingShortcutId;
      stopShortcutRecording();
      customShortcuts[id] = '';
      await browserAPI.setSetting('shortcuts', customShortcuts);
      renderShortcutsEditor();
      return;
    }

    const acc = eventToShortcutAccelerator(e);
    if (!acc) return;
    const id = recordingShortcutId;
    stopShortcutRecording();
    const groupItem = latestShortcutGroups.flatMap((g) => g.items || []).find((i) => i.id === id);
    if (groupItem && normalizeShortcutAcc(acc) === normalizeShortcutAcc(groupItem.defaultKey)) {
      delete customShortcuts[id];
    } else {
      customShortcuts[id] = acc;
    }
    await browserAPI.setSetting('shortcuts', customShortcuts);
    renderShortcutsEditor();
  },
  true,
);

window.addEventListener('mousedown', (e) => {
  if (!recordingShortcutId) return;
  if (recordingShortcutEl && recordingShortcutEl.contains(e.target)) return;
  stopShortcutRecording();
  renderShortcutsEditor();
});

window.addEventListener('blur', () => {
  if (recordingShortcutId) {
    stopShortcutRecording();
    renderShortcutsEditor();
  }
});

window.addEventListener('focus', () => {
  if (!recordingShortcutId) loadSettings();
});



// ---- Sync (sync.js): set up a chain, join one, choose what syncs, see devices

const syncEl = (id) => document.getElementById(id);
const ago = (t) => {
  if (!t) return 'never';
  const s = Math.round((Date.now() - t) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return new Date(t).toLocaleDateString();
};

async function loadSync() {
  const st = await browserAPI.syncStatus();
  syncEl('sync-off').hidden = st.on;
  syncEl('sync-on').hidden = !st.on;
  if (!st.on) {
    if (st.lastError && syncEl('sync-error').hidden) syncError(st.lastError);
    if (!syncEl('sync-server').value) syncEl('sync-server').value = st.server || '';
    if (!syncEl('sync-device').value) syncEl('sync-device').value = st.deviceName || '';
    return;
  }
  const p = st.progress;
  const amount = p && (p.total ? `${p.done.toLocaleString()} of ${p.total.toLocaleString()}` : p.done ? p.done.toLocaleString() : '');
  const busy = st.syncing && (st.first || (p && p.total > 1000)); // the short ones every two minutes aren't worth a bar
  syncEl('sync-state').textContent = busy
    ? `${p && p.phase === 'getting' ? 'Getting your data' : 'Sending your data, encrypted'}${amount ? `: ${amount}` : '…'}`
    : st.lastError ? 'Last sync failed' : st.first ? 'Syncing…' : `Synced ${ago(st.lastSync)}`;
  syncEl('sync-detail').textContent = busy ? 'You can close this page and keep browsing.' : st.lastError ? `${st.lastError} Trying again every two minutes.` : `Server: ${st.server}`;
  syncEl('sync-now').disabled = st.syncing;
  const bar = syncEl('sync-progress');
  bar.hidden = !busy;
  bar.classList.toggle('unknown', !(p && p.total));
  bar.firstElementChild.style.width = p && p.total ? `${Math.min(100, (p.done / p.total) * 100)}%` : '';
  if (p && p.total) bar.setAttribute('aria-valuenow', String(Math.round((p.done / p.total) * 100)));
  else bar.removeAttribute('aria-valuenow');
  if (document.activeElement !== syncEl('sync-device-on')) syncEl('sync-device-on').value = st.deviceName;
  for (const box of document.querySelectorAll('[data-sync-type]')) box.checked = !!st.types[box.dataset.syncType];
  const list = syncEl('sync-devices');
  list.replaceChildren();
  const rows = [{ name: `${st.deviceName} (this device)`, seen: Date.now() }, ...st.devices.sort((a, b) => b.seen - a.seen)];
  for (const d of rows) {
    const row = document.createElement('div');
    row.className = 'row';
    const main = document.createElement('div');
    main.className = 'main';
    const t = document.createElement('div');
    t.className = 't';
    t.textContent = d.name;
    const u = document.createElement('div');
    u.className = 'u';
    u.textContent = d.platform ? `${{ darwin: 'Mac', win32: 'Windows', linux: 'Linux' }[d.platform] || d.platform} · last synced ${ago(d.seen)}` : 'Now';
    main.append(t, u);
    row.append(main);
    list.append(row);
  }
}

function syncError(message) {
  syncEl('sync-error').hidden = !message;
  syncEl('sync-error').textContent = message || '';
}

async function startSync(code) {
  syncError('');
  const buttons = [syncEl('sync-new'), syncEl('sync-join')];
  const pressed = buttons[code ? 1 : 0];
  const label = pressed.textContent;
  buttons.forEach((b) => (b.disabled = true));
  pressed.textContent = 'Connecting…';
  const res = await browserAPI.syncStart({ server: syncEl('sync-server').value, code, deviceName: syncEl('sync-device').value });
  buttons.forEach((b) => (b.disabled = false));
  pressed.textContent = label;
  if (res && res.error) return syncError(res.error);
  syncEl('sync-join-code').value = '';
  await loadSync();
  // a new chain: its code is what the other device needs next
  if (!code && syncEl('sync-code-box').hidden) syncEl('sync-show-code').click();
  syncEl('sync-on').scrollIntoView({ block: 'start' });
}

syncEl('sync-new').addEventListener('click', () => startSync(''));
syncEl('sync-join').addEventListener('click', () => {
  const code = syncEl('sync-join-code').value.trim();
  if (!code) return syncError('Enter the sync code from your other device.');
  startSync(code);
});
syncEl('sync-now').addEventListener('click', async () => {
  syncEl('sync-state').textContent = 'Syncing…';
  syncEl('sync-now').disabled = true;
  browserAPI.syncNow().finally(loadSync);
  setTimeout(loadSync, 400);
});
syncEl('sync-device-on').addEventListener('change', (e) => browserAPI.syncSetDeviceName(e.target.value));
for (const box of document.querySelectorAll('[data-sync-type]')) {
  box.addEventListener('change', () => {
    const types = {};
    for (const b of document.querySelectorAll('[data-sync-type]')) types[b.dataset.syncType] = b.checked;
    browserAPI.syncSetTypes(types);
  });
}
syncEl('sync-show-code').addEventListener('click', async () => {
  const box = syncEl('sync-code-box');
  if (!box.hidden) {
    box.hidden = true;
    syncEl('sync-show-code').textContent = 'Show sync code';
    return;
  }
  syncEl('sync-code').textContent = await browserAPI.syncCode();
  syncEl('sync-qr').innerHTML = await browserAPI.syncCodeQr(); // our own SVG (qr.js), no page input
  box.hidden = false;
  syncEl('sync-show-code').textContent = 'Hide sync code';
});
syncEl('sync-copy-code').addEventListener('click', () => navigator.clipboard.writeText(syncEl('sync-code').textContent));
syncEl('sync-leave').addEventListener('click', async () => {
  await browserAPI.syncStop(false);
  syncEl('sync-code-box').hidden = true;
  loadSync();
});
syncEl('sync-erase').addEventListener('click', async () => {
  const res = await browserAPI.syncStop(true);
  if (res && res.error) alert(`The server couldn't delete the data: ${res.error}`);
  syncEl('sync-code-box').hidden = true;
  loadSync();
});
loadSync();
// every second while something is on its way, otherwise now and then
(async function watchSync() {
  let soon = false;
  if (!document.hidden && !syncEl('sync-on').hidden) {
    await loadSync().catch(() => {});
    soon = syncEl('sync-now').disabled;
  }
  setTimeout(watchSync, soon ? 1000 : 4000);
})();

// ---- AI agents (agent.js): local MCP server for Claude Code / Codex

async function loadAgent() {
  const s = await browserAPI.getSettings();
  document.getElementById('agent-access').checked = !!s.agentAccess;
  document.getElementById('agent-read-tabs').checked = !!s.agentReadTabs;
  document.getElementById('agent-read-tabs').disabled = !s.agentAccess;
  const c = await browserAPI.agentConnection();
  document.getElementById('agent-connect').hidden = !c.on;
  if (c.on) {
    document.getElementById('agent-claude').textContent = c.claude;
    document.getElementById('agent-codex').textContent = c.codex;
  }
}
document.getElementById('agent-access').addEventListener('change', async (e) => {
  await browserAPI.setSetting('agentAccess', e.target.checked);
  setTimeout(loadAgent, 300); // the server starts in the background
});
document.getElementById('agent-read-tabs').addEventListener('change', (e) => browserAPI.setSetting('agentReadTabs', e.target.checked));
document.getElementById('agent-copy-claude').addEventListener('click', () => navigator.clipboard.writeText(document.getElementById('agent-claude').textContent));
document.getElementById('agent-copy-codex').addEventListener('click', () => navigator.clipboard.writeText(document.getElementById('agent-codex').textContent));
document.getElementById('agent-reset').addEventListener('click', async () => {
  await browserAPI.agentResetToken();
  loadAgent();
});
loadAgent();

// ---- Phone remote (lib/remote.js)

let remoteLink = '';
let remoteUntil = 0;
async function loadRemote() {
  const [s, st] = await Promise.all([browserAPI.getSettings(), browserAPI.remoteStatus()]);
  const $ = (id) => document.getElementById(id);
  $('remote-on').checked = st.on;
  $('remote-power').checked = !!s.remotePower;
  $('remote-power').disabled = !st.on;
  const pt = await browserAPI.remotePointer();
  $('remote-pointer-row').hidden = !pt.supported;
  $('remote-pointer').checked = pt.on;
  $('remote-pointer').disabled = !st.on;
  $('remote-pointer-permission').hidden = !pt.on || pt.trusted;
  $('remote-details').hidden = !st.on;
  const showing = !!(st.pairing && remoteLink);
  if (!showing) remoteLink = '';
  $('remote-start').hidden = showing;
  $('remote-pairing').hidden = !showing;
  const box = $('remote-phones');
  const key = JSON.stringify(st.phones);
  if (box.dataset.key === key) return; // don't rebuild under the cursor
  box.dataset.key = key;
  box.textContent = '';
  if (!st.phones.length) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'No phones yet.';
    box.append(p);
  }
  for (const phone of st.phones) {
    const row = document.createElement('div');
    row.className = 'row';
    const main = document.createElement('div');
    main.className = 'main';
    const t = document.createElement('div');
    t.className = 't';
    t.textContent = phone.name;
    const u = document.createElement('div');
    u.className = phone.here ? 'u here' : 'u';
    u.textContent = phone.here ? 'Connected now' : `Last used ${new Date(phone.seen).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}`;
    main.append(t, u);
    const remove = document.createElement('button');
    remove.textContent = 'Remove';
    remove.addEventListener('click', async () => {
      await browserAPI.remoteRemove(phone.id);
      loadRemote();
    });
    row.append(main, remove);
    box.append(row);
  }
}
for (const [id, key] of [['remote-on', 'remoteControl'], ['remote-power', 'remotePower']]) {
  document.getElementById(id).addEventListener('change', async (e) => {
    await browserAPI.setSetting(key, e.target.checked);
    loadRemote();
  });
}
document.getElementById('remote-pointer').addEventListener('change', async (e) => {
  await browserAPI.setRemotePointer(e.target.checked);
  loadRemote();
});
document.getElementById('remote-pointer-open').addEventListener('click', () => browserAPI.remotePointerPermission());
window.addEventListener('focus', () => !document.getElementById('remote-pointer-permission').hidden && loadRemote()); // back from System Settings
document.getElementById('remote-pair').addEventListener('click', async () => {
  const r = await browserAPI.remotePair();
  const error = document.getElementById('remote-error');
  error.hidden = !r.error;
  error.textContent = r.error || '';
  if (r.error) return;
  remoteLink = r.url;
  remoteUntil = r.until;
  document.getElementById('remote-qr').innerHTML = r.svg; // our own SVG (qr.js)
  loadRemote();
});
document.getElementById('remote-copy').addEventListener('click', () => navigator.clipboard.writeText(remoteLink));
document.getElementById('remote-stop').addEventListener('click', async () => {
  await browserAPI.remotePairStop();
  loadRemote();
});
setInterval(() => {
  if (activeTabId !== 'remote' || document.hidden) return;
  const left = Math.max(0, Math.round((remoteUntil - Date.now()) / 1000));
  document.getElementById('remote-left').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  loadRemote();
}, 1000);
loadRemote();
// hidden until the server in between offers it
browserAPI.remoteAvailable().then((ready) => {
  document.querySelector('.settings-tab[data-tab="remote"]').hidden = !ready;
  document.getElementById('remote-missing').hidden = ready;
  document.getElementById('remote-card').hidden = !ready;
  const at = TAB_ORDER.indexOf('remote');
  if (ready && at === -1) TAB_ORDER.splice(TAB_ORDER.indexOf('system'), 0, 'remote');
  if (!ready && at !== -1 && activeTabId !== 'remote') TAB_ORDER.splice(at, 1);
  updateTabPager();
});

// ---- layout: each switch's explanation, written in brackets, becomes a quieter second line
for (const label of document.querySelectorAll('.settings-card label.check')) {
  const text = [...label.childNodes].find((n) => n.nodeType === Node.TEXT_NODE && /\S/.test(n.nodeValue));
  const m = text && /^(.*?)\s*\(([^()]*(?:\([^()]*\)[^()]*)*)\)\s*$/.exec(text.nodeValue);
  if (!m || label.querySelector('kbd')) continue;
  const name = document.createElement('span');
  name.className = 'check-text';
  name.textContent = m[1].trim();
  const sub = document.createElement('span');
  sub.className = 'check-sub';
  sub.textContent = m[2].charAt(0).toUpperCase() + m[2].slice(1);
  name.append(sub);
  text.replaceWith(name);
}

// ---- tab previews
document.getElementById('tab-preview').addEventListener('change', (e) => {
  browserAPI.setSetting('tabPreview', e.target.checked);
  document.getElementById('tab-preview-memory-row').hidden = !e.target.checked;
});
document.getElementById('tab-preview-memory').addEventListener('change', (e) => browserAPI.setSetting('tabPreviewMemory', e.target.checked));

// ---- Sites & Permissions: every site, and one site's own settings

let allSites = [];
async function loadSites() {
  allSites = await browserAPI.sitesList();
  renderSites();
}
function renderSites() {
  const q = document.getElementById('sites-search').value.trim().toLowerCase();
  const items = allSites.filter((s) => !q || s.site.includes(q));
  renderPaginatedList(document.getElementById('all-sites'), items, 10, (s) => {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'site-row';
    const name = document.createElement('span');
    name.textContent = s.site;
    const what = document.createElement('small');
    what.textContent = [s.cookies && `${s.cookies} cookie${s.cookies === 1 ? '' : 's'}`, s.permissions && 'permissions', s.other && 'other settings'].filter(Boolean).join(' · ');
    row.append(name, what);
    row.addEventListener('click', () => (location.hash = `site=${encodeURIComponent(s.site)}`));
    return row;
  }, q ? 'No sites match.' : 'No sites yet.');
}
document.getElementById('sites-search').addEventListener('input', renderSites);

let shownSite = '';
async function showSite(site) {
  const d = await browserAPI.siteDetails(site);
  if (!d) return;
  shownSite = site;
  const box = document.getElementById('site-detail');
  document.getElementById('sd-title').textContent = site;
  const body = document.getElementById('sd-body');
  body.textContent = '';
  const stored = document.createElement('p');
  stored.className = 'hint';
  stored.textContent = d.cookies ? `${d.cookies} cookie${d.cookies === 1 ? '' : 's'} stored. Clear data removes them, with the site's storage and cache.` : 'No cookies stored.';
  body.append(stored);
  const row = (label, control) => {
    const r = document.createElement('label');
    r.className = 'dns';
    r.append(document.createTextNode(label), control);
    body.append(r);
  };
  for (const { origin, decisions } of d.origins) {
    if (d.origins.length > 1) {
      const h = document.createElement('p');
      h.className = 'hint';
      h.textContent = origin;
      body.append(h);
    }
    for (const p of d.permissions) {
      const sel = document.createElement('select');
      sel.setAttribute('aria-label', `${p.label} for ${origin}`);
      sel.append(new Option(`Ask (default${p.default === 'block' ? ': block' : ''})`, 'ask'), new Option('Allow', 'allow'), new Option('Block', 'block'));
      sel.value = decisions[p.key] || 'ask';
      sel.addEventListener('change', () => browserAPI.setSitePermissionFor(origin, p.key, sel.value));
      row(p.label.charAt(0).toUpperCase() + p.label.slice(1), sel);
    }
  }
  const action = (label, text, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = text;
    b.addEventListener('click', async () => {
      await fn();
      showSite(site);
    });
    row(label, b);
  };
  for (const z of d.zoom) action(`Zoom: ${z.percent}%`, 'Reset zoom', () => browserAPI.resetSiteZoom(site));
  if (d.adblockOff.length) action('Ad blocking is off here', 'Turn on', () => browserAPI.siteAdblockOn(site));
  if (d.hidden) action(`${d.hidden} hidden part${d.hidden === 1 ? '' : 's'}`, 'Show again', () => browserAPI.clearHiddenElements(site));
  box.hidden = false;
  document.getElementById('all-sites-card').hidden = true;
  box.scrollIntoView({ block: 'start' });
}
document.getElementById('sd-back').addEventListener('click', () => {
  history.replaceState(null, '', '#sites');
  document.getElementById('site-detail').hidden = true;
  document.getElementById('all-sites-card').hidden = false;
  loadSites();
});
document.getElementById('sd-clear').addEventListener('click', async (e) => {
  e.target.disabled = true;
  await browserAPI.clearDataOfSite(shownSite);
  e.target.textContent = 'Data cleared';
  setTimeout(() => ((e.target.textContent = 'Clear data'), (e.target.disabled = false)), 2000);
  loadSites();
});
document.getElementById('sd-reset').addEventListener('click', async () => {
  if (!confirm(`Reset ${shownSite}? This signs you out of it and forgets its permissions, zoom and hidden parts.`)) return;
  await browserAPI.resetSite(shownSite);
  showSite(shownSite);
  loadSites();
});
loadSites();
document.getElementById('apple-passwords').addEventListener('change', (e) => browserAPI.setSetting('applePasswords', e.target.checked));
document.getElementById('newtab-typing').addEventListener('change', (e) => browserAPI.setSetting('newtabTyping', e.target.value));
document.getElementById('launcher').addEventListener('change', (e) => browserAPI.setSetting('launcher', e.target.checked));
document.getElementById('draw-shots').addEventListener('change', (e) => browserAPI.setSetting('drawOnShots', e.target.checked));
document.getElementById('one-sound').addEventListener('change', (e) => browserAPI.setSetting('oneSound', e.target.checked));
document.getElementById('youtube-ads').addEventListener('change', (e) => browserAPI.setSetting('youtubeAds', e.target.checked));
document.getElementById('skip-sponsors').addEventListener('change', (e) => browserAPI.setSetting('skipSponsors', e.target.checked));

// ---- Notes and Satchel (lib/notes.js, lib/satchel.js)
let satchelTimer = 0;
async function loadSatchel() {
  clearTimeout(satchelTimer);
  const s = await browserAPI.satchelState();
  const waiting = !!s.pairing && !s.pairing.error;
  document.getElementById('satchel-form').hidden = s.connected || waiting;
  document.getElementById('satchel-wait').hidden = s.connected || !waiting;
  document.getElementById('satchel-on').hidden = !s.connected;
  document.getElementById('satchel-host').textContent = `Connected to ${s.host}`;
  if (waiting) {
    document.getElementById('satchel-code').textContent = s.pairing.code;
    satchelTimer = setTimeout(loadSatchel, 1000);
  }
  if (s.pairing && s.pairing.error) satchelProblem(s.pairing.error);
}
function satchelProblem(text) {
  const error = document.getElementById('satchel-error');
  error.hidden = !text;
  error.textContent = text;
}
document.getElementById('satchel-use-key').addEventListener('click', () => {
  const key = document.getElementById('satchel-key');
  key.hidden = !key.hidden;
  document.getElementById('satchel-use-key').textContent = key.hidden ? 'Use an access key' : 'Connect without a key';
});
document.getElementById('satchel-cancel').addEventListener('click', async () => {
  await browserAPI.cancelSatchelPairing();
  loadSatchel();
});
browserAPI.notesFolderInfo().then((dir) => (document.getElementById('notes-dir').textContent = dir));
document.getElementById('notes-dir-change').addEventListener('click', async () => {
  document.getElementById('notes-dir').textContent = await browserAPI.chooseNotesFolder();
});
document.getElementById('satchel-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const key = document.getElementById('satchel-key');
  const address = document.getElementById('satchel-address').value;
  satchelProblem('');
  if (key.hidden) {
    const r = await browserAPI.pairSatchel(address);
    if (r.error) return satchelProblem(r.error);
  } else {
    const problem = await browserAPI.connectSatchel(address, key.value);
    if (problem) return satchelProblem(problem);
    key.value = '';
  }
  loadSatchel();
});
document.getElementById('satchel-off').addEventListener('click', async () => {
  await browserAPI.disconnectSatchel();
  loadSatchel();
});
loadSatchel();
