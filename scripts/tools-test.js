'use strict';

// The PDF tools, notes (with a stand-in Satchel server) and the phone's whole-computer pointer, in a
// throwaway profile. Nothing on this computer is moved or typed. Run after `npm run build`:
//   node scripts/tools-test.js   (SHOTS=<folder> saves pictures)

const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 8792;
const [MAIN, PAGES] = [9273, 9274];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
// Typing and clicking only reach a window in front, and test windows stay behind the person working
// on this computer (OPERECS_TEST_BACKGROUND): on a local run those checks may be skipped; CI runs them.
const inFront = (name, ok, detail) => (ok || process.env.CI ? check(name, ok, detail) : console.log(`  skip ${name} (needs the window in front; checked on CI)`));
const check = (name, ok, detail) => {
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail !== undefined && detail !== '' ? ` — ${detail}` : ''}`);
};

const PDF = { bytes: null };
// A stand-in Satchel: pages with versions, one key, and the real one's rule that a change must start
// from the version it has
const KEY = 'test-key';
const shelf = new Map([['Ideas/Plan', { project: 'Ideas', title: 'Plan', body: '# Plan\n', version: 3 }]]);
const TOOLS = {
  list_projects: () => [...new Set([...shelf.values()].map((p) => p.project))].map((project) => ({ project, pages: 1 })),
  get_project_context: ({ project }) => [...shelf.values()].filter((p) => p.project === project),
  read_page: ({ project, title }) => shelf.get(`${project}/${title}`) || Promise.reject(new Error(`No page "${title}" in project "${project}".`)),
  create_page: ({ project, title, body }) => (shelf.set(`${project}/${title}`, { project, title, body, version: 1 }), { version: 1 }),
  update_page: ({ project, title, body, base_version }) => {
    const p = shelf.get(`${project}/${title}`);
    if (p.version !== base_version) throw new Error('Page changed');
    Object.assign(p, { body, version: p.version + 1 });
    return { version: p.version };
  },
};
let allowed = ''; // the challenge its owner allowed
const satchelServer = http.createServer(async (req, res) => {
  if (req.url === '/') return res.writeHead(200, { 'content-type': 'text/html' }).end('<title>Satchel</title>');
  if (req.url === '/api/connect/claim') {
    let b = '';
    for await (const c of req) b += c;
    const ok = allowed && require('crypto').createHash('sha256').update(JSON.parse(b).secret).digest('hex') === allowed;
    if (ok) allowed = '';
    return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ key: ok ? KEY : null }));
  }
  if (req.headers.authorization !== `Bearer ${KEY}`) return res.writeHead(401).end();
  let body = '';
  for await (const c of req) body += c;
  const { id, params } = JSON.parse(body);
  const result = await Promise.resolve().then(() => TOOLS[params.name](params.arguments)).then((v) => ({ content: [{ type: 'text', text: JSON.stringify(v) }] }), (e) => ({ isError: true, content: [{ type: 'text', text: e.message }] }));
  res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id, result }));
});
const site = http.createServer((req, res) => {
  if (req.url === '/form.pdf') return res.writeHead(200, { 'content-type': 'application/pdf' }).end(PDF.bytes);
  res.writeHead(200, { 'content-type': 'text/html' });
  if (req.url === '/login') return res.end(`<!doctype html><title>Sign in</title><input id="search" type="text"><form id="in"><input id="user" type="email"><input id="pass" type="password"></form>
    <form id="up"><input id="newuser" type="email"><input id="p1" type="password"><input id="p2" type="password" autocomplete="new-password"></form>`);
  res.end('<!doctype html><title>An article</title><p id="p">Worth keeping: notes are plain files.</p>');
});

function cdp(url, method, params) {
  const ws = new WebSocket(url);
  return new Promise((resolve, reject) => {
    // a step that gets no answer fails instead of waiting forever (it hung CI for 20 minutes once)
    const timer = setTimeout(() => {
      ws.close();
      reject(new Error(`no answer after 30 s: ${String((params && params.expression) || method).replace(/^.*activeTab\(w\);/s, '').trim().slice(0, 140)}`));
    }, 30000);
    ws.addEventListener('close', () => {
      clearTimeout(timer);
      reject(new Error('the page closed before it answered')); // (nothing happens if it did answer)
    });
    ws.onerror = () => reject(new Error('no connection'));
    ws.onopen = () => ws.send(JSON.stringify({ id: 1, method, params }));
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.id !== 1) return;
      ws.close();
      if (d.error) reject(new Error(d.error.message));
      else if (d.result.exceptionDetails) reject(new Error(d.result.exceptionDetails.exception?.description || 'eval failed'));
      else resolve(d.result.result ? d.result.result.value : d.result);
    };
  });
}
async function evaluate(port, expression, match) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  // an exact address first: browser://ui/ is also the start of browser://ui/status.html
  const t = match ? list.find((x) => x.url === match) || list.find((x) => x.url.startsWith(match)) : list[0];
  if (!t) throw new Error(`no target ${match}`);
  return cdp(t.webSocketDebuggerUrl, 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
}
const MOD = "const req = process.mainModule.require.bind(process.mainModule); const E = req('electron'); const M = req('./lib/context');";
const main = (body) => evaluate(MAIN, `(async () => { ${MOD} const w = M.windows[0]; const tab = M.activeTab(w); ${body} })()`);
const inPage = (url, body) => evaluate(PAGES, `(async () => { ${body} })()`, url);
const until = async (fn, ms = 10000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn().catch(() => false);
    if (v || Date.now() > end) return v;
    await sleep(200);
  }
};
const at = (host, p = '/') => `http://${host}.localhost:${PORT}${p}`;
const open = async (url) => {
  const id = await main(`return M.createTab(w, ${JSON.stringify(url)}).id`);
  await until(() => main(`const t = M.getTab(w, ${id}); return !t.wc.isLoading() && t.wc.getURL() === ${JSON.stringify(url)}`));
  return id;
};
const shot = async (name, match) => {
  if (!process.env.SHOTS) return;
  const list = await (await fetch(`http://127.0.0.1:${PAGES}/json`)).json();
  const { data } = await cdp(list.find((x) => x.url.startsWith(match)).webSocketDebuggerUrl, 'Page.captureScreenshot', {});
  fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
};

