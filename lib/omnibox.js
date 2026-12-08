'use strict';

// Address bar: suggestions, typed commands, tab search and the address bar's menu
// Split out of main.js; names from main.js are reached through M (lib/context.js).

const path = require('path');
const fs = require('fs');
const { clipboard, dialog, Menu, session } = require('electron');
const historyDb = require('../history-db');
const bookmarks = require('../bookmarks');
const quickAnswers = require('../quick-answers');
const { displayUrl, internalURL, isWeb, keywordSearch, resolveInput, searchEngine, searchUrl } = require('./urls');
const M = require('./context');

// ---------------------------------------------------------------- address bar suggestions

const SUGGESTION_LIMIT = 6;

// Ranks bookmarks and history for what's typed: matches at the start of the host score highest,
// then title/URL matches, weighted by how often and how recently the page was visited.
function suggestions(text) {
  const query = text.trim().toLowerCase();
  if (!query) return { items: [], inline: null };

  const pages = new Map(); // url -> { url, title, visits, last, bookmarked }
  for (const h of historyDb.pagesMatching(query)) {
    pages.set(h.url, { url: h.url, title: h.title, visits: h.visits, last: h.last, bookmarked: false });
  }
  for (const b of bookmarks.all()) {
    const p = pages.get(b.url) || { url: b.url, title: b.title, visits: 0, last: 0 };
    p.bookmarked = true;
    p.title = p.title || b.title;
    pages.set(b.url, p);
  }

  const bare = (u) => u.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
  const now = Date.now();
  const scored = [];
  for (const p of pages.values()) {
    const short = bare(p.url).toLowerCase();
    const title = (p.title || '').toLowerCase();
    let score = 0;
    if (short.startsWith(query)) score = 100;
    else if (short.includes(query)) score = 40;
    else if (title.includes(query)) score = 30;
    else continue;
    const days = (now - p.last) / 86400000;
    score += Math.min(p.visits, 20) * 2 + (p.bookmarked ? 15 : 0) + Math.max(0, 10 - days);
    scored.push({ ...p, score, short });
  }
  scored.sort((a, b) => b.score - a.score);
  const top = scored.slice(0, SUGGESTION_LIMIT);

  // Inline completion: finish the typed text when the best match's address starts with it,
  // completing to the host first (like other browsers) unless the user typed a path.
  let inline = null;
  const best = top[0];
  if (best && best.short.toLowerCase().startsWith(query) && !/\s/.test(query)) {
    const host = best.short.split('/')[0];
    const target = query.includes('/') || host.length <= query.length ? best.short.replace(/\/$/, '') : host;
    if (target.toLowerCase().startsWith(query) && target.length > query.length) inline = target;
  }

  return {
    items: top.map((p) => ({ url: p.url, title: p.title || p.short, display: p.short, bookmarked: !!p.bookmarked })),
    inline,
    answer: quickAnswers.answer(text),
    command: quickAnswers.command(text),
    engine: searchEngine().name,
  };
}

