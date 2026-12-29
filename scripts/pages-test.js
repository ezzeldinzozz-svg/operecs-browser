'use strict';

// The browser's own pages: every one has an icon wherever its tab shows, opens on its own color (never a
// white flash), and has slim scroll bars; the About page; and "Only the page" (Hide everything).
//   node scripts/pages-test.js            all parts, two at a time
//   node scripts/pages-test.js <part>     icons | about | bare | code

const fs = require('fs');
const path = require('path');
const { ROOT, check, harness, same, sleep } = require('./test-harness');
const { ICONS, pageIcon } = require('../lib/page-icons');

const site = require('http').createServer((_q, r) => r.setHeader('content-type', 'text/html').end('<title>A page</title><body style="background:#cde;height:3000px">hello'));
const t = harness({ file: __filename, ports: 9560, site, parts: { icons, about, bare, code } });

// never seen in a tab: the shelf's and the hints' own small windows, and a redirect to Settings
const NO_TAB = ['shelf', 'hint', 'shortcuts'];

async function icons() {
  const list = /const INTERNAL = new Set\(\[(.*?)\]\)/.exec(fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8'))[1].match(/[a-z]+/g);
  const without = list.filter((n) => !NO_TAB.includes(n) && !pageIcon(n));
  check('every page a tab can show has an icon', without.length === 0, without.join(', '));
  check('and each has its own', new Set(ICONS.map(pageIcon)).size === ICONS.length);

  await t.main(`globalThis.colors = []; const real = E.View.prototype.setBackgroundColor; const spy = function (c) { colors.push(c); return real.call(this, c); };
    E.WebContentsView.prototype.setBackgroundColor = spy; E.nativeTheme.themeSource = 'dark'; return 1`);
  const names = ['settings', 'history', 'downloads', 'about', 'licenses'];
  for (const n of names) await t.open(`browser://${n}/`);
  check('a page of ours opens on its own color', await t.main("return colors.length > 0 && colors.every((c) => c === '#050407')"), await t.main('return colors.join()'));
  const drawn = () => t.ui("return [...document.querySelectorAll('#tablist .tab')].map((e) => (e.querySelector('img') || {}).src || '')");
  const wanted = names.map(pageIcon);
  const all = async () => { const has = await drawn(); return wanted.every((i) => has.includes(i)); };
  check('their icons stand in the tabs', await t.until(all));
  await t.main('M.store.data.settings.verticalTabs = true; M.layout(w); M.sendTabs(w); return 1');
  check('and in the sidebar', await t.until(all));
  await t.main('M.store.data.settings.verticalTabs = false; M.layout(w); M.sendTabs(w); return 1');
  check('Step back and the search box get them too', await t.main(`return w.tabs.filter((x) => x.wc.getURL().startsWith('browser://settings')).every((x) => M.tabIcon(x) === ${JSON.stringify(pageIcon('settings'))})`));

  await t.main('colors.length = 0; return 1');
  const id = await t.open(t.at('a'));
  check('a website stands on white, as sites expect, then on its own color', await t.until(async () => same(await t.main('return [...new Set(colors)]'), ['#ffffff', '#ccddee'])), await t.main('return colors.join()'));
  check('and has no icon of ours', await t.main(`return !${JSON.stringify(ICONS.map(pageIcon))}.includes(M.tabIcon(M.getTab(w, ${id})))`));

  const html = await t.inPage('browser://settings/', "return [getComputedStyle(document.documentElement).scrollbarWidth, !!document.querySelector('link[rel=preload][as=font]')]");
  check('slim scroll bars, and the font is asked for first', same(html, ['thin', true]), html);
}

async function about() {
  await t.main(`const u = req('./updater'); globalThis.st = { status: 'none', checkedAt: Date.now() }; globalThis.asked = 0;
    u.getState = () => st; u.check = async () => { asked++; st = { status: 'checking' }; await sleep(1800); st = { status: 'none', checkedAt: Date.now() }; }; globalThis.said = []; return 1`);
  const url = 'browser://about/';
  await t.open(url);
  const read = (body) => t.inPage(url, body);
  const version = require('../package.json').version;
  check('version, Chromium and Electron', await t.until(() => read(`const f = document.getElementById('facts').textContent; return document.getElementById('version').textContent === 'Version ${version}' && /Chromium \\d+/.test(f) && /Electron \\d+/.test(f)`)));
  check('the letters of the logo are apart, the dot in its place', await t.until(() => read('return letters.length === 7 && !busy && at[0] === 0 && at[1] === 0')));
  await read("document.getElementById('action').click(); return 1");
  check('Check for updates: the dot walks over the letters', await t.until(() => read("return at[1] < 0 && document.getElementById('action').disabled && /Checking/.test(document.getElementById('status').textContent)"), 4000));
  check('and is home again when it has an answer', await t.until(() => read("return !busy && at[0] === 0 && at[1] === 0 && /up to date/.test(document.getElementById('status').textContent)")));
  check('it asked once', (await t.main('return asked')) === 1);
  await t.main("st = { status: 'downloading', version: '9.9.9', progress: 0.5 }; return 1");
  check('a download fills the line', await t.until(() => read("return document.getElementById('line').classList.contains('on') && document.querySelector('#line i').style.transform === 'scaleX(0.5)'")));
  await t.main("st = { status: 'ready', version: '9.9.9' }; return 1");
  check('and then it offers the restart', await t.until(() => read("return /Restart/.test(document.getElementById('action').textContent)")));
  const links = await read("return [...document.querySelectorAll('nav a')].map((a) => a.href)");
  check('links to What’s new, Privacy, Licenses, the website and the source', ['browser://whatsnew', 'browser://privacy', 'browser://licenses', 'https://browser.operecs.com', 'https://github.com/'].every((l) => links.some((x) => x.startsWith(l))), links.join(' '));
}

async function bare() {
  await t.open(t.at('a'));
  await t.main("w.win.setContentSize(1200, 760); globalThis.buttons = true; const real = w.win.setWindowButtonVisibility.bind(w.win); w.win.setWindowButtonVisibility = (v) => { buttons = v; real(v); }; return 1");
  const now = async () => ({ ...(await t.main('const b = tab.view.getBounds(); const [cw, ch] = w.win.getContentSize(); return { whole: b.x === 0 && b.y === 0 && b.width === cw && b.height === ch, buttons }')), bars: await t.ui("return $('toolbar').getBoundingClientRect().bottom > 0") });
  const is = (whole, buttons, bars) => t.until(async () => same(await now(), { whole, buttons, bars }), 4000);
  const press = (id) => t.main(`M.runShortcutAction('${id}', w); return 1`);
  const point = (...at) => t.ui(`${at.map(([x, y]) => `barePointer(${x}, ${y});`).join(' ')} return 1`);

  await press('hide-bars');
  check('Only the page: it fills the window, without bars or window buttons', await is(true, false, false), JSON.stringify(await now()));
  await point([300, 2]);
  await sleep(400);
  check('a pointer that was at the edge already doesn’t call the bars back', await is(true, false, false));
  await point([300, 200], [300, 2]);
  check('at the top edge the bars and the window buttons come out, over the page', await is(true, true, true), JSON.stringify(await now()));
  await point([300, 400]);
  check('and go again', await is(true, false, false), JSON.stringify(await now()));
  await press('command-palette');
  await sleep(500);
  check('the search box opens over the page without the window buttons', (await now()).buttons === false && (await t.main('return w.overlay')));
  await press('command-palette');
  await sleep(400);
  await t.main('w.win.setContentSize(1000, 640); return 1');
  check('a window of another size stays filled', await is(true, false, false));
  await press('hide-bars');
  check('and again: everything is back', await is(false, true, true), JSON.stringify(await now()));
}

// The QR code of the phone remote (sync's has the same style): large, square, black on white
async function code() {
  await t.main(`const r = req('./lib/remote'); let on = null; r.available = async () => true;
    r.startPairing = () => (on = { url: 'https://phone.example/#p=' + 'a'.repeat(43), until: Date.now() + 60000 }) && { ...on, svg: req('./qr').svg(on.url) };
    r.status = () => ({ on: true, phones: [], pairing: on && { waiting: true, until: on.until }, online: true }); return 1`);
  await t.main("M.openSettingsSection(w, 'remote'); return 1");
  const S = 'browser://settings/';
  await t.until(() => t.inPage(S, "return document.getElementById('remote-pair').offsetWidth > 0"));
  await t.inPage(S, "document.getElementById('remote-pair').click(); return 1");
  const drawn = () => t.inPage(S, "const s = document.querySelector('#remote-qr svg'); const r = s.getBoundingClientRect(); return { size: [Math.round(r.width), Math.round(r.height)], line: getComputedStyle(s.querySelector('path')).stroke }");
  const ok = await t.until(async () => { const { size: [x, y], line } = await drawn(); return x >= 160 && x === y && line === 'none'; }, 4000);
  check('the QR code to connect a phone is large enough to scan', !!ok, JSON.stringify(await drawn().catch(() => null)));
  await t.shot('qr-code', S);
}

t.start();
