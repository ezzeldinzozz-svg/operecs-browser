'use strict';

// Pop-ups and redirects nobody asked for. Chromium leaves this to the browser around it, so without
// this every window.open() of a page would go through. A page may open one window for each click or
// key press (as in Chrome), and even then not:
//   ad      to an address the ad lists know, by a pop-up or by sending the page itself there
//   other   to another site when the click was on nothing, on a link to somewhere else, or in a frame
//           of a third site; or a pop-up first and the page behind it sent away (a "tab-under")
// What is stopped is told at the end of the address bar, and can be opened from there. Each site can
// be set to allow all or none (the "popups" permission). The link a person clicks always opens.

const adblock = require('../adblock');
const M = require('./context');
const { isWeb, siteOf } = require('./urls');

const ACTIVE_MS = 5000; // how long a click counts, as in Chromium
const UNDER_MS = 1500;
const touches = new WeakMap(); // a page -> { at, link, plain, used }: what its own script saw (capture-preload.js)
const presses = new WeakMap(); // a page -> { at, used, framed }: any real click or key, in its frames too

function watch(wc) {
  const press = () => presses.set(wc, { at: Date.now(), link: '', plain: false, framed: true, used: false });
  wc.on('before-mouse-event', (_e, m) => m.type === 'mouseDown' && press());
  wc.on('before-input-event', (_e, k) => k.type === 'keyDown' && !/^(Shift|Control|Alt|Meta|Escape)/.test(k.key) && press());
}
// In the page itself: a real click or key press, and what was there
function touched(e, info = {}) {
  const wc = e.sender;
  if (e.senderFrame !== wc.mainFrame) return;
  const last = touches.get(wc);
  const now = Date.now();
  // (the click that belongs to this press shares its one window)
  const used = !!(last && info.same && now - last.at < 1500 && last.used);
  touches.set(wc, { at: now, link: typeof info.link === 'string' ? info.link : '', plain: info.plain === true, framed: false, used });
}
// The last one that still counts. A press the page's own script didn't see was in a frame.
function clickIn(wc) {
  const t = touches.get(wc);
  const p = presses.get(wc);
  const last = p && (!t || p.at > t.at) ? p : t;
  return last && Date.now() - last.at < ACTIVE_MS ? last : null;
}

