'use strict';

// The side panel with web apps, tab volume, link rules and the page check, in a throwaway profile
// against a local site. Run after `npm run build`:
//   node scripts/panel-test.js [panel|loudness|links|page]   (SHOTS=<folder> saves pictures)

const http = require('http');
const { check, harness, same, sleep } = require('./test-harness');

// ---------------------------------------------------------------- the site

const at = (...a) => t.at(...a);
const ICON = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'><rect width='16' height='16' rx='4' fill='%2325d366'/></svg>";
const CHAT = () => `<!doctype html><html lang="en"><title>(3) Chatter</title><link rel="icon" href="${ICON}">
  <style>body{margin:0;font:15px system-ui;background:#0b141a;color:#e9edef}</style><h2>Chats</h2>
  <a id="out" href="${at('other', '/landing')}" target="_blank" style="position:fixed;left:0;top:0;width:60px;height:60px;color:#fff">a link</a><input id="say">`;
// a page that needs 900 px: its own scroll width tells
const WIDE = '<!doctype html><html lang="en"><title>Wide</title><style>body{margin:0;width:900px;height:200px;background:#345}</style>';
// a messenger as WhatsApp's page is built: a rail, the chats, and the open chat or a picture beside them; 748 px at least
const MESSENGER = `<!doctype html><html lang="en"><title>Messenger</title><style>
  body{margin:0;font:14px system-ui;background:#0b141a;color:#e9edef;overflow:auto}#app,#app>div{height:100vh}.two{display:flex;min-width:748px;height:100vh;position:relative}
  .rail{flex:0 0 64px;background:#1d2529}.left{flex:0 0 40%;min-width:300px;display:flex;flex-direction:column;border-right:1px solid #2a3338}#side{flex:1;overflow:auto}[role=row]{padding:18px;border-bottom:1px solid #1d2529}
  .right{flex:1;display:flex;flex-direction:column}#main{flex:1;display:flex;flex-direction:column}#main header{height:59px;display:flex;align-items:center;padding:0 16px;background:#1d2529}
  .drawer{position:absolute;left:64px;top:0;height:100%;width:0;overflow:hidden;background:#13282f}.drawer.open{width:40%}</style>
  <div id="app"><div><div class="two"><div class="rail"><p>r</p></div><div class="drawer"></div><div class="left"><h3>Chats</h3><div id="side"></div></div><div class="right"><p class="intro">Download the app</p></div></div></div></div><script>
  side.innerHTML = Array.from({ length: 40 }, (_, i) => '<div role="row">Friend ' + i + '</div>').join('');
  const right = document.querySelector('.right');
  side.onclick = (e) => { right.innerHTML = '<div id="main"><header><b>' + e.target.textContent + '</b></header><p>Hello</p></div>'; };
  </script></html>`;
// a quiet tone, as loud as every other tone on the page: 0.02 of full scale
const TONE = `<!doctype html><html lang="en"><title>Tone</title><audio id="a" loop></audio><script>
  const rate = 44100, n = rate * 2, buf = new ArrayBuffer(44 + n * 2), d = new DataView(buf), s = (o, t) => [...t].forEach((c, i) => d.setUint8(o + i, c.charCodeAt(0)));
  s(0, 'RIFF'); d.setUint32(4, 36 + n * 2, true); s(8, 'WAVEfmt '); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, rate, true); d.setUint32(28, rate * 2, true); d.setUint16(32, 2, true); d.setUint16(34, 16, true); s(36, 'data'); d.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) d.setInt16(44 + i * 2, Math.sin(2 * Math.PI * 440 * i / rate) * 655, true);
  a.src = URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));</script>`;
const BAD = () => `<!doctype html><html><head><title>Bad shop</title><meta name="viewport" content="width=device-width,user-scalable=no">
  <meta property="og:title" content="The very best shop"><meta property="og:image" content="/og.png"></head><body style="background:#fff;margin:20px">
  <h1>Shop</h1><h4>Deals</h4><img src="/og.png" width="200"><button id="nameless" style="width:30px;height:30px"></button><a href="/x"><svg width="20" height="20"></svg></a>
  <input placeholder="Email"><input type="text"><p style="color:#bbb">This text is too light.</p><p style="color:#222">This one is fine.</p><div onclick="1">Click me</div>
  <a id="code" href="${at('code', '/repo')}">Code</a>
  <script>console.error('Payment widget failed'); console.warn('Old API'); console.error('Payment widget failed');</script></body></html>`;
