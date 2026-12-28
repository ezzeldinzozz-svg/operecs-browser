'use strict';

// Memory saver: putting background tabs to sleep.
// Names from main.js are reached through M (lib/context.js).
//
// A sleeping tab keeps its history in tab.pending (like a restored tab) and its page is closed,
// which gives the memory back (about 50 MB for a small page, hundreds for a big one). In its
// place is a new empty page, which has no process until something loads. Selecting the tab loads
// it again, with its history and where it was scrolled to.

const { execFile } = require('child_process');
const os = require('os');
const { ipcMain, powerMonitor } = require('electron');
const { isWeb, siteOf } = require('./urls');
const split = require('./split');
const M = require('./context');

const MINUTE = 60000;
// With memory short or many tabs open, tabs go to sleep after this long instead.
const SOON = 5 * MINUTE;
// Background tabs kept loaded, by how much memory the computer has.
const GB = os.totalmem() / 1024 ** 3;
const KEEP_LOADED = GB <= 9 ? 8 : GB <= 18 ? 14 : 25;

function sleepTab(tab) {
  const history = M.tabHistory(tab);
  if (!history || tab.pending) return;
  // Chromium's own record of each page brings back the scroll position. Kept in memory only:
  // tabHistory leaves it out of the saved session, as it can hold what was typed into forms.
  const states = new Map(tab.wc.navigationHistory.getAllEntries().map((e) => [e.url, e.pageState]));
  tab.pending = { entries: history.entries.map((e) => (states.get(e.url) ? { ...e, pageState: states.get(e.url) } : e)), index: history.index };
  const { view, wc } = tab;
  M.openPage(tab);
  if (wc.isAudioMuted()) tab.wc.setAudioMuted(true);
  tab.media = null;
  tab.floating = '';
  tab.capture.clear();
  tab.w.win.contentView.removeChildView(view);
  wc.close();
  M.layout(tab.w);
  M.sendTabs(tab.w);
}

// "Keep This Site Awake" (tab menu): quiet chats and dashboards that must not go to sleep.
const awakeSites = () => M.store.data.settings.awakeSites || [];
function toggleSiteAwake(tab) {
  const site = siteOf(tab.wc.getURL());
  if (!site) return;
  M.store.data.settings.awakeSites = awakeSites().includes(site) ? awakeSites().filter((s) => s !== site) : [...awakeSites(), site];
  M.store.save();
}

function canSleep(tab) {
  const w = tab.w;
  return (
    !w.app &&
    !w.agent &&
    !tab.device &&
    !tab.shot &&
    !(w.recording && w.recording.tab === tab) &&
    tab.id !== w.activeId &&
    !split.shows(tab) &&
    !tab.pending &&
    !tab.pinned &&
    !tab.burner &&
    !tab.closing &&
    !tab.wc.isDestroyed() &&
    !awakeSites().includes(siteOf(tab.wc.getURL())) &&
    !tab.wc.isCurrentlyAudible() &&
    !(tab.floating && tab.media === 'playing') && // its video plays in the floating window
    !tab.wc.isDevToolsOpened() &&
    !M.captureState(tab) &&
    !tab.prompts.length &&
    !tab.auth.length &&
    isWeb(tab.wc.getURL())
  );
}

// ---- unfinished writing: a tab with something typed and not sent stays awake

// capture-preload.js remembers the fields the user typed in and says whether any still has text.
let nextAsk = 1;
const asks = new Map(); // id -> resolve
function typedIn(tab) {
  const frames = tab.wc.mainFrame.framesInSubtree;
  return Promise.all(
    frames.map(
      (frame) =>
        new Promise((resolve) => {
          const id = nextAsk++;
          const done = (value) => {
            clearTimeout(timer);
            asks.delete(id);
            resolve(value);
          };
          const timer = setTimeout(() => done(false), 800);
          asks.set(id, done);
          try {
            frame.send('typed:ask', id);
          } catch {
            done(false); // the frame went away
          }
        }),
    ),
  ).then((answers) => answers.some(Boolean));
}

// ---- when

// Is the computer short of memory? macOS says so itself (2 = warning, 4 = critical).
function memoryShort() {
  if (process.platform === 'darwin') {
    return new Promise((resolve) => {
      execFile('/usr/sbin/sysctl', ['-n', 'kern.memorystatus_vm_pressure_level'], { timeout: 3000 }, (err, out) => resolve(!err && Number(out) >= 2));
    });
  }
  const { free, total } = process.getSystemMemoryInfo();
  return Promise.resolve(free / total < 0.1);
}

// The tabs that should go to sleep now, longest unused first.
function tabsToSleep({ short, onBattery, now = Date.now(), keep = KEEP_LOADED }) {
  const s = M.store.data.settings;
  let limit = s.memorySaver ? (s.memorySaverMinutes || 15) * MINUTE : Infinity;
  // Energy saver: on battery, idle tabs sleep after 10 minutes (even with memory saver off).
  if (onBattery && s.energySaver) limit = Math.min(limit, 10 * MINUTE);
  const idle = (t) => now - (t.lastShown || t.created || now);
  const loaded = M.allTabs().filter(canSleep).sort((a, b) => idle(b) - idle(a));
  const extra = s.memorySaver ? (short ? loaded.length : Math.max(0, loaded.length - keep)) : 0;
  return loaded.filter((t, i) => idle(t) > (i < extra ? Math.min(limit, SOON) : limit));
}

let busy = false;
async function tick() {
  if (!M.store || busy) return;
  const { memorySaver, energySaver } = M.store.data.settings;
  if (!memorySaver && !energySaver) return;
  busy = true;
  try {
    const tabs = tabsToSleep({ short: memorySaver && (await memoryShort()), onBattery: powerMonitor.isOnBatteryPower() });
    for (const tab of tabs) {
      if ((await M.unsavedTabs([tab])).length || (await typedIn(tab))) continue;
      if (canSleep(tab)) sleepTab(tab); // (nothing changed while asking)
    }
  } finally {
    busy = false;
  }
}

function init() {
  ipcMain.on('typed:answer', (_e, id, typed) => {
    const done = asks.get(id);
    if (done) done(typed === true);
  });
  setInterval(() => tick().catch((err) => console.warn('Memory saver:', err.message)), MINUTE).unref();
}

module.exports = { awakeSites, canSleep, init, sleepTab, tabsToSleep, toggleSiteAwake, typedIn };
