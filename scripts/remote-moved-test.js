'use strict';

// The phone remote's old address (website/remote.*): phones that were paired there, their Home Screen icons
// and freshly scanned codes have to arrive at the new page with everything they had. Both pages are the real
// ones, in a window the size of a phone that never shows; remote.operecs.com is answered from this computer.
//   node scripts/remote-moved-test.js

const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const [OLD, NEW, NEW_HERE] = ['http://127.0.0.1:9120', 'https://remote.operecs.com', 'http://127.0.0.1:9122'];
const INSPECT = 9121;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, detail) => {
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail !== undefined && !ok ? ` — ${JSON.stringify(detail)}` : ''}`);
};
const until = async (fn, ms = 8000) => {
  for (const end = Date.now() + ms; ; await sleep(100)) {
    const v = await Promise.resolve().then(fn).catch(() => false);
    if (v || Date.now() > end) return v;
  }
};
const phone = async (body) => {
  const [page] = (await (await fetch(`http://127.0.0.1:${INSPECT}/json`)).json()).filter((x) => x.type === 'page');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
  const answer = await Promise.race([
    new Promise((r) => {
      ws.onmessage = (m) => r(JSON.parse(m.data).result);
      ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true } }));
    }),
    sleep(3000), // the page was just leaving
  ]);
  ws.close();
  if (!answer || answer.exceptionDetails) throw new Error(answer ? answer.exceptionDetails.exception?.description : 'no answer');
  return answer.result.value;
};
const key = () => crypto.randomBytes(32).toString('base64url');

(async () => {
  const phonePage = await require('./phone-page')();
  const [data, data2, dir] = ['old', 'new', 'phone'].map((n) => fs.mkdtempSync(path.join(os.tmpdir(), `operecs-moved-${n}-`)));
  const serve = (port, folder, WEBSITE) => spawn(process.execPath, [path.join(ROOT, 'sync-server', 'server.js')], { env: { ...process.env, PORT: port, DATA: folder, WEBSITE }, stdio: 'ignore' });
  const servers = [serve('9120', data, path.join(ROOT, 'website')), serve('9122', data2, phonePage)];
  fs.writeFileSync(path.join(dir, 'package.json'), '{"main":"main.js"}');
  fs.writeFileSync(path.join(dir, 'icon.js'), "if (location.search === '?icon') Object.defineProperty(navigator, 'standalone', { value: true });");
  fs.writeFileSync(
    path.join(dir, 'main.js'),
    `const { app, BrowserWindow, protocol } = require('electron'); app.setPath('userData', ${JSON.stringify(path.join(dir, 'data'))}); if (app.dock) app.dock.hide();
     app.whenReady().then(() => {
       protocol.handle('https', (q) => { const u = new URL(q.url); return u.host === 'remote.operecs.com' ? fetch(${JSON.stringify(NEW_HERE)} + u.pathname + u.search) : new Response('', { status: 404 }); });
       const w = new BrowserWindow({ width: 390, height: 844, show: false, webPreferences: { sandbox: true, contextIsolation: false, backgroundThrottling: false, preload: ${JSON.stringify(path.join(dir, 'icon.js'))} } });
       w.loadURL(${JSON.stringify(OLD)} + '/icon.svg'); });`,
  );
  for (const at of [OLD, NEW_HERE]) await until(async () => (await fetch(`${at}/v1/health`)).ok);
  const win = spawn(require('electron'), [dir, `--remote-debugging-port=${INSPECT}`], { stdio: 'ignore' });
  // The phone with these keys at the old address opens it with this behind /remote. What does it have in the end?
  const open = async (keys, address) => {
    await phone(`location.replace('${NEW}/icon.svg'); return 1;`);
    await until(() => phone(`return location.origin === '${NEW}' && location.pathname === '/icon.svg'`));
    await phone(`localStorage.clear(); location.replace('${OLD}/icon.svg'); return 1;`);
    await until(() => phone(`return location.origin === '${OLD}' && location.pathname === '/icon.svg'`));
    await phone(`localStorage.clear(); for (const [k, v] of ${JSON.stringify(Object.entries(keys))}) localStorage.setItem(k, v); location.replace('/remote${address}'); return 1;`);
    await until(() => phone(`return location.origin === '${NEW}' && location.pathname === '/' && (!$('app').hidden || !!$('pair-title').textContent)`));
    return phone("return { at: location.origin, hash: location.hash, k: localStorage.getItem('key') || '', kp: localStorage.getItem('key-player') || '', remote: !$('app').hidden, says: $('pair-title').textContent, note: $('toast').hidden ? '' : $('toast').textContent }");
  };
  try {
    await until(() => phone(`return location.origin === '${OLD}'`), 20000);
    const [k, kp, p] = [key(), key(), key()];
    let now = await open({ key: k, 'key-player': kp }, '');
    check('a paired phone keeps both computers', now.at === NEW && now.remote && now.k === k && now.kp === kp, now);
    check('they stay in the address, for the Home Screen', now.hash === `#k=${k}&kp=${kp}`, now.hash);
    check('and it says nothing about it', now.note === '', now.note);
    now = await open({}, `?icon#k=${k}`);
    check('a Home Screen icon brings its key', now.at === NEW && now.remote && now.k === k, now);
    check('and learns to be added again', /Home Screen/.test(now.note), now.note);
    now = await open({ key: k }, `#p=${p}&a=player`);
    check('a scanned code arrives', now.at === NEW && !now.remote && now.says === 'Connecting…', now);
    check('without losing the other computer, or staying in the address', now.k === k && !now.hash.includes(p), now);
    now = await open({}, '#k=nonsense');
    check('nothing known: how to connect', now.at === NEW && !now.remote && now.says === 'Connect your computer', now);
  } catch (err) {
    failures++;
    console.log(`  FAIL test run stopped: ${err.stack || err.message}`);
  } finally {
    for (const one of [win, ...servers]) one.kill();
    await sleep(1500);
    for (const d of [data, data2, dir]) fs.rmSync(d, { recursive: true, force: true, maxRetries: 5 });
    console.log(failures ? `\n${failures} check(s) failed.` : '\nAll checks of the old address passed.');
    process.exit(failures ? 1 : 0);
  }
})();