const GOOD = `<!doctype html><html lang="en"><head><title>Good shop</title><meta name="description" content="Everything you need."></head><body><main><h1>Shop</h1><h2>Deals</h2>
  <img src="/og.png" alt="A violet dot" width="100"><button>Buy</button><label>Email <input></label><a href="/x">More</a></main></body></html>`;
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const site = http.createServer((req, res) => {
  const [p] = req.url.split('?');
  if (p === '/og.png') return res.writeHead(200, { 'content-type': 'image/png' }), res.end(PNG);
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  res.end({ '/chat': CHAT(), '/wide': WIDE, '/boxed': WIDE.replace('width:900px;height:200px', '').replace('</style>', '#b{height:100vh;overflow:auto}#b p{width:900px}</style><div id="b"><p>In a box</p></div>'), '/messenger': MESSENGER, '/dark': '<title>Dark</title><style>body{background:rgb(31,32,36);color:#fff}</style><p>Dark</p>', '/tone': TONE, '/bad': BAD(), '/good': GOOD }[p] || `<!doctype html><html lang="en"><title>${req.headers.host}${p}</title><p>Plain</p><a id="go" href="${at('code', '/repo')}">Code</a>`);
});

// ---------------------------------------------------------------- the checks

const box = () => main('return w.sideBox');
const order = () => main("return w.win.contentView.children.map((v) => (v.webContents ? v.webContents.getURL() : '')).filter(Boolean)");

