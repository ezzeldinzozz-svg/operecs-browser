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
const site = http.createServer((req, res) => {
  if (req.url === '/form.pdf') return res.writeHead(200, { 'content-type': 'application/pdf' }).end(PDF.bytes);
  res.writeHead(200, { 'content-type': 'text/html' });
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
    ws.addEventListener('close', () => clearTimeout(timer));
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
    //NOTES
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
