'use strict';

// Spaces several people share (lib/shared.js): two browsers with a sync server of their own between
// them. Run after `npm run build`:  node scripts/shared-test.js  (or with <part>: tabs | together)

const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { ROOT, check, harness, sleep } = require('./test-harness');

const part = process.argv[2];
const SERVER_PORT = 9048 + (part === 'together' ? 1 : 0);
const SERVER = `http://127.0.0.1:${SERVER_PORT}`;
const ICON = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const site = http.createServer((q, s) => {
  const { pathname, searchParams } = new URL(q.url, 'http://x');
  s.setHeader('content-type', 'text/html; charset=utf-8');
  if (pathname === '/mine') { // sends everyone on to a page of their own
    s.writeHead(302, { location: `/account?of=${(q.headers.cookie || '').includes('b') ? 'b' : 'a'}` });
    return s.end();
  }
  const name = searchParams.get('t') || pathname.slice(1) || 'home';
  s.end(`<!doctype html><title>${name}</title><link rel="icon" href="${ICON}"><style>body { margin: 0; font: 16px/1.5 system-ui } main { max-width: 700px; margin: 60px auto; padding: 0 30px } p { height: 300px }</style><main><h1>${name}</h1><a id="on" href="/next">Go on</a><p id="one">One</p><p id="two">Two</p><p>Three</p><p>Four</p><p id="five">Five</p></main>`);
});

let server = null;
let data = '';
async function serve() {
  data ||= fs.mkdtempSync(path.join(os.tmpdir(), 'operecs-shared-'));
  server = spawn(process.execPath, [path.join(ROOT, 'sync-server', 'server.js')], { env: { ...process.env, PORT: String(SERVER_PORT), HOST: '127.0.0.1', DATA: data }, stdio: ['ignore', 'ignore', 'inherit'] });
  await t.until(() => fetch(`${SERVER}/v1/health`).then((r) => r.ok), 8000);
}
const over = (fn) => async () => {
  await serve();
  try {
    await fn();
  } finally {
    server.kill();
    fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 });
  }
};
const S = "const S = req('./lib/shared'); const st = () => M.store.data.shared[0]; const inSpace = () => w.tabs.filter((x) => x.workspace === (st() || {}).name && !x.pinned).map((x) => (x.pending ? x.pending.entries[x.pending.index].url : x.wc.getURL())).filter((u) => u.startsWith('http')).map((u) => u.replace(/^.*?:\\d+/, ''));";
const on = (b) => (code) => b.main(`${S} ${code}`);
const [a, b] = [(code) => on(t)(code), (code) => on(t.friend)(code)];
const strip = (x) => x('return inSpace().join()');
const both = async (want, ms) => {
  const ok = await t.until(async () => (await strip(a)) === want && (await strip(b)) === want, ms);
  return ok || `${await strip(a)} | ${await strip(b)}`;
};
const same = async (name, want) => { const r = await both(want); check(name, r === true, r === true ? '' : r); };