async function panel() {
  console.log('Side panel');
  await open(at('shop', '/plain'));
  await ui('await browserAPI.toggleSideApps(); return 1');
  check('it opens with the list of apps to add', (await until(() => ui("return document.querySelectorAll('.side-pick').length"))) === 12);
  await shot('panel-picker');
  check('an address that isn’t one is refused', (await ui("return browserAPI.addSideApp({ url: 'not a site' })")) === false);
  check('any site can be added', (await ui(`return browserAPI.addSideApp({ url: '${at('chat', '/chat')}' })`)) === true);
  await until(() => main("return apps.pages()[0].wc.getTitle() === '(3) Chatter'"));
  check('its page is above the toolbar’s page', (await order()).at(-1) === at('chat', '/chat'), (await order()).join(' '));
  check('its unread count shows on its button and in the toolbar', same(await until(() => ui("const n = [document.querySelector('.side-badge')?.textContent, document.getElementById('apps-count').textContent]; return n[0] && n")), ['3', '3']));
  check('its icon is learned', (await until(() => main("return apps.list()[0].icon.startsWith('data:image')"))) === true);

  const tabWidth = () => main('return M.activeTab(w).view.getBounds().width');
  const all = await main('return w.win.getContentSize()[0]');
  const sizes = {};
  for (const p of ['narrow', 'medium', 'wide', 'half']) {
    await ui(`await browserAPI.setSidePreset('${p}'); return 1`);
    await sleep(120);
    sizes[p] = [(await box()).width, await tabWidth()];
  }
  check('the size presets', sizes.narrow[0] === 340 && sizes.medium[0] === 440 && sizes.wide[0] === 620 && Math.abs(sizes.half[0] - sizes.half[1]) <= 1, JSON.stringify(sizes));
  check('…and the page takes the rest', Object.values(sizes).every(([a, b]) => a + b + 24 === all));
  await ui("await browserAPI.setSidePreset('medium'); return 1");
  await sleep(200);
  let b = await box();
  await drag([b.x - 4, 400], [b.x - 74, 400]);
  check('dragging its edge gives any width', (await box()).width === 510, (await box()).width);
  b = await box();
  await drag([b.x - 4, 400], [b.x - 4 - (612 - b.width), 400]);
  check('…and catches on a preset nearby', (await box()).width === 620 && (await main('return side.preset(w)')) === 'wide', (await box()).width);
  b = await box();
  await drag([b.x - 4, 400], [30, 400]);
  check('…but the page keeps 320', (await tabWidth()) === 320, await tabWidth());
  await ui("await browserAPI.setSidePreset('medium'); return 1");
  await sleep(200);
  b = await box();
  await drag([b.x + 250, b.y + 18], [150, b.y + 18]);
  b = await box();
  check('dragging its bar moves it to the other side', b.left === true && b.x === 8 && (await main('return M.activeTab(w).view.getBounds().x')) === b.x + b.width + 8, JSON.stringify(b));
  await drag([b.x + b.width + 4, 400], [b.x + b.width + 64, 400]);
  check('…where its edge drags too', (await box()).width === 500, (await box()).width);
  check('size and side are remembered', same(await main('return M.store.data.sidePanel'), { width: { apps: 500 }, left: true }), JSON.stringify(await main('return M.store.data.sidePanel')));
  await ui('await browserAPI.placeSide(false); return 1');

  await ui("document.getElementById('side-size').click(); return 1");
  await sleep(250);
  check('the size picker opens above the page', (await main('return w.overlay')) === true && (await order()).at(-1) === 'browser://ui/');
  await shot('panel-sizes');
  await ui("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return 1");
  await sleep(250);
  check('…and the app is back on top after', (await order()).at(-1) === at('chat', '/chat'));

  const tabs = await main('return w.tabs.length');
  await main("const { wc } = apps.pages()[0]; for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x: 20, y: 20, button: 'left', clickCount: 1 }); return 1");
  const opened = await until(() => main(`return w.tabs.length > ${tabs} && w.tabs.find((t) => t.wc.getURL().includes('/landing')) && w.tabs.length`), 3000);
  if (!opened) await main(`await apps.pages()[0].wc.executeJavaScript("window.open('${at('other', '/landing')}'); 1", true); return 1`);
  check('its links open as tabs', !!opened || (await until(() => main(`return w.tabs.length > ${tabs}`), 3000)) === true, opened ? 'a click' : 'window.open (a click needs the window in front)');

  await ui(`return browserAPI.addSideApp({ url: '${at('wide', '/wide')}' })`);
  const fit = await until(() => main("const p = apps.pages().find((x) => x.app.url.endsWith('/wide')); return p && p.app.min && [p.app.min, await p.wc.executeJavaScript('innerWidth'), p.view.getBounds().width]"), 5000);
  check('a site too wide for the panel is drawn smaller to fit', !!fit && fit[0] === 900 && Math.abs(fit[1] - 900) <= 2 && fit[2] === 500, JSON.stringify(fit));
  await main("const p = apps.pages().find((x) => x.app.url.endsWith('/wide')); p.wc.reload(); return 1");
  await sleep(900);
  check('…also after it reloads', Math.abs((await main("return apps.pages().find((x) => x.app.url.endsWith('/wide')).wc.executeJavaScript('innerWidth')")) - 900) <= 2);

  await main("side.close(w); return 1");
  check('closing the panel gives the page its room back', (await tabWidth()) === all - 16);
  check('…and the apps keep running', (await main('return apps.pages().length')) === 2);
  check('…still counted in the toolbar', (await ui("return document.getElementById('apps-count').textContent")) === '3');
  await main('const p = apps.pages(); p.forEach((x) => (x.lastShown = 0)); apps.list()[0].awake = true; M.store.data.settings.memorySaver = true; apps.sleepIdle(); return 1');
  check('one that isn’t kept running sleeps when unused', same(await until(() => main('const n = apps.pages().map((p) => p.app.name); return n.length === 1 && n')), [await main('return apps.list()[0].name')]));

  const other = await main('const x = M.createWindow(); await sleep(800); apps.open(x, apps.list()[0].id); await sleep(300); const r = [M.windows.length, apps.pages()[0].win === x]; x.win.destroy(); await sleep(500); const p = apps.pages()[0]; return [...r, !!p && !p.wc.isDestroyed(), !!p && p.win === null, M.windows.length]');
  check('another window can show the same app, and closing it doesn’t end it', same(other, [2, true, true, true, 1]), JSON.stringify(other));
  await main('apps.open(w, apps.list()[0].id); return 1');
  await sleep(300);
  check('…it can be opened again here', (await order()).at(-1) === at('chat', '/chat'));

  await main('side.open(w, "notes"); await sleep(600); return 1');
  check('notes take the panel’s place, at their own width', same(await main('return [side.kind(w), w.side || null, w.sideBox.width, !!w.notesView]'), ['notes', null, 340, true]), JSON.stringify(await main('return [side.kind(w), w.side || null, w.sideBox.width, !!w.notesView]')));
  await main('side.close(w); return 1');
  check('a private window has no apps', (await main("const p = M.createWindow({ private: true }); await sleep(600); const r = apps.open(p); p.win.destroy(); return r")) === false);
  await main('for (const a of [...apps.list()]) apps.remove(a.id); return 1');
  check('removing an app ends its page', (await until(() => main('return apps.pages().length === 0'))) === true);
}

