'use strict';

// The one search box. The address bar, ⌘K, the new tab's box, the launcher and Step back all ask here,
// so the same words find the same things everywhere: open tabs, pages you've been to, bookmarks, pages
// saved for later, notes, commands, settings, recorded tasks, routines, sums, and a task when there's a
// time in it. ui/box.js draws the rows. Names from main.js are reached through M (lib/context.js).
//
// Only one thing differs between the places: whether Enter takes your words as they are (the address
// bar and the new tab: first = 'words') or what fits best (⌘K, the launcher, Step back: 'best').

const historyDb = require('../history-db');
const bookmarks = require('../bookmarks');
const { answer } = require('../quick-answers');
const { matchScore } = require('../ui/match');
const { displayUrl, internalName, keywordSearch, resolveInput, searchEngine, searchUrl, siteOf } = require('./urls');
const { pageOf } = require('./tabs');
const later = require('./later');
const settingsIndex = require('./settings-index');
const notes = require('./notes');
const sharing = require('./sharing');
const today = require('./today');
const todo = require('./todo');
const M = require('./context');

const NOBODY = { private: false, id: null, activeId: null, tabs: [] }; // the launcher: no window in particular
const NAMES = { tab: 'Open tabs', page: 'Pages', command: 'Commands', note: 'Notes', later: 'Saved for later' };
const MOST = { tab: 4, page: 6, command: 5, note: 3, later: 3 };
const HANDY = ['reopen-tab', 'step-back', 'history', 'bookmarks', 'downloads', 'settings']; // before anything is typed
const LEAST = { words: 60, best: 15 }; // how well a command, a note… must fit to be listed
const LOOSE = 40; // below this only some letters fit ("stgs"): good for typos, if nothing fits better

// the pages of Settings; every single setting comes from the page itself (lib/settings-index.js)
const SETTINGS = [
  ['general', 'General', ['startup', 'search engine', 'downloads', 'default browser', 'language']],
  ['appearance', 'Appearance', ['theme', 'dark mode', 'accent', 'toolbar buttons', 'vertical tabs', 'compact']],
  ['tabs', 'Tabs', ['memory', 'sleep', 'put away', 'energy']],
  ['features', 'Features', ['shelf', 'video', 'launcher', 'calls', 'screenshots']],
  ['shortcuts', 'Keyboard Shortcuts', ['hotkeys', 'keys']],
  ['privacy', 'Privacy', ['security', 'cookies', 'trackers', 'https', 'phishing', 'proxy', 'dns']],
  ['sites', 'Sites', ['permissions', 'camera', 'microphone', 'notifications', 'location']],
  ['data', 'History and Data', ['clear data', 'delete history', 'time machine']],
  ['agents', 'AI Agents', ['claude', 'mcp']],
  ['profiles', 'Profiles and Autofill', ['people', 'accounts', 'addresses']],
  ['sync', 'Sync and Notes', ['devices', 'backup', 'notes folder', 'satchel']],
  ['remote', 'Phone Remote', ['phone', 'remote control', 'shut down', 'sleep timer']],
  ['system', 'System and About', ['update', 'version', 'import', 'export']],
];
// the box itself, and the numbered ones (tabs and recorded tasks have rows of their own)
const NOT_LISTED = /^(command-palette|focus-address|launcher|(tab|replay)-\d)$/;

// ---------------------------------------------------------------- what there is

// "CmdOrCtrl+Shift+T" → ['⇧', '⌘', 'T'], in the order macOS writes them
function keysOf(acc) {
  if (!acc) return [];
  const mac = M.isMac;
  const names = { CmdOrCtrl: mac ? '⌘' : 'Ctrl', CommandOrControl: mac ? '⌘' : 'Ctrl', Cmd: '⌘', Command: '⌘', Shift: mac ? '⇧' : 'Shift', Alt: mac ? '⌥' : 'Alt', Option: mac ? '⌥' : 'Alt', Ctrl: mac ? '⌃' : 'Ctrl', Control: mac ? '⌃' : 'Ctrl', Plus: '+', Backspace: mac ? '⌫' : 'Backspace', Left: '←', Right: '→', Up: '↑', Down: '↓' };
  const keys = acc.split('+').map((k) => names[k] || k);
  const order = '⌃⌥⇧⌘';
  return mac ? keys.sort((a, b) => (order.includes(a) ? order.indexOf(a) : 9) - (order.includes(b) ? order.indexOf(b) : 9)) : keys;
}

