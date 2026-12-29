'use strict';

// The tools that work inside pages (page-tools/) and what they leave behind: live pieces
// (lib/pieces.js), restyled sites (lib/restyle.js), highlights (lib/marks.js), and the look of each
// space (lib/spaces.js), and pointing at what looks wrong (lib/fix.js; a stand-in answers for Claude Code).
//
//   node scripts/pagetools-test.js            all parts, two at a time
//   node scripts/pagetools-test.js <part>     cutting | restyling | marking | spaces | pointing
//
// Needs no network: the pages come from a small server of its own. Every page forbids styles, scripts
// and pictures from elsewhere, as strict sites do: the tools have to work there too.

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { check, harness, same, sleep } = require('./test-harness');

let score = 1;
const site = http.createServer((q, s) => {
  const { pathname } = new URL(q.url, 'http://x');
  if (pathname === '/s.css') return s.setHeader('content-type', 'text/css'), s.end('body{margin:0;background:#fff;color:#222;font:18px system-ui}#score{margin:40px;width:420px;height:160px;background:#0a5;color:#fff;border-radius:16px;font-size:60px}a{color:#06c}.btn{background:#06c;color:#fff;border:0;padding:12px 20px}p{margin:20px 40px;color:#666}');
  if (pathname === '/score') return s.end(String(score));
  if (pathname === '/live.js') return s.setHeader('content-type', 'text/javascript'), s.end("setInterval(async () => { document.getElementById('n').textContent = await (await fetch('/score')).text(); }, 400);");
  s.setHeader('content-type', 'text/html');
  s.setHeader('content-security-policy', "default-src 'none'; style-src 'self'; script-src 'self'; connect-src 'self'");
  s.end(`<!doctype html><title>${pathname === '/' ? 'Match day' : pathname}</title><link rel="stylesheet" href="/s.css"><script src="/live.js" defer></script><section id="score">Goals <span id="n">0</span></section><p>Some words about it, <a id="go" href="/more">more</a></p><button class="btn">Buy</button>`);
});

const input = (e) => t.main(`M.activeTab(w).wc.sendInputEvent(${JSON.stringify(e)}); return 1`);
const click = async (x, y) => {
  await input({ type: 'mouseMove', x, y });
  await sleep(120);
  for (const type of ['mouseDown', 'mouseUp']) await input({ type, x, y, button: 'left', clickCount: 1 });
};
const key = async (keyCode) => { for (const type of keyCode === 'Return' ? ['keyDown', 'char', 'keyUp'] : ['keyDown', 'keyUp']) await input({ type, keyCode }); };
const run = (id) => t.main(`M.runShortcutAction(${JSON.stringify(id)}, w); return 1`);
const styleOf = (url, sel, prop) => t.inPage(url, `return getComputedStyle(document.querySelector('${sel}')).${prop}`);

