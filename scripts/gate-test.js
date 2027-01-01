'use strict';

// Pop-ups and redirects nobody asked for (lib/gate.js), extensions under their button, and the thin
// sidebar.  node scripts/gate-test.js [gate | extensions | sidebar | asks]   (after `npm run build`)

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { check, harness, same, sleep } = require('./test-harness');

// One thing for every trick, 40 px high each, in this order
const PAGE = (at) => `<!doctype html><title>Films</title><style>body{margin:0;font:14px system-ui}body>*{display:block;box-sizing:border-box;width:400px;height:40px;margin:0;padding:0;border:0}</style>
<button onclick="window.open('${at('login', '/in')}','x','width=420,height=400')">Sign in</button>
<button onclick="window.open('${at('spam', '/ad')}')">Play</button>
<div id="none">nothing here</div>
<a href="${at('films', '/two')}" onclick="event.preventDefault();window.open('${at('other', '/b')}')">Episode 2</a>
<a href="${at('spam', '/wanted')}" target="_blank">An ad I want</a>
<button onclick="window.open('${at('other', '/c')}');window.open('${at('other', '/d')}')">Two</button>
<button onclick="location.href='${at('spam', '/away')}'">Sent away</button>
<button onclick="location.href='${at('other', '/hop')}'">Sent on</button>
<button onclick="window.open('${at('films', '/copy')}');location.href='${at('other', '/under')}'">Under</button>
<button onclick="location.href='${at('login', '/fine')}'">Pay</button>
<iframe src="${at('frame', '/frame')}"></iframe>
<script>none.addEventListener('click', () => window.open('${at('other', '/a')}'))</script>`;
const asked = []; // [address, the browser's name]
const site = http.createServer((q, s) => {
  asked.push([q.url, q.headers['user-agent']]);
  s.setHeader('content-type', 'text/html');
  if (q.url.startsWith('/file/')) { s.setHeader('content-type', 'application/octet-stream'); s.setHeader('content-disposition', `attachment; filename="${q.url.slice(6)}"`); return s.end('x'.repeat(2000)); }
  if (q.url === '/hop') { s.writeHead(302, { location: t.at('spam', '/end') }); return s.end(); }
  s.end(q.url === '/films' ? PAGE(t.at) : q.url === '/frame' ? `<style>body{margin:0}button{width:150px;height:40px;float:left;border:0}</style><button onclick="window.open('${t.at('frame', '/own')}')">Own</button><button onclick="window.open('${t.at('third', '/x')}')">Third</button><a style="float:left;height:40px" target="_blank" href="${t.at('third', '/linked')}">Link</a>` : `<title>${q.url}</title><p>${q.headers.host}${q.url}`);
});