// Two people, one space: A makes it, B comes in through the link
async function meet() {
  for (const x of [a, b]) await x('E.powerMonitor.getSystemIdleTime = () => 0; return 1'); // (nobody touches this computer meanwhile)
  await a(`M.store.data.sharedMe = { name: 'Dana', color: '#ff7452' }; w.workspaces.push('Lamps'); M.switchWorkspace(w, 'Lamps'); return 1`);
  await t.open(t.at('site', '/one'));
  await t.main(`const nt = w.tabs.find((x) => x.workspace === 'Lamps' && x.wc.getURL().startsWith('browser:')); if (nt) M.closeTab(w, nt.id); await sleep(300); return 1`);
  for (const p of ['/two', '/three']) await t.open(t.at('site', p));
  check('a space is shared', (await a("return S.start(w).ok")) === true);
  const link = await a("await sleep(400); return S.details(w).link");
  check('its link leads to the server, and the secret stays behind the #', new RegExp(`^${SERVER}/space#[\\w-]{43}$`).test(link), link.replace(/#.*/, '#…'));
  await b("w.win.setSize(1000, 760); M.store.data.sharedMe = null; return 1");
  await t.friend.main(`M.createTab(w, ${JSON.stringify(link)}); return 1`);
  const J = 'browser://join/';
  const seen = await t.until(() => t.friend.inPage(J, "return !document.getElementById('come').hidden && [document.getElementById('name').textContent, document.getElementById('who').textContent, document.querySelectorAll('#tabs li').length].join(' / ')"));
  check('the link shows what is inside before anyone comes in', seen === 'Lamps / Dana shares 3 tabs with you. / 3', seen);
  check('links from the web page lead there too', (await b(`return S.inviteFor(${JSON.stringify(link.replace(/^.*#/, 'operecs://space#'))}) === S.inviteFor(${JSON.stringify(link)}) && S.inviteFor('https://browser.operecs.com/space') === null`)) === true);
  check('…and tells nobody', (await a("return S.details(w).people.length")) === 0 && (await b('return (M.store.data.shared || []).length')) === 0);
  await sleep(900);
  await t.friend.shot('join', J);
  await t.friend.inPage(J, "document.getElementById('me').value = 'Omar'; document.getElementById('go').click(); return 1").catch(() => {});
  await same('come in: the same tabs, in the same order', '/one,/two,/three');
  return link;
}

async function tabs() {
  const link = await meet();
  check('nothing of theirs loads until you open it', await b("return w.tabs.filter((x) => x.shared).every((x) => x.pending || x.id === w.activeId)"));
  check('the space looks the same and has its name', await t.until(() => b("return w.activeWorkspace === 'Lamps' && JSON.stringify(st().recs['space\\n'].v.look) === JSON.stringify(req('./lib/spaces').lookOf('Lamps'))")));
  check('they know each other', await t.until(async () => (await a("return S.state(w).people.map((p) => p.name).join()")) === 'Omar' && (await b("return S.state(w).people.map((p) => p.name).join()")) === 'Dana'));

  await b(`M.createTab(w, ${JSON.stringify(t.at('site', '/four'))}, { background: true }); return 1`);
  await same('a tab one opens is there for the other', '/one,/two,/three,/four');
  check('…asleep, with a mark of who brought it', await a("const x = w.tabs.at(-1); return !!x.pending && S.mark(w, x).fresh.name === 'Omar'"));
  await a("const ts = w.tabs.filter((x) => x.shared); M.moveTab(w, ts[3].id, ts[0].id); return 1");
  await same('moved here, moved there', '/four,/one,/two,/three');
  await b("const ts = w.tabs.filter((x) => x.shared); M.createTabGroup(w, [ts[1], ts[2]], 'Sources'); return 1");
  check('groups too', await t.until(() => a("const g = (w.groups || [])[0]; return !!g && g.name === 'Sources' && w.tabs.filter((x) => x.groupId === g.id).length === 2")));
  await a("const x = w.tabs.filter((y) => y.shared)[0]; M.closeTab(w, x.id); return 1");
  await same('closed by one, closed for both', '/one,/two,/three');
  check('…and it says by whom', (await b("return S.details(w).news[0].what + ' ' + S.details(w).news[0].who.name + ' ' + S.details(w).news[0].title")) === 'closed Dana four');
  await b("S.act(w, 'back', 0); return 1");
  await same('put back, it is there again for both', '/one,/two,/three,/four');

  // going on in a tab
  const nth = (n, code) => `const x = w.tabs.filter((y) => y.shared)[${n}]; ${code}`;
  await a(nth(1, "M.selectTab(w, x.id); await sleep(500); x.lastInput = Date.now(); await x.wc.executeJavaScript(\"document.getElementById('on').click()\"); return 1"));
  await same('a tab nobody else looks at goes along', '/one,/next,/three,/four');
  await b(nth(1, 'M.selectTab(w, x.id); await sleep(700); return 1'));
  await a(nth(1, `x.lastInput = Date.now() + 500; await x.wc.loadURL(${JSON.stringify(t.at('site', '/later'))}); return 1`));
  check('one you are reading stays, and asks', await t.until(() => b(nth(1, "return !!x.news && x.wc.getURL().endsWith('/next')"))));
  await sleep(500);
  await t.friend.shot('went-on', t.at('site', '/next'));
  await b(nth(1, "S.answered(x, 'stay'); await sleep(700); return 1"));
  check('stay: nobody is moved', (await strip(a)) === '/one,/later,/three,/four' && (await strip(b)) === '/one,/next,/three,/four', `${await strip(a)} | ${await strip(b)}`);
  await a(nth(1, `x.lastInput = Date.now() + 500; await x.wc.loadURL(${JSON.stringify(t.at('site', '/last'))}); return 1`));
  await t.until(() => b(nth(1, 'return !!x.news')));
  await b(nth(1, "S.answered(x, 'go'); return 1"));
  await same('go along: the same page again', '/one,/last,/three,/four');
  await a(nth(1, "M.closeTab(w, x.id); return 1"));
  check('closed while you read it: yours stays, for you alone', await t.until(() => b("return w.tabs.some((x) => x.own && x.wc.getURL().endsWith('/last') && x.news && x.news.gone)")));
  check('…and isn’t brought back by itself', (await sleep(900), await strip(a)) === '/one,/three,/four', await strip(a));
  await b("const x = w.tabs.find((y) => y.own); S.answered(x, 'back'); return 1");
  check('put back for all', await t.until(async () => (await strip(a)).split(',').sort().join() === '/four,/last,/one,/three'));

  // what stays yours
  await a(`const x = M.createTab(w, ${JSON.stringify(t.at('site', '/secret'))}, { background: true }); x.own = true; M.createTab(w, ${JSON.stringify(t.at('site', '/ash'))}, { background: true, burner: true }); const y = M.createTab(w, 'browser://settings/', { background: true }); await sleep(1200); return 1`);
  check('a tab only you see, a burner and the browser’s own pages stay here', !(await b('return JSON.stringify(st().recs)')).match(/secret|ash|settings/));
  await a(`const x = M.createTab(w, ${JSON.stringify(t.at('site', '/mine'))}, { background: true }); await sleep(1500); return 1`);
  await t.until(() => b("return inSpace().some((u) => u.startsWith('/account'))"));
  await b("const x = w.tabs.find((y) => y.pending && y.pending.entries[0].url.includes('/account')); x.pending.entries[0].url = x.pending.entries[0].url.replace('account?of=a', 'mine'); x.wc.session.cookies.set({ url: x.pending.entries[0].url, name: 'b', value: 'b' }); M.selectTab(w, x.id); await sleep(1500); return 1");
  check('a page that sends you on to your own doesn’t take the others along', (await strip(a)).includes('/account?of=a') && !(await strip(a)).includes('of=b'), await strip(a));

  check('tabs others see too aren’t put away for being old', (await a("const x = w.tabs.filter((y) => y.shared); for (const y of x) y.lastShown = 1; const n = await req('./lib/tidy').putAwayOld(w, 1); return n === 0 && x.length > 2")) === true);

  // windows, restarts and no network
  await a("const n = M.createWindow({ hidden: true }); await sleep(500); M.switchWorkspace(n, 'Lamps'); await sleep(300); const there = n.tabs.some((x) => x.shared); n.win.destroy(); return !there").then((ok) => check('a shared space is in one window at a time', ok));
  const before = await strip(b);
  await a("const keep = M.createWindow({ hidden: true }); await sleep(500); M.windows[0].win.close(); await sleep(900); return 1");
  check('closing the window closes nothing for the others', (await strip(b)) === before, await strip(b));
  await a("M.switchWorkspace(M.windows[0], 'Lamps'); await sleep(500); return 1");
  check('opened again in another window, everything is there', (await a("return w.tabs.filter((x) => x.shared).length")) === (await b("return w.tabs.filter((x) => x.shared).length")));
  server.kill();
  await sleep(700);
  await b(`M.createTab(w, ${JSON.stringify(t.at('site', '/offline'))}, { background: true }); await sleep(600); return 1`);
  check('without a network it is kept', await b('return st().out.length > 0'));
  await serve();
  check('…and sent when it is back', await t.until(async () => (await strip(a)).includes('/offline'), 25000));

  // the server knows nothing
  const db = new (require('node:sqlite').DatabaseSync)(path.join(data, 'sync.sqlite'), { readOnly: true });
  const all = JSON.stringify([db.prepare('SELECT * FROM records').all(), db.prepare('SELECT * FROM chains').all()]);
  db.close();
  check('the server holds nothing it could read', all.length > 1000 && !/localhost|Lamps|Dana|Omar|three/.test(all) && !all.includes(link.split('#')[1]));
  check('the secret is only in the keychain', !(await a("return JSON.stringify(M.store.data)")).includes(link.split('#')[1]));

  await b("S.act(w, 'leave'); return 1");
  check('leaving: your tabs stay, and you are gone from the list', (await t.until(() => a("return S.details(w).people.length === 0"))) && (await b("return !M.store.data.shared.length && w.tabs.some((x) => x.workspace === 'Lamps')")));
  await t.friend.main(`M.createTab(w, ${JSON.stringify(link)}); return 1`);
  await t.until(() => t.friend.inPage('browser://join/', "return !document.getElementById('come').hidden"));
  await t.friend.inPage('browser://join/', "document.getElementById('go').click(); return 1").catch(() => {});
  check('a space of that name is there already: the shared one gets another', await t.until(() => b("return (st() || {}).name === 'Lamps 2'")));
  check('the one who made it ends it for all', (await a("return S.act(w, 'stop')")) === true && (await t.until(() => b("return !M.store.data.shared.length && w.tabs.some((x) => x.workspace === 'Lamps 2')"))));
  await t.friend.main(`M.createTab(w, ${JSON.stringify(link)}); return 1`);
  check('its link says it is over', await t.until(() => t.friend.inPage('browser://join/', "return document.getElementById('name').textContent === 'This space is closed'")));
}

async function together() {
  await meet();
  const at = (n) => `const x = w.tabs.filter((y) => y.shared)[${n}];`;
  await a(`${at(0)} M.selectTab(w, x.id); return 1`);
  await b(`${at(2)} M.selectTab(w, x.id); return 1`);
  const faceOn = (who, x, n) => x.ui(`const f = [...document.querySelectorAll('.tab .fc[data-who]')]; return f.length === 1 && f[0].textContent === '${who}' && [...document.querySelectorAll('.tab[data-id]')].filter((e) => e.querySelector('.title') && !e.querySelector('.title').textContent.includes('New')).indexOf(f[0].closest('.tab')) === ${n}`);
  check('each face is on the tab they look at', (await t.until(() => faceOn('O', t, 2))) && (await t.until(() => faceOn('D', t.friend, 0))));
  await t.shot('faces');
  await b(`${at(1)} M.selectTab(w, x.id); return 1`);
  check('and goes along with them', await t.until(() => faceOn('O', t, 1)));

  // on the same page
  await a(`${at(1)} M.selectTab(w, x.id); return 1`);
  const page = t.at('site', '/two');
  check('on the same page', await t.until(async () => (await a('return M.activeTab(w).peers === true')) && (await b('return M.activeTab(w).peers === true'))));
  const spot = await a("const wc = M.activeTab(w).wc; await sleep(500); const p = await wc.executeJavaScript(\"(() => { const r = document.getElementById('one').getBoundingClientRect(); return [Math.round(r.left + r.width / 4), Math.round(r.top + r.height / 2)]; })()\"); globalThis.heard = []; for (let i = 0; i < 4; i++) { wc.sendInputEvent({ type: 'mouseMove', x: p[0] - 30 + i * 10, y: p[1] }); await sleep(120); } return p");
  check('one points, the other sees it on the same words', !!spot && (await t.until(() => b("const r = await M.activeTab(w).wc.executeJavaScriptInIsolatedWorld(999, [{ code: \"globalThis.operecsTools.ask('peers-where')\" }]); return r.length === 1 && r[0].name === 'Dana' && r[0].over === 'one' && !r[0].idle"))), JSON.stringify(await b("return M.activeTab(w).wc.executeJavaScriptInIsolatedWorld(999, [{ code: \"globalThis.operecsTools.ask('peers-where')\" }])").catch((e) => e.message)));
  await t.friend.shot('pointer', page);
  check('the page itself knows nothing of it', await b("return M.activeTab(w).wc.executeJavaScript(\"!window.operecsTools && document.querySelectorAll('operecs-layer').length <= 1 && !document.querySelector('operecs-layer').shadowRoot\")"));

  // follow, and come here
  await b("const p = S.state(w).people[0]; S.act(w, 'follow', p.id); return 1");
  await a(`${at(0)} M.selectTab(w, x.id); return 1`);
  check('following someone takes you where they go', await t.until(() => b(`${at(0)} return w.activeId === x.id`)));
  await a(`${at(0)} x.lastInput = Date.now() + 500; await x.wc.loadURL(${JSON.stringify(t.at('site', '/newer'))}); return 1`);
  check('…to other pages too', await t.until(() => b("return M.activeTab(w).wc.getURL().endsWith('/newer')")));
  // a page that is only waking up when the others go on
  await b(`${at(1)} req('./lib/memory').sleepTab(x); const asleep = !!x.pending; M.selectTab(w, x.id); x.wc.loadURL(${JSON.stringify(t.at('site', '/overtaken'))}).catch(() => {}); return asleep`);
  check('a page overtaken while it wakes up doesn’t come back', (await sleep(1200), await b("return M.activeTab(w).wc.getURL().endsWith('/overtaken')")));
  await b(`${at(2)} M.selectTab(w, x.id); await sleep(400); return 1`);
  check('until you go your own way', (await b('return S.state(w).follow')) === null);
  await a("S.act(w, 'come'); return 1");
  check('“have a look at this”', await t.until(() => t.friend.ui("return !document.getElementById('comeover').hidden && document.querySelector('.co-go').textContent.includes('newer')")));
  await t.friend.shot('come');
  await t.friend.ui("document.querySelector('.co-go').click(); return 1");
  check('…and one click is there', await t.until(() => b(`${at(0)} return w.activeId === x.id`)));

  // the panel
  await t.ui("document.getElementById('people').click(); return 1");
  check('the panel tells who is where', await t.until(() => t.ui("const p = document.getElementById('sitepopup'); return !p.hidden && p.querySelector('.pp-title').textContent === 'Lamps' && p.querySelector('.pp-go b').textContent === 'Omar' && p.querySelector('.pp-go .pp-words').textContent.includes('newer')")));
  await t.shot('people');
  await a("E.clipboard.writeText = (x) => { globalThis.copied = x; }; return 1");
  await t.ui("document.querySelector('.pp-link .pp-main').click(); return 1");
  check('the link is copied', await t.until(() => a("return /#[\\w-]{43}$/.test(globalThis.copied || '')")));
  await b("S.setMe({ name: 'Omar R.', color: '#1fa971' }); return 1");
  check('a new name reaches everyone', await t.until(() => a("return S.state(w).people[0].name === 'Omar R.' && S.state(w).people[0].color === '#1fa971'")));
  await b("req('./lib/spaces').rename('Lamps', 'Lamp room'); req('./lib/spaces').setLook('Lamp room', { color: '#1f9d63', texture: 'contours', strength: 60 }); return 1");
  check('so do the space’s name and look', await t.until(() => a("return w.activeWorkspace === 'Lamp room' && req('./lib/spaces').lookOf('Lamp room').color === '#1f9d63'")));
  await t.friend.main('E.powerMonitor.getSystemIdleTime = () => 0; w.win.minimize(); return 1'); // (whoever is at this computer doesn’t count)
  check('someone who isn’t looking is away', await t.until(() => a('return S.state(w).people[0].away'), 20000));
  await t.friend.main('w.win.restore(); return 1');
  check('…until they look again', await t.until(() => a('return !S.state(w).people[0].away'), 20000));
  await t.friend.main('E.app.exit(0); return 1').catch(() => {});
  check('and gone when they quit', await t.until(() => a('return S.state(w).people.length === 0')));
}

const t = harness({ file: __filename, parts: { tabs: over(tabs), together: over(together) }, friends: ['tabs', 'together'], ports: 9040, site, env: { OPERECS_SPACE_SERVER: SERVER } });
t.start();
