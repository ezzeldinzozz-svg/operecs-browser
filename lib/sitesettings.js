'use strict';

// Settings for one site (Settings → Sites & Permissions → a site): what it stored, what it may
// do, its zoom, ad blocking and hidden parts; clear its data or reset it all.
// Names from main.js are reached through M (lib/context.js).

const { session } = require('electron');
const M = require('./context');

const hostOf = (s) => {
  try {
    return new URL(s.includes('://') ? s : `https://${s}`).hostname;
  } catch {
    return '';
  }
};
const keyOf = (s) => (hostOf(s) ? M.siteKey(hostOf(s)) : '');
const sesOf = (w) => (w.private ? w.ses : session.defaultSession);

// Every site Operecs knows something about, with what it knows.
async function list(w) {
  const sites = new Map();
  const add = (site, what) => {
    if (!site) return;
    const e = sites.get(site) || { site, cookies: 0, permissions: 0, other: 0 };
    e[what]++;
    sites.set(site, e);
  };
  for (const d of await M.siteDataList(w)) {
    const e = sites.get(d.site) || { site: d.site, cookies: 0, permissions: 0, other: 0 };
    e.cookies += d.cookies;
    sites.set(d.site, e);
  }
  for (const origin of Object.keys(M.permissionStore(w))) add(keyOf(origin), 'permissions');
  if (!w.private) {
    for (const s of Object.keys(M.store.data.zoom || {})) add(keyOf(s), 'other');
    for (const s of M.store.data.adblockAllowlist || []) add(keyOf(s), 'other');
    for (const s of Object.keys(M.store.data.settings.hiddenElements || {})) add(keyOf(s), 'other');
  }
  return [...sites.values()].sort((a, b) => a.site.localeCompare(b.site));
}

const PERMS = () => Object.keys(M.PERM_LABELS).filter((k) => k !== 'top-level-storage-access');

async function details(w, site) {
  const data = (await M.siteDataList(w)).find((d) => d.site === site);
  const perms = M.permissionStore(w);
  const origins = Object.keys(perms).filter((o) => keyOf(o) === site);
  if (!origins.length) origins.push(`https://${site}`);
  const mine = (obj) => Object.keys(obj || {}).filter((s) => keyOf(s) === site);
  const zoom = w.private ? [] : mine(M.store.data.zoom).map((s) => ({ site: s, percent: Math.round(100 * 1.2 ** M.store.data.zoom[s]) }));
  return {
    site,
    cookies: data ? data.cookies : 0,
    permissions: PERMS().map((key) => ({ key, label: (M.PERMISSION_NAMES && M.PERMISSION_NAMES[key]) || M.PERM_LABELS[key], default: M.permissionDefault(key) })),
    origins: origins.map((origin) => ({ origin, decisions: { ...(perms[origin] || {}) } })),
    zoom,
    adblockOff: w.private ? [] : (M.store.data.adblockAllowlist || []).filter((s) => keyOf(s) === site),
    hidden: w.private ? 0 : mine(M.store.data.settings.hiddenElements).reduce((n, s) => n + M.store.data.settings.hiddenElements[s].length, 0),
  };
}

function setPermission(w, origin, key, value) {
  if (!PERMS().includes(key) || !['allow', 'block', 'ask'].includes(value) || origin !== M.originOf(origin)) return;
  const perms = M.permissionStore(w);
  const site = (perms[origin] ||= {});
  if (value === 'ask') delete site[key];
  else site[key] = value;
  if (!Object.keys(site).length) delete perms[origin];
  if (!w.private) M.store.save();
}

// Cookies, storage and cached files of every host of the site.
async function clearData(w, site) {
  await M.removeSiteData(w, site);
  const hosts = new Set([site, `www.${site}`]);
  for (const t of M.allTabs()) if (!t.pending && !t.wc.isDestroyed() && keyOf(t.wc.getURL()) === site) hosts.add(hostOf(t.wc.getURL()));
  const origins = [...hosts].flatMap((h) => [`https://${h}`, `http://${h}`]);
  await sesOf(w).clearData({ dataTypes: ['cache'], origins }).catch(() => {});
}

// Back to how a site Operecs never saw is treated: data, permissions, zoom, ad blocking, hidden parts.
async function reset(w, site) {
  await clearData(w, site);
  const perms = M.permissionStore(w);
  for (const o of Object.keys(perms)) if (keyOf(o) === site) delete perms[o];
  if (!w.private) {
    for (const s of Object.keys(M.store.data.zoom || {})) if (keyOf(s) === site) delete M.store.data.zoom[s];
    M.store.data.adblockAllowlist = (M.store.data.adblockAllowlist || []).filter((s) => keyOf(s) !== site);
    const hidden = M.store.data.settings.hiddenElements || {};
    for (const s of Object.keys(hidden)) if (keyOf(s) === site) delete hidden[s];
    M.store.save();
  }
  for (const t of M.allTabs()) if (!t.pending && !t.wc.isDestroyed() && keyOf(t.wc.getURL()) === site) t.wc.reload();
}

module.exports = { clearData, details, keyOf, list, reset, setPermission };