async function cutting() {
  const P = t.at('live');
  const pieces = () => t.main('return M.store.data.pieces || []');
  await t.open(P);
  await run('cut-piece');
  await t.until(() => t.inPage(P, "return !!document.querySelector('operecs-layer')"));
  await sleep(300);
  await click(200, 100);
  await sleep(900);
  await t.shot('cut', P);
  check('nothing is kept before it is asked for', (await pieces()).length === 0);
  await key('Return');
  const [p] = (await t.until(async () => { const l = await pieces(); return l.length && l; })) || [];
  check('one click cuts a part out', p && p.s === '#score' && p.w === 420 && p.h === 160, JSON.stringify(p));
  check('the page never sees the tool', await t.inPage(P, 'return typeof operecsTools === "undefined" && typeof operecsPage === "undefined"'));
  await t.open('browser://newtab/');
  const N = 'browser://newtab/';
  check('it is on the new tab page, live', await t.until(() => t.inPage(N, "return document.querySelectorAll('.piece.live img').length > 0")));
  const picture = () => t.inPage(N, "const i = document.querySelector('.piece-view img:last-child'); return i ? i.src : ''");
  const before = await picture();
  score = 88;
  check('…and follows the page', !!(await t.until(async () => { const now = await picture(); return now && now !== before; })));
  check('its picture is encrypted on the disk', await t.main("const f = req('path').join(E.app.getPath('userData'), 'pieces'); return req('fs').readdirSync(f).every((x) => !req('fs').readFileSync(req('path').join(f, x)).includes(Buffer.from([0xff, 0xd8, 0xff])))"));
  await t.main(`req('./lib/pieces').float(${JSON.stringify(p.id)}); return 1`);
  const float = () => t.main("const f = E.BaseWindow.getAllWindows().find((x) => x.isAlwaysOnTop() && x !== w.win); return f && { ...f.getContentBounds(), top: f.isAlwaysOnTop(), views: f.contentView.children.length, zoom: f.contentView.children[0].webContents.getZoomFactor(), at: f.contentView.children[0].getBounds() }");
  const f = await t.until(async () => { const x = await float(); return x && x.views === 1 && x; });
  check('it floats over every app, exactly as large as it was', f && f.width === 420 && Math.abs(f.height - 160) < 3 && f.at.x === -40, JSON.stringify(f));
  await t.main("const f = E.BaseWindow.getAllWindows().find((x) => x.isAlwaysOnTop() && x !== w.win); f.setContentSize(840, 320); return 1");
  check('…and grows with its window', await t.until(async () => { const x = await float(); return Math.abs(x.zoom - 2) < 0.02 && x.at.x === -80; }), JSON.stringify(await float()));
  check('it would float again after a restart', (await pieces())[0].floats === true);
  await t.main("globalThis.wrong = []; process.on('uncaughtException', (e) => wrong.push(e.message)); return 1");
  await t.main("const f = E.BaseWindow.getAllWindows().find((x) => x.isAlwaysOnTop() && x !== w.win); E.ipcMain.emit('pieces:act', { sender: f.contentView.children[0].webContents }, 'close'); return 1"); // its own close button
  check('closed, it is back on the new tab page', await t.until(async () => !(await float())) && (await pieces()).length === 1);
  await sleep(300);
  check('…without an error, and stays closed after a restart', same(await t.main('return wrong'), []) && !(await pieces())[0].floats, JSON.stringify([await t.main('return wrong'), (await pieces())[0]]));
  await t.inPage(N, "document.querySelector('.piece-acts button:last-child').click(); return 1");
  check('removing asks nothing but can be undone', await t.until(async () => (await pieces()).length === 0) && (await t.inPage(N, "document.querySelector('.piece-undo button').click(); return 1")) && await t.until(async () => (await pieces()).length === 1));
  await t.main(`const n = await M.createWindow({ private: true }); await sleep(600); const x = M.createTab(n, ${JSON.stringify(P)}); await sleep(1200); M.runShortcutAction('cut-piece', n); await sleep(400); return 1`);
  check('private windows cut nothing', await t.main("const n = M.windows.find((x) => x.private); const has = await M.activeTab(n).wc.executeJavaScriptInIsolatedWorld(999, [{ code: '!!globalThis.operecsTools' }]); n.win.destroy(); return !has"));
}

