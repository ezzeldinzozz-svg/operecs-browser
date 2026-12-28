'use strict';

// What the browser keeps ready for its owner: the paper made of saved pages (lib/later.js), what it does
// with videos (lib/video.js; the clip is a test pattern made for this), up to four pages in a window
// (lib/split.js, lib/arrange.js, ui/split.js) and the shelf (lib/shelf.js).
//
//   node scripts/desk-test.js            all parts, two at a time
//   node scripts/desk-test.js <part>     paper | videos | four | shelf
//
// Needs no network: the pages come from a small server of its own. Nothing is spoken aloud: the paper
// gets a voice that makes no sound.

const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { check, harness, same, sleep } = require('./test-harness');

// A plain picture, w × h, as PNG
function png(w, h, [r, g, b]) {
  const crc = (buf) => { let c = ~0; for (const x of buf) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]); const out = Buffer.alloc(8); out.writeUInt32BE(data.length, 0); const end = Buffer.alloc(4); end.writeUInt32BE(crc(body), 0); return Buffer.concat([out.subarray(0, 4), body, end]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(w * 3).map((_, i) => [r, g, b][i % 3])]);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(Buffer.concat(Array(h).fill(row)))), chunk('IEND', Buffer.alloc(0))]);
}
const LINE = 'The keeper climbed the stairs every evening, lit the lamp and wrote down what the sea was like. ';
const CLIP = fs.readFileSync(path.join(__dirname, 'fixtures', 'clip.mp4')); // 24 seconds
let asked = 0;
const site = http.createServer((q, s) => {
  const { pathname } = new URL(q.url, 'http://x');
  if (pathname.endsWith('.png')) return s.setHeader('content-type', 'image/png'), s.end(png(900, 500, [40, 90, 160]));
  if (pathname === '/clip.mp4') {
    const m = /bytes=(\d+)-(\d*)/.exec(q.headers.range || '');
    const [from, to] = [m ? +m[1] : 0, m && m[2] ? +m[2] : CLIP.length - 1];
    s.writeHead(m ? 206 : 200, { 'content-type': 'video/mp4', 'accept-ranges': 'bytes', ...(m ? { 'content-range': `bytes ${from}-${to}/${CLIP.length}` } : {}) });
    return s.end(CLIP.subarray(from, to + 1));
  }
  if (pathname === '/film' || pathname === '/outside') return s.setHeader('content-type', 'text/html'), s.end(`<!doctype html><title>A film: one/two</title><style>body{margin:0}video,iframe{width:800px;height:450px;border:0;display:block}</style>${pathname === '/film' ? '<video src="/clip.mp4" muted></video><input id="in">' : `<iframe src="${t.at('player', '/film')}" allow="autoplay"></iframe>`}`);
  asked++;
  s.setHeader('content-type', 'text/html');
  const name = pathname.slice(1) || 'home';
  if (name === 'app') return s.end('<!doctype html><title>An app</title><h1>Just buttons</h1><button>One</button>');
  s.end(`<!doctype html><html lang="en"><title>${name}</title><meta property="og:title" content="The ${name} story"><meta property="og:image" content="/lead-${name}.png"><nav><a href="/x">Menu</a></nav>
    <article><h1>The ${name} story</h1><p>${LINE.repeat(3)}<b>Bold words</b> and <a href="/more">a link</a>. <img src="x" onerror="window.bad = 1"></p>${`<p>${LINE.repeat(6)}</p>`.repeat(6)}<h2>Later</h2><figure><img src="/inside.png" width="900" height="500"><figcaption>The lamp</figcaption></figure><blockquote>It never went out.</blockquote><script>window.bad = 1</script><p>${LINE.repeat(4)}</p></article>`);
});

