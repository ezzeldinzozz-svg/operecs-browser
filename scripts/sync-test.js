'use strict';

// End-to-end sync test: a local sync server (sync-server/server.js) and two Operecs instances
// ("A" and "B", throwaway profiles). A starts a chain, B joins with A's code; then changes on each
// side must show up on the other. Run after `npm run build`:  node scripts/sync-test.js

const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SERVER_PORT = 8797;
// SYNC_TEST_SERVER=https://browser.operecs.com tests against the real server instead of a local one
const SERVER = process.env.SYNC_TEST_SERVER || `http://127.0.0.1:${SERVER_PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let failures = 0;
function check(name, ok, detail) {
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? ` — ${detail}` : ''}`);
}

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

function launch(name, inspectPort) {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), `operecs-sync-${name}-`));
  // Linux test machines have no keyring; Chromium's basic store stands in for it there
  // and on the Mac a stand-in keychain, so a new Electron build never stops at macOS's keychain prompt
  const extra = process.platform === 'linux' ? ['--password-store=basic'] : process.platform === 'darwin' ? ['--use-mock-keychain'] : [];
  const proc = spawn(require('electron'), [`--inspect=${inspectPort}`, '.', ...extra], {
    cwd: ROOT,
    env: { ...process.env, OPERECS_TEST_BACKGROUND: '1', BROWSER_PROFILE_DIR: profile },
    stdio: process.env.SYNC_TEST_VERBOSE ? ['ignore', 'inherit', 'inherit'] : 'ignore',
  });
  // evaluate in the main process; `S` is sync.js, `M` main's helpers via require cache
  const main = async (expr, modules = true) => {
    const list = await (await fetch(`http://127.0.0.1:${inspectPort}/json`)).json();
    const r = await cdp(list[0].webSocketDebuggerUrl, 'Runtime.evaluate', {
      expression: `(async () => { const E = process.mainModule.require('electron'); ${modules ? "const S = process.mainModule.require('./sync'); const H = process.mainModule.require('./history-db'); const B = process.mainModule.require('./bookmarks');" : ''} ${expr} })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.exception?.description || 'eval failed'}\n    in: ${expr.trim().slice(0, 120)}`);
    return r.result.value;
  };
  const ready = async () => {
    for (let i = 0; i < 60; i++) {
      try {
        // Only look, don't load modules: requiring sync.js through the debugger while the app is
        // still starting can catch Node's crypto half loaded.
        if (!(await main('return E.app.isReady() && E.BaseWindow.getAllWindows().length > 0', false))) throw new Error('still starting');
        await sleep(3000);
        return;
      } catch {
        await sleep(500);
      }
    }
    throw new Error(`${name} didn't start`);
  };
  return { name, proc, profile, main, ready };
}

