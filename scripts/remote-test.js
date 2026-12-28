'use strict';

// Phone remote, end to end: a local relay (sync-server/server.js with the website), Operecs with a
// throwaway profile, and the phone's real page (phone-page.js) in a second, bare Electron
// window the size of a phone. Power commands are replaced by a recorder: nothing is ever turned
// off. The page with Operecs Player next to the browser is tested in its own repository, operecs-remote.
// Run after `npm run build`:  node scripts/remote-test.js   (SHOTS=<folder> saves pictures)

const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SERVER = 'http://127.0.0.1:8796';
const SITE = 'http://127.0.0.1:8795';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, detail) => {
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

// a site that plays 8 seconds of (quiet) sound and has media keys
const wav = (() => {
  const n = 8000 * 8;
  const b = Buffer.alloc(44 + n, 128);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(8000, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i++) b[44 + i] = 128 + Math.round(3 * Math.sin(i / 4));
  return b;
})();
const PLAYER = `<!doctype html><title>Player page</title><audio id="a" src="/a.wav"></audio><script>
  window.skipped = 0;
  navigator.mediaSession.metadata = new MediaMetadata({ title: 'Test Song', artist: 'Test Artist', artwork: [{ src: '${SITE}/art.png', sizes: '512x512' }] });
  navigator.mediaSession.setActionHandler('nexttrack', () => { window.skipped++; });
</script>`;
const site = http.createServer((req, res) => {
  if (req.url === '/a.wav') {
    const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || '');
    const from = m ? Number(m[1]) : 0;
    const to = m && m[2] ? Number(m[2]) : wav.length - 1;
    res.writeHead(m ? 206 : 200, { 'content-type': 'audio/wav', 'accept-ranges': 'bytes', 'content-length': to - from + 1, ...(m ? { 'content-range': `bytes ${from}-${to}/${wav.length}` } : {}) });
    return res.end(wav.subarray(from, to + 1));
  }
  if (req.url === '/art.png') return res.writeHead(200, { 'content-type': 'image/png' }).end(fs.readFileSync(path.join(ROOT, 'build', 'icon.png')));
  res.writeHead(200, { 'content-type': 'text/html' });
  if (req.url === '/pad') return res.end(`<title>Pad</title><button id="b" style="position:fixed;left:0;right:0;top:0;height:45%" onclick="document.title='clicked'">Top half</button><input id="i" style="position:fixed;bottom:20px;left:20px">`);
  res.end(req.url === '/player' ? PLAYER : `<title>Other page</title><h1>Other</h1>`);
});

async function evaluate(port, expression, match) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const t = match ? list.find((x) => x.url.startsWith(match)) : list[0];
  if (!t) throw new Error(`no target ${match}`);
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
  return new Promise((resolve, reject) => {
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      ws.close();
      if (d.result.exceptionDetails) reject(new Error(d.result.exceptionDetails.exception?.description || 'eval failed'));
      else resolve(d.result.result.value);
    };
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true, userGesture: true } }));
  });
}
const pc = (body) => evaluate(9261, `(async () => { const req = process.mainModule.require.bind(process.mainModule); const E = req('electron'); const M = req('./lib/context'); const R = req('./lib/remote'); ${body} })()`);
const phone = (body) => evaluate(9262, `(async () => { const $ = (id) => document.getElementById(id); ${body} })()`, SERVER);
const until = async (fn, ms = 10000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn().catch(() => false);
    if (v || Date.now() > end) return v;
    await sleep(250);
  }
};

