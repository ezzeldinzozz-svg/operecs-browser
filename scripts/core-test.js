'use strict';

// What everything else leans on: forgetting history, tabs moved about, what pages are told and see,
// settings changed and reset. In throwaway profiles against a local site. Run after `npm run build`:
//   node scripts/core-test.js   (or one part: forgetting, tabs, pages, settings)

const fs = require('fs');
const http = require('http');
const path = require('path');
const { check, harness, same, sleep } = require('./test-harness');

const ICON = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const site = http.createServer((req, res) => {
  if (req.url === '/icon.png') return res.writeHead(200, { 'content-type': 'image/png' }).end(ICON);
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(`<!doctype html><title>${req.url.slice(1)}</title><link rel="icon" href="/icon.png"><body style="background:#246">${req.url}`);
});
const t = harness({ file: __filename, ports: 9760, site, parts: { forgetting, tabs, pages, settings } });
const titles = () => t.main('return M.visibleTabs(w).map((x) => x.wc.getTitle())');
const H = "const H = req('./history-db');";

// Two files that need each other: one of them gets the other before it's ready, without its functions
function circles() {
  const needs = new Map();
  const read = (file) => {
    if (needs.has(file)) return;
    needs.set(file, []);
    for (const [, to] of fs.readFileSync(file, 'utf8').matchAll(/^(?:const|let) [^=]*= require\('(\.[^']+)'\)/gm)) {
      const next = require.resolve(path.resolve(path.dirname(file), to));
      if (next.endsWith('.js')) needs.get(file).push(next), read(next);
    }
  };
  read(path.join(__dirname, '..', 'main.js'));
  const found = [];
  const walk = (file, way) => {
    if (way.includes(file)) return void found.push([...way.slice(way.indexOf(file)), file].map((f) => path.basename(f, '.js')).join(' > '));
    if (!done.has(file)) for (const next of needs.get(file)) walk(next, [...way, file]);
    done.add(file);
  };
  const done = new Set();
  for (const file of needs.keys()) walk(file, []);
  return { found, files: needs.size };
}