(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'operecs-sync-server-'));
  const server = process.env.SYNC_TEST_SERVER
    ? { kill() {} }
    : spawn(process.execPath, [path.join(ROOT, 'sync-server', 'server.js')], {
        env: { ...process.env, PORT: String(SERVER_PORT), DATA: data },
        stdio: 'ignore',
      });
  const a = launch('A', 9241);
  const b = launch('B', 9242);
  try {
    await Promise.all([a.ready(), b.ready()]);

    console.log('Sync');
    // A: some data, then a new chain
    await a.main(`
      B.add({ url: 'https://sync-test.example/one', title: 'Synced bookmark' });
      const folder = B.addFolder('Synced folder');
      B.add({ url: 'https://sync-test.example/two', title: 'In a folder', parentId: folder.id });
      H.addVisit('https://sync-test.example/visited', 'Visited page', Date.now() - 60000);
      return 1;`);
    const started = await a.main(`return await S.start({ server: '${SERVER}', deviceName: 'Device A' })`);
    check('A starts a chain', started && started.ok, JSON.stringify(started));
    const code = await a.main('return S.code()');
    check('A has a sync code', /^[0-9A-Z]{4}(-[0-9A-Z]{1,4}){12}$/.test(code), code);

    // settings: A changes two, then syncs
    await a.main(`const st = S._test.store(); st.data.settings.theme = 'dark'; st.data.settings.defaultZoom = 125; st.save(); return await S.round();`);

    // B joins
    const joined = await b.main(`return await S.start({ server: '${SERVER}', code: '${code}', deviceName: 'Device B' })`);
    check('B joins with the code', joined && joined.ok, JSON.stringify(joined));
    await b.main('return await S.round()');

    const bTree = await b.main(`return JSON.stringify(B.tree())`);
    check('bookmarks arrive on B', bTree.includes('Synced bookmark') && bTree.includes('Synced folder') && bTree.includes('In a folder'));
    const bVisit = await b.main(`return H.list({ query: 'Visited page' }).length`);
    check('history arrives on B', bVisit >= 1, `visits: ${bVisit}`);
    const bSettings = await b.main(`const st = S._test.store(); return [st.data.settings.theme, st.data.settings.defaultZoom].join(',')`);
    check('settings arrive on B', bSettings === 'dark,125', bSettings);
    const devices = await b.main(`return S.status().devices.map((d) => d.name).join(',')`);
    check('B sees device A', devices.includes('Device A'), devices);
    const lastSeen = await b.main(`const s = E.app && S.status().devices[0]; const D = process.mainModule.require('./lib/context').store.data.sync; const id = s.id; const was = D.remote.tabs[id]; D.remote.tabs[id] = { ...was, m: s.seen + 5000 }; const next = S.status().devices[0].seen; if (was) D.remote.tabs[id] = was; else delete D.remote.tabs[id]; return next - s.seen`);
    check('it was there when it last sent something', lastSeen === 5000, String(lastSeen));

    // B changes things; A gets them
    await b.main(`
      const bm = B.all().find((x) => x.title === 'Synced bookmark');
      B.update(bm.id, { title: 'Renamed on B' });
      H.removeUrl('https://sync-test.example/visited');
      S.historyDeleted({ op: 'url', url: 'https://sync-test.example/visited' });
      return await S.round();`);
    await a.main('return await S.round()');
    const aTree = await a.main(`return JSON.stringify(B.tree())`);
    check('a rename on B reaches A', aTree.includes('Renamed on B') && !aTree.includes('"Synced bookmark"'));
    const aVisit = await a.main(`return H.list({ query: 'Visited page' }).length`);
    check('a history deletion on B reaches A', aVisit === 0, `visits left: ${aVisit}`);

    // a page deleted while an upload is under way still reaches the other device
    await a.main("H.addVisit('https://sync-test.example/late', 'Deleted late', Date.now() - 50000); return await S.round()");
    await b.main('return await S.round()');
    const arrived = await b.main("return H.list({ query: 'Deleted late' }).length");
    const meanwhile = await a.main(`
      H.importVisits(Array.from({ length: 3000 }, (_, i) => ({ url: 'https://bulk.example/' + i, title: 'Bulk', time: Date.now() - i * 1000 })));
      const round = S.round();
      for (let i = 0; i < 400 && !((S.status().progress || {}).done > 0); i++) await new Promise((r) => setTimeout(r, 5));
      const during = S.status().syncing;
      H.removeUrl('https://sync-test.example/late');
      S.historyDeleted({ op: 'url', url: 'https://sync-test.example/late' });
      await round; await S.round();
      return during;`);
    await b.main('return await S.round()');
    check('a deletion made during an upload isn’t lost', arrived === 1 && meanwhile && (await b.main("return H.list({ query: 'Deleted late' }).length")) === 0, JSON.stringify({ arrived, meanwhile }));

    // clearing the history: what you visit next is synced like before
    await a.main("H.clear(); S.historyDeleted({ op: 'all' }); await S.round(); H.addVisit('https://sync-test.example/after', 'After clearing', Date.now()); return await S.round()");
    await b.main('return await S.round()');
    check('history goes on syncing after it was cleared', (await b.main("return H.list({ query: 'After clearing' }).length")) === 1 && (await b.main("return H.list({ query: 'Bulk' }).length")) === 0);
    // …also where it had stopped (v0.30 and earlier gave the ids of deleted visits out again)
    await a.main("S._test.store().data.sync.historyPushedId = 1e6; H.addVisit('https://sync-test.example/healed', 'Healed', Date.now()); return await S.round()");
    await b.main('return await S.round()');
    check('…and starts again where that had stopped it', (await b.main("return H.list({ query: 'Healed' }).length")) === 1);

    // a bookmark deleted on A disappears on B
    await a.main(`const bm = B.all().find((x) => x.title === 'In a folder'); B.remove(bm.id); return await S.round();`);
    await b.main('return await S.round()');
    const bTree2 = await b.main(`return JSON.stringify(B.tree())`);
    check('a deletion on A reaches B', !bTree2.includes('In a folder') && bTree2.includes('Synced folder'));

    // A sends a page to B; it opens there once, and the send is cleared from the server
    const toB = await a.main(`return S.otherDevices().find((d) => d.name === 'Device B')`);
    check('A lists device B to send to', !!toB, JSON.stringify(toB));
    const sent = toB && (await a.main(`return S.sendTab({ to: '${toB.id}', url: 'https://sync-test.example/sent', title: 'Sent page' })`));
    check('A sends a tab to B', sent && sent.ok, JSON.stringify(sent));
    await sleep(1500);
    await b.main('return await S.round()');
    // the test host doesn't resolve, so the tab may show an error page: count by the URL anywhere in it
    const countSent = `return E.webContents.getAllWebContents().filter((x) => decodeURIComponent(x.getURL()).includes('sync-test.example/sent')).length`;
    await sleep(1500);
    check('the sent tab opens on B', (await b.main(countSent)) === 1);
    await b.main('return await S.round()');
    await a.main('return await S.round()');
    await b.main('return await S.round()');
    check('a sent tab opens only once', (await b.main(countSent)) === 1);

    // B leaves and erases the chain; the server forgets it
    const erased = await b.main(`return await S.stop({ erase: true })`);
    check('B deletes the chain from the server', erased && erased.ok, JSON.stringify(erased));
    await a.main('return await S.round()');
    const aStatus = await a.main('return S.status()');
    check('A stops syncing once the chain is deleted', aStatus.on === false, JSON.stringify(aStatus));

    console.log('Starting, with a long history');
    await a.main(`const now = Date.now(); H.importVisits(Array.from({ length: 15000 }, (_, i) => ({ url: 'https://long.example/' + i, title: 'Page ' + i, time: now - i * 1000 }))); return 1`);
    const t0 = Date.now();
    const quick = await a.main(`const r = await S.start({ server: '${SERVER}', deviceName: 'Device A' }); return { ...r, status: S.status() }`);
    check('starting answers right away, before everything is sent', quick.ok && quick.status.on && quick.status.syncing && quick.status.first && Date.now() - t0 < 4000, `${Date.now() - t0} ms`);
    let seen = null;
    for (let i = 0; i < 200 && !(seen && seen.total > 15000 && seen.done > 0 && seen.done < seen.total); i++) {
      seen = await a.main('return S.status().progress');
      await sleep(30);
    }
    check('it says how far it is', !!seen && seen.phase === 'sending' && seen.total > 15000 && seen.done > 0, JSON.stringify(seen));
    const code2 = await a.main('return S.code()');
    // B joins while A is still sending
    const during = await b.main(`return await S.start({ server: '${SERVER}', code: '${code2}', deviceName: 'Device B' })`);
    check('another device can join meanwhile', during && during.ok, JSON.stringify(during));
    await a.main('return await S.round()');
    const end = await a.main('return S.status()');
    check('it finishes and says so', !end.syncing && !end.first && end.lastSync > 0 && !end.lastError && end.progress === null, JSON.stringify({ e: end.lastError }));
    await b.main('await S.round(); return await S.round()');
    const longB = await b.main(`return H.count() `);
    check('the whole history arrives', longB >= 15000, longB);
    check('nothing is sent twice', (await a.main('const st = S._test.store().data.sync; return H.countVisitsAfter(st.historyPushedId)')) === 0);

    console.log('When something is wrong');
    await b.main('return await S.stop({})');
    const typo = await b.main(`const bytes = require('crypto').randomBytes(32); return await S.start({ server: '${SERVER}', code: S._test.encodeCode(bytes) })`.replace("require('crypto')", "process.mainModule.require('crypto')"));
    check('a code nobody uses is refused', !!typo.error && /Nothing is synced/.test(typo.error) && !(await b.main('return S.status().on')), typo.error);
    const t1 = Date.now();
    const dead = await b.main("return await S.start({ server: 'http://127.0.0.1:8779' })");
    check('a server that isn’t there is said plainly, soon', /didn’t answer/.test(dead.error || '') && Date.now() - t1 < 10000 && !(await b.main('return S.status().on')), `${dead.error} ${Date.now() - t1} ms`);
    // turned off in the middle: no error left behind, and the next start is clean
    await b.main(`H.importVisits(Array.from({ length: 9000 }, (_, i) => ({ url: 'https://stop.example/' + i, title: 'x', time: Date.now() - i * 1000 }))); return 1`);
    const off = await b.main(`await S.start({ server: '${SERVER}' }); await S.stop({}); await new Promise((r) => setTimeout(r, 1500)); return S.status()`);
    check('turning it off half-way leaves no error', off.on === false && !off.lastError, JSON.stringify(off));
  } catch (err) {
    failures++;
    console.log(`  FAIL test run stopped: ${err.stack || err.message}`);
  } finally {
    for (const x of [a, b]) {
      x.proc.kill();
      setTimeout(() => x.proc.kill('SIGKILL'), 3000).unref(); // one stuck at a system prompt
    }
    server.kill();
    await sleep(1000);
    for (const dir of [a.profile, b.profile, data]) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    console.log(failures ? `\n${failures} check(s) failed.` : '\nAll sync checks passed.');
    process.exit(failures ? 1 : 0);
  }
})();