async function gate() {
  await t.main("req('./adblock').isAdPage = (u) => new URL(u).hostname.startsWith('spam.'); return 1");
  const id = await t.open(t.at('films', '/films'));
  const now = () => t.main(`const it = M.getTab(w, ${id}); return { url: it.wc.getURL().replace(/.*\\/\\//, '').replace('.localhost', '').replace(/:\\d+/, ''), gated: (it.gated || []).map((x) => x.why), tabs: w.tabs.filter((x) => x.id !== ${id}).map((x) => x.wc && x.wc.getURL().replace(/.*\\/\\//, '').replace('.localhost', '').replace(/:\\d+/, '')).filter((u) => u && !u.startsWith('newtab')), windows: E.BrowserWindow.getAllWindows().filter((x) => x.webContents.getURL().includes('login')).length }`);
  const click = (n, x = 40) => t.click(t.at('films', '/films'), x, n * 40 + 20);
  const back = async () => {
    await t.main(`for (const x of [...w.tabs]) if (x.id !== ${id} && x.wc && /localhost/.test(x.wc.getURL())) M.closeTab(w, x.id); for (const x of E.BrowserWindow.getAllWindows()) if (x.webContents.getURL().includes('login')) x.destroy(); M.selectTab(w, ${id}); const wc = M.getTab(w, ${id}).wc; await wc.loadURL('${t.at('films', '/films')}'); return 1`);
    await sleep(700);
  };
  const after = async (n, x) => { await back(); await click(n, x); await sleep(900); return now(); };
  const stays = 'films/films';

  await sleep(300);
  await t.main(`await M.getTab(w, ${id}).wc.executeJavaScript("window.open('${t.at('other', '/nobody')}'); 1"); return 1`);
  await sleep(500);
  let x = await now();
  check('a pop-up without a click is stopped', same([x.gated, x.tabs], [['unasked'], []]), JSON.stringify(x));
  check('…and the address bar says so', (await t.ui("const b = document.getElementById('gated'); return !b.hidden && b.textContent.trim()")) === '1');
  await t.shot('gated');
  x = await after(0);
  check('a sign-in window opens', x.windows === 1 && !x.gated.length, JSON.stringify(x));
  x = await after(1);
  check('an ad in a new tab doesn’t', same([x.gated, x.tabs], [['ad'], []]), JSON.stringify(x));
  x = await after(2);
  check('nor another site from a click on nothing', same([x.gated, x.tabs], [['other'], []]), JSON.stringify(x));
  x = await after(3);
  check('nor another site than the link’s', same([x.gated, x.tabs], [['other'], []]), JSON.stringify(x));
  x = await after(4);
  check('the link you click opens, whatever it is', same([x.gated, x.tabs], [[], ['spam/wanted']]), JSON.stringify(x));
  x = await after(5);
  check('one click, one window', same([x.gated, x.tabs], [['unasked'], ['other/c']]), JSON.stringify(x));
  x = await after(6);
  check('the page isn’t sent to an ad', x.url === stays && same(x.gated, ['ad']), JSON.stringify(x));
  x = await after(7);
  check('…nor by way of another site', x.url === stays && same(x.gated, ['ad']), JSON.stringify(x));
  x = await after(8);
  check('nor swapped behind a pop-up', x.url === stays && same([x.gated, x.tabs], [['other'], ['films/copy']]), JSON.stringify(x));
  x = await after(9);
  check('a page may go to another site', x.url === 'login/fine' && !x.gated.length, JSON.stringify(x));
  x = await after(10, 40);
  check('a frame opens its own site', same([x.gated, x.tabs], [[], ['frame/own']]), JSON.stringify(x));
  x = await after(10, 190);
  check('…but not a third one', same([x.gated, x.tabs], [['other'], []]), JSON.stringify(x));

  x = await after(10, 310);
  check('…unless you click a link to it there', same([x.gated, x.tabs], [[], ['third/linked']]), JSON.stringify(x));
  x = await after(10, 190);

  const items = await t.main("return req('./lib/gate').menu(w).filter((i) => i.label).map((i) => i.label)");
  check('what was stopped can be opened, and the site allowed', /^Open third\.localhost/.test(items[1]) && items.includes('Allow All'), JSON.stringify(items));
  await t.main("req('./lib/gate').menu(w).find((i) => i.label === 'Allow All').click(); return 1");
  x = await after(2);
  check('allowed, everything opens', same([x.gated, x.tabs], [[], ['other/a']]), JSON.stringify(x));
  await back();
  await t.main("const it = M.activeTab(w); M.permissionStore(it)[new URL(it.wc.getURL()).origin] = { popups: 'block' }; return 1");
  await click(0);
  await sleep(600);
  x = await now();
  check('blocked, not even a sign-in window does', x.windows === 0 && same(x.gated, ['block']), JSON.stringify(x));
}

async function extensions() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'operecs-ext-'));
  for (const n of ['One', 'Two']) {
    fs.mkdirSync(path.join(dir, n));
    fs.writeFileSync(path.join(dir, n, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: `Helper ${n}`, version: '1.0', action: { default_popup: 'p.html', default_title: n } }));
    fs.writeFileSync(path.join(dir, n, 'p.html'), `<body style="width:200px;height:120px">${n}</body>`);
  }
  const ids = await t.main(`const out = []; for (const n of ['One', 'Two']) out.push((await E.session.defaultSession.extensions.loadExtension(${JSON.stringify(dir)} + '/' + n)).id); return out`);
  await t.open(t.at('films', '/plain'));
  await t.main('M.sendAll(); return 1');
  const shown = () => t.ui("return [...document.getElementById('extensions').shadowRoot.querySelectorAll('button')].filter((b) => b.offsetWidth).map((b) => b.id)");
  check('extensions have no buttons in the toolbar at first', !!(await t.until(async () => (await t.ui("return document.getElementById('extensions').shadowRoot.querySelectorAll('button').length")) === 2)) && same(await shown(), []));
  await t.ui("document.getElementById('extensions-btn').click(); return 1");
  const rows = () => t.ui("return [...document.querySelectorAll('#sitepopup.exts .ext-row')].map((r) => r.querySelector('.ext-name').textContent)");
  check('they are under the Extensions button', !!(await t.until(async () => same(await rows(), ['Helper One', 'Helper Two']))), JSON.stringify(await rows()));
  await sleep(400);
  await t.ui("document.querySelector('.ext-row .media-btn').click(); return 1");
  check('a pin brings one out', !!(await t.until(async () => same(await shown(), [ids[0]]))), JSON.stringify(await shown()));
  await t.shot('extensions');
  await t.ui("document.querySelectorAll('.ext-use')[1].click(); return 1");
  check('a click opens its window', !!(await t.until(() => t.main(`return E.webContents.getAllWebContents().some((c) => !c.isDestroyed() && c.getURL() === 'chrome-extension://${ids[1]}/p.html')`))) && (await t.ui("return document.getElementById('sitepopup').hidden")));
  await t.main("M.store.data.settings.pinnedActions = []; M.sendAll(); return 1");
  check('unpinned, it’s gone again', !!(await t.until(async () => same(await shown(), []))));
}