function commands(own) {
  const list = [];
  for (const group of M.SHORTCUT_GROUPS) {
    for (const c of group.items) {
      if (!NOT_LISTED.test(c.id)) list.push({ kind: 'command', id: c.id, title: c.label, sub: '', keywords: c.keywords || [], keys: keysOf(M.getShortcutAccelerator(c.id, c.defaultAcc)) });
    }
  }
  for (const [id, title, keywords] of SETTINGS) list.push({ kind: 'settings', id, title, sub: 'Settings', keywords: [`settings ${title}`, ...keywords] });
  for (const { id, title, page, keywords } of settingsIndex.all()) list.push({ kind: 'settings', id, title, sub: `Settings, ${page}`, keywords: keywords.map((k) => k.toLowerCase()) });
  list.push({ kind: 'inside', id: 'whatsnew', title: 'What’s New', sub: '', keywords: ["what's new", 'release notes', 'changelog', 'latest version'] });
  list.push({ kind: 'inside', id: 'about', title: 'About Operecs', sub: '', keywords: ['version', 'chromium', 'check for updates', 'source code'] });
  if (!own) return list;
  for (const r of require('./replay').list()) list.push({ kind: 'replay', id: r.id, title: r.name, sub: siteOf(r.url) || '', keywords: ['repeat', 'replay', 'run', 'recorded'], keys: r.key ? keysOf(M.getShortcutAccelerator(`replay-${r.key}`, `Ctrl+Alt+${r.key}`)) : [] });
  for (const r of require('./routines').list()) list.push({ kind: 'routine', id: r.id, title: r.name, sub: 'Routine', keywords: ['routine', 'start', 'run'] });
  return list;
}

const short = (u) => u.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
// An address the way it reads: "example.com/my page"
function place(url) {
  const shown = short(displayUrl(url)).replace(/\/$/, '');
  try {
    return decodeURI(shown);
  } catch {
    return shown;
  }
}

// Every other open tab of this kind of window (a private window finds its own kind only), the one
// you were in last first
function tabs(w) {
  const list = [];
  for (const t of M.allTabs()) {
    if (t.w.private !== w.private || t.wc.isDestroyed() || (t.w === w && t.id === w.activeId)) continue;
    const { url, title } = pageOf(t);
    const name = title || displayUrl(url);
    if (name && internalName(url) !== 'newtab') list.push({ kind: 'tab', id: t.id, title: name, sub: place(url), url, icon: M.tabIcon(t), seen: w === NOBODY && t.w.activeId === t.id ? Date.now() : t.lastShown || 0 });
  }
  return list.sort((a, b) => b.seen - a.seen);
}

const saved = () => later.list().filter((x) => !x.read).map((x) => ({ kind: 'later', id: x.id, title: x.title || place(x.url), sub: place(x.url), url: x.url, icon: x.icon || '' }));

