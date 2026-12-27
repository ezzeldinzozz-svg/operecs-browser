'use strict';

// Device mode: shows the active tab as a phone or tablet (View → Device Mode, ⇧⌘M), without
// DevTools. The page gets the device's viewport, pixel ratio, user agent and touch input through
// the Chrome DevTools Protocol (webContents.debugger); main.js's layout() shrinks the tab's view to
// the device's size (scaled down to fit) and the toolbar UI draws the device bar above it.
//
// Side by side: up to MAX_MIRRORS more devices ("mirrors") show the same page next to the tab.
// A mirror is its own view in the tab's session. It follows the tab's navigation, and scrolling,
// clicks and typing in any of them are repeated in the others (SYNC_SCRIPT, through a CDP binding).

const { WebContentsView } = require('electron');
const { awake } = require('./tabs');
const M = require('./context');

const chromeMajor = String(process.versions.chrome || '140').split('.')[0];
const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (iPad; CPU OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1',
  android: (model) => `Mozilla/5.0 (Linux; Android 15; ${model}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeMajor}.0.0.0 Mobile Safari/537.36`,
  androidTablet: (model) => `Mozilla/5.0 (Linux; Android 15; ${model}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${chromeMajor}.0.0.0 Safari/537.36`,
};

// CSS sizes in portrait. kind: phone | tablet | responsive (the window's own user agent, no touch)
const DEVICES = [
  { id: 'iphone-se', name: 'iPhone SE', kind: 'phone', width: 375, height: 667, dpr: 2, ua: UA.iphone },
  { id: 'iphone-16', name: 'iPhone 16', kind: 'phone', width: 393, height: 852, dpr: 3, ua: UA.iphone },
  { id: 'iphone-16-pro-max', name: 'iPhone 16 Pro Max', kind: 'phone', width: 440, height: 956, dpr: 3, ua: UA.iphone },
  { id: 'pixel-9', name: 'Pixel 9', kind: 'phone', width: 412, height: 923, dpr: 2.625, ua: UA.android('Pixel 9') },
  { id: 'galaxy-s24', name: 'Galaxy S24', kind: 'phone', width: 360, height: 780, dpr: 3, ua: UA.android('SM-S921B') },
  { id: 'ipad-mini', name: 'iPad mini', kind: 'tablet', width: 744, height: 1133, dpr: 2, ua: UA.ipad },
  { id: 'ipad-air', name: 'iPad Air 11″', kind: 'tablet', width: 820, height: 1180, dpr: 2, ua: UA.ipad },
  { id: 'ipad-pro', name: 'iPad Pro 13″', kind: 'tablet', width: 1032, height: 1376, dpr: 2, ua: UA.ipad },
  { id: 'galaxy-tab-s9', name: 'Galaxy Tab S9', kind: 'tablet', width: 800, height: 1280, dpr: 2, ua: UA.androidTablet('SM-X710') },
  { id: 'responsive', name: 'Responsive', kind: 'responsive', width: 1024, height: 768, dpr: 1, ua: null },
];
const DEFAULT_DEVICE = 'iphone-16';
const BAR_H = 44; // the device bar above the device, drawn by the toolbar UI
const MARGIN = 16; // space around the device inside the page card
const MIN_SIZE = 200;
const MAX_SIZE = 4000;
const CAP_H = 30; // side by side: the caption above each device (name, change, remove)
const GAP = 20; // side by side: space between devices
const MAX_MIRRORS = 3;
// devices added side by side, in this order, skipping ones already shown
const MIRROR_ORDER = ['ipad-air', 'responsive', 'iphone-se', 'pixel-9', 'ipad-pro', 'iphone-16'];
const BINDING = '__operecsDeviceSync';

const deviceById = (id) => DEVICES.find((d) => d.id === id);

// The device as the page should see it now (rotation applied).
function current(dev) {
  const width = dev.rotated ? dev.height : dev.width;
  const height = dev.rotated ? dev.width : dev.height;
  return { width, height };
}