async function sidebar() {
  await t.open(t.at('films', '/a'));
  const id = await t.open(t.at('other', '/b'));
  await t.main(`M.createTabGroup(w, [M.getTab(w, ${id})], 'Work'); return 1`);
  for (const [name, compact] of [['normal', false], ['compact', true]]) {
    await t.main(`req('./lib/settings').set({ verticalTabs: true, verticalTabsCollapsed: true, compactMode: ${compact} }); return 1`);
    await sleep(700);
    const page = await t.main('return M.activeTab(w).view.getBounds()');
    const ui = await t.ui("const r = (e) => { const b = e.getBoundingClientRect(); return [b.x, b.width, b.height]; }; return { bar: document.getElementById('toolbar').offsetHeight, strip: r(document.getElementById('tabstrip')), tabs: [...document.querySelectorAll('.tab')].map(r), icons: [...document.querySelectorAll('.tab .fav, .tab .favicon, .tab img')].map(r), add: r(document.getElementById('newtab')), room: r(document.getElementById('stepback')) }");
    check(`${name}: collapsed, the sidebar is as wide as the toolbar is high`, page.x === ui.bar && ui.strip[1] === ui.bar, JSON.stringify([page, ui.bar, ui.strip]));
    check('…with its tabs in the middle', [...ui.tabs, ui.add, ui.room].every(([x, w]) => Math.abs(x + w / 2 - ui.bar / 2) < 0.6), JSON.stringify([ui.tabs, ui.add]));
    await t.shot(`rail-${name}`);
    // opened by pointing at it: every tab stays where you aimed
    const places = () => t.ui("return ['.tab .letter, .tab img', '.tab-group', '#newtab svg', '#stepback svg'].map((s) => [...document.querySelectorAll(s)].filter((e) => e.offsetParent !== null || e.ownerSVGElement !== undefined).map((e) => { const b = e.getBoundingClientRect(); return [s === '.tab-group' ? 0 : b.x + b.width / 2, b.y + b.height / 2]; }))");
    const shut = await places();
    await t.ui("document.body.classList.add('sidebar-hover'); return 1");
    await sleep(500);
    const open = await places();
    check('…and nothing moves when it opens', shut[0].length >= 2 && shut[1].length === 1 && shut.flat().every((p, i) => p.every((v, k) => Math.abs(v - open.flat()[i][k]) < 1)), JSON.stringify([shut, open]));
    await t.shot(`rail-open-${name}`);
    // …nor while it slides open or shut: every frame of it is looked at
    for (const [how, move] of [['shuts', 'remove'], ['opens', 'add'], ['is let go of', 'remove']]) {
      const far = await t.ui(`const icons = () => [...document.querySelectorAll('.tab .letter, .tab img, #newtab svg, #stepback svg')].filter((e) => e.getBoundingClientRect().width).map((e) => { const b = e.getBoundingClientRect(); return b.x + b.width / 2; });
        const from = icons(); let far = 0; let frames = 0; const strip = document.getElementById('tabstrip'); const widths = [strip.offsetWidth];
        document.body.classList.${move}('sidebar-hover');
        for (const end = performance.now() + 400; performance.now() < end; frames++) { icons().forEach((x, i) => { far = Math.max(far, Math.abs(x - from[i])); }); widths.push(strip.offsetWidth); await new Promise((r) => setTimeout(r, 8)); }
        return { far: Math.round(far * 10) / 10, frames, between: new Set(widths).size, still: matchMedia('(prefers-reduced-motion: reduce)').matches }`);
      check(`…and no icon jumps aside while it ${how}`, far.far < 1 && (far.between > 2 || far.still), JSON.stringify(far));
    }
  }
}

