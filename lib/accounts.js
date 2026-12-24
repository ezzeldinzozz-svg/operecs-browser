'use strict';

// Two accounts on one site: a tab can have sign-ins of its own. Each account is a separate cookie
// jar (session) in the profile's folder; history, bookmarks, settings and permissions are shared.
// Extensions only run in ordinary tabs (Electron loads them per session).
// Names from main.js are reached through M (lib/context.js).
//
// store.data.accounts: [{ id, name, color }]. tab.account is an id, saved with the session.

const crypto = require('crypto');
const { session } = require('electron');
const { internalName, isWeb } = require('./urls');
const M = require('./context');

const MAX = 12;
const list = () => (Array.isArray(M.store.data.accounts) ? M.store.data.accounts : (M.store.data.accounts = []));
const get = (id) => (id && list().find((a) => a.id === id)) || null;
const ready = new Map(); // id → session

function sessionFor(id) {
  if (!get(id)) return null;
  if (!ready.has(id)) {
    const ses = session.fromPartition(`persist:account-${id}`);
    M.configureSession(ses);
    ses.protocol.handle('browser', M.serveInternal);
    ready.set(id, ses);
  }
  return ready.get(id);
}
const sessions = () => list().map((a) => sessionFor(a.id));
// Every cookie jar a window's settings and clean-ups are about.
const sessionsOf = (w) => (w && w.private ? [w.ses] : [session.defaultSession, ...sessions()]);

function add(name) {
  if (list().length >= MAX) return null;
  const used = new Set(list().map((a) => a.color));
  const colors = M.PROFILE_COLORS.slice(1); // (the first is the browser's own violet)
  let n = 2;
  while (!name && list().some((a) => a.name === `Account ${n}`)) n++;
  const account = { id: crypto.randomBytes(6).toString('hex'), name: String(name || `Account ${n}`).trim().slice(0, 40), color: colors.find((c) => !used.has(c)) || colors[0] };
  list().push(account);
  M.store.save();
  return account;
}

function update(id, changes = {}) {
  const a = get(id);
  if (!a) return;
  if (typeof changes.name === 'string' && changes.name.trim()) a.name = changes.name.trim().slice(0, 40);
  if (M.PROFILE_COLORS.includes(changes.color)) a.color = changes.color;
  M.store.save();
  M.sendAll();
}

// Signs the account out everywhere: its tabs close and its cookies and site data are deleted.
async function remove(id) {
  const ses = sessionFor(id);
  if (!ses) return;
  for (const t of M.allTabs().filter((x) => x.account === id)) {
    if (t.w.tabs.length === 1) M.createTab(t.w, 'browser://newtab/');
    M.closeTab(t.w, t.id);
  }
  require('./sideapps').accountGone(id);
  require('./linkrules').accountGone(id);
  M.store.data.accounts = list().filter((a) => a.id !== id);
  M.store.save();
  M.sendAll();
  await ses.clearStorageData();
  await ses.clearCache();
  await ses.clearAuthCache();
}

// Opens the tab's page signed in to another account (null: the ordinary sign-ins).
function openIn(w, tab, id) {
  const url = tab.pending ? tab.pending.entries[tab.pending.index].url : tab.wc.getURL();
  return M.createTab(w, isWeb(url) || internalName(url) === 'newtab' ? url : 'browser://newtab/', { after: tab, account: id });
}

function menuFor(w, tab) {
  if (w.private || w.app || w.agent) return [];
  const now = tab.account || null;
  return [{
    label: 'Open with Another Account',
    submenu: [
      ...(now ? [{ label: 'Usual Sign-ins', click: () => openIn(w, tab, null) }] : []),
      ...list().filter((a) => a.id !== now).map((a) => ({ label: a.name, click: () => openIn(w, tab, a.id) })),
      ...(now || list().length ? [{ type: 'separator' }] : []),
      { label: 'New Account', enabled: list().length < MAX, click: () => { const a = add(); if (a) openIn(w, tab, a.id); } },
      ...(list().length ? [{ label: 'Manage Accounts…', click: () => M.createTab(w, 'browser://settings/#accounts') }] : []),
    ],
  }];
}

module.exports = { add, get, list, menuFor, openIn, remove, sessionFor, sessions, sessionsOf, update };
