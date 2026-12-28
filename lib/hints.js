'use strict';

// Hints: a feature is mentioned once, at the moment it would help (pages/hint.*). At most one a day, never
// for something already used, in a private window, in full screen or while the screen is shared; Settings →
// Features turns them off. (The shelf's own hint is in its pocket: lib/shelf.js.)
//
// store.data.hinted: { feature id: when }

const { WebContentsView } = require('electron');
const guide = require('./guide');
const settings = require('./settings');
const sharing = require('./sharing');
const { internalURL } = require('./urls');
const M = require('./context');

const SIZE = { width: 520, height: 176 }; // with the room its shadow needs
const DAY = 24 * 60 * 60 * 1000;
const HINTS = {
  'step-back': { title: 'That’s a lot of tabs', text: 'Press {step-back} to see all of them as pictures, in one room.' },
  arrange: { title: 'Back and forth?', text: 'Press {split-view} and both pages are side by side.' },
  highlight: { title: 'Good bits?', text: 'Press {highlight} and mark them right on the page. They stay there.' },
  'time-machine': { title: 'Looking for something you closed?', text: 'Press {time-machine} and see your tabs as they were.' },
  peek: { title: 'Only a quick look?', text: 'Hold ⇧ while you click a link and it opens over the page, not in a new tab.' },
  'call-mute': { title: 'You’re on a call', text: '{call-mute} mutes you from any app, also when this window is out of sight.' },
};

const keysFor = (cmd) => M.getShortcutAccelerator(cmd, M.SHORTCUT_GROUPS.flatMap((g) => g.items).find((c) => c.id === cmd).defaultAcc);

const hinted = () => (M.store.data.hinted && typeof M.store.data.hinted === 'object' ? M.store.data.hinted : (M.store.data.hinted = {}));
const live = (w) => !!(w.hint && !w.hint.view.webContents.isDestroyed());
function may(w, id) {
  if (M.store.data.settings.hints === false || !HINTS[id] || guide.tried(id) || Object.hasOwn(hinted(), id)) return false;
  if (!M.liveWindow(w) || w.private || w.app || w.agent || w.overlay || live(w) || w.win.isFullScreen() || sharing.veils(w)) return false;
  return Date.now() - Math.max(0, ...Object.values(hinted())) > DAY;
}

// ---------------------------------------------------------------- the view

async function show(w, id) {
  if (!may(w, id)) return false;
  hinted()[id] = Date.now();
  M.store.save();
  const view = new WebContentsView({ webPreferences: { preload: M.PRELOAD, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  const wc = view.webContents;
  view.setBackgroundColor('#00000000');
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (e) => e.preventDefault());
  wc.on('before-input-event', (e, input) => M.handleShortcutBeforeInput(w, e, input));
  w.hint = { view, id };
  await wc.loadURL(internalURL('hint')).catch(() => {});
  if (!live(w) || w.hint.view !== view) return false;
  layout(w); // (which puts it over the page, unless something covers the window by now)
  const keys = Object.fromEntries([...HINTS[id].text.matchAll(/\{([^}]+)\}/g)].map(([, cmd]) => [cmd, keysFor(cmd)]));
  wc.send('hint:show', { id, ...HINTS[id], keys, accent: M.store.data.settings.accentColor });
  return true;
}
function layout(w) {
  if (!live(w)) return;
  const { area, top } = M.pagesArea(w);
  const width = Math.min(SIZE.width, area.width);
  w.hint.view.setBounds({ x: Math.round(area.x + (area.width - width) / 2), y: Math.round(area.y + area.height - SIZE.height), width, height: SIZE.height });
  if (!w.overlay && top >= 0) w.win.contentView.addChildView(w.hint.view);
}
function close(w) {
  if (!w.hint) return;
  const { view } = w.hint;
  w.hint = null;
  if (M.liveWindow(w)) w.win.contentView.removeChildView(view);
  if (!view.webContents.isDestroyed()) view.webContents.close();
}
// From the hint itself: 'try', 'more', 'closed' or 'passed'
function done(w, what) {
  const id = w.hint && w.hint.id;
  if (!id) return;
  setTimeout(() => close(w), 260); // (it leaves first)
  if (what === 'more') M.createTab(w, `${internalURL('guide')}#${id}`);
  // (on the page in front, which is the one it was about)
  if (what === 'try') M.runShortcutAction(id === 'arrange' ? 'split-view' : guide.FEATURES.find((f) => f.id === id).cmd, w);
}

// ---------------------------------------------------------------- the moments

const MANY = 12;
const opened = (w) => { if (M.visibleTabs(w).length >= MANY) show(w, 'step-back'); };

// Between the same two tabs, six times within two minutes
function switched(w, id) {
  const now = Date.now();
  const been = (w.been ||= []);
  if (been.length && been.at(-1).id === id) return;
  been.push({ id, at: now });
  if (been.length > 6) been.shift();
  if (been.length === 6 && now - been[0].at < 120000 && been.every((b, i) => b.id === been[i % 2].id)) {
    w.been = [];
    show(w, 'arrange');
  }
}
// ⌘C three times on one page: it has something worth keeping (what was copied isn't looked at)
function key(w, input) {
  if (input.type !== 'keyDown' || input.isAutoRepeat || input.key.toLowerCase() !== 'c' || !(M.isMac ? input.meta : input.control) || input.shift || input.alt) return;
  const tab = M.activeTab(w);
  if (!tab || tab.wc.isDestroyed()) return;
  const url = tab.wc.getURL();
  if (!/^https?:/.test(url)) return;
  tab.copied = tab.copied && tab.copied.url === url ? { url, n: tab.copied.n + 1 } : { url, n: 1 };
  if (tab.copied.n === 3) show(w, 'highlight');
}
let reopenings = [];
function reopened(w) {
  reopenings = [...reopenings.filter((t) => Date.now() - t < 60000), Date.now()];
  if (reopenings.length >= 3 && w) show(w, 'time-machine');
}
// A tab opened from a link and closed again within seconds, three times
let glances = [];
function closed(w, tab) {
  if (!tab.fromLink || Date.now() - tab.created > 12000) return;
  glances = [...glances.filter((t) => Date.now() - t < 30 * 60000), Date.now()];
  if (glances.length >= 3) show(w, 'peek');
}
const calling = (w) => void show(w, 'call-mute');

settings.on(['hints'], (s) => { if (s.hints === false) for (const w of M.windows) close(w); });

module.exports = { HINTS, calling, close, closed, done, key, layout, opened, reopened, show, switched };