// Questions that can't be missed, and downloads that are only stopped for a reason
async function asks() {
  await t.main("w.win.setContentSize(1100, 700); return 1");
  const id = await t.open(t.at('films', '/ask'));
  await t.main(`const it = M.getTab(w, ${id}); it.prompts.push({ id: 991, origin: '${t.at('films', '')}'.replace(/\\/$/, ''), keys: ['camera', 'microphone'], scheme: null, callbacks: [(ok) => (globalThis.said = ok)] }); M.layout(w); M.sendTabs(w); return 1`);
  await sleep(700);
  const card = (n) => t.ui(`const c = document.querySelector('#${n}:not([hidden]) .ask-card'); if (!c) return null; const r = c.getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), height: r.height, width: r.width, words: c.innerText.replace(/\\s+/g, ' ') }`);
  const page = () => t.main('return M.activeTab(w).view.getBounds().y');
  let c = await card('prompt');
  check('a question is a card, all of it above the page', c && c.height >= 64 && c.width >= 600 && c.bottom <= (await page()), JSON.stringify([c, await page()]));
  await t.shot('ask');
  await t.ui("document.getElementById('prompt-allow').click(); return 1");
  check('…and goes with the answer', !!(await t.until(async () => !(await card('prompt')) && (await t.main('return said === true')))));

  const wrong = (name, url = 'https://good.example/f', given = name) => t.main(`return req('./lib/downloads').whatIsWrong(${JSON.stringify(name)}, [${JSON.stringify(url)}], ${JSON.stringify(given)})`);
  for (const n of ['Setup.exe', 'App-1.2.3.dmg', 'tool.pkg', 'install.msi', 'photo.jpg', 'report.final.pdf']) check(`${n} is just a download`, (await wrong(n)) === '', await wrong(n));
  for (const n of ['invoice.pdf.exe', 'photo.jpg        .exe', 'run.bat', 'song.mp3.scr']) check(`${n} isn’t`, !!(await wrong(n)), await wrong(n));
  check('nor a program over http, or with its name turned around', /unencrypted/.test(await wrong('Setup.exe', 'http://good.example/f')) && /look like/.test(await wrong('a.exe', undefined, 'a\u202egpj.exe')));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'operecs-dl-'));
  await t.main(`M.store.data.settings.downloadDir = ${JSON.stringify(dir)}; M.store.data.settings.askDownloadLocation = false; return 1`);
  for (const n of ['Setup.exe', 'invoice.pdf.exe']) await t.main(`E.session.defaultSession.downloadURL('${t.at('films', '/file/')}${n}'); await sleep(600); return 1`);
  const state = await t.until(() => t.main("const d = M.store.data.downloads.slice(0, 2).map((x) => [x.filename, x.state]); return d.length === 2 && d.every((x) => x[1] !== 'progressing') && d"));
  check('kept at once, or asked about', same(state, [['invoice.pdf.exe', 'dangerous'], ['Setup.exe', 'completed']]), JSON.stringify(state));
  await sleep(600);
  c = await card('dlwarn');
  check('…saying what is wrong', c && /made to look like something else/.test(c.words), JSON.stringify(c));
  await t.shot('ask-download');
  await t.ui("document.getElementById('dlwarn-discard').click(); return 1");
  check('discarded, it’s gone', !!(await t.until(async () => !(await card('dlwarn')))) && !fs.readdirSync(dir).some((f) => /invoice/.test(f)), fs.readdirSync(dir).join());
}

// Google's sign-in is told "Chrome", every other site our own name: also the first request on the way back
async function names() {
  const id = await t.open(t.at('films', '/a'));
  await t.main(`const wc = M.getTab(w, ${id}).wc; const own = wc.getUserAgent(); wc.setUserAgent(own.replace(/ Electron\\/\\S+/, '').replace(/ Operecs\\/\\S+/, '').replace(/Chrome\\/(\\d+)[\\d.]+/, 'Chrome/$1.0.0.0')); return 1`);
  asked.length = 0;
  await t.main(`const wc = M.getTab(w, ${id}).wc; await wc.executeJavaScript("location.href = '${t.at('films', '/name')}'"); return 1`);
  await t.until(async () => asked.some(([url]) => url === '/name'));
  const [, name] = asked.find(([url]) => url === '/name') || [];
  check('coming back from a Google sign-in, a site is told the same name as before', / Operecs\//.test(name) && / Electron\//.test(name), name);
  check('…and its page says so too', (await t.main(`return await M.getTab(w, ${id}).wc.executeJavaScript('navigator.userAgent')`)) === name);
}

const t = harness({ file: __filename, parts: { gate, extensions, sidebar, asks, names }, ports: 9440, site });
t.start();
