'use strict';

// Safe screen sharing: when a page is about to see your whole screen, or an Operecs window, the names
// and icons of your other tabs, your bookmarks and your suggestions turn into blank blocks, and
// notifications wait. The page only gets its picture once that has been drawn. The names never reach
// the toolbar meanwhile, so nothing can show them by accident (veiled() below, used by sendTabs in
// main.js). Names from main.js are reached through M (lib/context.js).

const notifications = require('./notifications');
const settings = require('./settings');
const split = require('./split');
const { siteOf } = require('./urls');
const guide = require('./guide');
const M = require('./context');

const DRAWN = 420; // how long the curtain takes (ui/call.css)
let share = null; // { tab, kind: 'screen' | 'window' | 'tab', name, own (our window), hide, seen, timer }

const windowId = (id) => String(id || '').split(':')[1];
const reaches = (w) => !!share && (share.kind === 'screen' || (share.kind === 'window' && share.own === w));
// Whether this window must show nothing that isn't meant for the people watching
const veils = (w) => reaches(w) && share.hide;
const veiled = (w, t) => veils(w) && t.id !== w.activeId && t !== share.tab && !split.shows(t);

// The user picked what to share. Resolves when it may start.
async function begin(tab, source) {
  end();
  const kind = source.id.startsWith('screen:') ? 'screen' : source.isTab ? 'tab' : 'window';
  const own = kind === 'window' ? M.windows.find((w) => M.liveWindow(w) && windowId(w.win.getMediaSourceId()) === windowId(source.id)) || null : null;
  const mine = (share = { tab, kind, name: source.name, own, hide: M.store.data.settings.safeSharing !== false, seen: false, since: Date.now() });
  if (share.hide) guide.used(tab.w, 'safe-sharing');
  share.timer = setInterval(() => {
    if (share !== mine) return void clearInterval(mine.timer);
    const on = !tab.wc.isDestroyed() && M.captureState(tab);
    if (on && on.screen) mine.seen = true;
    else if (mine.seen || Date.now() - mine.since > 12000) end();
  }, 1000);
  apply();
  if (M.windows.some(veils)) await new Promise((r) => setTimeout(r, DRAWN));
}
function end() {
  if (!share) return;
  clearInterval(share.timer);
  share = null;
  apply();
}
function apply() {
  const quiet = !!share && share.hide && share.kind === 'screen';
  const missed = notifications.pause('sharing', quiet);
  const w = M.focusedWindow();
  if (missed && w) M.say(w, missed === 1 ? '1 notification came while you shared' : `${missed} notifications came while you shared`);
  for (const x of M.windows) if (M.liveWindow(x) && !x.app) for (const t of x.tabs) if (!t.pending && !t.wc.isDestroyed() && /^browser:/.test(t.wc.getURL())) t.wc.send('veil', veils(x));
  M.sendAll();
}

// What the page reports (capture-preload.js): the sharing has stopped there
function heard(tab, state) {
  if (!share || share.tab !== tab) return;
  if (state.screen) share.seen = true;
  else if (share.seen) end();
}

function toggle() {
  if (!share) return;
  share.hide = !share.hide;
  apply();
}
const stop = () => { if (share && !share.tab.wc.isDestroyed()) M.stopCapture(share.tab, true); end(); };

const state = (w) => (share ? { kind: share.kind, name: share.name, site: siteOf(share.tab.wc.isDestroyed() ? '' : share.tab.wc.getURL()) || '', veiled: veils(w), can: reaches(w) } : null);

function init() {
  settings.on(['safeSharing'], (s) => { if (share) { share.hide = s.safeSharing !== false; apply(); } });
}

module.exports = { begin, end, heard, init, state, stop, toggle, veiled, veils };