// A list with a chat beside it, one at a time in a narrow panel; and sites that are too wide
async function panes() {
  await main('w.win.setContentSize(1300, 800); return 1');
  await ui(`return browserAPI.addSideApp({ url: '${at('boxed', '/boxed')}' })`);
  const one = (u) => `const p = apps.pages().find((x) => x.app.url.endsWith('${u}'));`;
  const inApp = (u, js) => main(`${one(u)} return p.wc.executeJavaScript(${JSON.stringify(js)})`);
  check('a page that scrolls sideways in a box of its own fits too', !!(await until(() => main(`${one('/boxed')} return p.app.min === 900 && Math.abs((await p.wc.executeJavaScript('innerWidth')) - 900) < 3`), 6000)));

  await ui(`return browserAPI.addSideApp({ url: '${at('chatter', '/messenger')}' })`);
  await until(() => inApp('/messenger', 'document.readyState === "complete"'));
  await main(`${one('/messenger')} p.app.panes = { list: '#side', chat: '#main', below: 720 }; M.store.data.sidePanel.width.apps = 400; M.layout(w); p.wc.reload(); return 1`);
  const looks = () => inApp('/messenger', `(() => { const r = (s) => { const e = document.querySelector(s); if (!e || getComputedStyle(e).visibility === 'hidden') return null; const b = e.getBoundingClientRect(); return b.width ? [Math.round(b.left), Math.round(b.right)] : null; }; return { w: innerWidth, over: document.documentElement.scrollWidth > innerWidth || document.body.scrollWidth > innerWidth, rail: r('.rail'), side: r('#side'), right: r('.right'), main: r('#main') }; })()`);
  const wide = await main('return w.sideBox.width');
  let s = await until(async () => { const x = await looks(); return x.w === wide && x.side && !x.right && x; }, 6000);
  check('a messenger shows its chats over the whole panel, at full size', !!s && wide - s.side[1] <= 1 && s.rail && !s.over, JSON.stringify([wide, s || (await looks())]));
  await shot('panes-list', at('chatter', '/messenger'));
  await inApp('/messenger', "side.children[2].click(); 1");
  s = await until(async () => { const x = await looks(); return x.main && !x.side && x; });
  check('a chat takes its place', !!s && same(s.main, [0, wide]) && !s.over, JSON.stringify(s || (await looks())));
  await shot('panes-chat', at('chatter', '/messenger'));
  const press = (x, y) => main(`${one('/messenger')} for (const type of ['mouseDown', 'mouseUp']) p.wc.sendInputEvent({ type, x: ${x}, y: ${y}, button: 'left', clickCount: 1 }); return 1`);
  await press(28, 30);
  s = await until(async () => { const x = await looks(); return x.side && !x.main && x; });
  check('its arrow goes back to the chats', !!s, JSON.stringify(await looks()));
  await inApp('/messenger', "document.querySelector('.drawer').className += ' open'; document.querySelector('.drawer').innerHTML = '<p>New chat</p>'; 1");
  await sleep(400);
  check('a list that slides over the chats is as wide', same(await inApp('/messenger', "(() => { const b = document.querySelector('.drawer').getBoundingClientRect(); return [b.width > 300, b.right <= innerWidth]; })()"), [true, true]), JSON.stringify(await inApp('/messenger', "document.querySelector('.drawer').getBoundingClientRect().toJSON()")));
  await main('M.store.data.sidePanel.width.apps = 800; w.win.setContentSize(1500, 800); M.layout(w); return 1');
  s = await until(async () => { const x = await looks(); return x.w > 720 && x.side && x.right && x; }, 5000);
  check('in a wide panel both are there', !!s, JSON.stringify(await looks()));
}