// Corner radius of the device's screen at its current scale.
const radiusFor = (dev, fit) => Math.round((dev.kind === 'phone' ? 36 : dev.kind === 'tablet' ? 18 : 10) * Math.max(fit, 0.4));

// Where each device sits inside a page box (the tab's normal bounds), and how much they're scaled.
// One device is centered; several share one scale, in a row, with a caption above each.
function placements(tab, box) {
  const devs = [tab.device, ...(tab.mirrors || []).map((m) => m.device)];
  const multi = devs.length > 1;
  const sizes = devs.map(current);
  const top = BAR_H + (multi ? CAP_H : 0);
  const areaW = Math.max(1, box.width - MARGIN * 2 - GAP * (devs.length - 1));
  const areaH = Math.max(1, box.height - top - MARGIN);
  const sumW = sizes.reduce((s, d) => s + d.width, 0);
  const maxH = Math.max(...sizes.map((d) => d.height));
  const fit = Math.min(1, areaW / sumW, areaH / maxH);
  const dims = sizes.map((d) => ({ w: Math.max(1, Math.round(d.width * fit)), h: Math.max(1, Math.round(d.height * fit)) }));
  const rowW = dims.reduce((s, d) => s + d.w, 0) + GAP * (devs.length - 1);
  let x = box.x + Math.round((box.width - rowW) / 2);
  return devs.map((dev, i) => {
    const rect = { x, y: box.y + top, width: dims[i].w, height: dims[i].h };
    x += dims[i].w + GAP;
    return { dev, rect, fit, radius: radiusFor(dev, fit) };
  });
}

async function send(wc, method, params = {}) {
  if (wc.isDestroyed() || !wc.debugger.isAttached()) return null;
  return wc.debugger.sendCommand(method, params);
}

// pane: the tab, or one of its mirrors (both have .wc and .device)
async function applyMetrics(pane, fit) {
  const dev = pane.device;
  if (!dev || pane.wc.isDestroyed()) return;
  const { width, height } = current(dev);
  dev.fit = fit;
  await send(pane.wc, 'Emulation.setDeviceMetricsOverride', {
    width,
    height,
    deviceScaleFactor: dev.kind === 'responsive' ? 0 : dev.dpr,
    mobile: dev.kind !== 'responsive',
    scale: fit,
    screenWidth: width,
    screenHeight: height,
    screenOrientation: width > height ? { type: 'landscapePrimary', angle: 90 } : { type: 'portraitPrimary', angle: 0 },
  });
}

// User agent and touch input for a pane's device.
async function applyInput(pane) {
  const dev = pane.device;
  const touch = dev.kind !== 'responsive';
  await send(pane.wc, 'Emulation.setTouchEmulationEnabled', { enabled: touch, maxTouchPoints: touch ? 5 : 1 });
  await send(pane.wc, 'Emulation.setEmitTouchEventsForMouse', { enabled: touch, configuration: touch ? 'mobile' : 'desktop' });
  await send(pane.wc, 'Emulation.setUserAgentOverride', { userAgent: dev.ua || pane.wc.getUserAgent() });
}

// The next device for a spec: { id } | { width, height } | { rotate: true }, from the one shown now.
function nextDevice(before, spec) {
  if (spec.rotate && before) return { ...before, rotated: !before.rotated };
  if (spec.width || spec.height) {
    const clamp = (v, d) => Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(Number(v) || d)));
    const base = before && before.kind === 'responsive' ? before : deviceById('responsive');
    const cur = before ? current(before) : base;
    return { ...base, rotated: false, width: clamp(spec.width, cur.width), height: clamp(spec.height, cur.height) };
  }
  const d = deviceById(spec.id) || (before ? deviceById(before.id) : deviceById(DEFAULT_DEVICE));
  return { ...d, rotated: before && before.id === d.id ? before.rotated : false };
}

const isPageUrl = (url) => !!url && !url.startsWith('about:');

