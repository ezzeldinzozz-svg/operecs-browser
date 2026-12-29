'use strict';

// The window itself: bars and layouts, hiding them, the site's color, peeking at links, tidy and
// snoozed tabs, accounts, in a
// throwaway profile against a local site. Run after `npm run build`:
//   node scripts/window-test.js   (SHOTS=<folder> saves pictures)

const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 8794;
const [MAIN, PAGES] = [9276, 9277];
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
  res.end(page(req.url));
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
  console.log('  FAIL the test run took more than 4 minutes');
  process.exit(1);
}, 4 * 60000).unref();

(async () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'operecs-window-'));
  fs.writeFileSync(path.join(profile, 'browser-data.json'), JSON.stringify({ welcomed: true, lastVersion: require('../package.json').version, cleanExit: true, settings: { memorySaverMinutes: 30, confirmClose: false, autoplay: 'allow', startup: 'newtab' } }));
  await new Promise((r) => site.listen(PORT, r));
  const extra = process.platform === 'linux' ? ['--password-store=basic'] : process.platform === 'darwin' ? ['--use-mock-keychain'] : [];
  const app = spawn(require('electron'), [`--inspect=${MAIN}`, '.', `--remote-debugging-port=${PAGES}`, ...extra], { cwd: ROOT, env: { ...process.env, OPERECS_TEST_BACKGROUND: '1', BROWSER_PROFILE_DIR: profile }, stdio: process.env.VERBOSE ? 'inherit' : 'ignore' });
  process.on('exit', () => app.kill('SIGKILL')); // also when the time is up: one left behind would answer the next run
  try {
    await until(() => evaluate(MAIN, "(() => { const E = process.mainModule.require('electron'); return E.app.isReady() && E.BaseWindow.getAllWindows().length > 0 })()"), 30000);
    await sleep(2500);

    console.log('The window: bars, hiding them, the site’s color');
    // where things end up, not how they get there: with the display asleep no frames are drawn and transitions never end
    await inPage('browser://ui/', "const s = new CSSStyleSheet(); s.replaceSync('*{transition:none!important}'); document.adoptedStyleSheets = [s]; return 1");
    // the page starts right where the bars end, in every layout: sizes live in main.js and in ui/style.css
    for (const [name, set] of Object.entries({
      normal: {}, compact: { compactMode: true, compactToolbar: true }, 'compact toolbar': { compactToolbar: true },
      vertical: { verticalTabs: true }, 'vertical, compact': { verticalTabs: true, compactMode: true, compactToolbar: true },
      'vertical, icons': { verticalTabs: true, verticalTabsCollapsed: true }, 'vertical, icons, compact': { verticalTabs: true, verticalTabsCollapsed: true, compactMode: true, compactToolbar: true },
    })) {
      const all = { compactMode: false, compactToolbar: false, verticalTabs: false, verticalTabsCollapsed: false, showBookmarksBar: false, ...set };
      const page = JSON.parse(await main(`Object.assign(M.store.data.settings, ${JSON.stringify(all)}); req('./lib/settings').apply('verticalTabs'); const b = tab.view.getBounds(); return JSON.stringify([b.x, b.y])`));
      const fit = async () => JSON.parse(await inPage('browser://ui/', "const t = document.getElementById('toolbar').getBoundingClientRect(); const s = document.getElementById('tabstrip').getBoundingClientRect(); return JSON.stringify([document.body.classList.contains('vertical') ? s.right + (document.body.classList.contains('collapsed') ? 0 : 8) : 8, t.bottom])"));
      await until(async () => String(await fit()) === String(page), 1500);
      check(`the page meets the bars: ${name}`, String(await fit()) === String(page), `bars ${await fit()} page ${page}`);
    }
    const room = await inPage('browser://ui/', "const o = document.getElementById('omnibox').getBoundingClientRect(); const all = [...document.querySelectorAll('#toolbar button, #omnibox')].filter((x) => x.offsetWidth).map((x) => x.getBoundingClientRect()); const before = Math.max(...all.filter((r) => r.right <= o.left).map((r) => r.right)); return o.left - before");
    check('vertical tabs leave room to drag the window by', room >= 24, room);
    await main("Object.assign(M.store.data.settings, { compactMode: false, compactToolbar: false, verticalTabs: false, verticalTabsCollapsed: false }); req('./lib/settings').apply('verticalTabs'); return 1");
    const top = await main('return tab.view.getBounds().y');
    await main("M.toggleBare(w); return 1");
    await sleep(400);
    check('hiding the bars gives their room to the page', (await main('return tab.view.getBounds().y')) <= (process.platform === 'win32' ? 32 : 8) && top > 60, top);
    const barsTop = "document.getElementById('toolbar').getBoundingClientRect().bottom";
    check('and they’re out of sight', (await inPage('browser://ui/', `return ${barsTop}`)) <= 0);
    // On Windows the computer's own pointer may rest over the window (on the Mac it passes through), and is
    // told to the page as the bars come: it's away from the edge, so they'd go again. Only ours counts here.
    await inPage('browser://ui/', "window.resting = []; window.onlyOurs = (e) => { if (e.isTrusted) { resting.push(e.type + ' ' + e.clientX + ',' + e.clientY); e.stopImmediatePropagation(); } }; for (const n of ['mousemove', 'mouseleave']) window.addEventListener(n, onlyOurs, true); return 1");
    await inPage('browser://ui/', "for (const clientY of [200, 3]) document.dispatchEvent(new MouseEvent('mousemove', { clientX: 300, clientY, bubbles: true })); return 1");
    check('touching the edge brings them back, over the page', !!(await until(async () => (await inPage('browser://ui/', `return ${barsTop}`)) > 60 && (await main('return w.overlay')) === true, 4000)), `${await inPage('browser://ui/', `return ${barsTop} + ' ' + document.body.className + ' (resting pointer: ' + (resting.join(' ') || 'none') + ')'`)} ${await main('return w.overlay')}`);
    await inPage('browser://ui/', "document.dispatchEvent(new MouseEvent('mousemove', { clientX: 300, clientY: 400, bubbles: true })); return 1");
    check('and moving away hides them again', !!(await until(async () => (await inPage('browser://ui/', `return ${barsTop}`)) <= 0 && (await main('return w.overlay')) === false, 4000)), await inPage('browser://ui/', `return ${barsTop} + ' ' + document.body.className + ' focus:' + (document.activeElement.id || document.activeElement.tagName) + ' out:' + POPUPS.concat('tabpreview', 'side-drop').filter((id) => !$(id).hidden).join() + ' overlay:' + overlayOpen + ' pointer:' + resting.join(' ')`));
    // the pointer comes back into the window while they slide away (its "mouseenter" used to leave an unseen sheet over the page)
    await inPage('browser://ui/', "for (const clientY of [200, 3, 400]) document.dispatchEvent(new MouseEvent('mousemove', { clientX: 300, clientY, bubbles: true })); document.dispatchEvent(new MouseEvent('mouseenter')); return 1");
    check('…and the page can be clicked again, whatever the pointer does then', !!(await until(async () => (await main('return w.overlay')) === false && (await inPage('browser://ui/', 'return !overlayOpen')), 3000)));
    await inPage('browser://ui/', "for (const n of ['mousemove', 'mouseleave']) window.removeEventListener(n, onlyOurs, true); return 1");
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
    await main("tab.themeColor = '#ff0000'; M.store.data.settings.tintBar = false; req('./lib/settings').apply('tintBar'); return 1");
    await sleep(200);
    check('and not when it’s turned off', (await frame()) === plain);
    await main("tab.themeColor = ''; M.store.data.settings.tintBar = true; M.store.data.settings.showBookmarksBar = true; req('./lib/settings').apply('tintBar'); return 1");

    console.log('Peek, tidy tabs, snooze');
    const base = await open(at('peek'));
    await main(`M.selectTab(w, ${base}); return 1`);
    const tabsBefore = await main('return w.tabs.length');
    const P = "const peek = req('./lib/peek'); const p = [...peek.peeks.values()][0];";
    await main(`${P} peek.open(tab, '${at('peek2', '/x')}'); return 1`);
    await until(() => main(`${P} return !!p && p.wc.getURL().includes('peek2') && !p.wc.isLoading()`));
    check('a peek opens over the page, not as a tab', (await main(`${P} return p.wc.getURL()`)) === at('peek2', '/x') && (await main('return w.tabs.length')) === tabsBefore);
    check('its header says which site it is', await until(async () => (await inPage('browser://ui/peek.html', "return document.getElementById('host').textContent")) === 'peek2.localhost', 4000));
    check('the page in it can’t use the browser’s own buttons', (await main(`${P} return p.wc.executeJavaScript('typeof window.browserAPI')`)) === 'undefined');
    await main(`${P} p.wc.executeJavaScript("location.href = 'browser://settings/'").catch(() => {}); return 1`);
    await sleep(300);
    check('nor open its settings', (await main(`${P} return p.wc.getURL()`)) === at('peek2', '/x'));
    await inPage('browser://ui/peek.html', "setTimeout(() => document.getElementById('keep').click(), 50); return 1"); // (the click closes this page)
    await until(() => main(`${P} return !p && M.activeTab(w).wc.getURL().includes('peek2')`));
    check('“Open as Tab” keeps it', (await main(`${P} return !p && M.activeTab(w).wc.getURL()`)) === at('peek2', '/x') && (await main('return w.tabs.length')) === tabsBefore + 1);
    await main(`${P} peek.open(tab, '${at('peek2', '/y')}'); return 1`);
    await sleep(500);
    await main(`${P} p.wc.emit('before-input-event', { preventDefault() {} }, { type: 'keyDown', key: 'Escape' }); return 1`);
    check('Esc closes it', !!(await until(() => main(`${P} return !p`), 4000)) && (await main('return w.tabs.length')) === tabsBefore + 1);
    await main("tab.wc.focus(); await tab.wc.executeJavaScript(\"document.body.innerHTML = '<a href=/shifted style=\\\"position:fixed;left:0;top:0;width:200px;height:200px\\\">x</a>'; 1\"); for (const type of ['mouseDown', 'mouseUp']) tab.wc.sendInputEvent({ type, x: 60, y: 60, button: 'left', clickCount: 1, modifiers: ['shift'] }); return 1");
    inFront('Shift-click on a link peeks at it', await until(() => main(`${P} return !!p && p.wc.getURL().endsWith('/shifted')`), 4000));
    await main(`${P} if (p) p.close(); return 1`);

    const T = "const tidy = req('./lib/tidy');";
    for (let i = 0; i < 3; i++) await main(`M.createTab(w, '${at('twice')}', { background: true }); return 1`);
    await until(() => main("return w.tabs.filter((t) => t.wc.getURL().includes('twice')).length === 3"));
    check('duplicates are found, one stays', (await main(`${T} return tidy.duplicates(w).length`)) === 2);
    await main(`${T} tidy.closeDuplicates(w); return 1`);
    check('and closed', await until(() => main("return w.tabs.filter((t) => t.wc.getURL().includes('twice')).length === 1"), 5000));
    await main("w.tabs.find((t) => t.wc.getURL().includes('twice')).lastShown = Date.now() - 4 * 86400000; return 1");
    check('only tabs left alone for days are old', (await main(`${T} return [tidy.old(w, 3).length, tidy.old(w, 7).length].join()`)) === '1,0');
    await main(`${T} await tidy.putAwayOld(w, 3); return 1`);
    check('putting them away takes them off the strip and keeps them', await until(() => main("return !w.tabs.some((t) => t.wc.getURL().includes('twice')) && M.store.data.tidy.length === 1 && !M.store.data.tidy[0].wake"), 5000));
    await main(`${T} tidy.bringBack(M.store.data.tidy[0].id); return 1`);
    check('one click brings one back', await until(() => main("return M.activeTab(w).wc.getURL().includes('twice') && M.store.data.tidy.length === 0"), 5000));
    await main(`${T} tidy.snooze(w, tab, Date.now() + 3600000); return 1`);
    check('a snoozed tab goes', await until(() => main("return !w.tabs.some((t) => t.wc.getURL().includes('twice')) && M.store.data.tidy[0].wake > Date.now()"), 5000));
    await main(`${T} tidy.wakeUp(); return 1`);
    check('stays away until its time', (await main('return M.store.data.tidy.length')) === 1);
    const here = await main('return w.activeId');
    await main(`${T} tidy.wakeUp(Date.now() + 3700000); return 1`);
    check('then comes back behind the page you’re on', (await until(() => main("return w.tabs.some((t) => t.wc.getURL().includes('twice'))"), 5000)) && (await main('return w.activeId')) === here && (await main('return M.store.data.tidy.length')) === 0);
    check('the times offered are all ahead', (await main(`${T} return [new Date(2026, 11, 21, 23, 50), new Date(2026, 11, 26, 8), new Date(2026, 11, 27, 12), new Date(2026, 11, 31, 16)].every((d) => tidy.snoozeTimes(d).every(([, t]) => t > d.getTime()))`)) === true);


    console.log('Accounts');
    const A = "const accounts = req('./lib/accounts');";
    const home = await open(at('mail'));
    await main(`M.selectTab(w, ${home}); await M.getTab(w, ${home}).wc.executeJavaScript("document.cookie = 'who=me; max-age=9999'; localStorage.who = 'me'; 1"); return 1`);
    await main(`${A} accounts.openIn(w, tab, accounts.add('Work').id); return 1`);
    await until(() => main("return !!tab.account && !tab.wc.isLoading() && tab.wc.getURL().includes('mail')"));
    const who = "tab.wc.executeJavaScript(\"document.cookie + '|' + (localStorage.who || '')\")";
    check('another account starts signed out', (await main(`return ${who}`)) === '|');
    await main("await tab.wc.executeJavaScript(\"document.cookie = 'who=work; max-age=9999'; localStorage.who = 'work'; 1\"); return 1");
    check('and leaves the usual sign-in alone', (await main(`const t = M.getTab(w, ${home}); return t.wc.executeJavaScript("document.cookie + '|' + localStorage.who")`)) === 'who=me|me');
    check('its tab carries the account’s color', (await inPage('browser://ui/', "const t = document.querySelector('.tab.active.account'); return !!t && t.style.getPropertyValue('--account-color')")).startsWith?.('#') === true);
    await main(`M.createTab(w, '${at('mail', '/next')}', { after: tab }); return 1`);
    await until(() => main("return tab.wc.getURL().endsWith('/next') && !tab.wc.isLoading()"));
    check('a link opened from it stays in the account', (await main(`return ${who}`)) === 'who=work|work');
    check('a page in it can’t reach the browser’s own buttons', (await main("return tab.wc.executeJavaScript('typeof window.browserAPI')")) === 'undefined');
    const workId = await main('return tab.id');
    await main(`M.selectTab(w, ${home}); req('./lib/memory').sleepTab(M.getTab(w, ${workId})); return 1`);
    await main(`M.selectTab(w, ${workId}); return 1`);
    await until(() => main("return !tab.pending && tab.wc.getURL().endsWith('/next') && !tab.wc.isLoading()"));
    check('sleeping and waking keeps it', (await main(`return ${who}`)) === 'who=work|work');
    check('so does the saved session', (await main("M.saveSession && M.saveSession(); return JSON.stringify(M.store.data.session).includes('\"account\":\"')")) === true);
    check('site data lists both', (await main("return JSON.stringify((await M.siteDataList(w)).find((s) => s.site.includes('localhost')))")).includes('"cookies":2') );
    await main(`${A} await accounts.remove(tab.account); return 1`);
    await sleep(500);
    check('deleting an account closes its tabs and signs it out', (await main(`${A} return !w.tabs.some((t) => t.account) && accounts.list().length === 0`)) === true);
    check('the usual sign-in is still there', (await main(`const t = M.getTab(w, ${home}); return t.wc.executeJavaScript("document.cookie + '|' + localStorage.who")`)) === 'who=me|me');
    const priv = await main(`${A} const a = accounts.add('X'); const p = M.createWindow({ private: true }); const t = M.createTab(p, '${at('mail')}', { account: a.id }); const got = t.account; p.win.destroy(); await accounts.remove(a.id); return String(got)`);
    check('private windows have none', priv === 'null', priv);

    console.log('Bookmarks bar, only when pointed at');
    await main("req('./bookmarks').add({ url: 'https://bm.example/', title: 'A bookmark', parentId: 'bar' }); M.store.data.settings.showBookmarksBar = true; M.store.data.settings.bookmarksBarHover = true; req('./lib/settings').apply('bookmarksBarHover'); return 1");
    const ui = (body) => inPage('browser://ui/', body);
    const point = (where, ms) => ui(`const r = ${where === 'page' ? 'null' : `document.getElementById('${where}').getBoundingClientRect()`}; bmPointer(r ? r.left + r.width / 2 : 300, r ? r.top + r.height / 2 : 700); await new Promise((r) => setTimeout(r, ${ms})); return document.body.classList.contains('bmbar-hovered')`);
    await until(() => ui("return !document.getElementById('bmbar').hidden && !!document.querySelector('#bmbar .bm')"));
    check('it’s away until pointed at', (await point('page', 300)) === false);
    check('pointing at the toolbar brings it', (await point('reload', 300)) === true);
    check('it’s big enough for its bookmarks, and no more', (await ui("const b = document.getElementById('bmbar').getBoundingClientRect(); return b.width > 60 && b.width < 400 && document.getElementById('bmbar-overflow').hidden")) === true);
    check('it stays while the pointer is on it', (await point('bmbar', 500)) === true);
    check('and goes when it leaves', (await point('page', 500)) === false);
    check('passing over the address field doesn’t bring it', (await point('omnibox', 250)) === false);
    await ui("document.getElementById('address').dispatchEvent(new Event('focus')); return 1");
    check('nor does typing an address with the pointer resting there', (await point('omnibox', 800)) === false && (await point('reload', 400)) === false);
    await ui("address.blur(); return 1"); // (its focus event selects the text, which really focuses it)
    await point('page', 50);
    check('after leaving once it works again', (await point('reload', 300)) === true);
    await ui("document.querySelector('#bmbar .bm').dispatchEvent(new MouseEvent('click', { shiftKey: false, metaKey: true })); return 1");
    check('opening one behind keeps it, for the next', (await point('bmbar', 300)) === true);
    await point('page', 300);
    await main("M.store.data.settings.bookmarksBarHover = false; req('./lib/settings').apply('bookmarksBarHover'); M.store.data.settings.showBookmarksBar = false; req('./lib/settings').apply('showBookmarksBar'); return 1");

    console.log('Typing in a new tab');
    await main(`req('./history-db').addVisit('https://lisbon.example/guide', 'Lisbon guide', Date.now()); M.createTab(w, 'browser://newtab/'); return 1`);
    const nt = (body) => inPage('browser://newtab', body);
    await until(() => nt("return document.readyState === 'complete' && !!document.getElementById('nt-box')"), 5000);
    const typeNt = (text) => nt(`const q = document.getElementById('q'); q.focus(); q.value = ${JSON.stringify(text)}; q.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste' })); await new Promise((r) => setTimeout(r, 400)); return document.getElementById('nt-box').hidden ? '' : document.getElementById('nt-box').innerText`);
    const seenGuide = await typeNt('lisb');
    check('the box suggests like the address bar', /lisb/.test(seenGuide) && /Lisbon guide/.test(seenGuide), seenGuide.replace(/\s+/g, ' ').slice(0, 90));
    check('it answers sums too', /20/.test(await typeNt('4*5')));
    await typeNt('lisb');
    await nt("const q = document.getElementById('q'); q.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', cancelable: true })); return 1");
    check('arrows choose', (await nt("return document.getElementById('q').value")) === 'https://lisbon.example/guide');
    await nt("document.getElementById('q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true })); return 1");
    check('Esc closes the list and keeps what was typed', (await nt("return document.getElementById('nt-box').hidden && document.getElementById('q').value")) === 'lisb');
    await nt(`const q = document.getElementById('q'); q.value = '${at('typed')}'; q.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true })); return 1`);
    check('Enter opens it', !!(await until(() => main(`return tab.wc.getURL() === '${at('typed')}'`), 5000)));
    await main("globalThis.asked = 0; const send = w.chromeView.webContents.send; w.chromeView.webContents.send = function (c, ...a) { if (c === 'focus-address') asked++; return send.call(this, c, ...a); }; M.createTab(w, 'browser://newtab/'); return 1");
    check('typing goes to the page’s box by default', (await main('return asked')) === 0);
    await main("M.store.data.settings.newtabTyping = 'address'; M.createTab(w, 'browser://newtab/'); return 1");
    check('or to the address bar, if that’s the setting', (await main('return asked')) === 1);
    await main("M.store.data.settings.newtabTyping = 'page'; return 1");
    await sleep(800); // the new tab has loaded: a page that loads clears the link's bubble

    console.log('The address of a hovered link');
    await main("M.showStatus(w, 'https://example.com/a/page'); return 1");
    const bubble = () => main('const b = w.statusView.getBounds(); return JSON.stringify([w.statusView.getVisible(), b.width, b.height])');
    check('it shows, as wide as its text', !!(await until(async () => { const [on, wide] = JSON.parse(await bubble()); return on && wide > 90 && wide < 260; }, 3000)), await bubble());
    await main("M.showStatus(w, 'https://example.com/' + 'long'.repeat(300)); return 1");
    check('a long one is cut to fit', !!(await until(async () => JSON.parse(await bubble())[1] > 300, 3000)) && JSON.parse(await bubble())[1] <= (await main('return Math.round(w.win.getContentSize()[0] * 0.6) + 2')), await bubble());
    await main("M.showStatus(w, 'https://example.com/late'); M.showStatus(w, ''); return 1");
    await sleep(400);
    check('and it’s gone when nothing is pointed at', JSON.parse(await bubble())[0] === false);

    console.log('Launcher'); // (more in box-test.js)
    const L = "const launcher = req('./lib/launcher');";
    await main(`${L} M.store.data.todo = []; M.createTab(w, '${at('needle')}', { background: true }); launcher.show(); return 1`);
    const lp = (body) => inPage('browser://ui/launcher.html', body);
    const typeIn = (t) => lp(`const q = document.getElementById('q'); q.value = ${JSON.stringify(t)}; q.dispatchEvent(new Event('input')); await new Promise((r) => setTimeout(r, 300)); return document.querySelector('.bx-in').innerText`);
    check('it opens with the tabs that are there', !!(await until(async () => /Go back to/i.test(await lp("return document.querySelector('.bx-in').innerText")), 6000)));
    check('it finds a tab', /needle/.test(await typeIn('needle')));
    check('and a command', /New Private Window/.test(await typeIn('private window')));
    const sentence = await typeIn('call Anna tomorrow at 3');
    check('a sentence with a time is a task first', /^call Anna\s+\w+, \w+ \d+, 3:00/.test(sentence.trim()), sentence.slice(0, 80));
    const tabsNow = await main('return w.tabs.length');
    await lp("document.getElementById('q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true })); return 1");
    check('Enter adds it, and opens nothing', !!(await until(() => main("return (M.store.data.todo[0] || {}).text === 'call Anna'"), 3000)) && (await main('return w.tabs.length')) === tabsNow);
    await typeIn('needle');
    await lp("document.querySelector('.bx-row[data-kind=tab]').click(); return 1");
    check('picking a tab shows it', !!(await until(() => main("return M.activeTab(w).wc.getURL().includes('needle')"), 3000)));
    check('private tabs are never listed', (await main(`${L} const p = M.createWindow({ private: true }); M.createTab(p, '${at('secret')}'); await new Promise((r) => setTimeout(r, 800)); const search = req('./lib/search'); const all = JSON.stringify([await search.find(search.NOBODY, ''), (await search.find(search.NOBODY, 'secr', { first: 'best' })).rows.filter((r) => r.kind !== 'go' && r.kind !== 'task')]); p.win.destroy(); return all.includes('secret')`)) === false);
    check('a website can’t use it', (await main("return tab.wc.executeJavaScript('typeof window.browserAPI')")) === 'undefined');

    console.log('Focus');
    const F = "const focus = req('./lib/focus');";
    check('addresses become sites', (await main(`${F} return [focus.cleanSite('https://www.YouTube.com/feed'), focus.cleanSite('news.example '), focus.cleanSite('nonsense')].join()`)) === 'youtube.com,news.example,');
    const busy = await open(at('busy'));
    await main(`${F} M.store.data.settings.focusSites = ['busy.localhost', 'far.localhost']; await focus.start(60); return 1`);
    const urlOf = (id) => main(`return M.getTab(w, ${id}).wc.getURL()`);
    check('an open page of a kept-away site closes', !!(await until(async () => /^browser:\/\/error.*desc=focus/.test(await urlOf(busy)), 6000)), await urlOf(busy));
    const far = await main(`return M.createTab(w, '${at('sub.far')}').id`);
    check('a new one doesn’t open, nor one under it', !!(await until(async () => /^browser:\/\/error.*desc=focus/.test(await urlOf(far)), 6000)));
    const elsewhere = await main(`return M.createTab(w, '${at('other')}').id`);
    check('other sites do', !!(await until(async () => (await urlOf(elsewhere)) === at('other'), 6000)));
    await main("M.createTab(w, 'browser://focus/'); return 1");
    const fp = (body) => inPage('browser://focus', body);
    check('its page counts down', !!(await until(() => fp("return /^(59:|1:00:0)/.test(document.getElementById('left').textContent)"), 5000)));
    await fp("await browserAPI.focusSites([]); return 1");
    check('sites can’t be taken off while it runs', (await main('return M.store.data.settings.focusSites.length')) === 2);
    await main(`${F} focus.end(true); return 1`);
    check('afterwards they open again where they were', !!(await until(async () => (await urlOf(busy)) === at('busy'), 6000)), await urlOf(busy));
    await main(`M.selectTab(w, ${elsewhere}); return 1`);
    await main(`${F} focus.count(Date.now(), 0, w); return 1`);
    check('time isn’t counted unless asked for', (await main('return JSON.stringify(M.store.data.siteTime || {})')) === '{}');
    await main(`${F} M.store.data.settings.siteTime = true; for (let i = 0; i < 6; i++) focus.count(Date.now(), 0, w); focus.count(Date.now(), 999, w); focus.count(Date.now() - 40 * 86400000, 0, w); focus.count(Date.now(), 0, w); return 1`);
    check('then it is, but not while you’re away, and old days go', (await main(`${F} return JSON.stringify(focus.times(7)) + Object.keys(M.store.data.siteTime).length`)) === '[{"site":"other.localhost","seconds":70}]1', await main('return JSON.stringify(M.store.data.siteTime)'));
    await main('M.store.data.settings.siteTime = false; return 1');

    console.log('Recording');
    await main("M.store.data.settings.downloadDir = E.app.getPath('userData'); return 1"); // not the real Downloads folder
    const film = await open(at('film'));
    await main(`M.selectTab(w, ${film}); const t = M.getTab(w, ${film}); await t.wc.executeJavaScript("setInterval(() => { document.body.style.background = document.body.style.background === 'red' ? 'blue' : 'red'; }, 100); 1"); return 1`);
    const R = "const rec = req('./lib/recorder');";
    check('the toolbar can’t film anything it wasn’t told to', (await inPage('browser://ui/', "return navigator.mediaDevices.getDisplayMedia({ video: true }).then(() => 'filmed', (e) => e.name)")) !== 'filmed');
    const began = await main(`${R} return rec.start(w, { x: 20, y: 10, width: 301, height: 201 })`);
    check('recording an area starts', began === true && (await inPage('browser://ui/', "return !document.getElementById('record').hidden")) === true);
    check('the film goes to disk while it’s made', !!(await until(() => main('return w.recording.bytes > 1000'), 8000)));
    await inPage('browser://ui/', "document.getElementById('record').click(); return 1");
    const filmFile = await until(() => main("const d = M.store.data.downloads[0]; return !w.recording && d && /Recording-/.test(d.filename) ? d.path : ''"), 8000);
    const size = filmFile ? await main(`return req('fs').statSync(${JSON.stringify(filmFile)}).size`) : 0;
    check('a click stops it and the film is in Downloads', size > 1000, `${filmFile} ${size}`);
    // played back in a page: does it open, and is it the area's shape?
    const shape = filmFile && await main(`const b = req('fs').readFileSync(${JSON.stringify(filmFile)}).toString('base64'); return M.getTab(w, ${film}).wc.executeJavaScript("new Promise((r) => { const v = document.createElement('video'); v.onloadedmetadata = () => r(v.videoWidth + 'x' + v.videoHeight); v.onerror = () => r('error ' + v.error.message); v.src = URL.createObjectURL(new Blob([Uint8Array.from(atob('" + b + "'), (c) => c.charCodeAt(0))])); setTimeout(() => r('no answer'), 5000); })")`);
    const [fw, fh] = String(shape).split('x').map(Number);
    check('the film plays and has the area’s shape', fw > 0 && Math.abs(fw / fh - 301 / 201) < 0.03, shape);
    const still = await open(at('still'));
    await main(`${R} M.selectTab(w, ${still}); await new Promise((r) => setTimeout(r, 400)); await rec.start(w); await new Promise((r) => setTimeout(r, 2500)); rec.stop(w); return 1`);
    await until(() => main('return !w.recording'), 5000);
    const quietFilm = await main("const d = M.store.data.downloads; return d.filter((x) => /Recording-/.test(x.filename)).length + ' ' + d[0].total");
    check('a page where nothing moves can be filmed too', /^2 [1-9]\d{2,}$/.test(quietFilm), quietFilm);
    const other = await main(`${R} const o = M.createWindow({}); const t = M.createTab(o, '${at('film')}'); await new Promise((r) => t.wc.once('did-stop-loading', r)); await t.wc.executeJavaScript("setInterval(() => { document.body.style.background = document.body.style.background === 'red' ? 'blue' : 'red'; }, 100); 1"); const on = await rec.start(o); for (let i = 0; i < 80 && !o.recording.bytes; i++) await new Promise((r) => setTimeout(r, 100)); const had = o.recording ? o.recording.bytes : -1; const n = M.store.data.downloads.length; o.win.destroy(); await new Promise((r) => setTimeout(r, 500)); return (M.store.data.downloads.length - n) + ' ' + String(o.recording) + ' ' + (on && had > 0 ? 'filmed' : on + ' ' + had)`);
    check('closing the window keeps what was filmed', other === '1 null filmed', other);
    check('no half-made file is left', (await main("return req('fs').readdirSync(E.app.getPath('userData')).some((f) => f.endsWith('.part'))")) === false);
    check('afterwards the toolbar can’t film again by itself', (await inPage('browser://ui/', "return navigator.mediaDevices.getDisplayMedia({ video: true }).then(() => 'filmed', (e) => e.name)")) !== 'filmed');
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
  console.log(failures ? `\n${failures} check(s) failed.` : '\nAll window checks passed.');
  process.exit(failures ? 1 : 0);
})();
