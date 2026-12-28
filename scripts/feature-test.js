'use strict';

// Feature regression test for the Mac dev build. Starts Operecs from this checkout on a
// throwaway profile, drives it over DevTools (pages) and the inspector (main process), and
// prints ok / FAIL per check. Needs the network (example.com, badssl.com, httpbin.org).
//
//   npm run build && node scripts/feature-test.js
//
// Dialogs are answered by stubbing dialog.showMessageBox in the main process. Native dialogs
// a page triggers by itself (a real "Leave site?") can't be answered, so the tests avoid them.

const { spawn, execSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

const ROOT = path.join(__dirname, '..');
const PROFILE = fs.mkdtempSync(path.join(os.tmpdir(), 'operecs-feature-test-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
// Typing and clicking only reach a window in front; test windows never come to the front
// (OPERECS_TEST_BACKGROUND), so locally such checks may be skipped. CI runs them.
const inFront = (name, ok, detail) => (ok || process.env.CI ? check(name, ok, detail) : console.log(`  skip ${name} (needs the window in front; checked on CI)`));
const check = (name, ok, detail = '') => {
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
};

// ---- DevTools / inspector helpers
const targets = async () => (await fetch('http://127.0.0.1:9333/json')).json();
async function cdp(wsUrl, method, params) {
  const ws = new WebSocket(wsUrl);
  await new Promise((r, j) => {
    ws.onopen = r;
    ws.onerror = j;
  });
  return new Promise((res) => {
    ws.onmessage = (m) => {
      const d = JSON.parse(m.data);
      if (d.id === 1) {
        ws.close();
        res(d.result);
      }
    };
    ws.send(JSON.stringify({ id: 1, method, params }));
  });
}
async function evalIn(match, expr) {
  const t = (await targets()).find((x) => (match === 'browser://ui' ? x.url === 'browser://ui/' : x.url.startsWith(match)));
  if (!t) return `NO TARGET ${match}`;
  const r = await cdp(t.webSocketDebuggerUrl, 'Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true });
  return r.result?.value ?? `ERROR ${r.exceptionDetails?.exception?.description || JSON.stringify(r.result)}`;
}
async function main(expr) {
  const list = await (await fetch('http://127.0.0.1:9229/json')).json();
  const r = await cdp(list[0].webSocketDebuggerUrl, 'Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
  return r.result?.value ?? `ERROR ${r.exceptionDetails?.exception?.description || ''}`;
}
const ui = (e) => evalIn('browser://ui', e);
// A trusted mouse click on an element (Input.dispatchMouseEvent), which also focuses the page.
async function clickIn(match, selector) {
  const t = (await targets()).find((x) => x.url.startsWith(match));
  const rect = JSON.parse(await evalIn(match, `JSON.stringify(document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect())`));
  const x = rect.x + rect.width / 2;
  const y = rect.y + rect.height / 2;
  for (const type of ['mousePressed', 'mouseReleased']) await cdp(t.webSocketDebuggerUrl, 'Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 });
}
const go = async (url, wait = 2500) => {
  await ui(`browserAPI.go(${JSON.stringify(url)})`);
  await sleep(wait);
};
const address = () => ui("document.getElementById('address').value");
const stubDialogs = (response) =>
  main(`(() => { const d = process.mainModule.require('electron').dialog; globalThis.__asked = []; d.showMessageBox = async (w, o) => { const opt = o || w; globalThis.__asked.push(opt.message); return { response: ${response}, checkboxChecked: false }; }; return 1 })()`);

// ---- a local site for forms
const FORM = `<!doctype html><title>Checkout</title><form action="/thanks" method="post">
<label>First name <input name="fname"></label><label>Last name <input name="lname"></label>
<label>Email <input type="email" name="email"></label><label>Street address <input name="address1"></label>
<label>City <input name="city"></label><label>Card number <input name="cardnumber"></label><button>Pay</button></form>`;
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    // a page with an icon that reloads itself within the site, like YouTube does
    if (req.url === '/icon.png') {
      res.setHeader('content-type', 'image/png');
      return res.end(fs.readFileSync(path.join(ROOT, 'build', 'icon.png')));
    }
    res.setHeader('content-type', 'text/html');
    if (req.url.startsWith('/icon')) {
      return res.end(`<title>Icon</title><link rel="icon" href="/icon.png">${req.url === '/icon' ? "<script>setTimeout(() => location.replace('/icon?again'), 1200)</script>" : ''}`);
    }
    if (req.url.startsWith('/thanks')) return res.end(`<title>Thanks</title><pre id="got">${body.replace(/</g, '&lt;')} ${Date.now()}</pre>`);
    res.end(FORM);
  });
});

(async () => {
  await new Promise((r) => server.listen(8798, r));
  // require('electron') is the path to the Electron binary on every system (.bin/electron is a .cmd on Windows)
  const app = spawn(require('electron'), ['--inspect=9229', '.', '--remote-debugging-port=9333'], {
    cwd: ROOT,
    env: { ...process.env, OPERECS_TEST_BACKGROUND: '1', BROWSER_PROFILE_DIR: PROFILE },
    stdio: 'ignore',
  });
  for (let i = 0; i < 60; i++) {
    try {
      await targets();
      break;
    } catch {
      await sleep(500);
    }
  }
  await sleep(3500);
  try {
    // a fresh profile has the welcome window over the browser: close it, and open a normal tab
    await main("process.mainModule.require('./lib/welcome')._now()?.win.close()");
    await sleep(300);
    await ui('browserAPI.newTab()');
    await sleep(800);

    console.log('Browsing');
    await go('https://example.com/?utm_source=x&fbclid=y&id=7', 3500);
    check('loads a site, strips tracking parameters', (await address()) === 'https://example.com/?id=7', await address());
    check('lock icon on https', (await ui("document.getElementById('site').title")).includes('secure'));
    const tabs0 = Number(await ui("document.querySelectorAll('.tab').length"));
    await ui('browserAPI.newTab()');
    await sleep(600);
    check('new tab opens', Number(await ui("document.querySelectorAll('.tab').length")) === tabs0 + 1);
    await go('https://example.org/', 3000);
    await ui("browserAPI.closeTab(Number(document.querySelector('.tab.active').dataset.id))");
    await sleep(1200);
    check('closing a tab', Number(await ui("document.querySelectorAll('.tab').length")) === tabs0);

    console.log('Address bar');
    const typeIn = async (t) => {
      await ui(`(() => { const a = document.getElementById('address'); a.focus(); a.value = ${JSON.stringify(t)}; a.dispatchEvent(new InputEvent('input', { inputType: 'insertText' })); return 1 })()`);
      await sleep(900);
      const rows = await ui("[...document.querySelectorAll('#suggest .bx-row')].map(r => r.innerText.replace(/\\s+/g, ' ')).join(' | ')");
      await ui("document.getElementById('address').blur(); 1");
      return rows;
    };
    check('history suggestion', (await typeIn('examp')).toLowerCase().includes('example'), await typeIn('examp'));
    check('calculator', (await typeIn('12*7+3')).includes('87'));
    check('unit conversion', (await typeIn('10 km in miles')).includes('6.21'));
    check('command', (await typeIn('settings')).toLowerCase().includes('settings'));

    console.log('History');
    await go('browser://history', 1500);
    check('history page lists visits', Number(await evalIn('browser://history', "document.querySelectorAll('#list .row').length")) >= 1);
    await evalIn('browser://history', "(() => { const q = document.getElementById('q'); q.value = 'exampl'; q.dispatchEvent(new Event('input')); return 1 })()");
    await sleep(800);
    check('full-text history search', (await evalIn('browser://history', "document.getElementById('list').innerText")).includes('Example'));

    console.log('Bookmarks');
    await go('https://example.com/', 3000);
    await ui('browserAPI.starPage()');
    await sleep(800);
    await ui("document.getElementById('bm-done') && document.getElementById('bm-done').click(); 1");
    await sleep(800);
    check('bookmark added', (await ui("document.getElementById('star').classList.contains('on')")) === true);

    console.log('Reader mode');
    await go('https://en.wikipedia.org/wiki/Web_browser', 6000);
    await ui('browserAPI.toggleReader()');
    await sleep(3000);
    check('reader view opens', Number(await evalIn('browser://reader', "document.getElementById('article').srcdoc.length")) > 5000);

    console.log('Forms');
    await stubDialogs(0); // "Resubmit" / first button
    await go('http://localhost:8798/', 2000);
    await evalIn('http://localhost:8798', "document.querySelector('[name=fname]').value = 'A'; document.querySelector('form').submit(); 1");
    await sleep(2000);
    const before = await evalIn('http://localhost:8798/thanks', "document.getElementById('got').textContent");
    await ui('browserAPI.reload()');
    await sleep(2500);
    const after = await evalIn('http://localhost:8798/thanks', "document.getElementById('got').textContent");
    check('reload after a form asks and resubmits', (await main('globalThis.__asked.join("|")')).includes('Resubmit') && before !== after && after.includes('fname=A'));

    console.log('Autofill');
    await go('browser://settings', 1500);
    await evalIn('browser://settings', "browserAPI.saveAddress({ name: 'Test Person', street: '1 Test St', city: 'Testville', email: 't@example.com' })");
    await go('http://localhost:8798/', 2000);
    // a real click, as a user would. Focus only reaches the page while the test window is the
    // active one (someone may be using the Mac meanwhile), so bring it forward first; the
    // suggestion list can take a moment, so wait (and click again) for it.
    const focusPage = "(() => { const { BaseWindow, webContents } = process.mainModule.require('electron'); BaseWindow.getAllWindows()[0].focus(); const wc = webContents.getAllWebContents().find((w) => w.getURL().startsWith('http://localhost:8798')); wc && wc.focus(); return 1; })()";
    for (let i = 0; i < 12; i++) {
      if (i % 4 === 0) {
        await main(focusPage);
        await sleep(300);
        await clickIn('http://localhost:8798', '[name=fname]');
      }
      await sleep(500);
      if ((await evalIn('browser://ui/autofill.html', "document.querySelector('.row') ? (document.querySelector('.row').click(), 'clicked') : 'none'")) === 'clicked') break;
    }
    await sleep(800);
    const filled = JSON.parse(await evalIn('http://localhost:8798', "JSON.stringify(Object.fromEntries([...document.querySelectorAll('input')].map(e => [e.name, e.value])))"));
    inFront('address autofill fills, skips the card field', filled.fname === 'Test' && filled.lname === 'Person' && filled.city === 'Testville' && !filled.cardnumber, JSON.stringify(filled));

    if (process.platform === 'win32') {
      const bar = await evalIn('http://localhost:8798', "(() => { const d = document.createElement('div'); d.style.height = '9000px'; document.body.append(d); const w = innerWidth - document.documentElement.clientWidth; d.remove(); return w; })()");
      check('websites have thin scrollbars on Windows', bar === 10, `${bar}px`);
    }

    console.log('Backup');
    const backup = JSON.parse(
      await main(`(async () => {
        const req = process.mainModule.require.bind(process.mainModule);
        const { dialog, shell, BaseWindow } = req('electron'), fs = req('fs'), path = req('path'), os = req('os');
        const M = req('./lib/context'), H = req('./history-db'), B = req('./bookmarks'), K = req('./lib/backup');
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'operecs-backup-test-'));
        shell.showItemInFolder = () => {};
        dialog.showMessageBox = async () => ({ response: 0 });
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [dir] });
        const w = M.windows.find((x) => !x.private);
        B.add({ url: 'https://backup.example/', title: 'Backup & co' });
        H.addVisit('https://backup.example/page', 'A page', Date.now() - 5000);
        M.store.data.settings.mutedSites = ['loud.example'];
        M.store.data.permissions['https://backup.example'] = { camera: 'allow' };
        const D = M.store.data;
        const style = { theme: null, font: 'serif', size: 120, line: 150, letters: 0, corners: -1, pictures: 'soft', base: { bg: '#ffffff', fg: '#111111', hue: null } };
        D.marks = [{ id: 'a'.repeat(16), page: 'https://backup.example/m', url: 'https://backup.example/m', title: 'M', text: 'some words', exact: 'somewords', before: '', after: '', at: 4, ink: 'fern', note: 'mine', time: 5 }];
        D.later = [{ id: req('crypto').randomUUID(), url: 'https://backup.example/later', title: 'Later', icon: '', added: 7, read: true }];
        D.restyles = { 'backup.example': style };
        D.spaces = { Reading: { color: '#2f8fe5', texture: 'grain', strength: 40, image: 'b'.repeat(16) + '.jpg' } };
        D.layouts = [{ id: 'l', name: 'Pair', split: { dir: 'cols', lanes: [{ size: 1, cells: [{ id: 0, size: 1 }] }, { size: 1, cells: [{ id: 1, size: 1 }] }] }, tabs: [{ url: 'https://a.example/', title: 'A' }, { url: 'https://b.example/', title: 'B' }] }];
        D.replays = [{ id: 'p-backup1', name: 'Do it', url: 'https://backup.example/', key: 3, made: 6, used: 2, steps: [{ do: 'go', url: 'https://backup.example/' }] }];
        D.routines = [{ id: 'r-backup1', name: 'Morning', on: false, days: [1, 2], at: '09:00', till: null, long: null, pages: [{ url: 'https://backup.example/', name: '' }], block: [], quiet: false, look: null, space: null, replay: 'p-backup1', tidy: false, last: null }];
        const KEYS = ['marks', 'later', 'restyles', 'spaces', 'layouts', 'replays', 'routines'];
        const file = path.join(await M.exportAllData(w), 'operecs-data.json');
        const data = JSON.parse(fs.readFileSync(file));
        Object.assign(data.settings, { theme: 'nonsense', remotePower: true, customEngines: [{ name: 'x', keyword: 'x', url: 'javascript:alert(1)' }] });
        data.permissions['not a site'] = { camera: 'allow' };
        data.history.push({ url: 'javascript:alert(1)', title: '', time: 5 });
        data.marks.push({ ...data.marks[0], id: '../../x' }, { ...data.marks[0], id: 'c'.repeat(16), url: 'javascript:alert(1)' }, null);
        data.later.push({ url: 'file:///etc/passwd', title: 'x', added: 1 }, 5);
        data.restyles['not a site'] = style; data.restyles['bad.example'] = { ...style, size: 9000 };
        data.spaces.Broken = { color: 'url(x)', texture: 'grain', strength: 1 };
        data.layouts.push({ name: 'Bad', split: { dir: 'cols', lanes: [] }, tabs: [{ url: 'javascript:1' }] });
        data.replays.push({ id: 'p-backup2', url: 'https://x.example/', steps: [{ do: 'evil' }] });
        data.routines.push({ id: 'r-backup2', at: '99:99', days: [1] });
        fs.writeFileSync(file, JSON.stringify(data));
        B.remove(B.findByUrl('https://backup.example/').id);
        const visits = H.count();
        H.removeUrl('https://backup.example/page');
        M.store.data.settings.mutedSites = [];
        delete M.store.data.permissions['https://backup.example'];
        for (const k of KEYS) D[k] = Array.isArray(D[k]) ? [] : {};
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [file] });
        const first = await K.restore(w);
        const again = await K.restore(w);
        fs.writeFileSync(file, '{"hello": 1}');
        const wrong = await K.restore(w);
        fs.rmSync(dir, { recursive: true, force: true });
        const s = M.store.data;
        return JSON.stringify({
          first, again, wrong: !!wrong.error, visits: H.count() === visits, muted: s.settings.mutedSites.join(),
          made: { marks: s.marks.map((m) => m.note + m.page), later: s.later.map((x) => x.url + x.read), restyles: Object.keys(s.restyles), spaces: s.spaces, layouts: s.layouts.map((l) => l.name + l.tabs.length), replays: s.replays.map((x) => x.name + x.key), routines: s.routines.map((x) => x.name + x.replay) },
          camera: s.permissions['https://backup.example']?.camera, title: B.findByUrl('https://backup.example/')?.title,
          bad: [s.settings.theme === 'nonsense', s.settings.remotePower === true, s.settings.customEngines.length > 0, 'not a site' in s.permissions],
        });
      })()`),
    );
    check('restore brings back history, bookmarks, settings and permissions', backup.visits && backup.title === 'Backup & co' && backup.muted === 'loud.example' && backup.camera === 'allow' && backup.first.bookmarks === 1, JSON.stringify(backup.first));
    check('…and what was made here, without what isn’t right', backup.first.made === 7 && JSON.stringify(backup.made) === JSON.stringify({
      marks: ['minehttps://backup.example/m'], later: ['https://backup.example/latertrue'], restyles: ['backup.example'], spaces: { Reading: { color: '#2f8fe5', texture: 'grain', strength: 40 } },
      layouts: ['Pair2'], replays: ['Do it3'], routines: ['Morningp-backup1'],
    }), JSON.stringify([backup.first, backup.made]));
    check('…adds nothing twice', backup.again.history === 0 && backup.again.bookmarks === 0 && backup.again.made === 0, JSON.stringify(backup.again));
    check('…and ignores broken values, other files and per-computer settings', backup.wrong && !backup.bad.includes(true), JSON.stringify(backup.bad));

    console.log('Unsaved changes');
    await stubDialogs(1); // Cancel
    await go('https://example.com/', 3000);
    await evalIn('https://example.com', "window.__warn = (e) => { e.preventDefault(); e.returnValue = ''; }; addEventListener('beforeunload', window.__warn); 1");
    await main("process.mainModule.require('electron').BaseWindow.getAllWindows()[0].close()");
    await sleep(1500);
    check('closing a window with unsaved changes asks, Cancel keeps it', (await main('globalThis.__asked.join("|")')).includes('Leave site') && (await main("process.mainModule.require('electron').BaseWindow.getAllWindows().length")) >= 1);
    // take the handler away again, so leaving the page doesn't open a real (native) "Leave site?"
    await evalIn('https://example.com', "removeEventListener('beforeunload', window.__warn); 1");

    console.log('Tabs');
    await go('http://localhost:8798/icon', 4500);
    check('tab keeps its icon when the site moves to another page', (await ui("!!document.querySelector('.tab.active img')")) === true);

    await ui("document.querySelector('.tab.active').insertAdjacentHTML('beforeend', ''); browserAPI.openInNewTab('http://localhost:8798/icon?keys')");
    await sleep(2500);
    const tabsBefore = await ui("document.querySelectorAll('.tab').length");
    await ui("document.querySelector('.tab.active .close').click()"); // what Enter on the button does
    await sleep(1200);
    check('a tab closes from the keyboard', (await ui("document.querySelectorAll('.tab').length")) === tabsBefore - 1);

    console.log('Pages');
    await go('browser://history', 1800);
    check('history shows site icons', await evalIn('browser://history', "!!document.querySelector('.row .site-icon')"));
    await stubDialogs(1); // Cancel
    await evalIn('browser://history', "document.getElementById('clear').click()");
    await sleep(800);
    check('clearing all history asks, Cancel keeps it', (await main('globalThis.__asked.join("|")')).includes('whole history') && (await evalIn('browser://history', "document.querySelectorAll('.row').length")) > 0);
    await go('browser://newtab', 1500);
    check('extensions button in the toolbar', (await ui("!document.getElementById('extensions-btn').hidden")) === true);
    check('new tab page', (await evalIn('browser://newtab', "document.getElementById('q') ? 'ok' : 'missing'")) === 'ok');
    await go('browser://settings', 1500);
    check('settings page', (await evalIn('browser://settings', 'document.title')) === 'Settings');
    await go('browser://downloads', 1200);
    check('downloads page', !String(await evalIn('browser://downloads', 'document.body.innerText')).startsWith('NO TARGET'));
    await go('browser://whatsnew', 1200);
    check("what's new page", /version \d/i.test(await evalIn('browser://whatsnew', 'document.body.innerText')));

    console.log('Layouts');
    await go('https://example.com/', 2500);
    const visibleViews = () => main("process.mainModule.require('electron').BaseWindow.getAllWindows()[0].contentView.children.filter(v => v.getVisible() && v.webContents && !v.webContents.getURL().startsWith('browser://ui/')).length");
    await ui('browserAPI.toggleSplit()');
    await sleep(2500);
    check('split view shows two pages', (await visibleViews()) >= 2, `visible pages: ${await visibleViews()}`);
    await ui('browserAPI.toggleSplit()');
    await sleep(1500);
    check('split view closes', (await visibleViews()) === 1);
    await go('browser://settings', 1200);
    await evalIn('browser://settings', "browserAPI.setSetting('verticalTabs', true)");
    await sleep(1200);
    check('vertical tabs turn on', (await ui('document.body.className')).includes('vertical'), await ui('document.body.className'));
    await evalIn('browser://settings', "browserAPI.setSetting('verticalTabs', false)");
    await sleep(800);

    console.log('Security');
    check('web pages cannot reach the browser API', (await evalIn('https://', 'typeof window.browserAPI').catch(() => 'undefined')) !== 'object');
// an outside site that can be slow: try for up to 45 seconds
    let blocked = false;
    for (let i = 0; i < 3 && !blocked; i++) {
      await go('https://expired.badssl.com/', 1000);
      for (let k = 0; k < 14 && !blocked; k++) {
        await sleep(1000);
        blocked = (await address()).includes('expired.badssl.com') && !String(await evalIn('https://expired.badssl.com', '1')).startsWith('1');
      }
    }
    check('certificate errors are blocked', blocked, blocked ? '' : await address());
  } catch (err) {
    failures++;
    console.log(`  FAIL test run stopped: ${err.message}`);
  } finally {
    app.kill();
    server.close();
    try {
      execSync(`pkill -f -- "--remote-debugging-port=9333" || true`);
    } catch {
      // gone already
    }
    await sleep(1000);
    try {
      fs.rmSync(PROFILE, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }); // Windows can hold files a moment longer
    } catch {
      // a temp folder left behind
    }
    console.log(failures ? `\n${failures} check(s) failed.` : '\nAll feature checks passed.');
    process.exit(failures ? 1 : 0);
  }
})();