async function paper() {
  const P = 'browser://paper/';
  const later = (code) => t.main(`const later = req('./lib/later'); ${code}`);
  await t.open(t.at('news', '/harbour'));
  await t.main("M.runShortcutAction('save-later', w); return 1");
  const [first] = (await t.until(async () => { const l = await later('return later.list()'); return l.length && l; })) || [];
  check('saving a page keeps a copy of it', await t.until(() => later(`const s = await later.story('${first.id}'); return s && s.words > 300 && !!s.lead`)));
  const s = await later(`return later.story('${first.id}')`);
  check('…of its words and pictures, not its code', s.title === 'The harbour story' && s.blocks.some((b) => b.t === 'img' && b.cap === 'The lamp') && s.blocks.some((b) => b.t === 'q') && !JSON.stringify(s).includes('window.bad') && !JSON.stringify(s).includes('Menu'), JSON.stringify(s).slice(0, 200));
  check('…encrypted on the disk', await t.main("const f = req('path').join(E.app.getPath('userData'), 'paper'); const l = req('fs').readdirSync(f); return l.length === 3 && l.every((x) => { const b = req('fs').readFileSync(req('path').join(f, x)); return !b.includes('keeper') && !b.includes('PNG'); })"));
  // pages saved before there was a paper
  await later(`for (const [i, n] of ['island', 'app', 'storm'].entries()) later.list().push({ id: req('crypto').randomUUID(), url: '${t.at('news', '/')}' + n, title: n, icon: '', added: Date.now() - (i + 1) * 60000, read: false }); M.store.save(); return 1`);
  await t.open('browser://newtab/');
  check('the new tab page has it folded', await t.until(() => t.inPage('browser://newtab/', "return !document.getElementById('paper-tile').hidden && document.querySelector('.fold-title').textContent === 'The harbour story'")));
  await t.open(P);
  check('the others are fetched when it is opened', await t.until(() => t.inPage(P, "return document.querySelectorAll('#stories .item:not(.coming)').length === 3 && document.querySelectorAll('#briefs .item').length === 1"), 20000));
  await t.shot('paper', P);
  const before = asked;
  await t.main("E.session.defaultSession.enableNetworkEmulation({ offline: true }); return 1");
  await t.inPage(P, "document.querySelector('.item.lead a').click(); return 1");
  check('a story opens without a connection', await t.until(() => t.inPage(P, "const i = document.querySelector('#story .hero img'); return !document.getElementById('story').hidden && i && i.naturalWidth === 900 && document.querySelector('#story h1').textContent === 'The harbour story'")) && asked === before);
  check('nothing of a page runs in it', !(await t.inPage(P, "return !!window.bad || !!document.querySelector('#story script, #story [onerror]')")));
  await t.shot('story', P);
  await t.inPage(P, "document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return 1");
  await t.until(() => t.inPage(P, "return !document.getElementById('front').hidden"));
  await t.inPage(P, `let u = null, h = 0; window.said = []; speechSynthesis.cancel = () => { clearInterval(h); u = null; }; speechSynthesis.speak = (x) => { u = x; said.push(x.text); const words = [...x.text.matchAll(/\\S+/g)]; let i = 0; h = setInterval(() => { if (u !== x) return; if (i >= words.length) { clearInterval(h); return x.onend({}); } const m = words[(i += 12) - 12]; if (m) x.onboundary({ name: 'word', charIndex: m.index, charLength: m[0].length }); }, 4); }; document.querySelector('.ear button').click(); return 1`);
  check('it is read aloud, with the word that is said marked', await t.until(() => t.inPage(P, "const h = CSS.highlights.get('word'); return !!h && [...h][0].toString().length > 0 && said[0] === 'The harbour story'")));
  check('…one story after another', await t.until(() => t.inPage(P, "return said.includes('The island story') && document.querySelector('#story h1').textContent === 'The island story'"), 15000));
  check('…and what was read is done', (await later(`return later.list().find((x) => x.id === '${first.id}').read`)) === true);
  await t.inPage(P, "document.getElementById('p-stop').click(); return 1");
  await t.main("E.session.defaultSession.disableNetworkEmulation(); return 1");
  await later(`later.remove('${first.id}'); return 1`);
  check('removing a page removes its copy', await t.until(() => t.main(`return !req('fs').readdirSync(req('path').join(E.app.getPath('userData'), 'paper')).some((x) => x.startsWith('${first.id}'))`)));
  check('the list is still the list', same(await t.ui("return (await browserAPI.laterList()).map((x) => x.title)"), ['island', 'app', 'storm']));
}

