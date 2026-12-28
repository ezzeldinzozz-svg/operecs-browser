'use strict';

// Link rules: some sites always open in a chosen space, with a chosen account's sign-ins, wherever
// the link came from. A rule is about the site and its subdomains; the most exact one wins.
// It decides where new tabs go (createTab in main.js), and moves an address typed into a tab, or a
// link clicked in one, to a tab of its own when the tab is somewhere else. What a page does by
// itself (sign-in and payment steps going from site to site) is never touched.
// Names from main.js are reached through M (lib/context.js).
//
// settings.linkRules: [{ site, space, account }]: space is a name or null, account an id, USUAL or null

const accounts = require('./accounts');
const { internalName, isWeb, siteOf } = require('./urls');
const { pageOf } = require('./tabs');
const guide = require('./guide');
const M = require('./context');

const MAX = 100;
const USUAL = 'usual'; // the ordinary sign-ins
const text = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;

const valid = (value) =>
  Array.isArray(value) && value.length <= MAX &&
  value.every((r) => r && text(r.site, 200) && /^[^\s/:?#@]+$/.test(r.site) && (r.space === null || text(r.space, 60)) && (r.account === null || text(r.account, 40)) && (r.space || r.account));

const all = () => (M.store && M.store.data.settings.linkRules) || [];
function find(url) {
  const site = isWeb(url) ? siteOf(url) : null;
  if (!site) return null;
  return all().filter((r) => site === r.site || site.endsWith(`.${r.site}`)).sort((a, b) => b.site.length - a.site.length)[0] || null;
}
const applies = (w) => !!w && !w.private && !w.app && !w.agent;

// Where a new tab for this address goes: { space, account }, each undefined when it's not decided.
function placeFor(w, url) {
  const r = applies(w) ? find(url) : null;
  if (!r) return {};
  const known = r.account === USUAL || accounts.get(r.account);
  if (r.space && !w.workspaces.includes(r.space)) w.workspaces.push(r.space);
  return { space: r.space || undefined, account: known ? (r.account === USUAL ? null : r.account) : undefined };
}

// The address is about to open in this tab. If its rule says elsewhere, opens it there instead.
function takeOver(tab, url) {
  const { w } = tab;
  const r = tab.side || tab.burner || !applies(w) ? null : find(url);
  if (!r) return false;
  const here = tab.wc.getURL();
  if (find(here) === r) return false; // it's already on that site: leave it be
  const { space, account } = placeFor(w, url);
  const same = (space === undefined || tab.pinned || (tab.workspace || 'Default') === space) && (account === undefined || (tab.account || null) === account);
  if (same) return false;
  const empty = internalName(here) === 'newtab' && !tab.pinned && tab.wc.navigationHistory.length() <= 1;
  M.createTab(w, url);
  if (empty && w.tabs.length > 1) M.finishCloseTab(tab, null); // the new tab it was typed into
  return true;
}

// A tab that opened in the background in another space: say where it went.
function tell(w, space) {
  M.say(w, `Opened in ${space}`);
}

function save(rules) {
  M.store.data.settings.linkRules = rules;
  if (rules.length) guide.used(null, 'link-rules');
  M.store.save();
}
function set(site, changes) {
  const before = all().find((r) => r.site === site) || { site, space: null, account: null };
  const rule = { ...before, ...changes };
  const rest = all().filter((r) => r.site !== site);
  save(rule.space || rule.account ? [...rest, rule].slice(-MAX) : rest);
}
const accountGone = (id) => save(all().map((r) => (r.account === id ? { ...r, account: null } : r)).filter((r) => r.space || r.account));

const spaceRenamed = (old, name) => all().some((r) => r.space === old) && save(all().map((r) => (r.space === old ? { ...r, space: name } : r)));

const spaces = () => [...new Set(['Default', ...M.windows.filter(applies).flatMap((w) => w.workspaces || []), ...all().map((r) => r.space).filter(Boolean)])];
const info = () => ({ rules: all(), spaces: spaces(), accounts: accounts.list().map(({ id, name, color }) => ({ id, name, color })), usual: USUAL });

function menuFor(w, tab) {
  const { url } = pageOf(tab);
  const site = isWeb(url) ? siteOf(url) : null;
  if (!site || !applies(w)) return [];
  const rule = all().find((r) => r.site === site) || {};
  const pick = (key, value, label) => ({ label, type: 'checkbox', checked: rule[key] === value, click: () => set(site, { [key]: rule[key] === value ? null : value }) });
  const own = accounts.list();
  return [{
    label: `Always Open ${site} In`,
    submenu: [
      { label: 'Workspace', enabled: false },
      ...w.workspaces.map((s) => pick('space', s, s)),
      ...(own.length ? [{ type: 'separator' }, { label: 'Account', enabled: false }, pick('account', USUAL, 'Usual Sign-ins'), ...own.map((a) => pick('account', a.id, a.name))] : []),
      { type: 'separator' },
      { label: 'Link Rules…', click: () => M.createTab(w, 'browser://settings/#link-rules') },
    ],
  }];
}

module.exports = { accountGone, all, find, info, menuFor, placeFor, set, spaceRenamed, takeOver, tell, valid };
