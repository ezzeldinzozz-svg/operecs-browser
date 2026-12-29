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
// fresh: the parts that begin like a first run, without any profile; args: more switches for Chromium
// friends: the parts with a second browser (t.friend: main, ui, inPage… of that one); env: for both
function harness({ file, parts, ports, site, fresh = [], args = [], data = {}, settings = {}, friends = [], env = {} }) {
  const names = Object.keys(parts);
  const part = process.argv[2];
  const nth = Math.max(0, names.indexOf(part));
  const PORT = ports + nth;
  const [MAIN, PAGES] = [ports + 10 + nth * 2, ports + 11 + nth * 2];
  const FRIEND = names.length * 2; // its ports come after everyone's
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
  const until = async (fn, ms = 8000) => {
    const end = Date.now() + ms;
    for (;;) {
      const v = await fn().catch(() => false);
      if (v || Date.now() > end) return v;
      await sleep(120);
    }
  };

  // one browser's main process and pages
  function tools(MAIN, PAGES) {
    const main = (body) => evaluate(MAIN, `(async () => { ${MOD} const w = M.windows[0]; const tab = w && M.activeTab(w); ${body} })()`);
    const inPage = (url, body) => evaluate(PAGES, `(async () => { ${body} })()`, url);
    const ui = (body) => inPage('browser://ui/', body);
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
    const input = async (event) => {
      const c = await connect(await target(PAGES, 'browser://ui/'));
      await c.send('Input.dispatchMouseEvent', event);
      c.close();
    };
    // a real click in a page, in the frame that lies there
    async function click(match, x, y) {
      const c = await connect(await target(PAGES, match));
      for (const type of ['mouseMoved', 'mousePressed', 'mouseReleased']) (await c.send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: 1 }), await sleep(40));
      c.close();
    }
    // two fingers on the trackpad, or a wheel, with the pointer at this place: [[right, down], …] in px as a page gets them
    async function wheel([x, y], moves, every = 16) {
      const c = await connect(await target(PAGES, 'browser://ui/'));
      await c.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'none', buttons: 0 });
      for (const [deltaX, deltaY] of moves) (await c.send('Input.dispatchMouseEvent', { type: 'mouseWheel', x, y, deltaX, deltaY }), await sleep(every));
      c.close();
    }
    const shot = async (name, match = 'browser://ui/') => {
      if (!process.env.SHOTS) return;
      const c = await connect(await target(PAGES, match));
      const { data } = await c.send('Page.captureScreenshot', {});
      c.close();
      fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
    };
    return { MAIN, PAGES, click, drag, inPage, input, main, open, shot, ui, wheel };
  }
  const mine = tools(MAIN, PAGES);
  const friend = tools(MAIN + FRIEND, PAGES + FRIEND);

  // A browser with a profile of its own, thrown away afterwards
  function begin(name, { MAIN, PAGES, main }) {
    const profile = fs.mkdtempSync(path.join(os.tmpdir(), `operecs-${name}-`));
    if (!fresh.includes(name)) fs.writeFileSync(path.join(profile, 'browser-data.json'), JSON.stringify({ welcomed: true, lastVersion: require('../package.json').version, cleanExit: true, ...data, settings: { memorySaverMinutes: 20, confirmClose: false, autoplay: 'allow', startup: 'newtab', hints: false, ...settings } }));
    const app = spawn(require('electron'), [`--inspect=${MAIN}`, '.', `--remote-debugging-port=${PAGES}`, ...(process.platform === 'darwin' ? ['--use-mock-keychain'] : []), ...args], { cwd: ROOT, env: { ...process.env, OPERECS_TEST_BACKGROUND: '1', BROWSER_PROFILE_DIR: profile, ...env }, stdio: process.env.VERBOSE ? 'inherit' : 'ignore' });
    process.on('exit', () => app.kill('SIGKILL')); // however this ends: one left behind would answer the next run
    const ready = async () => {
      const began = Date.now();
      // (nothing of the app's own is asked for before it has started: that would load its files out of order)
      await until(() => evaluate(MAIN, "!!process.mainModule && process.mainModule.require('electron').app.isReady()"), 30000);
      const up = await until(() => main('return !!w && !w.chromeView.webContents.isLoading()'), 30000);
      if (!up) throw new Error(`no window after ${Math.round((Date.now() - began) / 1000)} s: ${await main("return JSON.stringify({ ready: E.app.isReady(), windows: M.windows.length, all: E.BaseWindow.getAllWindows().length, loading: w && w.chromeView.webContents.isLoading() })").catch((err) => err.message)}`);
      // the window has to be painting for drags and pictures, but needn't be seen (main.js, TEST_BACKGROUND)
      await main('w.win.showInactive(); await sleep(900); return 1');
    };
    return { app, profile, ready };
  }

  async function run(name, checks) {
    setTimeout(() => {
      console.log('  FAIL the test run took more than 2 minutes');
      process.exit(1);
    }, 2 * 60000).unref();
    if (site) await new Promise((r) => site.listen(PORT, r));
    const browsers = [];
    if (process.platform === 'darwin') spawn('caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' }); // a Mac that falls asleep halfway looks like a hang
    try {
      for (const { MAIN: port } of friends.includes(name) ? [mine, friend] : [mine]) {
        if (await fetch(`http://127.0.0.1:${port}/json`).then(() => true, () => false)) throw new Error(`a browser from another run still answers on port ${port}`);
      }
      browsers.push(begin(name, mine));
      if (friends.includes(name)) browsers.push(begin(`${name}-friend`, friend));
      for (const b of browsers) await b.ready();
      await checks();
    } catch (err) {
      check(`${name} stopped: ${err.message}`, false);
      if (process.env.STACK) console.log(err.stack);
    } finally {
      for (const b of browsers) b.app.kill('SIGTERM');
      await sleep(1200);
      for (const b of browsers) b.app.kill('SIGKILL');
      if (site) {
        site.close();
        site.closeAllConnections();
      }
      for (const b of browsers) fs.rmSync(b.profile, { recursive: true, force: true, maxRetries: 5 });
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
  return { ...mine, PORT, at, connect, evaluate, friend, start, target, until };
}

module.exports = { ROOT, check, harness, realMouse, same, sleep };
