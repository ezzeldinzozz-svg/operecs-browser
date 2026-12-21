'use strict';

// Web apps: installing from the site's manifest, the app window, running in the background, and
// starting hidden with the computer. Uses a local site, a throwaway profile and a throwaway
// launcher folder.
//
//   npm run build && node scripts/webapp-test.js     (SHOTS=<folder> also saves window pictures)

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'operecs-webapp-test-'));
const APPS = fs.mkdtempSync(path.join(os.tmpdir(), 'operecs-webapp-launchers-'));
let SITE = ''; // http://localhost:<free port>
let OTHER = ''; // the same server as another site
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

const server = http.createServer((req, res) => {
  if (req.url === '/app.webmanifest') {
    res.setHeader('content-type', 'application/manifest+json');
    return res.end(JSON.stringify({ name: 'Chatter for Everyone', short_name: 'Chatter', start_url: '/inbox?source=app', scope: '/', display: 'standalone', icons: [{ src: '/icon.png', sizes: '512x512', type: 'image/png' }] }));
  }
  if (req.url === '/evil.webmanifest') return res.end(JSON.stringify({ name: 'Bank‮\nLogin', start_url: 'https://example.com/phish' }));
  if (req.url === '/icon.png') {
    res.setHeader('content-type', 'image/png');
    return res.end(fs.readFileSync(path.join(ROOT, 'build', 'icon.png')));
  }
  res.setHeader('content-type', 'text/html');
  res.end(`<!doctype html><title>${req.url.startsWith('/inbox') ? 'Inbox' : 'Landing page'}</title><link rel="manifest" href="/${req.url.startsWith('/evil') ? 'evil' : 'app'}.webmanifest"><body style="font:16px system-ui;padding:24px"><h1>Chatter</h1>`);
});

// evaluate in the main process; `M` is lib/context.js, `E` electron, `W` lib/webapps.js
async function main(body, modules = true) {
  const list = await (await fetch('http://127.0.0.1:9275/json')).json();
  const ws = new WebSocket(list[0].webSocketDebuggerUrl);
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
  const req = 'process.mainModule.require';
  const expression = `(async () => { const E = ${req}('electron'); ${modules ? `const M = ${req}('./lib/context'); const W = ${req}('./lib/webapps');` : ''} ${body} })()`;
  return new Promise((resolve, reject) => {
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      ws.close();
      if (d.result.exceptionDetails) reject(new Error(d.result.exceptionDetails.exception?.description || 'eval failed'));
      else resolve(d.result.result.value);
    };
    ws.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, awaitPromise: true, returnByValue: true } }));
  });
}

async function launch(...args) {
  const extra = process.platform === 'linux' ? ['--password-store=basic'] : process.platform === 'darwin' ? ['--use-mock-keychain'] : [];
  const proc = spawn(require('electron'), ['--inspect=9275', '.', ...extra, ...args], { cwd: ROOT, env: { ...process.env, OPERECS_TEST_BACKGROUND: '1', BROWSER_PROFILE_DIR: PROFILE, OPERECS_APPS_DIR: APPS }, stdio: process.env.VERBOSE ? 'inherit' : 'ignore' });
  for (let i = 0; i < 80; i++) {
    await sleep(500);
    // only look, don't load modules, while the app is starting
    if (await main('return E.app.isReady() && E.BaseWindow.getAllWindows().length > 0', false).catch(() => false)) break;
  }
  await sleep(3000);
  return proc;
}
const quit = async (proc) => {
  const gone = new Promise((r) => proc.once('exit', r));
  main('setTimeout(() => E.app.quit(), 100); return 1').catch(() => {});
  if ((await Promise.race([gone, sleep(15000).then(() => 'late')])) === 'late') proc.kill('SIGKILL');
};
const appWindow = "const w = M.windows.find((x) => x.app);";
const browserUrls = "M.windows.filter((x) => !x.app && !x.private).flatMap((x) => x.tabs.map((t) => (t.pending ? t.pending.entries[t.pending.index].url : t.wc.getURL())))";
const open = (url) => main(`M.createTab(M.browserWindow(), '${url}'); return 1`).then(() => sleep(2500));
const answer = (checked) => main(`globalThis.__asked = []; E.dialog.showMessageBox = async (w, o) => { __asked.push((o || w).message); return { response: 0, checkboxChecked: ${checked} }; }; return 1`);
const shot = async (name) => {
  if (!process.env.SHOTS) return;
  fs.mkdirSync(process.env.SHOTS, { recursive: true });
  const b64 = await main(`${appWindow} return (await w.chromeView.webContents.capturePage()).toPNG().toString('base64')`);
  fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from(b64, 'base64'));
};

