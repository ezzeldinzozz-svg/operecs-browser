'use strict';

// Burner tab: a tab with cookies, site data and permissions of its own, in memory only. Nothing it
// does is written down, and closing it burns all of it: the page itself goes up in flames
// (ui/burner.js) and says what was forgotten. Links opened from it stay with it; the fire waits for
// the last of them. Names from main.js are reached through M (lib/context.js).
//
// tab.burner: { id, ses, tabs, permissions, sites } — the jar, shared by the tabs that came from it.
// What must not remember a tab asks untraced(tab) in lib/tabs.js.

const { nativeTheme, session } = require('electron');
const { awake, pageOf } = require('./tabs');
const { internalName, isWeb, siteOf } = require('./urls');
const M = require('./context');

// Its pages are the browser's own; the new tab page is told what it is in.
async function serve(request) {
  const answer = await M.serveInternal(request);
  if (!/^browser:\/\/newtab\/?([?#]|$)/.test(request.url)) return answer;
  return new Response((await answer.text()).replace('<body>', '<body class="burner">'), { headers: answer.headers });
}

const jars = new Set();
let next = 1;

const may = (w) => !!w && M.liveWindow(w) && !w.private && !w.app && !w.agent;
const sessions = () => [...jars].map((j) => j.ses);

function make() {
  const ses = session.fromPartition(`burner-${next}`, { cache: false }); // no "persist:": in memory
  M.configureSession(ses);
  ses.protocol.handle('browser', serve);
  const jar = { id: next++, ses, tabs: new Set(), permissions: {}, sites: new Set(), popups: 0 };
  jars.add(jar);
  return jar;
}

// The jar of a new tab: its opener's, a new one, or none.
function jarFor(w, asked, opener, url) {
  if (!may(w)) return null;
  if (asked) return make();
  return (asked === undefined && opener && opener.burner && (isWeb(url) || internalName(url) !== 'newtab') && opener.burner) || null;
}

function open(w, url = 'browser://newtab/', after = null) {
  if (!may(w)) w = M.showBrowser();
  return M.createTab(w, url, { after, burner: true });
}

const visited = (tab, url) => { if (tab.burner && isWeb(url)) tab.burner.sites.add(siteOf(url)); };

// ---- the fire

const lit = new Map(); // tab → the window its picture is over

// Its picture is laid over the page before the page goes, so that nothing shows in between.
async function light(tab) {
  const { w } = tab;
  if (tab.id !== w.activeId || !awake(tab) || !M.liveWindow(w) || !w.win.isVisible() || w.win.isMinimized() || w.overlay || nativeTheme.prefersReducedMotion) return;
  const box = tab.view.getBounds();
  const image = await Promise.race([tab.wc.capturePage().catch(() => null), new Promise((r) => setTimeout(r, 500, null))]);
  if (!image || image.isEmpty() || tab.wc.isDestroyed() || !M.liveWindow(w)) return;
  const up = new Promise((r) => (w.burnerDrawn = r));
  lit.set(tab, w);
  w.chromeView.webContents.send('burner:light', { id: tab.id, png: image.toJPEG(88), box });
  await Promise.race([up, new Promise((r) => setTimeout(r, 700))]);
}
const drawn = (w) => { if (w.burnerDrawn) { w.burnerDrawn(); w.burnerDrawn = null; } };

// "Stay" on a page that asked: the picture goes away again.
function stay(tab) {
  const w = lit.get(tab);
  if (!w) return;
  lit.delete(tab);
  tab.lighting = false;
  if (M.liveWindow(w)) w.chromeView.webContents.send('burner:stay');
}

const count = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;

// Its tab is gone. The last one of a jar takes everything with it.
async function gone(tab) {
  const jar = tab.burner;
  if (!jar) return;
  const w = lit.get(tab);
  lit.delete(tab);
  jar.tabs.delete(tab);
  const last = !jar.tabs.size;
  const say = (ashes) => { if (w && M.liveWindow(w)) w.chromeView.webContents.send('burner:burn', ashes); };
  if (!last) return say(null);
  jars.delete(jar);
  const cookies = await jar.ses.cookies.get({}).catch(() => []);
  if (w) say({ sites: jar.sites.size, cookies: cookies.length });
  else if (M.liveWindow(tab.w)) M.say(tab.w, jar.sites.size ? `Forgotten: ${count(jar.sites.size, 'site')}, ${count(cookies.length, 'cookie')}` : 'Burner tab forgotten'); // (closed from behind, or without motion)
  M.store.data.downloads = M.store.data.downloads.filter((d) => d.burner !== jar.id || d.state === 'progressing');
  M.sendAll();
  await Promise.all([jar.ses.clearStorageData(), jar.ses.clearCache(), jar.ses.clearAuthCache()].map((p) => p.catch(() => {})));
  await jar.ses.closeAllConnections().catch(() => {});
}

// ---- menus

const linkMenu = (tab, url) => (may(tab.w) && !tab.burner ? [{ label: 'Open Link in Burner Tab', click: () => open(tab.w, url, tab) }] : []);
function menuFor(w, tab) {
  if (!may(w)) return [];
  const { url } = pageOf(tab);
  if (tab.burner) return isWeb(url) ? [{ label: 'Open as an Ordinary Tab', click: () => M.createTab(w, url, { after: tab, burner: false }) }] : [];
  return isWeb(url) ? [{ label: 'Open in a Burner Tab', click: () => open(w, url, tab) }] : [];
}

module.exports = { drawn, gone, jarFor, light, linkMenu, menuFor, open, sessions, stay, visited };