async function videos() {
  const P = t.at('films', '/film');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'operecs-frames-'));
  await t.main(`M.store.data.settings.downloadDir = ${JSON.stringify(dir)}; return 1`);
  const input = (e) => t.main(`M.activeTab(w).wc.sendInputEvent(${JSON.stringify(e)}); return 1`);
  const key = async (keyCode) => { for (const type of ['keyDown', 'keyUp']) await input({ type, keyCode }); };
  const video = (body, url = P) => t.inPage(url, `const v = document.querySelector('video'); ${body}`);
  const layers = (url = P) => t.inPage(url, "return document.querySelectorAll('operecs-layer').length");
  const tools = () => t.main("M.runShortcutAction('video-tools', w); return 1");
  await t.open(P);
  await video('v.currentTime = 8; await v.play(); return 1');
  await tools();
  await t.until(async () => (await layers()) === 1);
  await sleep(1200);
  await t.shot('film', P);
  for (let i = 0; i < 6; i++) await key(']');
  check('any speed, by a tenth', Math.abs((await video('return v.playbackRate')) - 1.6) < 0.001, await video('return v.playbackRate'));
  await video('v.currentTime = 12; return 1');
  await sleep(150);
  await key('l');
  await sleep(600);
  await t.shot('film-loop', P);
  await video('v.playbackRate = 8; return 1');
  const seen = [];
  for (let i = 0; i < 16; i++) { seen.push(await video('return v.currentTime')); await sleep(110); }
  check('a loop stays in its part, and starts over', Math.min(...seen.slice(3)) > 11.4 && Math.max(...seen) < 18.8 && seen.some((x, i) => i && x < seen[i - 1]), seen.map((x) => x.toFixed(1)).join(' '));
  await key('l');
  await video('v.pause(); v.playbackRate = 1; v.currentTime = 5; return 1');
  await sleep(300);
  await key('.');
  check('one frame at a time', await t.until(async () => { const x = await video('return v.currentTime'); return x > 5.01 && x < 5.3; }));
  await key('s');
  const file = await t.until(async () => fs.readdirSync(dir)[0]);
  check('a frame is saved at its own size, by title and time', file === 'A film one two 00.05.png' && same([...fs.readFileSync(path.join(dir, file)).subarray(16, 24)], [0, 0, 0, 192, 0, 0, 0, 108]), file);
  await key('n');
  await sleep(400);
  for (const c of 'here it turns') await input({ type: 'char', keyCode: c });
  await key('Return');
  const kept = () => t.main("return M.store.data.marks || []");
  const [m] = (await t.until(async () => { const l = await kept(); return l.length && l; })) || [];
  check('a moment is kept with its note', m && m.note === 'here it turns' && Math.abs(m.t - 5.1) < 0.3 && m.page === P, JSON.stringify(m));
  check('…its picture encrypted on the disk', await t.until(() => t.main("const f = req('path').join(E.app.getPath('userData'), 'moments'); const l = req('fs').readdirSync(f); return l.length === 1 && !req('fs').readFileSync(req('path').join(f, l[0])).includes(Buffer.from([0xff, 0xd8, 0xff]))")));
  await t.inPage(P, "document.getElementById('in').focus(); return 1");
  await key('l');
  check('letters typed in the page are the page\u2019s', (await t.until(() => t.inPage(P, "return document.getElementById('in').value === 'l'"), 1200)) !== undefined && (await layers()) === 1);
  await t.main("w.notesTab = 'marks'; M.toggleNotes(w); return 1");
  const N = 'browser://notes/';
  check('Notes shows it with its picture and time', await t.until(() => t.inPage(N, "const i = document.querySelector('.moment-pic img'); return !!i && i.naturalWidth > 100 && document.querySelector('.moment-pic b').textContent === '0:05' && document.querySelector('.moment-note').textContent === 'here it turns'")));
  await video('v.currentTime = 20; return 1');
  await t.inPage(N, "document.querySelector('.mark-moment').click(); return 1");
  check('…and leads back to it', await t.until(async () => { const x = await video('return [v.currentTime, v.paused]'); return x[0] > 5 && x[0] < 9 && !x[1]; }));
  await tools();
  check('the same shortcut closes it', await t.until(async () => (await layers()) === 0));
  await t.main("M.toggleNotes(w); return 1");
  // a player in a frame
  const O = t.at('films', '/outside');
  await t.open(O);
  const inner = (code) => t.main(`return M.activeTab(w).wc.mainFrame.framesInSubtree[1].executeJavaScript(${JSON.stringify(code)}, true)`);
  await t.until(() => inner("document.querySelector('video').readyState >= 2"));
  await tools();
  check('it works in a player inside another page', await t.until(async () => (await inner("document.querySelectorAll('operecs-layer').length")) === 1 && (await layers(O)) === 0));
  await sleep(500);
  const c = await t.connect(await t.target(t.PAGES, t.at('player', '/film'))); // (sendInputEvent only reaches the page itself, not a frame in it)
  for (const type of ['keyDown', 'keyUp']) await c.send('Input.dispatchKeyEvent', { type, key: 's', code: 'KeyS', windowsVirtualKeyCode: 83 });
  c.close();
  check('…and saves from there', await t.until(async () => fs.readdirSync(dir).length === 2), fs.readdirSync(dir).join());
  // advertising that viewers marked
  check('marked parts that touch are one', same(await t.main("return req('./lib/video').joined([[9.2, 12], [5, 9], [1, 1.5], [20, 30]])"), [[5, 12], [20, 30]]));
  check('YouTube\u2019s own pictures are found by time', same(await t.main("const b = req('./lib/video').boardFrom({ seconds: 600, spec: 'https://i.ytimg.com/sb/x/storyboard3_L$L/$N.jpg?sqp=q|48#27#100#10#10#0#default#rs$a|80#45#120#10#10#5000#M$M#rs$b|160#90#120#5#5#5000#M$M#rs$c' }); return [b.w, b.every, b.sheets.length, b.sheets[1]]"), [160, 5, 5, 'https://i.ytimg.com/sb/x/storyboard3_L2/M1.jpg?sqp=q&sigh=rs$c']));
  await t.open(P);
  await t.main("await req('./lib/pagetools').start(M.activeTab(w).wc, 'skips', { parts: [[4, 14]] }); return 1");
  await video('v.currentTime = 3.6; await v.play(); return 1');
  check('a sponsored part is skipped', await t.until(async () => (await video('return v.currentTime')) >= 14, 3000));
  check('nobody is asked about videos unless it is turned on', (await t.main("return M.store.data.settings.skipSponsors")) !== true && (await t.main("return req('./lib/video').videoId('https://www.youtube.com/shorts/abcdefghijk')")) === 'abcdefghijk');
  fs.rmSync(dir, { recursive: true, force: true });
}