(async () => {
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  SITE = `http://localhost:${server.address().port}`;
  OTHER = `http://127.0.0.1:${server.address().port}`;
  let proc = await launch();
  try {
    console.log('Install');
    await answer(false);
    await open(`${SITE}/`);
    const a = JSON.parse(await main('const a = await W.install(M.browserWindow()); return JSON.stringify(a)'));
    await sleep(2500);
    check('asks first, with the name from the manifest', (await main('return __asked[0]')).includes('“Chatter”'), a && a.title);
    check('opens the page the manifest names', a.url === `${SITE}/inbox?source=app`, a.url);
    check('has an icon', a.icon.startsWith('data:image/png'));
    if (process.platform !== 'linux') check('has a launcher', !!a.launcher && path.dirname(a.launcher) === APPS && fs.existsSync(a.launcher), path.basename(a.launcher || 'none'));
    if (process.platform === 'darwin') {
      const { execFileSync } = require('child_process');
      execFileSync('/usr/bin/plutil', ['-lint', path.join(a.launcher, 'Contents', 'Info.plist')]); // throws when broken
      execFileSync('/bin/sh', ['-n', path.join(a.launcher, 'Contents', 'MacOS', 'launch')]);
      check('…with its icon', fs.existsSync(path.join(a.launcher, 'Contents', 'Resources', 'icon.icns')));
      check('…that asks Operecs for this app', fs.readFileSync(path.join(a.launcher, 'Contents', 'MacOS', 'launch'), 'utf8').includes(`--app=${a.id}`));
    }
    await open(`${OTHER}/evil`);
    const evil = JSON.parse(await main('return JSON.stringify(await W.install(M.browserWindow()))'));
    check("a manifest can't send the app to another site or fake its name", evil.url === `${OTHER}/evil` && evil.title === 'Bank Login', `${evil.url} ${evil.title}`);
    await main(`W.uninstall('${evil.id}'); return 1`);
    await sleep(1200);
    check('uninstalling removes window and launcher', !fs.existsSync(evil.launcher || '/none') && (await main(`return M.windows.filter((x) => x.app).length + ':' + W.list().length`)) === '1:1');

    console.log('App window');
    check('shows the app in a window of its own', await main(`${appWindow} return w.win.isVisible() && w.tabs.length === 1 && M.activeTab(w).wc.getURL().includes('/inbox')`));
    const bar = JSON.parse(await main(`${appWindow} return w.chromeView.webContents.executeJavaScript("JSON.stringify({ title: document.getElementById('app-title').textContent, hidden: ['tabstrip', 'address', 'star', 'settings-btn'].every((id) => getComputedStyle(document.getElementById(id)).display === 'none'), more: getComputedStyle(document.getElementById('more')).display })")`));
    check('has a slim bar with the page title and a menu', bar.title === 'Inbox' && bar.hidden && bar.more !== 'none', JSON.stringify(bar));
    await shot('app-window');
    await main(`${appWindow} M.createTab(w, '${SITE}/linked'); return 1`);
    await sleep(2000);
    check('links for a new tab open in the browser', await main(`${appWindow} return w.tabs.length === 1 && ${browserUrls}.some((u) => u.endsWith('/linked'))`));
    await main(`${appWindow} const t = M.activeTab(w); t.lastInput = Date.now(); t.wc.executeJavaScript('Notification.requestPermission()', true); return 1`);
    await sleep(1200);
    check('permission requests show in the app window', await main(`${appWindow} return M.activeTab(w).prompts.length === 1 && M.activeTab(w).prompts[0].keys.join() === 'notifications'`));
    const asked = JSON.parse(await main(`${appWindow} return w.chromeView.webContents.executeJavaScript("JSON.stringify((() => { const p = document.getElementById('prompt').getBoundingClientRect(); return { text: document.getElementById('prompt-text').textContent, top: p.top, bottom: p.bottom, left: p.left }; })())")`));
    const pageTop = await main(`${appWindow} return M.activeTab(w).view.getBounds().y`);
    check('…above the page, not under it', /notifications/i.test(asked.text) && asked.top >= 30 && asked.bottom <= pageTop + 1, `${JSON.stringify(asked)} page at ${pageTop}`);
    await sleep(1500);
    await shot('app-permission');
    await main(`${appWindow} M.resolvePrompt(w, M.activeTab(w).prompts[0].id, 'allow'); M.openFind(w); return 1`);
    await sleep(500);
    check('find in page works', await main(`${appWindow} return M.activeTab(w).find.open`));
    await main(`${appWindow} M.closeFind(M.activeTab(w)); M.activeTab(w).wc.loadURL('https://example.com/'); return 1`);
    await sleep(3000);
    check('the bar names the site when the app left its own', (await main(`${appWindow} return w.chromeView.webContents.executeJavaScript("document.getElementById('app-title').textContent")`)).startsWith('example.com'));
    await main(`${appWindow} M.activeTab(w).wc.loadURL('${a.url}'); return 1`);

    console.log('Notifications');
    await sleep(2500);
    await main('M.showWindow(M.browserWindow()); return 1');
    await sleep(1500); // the focus change has to arrive first
    const behind = await main(`${appWindow} return !w.win.isFocused()`);
    await main(`${appWindow} await M.activeTab(w).wc.executeJavaScript("new Notification('Sam', { body: 'Lunch at one?', tag: 'sam' }); new Notification('Sam', { body: 'Or two?', tag: 'sam' }); new Notification('Kim', { body: 'Hello' }); 1"); return 1`);
    await sleep(1200);
    const news = JSON.parse(await main(`const N = process.mainModule.require('./lib/notifications'); return JSON.stringify({ items: N.forPopup(), total: N.total() })`));
    check('what a site sent is listed, replaced ones once', news.items.map((n) => `${n.title}: ${n.body}`).join(' | ') === 'Kim: Hello | Sam: Or two?', JSON.stringify(news.items.map((n) => n.body)));
    const browserUi = (js) => main(`return M.browserWindow().chromeView.webContents.executeJavaScript(${JSON.stringify(js)})`);
    if (behind) check('…and unread while the app is not in front', news.total === 2 && (await browserUi("document.getElementById('bell-count').textContent")) === '2', String(news.total));
    await browserUi("document.getElementById('bell').click()");
    await sleep(900);
    check('the bell opens the list and marks it read', (await browserUi("document.querySelectorAll('.news-row').length")) === 2 && (await main("return process.mainModule.require('./lib/notifications').unread().length")) === 0);
    if (process.env.SHOTS) fs.writeFileSync(path.join(process.env.SHOTS, 'bell.png'), Buffer.from(await main("return (await M.browserWindow().chromeView.webContents.capturePage()).toPNG().toString('base64')"), 'base64'));
    await browserUi("document.getElementById('backdrop').click()");
    await main(`${appWindow} await M.activeTab(w).wc.executeJavaScript('navigator.setAppBadge(7)'); return 1`);
    await sleep(500);
    check('an app sets its own unread count', (await main("return process.mainModule.require('./lib/notifications').total()")) === 7);
    await main(`${appWindow} await M.activeTab(w).wc.executeJavaScript('navigator.clearAppBadge()'); return 1`);
    await open(`${OTHER}/quiet`);
    const before5 = await main("return (async () => { const t = M.activeTab(M.browserWindow()); t.lastInput = 0; return await t.wc.executeJavaScript('Notification.requestPermission()', true); })()");
    await sleep(600);
    check('a site that asks by itself is refused, with a bell to decide', before5 !== 'granted' && (await browserUi("!document.getElementById('quietask').hidden")), before5);
    await browserUi("document.getElementById('quietask').click()");
    await sleep(600);
    check('…and the bell asks', await main("return M.activeTab(M.browserWindow()).prompts.some((p) => p.keys.join() === 'notifications')"));
    await main("const w = M.browserWindow(); M.resolvePrompt(w, M.activeTab(w).prompts[0].id, 'dismiss'); return 1");

    console.log('In the background');
    await main(`${appWindow} w.win.close(); return 1`);
    await sleep(1500);
    check('closing an app closes it', await main('return !M.windows.some((x) => x.app)'));
    await main(`W.setBackground('${a.id}', true); W.open('${a.id}'); return 1`);
    await sleep(2500);
    await main(`${appWindow} M.closeTab(w, w.activeId); return 1`);
    await sleep(1200);
    check('closing one that keeps running hides it, page alive', await main(`${appWindow} return !!w && !w.win.isVisible() && !M.activeTab(w).wc.isDestroyed()`));
    await main(`W.open('${a.id}'); return 1`);
    await sleep(800);
    check('opening it again shows the same window', await main(`${appWindow} return w.win.isVisible() && M.windows.filter((x) => x.app).length === 1`));
    const before = await main(`return JSON.stringify(${browserUrls})`);
    await quit(proc);

    proc = await launch('--background');
    check('starts hidden, with the app already open', await main(`${appWindow} return M.windows.length === 1 && !!w && !w.win.isVisible() && M.activeTab(w).wc.getURL().includes('/inbox')`));
    await quit(proc);
    proc = await launch('--background');
    await main('M.showBrowser(); return 1');
    await sleep(3000);
    const after = await main(`return JSON.stringify(${browserUrls})`);
    check("last time's tabs are still there when the browser opens", after === before && JSON.parse(after).length >= 3, `${JSON.parse(after).length} tabs`);
    check('app windows are not part of the saved tabs', !JSON.parse(after).some((u) => u.includes('source=app')));
  } catch (err) {
    check(`test run stopped: ${err.stack || err}`, false);
  }
  await quit(proc);
  server.close();
  for (const dir of [PROFILE, APPS]) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  console.log(failures ? `\n${failures} check(s) failed.` : '\nAll web app checks passed.');
  process.exit(failures ? 1 : 0);
})();
