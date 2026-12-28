'use strict';

// Time machine (lib/timeline.js, ui/past.js) and Trails (lib/trails.js, pages/trails.js): what is
// written down while browsing, going back and bringing pages along, the map, and forgetting.
//
//   node scripts/past-test.js            all parts, two at a time
//   node scripts/past-test.js <part>     recording | travelling | mapping | forgetting
//
// Needs no network: the pages come from a small server of its own.

const http = require('http');
const { check, harness, same, sleep } = require('./test-harness');

const site = http.createServer((q, s) => {
  const { pathname } = new URL(q.url, 'http://x');
  const name = pathname.slice(1) || 'start';
  s.setHeader('content-type', 'text/html');
  s.end(`<!doctype html><title>${name} page</title><meta name="theme-color" content="#1f2a24"><body style="margin:0;font:20px system-ui;background:#1f2a24;color:#eee"><h1 style="margin:50px;font-size:80px">${name}</h1><a id="go" href="/${name}-next">On</a>`);
});

const rows = (sql) => t.main(`req('./lib/timeline').write(); return req('./history-db').connection().prepare(${JSON.stringify(sql)}).all()`);
const visits = () => t.main("return req('./history-db').connection().prepare('SELECT id, url, title, parent, how FROM visits ORDER BY id').all()");
const files = () => t.main("const p = req('path').join(E.app.getPath('userData'), 'past'); return req('fs').existsSync(p) ? req('fs').readdirSync(p) : []");
const follow = async (to) => (await t.main("M.activeTab(w).wc.executeJavaScript('document.getElementById(\"go\").click()', true); return 1"), await t.until(() => t.main(`return M.activeTab(w).wc.getURL().endsWith(${JSON.stringify(to)}) && !M.activeTab(w).wc.isLoading()`)));
const past = () => t.ui('return past.state');
// Everything so far, as if it had happened that many hours earlier, and the tabs closed since
async function longAgo(hours, close = true) {
  if (close) await t.main("for (const x of [...w.tabs]) if (/^http/.test(M.pageOf ? M.pageOf(x).url : x.wc.getURL())) M.closeTab(w, x.id); await sleep(400); return 1");
  await t.main(`req('./lib/timeline').write(); const db = req('./history-db').connection(); const by = ${hours * 3600000}; db.exec('UPDATE stretches SET start = start - ' + by + ', end = CASE WHEN end IS NULL THEN NULL ELSE end - ' + by + ' END; UPDATE looks SET time = time - ' + by + '; UPDATE visits SET time = time - ' + by); return 1`);
}
const stepBack = async () => (await t.main("w.chromeView.webContents.send('room:toggle'); return 1"), await t.until(() => t.ui('return room.state.out && room.state.g > 0.99')));
async function pages(names) {
  for (const n of names) {
    await t.open(t.at('site', `/${n}`));
    await t.until(() => t.main('return !!tab.preview'));
  }
}