async function four() {
  const split = (code) => t.main(`const split = req('./lib/split'); ${code}`);
  const seen = () => t.main('return w.tabs.filter((x) => x.view.getVisible()).map((x) => ({ id: x.id, ...x.view.getBounds() })).sort((a, b) => a.x - b.x || a.y - b.y)');
  const apart = (l) => l.every((a) => l.every((b) => a === b || a.x >= b.x + b.width || b.x >= a.x + a.width || a.y >= b.y + b.height || b.y >= a.y + a.height));
  const ids = {};
  for (const n of ['one', 'two', 'three', 'four', 'five']) ids[n] = await t.open(t.at('pages', `/${n}`));
  // a tab from the strip, dropped on the page (the drag itself is the system's; these are its events)
  await t.ui(`window.dt = new DataTransfer(); window.fire = (type, x, y, el) => (el || document.elementFromPoint(x, y) || document.body).dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, dataTransfer: dt })); window.tabOf = (id) => document.querySelector('.tab[data-id="' + id + '"]'); return 1`);
  const area = await t.main('return M.pagesArea(w).area');
  const on = (u, v) => [Math.round(area.x + area.width * u), Math.round(area.y + area.height * v)];
  const carry = async (id, [x, y]) => {
    await t.ui(`fire('dragstart', 200, 20, tabOf(${id})); return 1`);
    await t.until(() => t.main('return w.overlay'));
    const there = await t.until(() => t.ui(`fire('dragover', ${x}, ${y}); return splits.state.mode === 'drop' && splits.state.cam > 0.98`));
    await t.ui(`fire('dragover', ${x + 1}, ${y}); return 1`);
    await sleep(450);
    return there;
  };
  const letGo = async (id, [x, y]) => { await t.ui(`fire('drop', ${x}, ${y}); fire('dragend', ${x}, ${y}, tabOf(${id})); return 1`); await t.until(() => t.ui('return !splits.state.mode')); await sleep(300); };
  check('the page steps back and makes room for a tab over it', (await carry(ids.two, on(0.9, 0.5))) && (await t.ui("const p = document.querySelector('.split-pane.new').getBoundingClientRect(); return p.x > innerWidth / 2 - 20 && document.querySelectorAll('.split-pane').length === 2")));
  await t.shot('split-drop');
  await letGo(ids.two, on(0.9, 0.5));
  let now = await seen();
  check('…where it is let go: two pages side by side', same(now.map((x) => x.id), [ids.five, ids.two]) && Math.abs(now[0].width - now[1].width) < 2 && apart(now) && (await t.main(`return w.activeId === ${ids.two} && !w.overlay`)), JSON.stringify(now));
  await carry(ids.three, on(0.9, 0.9)); await letGo(ids.three, on(0.9, 0.9));
  await carry(ids.four, on(0.1, 0.9)); await letGo(ids.four, on(0.1, 0.9));
  now = await seen();
  check('up to four of them', now.length === 4 && apart(now) && same(now.map((x) => x.id), [ids.five, ids.four, ids.two, ids.three]), JSON.stringify(now));
  await carry(ids.one, on(0.9, 0.1)); await letGo(ids.one, on(0.9, 0.1));
  now = await seen();
  check('a fifth takes the place of the one it is dropped on', now.length === 4 && now.some((x) => x.id === ids.one) && !now.some((x) => x.id === ids.two));
  check('their tabs stand together and show their places', await t.ui("const l = [...document.querySelectorAll('.tab.together')]; return l.length === 4 && l.every((e, i) => !i || e.previousElementSibling === l[i - 1]) && l.every((e) => e.querySelectorAll('.split-badge rect').length === 4 && e.querySelectorAll('.mine').length === 1)"));
  // the lines between them
  const line = await t.ui("const r = [...document.querySelectorAll('.page-grip.upright')].map((e) => e.getBoundingClientRect())[0]; return [r.x + r.width / 2, r.y + r.height / 2]");
  await t.drag(line, [line[0] - 200, line[1]]);
  const pulled = await seen();
  check('the line between them can be pulled', Math.abs(pulled[0].width - (now[0].width - 200)) < 14 && apart(pulled), `${now[0].width} → ${pulled[0].width}`);
  await t.ui("document.querySelector('.page-grip.upright').dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); return 1"); await sleep(400);
  check('…and evened out with a double-click', Math.abs((await seen())[0].width - now[0].width) < 2);
  // another tab is on its own; coming back brings them all
  await t.main(`M.selectTab(w, ${ids.two}); return 1`); await sleep(200);
  check('another tab opens on its own', same((await seen()).map((x) => x.id), [ids.two]));
  await t.main(`M.selectTab(w, ${ids.four}); return 1`); await sleep(200);
  check('…and going back to one of them brings all four', (await seen()).length === 4);
  check('it is saved with the session', await t.main('M.saveSession(); const [s] = M.store.data.session.windows; return s.splits.length === 1 && s.splits[0].lanes.flatMap((l) => l.cells).length === 4'));
  check('…and comes back with it', await t.main("const snap = JSON.parse(JSON.stringify(M.store.data.session.windows[0])); const n = M.createWindow({ session: snap, hidden: true }); await sleep(900); const l = n.tabs.filter((x) => x.view.getVisible()); const ok = l.length === 4 && l.every((x) => !x.pending); n.win.destroy(); return ok"));
  await split(`split.toggle(w); return 1`); await sleep(400);
  check('Split View ends it: every page a tab of its own', (await seen()).length === 1 && (await t.main('return w.splits.length === 0')));
  // the scene
  await t.main("M.runShortcutAction('arrange', w); return 1");
  check('Arrange suggests the last page beside this one', await t.until(() => t.ui("return splits.state.mode === 'arrange' && splits.state.cam > 0.99 && document.querySelectorAll('.split-pane').length === 2")));
  await t.ui("document.querySelector('[data-shape=left3]').click(); return 1"); await sleep(700);
  check('a shape is filled with the tabs used last', await t.ui("return splits.state.split.lanes.map((l) => l.cells.length).join() === '1,2' && document.querySelector('[data-shape=left3]').getAttribute('aria-pressed') === 'true'"));
  const mid = (i) => t.ui(`const r = [...document.querySelectorAll('.split-pane')].map((e) => e.getBoundingClientRect()).sort((a, b) => a.x - b.x || a.y - b.y)[${i}]; return [r.x + r.width / 2, r.y + r.height / 2]`);
  const order = () => t.ui("return splits.state.split.lanes.flatMap((l) => l.cells.map((c) => c.id))");
  const was = await order();
  await t.drag(await mid(0), await mid(2)); await sleep(300);
  check('two pages change places when one is dragged onto the other', same(await order(), [was[2], was[1], was[0]]), JSON.stringify([was, await order()]));
  await t.shot('split-arrange');
  await t.ui("document.querySelector('.split-keep').click(); const i = document.querySelector('.split-naming'); i.value = 'Mornings'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1");
  check('a layout can be kept by name', await t.until(() => t.main("const [l] = M.store.data.layouts || []; return !!l && l.name === 'Mornings' && l.tabs.length === 3")));
  await t.ui("document.querySelector('.split-done').click(); return 1"); await t.until(() => t.ui('return !splits.state.mode'));
  now = await seen();
  check('Done: the pages are where they were put', now.length === 3 && now[0].id === was[2] && now[0].width > now[1].width && apart(now), JSON.stringify(now));
  await split(`split.end(w); for (const x of [...w.tabs]) if (x.id !== ${ids.one}) M.closeTab(w, x.id); return 1`); await t.until(() => t.main('return w.tabs.length === 1'));
  await t.main("M.runShortcutAction('arrange', w); return 1"); await t.until(() => t.ui("return splits.state.mode === 'arrange' && splits.state.cam > 0.99"));
  check('with nothing else open there is an empty tab to add', await t.ui('return splits.state.split.lanes[1].cells[0].id < 0'));
  await t.ui("document.querySelector('.split-chip button').click(); return 1");
  check('a kept layout opens its pages again, in their places', await t.until(async () => { const l = await seen(); return l.length === 3 && l[0].width > l[1].width && (await t.main("return w.tabs.filter((x) => x.view.getVisible()).every((x) => x.wc.getURL().includes('pages.localhost'))")); }));
  await t.until(() => t.ui('return !splits.state.mode'));
  const kept = JSON.stringify(await t.main('return w.splits'));
  await t.main("M.runShortcutAction('arrange', w); return 1"); await t.until(() => t.ui("return splits.state.mode === 'arrange' && splits.state.cam > 0.99"));
  await t.ui("document.querySelector('[data-shape=cols2]').click(); document.getElementById('split').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return 1"); await t.until(() => t.ui('return !splits.state.mode'));
  check('Esc leaves everything as it was', JSON.stringify(await t.main('return w.splits')) === kept && (await t.main('return !w.overlay')));
}