(async () => {
  const tmp = (n) => fs.mkdtempSync(path.join(os.tmpdir(), `operecs-remote-${n}-`));
  const [data, profile, phoneDir] = [tmp('server'), tmp('pc'), tmp('phone')];
  await new Promise((r) => site.listen(8795, '127.0.0.1', r));
  const server = spawn(process.execPath, [path.join(ROOT, 'sync-server', 'server.js')], { env: { ...process.env, PORT: '8796', DATA: data, WEBSITE: await require('./phone-page')() }, stdio: 'ignore' });
  fs.writeFileSync(path.join(profile, 'browser-data.json'), JSON.stringify({ settings: { remoteControl: true, remotePower: false, autoplay: 'allow', theme: 'dark' } }));
  const extra = process.platform === 'linux' ? ['--password-store=basic'] : process.platform === 'darwin' ? ['--use-mock-keychain'] : [];
  const app = spawn(require('electron'), ['--inspect=9261', '.', ...extra], { cwd: ROOT, env: { ...process.env, OPERECS_TEST_BACKGROUND: '1', BROWSER_PROFILE_DIR: profile, OPERECS_REMOTE_SERVER: SERVER }, stdio: 'ignore' });
  // the "phone"
  fs.writeFileSync(path.join(phoneDir, 'package.json'), '{"main":"main.js"}');
  fs.writeFileSync(
    path.join(phoneDir, 'main.js'),
    `const { app, BrowserWindow } = require('electron'); app.setPath('userData', ${JSON.stringify(path.join(phoneDir, 'data'))});
     app.whenReady().then(() => { const w = new BrowserWindow({ width: 390, height: 844, useContentSize: true, show: false, webPreferences: { sandbox: true, backgroundThrottling: false } });
       w.webContents.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) Version/18.5 Mobile Safari/604.1'); w.loadURL(${JSON.stringify(SERVER)} + '/'); });`,
  );
  let phoneApp = null;
  const shot = async (name) => {
    if (!process.env.SHOTS) return;
    const list = await (await fetch('http://127.0.0.1:9262/json')).json();
    const ws = new WebSocket(list.find((x) => x.url.startsWith(SERVER)).webSocketDebuggerUrl);
    await new Promise((r) => (ws.onopen = r));
    const png = await new Promise((r) => {
      ws.onmessage = (m) => r(JSON.parse(m.data).result.data);
      ws.send(JSON.stringify({ id: 1, method: 'Page.captureScreenshot', params: {} }));
    });
    ws.close();
    fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from(png, 'base64'));
  };
  try {
    // Only look, don't load modules: requiring lib/remote.js through the debugger while the app is
    // still starting can catch Node's crypto half loaded ("crypto.randomBytes is not a function").
    await until(() => evaluate(9261, "(() => { const E = process.mainModule.require('electron'); return E.app.isReady() && E.BaseWindow.getAllWindows().length > 0 })()"), 30000);
    await sleep(2500);
    phoneApp = spawn(require('electron'), [phoneDir, '--remote-debugging-port=9262'], { stdio: 'ignore' });
    await until(() => phone("return !!$('pair-title').textContent"), 20000);

    console.log('Relay');
    const room = 'a'.repeat(32);
    const token = (c) => ({ headers: { authorization: `Bearer ${c.repeat(64)}` } });
    check('no token is refused', (await fetch(`${SERVER}/v1/remote/${room}/events?role=pc`)).status === 401);
    const ctl = new AbortController();
    await fetch(`${SERVER}/v1/remote/${room}/events?role=pc`, { ...token('b'), signal: ctl.signal });
    check('someone else’s token is refused', (await fetch(`${SERVER}/v1/remote/${room}/events?role=phone`, token('c'))).status === 403);
    ctl.abort();

    console.log('Pairing');
    await shot('1-unpaired');
    await pc("globalThis.__asked = []; globalThis.__answer = 1; E.dialog.showMessageBox = async (w, o) => { __asked.push((o || w).message); return { response: __answer }; }; return 1;");
    const open = async () => {
      const { url } = await pc('const r = R.startPairing(); return { url: r.url };');
      await phone(`location.replace(${JSON.stringify(url)}); setTimeout(() => location.reload(), 50); return 1;`);
      await sleep(500);
      return url;
    };
    await open();
    check('the computer asks first', !!(await until(() => pc('return __asked[0]'))), await pc('return __asked[0]'));
    check('Don’t Allow keeps the phone out', !!(await until(() => phone("return $('pair-title').textContent === 'Not allowed'"))) && (await pc('return R.status().phones.length')) === 0);
    await pc('globalThis.__answer = 0; return 1;');
    const url = await open();
    check('Allow adds the phone', !!(await until(() => phone("return document.querySelector('#app').classList.contains('live')"))), await pc('return R.status().phones.map((p) => p.name).join()'));
    check('the one-time code is gone from the address', await phone("return !location.hash.includes('p=') && location.hash.startsWith('#k=')"));
    check('keys are stored encrypted', await phone("return localStorage.getItem('key').length === 43") && !fs.readFileSync(path.join(profile, 'browser-data.json'), 'utf8').includes(url.split('#p=')[1]));
    check('the code works only once', (await pc('return R.status().pairing')) === null);
    await shot('2-nothing-playing');

    console.log('Media and tabs');
    await pc(`const w = M.windows[0]; const t = M.createTab(w, '${SITE}/player'); globalThis.__t = t; return 1;`);
    await sleep(2500);
    await pc("await __t.wc.executeJavaScript(\"document.getElementById('a').play()\", true); return 1;");
    check('shows what is playing', !!(await until(() => phone("return $('title').textContent === 'Test Song' && $('artist').textContent === 'Test Artist'"))));
    check('cover comes through the computer', !!(await until(() => phone("return $('art').src.startsWith('data:image/jpeg')"))));
    await shot('3-playing');
    const audio = (e) => pc(`return await __t.wc.executeJavaScript("(() => { const a = document.getElementById('a'); return ${e}; })()");`);
    const tap = (sel) => phone(`document.querySelector(${JSON.stringify(sel)}).click(); return 1;`);
    await tap('#toggle');
    check('pause', !!(await until(() => audio('a.paused'))));
    await phone("$('seek').value = 250; $('seek').dispatchEvent(new Event('input')); $('seek').dispatchEvent(new Event('change')); return 1;");
    check('seek', !!(await until(() => audio('Math.abs(a.currentTime - 2) < 0.2'))), `${await audio('a.currentTime')} s`);
    await phone("$('volume').value = 30; $('volume').dispatchEvent(new Event('change')); return 1;");
    check('volume', !!(await until(() => audio('Math.abs(a.volume - 0.3) < 0.01'))));
    await tap('[data-c=next]');
    check('next track (the site’s own media key)', !!(await until(() => audio('window.skipped === 1'))));
    check('previous is off when the site has none', await phone("return document.querySelector('[data-c=previous]').disabled"));
    await phone(`$('link').value = '${SITE}/other'; $('send').requestSubmit(); return 1;`);
    check('open a link on the computer', !!(await until(() => pc("return M.allTabs().some((t) => t.wc.getTitle() === 'Other page')"))));
    await phone("$('link').value = 'browser://settings'; $('send').requestSubmit(); $('link').value = 'file:///etc/passwd'; $('send').requestSubmit(); return 1;");
    await sleep(1500);
    check('only web addresses open', !(await pc("return M.allTabs().some((t) => /^(file|browser:..settings)/.test(t.wc.getURL()))")));
    await until(() => phone("return [...document.querySelectorAll('#tabs b')].some((b) => b.textContent === 'Other page')"));
    await phone("[...document.querySelectorAll('#tabs li')].find((l) => l.textContent.includes('Test') || l.textContent.includes('Player page')).querySelector('.go').click(); return 1;");
    check('switch tabs', !!(await until(() => pc('return M.windows[0].activeId === __t.id'))));
    await phone("[...document.querySelectorAll('#tabs li')].find((l) => l.textContent.includes('Other page')).querySelector('.x').click(); return 1;");
    check('close a tab', !!(await until(() => pc("return !M.allTabs().some((t) => !t.wc.isDestroyed() && t.wc.getTitle() === 'Other page')"))));
    console.log('Touchpad, keyboard, computer volume');
    await pc(`const w = M.windows[0]; M.createTab(w, '${SITE}/pad'); M.showWindow(w); return 1;`);
    await sleep(1500);
    const onPad = (code) => pc(`const t = M.activeTab(M.windows[0]); return t.wc.executeJavaScript(${JSON.stringify('(() => { ' + '__CODE__' + ' })()')}.replace('__CODE__', ${JSON.stringify(code)}));`);
    await phone("quiet('pointer', { dx: 0, dy: -200 }); return 1;");
    await sleep(500);
    await phone("cmd('click', { button: 'left' }); return 1;");
    check('touchpad: moving and tapping clicks on the page in front', await until(async () => (await onPad('return document.title')) === 'clicked', 4000));
    await onPad("document.getElementById('i').focus(); return 1");
    await phone("quiet('type', { text: 'hello' }); quiet('key', { key: 'Backspace' }); return 1;");
    check('keyboard: typing reaches the page', await until(async () => (await onPad("return document.getElementById('i').value")) === 'hell', 4000), await onPad("return document.getElementById('i').value"));
    check('a key that isn’t on the list does nothing', (await pc("await req('./lib/remote-input').COMMANDS.key({ key: 'Meta' }); return 1;")) === 1);
    const cv = await until(() => phone('return on.state && on.state.computer && JSON.stringify(on.state.computer)'), 8000);
    check('the phone gets the computer’s volume', process.platform === 'linux' || /level|steps/.test(cv || ''), cv);

    await pc(`M.createWindow({ private: true, empty: true }); M.createTab(M.windows.find((w) => w.private), '${SITE}/secret'); return 1;`);
    await sleep(2500);
    check('private tabs are never shown', !(await phone("return JSON.stringify(on.state.tabs).includes('Other page')")));
    await pc('M.windows.find((w) => w.private).win.destroy(); return 1;');

    console.log('Photos, files and text from the phone');
    await pc("M.store.data.settings.downloadDir = E.app.getPath('userData'); globalThis.__clip = []; E.clipboard.writeText = async (t) => void __clip.push(t); return 1;"); // not the real Downloads folder or clipboard
    check('the phone offers to send files', !!(await until(() => phone("return !$('share').hidden"))));
    await phone("globalThis.big = new Uint8Array(700000).map((_, i) => (i * 7 + (i >> 9)) & 255); const d = new DataTransfer(); d.items.add(new File([big], '../../photo \u202egpj.png')); $('files').files = d.files; $('files').dispatchEvent(new Event('change')); return 1;");
    const got = await until(() => pc("const d = M.store.data.downloads[0]; return d && d.state === 'completed' && d.received === 700000 ? d.path : ''"), 15000);
    const bytes = got ? await pc(`const b = req('fs').readFileSync(${JSON.stringify(got)}); let ok = b.length === 700000; for (let i = 0; i < b.length && ok; i++) ok = b[i] === ((i * 7 + (i >> 9)) & 255); return ok`) : false;
    check('a file arrives whole, in Downloads', bytes === true, got);
    check('its name can’t lead anywhere else', fs.realpathSync(path.dirname(got || '.')) === fs.realpathSync(profile) && path.basename(got || '') === 'photo gpj.png', path.basename(got || ''));
    check('the phone says so', !!(await until(() => phone("return $('toast').textContent.startsWith('Saved in Downloads')"))));
    if (process.platform === 'darwin') check('it’s marked as coming from outside', (await until(() => pc(`return req('child_process').execFileSync('/usr/bin/xattr', [${JSON.stringify(got)}]).toString().includes('quarantine')`))) === true);
    const refused = await phone("return sendFile({ name: 'huge.mov', size: 300 * 1048576, slice: () => new Blob(['x']) }, '').then((r) => r.why)");
    check('one that’s too big is refused', /up to 200 MB/.test(refused || ''), refused);
    const short = await phone("const id = 'ab'; const answer = new Promise((r) => answers.set(id, r)); await surely('file-start', { id, name: 'half.txt', size: 10 }); await surely('file-part', { id, n: 0, data: btoa('12345') }); await surely('file-end', { id }); return (await answer).ok");
    check('half a file isn’t kept', short === false && !(await pc("return req('fs').readdirSync(E.app.getPath('userData')).some((f) => f.startsWith('half'))")));
    await phone("$('link').value = 'hello from the phone'; $('share-text').click(); return 1;");
    check('text goes to the computer’s clipboard', (await until(() => pc('return __clip[0]'))) === 'hello from the phone');

    console.log('Power (recorded, never run)');
    await pc("globalThis.__ran = []; R._test.power._test.setRunner((f, a, done) => { __ran.push([f, ...a].join(' ')); done(null); }); return 1;");
    await phone("cmd('power', { action: 'shutdown', minutes: 0 }); return 1;");
    await sleep(1200);
    check('refused while the setting is off', (await pc('return [__ran.length, R._test.power.state()]')).join() === '0,');
    await pc('M.store.data.settings.remotePower = true; return 1;');
    await until(() => phone("return !$('open-power').hidden"));
    await tap('#open-power');
    await sleep(500);
    await shot('4-power');
    await phone("$('power').close('close'); cmd('power', { action: 'shutdown; rm -rf /', minutes: 0 }); cmd('power', { action: 'constructor' }); return 1;");
    await sleep(800);
    check('unknown actions are ignored', (await pc('return [__ran.length, R._test.power.state()]')).join() === '0,');
    await phone("document.querySelector('[name=when][value=\"30\"]').checked = true; $('power').showModal(); $('power-go').click(); return 1;");
    const t = await until(() => pc('return R._test.power.state()'));
    check('timer for 30 minutes', t && t.action === 'shutdown' && Math.abs(t.at - Date.now() - 30 * 60000) < 5000);
    check('the phone shows the timer', !!(await until(() => phone("return !$('timer').hidden && $('timer-text').textContent"))), await phone("return $('timer-text').textContent"));
    await shot('5-timer');
    await tap('#timer');
    check('cancel from the phone', !!(await until(async () => (await pc('return R._test.power.state()')) === null)));
    await phone("cmd('power', { action: 'shutdown', minutes: 0 }); return 1;");
    check('a countdown shows on the computer', !!(await until(() => pc("return !!R._test.power.state() && E.BrowserWindow.getAllWindows().some((w) => w.getTitle() === 'Operecs' && w.isAlwaysOnTop())"))));
    await sleep(1500);
    if (process.env.SHOTS) await pc(`const w = E.BrowserWindow.getAllWindows().find((x) => x.isAlwaysOnTop()); req('fs').writeFileSync(${JSON.stringify(path.join(process.env.SHOTS, '6-countdown.png'))}, (await w.webContents.capturePage()).toPNG()); return 1;`);
    await pc("const w = E.BrowserWindow.getAllWindows().find((x) => x.isAlwaysOnTop()); await w.webContents.executeJavaScript(\"document.querySelector('a').click()\", true).catch(() => {}); return 1;");
    await sleep(700);
    check('Cancel on the computer stops it', (await pc('return [__ran.length, R._test.power.state()]')).join() === '0,');
    await pc("R._test.power._test.setCountdown('shutdown', 2); return 1;");
    await phone("cmd('power', { action: 'shutdown', minutes: 0 }); return 1;");
    await sleep(3500);
    const ran = await pc('return __ran');
    check('then it shuts down, once', ran.length === 1 && /shut/.test(ran[0]) !== /poweroff/.test(ran[0]), ran.join(' | '));
    await pc("globalThis.__ran.length = 0; await __t.wc.executeJavaScript(\"(() => { const a = document.getElementById('a'); a.currentTime = 3; return a.play(); })()\", true); return 1;");
    await until(() => phone('return on.state.media && on.state.media.playing'));
    await phone("cmd('power', { action: 'shutdown', media: true }); return 1;");
    await sleep(1500);
    const waiting = await pc('return R._test.power.state()');
    check('“when this ends” waits for the media', waiting && waiting.media === 'Test Song' && (await pc('return __ran.length')) === 0);
    check('and then shuts down', !!(await until(() => pc('return __ran.length === 1'), 14000)));

    console.log('Safety');
    const replay = await phone('const s = seq; seq = 0; const old = on.link.send({ t: "cmd", session: on.state.session, seq: 5, c: "open", text: "' + SITE + '/replayed" }); await old; seq = s; return 1;');
    await sleep(1200);
    check('a replayed command is ignored', replay === 1 && !(await pc("return M.allTabs().some((t) => t.wc.getURL().includes('replayed'))")));
    const id = await pc('return R.status().phones[0].id');
    await pc(`R.removePhone(${JSON.stringify(id)}); return 1;`);
    const told = () => until(() => phone("return $('pair-title').textContent === 'This phone was removed' && $('app').hidden"));
    check('a removed phone is told so', !!(await told()), await phone("return $('pair-title').textContent"));
    check('it answers, and both forget the key', !!(await until(async () => (await pc('return M.store.data.remote.removed.length + R._test.leaving.size')) === 0 && (await phone("return !localStorage.getItem('key')")))));
    await open();
    await until(() => phone("return $('app').classList.contains('live')"));
    const icon = await phone('return location.hash');
    await phone("location.replace('about:blank'); return 1;").catch(() => {});
    const blank = (code) => evaluate(9262, code, 'about:blank');
    await until(() => pc('return !R.status().phones[0].here'), 30000);
    await pc('R.removePhone(R.status().phones[0].id); return 1;');
    await sleep(600);
    check('one that isn’t there now: the computer keeps the news for it', (await pc('return [R.status().phones.length, M.store.data.remote.removed.length].join()')) === '0,1');
    await until(() => blank(`location.replace(${JSON.stringify(`${SERVER}/${icon}`)})`).then(() => true));
    check('and tells it when it comes by', !!(await told()) && !!(await until(() => pc('return M.store.data.remote.removed.length === 0'))), await phone("return $('pair-title').textContent"));
    await shot('6-removed');
  } catch (err) {
    failures++;
    console.log(`  FAIL test run stopped: ${err.stack || err.message}`);
  } finally {
    for (const p of [app, phoneApp, server]) {
      if (!p) continue;
      p.kill();
      setTimeout(() => p.kill('SIGKILL'), 2500).unref();
    }
    site.close();
    await sleep(3000);
    for (const dir of [data, profile, phoneDir]) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    console.log(failures ? `\n${failures} check(s) failed.` : '\nAll remote checks passed.');
    process.exit(failures ? 1 : 0);
  }
})();