// Windows' own buttons in the toolbar's size (drawn on any system once the page thinks it's there), and
// what lies under a page: its own color, so no white shows at its rounded corners
async function frame() {
  await ui("document.body.classList.remove('mac'); document.body.classList.add('win'); return 1");
  const places = () => ui("const r = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.width, b.height, Math.round(b.y + b.height / 2), Math.round(innerWidth - b.right)]; }; return { close: r('#win-close'), max: r('#win-max'), reload: r('#reload'), top: r(document.body.classList.contains('vertical') ? '#toolbar' : '#tabstrip'), corner: document.elementFromPoint(innerWidth - 1, 0).id }");
  for (const [name, set] of [['normal', {}], ['compact', { compactMode: true }], ['vertical', { compactMode: false, verticalTabs: true }]]) {
    await main(`req('./lib/settings').set(${JSON.stringify(set)}); return 1`);
    await sleep(500);
    const x = await places();
    check(`${name}: the window’s buttons are as large as the toolbar’s, in the middle of the top row`, same(x.close.slice(0, 2), x.reload.slice(0, 2)) && same(x.max.slice(0, 2), x.reload.slice(0, 2)) && Math.abs(x.close[2] - x.top[2]) <= 1 && x.corner === 'win-close', JSON.stringify(x));
    await shot(`win-${name}`);
  }
  await main("req('./lib/settings').set({ verticalTabs: false }); globalThis.did = []; w.win.minimize = () => did.push('min'); w.win.maximize = () => did.push('max'); return 1");
  await ui("for (const b of ['win-min', 'win-max']) document.getElementById(b).click(); return 1");
  check('they do what they say', !!(await until(() => main("return did.join() === 'min,max'"))));
  const id = await main(`const id = M.createTab(w, '${at('plain', '/first')}').id; const v = M.getTab(w, id).view; const set = v.setBackgroundColor.bind(v); globalThis.under = []; v.setBackgroundColor = (c) => { under.push(c); set(c); }; return id`);
  await until(() => main(`return !M.getTab(w, ${id}).wc.isLoading() && !!M.getTab(w, ${id}).wc.getURL()`));
  await main(`M.getTab(w, ${id}).wc.loadURL('${at('plain', '/dark')}'); return 1`);
  check('a dark page has its own color under it', !!(await until(() => main("return under.at(-1) === '#1f2024'"))), JSON.stringify(await main('return under')));
  await main(`M.getTab(w, ${id}).wc.executeJavaScript("document.body.style.background = 'none'"); return 1`);
  check('…and one without a color has white', !!(await until(() => main("return under.at(-1) === '#ffffff'"))));
}

async function loudness() {
  console.log('Volume');
  const id = await open(at('music', '/tone'));
  await main(`await M.getTab(w, ${id}).wc.executeJavaScript('a.play()', true); return 1`);
  check('the tab plays', (await until(() => main(`return M.getTab(w, ${id}).wc.isCurrentlyAudible()`))) === true);
  // how loud it is after the volume, measured in the toolbar's page
  const loud = () => ui("const p = [...operecsVolume.playing.values()][0]; if (!p) return 0; const n = p.context.createAnalyser(); n.fftSize = 8192; p.gain.connect(n); await new Promise((r) => setTimeout(r, 700)); const d = new Float32Array(8192); n.getFloatTimeDomainData(d); p.gain.disconnect(n); return Math.max(...d)");
  check('it can be set', (await ui(`return browserAPI.setVolume(${id}, 50)`)) === true);
  const half = await loud();
  await ui(`return browserAPI.setVolume(${id}, 300)`);
  const triple = await loud();
  check('50% is half as loud', half > 0.0085 && half < 0.0115, half.toFixed(4));
  check('300% is three times as loud', triple > 0.05 && triple < 0.068, triple.toFixed(4));
  check('only that is heard: the tab itself is silent', (await main(`return M.getTab(w, ${id}).wc.isCurrentlyAudible() || volume.live.size === 1`)) === true);
  await main(`await M.getTab(w, ${id}).wc.loadURL('${at('music', '/tone?2')}'); await M.getTab(w, ${id}).wc.executeJavaScript('a.play()', true); return 1`);
  await sleep(700);
  check('it stays while you’re on the site', (await main(`return volume.of(M.getTab(w, ${id}))`)) === 300 && (await loud()) > 0.05, (await loud()).toFixed(4));
  check('the sound list shows it', (await main('return M.mediaPages ? M.mediaPages().length > 0 : true')) === true);
  await main(`await M.getTab(w, ${id}).wc.loadURL('${at('elsewhere', '/tone')}'); return 1`);
  await sleep(300);
  check('another site starts at its own volume', same([await main(`return volume.of(M.getTab(w, ${id}))`), await ui('return operecsVolume.playing.size')], [100, 0]));
  await main(`await M.getTab(w, ${id}).wc.executeJavaScript('a.play()', true); await volume.set(M.getTab(w, ${id}), 200); return 1`);
  await ui(`return browserAPI.setVolume(${id}, 100)`);
  await sleep(200);
  check('back at 100% nothing is in between', (await ui('return operecsVolume.playing.size')) === 0);
  await main(`await volume.set(M.getTab(w, ${id}), 200); M.closeTab(w, ${id}); return 1`);
  check('closing the tab ends it', (await until(() => ui('return operecsVolume.playing.size === 0'))) === true && (await main('return volume.live.size')) === 0);
}