async function shelf() {
  const P = 'browser://shelf';
  const shelf = (code) => t.main(`const shelf = req('./lib/shelf'); ${code}`);
  const kinds = () => t.main('return (M.store.data.shelf || []).map((i) => i.kind)');
  const drop = (code) => t.inPage(P, `const dt = new DataTransfer(); ${code} for (const type of ['dragenter', 'dragover', 'drop']) document.body.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, clientX: 60, clientY: 90, dataTransfer: dt })); return 1`);
  const page = await t.open(t.at('news', '/harbour'));
  await shelf('shelf.dragging(M.activeTab(w).wc, true); return 1');
  check('it comes out while something is dragged', await t.until(() => t.inPage(P, "return document.body.dataset.mode === 'pocket'")));
  check('…small, at the edge, over the page', await t.main('const b = w.shelf.view.getBounds(); const [x] = w.win.getContentSize(); return b.x + b.width === x && b.width < 140 && b.height < 220'));
  await shelf('shelf.dragging(M.activeTab(w).wc, false); return 1');
  check('…and leaves when the drag ends elsewhere', await t.until(() => t.main('return !w.shelf || !w.shelf.view.getVisible()')));
  await shelf('shelf.dragging(M.activeTab(w).wc, true); return 1');
  await t.until(() => t.inPage(P, "return document.body.dataset.mode === 'pocket'"));
  await drop("dt.setData('text/uri-list', 'https://example.com/arc?utm_source=x'); dt.setData('text/html', '<a href=\"https://example.com/arc\">Arc <b>floor</b> lamp</a>');");
  check('a link dropped on it stays, by its name', await t.until(() => t.main("const [i] = M.store.data.shelf || []; return !!i && i.kind === 'link' && i.title === 'Arc floor lamp' && !i.url.includes('utm')")));
  await drop("dt.setData('text/plain', 'Lit the lamp and wrote down what the sea was like');");
  await t.until(async () => (await kinds()).length === 2);
  await drop(`dt.setData('text/uri-list', '${t.at('news', '/inside.png')}'); dt.setData('text/html', '<img src="${t.at('news', '/inside.png')}" alt="Lamp">');`);
  check('a picture from a page is kept as its file', await t.until(() => t.main("const [i] = M.store.data.shelf; return i.kind === 'image' && i.own && i.title === 'inside.png' && E.nativeImage.createFromPath(i.file).getSize().width === 900")));
  const file = await t.main("const f = req('path').join(E.app.getPath('userData'), 'a report.txt'); req('fs').writeFileSync(f, 'numbers'); return f");
  await shelf(`shelf.addFile(${JSON.stringify(file)}); return 1`);
  check('a file on the disk is only pointed at', await t.main(`const [i] = M.store.data.shelf; return i.kind === 'file' && !i.own && i.file === ${JSON.stringify(file)}`));
  check('all of them are shown', await t.until(() => t.inPage(P, "return [...document.querySelectorAll('.it')].map((e) => e.classList[1]).join() === 'file,image,text,link' && document.querySelector('.it.image img').naturalWidth === 520")));
  await shelf(`shelf.addFile(${JSON.stringify(file)}); return 1`);
  check('the same thing twice is there once', same(await kinds(), ['file', 'image', 'text', 'link']));
  // out again: files as files (the drag itself is the system's), links and text as themselves
  await t.main("w.shelf.view.webContents.startDrag = (d) => { globalThis.dragged = d.files; }; return 1");
  const pull = (sel) => t.inPage(P, `const dt = new DataTransfer(); const e = new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }); document.querySelector('${sel}').dispatchEvent(e); document.querySelector('${sel}').dispatchEvent(new DragEvent('dragend', { bubbles: true })); return [e.defaultPrevented, dt.getData('text/uri-list'), dt.getData('text/plain')]`);
  await pull('.it.image');
  check('a picture is dragged out as a file', await t.until(() => t.main("return (globalThis.dragged || []).length === 1 && dragged[0].endsWith('inside.png')")));
  check('a link as a link', same(await pull('.it.link'), [false, 'https://example.com/arc', 'https://example.com/arc']));
  check('text as text', (await pull('.it.text'))[2] === 'Lit the lamp and wrote down what the sea was like');
  await t.inPage(P, "document.getElementById('all').dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: new DataTransfer() })); return 1");
  check('everything at once, each as a file', await t.until(() => t.main("return globalThis.dragged.length === 4 && dragged.every((f) => req('fs').existsSync(f)) && dragged.some((f) => f.endsWith('.webloc')) && dragged.some((f) => f.endsWith('.txt'))")));
  await t.shot('shelf', P);
  await t.inPage(P, "document.querySelector('.it.image .off').click(); return 1");
  await t.until(async () => (await kinds()).length === 3);
  await t.inPage(P, "document.querySelector('#undo button').click(); return 1");
  check('what was taken off can be put back, where it was', await t.until(async () => same(await kinds(), ['file', 'image', 'text', 'link']) && (await t.main("return req('fs').existsSync(M.store.data.shelf[1].file)"))));
  await t.main(`req('fs').rmSync(${JSON.stringify(file)}); return 1`);
  await t.inPage(P, "document.getElementById('close').click(); return 1");
  check('closed, there is a mark at the edge', (await t.until(() => t.main('return !w.shelf.view.getVisible()'))) && (await t.ui("return !document.getElementById('shelf-edge').hidden")));
  await t.main("M.runShortcutAction('shelf', w); return 1");
  check('a file that went away says so', await t.until(() => t.inPage(P, "return document.body.dataset.mode === 'open' && document.querySelector('.it.file').classList.contains('missing')")));
  const copy = await t.main('return M.store.data.shelf[1].file');
  await t.inPage(P, "document.getElementById('clear').click(); return 1");
  await t.until(async () => !(await kinds()).length);
  await shelf('shelf.forgetGone(); return 1');
  check('emptied, its own copies are gone too', await t.until(() => t.main(`return !req('fs').existsSync(${JSON.stringify(copy)})`)));
  check('private windows have none', await shelf("const p = M.createWindow({ private: true, hidden: true }); await sleep(300); shelf.toggle(p); await sleep(200); const none = !p.shelf && shelf.count(p) === null; p.win.destroy(); return none"));
  void page;
}

const t = harness({ file: __filename, parts: { paper, videos, four, shelf }, ports: 9080, site });
t.start();
