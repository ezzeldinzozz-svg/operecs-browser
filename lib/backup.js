'use strict';

// Settings → Your data → Restore: puts back what "Export my data" (exportAllData in main.js) saved,
// from its operecs-data.json and the bookmarks.html next to it. Nothing that is here now is
// deleted: history and bookmarks are added to, settings and site permissions replace the same ones.
// Every value is checked, so a damaged or edited file can't put the browser in a broken state.
//
// What people make here (highlights, recordings, looks…) goes along as each module keeps it; `restored`
// in the module checks it and says how many were new.

const { app, dialog } = require('electron');
const fs = require('fs');
const path = require('path');
const settings = require('./settings');
const M = require('./context');
const bookmarks = require('../bookmarks');
const historyDb = require('../history-db');
const { LOCAL_SETTINGS } = require('../sync');
const { isWeb, validCustomEngine } = require('./urls');

const MADE = [ // in this order: a routine may play a recording
  ['marks', () => require('./marks')],
  ['later', () => require('./later')],
  ['restyles', () => require('./restyle')],
  ['spaces', () => require('./spaces')],
  ['layouts', () => require('./arrange')],
  ['replays', () => require('./replay')],
  ['routines', () => require('./routines')],
];
const BY_NAME = ['restyles', 'spaces']; // kept as { name: … }, the others as lists
const made = () => Object.fromEntries(MADE.map(([key]) => [key, M.store.data[key] || (BY_NAME.includes(key) ? {} : [])]));

const MAX_SIZE = 400 * 1024 * 1024;
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const strings = (v) => Array.isArray(v) && v.length <= 5000 && v.every((s) => typeof s === 'string' && s.length <= 300);

// The settings the Settings page doesn't set one by one (the others: valid() in lib/settings.js)
const OTHERS = {
  permissionDefaults: (v) => isObject(v) && Object.entries(v).every(([k, x]) => M.PERMISSION_DEFAULT_KEYS.includes(k) && x === 'block'),
  customEngines: (v) => Array.isArray(v) && v.length <= 100 && v.every((e) => isObject(e) && validCustomEngine(e.name, e.keyword, e.url)),
  hiddenTiles: strings,
  pinnedActions: strings,
  mutedSites: strings,
  awakeSites: strings,
  protocolHandlers: (v) => isObject(v) && Object.entries(v).every(([k, h]) => /^[a-z][a-z0-9+.-]{1,30}$/.test(k) && isObject(h) && isWeb(h.url) && typeof h.host === 'string'),
};

function usableSettings(saved) {
  const defaults = settings.defaults();
  const keys = Object.keys(defaults).filter((k) => !LOCAL_SETTINGS.has(k) && Object.hasOwn(saved, k));
  keys.sort((a, b) => (b === 'customEngines') - (a === 'customEngines')); // the chosen engine may be one of them
  return keys.map((k) => [k, saved[k]]).filter(([k, v]) => k === 'searchEngine' || (Object.hasOwn(OTHERS, k) ? OTHERS[k](v) : v === null ? defaults[k] === null : settings.valid(k, v)));
}

function usablePermissions(saved) {
  return Object.entries(saved)
    .filter(([origin, site]) => M.originOf(origin) === origin && isObject(site))
    .map(([origin, site]) => [origin, Object.fromEntries(Object.entries(site).filter(([k, v]) => Object.hasOwn(M.PERM_LABELS, k) && (v === 'allow' || v === 'block')))])
    .filter(([, site]) => Object.keys(site).length);
}

// What a file holds, or null when it isn't an Operecs export.
function read(file) {
  if (fs.statSync(file).size > MAX_SIZE) return null;
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
  if (!isObject(data) || typeof data.exported !== 'string' || !isObject(data.settings) || !Array.isArray(data.history)) return null;
  const now = Date.now();
  return {
    date: new Date(data.exported),
    history: data.history
      .filter((h) => isObject(h) && typeof h.url === 'string' && /^(https?|file):/i.test(h.url) && h.time > 0 && h.time <= now)
      .map((h) => ({ url: h.url, title: typeof h.title === 'string' ? h.title : '', time: h.time })),
    settings: usableSettings(data.settings),
    permissions: usablePermissions(isObject(data.permissions) ? data.permissions : {}),
    allowlist: strings(data.adblockAllowlist) ? data.adblockAllowlist : [],
    bookmarks: path.join(path.dirname(file), 'bookmarks.html'),
    made: Object.fromEntries(MADE.map(([key]) => [key, data[key]]).filter(([key, v]) => (BY_NAME.includes(key) ? isObject(v) : Array.isArray(v)))),
  };
}

// Bookmarks that aren't here yet, in a "Restored bookmarks" folder.
function addBookmarks(file) {
  if (!fs.existsSync(file) || fs.statSync(file).size > MAX_SIZE) return 0;
  const decode = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const have = new Set(bookmarks.all().map((b) => b.url));
  const missing = fs.readFileSync(file, 'utf8').replace(/<DT><A [^>]*HREF="([^"]*)"[^>]*>[\s\S]*?<\/A>/gi, (tag, href) => (have.has(decode(href)) ? '' : tag));
  return bookmarks.importHtml(missing, 'Restored bookmarks');
}

function apply(found) {
  const added = { history: historyDb.importVisits(found.history), bookmarks: addBookmarks(found.bookmarks) };
  const { searchEngine, ...rest } = Object.fromEntries(found.settings);
  settings.set(rest);
  if (searchEngine && settings.valid('searchEngine', searchEngine)) settings.set({ searchEngine }); // checked now that custom engines are back
  for (const [origin, site] of found.permissions) M.store.data.permissions[origin] = { ...M.store.data.permissions[origin], ...site };
  M.store.data.adblockAllowlist = [...new Set([...M.store.data.adblockAllowlist, ...found.allowlist])];
  added.made = MADE.reduce((n, [key, module]) => n + (found.made[key] ? module().restored(found.made[key]) : 0), 0);
  M.store.save();
  M.rebuildMenuSoon();
  for (const w of M.windows) M.layout(w);
  M.sendAll();
  return added;
}

async function restore(w) {
  const { canceled, filePaths } = await dialog.showOpenDialog(w.win, {
    title: 'Choose operecs-data.json from an export',
    defaultPath: app.getPath('documents'),
    filters: [{ name: 'Operecs data', extensions: ['json'] }],
    properties: ['openFile'],
  });
  if (canceled || !filePaths[0]) return null;
  const found = read(filePaths[0]);
  if (!found) return { error: 'That file isn’t an Operecs export. Choose operecs-data.json from the folder you exported.' };
  const { response } = await dialog.showMessageBox(w.win, {
    type: 'question',
    message: `Restore the data from ${isNaN(found.date) ? 'this file' : found.date.toLocaleDateString()}?`,
    detail: 'History, bookmarks, highlights, saved pages, routines and the like that you don’t have are added. Your settings and site permissions are replaced by the ones in the file.',
    buttons: ['Restore', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
  });
  return response === 0 ? apply(found) : null;
}

module.exports = { made, restore, read, apply };