// Turns device mode on for a tab, or switches its device. spec: { id } | { width, height } | { rotate: true }
async function setDevice(tab, spec = {}) {
  if (!awake(tab)) return;
  const wc = tab.wc;
  const before = tab.device;
  const next = nextDevice(before, spec);
  if (!wc.debugger.isAttached()) {
    try {
      wc.debugger.attach('1.3');
    } catch {
      return; // another debugger client owns the page (e.g. an external tool)
    }
    tab.deviceAttached = true;
    wc.debugger.once('detach', () => {
      tab.deviceAttached = false;
      tab.syncInstalled = false;
      if (tab.device) {
        tab.device = null;
        dropMirrors(tab);
        M.layout(tab.w);
      }
    });
  }
  next.fit = undefined; // layout() sends the metrics for the new size
  tab.device = next;
  const uaChanged = !before || before.ua !== next.ua;
  await applyInput(tab);
  M.layout(tab.w); // sizes the view and sends the metrics at the new scale
  M.sendTabs(tab.w); // the toolbar button shows device mode is on
  // pages read the user agent and viewport when they load
  if (uaChanged && isPageUrl(wc.getURL())) M.reloadTab(tab);
}

function clearDevice(tab) {
  if (!tab || !tab.device) return;
  tab.device = null;
  dropMirrors(tab);
  const wc = tab.wc;
  if (!wc.isDestroyed() && tab.deviceAttached && wc.debugger.isAttached()) {
    tab.deviceAttached = false;
    tab.syncInstalled = false;
    try {
      wc.debugger.detach(); // drops every override we set, and the sync script
    } catch {}
    if (isPageUrl(wc.getURL())) M.reloadTab(tab);
  }
  M.layout(tab.w);
  M.sendTabs(tab.w);
}

function toggleDeviceMode(w) {
  const tab = M.activeTab(w);
  if (!tab) return;
  if (tab.device) clearDevice(tab);
  else setDevice(tab, {});
}

// ---- side by side

// Runs in every pane's page. Reports the page's scroll position (as a fraction, since the pages
// have different sizes), clicks and typing through the binding; __operecsDeviceApply repeats
// another pane's. Elements are found again by their path of tag positions from <body>.
const SYNC_SCRIPT = `(() => {
  if (window.__operecsDeviceApply) return;
  let quietUntil = 0;
  const report = (m) => { try { window.${BINDING}(JSON.stringify(m)); } catch {} };
  const root = () => document.scrollingElement || document.documentElement;
  const path = (el) => {
    const parts = [];
    for (; el && el.nodeType === 1 && el !== document.body && el !== document.documentElement; el = el.parentElement) {
      let i = 1;
      for (let s = el.previousElementSibling; s; s = s.previousElementSibling) if (s.tagName === el.tagName) i++;
      parts.unshift(el.tagName.toLowerCase() + ':nth-of-type(' + i + ')');
    }
    return ['body', ...parts].join(' > ');
  };
  let frame = 0;
  addEventListener('scroll', (e) => {
    if (e.target !== document || performance.now() < quietUntil || frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      const r = root(), mx = r.scrollWidth - innerWidth, my = r.scrollHeight - innerHeight;
      report({ t: 'scroll', x: mx > 0 ? scrollX / mx : 0, y: my > 0 ? scrollY / my : 0 });
    });
  }, { capture: true, passive: true });
  addEventListener('click', (e) => {
    // links are left to the navigation sync, so a page isn't loaded twice
    if (!e.isTrusted || !(e.target instanceof Element) || e.target.closest('a[href]')) return;
    report({ t: 'click', path: path(e.target) });
  }, true);
  addEventListener('input', (e) => {
    const el = e.target;
    if (!e.isTrusted || !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) || el.type === 'checkbox' || el.type === 'radio' || el.type === 'password') return;
    report({ t: 'input', path: path(el), value: el.value });
  }, true);
  window.__operecsDeviceApply = (m) => {
    if (m.t === 'scroll') {
      quietUntil = performance.now() + 200;
      const r = root();
      scrollTo({ left: m.x * (r.scrollWidth - innerWidth), top: m.y * (r.scrollHeight - innerHeight), behavior: 'instant' });
      return;
    }
    const el = document.querySelector(m.path);
    if (!el) return;
    if (m.t === 'click') el.click();
    else if (m.t === 'input' && 'value' in el) {
      el.value = m.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }
  };
})();`;

