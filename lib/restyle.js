'use strict';

// Restyle any site: colors, type and spacing of one's own, remembered for the site. The work is done in
// the page by page-tools/restyle.js; this keeps what was chosen and sees that it's worn from the start.
//
// store.data.restyles: { [site]: { theme: { bg, fg, accent } | null, font, size, line, letters, corners, pictures, base } }

const { ipcMain } = require('electron');
const pagetools = require('./pagetools');
const { untraced } = require('./tabs');
const { isWeb, siteOf } = require('./urls');
const M = require('./context');

const all = () => (M.store.data.restyles ||= {});
const get = (url) => (isWeb(url) && Object.hasOwn(all(), siteOf(url)) ? all()[siteOf(url)] : null);

const color = (v) => typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v);
const between = (v, a, b) => Number.isFinite(v) && v >= a && v <= b;
function clean(s) {
  if (!s || typeof s !== 'object') return null;
  const { theme, base } = s;
  const good = (theme === null || (theme && color(theme.bg) && color(theme.fg) && color(theme.accent)))
    && base && color(base.bg) && color(base.fg) && (base.hue === null || between(base.hue, -4, 4))
    && ['page', 'outfit', 'system', 'rounded', 'serif', 'book', 'mono'].includes(s.font)
    && between(s.size, 50, 200) && between(s.line, 50, 250) && between(s.letters, -10, 30) && between(s.corners, -1, 60) && ['full', 'soft', 'grey'].includes(s.pictures);
  return good && { theme: theme && { bg: theme.bg, fg: theme.fg, accent: theme.accent }, font: s.font, size: s.size, line: s.line, letters: s.letters, corners: s.corners, pictures: s.pictures, base: { bg: base.bg, fg: base.fg, hue: base.hue } };
}

function open(w) {
  const tab = M.activeTab(w);
  if (!tab || tab.pending || !isWeb(tab.wc.getURL())) return;
  tab.wc.focus();
  pagetools.start(tab.wc, 'restyle', { site: siteOf(tab.wc.getURL()), style: get(tab.wc.getURL()) });
}

// What a page is told before anything of it is drawn (capture-preload.js): the ground it will have
const groundFor = (url) => { const s = get(url); return s ? { bg: s.theme ? s.theme.bg : null } : null; };
function follow(tab) { // a new page in a tab
  const style = get(tab.wc.getURL());
  if (style) pagetools.start(tab.wc, 'restyled', style).catch(() => {});
}

function init() {
  ipcMain.on('restyle:keep', (e, style) => {
    const tab = pagetools.fromPage(e);
    if (!tab || untraced(tab)) return; // (in a private window or a burner tab it lasts as long as the page)
    const site = siteOf(tab.wc.getURL());
    const next = clean(style);
    if (next) all()[site] = next;
    else delete all()[site];
    M.store.save();
    // the site's other pages follow
    for (const t of M.allTabs()) if (t !== tab && !t.pending && !t.wc.isDestroyed() && !t.w.private && siteOf(t.wc.getURL()) === site) pagetools.start(t.wc, 'restyled', next || {}).catch(() => {});
  });
}

// From an export (lib/backup.js): for the sites that have none here
function restored(styles) {
  const good = Object.entries(styles).filter(([site, style]) => site !== '__proto__' && siteOf(`https://${site}/`) === site && !Object.hasOwn(all(), site) && clean(style));
  for (const [site, style] of good) all()[site] = clean(style);
  return good.length;
}

module.exports = { follow, get, groundFor, init, open, restored };