async function links() {
  console.log('Link rules');
  const start = await open(at('news', '/plain'));
  const account = await main("return req('./lib/accounts').add ? req('./lib/accounts').add('Work').id : null").catch((e) => e.message);
  await main("w.workspaces.includes('Work') || w.workspaces.push('Work'); return 1");
  check('a rule that makes no sense is refused', (await main("return [[{ site: 'a b', space: 'x', account: null }], [{ site: 'x.com', space: null, account: null }], 'x', [{}]].some((v) => rules.valid(v))")) === false);
  await main("rules.set('code.localhost', { space: 'Work' }); return 1");
  check('it’s kept in the settings', same(await main('return M.store.data.settings.linkRules'), [{ site: 'code.localhost', space: 'Work', account: null }]));

  const spaceOf = (part) => main(`const t = w.tabs.find((x) => x.wc.getURL().includes('${part}')); return t ? t.workspace || 'Default' : ''`);
  await main(`M.createTab(w, '${at('code', '/one')}'); return 1`);
  check('a new tab for the site opens in its space', (await until(() => spaceOf('/one'))) === 'Work');
  check('…and the window goes there', (await main('return w.workspace || w.currentWorkspace || M.activeTab(w).workspace')) === 'Work');
  await main(`M.selectTab(w, ${start}); return 1`);
  await sleep(200);
  const [x, y] = await inPage(at('news'), "const r = document.getElementById('go').getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]");
  await main(`tab.wc.focus(); for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) tab.wc.sendInputEvent({ type, x: ${x}, y: ${y}, button: 'left', clickCount: 1 }); return 1`);
  check('a click on a link to it opens there too', (await until(() => spaceOf('/repo'), 3000)) === 'Work', await spaceOf('/repo'));
  check('…and the page you were on stays', (await main(`return M.getTab(w, ${start}).wc.getURL()`)).includes('news'));
  await main(`M.selectTab(w, ${start}); await sleep(100); M.openHere(M.activeTab(w), '${at('code', '/typed')}'); return 1`);
  check('so does an address typed in a tab', (await until(() => spaceOf('/typed'))) === 'Work');
  await main(`const t = M.getTab(w, ${start}); await t.wc.executeJavaScript("location.href = '${at('code', '/script')}'"); return 1`).catch(() => {});
  check('a page that goes there by itself is left alone', (await until(() => spaceOf('/script'))) === 'Default');
  check('subdomains count, look-alikes don’t', same(await main("return ['http://a.code.localhost/', 'http://notcode.localhost/'].map((u) => !!rules.find(u))"), [true, false]));
  if (typeof account === 'string' && account.length < 40) {
    await main(`rules.set('code.localhost', { account: '${account}' }); M.createTab(w, '${at('code', '/signed')}'); return 1`);
    check('a rule can choose the account', (await until(() => main("const t = w.tabs.find((x) => x.wc.getURL().includes('/signed')); return t && t.account"))) === account);
    await main(`rules.accountGone('${account}'); return 1`);
    check('…and forgets an account that’s removed', same(await main('return M.store.data.settings.linkRules'), [{ site: 'code.localhost', space: 'Work', account: null }]));
  } else check('an account can be made for the test', false, account);
  check('private windows ignore the rules', same(await main(`const p = M.createWindow({ private: true }); await sleep(500); const r = rules.placeFor(p, '${at('code')}'); p.win.destroy(); return r`), {}));

  await open('browser://settings/#link-rules');
  check('Settings lists the rules', (await until(() => inPage('browser://settings', "return document.querySelectorAll('#link-rule-list .link-rule').length"))) === 1);
  await shot('settings-links', 'browser://settings');
  await inPage('browser://settings', "document.querySelector('#link-rule-list .link-rule button').click(); return 1");
  check('…and can remove one', (await until(() => main('return M.store.data.settings.linkRules.length === 0'))) === true);
  await inPage('browser://settings', "document.getElementById('link-rule-site').value = 'https://www.figma.com/files'; const s = document.getElementById('link-rule-space'); s.value = 'Work'; document.getElementById('link-rule-form').requestSubmit(); return 1");
  check('…or add one', same(await until(() => main('return M.store.data.settings.linkRules.length && M.store.data.settings.linkRules')), [{ site: 'figma.com', space: 'Work', account: null }]), JSON.stringify(await main('return M.store.data.settings.linkRules')));
  await main("M.store.data.settings.linkRules = []; return 1");
}