// Puts the sync script and binding in a pane's page (now and on every load), and passes what it
// reports to the tab's other panes.
async function installSync(tab, pane) {
  const wc = pane.wc;
  if (pane.syncHandler) wc.debugger.removeListener('message', pane.syncHandler);
  pane.syncHandler = (_e, method, params) => {
    if (method !== 'Runtime.bindingCalled' || params.name !== BINDING || tab.deviceSync === false) return;
    let msg;
    try {
      msg = JSON.parse(params.payload);
    } catch {
      return;
    }
    if (!msg || !['scroll', 'click', 'input'].includes(msg.t)) return;
    for (const other of panes(tab)) {
      if (other === pane || other.wc.isDestroyed()) continue;
      send(other.wc, 'Runtime.evaluate', { expression: `window.__operecsDeviceApply && window.__operecsDeviceApply(${JSON.stringify(msg)})` }).catch(() => {});
    }
  };
  wc.debugger.on('message', pane.syncHandler);
  await send(wc, 'Runtime.enable');
  await send(wc, 'Runtime.addBinding', { name: BINDING });
  await send(wc, 'Page.enable');
  await send(wc, 'Page.addScriptToEvaluateOnNewDocument', { source: SYNC_SCRIPT });
  await send(wc, 'Runtime.evaluate', { expression: SYNC_SCRIPT });
}

const panes = (tab) => [tab, ...(tab.mirrors || [])];

