'use strict';

// Command palette (⌘K): its items, history matches and running a pick
// Split out of main.js; names from main.js are reached through M (lib/context.js).

const historyDb = require('../history-db');
const bookmarks = require('../bookmarks');
const { displayUrl, internalName, isInternalScheme, isWeb, resolveInput, siteOf } = require('./urls');
const { pageOf } = require('./tabs');
const later = require('./later');
const M = require('./context');

// ---------------------------------------------------------------- command palette

// ⌘K: one search box over the browser's commands, open tabs, bookmarks, saved-for-later pages,
// settings sections and history. The toolbar view (#palette in ui/ui.js) ranks and shows them;
// history is searched here as the user types (palette:history).
const PALETTE_SETTINGS = [
  ['general', 'General', ['startup', 'search engine', 'downloads', 'default browser']],
  ['appearance', 'Appearance & Toolbar', ['theme', 'dark mode', 'accent', 'toolbar buttons', 'vertical tabs', 'compact']],
  ['shortcuts', 'Keyboard Shortcuts', ['hotkeys', 'keys']],
  ['privacy', 'Privacy & Security', ['cookies', 'trackers', 'https', 'phishing', 'clear data', 'proxy', 'dns']],
  ['sites', 'Site Settings', ['permissions', 'camera', 'microphone', 'notifications', 'location']],
  ['profiles', 'Profiles', ['people', 'accounts']],
  ['sync', 'Sync & Notes', ['devices', 'backup', 'notes folder', 'satchel']],
  ['remote', 'Phone remote', ['phone', 'remote control', 'shut down', 'sleep timer']],
  ['system', 'System & About', ['update', 'version', 'memory', 'energy']],
];
const PALETTE_SKIP = new Set(['command-palette']);

function paletteItems(w) {
  const commands = [];
  for (const group of M.SHORTCUT_GROUPS) {
    for (const item of group.items) {
      if (PALETTE_SKIP.has(item.id)) continue;
      commands.push({ kind: 'command', id: item.id, title: item.label, sub: group.category, keywords: item.keywords || [], acc: M.getShortcutAccelerator(item.id, item.defaultAcc) || '' });
    }
  }
  for (const [id, title, keywords] of PALETTE_SETTINGS) commands.push({ kind: 'settings', id, title: `Settings: ${title}`, sub: 'Settings', keywords });
  const tabs = [];
  for (const t of M.allTabs()) {
    if (t.w.private !== w.private || t.wc.isDestroyed() || (t.w === w && t.id === w.activeId)) continue;
    const { url, title: name } = pageOf(t);
    const title = name || displayUrl(url);
    if (!title) continue;
    tabs.push({ kind: 'tab', id: t.id, title, sub: displayUrl(url), icon: t.favicon || '' });
  }
  const marks = w.private ? [] : bookmarks.all().slice(0, 2000).map((b) => ({ kind: 'bookmark', id: b.url, title: b.title || displayUrl(b.url), sub: displayUrl(b.url), icon: b.icon || '' }));
  const saved = w.private ? [] : later.list().filter((x) => !x.read).map((x) => ({ kind: 'later', id: x.id, title: x.title || displayUrl(x.url), sub: displayUrl(x.url), icon: x.icon || '' }));
  if (!w.private) {
    for (const r of require('./replay').list()) commands.push({ kind: 'replay', id: r.id, title: r.name, sub: `Repeat \u00b7 ${siteOf(r.url).replace(/^www\./, '')}`, keywords: ['repeat', 'replay', 'run', 'recorded'], acc: r.key ? M.getShortcutAccelerator(`replay-${r.key}`, `Ctrl+Alt+${r.key}`) || '' : '' });
    for (const r of require('./routines').list()) commands.push({ kind: 'routine', id: r.id, title: r.name, sub: 'Start this routine', keywords: ['routine', 'start', 'run'] });
  }
  return { commands, tabs, bookmarks: marks, later: saved, mac: M.isMac };
}

function paletteHistory(w, text) {
  if (w.private || !text || String(text).trim().length < 2) return [];
  return historyDb.pagesMatching(String(text).trim().slice(0, 200), 8).map((p) => ({ kind: 'history', id: p.url, title: p.title || displayUrl(p.url), sub: displayUrl(p.url) }));
}

// newTab: from Step back, where the page you were on stays (unless it's an empty new tab)
function runPaletteItem(w, kind, id, text, newTab = false) {
  const on = M.activeTab(w);
  const where = newTab && !(on && !on.pending && internalName(on.wc.getURL()) === 'newtab') ? 'tab' : undefined;
  if (kind === 'command') return M.runShortcutAction(String(id), w);
  if (kind === 'settings') return M.openSettingsSection(w, String(id));
  if (kind === 'replay') return void require('./replay').play(String(id), { w });
  if (kind === 'routine') return void require('./routines').run(String(id), { byHand: true });
  if (kind === 'tab') return M.switchToTab(w, Number(id));
  if (kind === 'later') return later.open(w, String(id), where);
  if (kind === 'bookmark' || kind === 'history') return isWeb(String(id)) && M.openBookmarkUrl(w, String(id), where);
  if (kind === 'search') {
    // the typed text: an address or a search, like the address bar
    const url = resolveInput(String(text || ''));
    if (url && !isInternalScheme(url)) M.openBookmarkUrl(w, url, where);
  }
}

module.exports = { paletteHistory, paletteItems, runPaletteItem };