async function restyling() {
  const P = t.at('shop');
  await t.open(P);
  await run('restyle');
  await t.until(() => t.inPage(P, "return !!document.querySelector('operecs-layer')"));
  await sleep(700);
  const wide = await t.inPage(P, 'return innerWidth');
  await click(wide - 280, 160); // the first dark theme
  await sleep(1100);
  await t.shot('restyle', P);
  check('one click gives the page another look', (await styleOf(P, 'html', 'backgroundColor')) === 'rgb(11, 10, 15)', await styleOf(P, 'html', 'backgroundColor'));
  const light = (rgb) => { const [r, g, b] = rgb.match(/[\d.]+/g).map(Number); return (r * 0.3 + g * 0.6 + b * 0.1) / 255; };
  check('text stays readable', light(await styleOf(P, 'p', 'color')) > 0.4, await styleOf(P, 'p', 'color'));
  const hue = (rgb) => { const [r, , b] = rgb.match(/[\d.]+/g).map(Number); return b - r; };
  check('buttons take the accent', hue(await styleOf(P, '.btn', 'backgroundColor')) > 30, await styleOf(P, '.btn', 'backgroundColor'));
  await key('Escape');
  await t.until(() => t.inPage(P, "return !document.querySelector('operecs-layer')"));
  check('Escape leaves everything as it was', (await styleOf(P, 'body', 'backgroundColor')) === 'rgb(255, 255, 255)' && !(await t.inPage(P, "return !!document.querySelector('[data-operecs-r]')")) && Object.keys(await t.main('return M.store.data.restyles || {}')).length === 0);
  await run('restyle');
  await sleep(700);
  await click(wide - 280, 160);
  await sleep(1000);
  await click(wide - 90, 528); // Done
  const kept = await t.until(() => t.main("return (M.store.data.restyles || {})['shop.localhost']"));
  check('Done keeps it for the site', kept && kept.theme.bg === '#0b0a0f', JSON.stringify(kept));
  await t.open(t.at('shop', '/more'));
  check('the whole site wears it from the start', await t.until(async () => (await styleOf(t.at('shop', '/more'), 'body', 'backgroundColor')) === 'rgb(11, 10, 15)') && (await styleOf(t.at('shop', '/more'), 'body', 'visibility')) === 'visible');
  await t.inPage(t.at('shop', '/more'), "const p = document.createElement('p'); p.id = 'late'; p.textContent = 'New'; document.body.append(p); return 1");
  check('what comes later is dressed as well', !!(await t.until(async () => light(await styleOf(t.at('shop', '/more'), '#late', 'color')) > 0.4)));
  await t.open(t.at('other'));
  check('other sites are left alone', (await styleOf(t.at('other'), 'body', 'backgroundColor')) === 'rgb(255, 255, 255)');
  check('nonsense from a page is not kept', await t.main("const R = req('./lib/restyle'); const { ipcMain } = E; const x = M.activeTab(w); ipcMain.emit('restyle:keep', { sender: x.wc, senderFrame: x.wc.mainFrame }, { theme: { bg: 'red;}*{', fg: '#000000', accent: '#000000' } }); return !M.store.data.restyles['other.localhost']"));
}