// the whole run: a hang anywhere ends it with a clear failure
setTimeout(() => {
  console.log('  FAIL the test run took more than 12 minutes');
  process.exit(1);
}, 12 * 60000).unref();

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'operecs-tools-'));
  fs.writeFileSync(path.join(profile, 'browser-data.json'), JSON.stringify({ welcomed: true, lastVersion: require('../package.json').version, cleanExit: true, settings: { memorySaverMinutes: 30, confirmClose: false, autoplay: 'allow', startup: 'newtab' } }));
  await new Promise((r) => site.listen(PORT, r));
  const extra = process.platform === 'linux' ? ['--password-store=basic'] : process.platform === 'darwin' ? ['--use-mock-keychain'] : [];
  const app = spawn(require('electron'), [`--inspect=${MAIN}`, '.', `--remote-debugging-port=${PAGES}`, ...extra], { cwd: ROOT, env: { ...process.env, OPERECS_TEST_BACKGROUND: '1', BROWSER_PROFILE_DIR: profile }, stdio: process.env.VERBOSE ? 'inherit' : 'ignore' });
  process.on('exit', () => app.kill('SIGKILL')); // also when the time is up: one left behind would answer the next run
  try {
    await until(() => evaluate(MAIN, "(() => { const E = process.mainModule.require('electron'); return E.app.isReady() && E.BaseWindow.getAllWindows().length > 0 })()"), 30000);
    await sleep(2500);

    const { PDFDocument, StandardFonts, degrees } = require('pdf-lib');

    console.log('PDF tools');
    const made = await PDFDocument.create();
    const font = await made.embedFont(StandardFonts.Helvetica);
    for (const turn of [0, 90]) {
      const pg = made.addPage([400, 300]);
      pg.drawText(turn ? 'Turned page' : 'Please sign this form today', { x: 40, y: 240, size: 20, font });
      pg.setRotation(degrees(turn));
    }
    PDF.bytes = Buffer.from(await made.save());
    await open(at('files', '/form.pdf'));
    const ui = (body) => inPage('browser://ui/', body);
    check('the toolbar offers Mark up on a PDF', (await until(() => ui("return !document.getElementById('markup').hidden"))) === true);
    await ui("document.getElementById('markup').click(); return 1");
    const pdf = (body) => inPage('browser://pdf/', body);
    const ready = await until(() => pdf("return window.__pdf && __pdf.sheets.length === 2 && !!__pdf.sheets[0].canvas && __pdf.sheets.map((s) => Math.round(s.viewport.width) + 'x' + Math.round(s.viewport.height)).join()"), 15000);
    check('both pages show, the turned one upright', ready === '400x300,300x400', ready || (await pdf("return document.getElementById('message').textContent").catch((e) => e.message)));
    const drag = (tool, points) => pdf(`document.querySelector('button[data-tool=${tool}]').click(); const svg = __pdf.sheets[0].svg; const r = svg.getBoundingClientRect(); const k = r.width / 400; const ev = (t, [x, y]) => svg.dispatchEvent(new PointerEvent(t, { pointerId: 1, clientX: r.left + x * k, clientY: r.top + y * k, bubbles: true })); svg.setPointerCapture = () => {}; const p = ${JSON.stringify(points)}; ev('pointerdown', p[0]); await new Promise((f) => setTimeout(f, 300)); for (const q of p.slice(1)) ev('pointermove', q); ev('pointerup', p.at(-1)); return __pdf.marks.length`);
    await drag('highlight', [[60, 50], [180, 56]]);
    const hl = JSON.parse(await pdf("return JSON.stringify(__pdf.marks[0] && __pdf.marks[0].rects)"));
    check('a highlight hugs the line under it', hl && hl.length === 1 && hl[0].h > 15 && hl[0].h < 30 && Math.round(hl[0].x) === 60, JSON.stringify(hl));
    await drag('draw', [[40, 100], [80, 130], [120, 100], [160, 130]]);
    await pdf(`__pdf.addMark({ page: 0, kind: 'text', x: 40, y: 150, text: 'Typed here', size: 17, color: '#1a73e8' });
      __pdf.addMark({ page: 0, kind: 'text', x: 40, y: 180, text: '\u0645\u0648\u0627\u0641\u0642', size: 24, color: '#188038' });
      __pdf.addMark({ page: 1, kind: 'text', x: 30, y: 120, text: 'Upright too', size: 24, color: '#d93025' });
      __pdf.addMark({ page: 1, kind: 'sign', x: 30, y: 200, w: 140, color: '#111111', strokes: [[[0, 0.2], [0.2, 0], [0.4, 0.25], [0.6, 0], [1, 0.2]]] }); return 1`);
    check('undo takes the last mark back', (await pdf("const n = __pdf.marks.length; document.getElementById('undo').click(); const m = __pdf.marks.length; return n + ' ' + m")) === '6 5');
    await pdf("__pdf.addMark({ page: 1, kind: 'sign', x: 30, y: 200, w: 140, color: '#111111', strokes: [[[0, 0.2], [0.2, 0], [0.4, 0.25], [0.6, 0], [1, 0.2]]] }); return 1");
    const out = path.join(profile, 'signed.pdf');
    await main(`E.dialog.showSaveDialog = async () => ({ canceled: false, filePath: ${JSON.stringify(out)} }); return 1`);
    check('leaving with unsaved marks would ask', (await main('return (await M.unsavedTabs([tab])).length')) === 1);
    await pdf("document.getElementById('save').click(); return 1");
    await until(async () => fs.existsSync(out) && fs.statSync(out).size > 500);
    const again = await PDFDocument.load(fs.readFileSync(out));
    check('a copy is saved with the marks in it', again.getPageCount() === 2 && fs.statSync(out).size > PDF.bytes.length + 500);
    check('…and then closing doesn’t ask', (await until(async () => (await main('return (await M.unsavedTabs([tab])).length')) === 0)) === true);
    PDF.bytes = fs.readFileSync(out);
    await main('M.closeTab(w, tab.id); return 1');
    await sleep(500);
    await open(at('files', '/form.pdf'));
    await until(() => ui("return !document.getElementById('markup').hidden"));
    await ui("document.getElementById('markup').click(); return 1");
    // the saved copy, drawn again: each mark's color is there
    const pixels = (i) => pdf(`const c = __pdf.sheets[${i}].canvas; const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const n = { blue: 0, green: 0, red: 0 }; for (let k = 0; k < d.length; k += 4) { const [r, g, b] = [d[k], d[k + 1], d[k + 2]]; if (b > 180 && r < 90) n.blue++; if (g > 100 && r < 70 && b < 90) n.green++; if (r > 180 && g < 90) n.red++; } return JSON.stringify(n)`);
    await until(() => pdf('return window.__pdf && __pdf.sheets.length === 2 && __pdf.sheets.every((x) => x.canvas)'), 15000);
    const [one, two] = [JSON.parse(await pixels(0)), JSON.parse(await pixels(1))];
    check('the saved copy has the typed text, the Arabic text and the turned page’s', one.blue > 50 && one.green > 50 && two.red > 50, JSON.stringify([one, two]));
    if (process.env.SHOTS) for (const i of [0, 1]) fs.writeFileSync(path.join(process.env.SHOTS, `saved-${i}.png`), Buffer.from((await pdf(`return __pdf.sheets[${i}].canvas.toDataURL('image/png')`)).split(',')[1], 'base64'));

    console.log('The phone and the whole computer');
    const ptr = (body) => main(`const P = req('./lib/pointer'); ${body}`);
    check('off until turned on here', (await ptr("return P.run('click', { whole: true })")) === false);
    check('commands become lines for the helper', (await ptr("return [P.lineFor('pointer', { dx: 5.4, dy: -99999 }), P.lineFor('click', { button: 'x' }), P.lineFor('type', { text: 'H\u0645' }), P.lineFor('key', { key: 'Enter' }, 'darwin'), P.lineFor('key', { key: 'constructor' }), P.lineFor('type', { text: '' })].join('|')")) === 'm 5 -3000|c l|t 00480645|k 36||');
    if (process.platform === 'darwin') {
      const said = require('child_process').execFileSync(path.join(ROOT, 'gen', 'operecs-input'), ['--check'], { input: 'm 5 -3\nc r\nk 36\nt 00480645\nrm -rf /\n' }).toString();
      check('the Mac helper understands them, and nothing else', said === 'move 5 -3\nclick r\nkey 36\ntype 2\n', JSON.stringify(said));
    }

    console.log('Notes');
    await new Promise((r) => satchelServer.listen(8791, '127.0.0.1', r));
    const dir = path.join(profile, 'Notes');
    const panel = (body) => inPage('browser://notes/', body);
    const file = (n) => (fs.existsSync(path.join(dir, n)) ? fs.readFileSync(path.join(dir, n), 'utf8') : null);
    const type = (text) => panel(`const t = document.getElementById('text'); t.value = ${JSON.stringify(text)}; t.dispatchEvent(new Event('input')); return 1`);
    const asks = () => panel("return document.getElementById('ask').hidden ? '' : document.getElementById('ask-text').textContent");
    await open(at('article'));
    const wide = await main('return tab.view.getBounds().width');
    await ui("document.getElementById('notes-btn').click(); return 1");
    check('the panel opens beside the page', (await until(() => panel("return !!document.querySelector('#list .none')"))) === true && (await main('return tab.view.getBounds().width')) < wide - 300);
    await inPage(at('article'), "getSelection().selectAllChildren(document.getElementById('p')); return 1");
    await main("M.runShortcutAction('note-selection', w); return 1");
    const want = `> Worth keeping: notes are plain files.\n\n[An article](${at('article')})\n`;
    check('selected text becomes a note with its link', (await until(async () => file('An article.md') === want)) === true, file('An article.md'));
    await until(() => panel("return document.getElementById('title').value === 'An article'"));
    await type(`${want}\nMy own words`);
    check('typing is saved by itself', (await until(async () => file('An article.md').endsWith('My own words'))) === true);
    await main("M.runShortcutAction('note-selection', w); return 1");
    check('a second clip goes to the open note', (await until(async () => file('An article.md').split('> Worth keeping').length === 3)) === true);
    await panel("document.getElementById('title').value = 'Reading: list/1'; document.getElementById('title').dispatchEvent(new Event('change')); return 1");
    check('renaming renames the file, safely', (await until(async () => file('Reading list 1.md') !== null && file('An article.md') === null)) === true, fs.readdirSync(dir).join());
    fs.writeFileSync(path.join(dir, 'Reading list 1.md'), '# Changed\n\n- [ ] <img src=x onerror=alert(1)> **bold**\n- [x] done');
    check('another app’s change shows up', (await until(() => panel("return document.getElementById('text').value.startsWith('# Changed')"))) === true);
    await panel("document.getElementById('mode').click(); return 1");
    check('reading shows it formatted, and never as HTML', (await panel("const s = document.getElementById('shown'); return [s.querySelectorAll('h1').length, s.querySelectorAll('strong').length, s.querySelectorAll('img').length, s.querySelectorAll('input:checked').length].join()")) === '1,1,0,1');
    await panel("document.querySelector('#shown input').click(); document.getElementById('mode').click(); return 1");
    check('ticking a box changes the file', (await until(async () => file('Reading list 1.md').includes('- [x] <img'))) === true);
    await panel("const t = document.getElementById('text'); t.value = 'mine'; return 1"); // typed, not saved yet
    fs.writeFileSync(path.join(dir, 'Reading list 1.md'), 'theirs');
    check('both changed: it asks instead of overwriting', /Another app/.test((await until(asks)) || '') && file('Reading list 1.md') === 'theirs');
    await panel("document.getElementById('ask-mine').click(); return 1");
    check('"Keep mine" keeps it', (await until(async () => file('Reading list 1.md') === 'mine')) === true);
    check('only notes can be read and written', (await panel("const r = []; for (const f of ['../browser-data.json', '/etc/hosts', '.x.md', 'a/b.md']) r.push(await browserAPI.notesRead(f).then(() => 'read', () => 'no')); return r.join()")) === 'no,no,no,no');

    console.log('Satchel (a stand-in)');
    check('a wrong key is refused', /accept this access key/.test(await main("return req('./lib/satchel').connect('http://127.0.0.1:8791', 'nope').then(() => '', (e) => e.message)")));
    check('only https, or this computer', (await main("const a = req('./lib/satchel').addressOf; return [a('satchel.example.com'), a('http://satchel.example.com'), a('javascript:1'), a('https://u:p@x.com')].join()")) === 'https://satchel.example.com/mcp,,,');
    const code = await main("return req('./lib/satchel').pair(w, 'http://127.0.0.1:8791', 200)");
    const asked = await until(() => main("const m = /^http:\\/\\/127\\.0\\.0\\.1:8791\\/#\\/connect\\/([0-9a-f]{64})\\/.+/.exec(tab.wc.getURL()); return m && m[1]"));
    check('connecting opens Satchel with the same short code', !!asked && `${asked.slice(0, 3)}-${asked.slice(3, 6)}`.toUpperCase() === code, `${code} ${asked}`);
    await sleep(600);
    check('nothing is connected before the owner allows it', (await main("return req('./lib/satchel').state().connected")) === false);
    allowed = asked;
    check('allowing it there connects Operecs, with no key to copy', (await until(() => main("return req('./lib/satchel').state().connected"))) === true);
    await main('M.closeTab(w, tab.id); return 1');
    check('the key is kept encrypted', (await main('return JSON.stringify(M.store.data.satchel)')).includes(KEY) === false);
    await main("await req('./lib/notes').link('Reading list 1.md', 'Reading'); return 1");
    const pageOf = () => shelf.get('Reading/Reading list 1');
    check('a note is sent as a page', pageOf() && pageOf().body === 'mine');
    const sync = (choose) => main(`return (await req('./lib/notes').syncNote('Reading list 1.md'${choose ? `, '${choose}'` : ''})).state`);
    await type('mine, longer');
    check('changes here reach Satchel by themselves', (await until(async () => pageOf().body === 'mine, longer', 9000)) === true);
    Object.assign(pageOf(), { body: 'from an AI tool', version: pageOf().version + 1 });
    check('changes there reach the note', (await sync()) === 'received' && file('Reading list 1.md') === 'from an AI tool');
    await until(() => panel("return document.getElementById('text').value === 'from an AI tool'"));
    fs.writeFileSync(path.join(dir, 'Reading list 1.md'), 'A');
    Object.assign(pageOf(), { body: 'B', version: pageOf().version + 1 });
    check('both changed: nothing is overwritten', (await sync()) === 'conflict' && file('Reading list 1.md') === 'A' && pageOf().body === 'B');
    check('…the panel asks', /Satchel page both changed/.test((await until(asks)) || ''));
    check('…and the choice settles it', (await sync('mine')) === 'sent' && pageOf().body === 'A');
    shelf.delete('Reading/Reading list 1');
    check('a page deleted there never deletes the note', (await sync()) === 'gone' && file('Reading list 1.md') === 'A');
    check('a Satchel page opens as a note', (await main("return req('./lib/notes').openPage('Ideas', 'Plan')")) === 'Plan.md' && file('Plan.md') === '# Plan\n');
    await ui("document.getElementById('notes-btn').click(); return 1");
    await sleep(500);
    check('closing the panel gives the page its width back', (await main('return tab.view.getBounds().width')) === wide);
    satchelServer.close();

    console.log('Tasks');
    const D = "const todo = req('./lib/todo');";
    await main(`${D} if (w.notesView) M.toggleNotes(w); todo.showPanel(w, true); return 1`);
    const tasks = (body) => inPage('browser://notes/', body);
    check('the panel opens on Tasks', (await until(() => tasks("return !document.getElementById('tasks-view').hidden && document.getElementById('list-view').hidden"), 6000)) === true, await tasks("return [...document.querySelectorAll('section')].map((x) => x.id + ' ' + !x.hidden).join() + ' ' + document.readyState + ' ' + (await browserAPI.todoTab())"));
    await tasks("const t = document.getElementById('task'); t.value = 'call Anna tomorrow at 3'; t.dispatchEvent(new Event('input')); return 1");
    check('it shows how the time was understood', !!(await until(() => tasks("return /call Anna.*Tomorrow, /.test(document.getElementById('task-when').textContent)"), 3000)));
    await tasks("document.getElementById('task-form').requestSubmit(); return 1");
    check('Enter adds it with its time', !!(await until(() => main("const t = (M.store.data.todo || [])[0]; return !!t && t.text === 'call Anna' && new Date(t.due).getHours() === 15"), 3000)) && !!(await until(() => tasks("return document.querySelector('.task .what')?.value === 'call Anna'"), 3000)));
    await main(`${D} todo.add('buy milk'); todo.add('Read this', { url: 'https://example.com/a', due: Date.now() - 1000 }); return 1`);
    check('late ones come first, ones without a time last', !!(await until(async () => (await tasks("return [...document.querySelectorAll('.task .what')].map((x) => x.value).join()")) === 'Read this,call Anna,buy milk', 3000)));
    // (the browser looks for itself every 15 seconds and may just have told this one)
    check('a reminder comes once', (await main(`${D} M.store.data.todo.find((t) => t.text === 'Read this').told = false; return [todo.remind().length, todo.remind().length].join()`)) === '1,0');
    check('and not before its time', (await main("return M.store.data.todo.find((t) => t.text === 'call Anna').told")) === false);
    await tasks("document.querySelector('.task input[type=checkbox]').click(); return 1");
    check('ticking it finishes it', !!(await until(() => main("return !!M.store.data.todo.find((t) => t.text === 'Read this').done"), 3000)));
    await tasks("const x = [...document.querySelectorAll('.task .what')].find((i) => i.value === 'buy milk'); x.value = 'buy oat milk on friday'; x.dispatchEvent(new Event('change')); return 1");
    check('editing understands a new time', !!(await until(() => main("const t = M.store.data.todo.find((x) => x.text === 'buy oat milk'); return !!t && new Date(t.due).getDay() === 5"), 3000)));
    await tasks("document.getElementById('clear-done').click(); return 1");
    check('finished ones can be cleared', !!(await until(() => main('return M.store.data.todo.length === 2'), 3000)));
    await tasks("document.querySelector('#tasks-view [data-half=notes]').click(); return 1");
    check('the other half is Notes', !!(await until(() => tasks("return document.getElementById('tasks-view').hidden && !document.getElementById('list-view').hidden"), 3000)));
    check('websites can’t reach tasks', (await main("const t = M.createTab(w, 'http://127.0.0.1:' + 8792 + '/'); await new Promise((r) => t.wc.once('did-stop-loading', r)); return t.wc.executeJavaScript('typeof window.browserAPI')")) === 'undefined');
    await main('if (w.notesView) M.toggleNotes(w); return 1');

    console.log('Writing notes: "/" and "@"');
    await main(`M.createTab(w, 'http://article.localhost:8792/'); w.notesTab = 'notes'; w.notesFile = ''; if (!w.notesView) M.toggleNotes(w); return 1`);
    await until(() => tasks("return !document.getElementById('list-view').hidden && typeof look === 'function'"), 6000);
    await tasks("await openNote(await api.notesCreate('Menu test')); return 1");
    const write = (text) => tasks(`const t = document.getElementById('text'); t.focus(); t.setRangeText(${JSON.stringify(text)}, t.selectionStart, t.selectionEnd, 'end'); t.dispatchEvent(new InputEvent('input', { inputType: 'insertText', bubbles: true })); await new Promise((r) => setTimeout(r, 250)); return document.getElementById('slash').hidden ? '' : [...document.querySelectorAll('#slash span')].map((x) => x.textContent).join('|')`);
    const hit = (key) => tasks(`document.getElementById('text').dispatchEvent(new KeyboardEvent('keydown', { key: '${key}', bubbles: true, cancelable: true })); return document.getElementById('text').value`);
    check('"/" offers headings, lists, to-dos and code', /Heading\|.*List\|.*To-do\|.*Code/.test(await write('/')));
    check('typing narrows it down', (await write('to')) === 'To-do|Today’s date');
    check('Enter puts it in', (await hit('Enter')) === '- [ ] ');
    await write('milk');
    check('Enter carries a to-do list on', (await hit('Enter')) === '- [ ] milk\n- [ ] ');
    check('and ends it on an empty one', (await hit('Enter')) === '- [ ] milk\n');
    check('"/" in the middle of a line is just a slash', (await write('and/or ')) === '' && (await write('/')) === '');
    check('"@" lists open tabs and notes', /An article/.test(await write(' @')) && /Reading list/.test(await tasks("return document.getElementById('slash').innerText")));
    await write('artic');
    check('a tab becomes a link', /\[An article\]\(http:\/\/article\.localhost:8792\/\)$/.test(await hit('Enter')));
    await write(' @readi');
    check('a note becomes a link to it', /\[\[Reading list[^\]]*\]\]$/.test(await hit('Enter')));
    check('an address like a@b.c is left alone', (await write(' me@')) === '');
    await tasks('await save(); return 1');
    await main('if (w.notesView) M.toggleNotes(w); return 1');

    console.log('Today, on the new tab');
    // the weather service is replaced by a stand-in: nothing leaves the computer
    await main(`globalThis.weatherAsked = []; E.session.fromPartition('operecs-weather').fetch = async (u) => { weatherAsked.push(u); return { ok: true, json: async () => (u.includes('geocoding') ? { results: [{ name: 'Lisbon', admin1: 'Lisbon', country: 'Portugal', latitude: 38.71667, longitude: -9.13333 }] } : { current: { temperature_2m: 17.6, weather_code: 2, is_day: 1 }, daily: { temperature_2m_max: [19.2], temperature_2m_min: [11.4] } }) }; }; M.store.data.todo = []; const todo = req('./lib/todo'); todo.add('water plants', { due: Date.now() + 1000 }); todo.add('far away', { due: Date.now() + 9 * 86400000 }); M.createTab(w, 'browser://newtab/'); return 1`);
    const nt = (body) => inPage('browser://newtab', body);
    check('today’s tasks show, later ones don’t', !!(await until(async () => (await nt("return [...document.querySelectorAll('#today-list .what')].map((x) => x.textContent).join()")) === 'water plants', 6000)));
    check('so do the last notes', /Menu test/.test(await nt("return document.getElementById('today-note-list').innerText")));
    check('no weather is asked for without a place', (await main('return weatherAsked.length')) === 0);
    // (in the day's last minutes "in 5 minutes" is tomorrow, which rightly isn't on today's list)
    const soon = new Date(Date.now() + 6 * 60000).getDate() === new Date().getDate() ? ' in 5 minutes' : '';
    await nt(`document.getElementById('today-new').value = 'call Anna${soon}'; document.getElementById('today-form').requestSubmit(); return 1`);
    check('a task can be added here', !!(await until(() => nt("return document.getElementById('today-list').innerText.includes('call Anna')"), 3000)));
    await nt("document.querySelector('#today-list input').click(); return 1");
    check('and ticked off', !!(await until(() => main('return M.store.data.todo.filter((t) => t.done).length === 1'), 3000)));
    await nt("document.getElementById('customize').click(); const p = document.getElementById('place'); p.value = 'Lisbon'; p.dispatchEvent(new Event('input')); return 1");
    check('a town can be found', !!(await until(() => nt("return document.querySelector('#places .place')?.textContent === 'Lisbon, Portugal'"), 4000)));
    await nt("document.querySelector('#places .place').click(); return 1");
    check('then the weather shows', !!(await until(() => nt("return /18° Partly cloudy in Lisbon · 11° to 19°/.test(document.getElementById('weather').textContent)"), 4000)), await nt("return document.getElementById('weather').textContent"));
    check('the service gets only the area', (await main("const u = new URL(weatherAsked.at(-1)); return u.searchParams.get('latitude') + ' ' + u.searchParams.get('longitude')")) === '38.7 -9.1');
    await nt("document.getElementById('show-today').click(); return 1");
    check('Today can be turned off', !!(await until(() => nt("return document.getElementById('today').hidden"), 3000)));
    await main("M.store.data.settings.newtab = { ...M.store.data.settings.newtab, showToday: true }; M.store.data.settings.weatherPlace = null; return 1");

    if (process.platform === 'darwin') {
      console.log('Apple Passwords (the picker itself is macOS’s and needs a person)');
      const AP = "const ap = req('./lib/applepass');";
      await main(`${AP} globalThis.asked = 0; ap.ask = () => { asked++; }; return 1`);
      if (await main(`${AP} return ap.supported`)) {
        check('it’s offered when no password extension is there', (await main(`${AP} return ap.offered()`)) === true);
        await main(`const t = M.createTab(w, 'http://login.localhost:8792/login'); await new Promise((r) => t.wc.once('did-stop-loading', r)); return 1`);
        const offeredAt = async (id) => {
          await main(`M.hideAutofill(w); await tab.wc.executeJavaScript("document.getElementById('${id}').dispatchEvent(new FocusEvent('focusin', { bubbles: true })); 1"); await new Promise((r) => setTimeout(r, 250)); return 1`);
          return main('return !!w.autofillView && w.autofillView.getVisible()');
        };
        const where = {};
        for (const id of ['user', 'pass', 'search', 'newuser', 'p2']) where[id] = await offeredAt(id);
        check('under the name and password of a sign-in, not elsewhere', JSON.stringify(where) === '{"user":true,"pass":true,"search":false,"newuser":false,"p2":false}', JSON.stringify(where));
        await offeredAt('pass');
        check('the row says what it does', !!(await until(async () => (await inPage('browser://ui/autofill.html', "return document.getElementById('box').innerText.trim()")) === 'Fill from Apple Passwords…', 3000)));
        await inPage('browser://ui/autofill.html', "document.querySelector('.row').click(); return 1");
        check('a click asks macOS for its picker', !!(await until(() => main('return asked === 1 && !w.autofillView.getVisible()'), 3000)));
        await main("M.store.data.settings.applePasswords = false; return 1");
        check('and it can be turned off', (await offeredAt('pass')) === false);
        await main("M.store.data.settings.applePasswords = null; return 1");
      }
    }

    console.log('Draw on a screenshot');
    // a known picture: left half black, right half white, 200×100
    const px = "const px = Buffer.alloc(200 * 100 * 4); for (let i = 0; i < 20000; i++) { const v = i % 200 < 100 ? 0 : 255; px.set([v, v, v, 255], i * 4); }";
    await main(`${px} await M.saveScreenshotImage(w, E.nativeImage.createFromBitmap(px, { width: 200, height: 100 })); return 1`);
    const shotPage = (body) => evaluate(PAGES, `(async () => { ${body} })()`, 'browser://shot');
    check('a screenshot opens to draw on', (await until(() => shotPage('return !!window.__shot && __shot.canvas.width'), 8000)) === 200);
    const pixel = "const at = (x, y) => [...__shot.canvas.getContext('2d').getImageData(x, y, 1, 1).data].slice(0, 3).join();";
    check('it shows the picture', (await shotPage(`${pixel} return at(10, 50) + ' ' + at(190, 50)`)) === '0,0,0 255,255,255');
    const stroke = "const c = __shot.canvas; c.setPointerCapture = () => {}; const go = (type, x, y) => { const r = c.getBoundingClientRect(); c.dispatchEvent(new PointerEvent(type, { button: 0, pointerId: 1, bubbles: true, clientX: r.left + x * r.width / c.width, clientY: r.top + y * r.height / c.height })); };";
    await shotPage(`${stroke} document.querySelector('[data-tool=pen]').click(); go('pointerdown', 120, 50); go('pointermove', 180, 50); go('pointerup', 180, 50); return 1`);
    check('the pen draws', (await shotPage(`${pixel} return at(150, 50)`)) === '255,59,48');
    await shotPage("document.getElementById('undo').click(); return 1");
    check('undo takes it off', (await shotPage(`${pixel} return at(150, 50) + ' ' + __shot.marks.length`)) === '255,255,255 0');
    await shotPage(`${stroke} document.querySelector('[data-tool=blur]').click(); go('pointerdown', 80, 20); go('pointermove', 120, 60); go('pointerup', 120, 60); return 1`);
    const mixed = (await shotPage(`${pixel} const seen = new Set(); for (let x = 81; x < 120; x++) seen.add(at(x, 40)); return [...seen].join(' ')`)).split(' ');
    check('blur leaves a few flat blocks, not the picture', mixed.length <= 8, mixed.join(' '));
    await shotPage("document.querySelector('[data-tool=text]').click(); return 1");
    await shotPage(`${stroke} go('pointerdown', 130, 60); const a = document.querySelector('#paper textarea'); a.value = 'Hi'; a.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); return 1`);
    check('text is added', (await shotPage('return __shot.marks.at(-1).text')) === 'Hi');
    await main("M.store.data.settings.downloadDir = E.app.getPath('userData'); return 1"); // not the real Downloads folder
    // the real clipboard is left alone: a stand-in notes what would be written
    await main("globalThis.copied = []; E.clipboard.write = async (items) => void copied.push(items); return 1");
    await shotPage("document.getElementById('save').click(); return 1");
    const shotName = await until(() => shotPage("return (document.getElementById('said').textContent.match(/Screenshot-.*png/) || [''])[0]"), 5000);
    const saved = await main(`const f = req('path').join(E.app.getPath('userData'), ${JSON.stringify(shotName || 'none')}); const fs = req('fs'); if (!fs.existsSync(f)) return ''; const s = E.nativeImage.createFromPath(f).getSize(); fs.unlinkSync(f); return s.width + 'x' + s.height`);
    check('Save writes the drawn picture', saved === '200x100', `${shotName} ${saved}`);
    check('and nothing was copied by itself', (await main('return copied.length')) === 0);
    await shotPage("document.getElementById('copy').click(); return 1");
    check('Copy copies a picture', await until(async () => (await main("return copied.length === 1 && copied[0][0].types.join()")) === 'image/png', 4000));
  } catch (err) {
    check(`test run stopped: ${err.message}`, false); if (process.env.STACK) console.log(err.stack);
  } finally {
    app.kill('SIGTERM');
    await sleep(1500);
    app.kill('SIGKILL');
    site.close();
    site.closeAllConnections();
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  }
  console.log(failures ? `\n${failures} check(s) failed.` : '\nAll tool checks passed.');
  process.exit(failures ? 1 : 0);
})();