async function forgetting() {
  const { found, files } = circles();
  check('no two files need each other to start', files > 60 && !found.length, found.join(', ') || `${files} files`);

  const known = () => t.main(`${H} return { visits: H.count(), icons: ['one.localhost', 'two.localhost'].filter((s) => H.siteIcon(s)), closed: w.closedTabs.length }`);
  const one = await t.open(t.at('one', '/a'));
  await t.open(t.at('two', '/b'));
  check('visits and the sites’ icons are kept', await t.until(async () => same(await known(), { visits: 2, icons: ['one.localhost', 'two.localhost'], closed: 0 })), JSON.stringify(await known()));
  await t.main(`M.closeTab(w, ${one}); return 1`);
  await t.until(async () => (await known()).closed === 1);
  await t.main("M.forgetHistory({ op: 'site', site: 'one.localhost' }); return 1");
  check('forgetting a site forgets its pages, its icon and its closed tabs, and only its own', same(await known(), { visits: 1, icons: ['two.localhost'], closed: 0 }), JSON.stringify(await known()));

  // a window closed a moment ago holds addresses too
  await t.main(`const x = M.createWindow({ empty: true }); x.win.setOpacity(0); M.createTab(x, ${JSON.stringify(t.at('three', '/c'))}); return x.id`);
  await t.until(() => t.main(`${H} return H.count() === 2`));
  await t.main('M.windows.find((x) => x !== w).win.close(); return 1');
  const reopenable = () => t.main("const find = (m) => m.items.flatMap((i) => [i, ...(i.submenu ? find(i.submenu) : [])]); return find(E.Menu.getApplicationMenu()).some((i) => i.label === 'Reopen Closed Window' && i.enabled)");
  check('a closed window can be reopened', await t.until(async () => (await t.main('return M.windows.length === 1')) && (await reopenable())));
  await t.main("M.store.data.settings.pinnedTiles = [{ url: 'http://two.localhost/', title: 'Two' }]; for (const x of [...w.tabs]) if (/localhost/.test(x.wc.getURL())) M.closeTab(w, x.id); return 1");
  await sleep(300);
  await t.main("await M.clearBrowsingData(w, { range: 'all', history: true }); return 1");
  const after = await known();
  check('clearing all of it leaves no page, closed tab or closed window', after.visits === 0 && after.closed === 0 && (await t.until(async () => !(await reopenable()))), JSON.stringify(after));
  check('…and only the icons of what you keep (a site on the new tab page)', same(after.icons, ['two.localhost']), after.icons.join());

  // the site a host belongs to, for cookies and permissions
  const sites = await t.main("return ['mail.abc.de', 'www.bmw.de', 'news.bbc.co.uk', 'a.b.shop.com.eg', 'foo.github.io', '.Example.com', '127.0.0.1', 'localhost'].map(req('./lib/urls').siteKey)");
  check('subdomains belong to their site, whatever the country', same(sites, ['abc.de', 'bmw.de', 'bbc.co.uk', 'shop.com.eg', 'foo.github.io', 'example.com', '127.0.0.1', 'localhost']), sites.join(' '));
  await t.main("const c = E.session.defaultSession.cookies; for (const url of ['https://mail.abc.de/', 'https://www.abc.de/', 'https://other.de/']) await c.set({ url, name: 'x', value: '1' }); return 1");
  check('site data is listed once per site', same(await t.main('return (await M.siteDataList(w)).map((s) => s.site)'), ['abc.de', 'other.de']));
  await t.main("await M.removeSiteData(w, 'abc.de'); return 1");
  check('…and removed for all of it', same(await t.main('return (await M.siteDataList(w)).map((s) => s.site)'), ['other.de']));
}

async function tabs() {
  // tabs of another workspace come first in the window's list, but aren't in the strip
  const ids = {};
  for (const n of ['x', 'y', 'a', 'b', 'c', 'd']) ids[n] = await t.open(t.at('m', `/${n}`));
  await t.main(`for (const id of [${ids.x}, ${ids.y}]) { const x = M.getTab(w, id); x.workspace = 'Other'; w.tabs.splice(w.tabs.indexOf(x), 1); w.tabs.unshift(x); } M.sendTabs(w); return 1`);
  const strip = async () => (await titles()).filter((n) => /^[a-d]$/.test(n)).join('');
  await t.ui(`browserAPI.moveTab(${ids.a}, ${ids.c}, true); return 1`);
  check('a tab dropped behind another lands there, with tabs in other workspaces', (await t.until(async () => (await strip()) === 'bcad')) === true, await strip());
  await t.ui(`browserAPI.moveTab(${ids.d}, ${ids.b}); return 1`);
  check('…and before the first', (await t.until(async () => (await strip()) === 'dbca')) === true, await strip());

  // a tab leaves its group and its split view when it moves to a window of its own
  await t.main(`w.groups = [{ id: 'g', name: 'Group', color: 'blue', collapsed: false }]; M.getTab(w, ${ids.b}).groupId = 'g'; M.selectTab(w, ${ids.c}); req('./lib/split').toggle(w, ${ids.a}); return 1`);
  check('two tabs side by side, one tab in a group', await t.main(`return w.activeId === ${ids.c} && w.splits.length === 1 && M.getTab(w, ${ids.a}).view.getVisible() && w.groups.length === 1`));
  await t.main(`M.moveTabToNewWindow(M.getTab(w, ${ids.c})); for (const x of M.windows) x.win.setOpacity(0); return 1`);
  check('moving one half to a new window leaves the other half open, alone', await t.main(`return w.activeId === ${ids.a} && !w.splits.length && M.windows.length === 2`));
  await t.main(`const other = M.windows.find((x) => x !== w); M.adoptTab(other, ${ids.b}); return 1`);
  check('a group goes with its last tab', await t.main('return w.groups.length === 0'));
  check('…which the other window has, at the end', same(await t.main("return M.windows.find((x) => x !== w).tabs.map((x) => x.wc.getTitle())"), ['c', 'b']));
  // the last tab of this workspace leaves: the window doesn't jump to another workspace
  await t.main(`for (const x of [...M.visibleTabs(w)]) if (x.id !== ${ids.a}) M.closeTab(w, x.id); return 1`);
  await t.until(() => t.main('return M.visibleTabs(w).length === 1'));
  await t.main(`M.adoptTab(M.windows.find((x) => x !== w), ${ids.a}); return 1`);
  check('when a workspace’s last tab leaves, a new tab opens in it', await t.until(() => t.main("return M.visibleTabs(w).length === 1 && M.activeTab(w).wc.getURL().startsWith('browser://newtab')")));
}