async function marking() {
  const P = t.at('read', '/words');
  const kept = () => t.main('return M.store.data.marks || []');
  const painted = (url = P) => t.inPage(url, "return ['honey', 'fern', 'rose', 'violet'].flatMap((k) => [...(CSS.highlights.get(`operecs-${k}`) || [])].map((r) => [k, r.toString()]))");
  const select = (from, to) => t.inPage(P, `const n = document.querySelector('p').firstChild; const r = document.createRange(); r.setStart(n, ${from}); r.setEnd(n, ${to}); getSelection().removeAllRanges(); getSelection().addRange(r); return 1`);
  await t.open(P);
  await select(7, 9); // the middle of "words"
  await run('highlight');
  const [m] = (await t.until(async () => { const l = await kept(); return l.length && l; })) || [];
  check('a selection is marked, in whole words', m && m.text === 'words' && m.ink === 'honey', JSON.stringify(m));
  check('…and painted without changing the page', await t.until(async () => same(await painted(), [['honey', 'words']])) && (await t.inPage(P, "return document.querySelector('p').childNodes[0].data.startsWith('Some words')")));
  await t.shot('mark', P);
  for (const c of ['n']) await key(c);
  await sleep(150);
  for (const c of 'why') await input({ type: 'char', keyCode: c });
  await key('Return');
  check('a note goes with it', await t.until(async () => (await kept())[0].note === 'why'), JSON.stringify(await kept()));
  await run('highlight');
  await sleep(500);
  await key('3');
  const box = await t.inPage(P, "const n = document.querySelector('p').firstChild; const r = document.createRange(); r.setStart(n, 11); r.setEnd(n, 19); const b = r.getBoundingClientRect(); return [Math.round(b.left + 3), Math.round(b.top + b.height / 2), Math.round(b.right - 3)]");
  await input({ type: 'mouseDown', x: box[0], y: box[1], button: 'left', clickCount: 1 });
  for (const x of [box[0] + 10, box[2]]) { await input({ type: 'mouseMove', x, y: box[1], modifiers: ['leftButtonDown'] }); await sleep(40); }
  await input({ type: 'mouseUp', x: box[2], y: box[1], button: 'left', clickCount: 1 });
  check('the pen marks what it goes over, in its ink', await t.until(async () => same((await kept()).map((x) => [x.ink, x.text]), [['honey', 'words'], ['rose', 'about it']])), JSON.stringify((await kept()).map((x) => [x.ink, x.text])));
  const go = await t.inPage(P, "const b = document.getElementById('go').getBoundingClientRect(); return [Math.round(b.x + 5), Math.round(b.y + 8)]");
  await click(...go);
  await sleep(300);
  check('links don\u2019t open under it', (await t.main('return M.activeTab(w).wc.getURL()')) === P);
  await key('Escape');
  await t.main('M.activeTab(w).wc.reload(); return 1');
  check('they are there again when the page is', await t.until(async () => same(await painted(), [['honey', 'words'], ['rose', 'about it']])));
  await t.inPage(P, "const p = document.querySelector('p'); const next = p.cloneNode(true); next.prepend('New here. '); p.replaceWith(next); return 1");
  check('…and found again when the page changes', await t.until(async () => same(await painted(), [['honey', 'words'], ['rose', 'about it']])), JSON.stringify(await painted()));
  await t.main("w.notesTab = 'marks'; M.toggleNotes(w); return 1");
  const N = 'browser://notes/';
  check('Notes has all of them', await t.until(() => t.inPage(N, "return document.querySelectorAll('#marks .mark').length === 2 && document.querySelector('.mark-note').textContent === 'why'")));
  await t.inPage(N, "document.querySelector('.mark-acts [aria-label=Remove]').click(); return 1");
  check('one removed there is gone in the page', await t.until(async () => (await kept()).length === 1 && (await painted()).length === 1));
  await t.inPage(N, "document.getElementById('mark-undo').click(); return 1");
  check('…and back with Undo', await t.until(async () => (await kept()).length === 2 && (await painted()).length === 2));
  await t.inPage(N, "document.querySelector('.mark-page > header .x').click(); return 1");
  check('a page\u2019s highlights make a note', await t.until(async () => { const f = await t.main("const n = req('./lib/notes'); const l = await n.list(); return l[0] ? l[0].text : ''"); return f.includes('> words') && f.includes('why') && f.includes('/words'); }));
  await t.main(`const n = await M.createWindow({ private: true }); await sleep(600); const x = M.createTab(n, ${JSON.stringify(P)}); await sleep(1200); await x.wc.executeJavaScript("getSelection().selectAllChildren(document.querySelector('p'))"); M.runShortcutAction('highlight', n); await sleep(500); n.win.destroy(); return 1`);
  check('private windows keep none', (await kept()).length === 2);
}

