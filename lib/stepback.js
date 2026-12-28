'use strict';

// Step back (⇧⌘\, a pinch on the page, or the button at the end of the tab strip): the page shrinks
// into a room where every tab of the space lies, the last used closest. The room is drawn by the
// toolbar's page (ui/room.js); here are its pictures, what it's told about the tabs, and Quiet.
// Names from main.js are reached through M (lib/context.js).

const { systemPreferences } = require('electron');
const pictureFiles = require('./pictures');
const tidy = require('./tidy');
const timeline = require('./timeline');
const { displayUrl, internalName, siteOf } = require('./urls');
const { awake, pageOf } = require('./tabs');
const split = require('./split');
const M = require('./context');

const PICTURE = 720; // px wide: sharp at the size of a front card, on a Retina screen
const OLD_DAYS = 3; // "from days ago": what Quiet puts away

const can = (w) => M.liveWindow(w) && !w.app && !!M.activeTab(w) && !M.activeTab(w).fullscreen;

// ---- pictures of the pages

// The page as it was last on screen, kept with the tab (also the picture beside a pointed-at tab).
async function keepPicture(tab) {
  if (!awake(tab) || !tab.view.getVisible() || !tab.wc.getURL()) return;
  try {
    const img = await tab.wc.capturePage();
    if (!img.isEmpty() && !tab.wc.isDestroyed()) keep(tab, img);
  } catch {
    // the page went away meanwhile
  }
}
function keep(tab, img) {
  const { width, height } = img.getSize();
  const jpeg = (width > PICTURE ? img.resize({ width: PICTURE, quality: 'better' }) : img).toJPEG(82);
  tab.preview = `data:image/jpeg;base64,${jpeg.toString('base64')}`;
  tab.picture = { at: Date.now(), ratio: height / width };
  pictureFiles.save(tab, jpeg).catch((err) => console.warn('Tab picture:', err.message));
  timeline.picture(tab, img);
}

// A page on screen, sharp enough to stand in for itself, and where it is in the window.
async function onScreen(w, tab) {
  const rect = tab.view.getBounds();
  const frame = { id: tab.id, ...rect };
  if (!awake(tab) || tab.wc.isCrashed()) return frame;
  try {
    const img = await Promise.race([tab.wc.capturePage(), new Promise((r) => setTimeout(r, tab.preview ? 150 : 400))]); // (a page that hasn't drawn yet has none)
    if (img && !img.isEmpty()) frame.image = `data:image/jpeg;base64,${img.toJPEG(92).toString('base64')}`;
    else if (tab.preview) frame.image = tab.preview;
  } catch {
    // no picture: a card with its icon and name
  }
  return frame;
}

const shown = (w) => split.ids(w).map((id) => M.getTab(w, id)).filter((t) => t && !t.wc.isDestroyed());
const frames = (w) => shown(w).map((t) => ({ id: t.id, ...t.view.getBounds() }));

// ---- what the room knows

function card(w, t) {
  const { url, title } = pageOf(t);
  const group = t.groupId && (w.groups || []).find((g) => g.id === t.groupId);
  const front = split.shows(t);
  return {
    id: t.id,
    key: t.key,
    title: title || displayUrl(url) || 'New Tab',
    url,
    host: siteOf(url) || (internalName(url) ? 'Operecs' : ''),
    seen: front ? Date.now() : t.lastShown || t.created,
    icon: M.tabIcon(t),
    tint: /^#[0-9a-f]{6}/i.test(t.themeColor || '') ? t.themeColor.slice(0, 7) : '',
    group: group ? { name: group.name, color: group.color } : null,
    sleeping: !!t.pending,
    audible: !t.wc.isDestroyed() && t.wc.isCurrentlyAudible() && !t.wc.isAudioMuted(),
    picture: t.picture ? t.picture.at : 0,
    ratio: t.picture ? t.picture.ratio : 0,
  };
}

const cards = (w) => M.visibleTabs(w).filter((t) => !t.wc.isDestroyed()).map((t) => card(w, t));
const oldOnes = (w) => {
  const here = new Set(M.visibleTabs(w));
  return tidy.old(w, OLD_DAYS).filter((t) => here.has(t));
};

async function open(w) {
  if (!can(w)) return null;
  const pages = await Promise.all(shown(w).map((t) => onScreen(w, t)));
  if (!can(w)) return null;
  w.chromeView.webContents.focus();
  return { ...now(w), frames: pages, natural: natural() };
}
// Does what's on screen go with two fingers ("Natural scrolling")? The Mac's own way unless switched off.
const natural = () => process.platform === 'darwin' && systemPreferences.getUserDefault('com.apple.swipescrolldirection', 'string') !== '0';
const now = (w) => ({ frames: frames(w), cards: cards(w), old: oldOnes(w).map((t) => t.id), canPutBack: !!(w.quieted && w.quieted.length) });

// The kept pictures of these tabs (asked for once per picture: they are large).
const pictures = (w, ids) =>
  (Array.isArray(ids) ? ids : [])
    .map((id) => M.getTab(w, Number(id)))
    .filter((t) => t && t.preview)
    .map((t) => ({ id: t.id, at: t.picture ? t.picture.at : 0, image: t.preview }));

// Resolves once a tab that was asleep has something to show, so its picture can stay until then.
function painted(w, id) {
  const tab = M.getTab(w, Number(id));
  if (!tab || tab.wc.isDestroyed() || !tab.wc.isLoading()) return false;
  return new Promise((resolve) => {
    const { wc } = tab;
    const done = () => {
      clearTimeout(timer);
      if (!wc.isDestroyed()) wc.off('dom-ready', soon);
      resolve(true);
    };
    const soon = () => setTimeout(done, 90);
    const timer = setTimeout(done, 1500);
    wc.once('dom-ready', soon);
  });
}

// ---- Quiet: the tabs not looked at for days go to Tab → Put Away, and can come straight back

async function quiet(w) {
  const before = new Map(w.tabs.map((t, i) => [t.id, { preview: t.preview, picture: t.picture, seen: t.lastShown, index: i }]));
  const kept = await tidy.putAway(w, oldOnes(w));
  w.quieted = kept.map((k) => ({ ...before.get(k.tab), id: k.id }));
  return kept.map((k) => k.tab);
}

function putBack(w) {
  const back = [];
  for (const { id, preview, picture, seen, index } of (w.quieted || []).sort((a, b) => a.index - b.index)) {
    const r = tidy.bringBack(id, true, { w, seen, lazy: true });
    if (!r) continue;
    Object.assign(r.tab, { preview, picture });
    w.tabs.splice(w.tabs.indexOf(r.tab), 1);
    w.tabs.splice(Math.min(index, w.tabs.length), 0, r.tab);
    back.push(r.tab.id);
  }
  w.quieted = null;
  M.normalizeOrder(w);
  M.sendTabs(w);
  return back;
}

const toggle = (w) => M.liveWindow(w) && !w.app && w.chromeView.webContents.send('room:toggle');

const goBack = (w) => M.liveWindow(w) && !w.app && w.chromeView.webContents.send('room:past-open'); // Time machine (lib/timeline.js)

// Fingers pinching together on a page (capture-preload.js), when the page has no use for it itself.
function pinch(wc, by) {
  const tab = M.tabOfWc(wc);
  if (!tab || !Number.isFinite(by) || !shown(tab.w).includes(tab) || !can(tab.w)) return;
  tab.w.chromeView.webContents.send('room:pinch', Math.max(-60, Math.min(60, by)));
}

module.exports = { goBack, keepPicture, now, open, painted, pictures, pinch, putBack, quiet, toggle };