async function pages() {
  const FACTS = `
    const c = Object.assign(document.createElement('canvas'), { width: 64, height: 32 }); const x = c.getContext('2d');
    x.fillStyle = '#336699'; x.fillRect(0, 0, 64, 32); x.fillStyle = '#fff'; x.fillText('Operecs', 4, 20);
    const gl = document.createElement('canvas').getContext('webgl'); const info = gl && gl.getExtension('WEBGL_debug_renderer_info');
    const own = (o, k) => { const d = Object.getOwnPropertyDescriptor(o, k); return Function.prototype.toString.call(d.get || d.value); };
    const sum = (s) => { let h = 0; for (const n of s) h = (h * 31 + (typeof n === 'string' ? n.charCodeAt(0) : n)) | 0; return h; };
    return {
      picture: sum(c.toDataURL()), again: sum(c.toDataURL()), pixels: sum(x.getImageData(0, 0, 64, 32).data), few: [...x.getImageData(0, 0, 2, 2).data.slice(0, 4)].join(),
      late: (() => { const k = document.createElement('canvas'); k.width = k.height = 64; k.toDataURL(); return !!k.getContext('webgl'); })(),
      chip: gl && info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : '', cores: navigator.hardwareConcurrency,
      code: [[CanvasRenderingContext2D.prototype, 'getImageData'], [HTMLCanvasElement.prototype, 'toDataURL'], [WebGLRenderingContext.prototype, 'getParameter'], [AudioBuffer.prototype, 'getChannelData'],
        [Navigator.prototype, 'hardwareConcurrency'], [MediaDevices.prototype, 'getUserMedia'], [MediaDevices.prototype, 'getDisplayMedia'], [Permissions.prototype, 'query'], [Notification, 'requestPermission']]
        .filter(([o, k]) => !/^function [\\w ]*\\(\\) \\{ \\[native code\\] \\}$/.test(own(o, k))).map(([, k]) => k),
      ownMedia: Object.keys(navigator.mediaDevices).join(),
      gpc: navigator.globalPrivacyControl, notifications: Notification.permission,
      asked: await Promise.all(['notifications', 'camera', 'geolocation'].map(async (name) => (await navigator.permissions.query({ name })).state)),
    };`;
  const facts = async (host, path) => {
    await t.open(t.at(host, path));
    return t.inPage(t.at(host, path), FACTS);
  };
  const one = await facts('one', '/1');
  const same1 = await facts('one', '/2');
  const two = await facts('two', '/1');
  check('one site sees the same canvas each time', one.picture === one.again && one.picture === same1.picture && one.pixels === same1.pixels);
  check('another site sees a different one', one.picture !== two.picture && one.pixels !== two.pixels);
  check('a few pixels are read exactly', one.few === '51,102,153,255', one.few);
  check('reading an empty canvas doesn’t spoil it for 3D', one.late === true);
  const apple = process.platform === 'darwin' && process.arch === 'arm64';
  check(apple ? 'the graphics chip isn’t named' : 'the graphics chip is one this computer can have', apple ? /Apple M1, Unspecified Version|^$/.test(one.chip) : !/Apple M\d/.test(one.chip), one.chip);
  check('…nor the number of processors', one.cores === 8, String(one.cores));
  check('everything Operecs replaces looks built in', one.code.length === 0 && one.ownMedia === '', `${one.code.join()} ${one.ownMedia}`);
  check('pages are told not to sell your data', one.gpc === true);
  check('permissions you haven’t decided on can be asked for', one.notifications === 'default' && same(one.asked, ['prompt', 'prompt', 'prompt']), JSON.stringify([one.notifications, one.asked]));

  await t.main("M.store.data.permissions['" + t.at('two', '').slice(0) + "'] = { notifications: 'block', camera: 'block' }; return 1");
  const refused = await facts('two', '/3');
  check('…and ones you refused can’t', refused.notifications === 'denied' && same(refused.asked, ['denied', 'denied', 'prompt']), JSON.stringify([refused.notifications, refused.asked]));

  await t.main("M.store.data.adblockAllowlist = ['one.localhost']; return 1");
  const trusted = await facts('one', '/4');
  check('a site with blocking switched off sees the canvas as it is', trusted.picture !== one.picture && trusted.few === one.few);
  await t.main("req('./lib/settings').set({ fingerprintingProtection: false, gpc: false }); return 1");
  const off = await facts('two', '/5');
  check('with the protection off, so does every site', off.picture === trusted.picture && off.pixels === trusted.pixels);
  check('…and Global Privacy Control follows its switch', off.gpc === undefined, String(off.gpc));
}

