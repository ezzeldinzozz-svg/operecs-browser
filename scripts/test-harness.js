'use strict';

// Shared by the newer test scripts: starts the browser in a throwaway profile, talks to its main
// process and its pages, and reports checks. A script names its parts; each runs in a browser of its
// own, two at a time (`node scripts/x-test.js` for all, `node scripts/x-test.js <part>` for one).
// The window is see-through and lets clicks pass, so it paints without being in anyone's way.

const { execFileSync, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, detail) => {
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail !== undefined && detail !== '' ? ` — ${detail}` : ''}`);
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// Real mouse events for a window (scripts/real-mouse.mm), compiled on the way; its path, for require().
function realMouse() {
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'operecs-mouse-')), 'mouse.node');
  execFileSync('clang++', ['-fobjc-arc', '-w', '-shared', '-undefined', 'dynamic_lookup', '-framework', 'Cocoa', '-o', out, path.join(__dirname, 'real-mouse.mm')]);
  return out;
}

// file: the script; ports: the first of a free block of 20; site: an http server the part's pages come from
// fresh: the parts that begin like a first run, without any profile
function harness({ file, parts, ports, site, fresh = [], data = {}, settings = {} }) {
  const names = Object.keys(parts);
  const part = process.argv[2];
  const nth = Math.max(0, names.indexOf(part));
  const PORT = ports + nth;
  const [MAIN, PAGES] = [ports + 10 + nth * 2, ports + 11 + nth * 2];
  const at = (host, p = '/') => `http://${host}.localhost:${PORT}${p}`;

  async function connect(url) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = () => reject(new Error('no connection')))));
    let n = 0;
    const waiting = new Map();
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      const w = waiting.get(d.id);
      if (!w) return;
      waiting.delete(d.id);
      clearTimeout(w.timer);
      if (d.error) w.reject(new Error(d.error.message));
      else if (d.result.exceptionDetails) w.reject(new Error(d.result.exceptionDetails.exception?.description || 'eval failed'));
      else w.resolve(d.result.result ? d.result.result.value : d.result);
    };
    ws.onclose = () => waiting.forEach((w) => w.reject(new Error('the page closed before it answered')));
    const send = (method, params) => new Promise((resolve, reject) => {
      const id = ++n;
      waiting.set(id, { resolve, reject, timer: setTimeout(() => reject(new Error(`no answer after 15 s: ${String((params && params.expression) || method).slice(-140)}`)), 15000) });
      ws.send(JSON.stringify({ id, method, params }));
    });
    return { send, close: () => ws.close() };
  }
  async function target(port, match) {
    const list = await (await fetch(`http://127.0.0.1:${port}/json`)).json();
    const t = match ? list.find((x) => x.url === match) || list.find((x) => x.url.startsWith(match)) : list[0];
    if (!t) throw new Error(`no target ${match}`);
    return t.webSocketDebuggerUrl;
  }
  async function evaluate(port, expression, match) {
    const c = await connect(await target(port, match));
    try {
      return await c.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
    } finally {
      c.close();
    }
  }
  const MOD = "const req = process.mainModule.require.bind(process.mainModule); const E = req('electron'); const M = req('./lib/context'); const side = req('./lib/side'); const apps = req('./lib/sideapps'); const volume = req('./lib/volume'); const rules = req('./lib/linkrules'); const pagecheck = req('./lib/pagecheck'); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));";
  const main = (body) => evaluate(MAIN, `(async () => { ${MOD} const w = M.windows[0]; const tab = w && M.activeTab(w); ${body} })()`);
  const inPage = (url, body) => evaluate(PAGES, `(async () => { ${body} })()`, url);
  const ui = (body) => inPage('browser://ui/', body);
  const until = async (fn, ms = 8000) => {
    const end = Date.now() + ms;
    for (;;) {
      const v = await fn().catch(() => false);
      if (v || Date.now() > end) return v;
      await sleep(120);
    }
  };
  const open = async (url, options = {}) => {
    const id = await main(`return M.createTab(w, ${JSON.stringify(url)}, ${JSON.stringify(options)}).id`);
    await until(() => main(`const t = M.getTab(w, ${id}); return !t.wc.isLoading() && t.wc.getURL() === ${JSON.stringify(url)}`));
    return id;
  };
  // a real drag on the toolbar's page, in one connection
  async function drag([x1, y1], [x2, y2]) {
    const c = await connect(await target(PAGES, 'browser://ui/'));
    const mouse = (type, x, y, buttons) => c.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !buttons ? 'none' : 'left', buttons, clickCount: 1 });
    await mouse('mouseMoved', x1, y1, 0);
    await mouse('mousePressed', x1, y1, 1);
    for (let i = 1; i <= 8; i++) (await mouse('mouseMoved', x1 + ((x2 - x1) * i) / 8, y1 + ((y2 - y1) * i) / 8, 1), await sleep(25));
    await mouse('mouseReleased', x2, y2, 0);
    c.close();
    await sleep(350);
  }
  const shot = async (name, match = 'browser://ui/') => {
    if (!process.env.SHOTS) return;
    const c = await connect(await target(PAGES, match));
    const { data } = await c.send('Page.captureScreenshot', {});
    c.close();
    fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
  };

  async function run(name, checks) {
    setTimeout(() => {
      console.log('  FAIL the test run took more than 2 minutes');
      process.exit(1);
    }, 2 * 60000).unref();
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), `operecs-${name}-`));
    if (!fresh.includes(name)) fs.writeFileSync(path.join(profile, 'browser-data.json'), JSON.stringify({ welcomed: true, lastVersion: require('../package.json').version, cleanExit: true, ...data, settings: { memorySaverMinutes: 20, confirmClose: false, autoplay: 'allow', startup: 'newtab', ...settings } }));
    if (site) await new Promise((r) => site.listen(PORT, r));
    const app = spawn(require('electron'), [`--inspect=${MAIN}`, '.', `--remote-debugging-port=${PAGES}`, ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : [])], { cwd: ROOT, env: { ...process.env, OPERECS_TEST_BACKGROUND: '1', BROWSER_PROFILE_DIR: profile }, stdio: process.env.VERBOSE ? 'inherit' : 'ignore' });
    try {
      const began = Date.now();
      // (nothing of the app's own is asked for before it has started: that would load its files out of order)
      await until(() => evaluate(MAIN, "!!process.mainModule && process.mainModule.require('electron').app.isReady()"), 30000);
      const up = await until(() => main('return !!w && !w.chromeView.webContents.isLoading()'), 30000);
      if (!up) throw new Error(`no window after ${Math.round((Date.now() - began) / 1000)} s: ${await main("return JSON.stringify({ ready: E.app.isReady(), windows: M.windows.length, all: E.BaseWindow.getAllWindows().length, loading: w && w.chromeView.webContents.isLoading() })").catch((err) => err.message)}`);
      // the window has to be painting for drags and pictures, but needn't be seen
      await main('w.win.setOpacity(0); w.win.setIgnoreMouseEvents(true); w.win.showInactive(); await sleep(900); return 1');
      await checks();
    } catch (err) {
      check(`${name} stopped: ${err.message}`, false);
      if (process.env.STACK) console.log(err.stack);
    } finally {
      app.kill('SIGTERM');
      await sleep(1200);
      app.kill('SIGKILL');
      if (site) {
        site.close();
        site.closeAllConnections();
      }
      fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
    }
    process.exit(failures ? 1 : 0);
  }

  async function all() {
    const left = [...names];
    let bad = 0;
    const next = async () => {
      for (let name; (name = left.shift()); ) {
        const child = spawn(process.execPath, [file, name], { env: process.env, stdio: ['ignore', 'pipe', 'inherit'] });
        let text = '';
        child.stdout.on('data', (d) => (text += d));
        const code = await new Promise((r) => child.on('close', r));
        process.stdout.write(text);
        if (code) bad++;
      }
    };
    await Promise.all([next(), next()]);
    console.log(bad ? `\n${bad} part(s) failed.` : '\nAll checks passed.');
    process.exit(bad ? 1 : 0);
  }

  // (the script's own code uses the tools first; it starts once that's in place)
  const start = () => (part ? run(part, parts[part]) : all());
  return { MAIN, PAGES, PORT, at, connect, drag, evaluate, inPage, main, open, shot, start, target, ui, until };
}

module.exports = { ROOT, check, harness, realMouse, same, sleep };
