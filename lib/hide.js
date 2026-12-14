'use strict';

// Hide any element on a site, for good: the picker runs in the page (capture-preload.js); this
// keeps what was hidden and gives each page the CSS that hides it.
// Names from main.js are reached through M (lib/context.js).
//
// settings.hiddenElements: { site: [{ s: CSS selector, p?: path }] }. A selector that only
// says where the element sits (third block of the page…) would hide something else on the site's
// other pages, so it comes with the path it was picked on. Private windows keep theirs in memory.

const { ipcMain } = require('electron');
const { isWeb, siteOf } = require('./urls');
const M = require('./context');

const PER_SITE = 200;
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
// No braces or "<": a selector can't end its rule and start another.
const validRule = (r) => isObject(r) && typeof r.s === 'string' && r.s.length > 0 && r.s.length <= 600 && !/[{}<;@]|\/\*/.test(r.s) && (r.p === undefined || (typeof r.p === 'string' && r.p.length <= 2000));
const validHidden = (v) => isObject(v) && Object.entries(v).every(([site, rules]) => site.length <= 300 && Array.isArray(rules) && rules.length <= PER_SITE && rules.every(validRule));

const saved = () => (M.store.data.settings.hiddenElements ||= {});
function rulesFor(w, site) {
  const own = Object.hasOwn(saved(), site) ? saved()[site] : [];
  return [...own, ...((w.hidden && w.hidden.get(site)) || [])].filter(validRule);
}

// The CSS for a page, or ''.
function cssFor(w, url) {
  if (!isWeb(url)) return '';
  const { pathname } = new URL(url);
  return rulesFor(w, siteOf(url))
    .filter((r) => r.p === undefined || r.p === pathname)
    .map((r) => `${r.s} { display: none !important; }`) // one rule each: a bad selector only loses itself
    .join('\n');
}

const countFor = (w, site) => rulesFor(w, site).length;

// Open pages of the site follow at once.
function refresh(site, isPrivate = null) {
  for (const tab of M.allTabs()) {
    if (tab.pending || tab.wc.isDestroyed() || siteOf(tab.wc.getURL()) !== site) continue;
    if (isPrivate !== null && tab.w.private !== isPrivate) continue;
    refreshTab(tab);
  }
}
function refreshTab(tab) {
  if (isWeb(tab.wc.getURL())) tab.wc.send('hide:css', cssFor(tab.w, tab.wc.getURL()));
}

// The list to change: saved, or a private window's own
function listFor(w, site) {
  if (w.private) {
    w.hidden ||= new Map();
    if (!w.hidden.has(site)) w.hidden.set(site, []);
    return w.hidden.get(site);
  }
  if (!Object.hasOwn(saved(), site)) saved()[site] = [];
  return saved()[site];
}

function changed(w, site) {
  if (!w.private) {
    if (!listFor(w, site).length) delete saved()[site];
    M.store.save();
  }
  refresh(site, w.private ? true : null);
}

// Show everything on the site again.
function clearSite(w, site) {
  if (w && w.private && w.hidden) w.hidden.delete(site);
  delete saved()[site];
  M.store.save();
  refresh(site);
}

function startPicker(w) {
  const tab = M.activeTab(w);
  if (!tab || tab.pending || tab.wc.isDestroyed() || !isWeb(tab.wc.getURL())) return;
  tab.wc.focus();
  tab.wc.send('hide:pick');
}

function init() {
  // Only a tab's own page (its main frame) adds to or takes from its own site's list.
  const from = (e) => {
    const tab = M.tabOfWc(e.sender);
    const site = tab && e.senderFrame && e.senderFrame === e.sender.mainFrame && isWeb(e.senderFrame.url) ? siteOf(e.senderFrame.url) : '';
    return site ? { tab, site } : null;
  };
  ipcMain.on('hide:add', (e, rule) => {
    const at = from(e);
    const r = isObject(rule) ? { s: rule.s, ...(rule.p === undefined ? {} : { p: rule.p }) } : null;
    if (!at || !validRule(r)) return;
    const list = listFor(at.tab.w, at.site);
    if (list.length >= PER_SITE || list.some((x) => x.s === r.s && x.p === r.p)) return;
    list.push(r);
    changed(at.tab.w, at.site);
  });
  ipcMain.on('hide:undo', (e, selector) => {
    const at = from(e);
    if (!at) return;
    const list = listFor(at.tab.w, at.site);
    const i = list.findLastIndex((r) => r.s === selector);
    if (i !== -1) list.splice(i, 1);
    changed(at.tab.w, at.site);
  });
}

module.exports = { clearSite, countFor, cssFor, init, refresh, refreshTab, startPicker, validHidden };