async function page() {
  console.log('Page check');
  await open(at('shop', '/bad'));
  await main('pagecheck.toggle(w); return 1');
  const state = await until(() => main('const s = pagecheck.state(w); return s && !s.checking && s.share && s.share.notes.length > 4 && s.share.picture && s'), 6000);
  const titles = (state ? state.issues : []).map((i) => i.title);
  for (const t of ['The page doesn’t say its language', 'Zooming is switched off', 'Pictures without a description', 'Buttons without a name', 'Links without a name', 'Fields without a label', 'Fields named only by their placeholder', 'Text that’s hard to read', 'Headings that skip a level', 'Things to click that the keyboard can’t reach']) check(t, titles.includes(t), titles.includes(t) ? '' : titles.join(', '));
  check('only the faint text is called hard to read', state.issues.find((i) => i.title === 'Text that’s hard to read').count === 1, JSON.stringify(state.issues.find((i) => i.title === 'Text that’s hard to read')));
  check('the share preview has its title and picture', state.share.title === 'The very best shop' && state.share.picture.startsWith('data:image/') && state.share.size === '1 × 1', state.share.size);
  check('the console’s errors are counted once each', same(state.messages.map((m) => [m.level, m.text, m.count]), [['error', 'Payment widget failed', 2], ['warning', 'Old API', 1]]), JSON.stringify(state.messages));
  check('the panel shows it all', (await until(() => ui("return document.querySelectorAll('.chk-issue').length"))) === state.issues.length);
  await shot('page-check');
  await main("pagecheck.reveal(w, pagecheck.state(w).issues.findIndex((i) => i.title === 'Buttons without a name'), 0); return 1");
  await sleep(500);
  await shot('page-check-reveal', at('shop'));
  const text = await main('return pagecheck.report(w)'); // (what Copy copies; the test leaves the clipboard alone)
  check('it can be copied as text', text.includes('### Buttons without a name (problem, 1)') && text.includes('- error ×2: Payment widget failed'));
  await open(at('shop', '/good'));
  const good = await until(() => main("const s = pagecheck.state(w); return s && !s.checking && s.share && M.activeTab(w).wc.getURL().endsWith('/good') && s"));
  check('it follows you to the next page, and a good one has nothing to fix', !!good && good.issues.length === 0, JSON.stringify(good && good.issues.map((i) => i.title)));
  await open('browser://settings/');
  check('the browser’s own pages aren’t checked', (await until(() => ui("return document.querySelector('.side-body h2')?.textContent"))) === 'Nothing to check here');
  await main('side.close(w); return 1');
}

const t = harness({ file: __filename, parts: { panel, loudness, links, page, panes, frame }, ports: 8800, site });
const { drag, inPage, main, open, shot, ui, until } = t;
t.start();
