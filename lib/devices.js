'use strict';

// Device mode: shows the active tab as a phone or tablet (View → Device Mode, ⇧⌘M), without
// DevTools. The page gets the device's viewport, pixel ratio, user agent and touch input through
// the Chrome DevTools Protocol (webContents.debugger); main.js's layout() shrinks the tab's view to
// the device's size (scaled down to fit) and the toolbar UI draws the device bar above it.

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

const deviceById = (id) => DEVICES.find((d) => d.id === id);

// The device as the page should see it now (rotation applied).
function current(dev) {
  const width = dev.rotated ? dev.height : dev.width;
  const height = dev.rotated ? dev.width : dev.height;
  return { width, height };
}

// Where the device sits inside a page box (the tab's normal bounds), and how much it's scaled.
function deviceRect(box, dev) {
  const { width, height } = current(dev);
  const areaW = Math.max(1, box.width - MARGIN * 2);
  const areaH = Math.max(1, box.height - BAR_H - MARGIN);
  const fit = Math.min(1, areaW / width, areaH / height);
  const w = Math.max(1, Math.round(width * fit));
  const h = Math.max(1, Math.round(height * fit));
  return {
    rect: { x: box.x + Math.round((box.width - w) / 2), y: box.y + BAR_H, width: w, height: h },
    fit,
  };
}

// Corner radius of the device's screen at its current scale.
const radiusFor = (dev, fit) => Math.round((dev.kind === 'phone' ? 36 : dev.kind === 'tablet' ? 18 : 10) * Math.max(fit, 0.4));

async function send(wc, method, params = {}) {
  if (wc.isDestroyed() || !wc.debugger.isAttached()) return null;
  return wc.debugger.sendCommand(method, params);
}

async function applyMetrics(tab, fit) {
  const dev = tab.device;
  if (!dev || tab.wc.isDestroyed()) return;
  const { width, height } = current(dev);
  tab.device.fit = fit;
  await send(tab.wc, 'Emulation.setDeviceMetricsOverride', {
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

// Turns device mode on for a tab, or switches its device. spec: { id } | { width, height } | { rotate: true }
async function setDevice(tab, spec = {}) {
  if (!tab || tab.pending || tab.wc.isDestroyed()) return;
  const wc = tab.wc;
  const before = tab.device;
  let next;
  if (spec.rotate && before) next = { ...before, rotated: !before.rotated };
  else if (spec.width || spec.height) {
    const clamp = (v, d) => Math.min(MAX_SIZE, Math.max(MIN_SIZE, Math.round(Number(v) || d)));
    const base = before && before.kind === 'responsive' ? before : deviceById('responsive');
    const cur = before ? current(before) : base;
    next = { ...base, rotated: false, width: clamp(spec.width, cur.width), height: clamp(spec.height, cur.height) };
  } else {
    const d = deviceById(spec.id) || (before ? deviceById(before.id) : deviceById(DEFAULT_DEVICE));
    next = { ...d, rotated: before && before.id === d.id ? before.rotated : false };
  }
  if (!wc.debugger.isAttached()) {
    try {
      wc.debugger.attach('1.3');
    } catch {
      return; // another debugger client owns the page (e.g. an external tool)
    }
    tab.deviceAttached = true;
    wc.debugger.once('detach', () => {
      tab.deviceAttached = false;
      if (tab.device) {
        tab.device = null;
        M.layout(tab.w);
      }
    });
  }
  next.fit = undefined; // layout() sends the metrics for the new size
  tab.device = next;
  const uaChanged = !before || before.ua !== next.ua;
  const touch = next.kind !== 'responsive';
  await send(wc, 'Emulation.setTouchEmulationEnabled', { enabled: touch, maxTouchPoints: touch ? 5 : 1 });
  await send(wc, 'Emulation.setEmitTouchEventsForMouse', { enabled: touch, configuration: touch ? 'mobile' : 'desktop' });
  await send(wc, 'Emulation.setUserAgentOverride', { userAgent: next.ua || wc.getUserAgent() });
  M.layout(tab.w); // sizes the view and sends the metrics at the new scale
  M.sendTabs(tab.w); // the toolbar button shows device mode is on
  // pages read the user agent and viewport when they load
  if (uaChanged && wc.getURL() && !wc.getURL().startsWith('about:')) M.reloadTab(tab);
}

function clearDevice(tab) {
  if (!tab || !tab.device) return;
  tab.device = null;
  const wc = tab.wc;
  if (!wc.isDestroyed() && tab.deviceAttached && wc.debugger.isAttached()) {
    tab.deviceAttached = false;
    try {
      wc.debugger.detach(); // drops every override we set
    } catch {}
    if (wc.getURL() && !wc.getURL().startsWith('about:')) M.reloadTab(tab);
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

// Called from layout() for a visible tab in device mode: its view bounds, and new metrics if the
// scale changed (window resized, bars shown or hidden).
function layoutDevice(tab, box) {
  const { rect, fit } = deviceRect(box, tab.device);
  if (tab.device.fit !== fit) applyMetrics(tab, fit).catch(() => {});
  return { rect, radius: radiusFor(tab.device, fit) };
}

// What the toolbar UI needs to draw the device bar.
function deviceInfo(tab, box) {
  const dev = tab.device;
  const { rect, fit } = deviceRect(box, dev);
  const { width, height } = current(dev);
  return { id: dev.id, kind: dev.kind, name: dev.name, width, height, rotated: !!dev.rotated, zoom: Math.round(fit * 100), rect, radius: radiusFor(dev, fit) };
}

const deviceList = () => DEVICES.map(({ id, name, kind, width, height }) => ({ id, name, kind, width, height }));

module.exports = { setDevice, clearDevice, toggleDeviceMode, layoutDevice, deviceInfo, deviceList, BAR_H };