// Suggestions from the search engine, only when the user turned them on and never in private
// windows. Fetched without cookies from a separate in-memory session, so the engine can't tie
// them to a signed-in account.
let suggestSession = null;
const suggestCache = new Map();
async function searchSuggestions(w, text) {
  const query = text.trim();
  const engine = searchEngine();
  if (!M.store.data.settings.searchSuggestions || w.private || !engine.suggest || !query || query.length > 200) return [];
  if (keywordSearch(query)) return []; // meant for another engine; don't send it to this one
  const key = `${engine.name}\n${query.toLowerCase()}`;
  if (suggestCache.has(key)) return suggestCache.get(key);
  suggestSession ||= session.fromPartition('operecs-suggest'); // no "persist:" -> memory only
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const res = await suggestSession.fetch(engine.suggest.replace('%s', encodeURIComponent(query)), {
      credentials: 'omit',
      signal: controller.signal,
    });
    if (!res.ok) return [];
    const data = await res.json();
    const list = Array.isArray(data) && Array.isArray(data[1]) ? data[1] : [];
    const result = list
      .filter((x) => typeof x === 'string' && x.trim() && x.length <= 200 && x.toLowerCase() !== query.toLowerCase())
      .slice(0, 4);
    suggestCache.set(key, result);
    if (suggestCache.size > 200) suggestCache.delete(suggestCache.keys().next().value);
    return result;
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

// Open tabs (same kind of window: normal or private) matching what's typed: "Switch to tab".
function openTabSuggestions(w, text) {
  const q = text.trim().toLowerCase();
  if (q.length < 2) return [];
  const current = M.activeTab(w);
  const results = [];
  for (const win of M.windows.filter((x) => x.private === w.private)) {
    for (const t of win.tabs) {
      if (t === current) continue;
      const entry = t.pending && t.pending.entries[t.pending.index];
      const url = entry ? entry.url : t.wc.getURL();
      const title = (entry ? entry.title : t.wc.getTitle()) || url;
      if (!isWeb(url)) continue;
      if (title.toLowerCase().includes(q) || url.toLowerCase().includes(q)) {
        results.push({ tabId: t.id, title, display: url.replace(/^https?:\/\/(www\.)?/, '') });
      }
    }
  }
  return results.slice(0, 3);
}

function switchToTab(w, tabId) {
  const tab = M.allTabs().find((t) => t.id === tabId && t.w.private === w.private);
  if (!tab) return;
  M.selectTab(tab.w, tab.id);
  tab.w.win.focus();
}

function runAddressCommand(w, id) {
  if (id === 'private') return M.createWindow({ private: true });
  if (id === 'screenshot') return M.takeScreenshot(w, 'visible');
  if (id === 'read-aloud') return M.toggleReadAloud(w);
  if (id === 'translate') return M.toggleTranslatePage(w);
  if (id === 'vertical') {
    M.store.data.settings.verticalTabs = !M.store.data.settings.verticalTabs;
    M.store.save();
    M.windows.forEach((win) => {
      M.layout(win);
      M.sendTabs(win);
    });
    M.buildMenu();
    return;
  }
  if (id === 'split') return M.toggleSplitView(w);
  if (id === 'clear') {
    const url = internalURL('settings') + '#clear';
    const existing = w.tabs.find((t) => t.wc.getURL().startsWith(internalURL('settings')));
    if (existing) {
      M.selectTab(w, existing.id);
      existing.wc.loadURL(url).catch(() => {});
    } else {
      M.createTab(w, url);
    }
    return;
  }
  if (['settings', 'history', 'downloads', 'bookmarks', 'extensions', 'tasks', 'whatsnew', 'shortcuts'].includes(id)) {
    M.openInternalPage(w, id);
  }
}

// Cmd/Ctrl+Shift+A: every open tab, grouped by window.
function showTabSearch(w) {
  const groups = M.windows
    .filter((x) => x.private === w.private && M.liveWindow(x))
    .map((x, i) => [
      ...(i ? [{ type: 'separator' }] : []),
      ...x.tabs.map((t) => {
        const entry = t.pending && t.pending.entries[t.pending.index];
        const title = (entry ? entry.title : t.wc.getTitle()) || displayUrl(entry ? entry.url : t.wc.getURL()) || 'New Tab';
        return { label: M.trimLabel(title, 60), type: 'checkbox', checked: x === w && t.id === w.activeId, click: () => switchToTab(w, t.id) };
      }),
    ]);
  Menu.buildFromTemplate(groups.flat()).popup({ window: w.win });
}

// Right-click in the address bar: the edit menu plus Paste and Go / Paste and Search.
async function showAddressMenu(w) {
  const wc = w.chromeView.webContents;
  const clip = String((await clipboard.readText()) || '').trim(); // async in this Electron
  const pasteTarget = clip ? resolveInput(clip) : null;
  const searches = pasteTarget && pasteTarget.startsWith(searchUrl('').split('?')[0]) && !/^https?:\/\//i.test(clip);
  Menu.buildFromTemplate([
    { label: 'Undo', click: () => wc.undo() },
    { type: 'separator' },
    { label: 'Cut', click: () => wc.cut() },
    { label: 'Copy', click: () => wc.copy() },
    { label: 'Paste', enabled: !!clip, click: () => wc.paste() },
    {
      label: searches ? `Paste and Search` : 'Paste and Go',
      enabled: !!pasteTarget,
      click: () => {
        const tab = M.activeTab(w);
        if (tab && pasteTarget) tab.wc.loadURL(pasteTarget).catch(() => {});
        tab?.wc.focus();
      },
    },
    { type: 'separator' },
    { label: 'Select All', click: () => wc.selectAll() },
  ]).popup({ window: w.win });
}

// Cmd/Ctrl+S: complete web page, single-file archive or PDF, picked by the file type.
async function savePageAs(w) {
  const tab = M.activeTab(w);
  if (!tab || tab.pending) return;
  const title = (tab.wc.getTitle() || 'page').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 100) || 'page';
  const { canceled, filePath } = await dialog.showSaveDialog(w.win, {
    defaultPath: path.join(M.downloadDir(), `${title}.html`),
    filters: [
      { name: 'Web Page, Complete', extensions: ['html'] },
      { name: 'Web Archive (single file)', extensions: ['mhtml'] },
      { name: 'PDF', extensions: ['pdf'] },
    ],
  });
  if (canceled || !filePath) return;
  try {
    if (/\.pdf$/i.test(filePath)) {
      await fs.promises.writeFile(filePath, await tab.wc.printToPDF({ printBackground: true }));
    } else {
      await tab.wc.savePage(filePath, /\.mhtml?$/i.test(filePath) ? 'MHTML' : 'HTMLComplete');
    }
  } catch (err) {
    dialog.showMessageBox(w.win, { type: 'warning', message: "Couldn't save the page.", detail: err.message });
  }
}

module.exports = { openTabSuggestions, runAddressCommand, savePageAs, searchSuggestions, showAddressMenu, showTabSearch, suggestions, switchToTab };