async function recording() {
  await pages(['one', 'two']);
  await follow('/two-next');
  const s = await rows("SELECT id, tab, url, title, start, end, ratio FROM stretches WHERE url LIKE 'http%' ORDER BY id");
  check('every page a tab was on is written down', same(s.map((x) => x.url.split('/').pop()), ['one', 'two', 'two-next']), JSON.stringify(s.map((x) => x.url)));
  check('…with its title, and an end once the tab went on', s[1].title === 'two page' && s[1].end > 0 && !s[2].end);
  check('…a tab keeps its name over its pages', s[1].tab === s[2].tab && s[0].tab !== s[1].tab);
  check('the pictures are kept', await t.until(async () => (await files()).length >= 2), String((await files()).length));
  check('…encrypted', await t.main("const p = req('path').join(E.app.getPath('userData'), 'past'); return req('fs').readdirSync(p).every((f) => !req('fs').readFileSync(req('path').join(p, f)).includes(Buffer.from([0xff, 0xd8, 0xff])))"));
  check('…and can be shown', await t.main(`const l = await req('./lib/timeline').images([${s[0].id}]); return l.length === 1 && l[0].image.startsWith('data:image/jpeg')`));
  const v = await visits();
  check('a followed link knows where it came from', v.at(-1).how === 'link' && v.at(-1).parent === v.at(-2).id && v.at(-2).how === 'typed' && !v.at(-2).parent, JSON.stringify(v.slice(-2)));
  await t.main('M.activeTab(w).wc.navigationHistory.goBack(); return 1');
  await t.until(() => t.main("return M.activeTab(w).wc.getURL().endsWith('/two')"));
  const back = await t.until(async () => { const x = (await visits()).at(-1); return x.how === 'back' && x; });
  check('going back is not a new way', back && back.parent === v.at(-2).id, JSON.stringify(back));

  const count = (await rows('SELECT COUNT(*) AS n FROM stretches'))[0].n;
  const had = (await visits()).length;
  await t.main(`const p = await M.createWindow({ private: true }); await sleep(500); const x = M.createTab(p, ${JSON.stringify(t.at('site', '/secret'))}); await sleep(1500); req('./lib/timeline').write(); return 1`);
  check('private windows leave nothing', (await rows("SELECT COUNT(*) AS n FROM stretches WHERE url LIKE '%secret%'"))[0].n === 0 && (await visits()).length === had && (await rows('SELECT COUNT(*) AS n FROM stretches'))[0].n === count);
  await t.main('const p = M.windows.find((x) => x.private); p.win.destroy(); return 1');
  await sleep(300);
  await t.main("req('./lib/settings').set({ timeMachine: false }); return 1");
  await sleep(400);
  check('switched off, everything kept goes', (await rows('SELECT COUNT(*) AS n FROM stretches'))[0].n === 0 && (await files()).length === 0);
  await pages(['later']);
  check('…and nothing more is written down', (await rows('SELECT COUNT(*) AS n FROM stretches'))[0].n === 0);
}

async function travelling() {
  await pages(['alpha', 'beta', 'gamma']);
  await follow('/gamma-next');
  await sleep(900);
  await longAgo(26);
  await pages(['now']);
  await stepBack();
  check('the tape is there', await t.until(async () => (await past()).stretches >= 4), JSON.stringify(await past()));
  check('closed pages are not in the room now', !(await t.ui("return [...room.cards.values()].some((c) => c.info.title === 'alpha page')")));
  await t.main("M.runShortcutAction('time-machine', w); return 1");
  check('the shortcut goes back in time', await t.until(async () => (await past()).on));
  const when = await t.ui("return $('room-foot') ? $('room-foot').innerText : ''");
  check('the foot says when', /yesterday|today|day,/i.test(when), when.split('\n')[0]);
  const cards = await t.until(async () => { const c = await t.ui("return [...room.cards.values()].filter((c) => c.stretch || c.at.o > 0.3).map((c) => c.info.title)"); return c.includes('alpha page') && c; });
  check('the tabs of back then stand in the room', cards && cards.includes('beta page') && !cards.includes('now page'), JSON.stringify(cards));
  await t.shot('past');
  const tabs = await t.main('return w.tabs.length');
  await t.ui("$('room-back').click(); return 1");
  check('all of them come back', await t.until(() => t.main(`return w.tabs.length >= ${tabs + 3}`)), String(await t.main('return w.tabs.length')));
  const beta = await t.main("const x = w.tabs.find((x) => x.pending && x.pending.entries.at(-1).title === 'gamma-next page'); return x && x.pending.entries.map((e) => e.title)");
  check('…with the way they had come', same(beta, ['gamma page', 'gamma-next page']), JSON.stringify(beta));
  await t.until(() => t.ui('return !past.state.on'));
  await t.ui("$('room-quiet').click(); return 1");
  check('…and can be taken away again', await t.until(() => t.main(`return w.tabs.length === ${tabs}`)), String(await t.main('return w.tabs.length')));
  await t.ui("$('room-q').value = 'yesterday'; $('room-q').dispatchEvent(new Event('input')); await new Promise((r) => setTimeout(r, 500)); return 1");
  check('typing a time offers to go there', /yesterday/i.test(await t.ui("return $('room-acts').innerText")), await t.ui("return $('room-acts').innerText"));
}

