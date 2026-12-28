'use strict';

// Around the address bar: the search engine's own suggestions, its right-click menu, going to a tab and
// saving a page. What the box finds is lib/search.js. Names from main.js are reached through M
// (lib/context.js).

const path = require('path');
const fs = require('fs');
const { clipboard, dialog, Menu, session } = require('electron');
const { keywordSearch, resolveInput, searchEngine, searchUrl } = require('./urls');
const M = require('./context');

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

function switchToTab(w, tabId) {
  const tab = M.allTabs().find((t) => t.id === tabId && t.w.private === w.private);
  if (!tab) return;
  M.selectTab(tab.w, tab.id);
  tab.w.win.focus();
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
        if (tab && pasteTarget) M.openHere(tab, pasteTarget);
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

module.exports = { savePageAs, searchSuggestions, showAddressMenu, switchToTab };