// Adds a device next to the tab's (spec.id, or the next one not shown yet).
async function addMirror(tab, spec = {}) {
  if (!tab || !tab.device || tab.wc.isDestroyed()) return;
  tab.mirrors = tab.mirrors || [];
  if (tab.mirrors.length >= MAX_MIRRORS) return;
  const shown = new Set(panes(tab).map((p) => p.device.id));
  const id = deviceById(spec.id) ? spec.id : MIRROR_ORDER.find((x) => !shown.has(x)) || 'responsive';
  if (!tab.syncInstalled) {
    tab.syncInstalled = true;
    if (tab.deviceSync === undefined) tab.deviceSync = true;
    tab.wc.on('did-navigate', tab.onDeviceNavigate || (tab.onDeviceNavigate = (_e, url) => followTab(tab, url, false)));
    tab.wc.on('did-navigate-in-page', tab.onDeviceNavigateInPage || (tab.onDeviceNavigateInPage = (_e, url, isMain) => isMain && followTab(tab, url, true)));
    tab.wc.once('destroyed', () => dropMirrors(tab));
    await installSync(tab, tab).catch(() => {});
  }
  const view = new WebContentsView({ webPreferences: { session: tab.wc.session, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  view.setBackgroundColor('#ffffff');
  const mirror = { view, wc: view.webContents, device: { ...deviceById(id), rotated: false }, w: null };
  const mwc = mirror.wc;
  // links clicked in a mirror open in the tab, which the mirrors then follow
  mwc.on('will-navigate', (e, url) => {
    e.preventDefault();
    if (!tab.wc.isDestroyed()) tab.wc.loadURL(url);
  });
  mwc.setWindowOpenHandler(() => ({ action: 'deny' }));
  try {
    mwc.debugger.attach('1.3');
  } catch {
    mwc.close();
    return;
  }
  tab.mirrors.push(mirror);
  // a view that has never loaded anything has no renderer to answer CDP commands yet
  await mwc.loadURL('about:blank').catch(() => {});
  await applyInput(mirror).catch(() => {});
  await installSync(tab, mirror).catch(() => {});
  M.layout(tab.w); // places the view and sends its metrics
  const url = tab.wc.getURL();
  if (isPageUrl(url)) mwc.loadURL(url).catch(() => {});
}

// The tab navigated: mirrors load the same page (a reload counts too).
function followTab(tab, url, inPage) {
  for (const m of tab.mirrors || []) {
    if (m.wc.isDestroyed()) continue;
    if (inPage && m.wc.getURL() === url) continue;
    m.wc.loadURL(url).catch(() => {});
  }
}

// Switches a mirror's device (spec as for setDevice) or removes it (spec null).
async function setMirror(tab, index, spec) {
  const mirror = tab && tab.mirrors && tab.mirrors[index];
  if (!mirror) return;
  if (spec === null) {
    tab.mirrors.splice(index, 1);
    destroyMirror(mirror);
  } else {
    const before = mirror.device;
    mirror.device = nextDevice(before, spec);
    mirror.device.fit = undefined;
    await applyInput(mirror).catch(() => {});
    if (before.ua !== mirror.device.ua && isPageUrl(mirror.wc.getURL())) mirror.wc.reload();
  }
  M.layout(tab.w);
}

function destroyMirror(m) {
  try {
    if (m.w && m.w.win && !m.w.win.isDestroyed()) m.w.win.contentView.removeChildView(m.view);
  } catch {}
  if (!m.wc.isDestroyed()) m.wc.close();
}

function dropMirrors(tab) {
  for (const m of tab.mirrors || []) destroyMirror(m);
  tab.mirrors = [];
  if (!tab.wc.isDestroyed()) {
    if (tab.onDeviceNavigate) tab.wc.removeListener('did-navigate', tab.onDeviceNavigate);
    if (tab.onDeviceNavigateInPage) tab.wc.removeListener('did-navigate-in-page', tab.onDeviceNavigateInPage);
  }
}

function setDeviceSync(tab, on) {
  if (tab) tab.deviceSync = !!on;
  if (tab) M.sendTabs(tab.w);
  if (tab) M.layout(tab.w);
}

// ---- layout

// Called from layout() for a visible tab in device mode: its view bounds, and new metrics if the
// scale changed (window resized, bars shown or hidden). Mirrors are placed here too.
function layoutDevice(tab, box, w) {
  const places = placements(tab, box);
  panes(tab).forEach((pane, i) => {
    const { rect, fit, radius } = places[i];
    if (pane.device.fit !== fit) applyMetrics(pane, fit).catch(() => {});
    if (i === 0) return;
    if (pane.w !== w) {
      if (pane.w && pane.w.win && !pane.w.win.isDestroyed()) pane.w.win.contentView.removeChildView(pane.view);
      pane.w = w;
    }
    pane.view.setBounds(rect);
    pane.view.setBorderRadius(radius);
    pane.view.setVisible(true);
  });
  return { rect: places[0].rect, radius: places[0].radius };
}

// The tab isn't shown (or not as devices): its mirrors are hidden.
function hideMirrors(tab) {
  for (const m of tab.mirrors || []) if (!m.wc.isDestroyed()) m.view.setVisible(false);
}

// Views layout() should put on top, with the tab's own.
const mirrorViews = (tab) => (tab.device && tab.mirrors ? tab.mirrors.map((m) => m.view) : []);

// What the toolbar UI needs to draw the device bar, and a caption per device when side by side.
function deviceInfo(tab, box) {
  const dev = tab.device;
  const places = placements(tab, box);
  const { width, height } = current(dev);
  const list = places.map(({ dev: d, rect, radius }) => ({ id: d.id, kind: d.kind, name: d.name, ...current(d), rect, radius }));
  return {
    id: dev.id,
    kind: dev.kind,
    name: dev.name,
    width,
    height,
    rotated: !!dev.rotated,
    zoom: Math.round(places[0].fit * 100),
    rect: places[0].rect,
    radius: places[0].radius,
    panes: list,
    canAdd: (tab.mirrors || []).length < MAX_MIRRORS,
    sync: tab.deviceSync !== false,
  };
}

const deviceList = () => DEVICES.map(({ id, name, kind, width, height }) => ({ id, name, kind, width, height }));

module.exports = { setDevice, clearDevice, toggleDeviceMode, addMirror, setMirror, setDeviceSync, layoutDevice, hideMirrors, mirrorViews, deviceInfo, deviceList, BAR_H, CAP_H };
