'use strict';

// The guide's memory and its "Try it" buttons (pages/guide.*, pages/features.js has the features).
//
// store.data.tried: { feature id: when it was first used }. Only the names of features, on this computer;
// nothing from private windows.

const { FEATURES } = require('../pages/features.js');
const { isWeb, siteOf } = require('./urls');
const M = require('./context');

const byId = new Map(FEATURES.map((f) => [f.id, f]));
const byCommand = new Map(FEATURES.flatMap((f) => [f.cmd, ...(f.also || [])].filter(Boolean).map((cmd) => [cmd, f.id])));

const all = () => (M.store.data.tried && typeof M.store.data.tried === 'object' ? M.store.data.tried : (M.store.data.tried = {}));
const tried = (id) => Object.hasOwn(all(), id);
function used(w, id) {
  if (!byId.has(id) || tried(id) || (w && w.private)) return;
  all()[id] = Date.now();
  M.store.save();
}
const usedCommand = (w, cmd) => used(w, byCommand.get(cmd));
// …or with a button of the toolbar (lib/ipc.js)
const CHANNELS = new Map(Object.entries({
  'notes:toggle': 'notes', 'later:toggle': 'save-later', 'later:paper': 'paper', 'side:apps': 'side-apps', 'split:toggle': 'arrange', 'split:set': 'arrange',
  'room:open': 'step-back', 'room:past': 'time-machine', 'reader:toggle': 'reader', 'page:screenshot': 'screenshot', 'device:toggle': 'device-mode', 'hide:pick': 'hide-element',
  'media:tools': 'video-tools', 'shared:start': 'share-space', 'check:run': 'page-check',
}));
const usedChannel = (w, channel) => CHANNELS.has(channel) && used(w, CHANNELS.get(channel));

// The page a tool would start on: the web page looked at last in this window
const onThisComputer = (url) => /^(localhost|127\.0\.0\.1|\[::1\]|.+\.(localhost|test|local))$/.test(new URL(url).hostname);
function pageFor(w, on) {
  const url = (t) => (t.pending ? t.pending.url || '' : t.wc.isDestroyed() ? '' : t.wc.getURL());
  const fit = M.visibleTabs(w).filter((t) => isWeb(url(t)) && (on !== 'local' || onThisComputer(url(t))));
  return fit.sort((a, b) => (b.id === w.activeId) - (a.id === w.activeId) || (b.lastShown || 0) - (a.lastShown || 0))[0] || null;
}
function state(w) {
  const name = (on) => {
    const t = w && pageFor(w, on);
    return t ? siteOf(t.pending ? t.pending.url : t.wc.getURL()).replace(/^www\./, '') : null;
  };
  return { tried: FEATURES.map((f) => f.id).filter(tried), total: FEATURES.length, page: name('page'), local: name('local') };
}

// Starts it where it works. { need } says what has to be open first.
async function tryIt(w, id) {
  const f = byId.get(String(id));
  if (!f || !M.liveWindow(w)) return null;
  if (f.go) {
    const [, section] = /^browser:\/\/settings\/#(.+)$/.exec(f.go) || [];
    if (section) M.openSettingsSection(w, section);
    else M.createTab(w, f.go);
    return {};
  }
  if (!f.cmd) return null;
  if (f.on) {
    const tab = pageFor(w, f.on);
    if (!tab) return { need: f.on };
    M.selectTab(w, tab.id);
    // it may have been asleep
    for (let i = 0; i < 60; i++) {
      const now = M.getTab(w, tab.id);
      if (!now || w.activeId !== tab.id) return {};
      if (!now.pending && !now.wc.isDestroyed() && !now.wc.isLoadingMainFrame()) break;
      await new Promise((r) => setTimeout(r, 150));
    }
  }
  M.runShortcutAction(f.cmd, w);
  return {};
}

module.exports = { FEATURES, state, tried, tryIt, used, usedChannel, usedCommand };