async function spaces() {
  const N = 'browser://newtab/';
  const now = () => t.main("return { name: w.activeWorkspace || 'Default', frame: w.frameColor, looks: M.store.data.spaces || {} }");
  const wheel = (dx) => t.main(`w.chromeView.webContents.sendInputEvent({ type: 'mouseWheel', x: 700, y: 19, deltaX: ${dx}, deltaY: 0, canScroll: true, hasPreciseScrollingDeltas: true }); return 1`);
  check('the first space is as plain as ever', !(await t.ui("return document.body.classList.contains('look')")));
  const plain = (await now()).frame;
  for (let i = 0; i < 4; i++) { await wheel(-18); await sleep(16); }
  const reading = t.ui('return spaces.move && spaces.move.p');
  for (let i = 0; i < 12; i++) { await wheel(-0.1); await sleep(16); } // (the fingers rest)
  const p = await reading;
  check('two fingers pull the next one in', p > 0.1 && p < 0.4 && (await now()).name === 'Default', String(p));
  await t.until(() => t.ui('return !spaces.move'));
  check('…let go too early, it goes back', (await now()).name === 'Default' && (await t.ui("return spaces.now.name")) === 'Default');
  for (let i = 0; i < 10; i++) { await wheel(-18); await sleep(16); }
  check('…far enough, it stays', await t.until(async () => (await now()).name === 'Work'));
  await t.until(() => t.ui('return !spaces.move'));
  check('it has a look of its own, over the whole window', (await t.ui("return document.body.classList.contains('look') && !document.getElementById('space-canvas').hidden")) && (await now()).frame !== plain);
  check('…its new tab page too', await t.until(() => t.inPage(N, "return document.body.classList.contains('look') && !document.getElementById('space').hidden")));
  await t.shot('space', N);
  await t.inPage(N, "document.getElementById('customize').click(); await new Promise((r) => setTimeout(r, 300)); document.querySelector('#looks [title=Fern]').click(); return 1");
  check('another look is one click', await t.until(async () => (await now()).looks.Work && (await now()).looks.Work.color === '#1f9d63'));
  check('…and the toolbar follows at once', await t.until(() => t.ui("return spaces.now.look && spaces.now.look.color === '#1f9d63'")));
  check('other spaces keep theirs', !('Personal' in (await now()).looks) && (await t.main("return req('./lib/spaces').lookOf('Personal').color")) === '#e4572e');
  await t.inPage(N, "const n = document.getElementById('space-name'); n.value = 'Studio'; n.dispatchEvent(new Event('change')); return 1");
  check('a space can be renamed, with its tabs and look', await t.until(async () => { const s = await now(); return s.name === 'Studio' && s.looks.Studio && !s.looks.Work; }) && same(await t.main('return w.workspaces'), ['Default', 'Studio', 'Personal']) && (await t.main("return w.tabs.filter((x) => x.workspace === 'Studio').length")) > 0);
  await t.inPage(N, "document.querySelector('#looks [title=\"No look\"]').click(); return 1");
  check('no look is a choice too', await t.until(async () => (await now()).looks.Studio === null && !(await t.ui("return document.body.classList.contains('look')"))));
  await t.main("await M.createWindow({ private: true }); await sleep(900); return 1");
  check('private windows stay violet', (await t.main("return M.windows.find((x) => x.private).frameColor")) === '#120a22');
}

// Answers like Claude Code does when a program asks it, writes down what it was asked, changes nothing
const STAND_IN = `#!/usr/bin/env node
let q = '';
const say = (o) => process.stdout.write(JSON.stringify({ session_id: 'stand-in-0001', ...o }) + '\\n');
process.stdin.on('data', (d) => (q += d)).on('end', () => {
  require('fs').writeFileSync('asked.json', JSON.stringify({ args: process.argv.slice(2), q }));
  say({ type: 'system', subtype: 'init' });
  if (q.includes('take forever')) return setInterval(() => {}, 1000);
  say({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Edit', input: { file_path: process.cwd() + '/Shop.jsx' } }] } });
  setTimeout(() => say({ type: 'result', subtype: 'success', is_error: false, result: 'Done.\\n\\n1: Made it green\\n**2**: Moved it up' }), 1500);
});
`;

