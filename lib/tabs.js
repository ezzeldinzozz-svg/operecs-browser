'use strict';

// What a tab shows. One that came back asleep has an empty page until it's opened; what it will show
// is in tab.pending: { entries: [{ url, title }], index, … } (tabHistory() makes it).

function pageOf(tab) {
  const entry = tab.pending && tab.pending.entries[tab.pending.index];
  if (entry) return { url: entry.url || '', title: entry.title || '' };
  return tab.wc.isDestroyed() ? { url: '', title: '' } : { url: tab.wc.getURL(), title: tab.wc.getTitle() };
}

// Whether there is a page to talk to: not asleep, not closed.
const awake = (tab) => !!tab && !tab.pending && !tab.wc.isDestroyed();

module.exports = { awake, pageOf };