const originOf = (url) => { try { return new URL(url).origin; } catch { return ''; } };
const bare = (url) => String(url).replace(/#.*$/, '').replace(/\/$/, '');
const sameUrl = (a, b) => !!a && bare(a) === bare(b);
const ruleFor = (tab, url) => M.decisionFor(tab, originOf(url), 'popups') || (M.permissionDefault('popups') === 'block' ? 'block' : '');
const listed = (tab, url, page) => M.blockingOnFor(tab.w, siteOf(page)) && siteOf(url) !== siteOf(page) && adblock.isAdPage(url, page);

function whyNot(tab, wc, asked, page) {
  const { url } = asked;
  const click = clickIn(wc);
  if (click && sameUrl(click.link, url)) return null;
  const rule = ruleFor(tab, page);
  if (rule === 'allow') return null;
  if (rule === 'block') return 'block';
  if (!click || click.used) return 'unasked';
  if (!isWeb(url)) return null;
  if (listed(tab, url, page)) return 'ad';
  const to = siteOf(url);
  const frame = (click.framed && asked.referrer && siteOf(asked.referrer.url)) || siteOf(page);
  if (to === siteOf(page) || to === frame) return null;
  const elsewhere = isWeb(click.link) && siteOf(click.link) !== to && !sameUrl(click.link, page);
  if (frame !== siteOf(page)) return 'frame';
  return click.plain || elsewhere ? 'other' : null;
}

function note(tab, url, why) {
  const list = (tab.gated ||= []);
  if (!list.some((x) => x.url === url)) list.push({ url, why });
  if (list.length > 20) list.shift();
  M.sendTabs(tab.w);
}

// A frame opens a third site: was that the link clicked in it (it has the focus then), or its script?
async function linkInFrame(wc, asked) {
  const from = originOf(asked.referrer.url);
  for (const f of wc.isDestroyed() ? [] : wc.mainFrame.framesInSubtree) {
    if (f === wc.mainFrame || originOf(f.url) !== from) continue;
    const link = await f.executeJavaScript("(() => { const a = document.activeElement; return (a && a.closest('a[href]') || {}).href || ''; })()").catch(() => '');
    if (sameUrl(link, asked.url)) return true;
  }
  return false;
}

// window.open() or a link to a new tab. opener: the tab it belongs to
function popup(tab, wc, asked) {
  const page = wc.getURL();
  if (!isWeb(page)) return true;
  const why = whyNot(tab, wc, asked, page);
  if (why === 'frame') {
    linkInFrame(wc, asked).then((yes) => {
      if (!M.getTab(tab.w, tab.id)) return;
      if (yes) M.createTab(tab.w, asked.url, { after: tab, background: asked.disposition === 'background-tab' });
      else note(tab, asked.url, 'other');
    });
    return false;
  }
  if (why) {
    note(tab, asked.url, why);
    return false;
  }
  const click = clickIn(wc);
  if (click && !sameUrl(click.link, asked.url)) {
    click.used = true;
    tab.popped = { at: Date.now() };
  }
  return true;
}
// opened by a page's script, not by the link that was clicked: its way there is watched as well
const scripted = (wc, url) => { const c = clickIn(wc); return !(c && sameUrl(c.link, url)); };

// The page itself is being sent somewhere (will-navigate): true when it isn't let through
function leaving(tab, url) {
  const page = tab.wc.getURL();
  tab.sent = false;
  if (!isWeb(page) || !isWeb(url) || siteOf(url) === siteOf(page)) return false;
  const click = clickIn(tab.wc);
  if (click && (sameUrl(click.link, url) || (isWeb(click.link) && siteOf(click.link) === siteOf(url)))) return false;
  if (ruleFor(tab, page) === 'allow') return false;
  const under = tab.popped && Date.now() - tab.popped.at < UNDER_MS;
  const why = listed(tab, url, page) ? 'ad' : under ? 'other' : '';
  if (why) note(tab, url, why);
  else tab.sent = page; // where it goes on to is looked at too
  return !!why;
}

// …and a server on the way sends it on
function redirected(tab, url) {
  if (!tab.sent || !isWeb(url) || !listed(tab, url, tab.sent)) return false;
  const from = tab.wc.getURL();
  const opener = tab.openedBy && M.getTab(tab.openedBy.w, tab.openedBy.id);
  tab.sent = false;
  if (isWeb(from) || !opener) note(tab, url, 'ad');
  else {
    note(opener, url, 'ad'); // a new tab that would have shown nothing else
    setImmediate(() => M.getTab(tab.w, tab.id) && M.closeTab(tab.w, tab.id));
  }
  return true;
}

function arrived(tab) {
  tab.sent = false;
  tab.gated = [];
}

function setRule(tab, value) {
  const origin = originOf(tab.wc.getURL());
  const all = M.permissionStore(tab);
  const site = (all[origin] ||= {});
  if (value === 'ask') delete site.popups;
  else site.popups = value;
  if (!Object.keys(site).length) delete all[origin];
  if (!tab.w.private && !tab.burner) M.store.save();
}

const short = (url) => M.trimLabel(url.replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, ''), 60);

function menu(w) {
  const tab = M.activeTab(w);
  if (!tab || !tab.gated || !tab.gated.length) return null;
  const page = tab.wc.getURL();
  const now = M.decisionFor(tab, originOf(page), 'popups') || 'ask';
  const rule = (label, value) => ({ label, type: 'radio', checked: now === value, click: () => setRule(tab, value) });
  return [
    { label: 'Stopped on This Page', enabled: false },
    ...tab.gated.slice(-8).map((x) => ({ label: `Open ${short(x.url)}`, click: () => isWeb(x.url) && M.createTab(tab.w, x.url, { after: tab }) })),
    { type: 'separator' },
    { label: `Pop-ups on ${siteOf(page)}`, enabled: false },
    rule('Only What I Ask For', 'ask'),
    rule('Allow All', 'allow'),
    rule('Block All', 'block'),
  ];
}

module.exports = { arrived, leaving, menu, popup, redirected, scripted, touched, watch };