async function pointing() {
  const P = t.at('mine');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'operecs-mine-'));
  const asked = () => { try { return JSON.parse(fs.readFileSync(path.join(dir, 'asked.json'), 'utf8')); } catch { return null; } };
  fs.writeFileSync(path.join(dir, 'claude'), STAND_IN, { mode: 0o755 });
  await t.main(`process.env.OPERECS_TEST_CLAUDE = ${JSON.stringify(path.join(dir, 'claude'))}; return 1`);
  check('the folder of a site is found by the program that serves it', (await t.main(`const f = req('./lib/fix'); return [f.projectOf(${JSON.stringify(path.join(__dirname, '..', 'ui', 'fonts'))}), f.isLocal('http://localhost:3000/'), f.isLocal('https://example.com/')]`)).join() === `${path.join(__dirname, '..')},true,false`);
  await t.main(`M.store.data.fixFolders = { ${JSON.stringify(P.slice(0, -1))}: ${JSON.stringify(dir)} }; return 1`);
  // what the page shows of the tool's work: nothing, so what it does is read from where it is kept
  const layer = () => t.inPage(P, "return document.querySelectorAll('operecs-layer').length");
  const point = async (sel, note) => {
    const [x, y] = await t.inPage(P, `const r = document.querySelector('${sel}').getBoundingClientRect(); return [Math.round(r.x + 8), Math.round(r.y + r.height / 2)]`);
    await click(x, y);
    await sleep(500);
    for (const c of note) await input({ type: 'char', keyCode: c });
    await key('Return');
    await sleep(250);
  };
  const send = async () => { for (const type of ['keyDown', 'keyUp']) await input({ type, keyCode: 'Return', modifiers: ['cmd'] }); };
  await t.open(P);
  await run('point');
  await t.until(async () => (await layer()) === 1);
  await sleep(500);
  await point('.btn', 'Make it green');
  await point('#go', 'Higher up');
  await t.shot('pins', P);
  check('nothing is sent before it is asked for', !asked());
  await send();
  const a = await t.until(async () => asked());
  check('each place goes to Claude Code with its note', a && a.q.includes('## 1. Make it green') && a.q.includes('## 2. Higher up') && a.q.includes('<button class="btn">Buy</button>') && a.q.includes('#go'), a && a.q.slice(0, 200));
  check('…in the folder of the site, allowed to change files only', a && a.args.includes('acceptEdits') && !a.args.some((x) => /dangerous|bypass/i.test(x)));
  check('…with pictures of it', a && [...a.q.matchAll(/\/\S+\.png/g)].length === 3 && [...a.q.matchAll(/\/\S+\.png/g)].every(([f]) => fs.existsSync(f)));
  await t.main('M.activeTab(w).wc.reload(); return 1');
  check('its work is followed across a reload', await t.until(async () => (await layer()) === 1));
  await sleep(1800);
  await t.shot('fixed', P);
  await run('point');
  await t.until(async () => (await layer()) === 1);
  await sleep(500);
  await point('.btn', 'take forever');
  fs.rmSync(path.join(dir, 'asked.json'));
  await send();
  await t.until(async () => asked());
  const running = () => t.main("return req('child_process').execFileSync('/bin/ps', ['-axo', 'command']).toString().split('\\n').filter((l) => l.includes('operecs-mine-') && l.includes('stream-json')).length");
  const before = await running();
  await sleep(400);
  await t.shot('stop', P);
  const b = await t.inPage(P, 'return [innerWidth / 2, innerHeight - 45]');
  let x = Math.round(b[0]);
  for (; x < b[0] + 260 && (await running()); x += 22) await click(x, Math.round(b[1])); // (Stop is the last button of the bar)
  check('Stop stops it', before > 0 && (await t.until(async () => !(await running()))), `${before} running, clicked up to ${x}`);
  fs.rmSync(dir, { recursive: true, force: true });
}

const t = harness({ file: __filename, parts: { cutting, restyling, marking, spaces, pointing }, ports: 8980, site });
t.start();