// Notes are files, which other apps may change too: read again when the last look is a few seconds old
let shelf = { at: 0, list: null };
function allNotes() {
  if (Date.now() - shelf.at > 4000) shelf = { at: Date.now(), list: notes.list().catch(() => []) };
  return shelf.list;
}
const plain = (text) => text.replace(/[#>*`_[\]-]+/g, ' ').replace(/\s+/g, ' ').trim();
function noteRow(n, q = '') {
  const text = plain(n.text);
  const at = q ? text.toLowerCase().indexOf(q) : -1;
  return { kind: 'note', id: n.file, title: n.title, sub: at > 40 ? `…${text.slice(at - 24, at + 70)}` : text.slice(0, 90) };
}

// Pages from history and bookmarks. The start of the address counts most, then its middle and the
// title; how often and how lately you were there decides between them.
function pages(q) {
  const words = q.split(/\s+/);
  const known = new Map();
  // (the database looks for one piece; the longest word finds the fewest pages)
  for (const h of historyDb.pagesMatching(words.length > 1 ? [...words].sort((a, b) => b.length - a.length)[0] : q)) known.set(h.url, { url: h.url, title: h.title, visits: h.visits, last: h.last });
  for (const b of bookmarks.all()) {
    const p = known.get(b.url) || { url: b.url, title: b.title, visits: 0, last: 0 };
    known.set(b.url, { ...p, title: p.title || b.title, marked: true, icon: b.icon });
  }
  const now = Date.now();
  const list = [];
  for (const p of known.values()) {
    const address = short(p.url).toLowerCase();
    const title = (p.title || '').toLowerCase();
    const [rank, score] = address.startsWith(q) ? [100, 88]
      : address.includes(q) && (q.length > 1 || matchScore(address, q) >= 70) ? [40, 50]
      : title.includes(q) && (q.length > 1 || matchScore(title, q) >= 70) ? [30, matchScore(title, q) >= 70 ? 66 : 45]
      : words.length > 1 && words.every((x) => address.includes(x) || title.includes(x)) ? [25, 48]
      : [0, 0];
    if (!rank) continue;
    const habit = Math.min(p.visits, 20) * 2 + (p.marked ? 15 : 0) + Math.max(0, 10 - (now - p.last) / 86400000);
    list.push({ ...p, rank: rank + habit, score: score + habit / 10 });
  }
  return list.sort((a, b) => b.rank - a.rank);
}
const pageRow = (p) => ({ kind: 'page', id: p.url, url: p.url, title: p.title || short(p.url), sub: place(p.url), marked: !!p.marked, forget: p.marked ? '' : p.url, icon: p.icon || historyDb.siteIcon(siteOf(p.url)) || '', score: p.score });

// Finishes what is typed when the best page's address starts with it: its site first, the rest of the
// address once a path is being typed
function finish(best, q) {
  if (!best || /\s/.test(q) || !short(best.url).toLowerCase().startsWith(q)) return '';
  const address = short(best.url).replace(/\/$/, '');
  const host = address.split('/')[0];
  const whole = q.includes('/') || host.length <= q.length ? address : host;
  return whole.length > q.length ? whole : '';
}

const when = (due) => new Date(due).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

// ---------------------------------------------------------------- finding

// w: the window that asks (or NOBODY). first: 'words' | 'best'. complete: may the box finish the address
// (while typing on). only: 'tab' lists the open tabs alone. Resolves to { inline, tasks, rows }: the
// finished address, whether a task can be added, and rows of { kind, id, title, sub, icon, keys, section,
// score, forget (a page that can be taken out of the history) }.
async function find(w, said, { first = 'words', complete = false, only = '' } = {}) {
  const text = String(said || '').trim().slice(0, 2000);
  const q = text.toLowerCase();
  const veiled = sharing.veils(w); // others are watching: nothing that says what you have
  const own = !w.private && !veiled; // notes, saved pages, tasks and routines stay out of private windows
  if (only === 'tab') return { rows: veiled ? [] : fitting(tabs(w), q, 1).slice(0, 80).map((r) => ({ ...r, section: NAMES.tab })) };
  if (!q) return { rows: idle(w, own, veiled) };

  const keyword = keywordSearch(text);
  const engine = keyword ? keyword.engine.name : searchEngine().name;
  const goes = !keyword && resolveInput(text);
  const address = !!goes && goes !== searchUrl(text);
  const found = veiled ? [] : pages(q);
  const inline = complete && text === said ? finish(found[0], q) : '';
  const ends = inline || (address ? short(text).replace(/\/$/, '') : '');
  const same = ends && found.find((p) => short(p.url).replace(/\/$/, '').toLowerCase() === ends.toLowerCase());
  const go = {
    kind: 'go', id: inline || text, address: address || !!inline, title: inline || (keyword ? keyword.query : text),
    sub: address || inline ? (same && same.title) || '' : `Search ${engine}`,
    icon: ends && !veiled ? historyDb.siteIcon(siteOf(`https://${ends}`)) || '' : '',
    forget: inline && !found[0].marked ? found[0].url : '',
    score: first === 'words' ? 1000 : address ? 200 : inline ? 97 : 59,
  };

  const least = q.length < 2 ? 60 : LEAST[first]; // (one letter fits everywhere: only where a word begins)
  const open = veiled || (first === 'words' && q.length < 2) ? [] : fitting(tabs(w), q, q.length < 2 ? 46 : 30).slice(0, MOST.tab);
  const taken = new Set([ends.toLowerCase(), ...open.map((r) => short(r.url).replace(/\/$/, '').toLowerCase())]);
  const fresh = (r) => !taken.has(short(r.url).replace(/\/$/, '').toLowerCase());
  const lists = {
    tab: open,
    page: found.filter(fresh).slice(0, MOST.page).map(pageRow),
    command: first === 'words' && q.length < 3 ? [] : fitting(commands(own), q, least).slice(0, MOST.command),
    later: own ? fitting(saved(), q, Math.max(least, 30)).filter(fresh).slice(0, MOST.later) : [],
    note: own && q.length > 1 ? (await allNotes()).map((n) => ({ ...noteRow(n, q), score: Math.max(matchScore(n.title, q), n.text.toLowerCase().includes(q) ? 42 : 0) })).filter((r) => r.score >= Math.max(least, 30)).sort((a, b) => b.score - a.score).slice(0, MOST.note) : [],
  };
  if (Object.values(lists).flat().some((r) => r.score >= LOOSE)) lists.command = lists.command.filter((r) => r.score >= LOOSE);
  const groups = [[go], ...Object.entries(lists).filter(([, list]) => list.length).map(([kind, list]) => list.map((r) => ({ ...r, section: NAMES[kind] })))];
  const sum = answer(text);
  if (sum) groups.push([{ kind: 'answer', id: sum.text, title: sum.title, sub: sum.asked, score: first === 'words' ? 900 : 300 }]);
  if (own) {
    const task = todo.parse(text.slice(0, 500));
    if (task.due || w === NOBODY) groups.push([{ kind: 'task', id: '', title: task.text, sub: task.due ? when(task.due) : 'A task without a time', score: !task.due ? 1 : first === 'words' ? 58 : 150 }]);
  }
  // (below your words, what's open already comes before the pages you'd have to load)
  const worth = ([r]) => r.score + (first === 'words' && r.kind === 'tab' ? 15 : 0);
  const rows = groups.sort((a, b) => worth(b) - worth(a)).flat();
  return { inline: rows[0].kind === 'go' ? inline : '', tasks: own, rows }; // (the field says what Enter does)
}

const fitting = (list, q, least) => (!q ? list : list
  .map((r) => ({ ...r, score: Math.max(matchScore(r.title, q), matchScore(r.sub, q) * 0.6, ...(r.keywords || []).map((k) => matchScore(k, q) * 0.68)) })) // (a name counts more than what it's also called)
  // (to do something comes before how it's set: “bookmarks” shows them)
  .map((r) => (r.kind === 'settings' ? { ...r, score: Math.min(r.score, 68.5 + r.score / 200) } : r))
  .filter((r) => r.score >= least)
  .sort((a, b) => b.score - a.score));

// Nothing typed yet: the tabs you were in last (Enter goes back to the one before), what waits to be
// read, and a few commands
function idle(w, own, veiled) {
  const all = commands(false);
  return [
    ...(veiled ? [] : tabs(w).slice(0, 5).map((r) => ({ ...r, section: 'Go back to' }))),
    ...(own ? saved().slice(0, 3).map((r) => ({ ...r, section: NAMES.later })) : []),
    ...HANDY.map((id) => all.find((c) => c.id === id)).filter(Boolean).map((r) => ({ ...r, section: NAMES.command })),
  ];
}

// ---------------------------------------------------------------- doing

// tab: the page the box belongs to. how: 'tab' opens pages in a tab of their own (a new tab page that
// is still empty is used up first).
function run(w, tab, { kind, id, text } = {}, how = '') {
  const blank = tab && !tab.pending && internalName(tab.wc.getURL()) === 'newtab';
  const go = (url) => {
    if (!url) return;
    if (tab && (how !== 'tab' || blank)) M.openHere(tab, url);
    else M.createTab(w, url);
  };
  if (kind === 'go') return go(resolveInput(String(text ?? id)));
  if (kind === 'search') return go(searchUrl(String(id).trim()));
  if (kind === 'page') return go(resolveInput(String(id)));
  if (kind === 'later') return later.open(w, String(id), how === 'tab' && !blank ? 'tab' : undefined);
  if (kind === 'tab') return M.switchToTab(w, Number(id));
  if (kind === 'command') return M.runShortcutAction(String(id), w);
  if (kind === 'settings') return M.openSettingsSection(w, String(id));
  if (kind === 'inside') return M.INTERNAL.has(String(id)) ? M.openInternalPage(w, String(id)) : undefined;
  if (kind === 'replay') return void require('./replay').play(String(id), { w });
  if (kind === 'routine') return void require('./routines').run(String(id), { byHand: true });
  if (kind === 'note') return today.openNote(w, String(id));
}

// A task from what is typed; tells the box what it became
function addTask(w, text) {
  if (w.private) return null;
  const task = todo.add(String(text || '').slice(0, 500));
  return task && { text: task.text, when: task.due ? when(task.due) : '' };
}

// A look at a row before you go there: the tab as it was last on screen, the note, the saved page
async function peek(w, kind, id) {
  if (sharing.veils(w)) return null;
  if (kind === 'tab') {
    const t = M.allTabs().find((x) => x.id === Number(id) && x.w.private === w.private);
    return t && t.preview ? { image: t.preview } : null;
  }
  if (w.private) return null;
  if (kind === 'note') {
    const n = (await allNotes()).find((x) => x.file === String(id));
    return n && n.text.trim() ? { text: n.text.trim().slice(0, 700) } : null;
  }
  if (kind === 'later') {
    const s = await later.story(String(id));
    if (!s) return null;
    const picture = await later.pictureOf(String(id), 0).catch(() => null);
    return { image: picture ? `data:image/jpeg;base64,${picture.toString('base64')}` : '', text: s.excerpt, note: [s.site || siteOf(s.url), s.minutes && `${s.minutes} min`].filter(Boolean).join(' · ') };
  }
  return null;
}

// ⌘K (and ⇧⌘A, which only lists tabs). On a new tab its own box is the one that opens.
function show(w, only = '') {
  const tab = M.activeTab(w);
  if (!only && !w.overlay && tab && !tab.pending && internalName(tab.wc.getURL()) === 'newtab') {
    tab.wc.focus();
    return tab.wc.send('box:open');
  }
  w.chromeView.webContents.focus();
  w.chromeView.webContents.send('palette:show', only);
}

module.exports = { NOBODY, addTask, find, peek, run, show };
