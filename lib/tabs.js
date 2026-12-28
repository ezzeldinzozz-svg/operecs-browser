'use strict';

// What a tab shows. One that came back asleep has an empty page until it's opened; what it will show
// is in tab.pending: { entries: [{ url, title }], index, … } (tabHistory() makes it).

const { nativeImage } = require('electron');
const historyDb = require('../history-db');
const { pageIcon } = require('./page-icons');
const { internalName, siteOf } = require('./urls');

function pageOf(tab) {
  const entry = tab.pending && tab.pending.entries[tab.pending.index];
  if (entry) return { url: entry.url || '', title: entry.title || '' };
  return tab.wc.isDestroyed() ? { url: '', title: '' } : { url: tab.wc.getURL(), title: tab.wc.getTitle() };
}

// Whether there is a page to talk to: not asleep, not closed.
const awake = (tab) => !!tab && !tab.pending && !tab.wc.isDestroyed();

// Whether nothing may be written down about it: in a private window, or a burner tab (lib/burner.js).
const untraced = (tab) => !!(tab.burner || tab.w.private);

// Its icon, small, to keep in a list (what the site had last, when the tab has none)
function iconFor(tab, url) {
  const own = pageIcon(internalName(url));
  if (own) return own;
  if (tab && tab.favicon && tab.favicon.length < 24000) {
    const img = nativeImage.createFromDataURL(tab.favicon);
    if (!img.isEmpty()) return img.resize({ width: 32, height: 32, quality: 'best' }).toDataURL();
  }
  try {
    return historyDb.siteIcon(siteOf(url)) || '';
  } catch {
    return '';
  }
}

module.exports = { awake, iconFor, pageOf, untraced };
