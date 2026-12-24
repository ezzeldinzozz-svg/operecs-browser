'use strict';

// The side panel: notes (lib/notes.js), web apps (lib/sideapps.js) or the page check
// (lib/pagecheck.js) beside the page, one at a time. This keeps which one is open in a window, how
// wide it is and on which side; the toolbar's page draws its frame, header and drag handle
// (ui/side.js), and layout() in main.js gives it its place.
// Names from main.js are reached through M (lib/context.js).
//
// store.data.sidePanel: { left, width: { notes, apps, check } }, a width in points or 'half'.

const M = require('./context');

const GAP = 8; // between the page and the panel (PAGE_INSET in main.js); the drag handle is in it
const MIN = 300;
const PAGE_KEEPS = 320; // the page beside it never gets narrower than this
const KINDS = ['notes', 'apps', 'check'];
const DEFAULT = { notes: 340, apps: 440, check: 380 };
const PRESETS = [
  { id: 'narrow', label: 'Narrow', width: 340 },
  { id: 'medium', label: 'Medium', width: 440 },
  { id: 'wide', label: 'Wide', width: 620 },
  { id: 'half', label: 'Half', width: 'half' },
];

const kind = (w) => (w.notesView ? 'notes' : w.side || null);
const saved = () => {
  const d = M.store.data;
  if (!d.sidePanel || typeof d.sidePanel !== 'object') d.sidePanel = {};
  if (!d.sidePanel.width || typeof d.sidePanel.width !== 'object') d.sidePanel.width = {};
  return d.sidePanel;
};
const onLeft = () => !!saved().left;

// What the page and the panel share, without the gap between them.
const room = (w) => w.win.getContentSize()[0] - M.sidebarWidth(w) - 3 * GAP;
const half = (w) => Math.round(room(w) / 2);
const fit = (w, width) => Math.round(Math.max(Math.min(MIN, half(w)), Math.min(width, room(w) - PAGE_KEEPS)));
const wanted = (w, k = kind(w)) => {
  const v = saved().width[k];
  return v === 'half' ? half(w) : Number(v) >= MIN ? Number(v) : DEFAULT[k];
};

// The panel's width in this window now; 0 when there is none (or a page is full screen).
function width(w) {
  const tab = M.activeTab(w);
  return !kind(w) || (tab && tab.fullscreen) ? 0 : fit(w, wanted(w));
}

function preset(w) {
  const v = saved().width[kind(w)] ?? DEFAULT[kind(w)];
  return (PRESETS.find((p) => p.width === v) || {}).id || '';
}

function setWidth(w, value, done = true) {
  const k = kind(w);
  if (!k || !(value === 'half' || Number.isFinite(value))) return;
  saved().width[k] = value === 'half' ? 'half' : Math.max(MIN, fit(w, value));
  if (done) M.store.save();
  relayout();
}
const setPreset = (w, id) => {
  const p = PRESETS.find((x) => x.id === id);
  if (p) setWidth(w, p.width);
};

function place(left) {
  if (onLeft() === !!left) return;
  saved().left = !!left;
  M.store.save();
  relayout();
}

// (the width and side are the same in every window)
function relayout() {
  for (const w of M.windows) if (M.liveWindow(w) && kind(w)) M.layout(w);
}

const may = (w, k) => !!w && M.liveWindow(w) && !w.app && !w.agent && (k === 'check' || !w.private);

function open(w, k) {
  if (!KINDS.includes(k) || !may(w, k) || kind(w) === k) return false;
  if (kind(w)) close(w, false);
  if (k === 'notes') M.toggleNotes(w);
  else {
    w.side = k;
    M.layout(w);
    M.sendTabs(w);
  }
  return true;
}

function close(w, focusPage = true) {
  const k = kind(w);
  if (!k) return;
  if (k === 'notes') return M.toggleNotes(w);
  w.side = null;
  if (k === 'check') require('./pagecheck').closed(w);
  M.layout(w); // (the app's page is taken out of the window there, and keeps running)
  const tab = M.activeTab(w);
  if (focusPage && tab && !tab.wc.isDestroyed()) tab.wc.focus();
  M.sendTabs(w);
}

// Called by layout() in main.js with the panel's place ({ x, y, width, height, left }), or null.
function layout(w, box) {
  const k = kind(w);
  if (w.notesView) {
    w.notesView.setVisible(!!box); // (with a toolbar popup open, the toolbar view is simply above it)
    if (box) w.notesView.setBounds({ x: box.x, y: box.y, width: box.width, height: box.height });
    if (box && !w.overlay) w.win.contentView.addChildView(w.notesView);
  }
  require('./sideapps').layout(w, k === 'apps' ? box : null);
  if (k === 'check') require('./pagecheck').follow(w);
  send(w, box);
}

// Tells the toolbar's page what to draw, when it changed.
function send(w, box = w.sideBox) {
  w.sideBox = box ? { x: box.x, y: box.y, width: box.width, height: box.height, left: onLeft() } : null;
  if (!M.liveWindow(w) || w.chromeView.webContents.isDestroyed()) return;
  const k = kind(w);
  const apps = require('./sideapps');
  const state = {
    kind: k,
    box: w.sideBox,
    preset: k ? preset(w) : '',
    presets: PRESETS.map(({ id, label }) => ({ id, label })),
    apps: k === 'apps' ? apps.state(w) : null,
    unread: w.private ? 0 : apps.unread(),
    check: k === 'check' ? require('./pagecheck').state(w) : null,
  };
  const text = JSON.stringify(state);
  if (text === w.sideSent) return;
  w.sideSent = text;
  w.chromeView.webContents.send('side:state', state);
}
const sendAll = () => M.windows.forEach((w) => send(w));

const menuItems = (w) => [
  ...PRESETS.map((p) => ({ label: p.label, type: 'checkbox', checked: preset(w) === p.id, click: () => setPreset(w, p.id) })),
  { type: 'separator' },
  { label: onLeft() ? 'Move to the Right' : 'Move to the Left', click: () => place(!onLeft()) },
];

module.exports = { close, fit, kind, layout, may, menuItems, onLeft, open, place, preset, send, sendAll, setPreset, setWidth, width };
