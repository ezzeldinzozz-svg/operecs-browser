'use strict';

// Sleeping tabs, hidden elements, the protection slider, floating video and workspaces, in a
// throwaway profile against a local site. Run after `npm run build`:
//   node scripts/browsing-test.js   (SHOTS=<folder> saves pictures)

const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 8793;
const [MAIN, PAGES] = [9271, 9272];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
// Typing and clicking only reach a window in front, and test windows stay behind the person working
// on this computer (OPERECS_TEST_BACKGROUND): on a local run those checks may be skipped; CI runs them.
const inFront = (name, ok, detail) => (ok || process.env.CI ? check(name, ok, detail) : console.log(`  skip ${name} (needs the window in front; checked on CI)`));
const check = (name, ok, detail) => {
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail !== undefined && detail !== '' ? ` — ${detail}` : ''}`);
};

const referrers = {};
const page = (url) => `<!doctype html><title>Page ${url}</title><meta name="referrer" content="unsafe-url">
  <style>body{margin:0;font:16px sans-serif} .promo-box{height:120px;background:#fc9} main p{margin:20px}</style>
  <div class="promo-box"><b id="inner">Subscribe now</b></div><main>${[...Array(120)].map((_, i) => `<p>Row ${i}</p>`).join('')}</main>
  <form><input id="name" type="text"></form>
  <script>window.ballast = [...Array(200000)].map((_, i) => ({ i, s: 'x' + i }));</script>`;
// A video with sound, made in the page: a canvas and a (very quiet) tone recorded for 2 seconds
const VIDEO = `<!doctype html><title>Video</title><style>body{margin:0}</style><video id="v" width="640" height="360" loop></video><script>
  (async () => {
    const c = Object.assign(document.createElement('canvas'), { width: 640, height: 360 }); const x = c.getContext('2d');
    const t = setInterval(() => { x.fillStyle = 'hsl(' + (Date.now() / 10 % 360) + ' 70% 50%)'; x.fillRect(0, 0, 640, 360); }, 40);
    const a = new AudioContext(); const o = a.createOscillator(); const g = a.createGain(); g.gain.value = .002; const d = a.createMediaStreamDestination(); o.connect(g).connect(d); o.start();
    const r = new MediaRecorder(new MediaStream([...c.captureStream(25).getTracks(), ...d.stream.getTracks()]), { mimeType: 'video/webm' });
    const parts = []; r.ondataavailable = (e) => parts.push(e.data);
    r.onstop = () => { clearInterval(t); v.src = URL.createObjectURL(new Blob(parts, { type: 'video/webm' })); v.oncanplay = () => { document.title = 'Ready'; }; };
    r.start(); setTimeout(() => r.stop(), 2000);
  })();
</script>`;
const site = http.createServer((req, res) => {
  referrers[`${req.headers.host}${req.url}`] = req.headers.referer || '';
  if (req.url === '/slow.bin') {
    // 2 MB, a little at a time, so the download is running long enough to have a speed
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="slow.bin"', 'content-length': 2 * 1048576 });
    let sent = 0;
    const t = setInterval(() => {
      if (res.destroyed || sent >= 2 * 1048576) return clearInterval(t), res.end();
      res.write(Buffer.alloc(65536));
      sent += 65536;
    }, 100);
    return;
  }
  res.writeHead(200, { 'content-type': 'text/html' });
  res.end(req.url === '/video' ? VIDEO : page(req.url));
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
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'operecs-browsing-'));
  fs.writeFileSync(path.join(profile, 'browser-data.json'), JSON.stringify({ welcomed: true, lastVersion: require('../package.json').version, cleanExit: true, settings: { memorySaverMinutes: 30, confirmClose: false, autoplay: 'allow', startup: 'newtab' } }));
  await new Promise((r) => site.listen(PORT, r));
  const extra = process.platform === 'linux' ? ['--password-store=basic'] : process.platform === 'darwin' ? ['--use-mock-keychain'] : [];
  const app = spawn(require('electron'), [`--inspect=${MAIN}`, '.', `--remote-debugging-port=${PAGES}`, ...extra], { cwd: ROOT, env: { ...process.env, OPERECS_TEST_BACKGROUND: '1', BROWSER_PROFILE_DIR: profile }, stdio: process.env.VERBOSE ? 'inherit' : 'ignore' });
  try {
    await until(() => evaluate(MAIN, "(() => { const E = process.mainModule.require('electron'); return E.app.isReady() && E.BaseWindow.getAllWindows().length > 0 })()"), 30000);
    await sleep(2500);

    console.log('Sleeping tabs');
    check('the old 30-minute default becomes 15', (await main('return M.store.data.settings.memorySaverMinutes')) === 15);
    const a = await open(at('a', '/long'));
    await inPage(at('a'), 'scrollTo(0, 2000); return 1');
    await sleep(3000); // Chromium records the scroll position a moment later
    const b = await open(at('b', '/writing'));
    await inPage(at('b'), "document.getElementById('name').focus(); return 1");
    await main("tab.wc.focus(); for (const c of 'hello') { tab.wc.sendInputEvent({ type: 'keyDown', keyCode: c }); tab.wc.sendInputEvent({ type: 'char', keyCode: c }); tab.wc.sendInputEvent({ type: 'keyUp', keyCode: c }); } return 1");
    await until(() => inPage(at('b'), "return document.getElementById('name').value === 'hello'"), 3000);
    const c = await open(at('c', '/shop'));
    inFront('a page with something typed is noticed', (await main(`return req('./lib/memory').typedIn(M.getTab(w, ${b}))`)) === true);
    check('…and one without isn’t', (await main(`return req('./lib/memory').typedIn(M.getTab(w, ${a}))`)) === false);
    const plan = (opts) => main(`const now = Date.now(); for (const t of w.tabs) t.lastShown = now - 6 * 60000; M.getTab(w, ${a}).lastShown = now - 7 * 60000; return req('./lib/memory').tabsToSleep({ now, ...${JSON.stringify(opts)} }).map((t) => t.id)`);
    check('nothing sleeps early with memory to spare', (await plan({})).length === 0);
    check('more tabs than fit: the longest unused sleeps', JSON.stringify(await plan({ keep: 1 })) === JSON.stringify([a]), JSON.stringify(await plan({ keep: 1 })));
    check('memory is short: all idle ones do, never the one in front', JSON.stringify(await plan({ short: true })) === JSON.stringify([a, b]), JSON.stringify(await plan({ short: true })));
    const pid = await main(`const t = M.getTab(w, ${a}); const pid = t.wc.getOSProcessId(); req('./lib/memory').sleepTab(t); return pid`);
    const gone = await until(() => main(`return !E.app.getAppMetrics().some((m) => m.pid === ${pid})`));
    check('a sleeping tab’s process is gone', gone === true);
    check('it still shows its title and address', (await main(`M.sendTabs(w); const t = M.getTab(w, ${a}); return t.pending.entries[t.pending.index].title + ' ' + t.pending.entries[t.pending.index].url`)) === `Page /long ${at('a', '/long')}`);
    check('what Chromium keeps about the page isn’t written to disk', (await main(`return JSON.stringify(M.tabHistory(M.getTab(w, ${a})))`)).includes('pageState') === false);
    await main(`M.selectTab(w, ${a}); return 1`);
    const back = await until(() => inPage(at('a'), "return document.title === 'Page /long' && scrollY > 1500"));
    check('opening it brings it back where it was scrolled', back === true, await inPage(at('a'), 'return scrollY').catch((e) => e.message));

    const front = await main(`M.createTab(w, '${at('bg')}', { background: true }); await new Promise((r) => setTimeout(r, 1500)); return w.activeId`);
    check('a tab opened in the background stays there', front === a);
    await main("M.closeTab(w, w.tabs.at(-1).id); return 1");

    console.log('Hide for good');
    await main(`M.selectTab(w, ${c}); tab.wc.focus(); return 1`);
    await sleep(400);
    await main("req('./lib/hide').startPicker(w); return 1");
    await sleep(400);
    const click = (x, y) => main(`for (const type of ['mouseMove', 'mouseDown', 'mouseUp']) tab.wc.sendInputEvent({ type, x: ${x}, y: ${y}, button: 'left', clickCount: 1 }); return 1`);
    await main("tab.wc.sendInputEvent({ type: 'mouseMove', x: 300, y: 60 }); return 1");
    await sleep(300);
    await shot('hide-picker', at('c'));
    await click(300, 60);
    const height = (host) => inPage(at(host), "return document.querySelector('.promo-box').offsetHeight");
    const hid = (await until(async () => (await height('c')) === 0, process.env.CI ? 10000 : 3000)) === true;
    inFront('clicking hides it', hid);
    // (skipped locally: the rule the click would have made, so the checks after it still run)
    if (!hid && !process.env.CI) await main("M.store.data.settings.hiddenElements = { 'c.localhost': [{ s: 'div.promo-box' }] }; req('./lib/hide').refresh('c.localhost'); return 1");
    await shot('hide-done', at('c'));
    check('it’s remembered for the site', (await main('return JSON.stringify(M.store.data.settings.hiddenElements)')) === '{"c.localhost":[{"s":"div.promo-box"}]}', await main('return JSON.stringify(M.store.data.settings.hiddenElements)'));
    await main("tab.wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); tab.wc.reload(); return 1");
    await sleep(1500);
    check('still hidden after a reload', (await height('c')) === 0);
    check('other sites keep theirs', (await height('a')) === 120);
    check('the page can’t be tricked into hiding by its own clicks', (await (async () => {
      await main("req('./lib/hide').startPicker(w); return 1");
      await sleep(300);
      await inPage(at('c'), "for (const el of document.querySelectorAll('div, main')) el.click(); return 1");
      await sleep(300);
      const n = await main("return M.store.data.settings.hiddenElements['c.localhost'].length");
      await main("tab.wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); return 1");
      return n;
    })()) === 1);
    check('bad rules are refused', (await main("const ok = req('./lib/hide').validHidden; return [ok({ x: [{ s: 'a{} body' }] }), ok({ x: [{ s: 'p' }] })].join()")) === 'false,true');
    await main("req('./lib/hide').clearSite(w, 'c.localhost'); return 1");
    check('"Show everything again" brings it back', (await until(async () => (await height('c')) === 120)) === true);

    console.log('Protection');
    const level = () => main("return req('./lib/protection').level()");
    check('a new profile is on Standard', (await level()) === 'standard');
    await inPage(at('c'), `location.href = '${at('d', '/from-c?x=1')}'; return 1`).catch(() => {});
    await sleep(1500);
    check('Standard leaves referrers to the site', referrers[`d.localhost:${PORT}/from-c?x=1`] === at('c', '/shop'), referrers[`d.localhost:${PORT}/from-c?x=1`]);
    await main("req('./lib/protection').setLevel('strict'); return 1");
    check('Strict turns its switches on', (await level()) === 'strict' && (await main("return M.activeTab(w).wc.getWebRTCIPHandlingPolicy()")) === 'default_public_interface_only');
    await inPage(at('d'), `location.href = '${at('e', '/two')}'; return 1`).catch(() => {});
    await sleep(1500);
    check('Strict: another site learns the site, not the page', referrers[`e.localhost:${PORT}/two`] === `${at('d')}`, referrers[`e.localhost:${PORT}/two`]);
    const errors = await main("const t = M.createTab(w, 'browser://settings/#privacy'); const out = []; t.wc.on('console-message', (e) => e.level === 'error' && out.push(`${e.message} (line ${e.lineNumber})`)); await new Promise((r) => setTimeout(r, 2000)); return out.join(' | ')");
    check('Settings opens without errors', errors === '', errors);
    await until(() => inPage('browser://settings', "return document.getElementById('protection').value === '2'"), 5000);
    check('Settings shows the slider on Strict', (await inPage('browser://settings', "return document.getElementById('protection').value")) === '2');
    await shot('protection', 'browser://settings');
    await inPage('browser://settings', "document.getElementById('gpc').click(); return 1");
    await sleep(500);
    check('changing one switch makes it Custom', (await level()) === 'custom' && (await inPage('browser://settings', "return document.getElementById('protection-note').textContent")).startsWith('Your own mix'));
    await inPage('browser://settings', "const p = document.getElementById('protection'); p.value = '0'; p.dispatchEvent(new Event('change')); return 1");
    await sleep(500);
    check('Off turns them off, not the safety warnings', (await level()) === 'off' && (await main('return M.store.data.settings.dangerWarnings && !M.store.data.settings.adblock')) === true);
    await main("req('./lib/protection').setLevel('standard'); return 1");

    console.log('Floating video');
    const v = await open(at('v', '/video'));
    await until(() => inPage(at('v'), "return document.title === 'Ready'"), 12000);
    await inPage(at('v'), "await document.getElementById('v').play(); return 1");
    const playing = await until(() => main(`return M.getTab(w, ${v}).media === 'playing'`));
    check('the test video plays', playing === true);
    const floats = () => inPage(at('v'), 'return !!document.pictureInPictureElement');
    await main(`M.selectTab(w, ${c}); return 1`);
    check('leaving the tab floats it', (await until(floats)) === true);
    check('its tab doesn’t go to sleep', (await main(`return req('./lib/memory').canSleep(M.getTab(w, ${v}))`)) === false);
    await main(`M.selectTab(w, ${v}); return 1`);
    check('coming back puts it back', (await until(async () => !(await floats()))) === true);
    check('…still playing', (await inPage(at('v'), "return !document.getElementById('v').paused")) === true);
    await inPage(at('v'), "document.getElementById('v').muted = true; return 1");
    await main(`M.selectTab(w, ${c}); return 1`);
    await sleep(1200);
    check('a silent video stays where it is', (await floats()) === false);
    await inPage(at('v'), "document.getElementById('v').muted = false; return 1");
    await main(`M.store.data.settings.floatVideo = false; M.selectTab(w, ${v}); M.selectTab(w, ${c}); return 1`);
    await sleep(1200);
    check('off in Settings: nothing floats', (await floats()) === false);
    await inPage(at('v'), "document.getElementById('v').pause(); return 1");

    console.log('Workspaces');
    const ui = (body) => inPage('browser://ui/', body);
    const swipe = (dx) => ui(`const s = document.getElementById('tabstrip'); for (let i = 0; i < 12; i++) s.dispatchEvent(new WheelEvent('wheel', { deltaX: ${dx}, deltaY: 1, bubbles: true })); return 1`);
    const where = () => main("return w.activeWorkspace + ' ' + M.visibleTabs(w).length");
    const before = await where();
    await swipe(15);
    await sleep(300);
    check('swiping moves one workspace over', (await where()) === 'Work 1', await where());
    check('its name shows for a moment', (await ui("const p = document.getElementById('spacepill'); return p.textContent + p.classList.contains('on')")) === 'Worktrue');
    await sleep(300);
    await shot('workspace', 'browser://ui/');
    await swipe(-15);
    await sleep(500);
    check('swiping back returns to the same tabs and tab', (await where()) === before && (await main('return tab.id')) === c, await where());
    check('a workspace only looked at stays empty', (await main("return w.tabs.filter((t) => t.workspace === 'Work').length")) === 0);
    await swipe(-15);
    await sleep(400);
    check('nothing before the first one', (await where()) === before);

    console.log('Microphone and accent color');
    const state = () => inPage(at('e'), "return (await navigator.permissions.query({ name: 'microphone' })).state");
    await main(`M.selectTab(w, ${c}); return 1`);
    check('undecided: the site is told it can ask', (await state()) === 'prompt', await state());
    // (a computer without a microphone, like the CI machines, refuses before asking)
    if (await inPage(at('e'), "return (await navigator.mediaDevices.enumerateDevices()).some((d) => d.kind === 'audioinput')")) {
      await inPage(at('e'), "navigator.mediaDevices.getUserMedia({ audio: true }).catch(() => {}); return 1");
      check('asking shows the question', (await until(() => main("return tab.prompts.length === 1 && tab.prompts[0].keys.join() === 'microphone'"))) === true);
      await main(`M.resolvePrompt(w, tab.prompts[0].id, 'block'); return 1`);
    } else {
      console.log('  (no microphone here: skipped asking)');
      await main("(M.store.data.permissions[M.originOf(tab.wc.getURL())] ||= {}).microphone = 'block'; return 1");
    }
    check('blocked by the user: the site is told so', (await state()) === 'denied', await state());
    await main("M.createTab(w, 'browser://newtab/'); return 1");
    await sleep(1000);
    await main("M.store.data.settings.accentColor = 'emerald'; M.applySettingEffects('accentColor', 'emerald'); return 1");
    await sleep(300);
    check('open pages follow the accent color', (await inPage('browser://newtab', 'return document.documentElement.dataset.accent')) === 'emerald');
    await main("M.createTab(w, 'browser://history/'); return 1");
    await sleep(1000);
    check('and new ones start with it', (await inPage('browser://history', 'return document.documentElement.dataset.accent')) === 'emerald');

    await main("M.store.data.settings.toolbarOrder = ['settings', 'downloads']; M.applySettingEffects('toolbarOrder'); return 1");
    await sleep(400);
    check('the toolbar follows the order chosen in Settings', (await inPage('browser://ui/', "const c = [...document.querySelectorAll('#toolcluster > button:not([hidden])')].sort((a, b) => getComputedStyle(a).order - getComputedStyle(b).order); return c[0].id + ' ' + c[1].id")) === 'settings-btn downloads');
    check('a made-up button can’t be saved in the order', (await main("return req('./lib/ipc').validSetting('toolbarOrder', ['settings', 'nope'])")) === false);

    console.log('The window: bars, hiding them, the site’s color');
    // the page starts right where the bars end, in every layout: sizes live in main.js and in ui/style.css
    for (const [name, set] of Object.entries({
      normal: {}, compact: { compactMode: true, compactToolbar: true }, 'compact toolbar': { compactToolbar: true },
      vertical: { verticalTabs: true }, 'vertical, compact': { verticalTabs: true, compactMode: true, compactToolbar: true },
      'vertical, icons': { verticalTabs: true, verticalTabsCollapsed: true }, 'vertical, icons, compact': { verticalTabs: true, verticalTabsCollapsed: true, compactMode: true, compactToolbar: true },
    })) {
      const all = { compactMode: false, compactToolbar: false, verticalTabs: false, verticalTabsCollapsed: false, showBookmarksBar: false, ...set };
      const page = JSON.parse(await main(`Object.assign(M.store.data.settings, ${JSON.stringify(all)}); M.applySettingEffects('verticalTabs'); const b = tab.view.getBounds(); return JSON.stringify([b.x, b.y])`));
      const fit = async () => JSON.parse(await inPage('browser://ui/', "const t = document.getElementById('toolbar').getBoundingClientRect(); const s = document.getElementById('tabstrip').getBoundingClientRect(); return JSON.stringify([document.body.classList.contains('vertical') ? s.right + 8 : 8, t.bottom])"));
      await until(async () => String(await fit()) === String(page), 1500);
      check(`the page meets the bars: ${name}`, String(await fit()) === String(page), `bars ${await fit()} page ${page}`);
    }
    const room = await inPage('browser://ui/', "const o = document.getElementById('omnibox').getBoundingClientRect(); const all = [...document.querySelectorAll('#toolbar button, #omnibox')].filter((x) => x.offsetWidth).map((x) => x.getBoundingClientRect()); const before = Math.max(...all.filter((r) => r.right <= o.left).map((r) => r.right)); return o.left - before");
    check('vertical tabs leave room to drag the window by', room >= 24, room);
    await main("Object.assign(M.store.data.settings, { compactMode: false, compactToolbar: false, verticalTabs: false, verticalTabsCollapsed: false }); M.applySettingEffects('verticalTabs'); return 1");
    const top = await main('return tab.view.getBounds().y');
    await main("M.toggleBare(w); return 1");
    await sleep(400);
    check('hiding the bars gives their room to the page', (await main('return tab.view.getBounds().y')) <= (process.platform === 'win32' ? 32 : 8) && top > 60, top);
    const barsTop = "document.getElementById('toolbar').getBoundingClientRect().bottom";
    check('and they’re out of sight', (await inPage('browser://ui/', `return ${barsTop}`)) <= 0);
    await inPage('browser://ui/', "document.dispatchEvent(new MouseEvent('mousemove', { clientX: 300, clientY: 3, bubbles: true })); return 1");
    await sleep(400);
    check('touching the edge brings them back, over the page', (await inPage('browser://ui/', `return ${barsTop}`)) > 60 && (await main('return w.overlay')) === true);
    await inPage('browser://ui/', "document.dispatchEvent(new MouseEvent('mousemove', { clientX: 300, clientY: 400, bubbles: true })); return 1");
    await sleep(600);
    check('and moving away hides them again', (await inPage('browser://ui/', `return ${barsTop}`)) <= 0 && (await main('return w.overlay')) === false);
    await main("M.toggleBare(w); return 1");
    await sleep(300);
    check('the same shortcut brings the bars back for good', (await main('return tab.view.getBounds().y')) === top && (await inPage('browser://ui/', `return ${barsTop}`)) === top);
    const frame = () => inPage('browser://ui/', "return document.body.style.getPropertyValue('--canvas')");
    const plain = await frame();
    await main("tab.themeColor = '#ff0000'; M.sendTabs(w); return 1");
    await until(async () => (await frame()) !== plain, 2000);
    const tinted = await frame();
    check('the frame takes a little of the site’s color', /^#[0-9a-f]{6}$/.test(tinted) && tinted !== plain, `${plain} ${tinted}`);
    await main("tab.themeColor = '#777777'; M.sendTabs(w); return 1");
    await sleep(200);
    check('but not a grey', (await frame()) === plain);
    await main("tab.themeColor = '#ff0000'; M.store.data.settings.tintBar = false; M.applySettingEffects('tintBar'); return 1");
    await sleep(200);
    check('and not when it’s turned off', (await frame()) === plain);
    await main("tab.themeColor = ''; M.store.data.settings.tintBar = true; M.store.data.settings.showBookmarksBar = true; M.applySettingEffects('tintBar'); return 1");

    console.log('Site settings and tab previews');
    const preview = await inPage('browser://ui/', `return JSON.stringify(await browserAPI.tabPreview(Number((document.querySelector('.tab:not(.active)') || document.querySelector('.tab')).dataset.id)))`);
    check('a tab preview has its memory use', /"memoryMB":\d+|"sleeping":true/.test(preview), preview.slice(0, 120));
    await main("M.store.data.settings.tabPreview = false; return 1");
    check('previews can be turned off', (await inPage('browser://ui/', `return JSON.stringify(await browserAPI.tabPreview(Number(document.querySelector('.tab').dataset.id)))`)) === 'null');
    await main("M.store.data.settings.tabPreview = true; M.store.data.permissions['https://e.localhost:${PORT}'] = { camera: 'allow' }; M.store.data.zoom['e.localhost'] = 2; return 1".replace('${PORT}', PORT));
    await main("M.createTab(w, 'browser://settings/#site=e.localhost'); return 1");
    await sleep(1500);
    const sd = () => inPage('browser://settings', "return document.getElementById('sd-body').innerText.replace(/\\s+/g, ' ')");
    check('a site’s own page lists its permissions and zoom', /Zoom: 144%/.test(await sd()) && (await inPage('browser://settings', "return [...document.querySelectorAll('#sd-body select')].some((x) => x.value === 'allow')")) === true, (await sd()).slice(0, 100));
    await inPage('browser://settings', "window.confirm = () => true; document.getElementById('sd-reset').click(); return 1");
    await sleep(1200);
    check('Reset site forgets them', (await main("return JSON.stringify([M.store.data.permissions['https://e.localhost:" + PORT + "'] || null, M.store.data.zoom['e.localhost'] || null])")) === '[null,null]');

    console.log('One sound at a time');
    const v1 = await open(at('one', '/video'));
    const v2 = await open(at('two', '/video'));
    for (const host of ['one', 'two']) await until(() => inPage(at(host), "return document.title === 'Ready'"), 12000);
    await inPage(at('one'), "document.getElementById('v').volume = 1; await document.getElementById('v').play(); return 1");
    await until(() => main(`return M.getTab(w, ${v1}).wc.isCurrentlyAudible()`), 6000);
    await inPage(at('two'), "document.getElementById('v').volume = 1; await document.getElementById('v').play(); return 1");
    const paused = await until(() => inPage(at('one'), "return document.getElementById('v').paused"), 6000);
    check('a second tab starting to play pauses the first', paused === true);
    check('…and keeps playing itself', (await inPage(at('two'), "return !document.getElementById('v').paused")) === true);
    await inPage(at('two'), "document.getElementById('v').pause(); return 1");
    await main(`M.closeTab(w, ${v1}); M.closeTab(w, ${v2}); return 1`);

    console.log('YouTube ads question');
    await open(at('yt'));
    await main("M.store.data.youtubeAdsAsked = false; M.activeTab(w).wc.emit('did-navigate', {}, 'https://www.youtube.com/'); return 1");
    await sleep(300);
    const q = await inPage('browser://ui/', "return document.getElementById('prompt').hidden ? '' : document.getElementById('prompt-text').textContent + ' | ' + document.getElementById('prompt-allow').textContent");
    check('the first YouTube visit asks about its video ads', /video ads.*\| Block ads$/.test(q), q.slice(0, 80));
    await main("M.resolvePrompt(w, M.activeTab(w).prompts[0].id, 'allow'); return 1");
    check('"Block ads" turns blocking on', (await main('return M.store.data.settings.youtubeAds')) === true);
    await main("M.store.data.settings.youtubeAds = false; const t = M.activeTab(w); t.wc.emit('did-navigate', {}, 'https://www.youtube.com/watch'); const n = t.prompts.length; M.closeTab(w, t.id); return n");
    check('…and it’s only asked once', (await main("return M.allTabs().some((t) => t.prompts.some((p) => p.kind === 'youtube-ads'))")) === false);

    console.log('Downloads');
    await main(`M.activeTab(w).wc.downloadURL('${at('d', '/slow.bin')}'); return 1`);
    const dl = await until(() => main("const d = M.visibleDownloads(w).find((x) => x.filename === 'slow.bin' && x.speed); return d ? JSON.stringify({ speed: d.speed, left: d.secondsLeft }) : ''"), 8000);
    check('a running download has a speed and time left', /"speed":\d+,"left":\d+/.test(dl || ''), dl);
    check('the speed isn’t saved with the download list', (await main("return JSON.stringify(M.store.data.downloads)")).includes('speed') === false);
    await main("for (const [, item] of M.liveDownloads) item.cancel(); return 1");

    console.log('Translate');
    // Google is replaced by a stand-in: no page text leaves the computer
    await main(`M.store.data.settings.translateConsent = true; M.selectTab(w, ${c});
      E.session.fromPartition('operecs-translate').fetch = async (u) => ({ ok: true, json: async () => [[[new URL(u).searchParams.get('q').replace(/Row/g, 'Ligne')]]] });
      M.toggleTranslatePage(w); return 1`);
    check('the page’s text is replaced', (await until(() => inPage(at('e'), "return document.querySelector('main p').textContent === 'Ligne 0'"), 4000)) === true);

    check('the toolbar shows its tabs without errors', Number(await ui("return document.querySelectorAll('.tab').length")) === Number((await where()).split(' ')[1]));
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
  console.log(failures ? `\n${failures} check(s) failed.` : '\nAll browsing checks passed.');
  process.exit(failures ? 1 : 0);
})();