async function mapping() {
  await pages(['root']);
  await follow('/root-next');
  await follow('/root-next-next');
  await t.main('M.activeTab(w).wc.navigationHistory.goToIndex(M.activeTab(w).wc.navigationHistory.getActiveIndex() - 2); return 1');
  await t.until(() => t.main("return M.activeTab(w).wc.getURL().endsWith('/root')"));
  await pages(['alone']);
  await sleep(300);
  await t.main("M.runShortcutAction('trails', w); return 1");
  const P = 'browser://trails/';
  await t.until(() => t.inPage(P, 'return trails.length > 0'));
  const m = await t.inPage(P, 'return trails.map((t) => t.nodes.map((n) => [n.title, n.from && n.from.title, n.times]))');
  check('pages are joined the way they were reached', same(m[0], [['root page', null, 2], ['root-next page', 'root page', 1], ['root-next-next page', 'root-next page', 1]]) && m[1][0][0] === 'alone page', JSON.stringify(m));
  check('no two pages lie on each other', await t.inPage(P, 'const all = everyNode(); return all.every((a, i) => all.every((b, j) => i >= j || Math.abs(a.x - b.x) >= 248 || Math.abs(a.y - b.y) >= 156))'));
  await t.until(() => t.inPage(P, 'return !running && revealed'));
  await t.shot('trails', P);
  await t.inPage(P, "goKey(trails[0].nodes[2]); await new Promise((r) => setTimeout(r, 900)); return 1");
  const words = await t.inPage(P, "return [$('name').textContent, $('path').textContent, $('say').textContent]");
  check('a page tells the way to it', words[0] === 'root-next-next page' && /2 steps/.test(words[1]) && /trail ends here/.test(words[2]), JSON.stringify(words));
  check('close up it shows the page itself', await t.until(() => t.inPage(P, 'return !!(trails[0].nodes[0].photo && trails[0].nodes[0].photo.img)')));
  await t.inPage(P, "map.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true })); return 1");
  check('← goes back along it', (await t.inPage(P, 'return key.title')) === 'root-next page');
  const had = await t.main('return w.tabs.length');
  await t.inPage(P, "$('open-all').click(); return 1");
  check('a trail opens as a group', await t.until(() => t.main(`return w.tabs.length === ${had + 3} && w.groups.length === 1 && w.tabs.filter((x) => x.groupId === w.groups[0].id).length === 3`)));
}

async function forgetting() {
  await pages(['keep', 'drop']);
  await sleep(900);
  await t.until(async () => (await files()).length >= 2);
  const url = t.at('site', '/drop');
  await t.main(`M.forgetHistory({ op: 'url', url: ${JSON.stringify(url)} }); await sleep(300); return 1`);
  const left = await rows("SELECT url FROM stretches WHERE url LIKE 'http%'");
  check('a forgotten page is gone from the past too', left.length === 1 && left[0].url.endsWith('/keep'), JSON.stringify(left));
  check('…with its picture', (await files()).length === (await rows('SELECT COUNT(*) AS n FROM stretches WHERE ratio > 0'))[0].n);
  await sleep(1200);
  check('…and is not written down again while it stays open', (await rows("SELECT COUNT(*) AS n FROM stretches WHERE url LIKE '%/drop'"))[0].n === 0);
  await longAgo(24 * 40, false);
  await t.main("req('./lib/timeline').prune(); await sleep(400); return 1");
  check('what is older than it should be goes', (await rows("SELECT COUNT(*) AS n FROM stretches WHERE end IS NOT NULL AND end < strftime('%s','now') * 1000 - 31 * 86400000"))[0].n === 0);
  await t.main("M.forgetHistory({ op: 'all' }); await sleep(400); return 1");
  check('clearing the history clears the past', (await files()).length === 0 && (await visits()).length === 0);
  await t.main("M.openInternalPage(w, 'trails'); return 1");
  check('an empty map says so', await t.until(() => t.inPage('browser://trails/', "return !document.getElementById('none').hidden")));
}

const t = harness({ file: __filename, parts: { recording, travelling, mapping, forgetting }, ports: 8960, site });
t.start();