async function settings() {
  const S = "const S = req('./lib/settings');";
  const now = (...keys) => t.main(`return ${JSON.stringify(keys)}.map((k) => M.store.data.settings[k])`);
  await t.open('browser://settings/');
  const page = (body) => t.inPage('browser://settings/', body);
  await page("await browserAPI.setSetting('theme', 'purple'); await browserAPI.setSetting('historyKeepDays', '7'); await browserAPI.setSetting('installedApps', []); await browserAPI.setSetting('__proto__', {}); return 1");
  check('a value a setting can’t have is refused', same(await now('theme', 'historyKeepDays'), ['system', await t.main(`${S} return S.defaults().historyKeepDays`)]));
  await page("await browserAPI.setSetting('showHomeButton', true); return 1");
  check('the home button’s switch and the toolbar’s agree', (await t.main(`${S} return S.toolbarButtons().home`)) === true);
  await page("await browserAPI.setSetting('toolbarButtons', { home: false }); return 1");
  check('…both ways', same(await now('showHomeButton'), [false]));

  await t.main(`${S} S.set({ theme: 'light', verticalTabs: true, agentAccess: true, showBookmarksBar: true, spellcheck: false }); M.store.data.settings.notesFolder = '/tmp/notes'; M.store.data.settings.installedApps = [{ id: 'kept', title: 'Kept', url: 'https://kept.example/' }]; return 1`);
  const state = () => t.main("return { theme: E.nativeTheme.themeSource, agent: req('./agent').connection().on, spelling: E.session.defaultSession.isSpellCheckerEnabled(), side: M.activeTab(w).view.getBounds().x > 100 }");
  check('settings take effect as they change', await t.until(async () => same(await state(), { theme: 'light', agent: true, spelling: false, side: true })), JSON.stringify(await state()));
  await page('await browserAPI.resetSettings(); return 1');
  check('…and as they’re reset, all of them', await t.until(async () => same(await state(), { theme: 'system', agent: false, spelling: true, side: false })), JSON.stringify(await state()));
  check('a reset keeps your installed apps and where your notes are', same(await t.main('const s = M.store.data.settings; return [s.notesFolder, s.installedApps.length]'), ['/tmp/notes', 1]));
}

t.start();
