'use strict';

// Finding and learning what the browser can do: the Guide and its "Try it", What's new, Settings with its
// search, live window and keyboard, the hints (lib/hints.js) and the shelf's handle.
//
//   node scripts/guide-test.js            all parts, two at a time
//   node scripts/guide-test.js <part>     guide | settings | hints
//
// Needs no network: the pages come from a small server of its own.

const fs = require('fs');
const http = require('http');
const path = require('path');
const { check, harness, sleep } = require('./test-harness');
const { FEATURES, GUIDE_GROUPS } = require('../pages/features');

const site = http.createServer((q, s) => {
  const name = decodeURIComponent(q.url.slice(1)) || 'Start';
  s.setHeader('content-type', 'text/html');
  s.end(`<!doctype html><title>${name}</title><body style="margin:0;padding:70px;font:20px/1.6 system-ui"><h1>${name}</h1><p>${'The keeper climbed the stairs every evening and lit the lamp. '.repeat(12)}</p>`);
});
const t = harness({ file: __filename, ports: 9180, site, parts: { guide, settings, hints }, settings: { hints: true } });

const G = 'browser://guide';
const S = 'browser://settings';
const commandIds = () => t.main('return M.SHORTCUT_GROUPS.flatMap((g) => g.items.map((c) => c.id))');
const active = () => t.main('return M.activeTab(w).pending ? M.activeTab(w).pending.url : M.activeTab(w).wc.getURL()');

// ---------------------------------------------------------------- the guide and What's new

async function guide() {
  const ids = await commandIds();
  const uses = (f) => [f.cmd, ...(f.also || []), ...[...f.how.matchAll(/\{([^}]+)\}/g)].map((m) => m[1])].filter(Boolean);
  check('every feature names commands that exist', FEATURES.every((f) => uses(f).every((c) => ids.includes(c))), FEATURES.flatMap(uses).filter((c) => !ids.includes(c)).join());
  check('…is in a part of the guide, once', FEATURES.every((f) => GUIDE_GROUPS.some(([g]) => g === f.group)) && new Set(FEATURES.map((f) => f.id)).size === FEATURES.length);
  const log = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'pages', 'changelog.json'), 'utf8'));
  const news = FEATURES.filter((f) => log[f.since]);
  const lost = news.filter((f) => !log[f.since].some((line) => line.startsWith(f.news || f.name)));
  check('…and those with a version have their line in the changelog', lost.length === 0, lost.map((f) => f.id).join());

  await t.main("M.runShortcutAction('guide', w); return 1");
  check('its command opens it', await t.until(() => t.inPage(G, `return document.querySelectorAll('.fcard').length === ${FEATURES.length}`)));
  check('every card has a moving picture', await t.inPage(G, "return [...document.querySelectorAll('.scene')].every((s) => s.querySelector('svg') && s.getAnimations({ subtree: true }).length)"));
  check('…that stands still out of sight', await t.until(() => t.inPage(G, "const all = [...document.querySelectorAll('.scene')]; const runs = (s) => s.getAnimations({ subtree: true }).some((a) => a.playState === 'running'); return runs(all[0]) && !runs(all.at(-1))")));
  check('the parts of a drawing that move are all there', await t.inPage(G, "return Object.entries(SCENES).flatMap(([id, [, moves]]) => Object.keys(moves).filter((sel) => !document.getElementById(id).querySelector('.scene ' + sel)).map((sel) => id + ' ' + sel)).join()") === '');
  check('the keys are the real ones', (await t.inPage(G, "return document.querySelector('#shelf footer .caps').textContent")) === '⌥⌘B');
  await t.shot('guide', G);

  // trying
  await t.inPage(G, "document.querySelector('#highlight .try').click(); return 1");
  check('a tool for pages says so when none is open', await t.until(() => t.inPage(G, "return /Open any page/.test(document.querySelector('#highlight .where').textContent)")));
  check('…and nothing was tried', (await t.main("return req('./lib/guide').state(w).tried.length")) === 0);
  const page = await t.open(t.at('site', '/Harbour'));
  await t.main("M.runShortcutAction('guide', w); return 1");
  await t.inPage(G, "document.querySelector('#highlight .try').click(); return 1");
  check('with one open, the tool starts there', await t.until(() => t.main(`return w.activeId === ${page} && req('./lib/guide').tried('highlight')`)));
  await t.main("M.runShortcutAction('guide', w); return 1");
  check('…and is ticked off', await t.until(async () => (await t.inPage(G, "window.dispatchEvent(new Event('focus')); return document.getElementById('highlight').classList.contains('tried') && /used 1 of/.test(document.getElementById('progress').textContent)"))));
  await t.inPage(G, "document.querySelector('#link-rules .try').click(); return 1");
  check('one that lives in Settings opens there', await t.until(async () => (await active()) === 'browser://settings/#link-rules'));
  await t.main("M.runShortcutAction('step-back', w); return 1");
  check('using it any other way counts too', await t.until(() => t.main("return req('./lib/guide').tried('step-back')")));
  await t.main("M.runShortcutAction('step-back', w); return 1");
  const priv = await t.main("const p = M.createWindow({ private: true }); req('./lib/guide').used(p, 'paper'); const kept = req('./lib/guide').tried('paper'); p.win.close(); return kept");
  check('nothing is remembered from a private window', priv === false);

  await t.main("M.createTab(w, 'browser://guide/#q=video'); return 1");
  check('it can be searched, also from an address', await t.until(() => t.inPage(`${G}/#q=video`, "const s = [...document.querySelectorAll('.fcard')].filter((c) => !c.hidden).map((c) => c.id); return s.includes('video-tools') && s.length < 8")));

  // What's new
  await t.open('browser://whatsnew/');
  const N = 'browser://whatsnew';
  // (the newest versions stand open; how many cards they have changes with every release)
  check('What’s new shows what a version brought as cards', await t.until(() => t.inPage(N, "const log = await browserAPI.getChangelog(); const open = Object.keys(log).filter((v) => /^\\d/.test(v)).slice(0, 3); const n = FEATURES.filter((f) => open.includes(f.since)).length; return n > 0 && document.querySelectorAll('.release .fcard .try').length === n")));
  check('…and doesn’t say it twice', await t.inPage(N, "return ![...document.querySelectorAll('.release li')].some((li) => /^(One search box|Shelf|Restyle any site):/.test(li.textContent))"));
  check('older versions are folded', await t.inPage(N, "const d = document.querySelector('details.older'); d.open = true; await new Promise((r) => setTimeout(r, 200)); return !!d.querySelector('li, .fcard')"));
  await t.shot('whatsnew', N);
}

// ---------------------------------------------------------------- settings

async function settings() {
  await t.open(`${S}/`);
  const on = (js) => t.inPage(S, js);
  await t.until(() => on("return document.querySelectorAll('.glance-tile').length > 3"));
  check('General begins with how things are', await on("return [...document.querySelectorAll('.glance-tile b')].some((b) => b.textContent === 'Standard')"));

  // every row, once, and to be found
  const rows = await t.main("return req('./lib/settings-index').all()");
  check('every single setting is in the index', rows.length > 70 && new Set(rows.map((r) => r.id)).size === rows.length, `${rows.length}`);
  check('…with an address on the page', await on(`return ${JSON.stringify(rows.map((r) => r.id))}.filter((id) => !document.getElementById(id)).join()`) === '');
  const find = (q) => t.main(`return req('./lib/search').find(w, ${JSON.stringify(q)}, { first: 'best' })`);
  const got = (await find('tint')).rows.find((r) => r.kind === 'settings');
  check('⌘K finds a single setting', !!got && /^Tint the window/.test(got.title) && got.id === 'tint-bar', JSON.stringify(got));
  await t.main("req('./lib/search').run(w, M.activeTab(w), { kind: 'settings', id: 'safe-sharing' }, 'tab'); return 1");
  const R = `${S}/#safe-sharing`;
  check('…and leads right to it', await t.until(() => t.inPage(R, "const r = document.getElementById('safe-sharing').closest('.set'); const b = r.getBoundingClientRect(); return activeTabId === 'features' && b.top > 0 && b.bottom < innerHeight && r.classList.contains('here')")));

  // its own search
  await on("searchBox.value = 'cookies'; searchBox.dispatchEvent(new Event('input')); return 1");
  const seen = await on("return [...document.querySelectorAll('.settings-panel:not([hidden]) .group:not(.out) .set:not(.out) b')].map((b) => b.textContent)");
  check('the search shows single settings from every page', seen.includes('Block third-party cookies') && seen.includes('Reject cookie banners') && seen.length < 10, seen.join(' | '));
  check('…with how many there are on each', await on("return navButtons.filter((b) => b.dataset.count).length >= 2"));
  await on("searchBox.value = 'dns quad9'; searchBox.dispatchEvent(new Event('input')); searchBox.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); return 1");
  check('Enter goes to the first one', await t.until(() => on("return activeTabId === 'privacy' && !document.body.classList.contains('searching') && document.getElementById('dns').closest('.set').classList.contains('here')")));

  // the live window
  await on("document.querySelector('[data-tab=appearance]').click(); return 1");
  await on("document.getElementById('vertical-tabs').click(); return 1");
  check('the little window changes with the real one', await t.until(async () => (await on("return document.querySelector('.lw').classList.contains('side')")) && (await t.main('return M.store.data.settings.verticalTabs === true'))));
  await on("document.getElementById('vertical-tabs').click(); return 1");
  await on("[...document.querySelectorAll('.seg button')].find((b) => b.textContent === 'Slim all').click(); return 1");
  check('…and with its size', await t.until(async () => (await on("return document.querySelector('.lw').dataset.density === 'all'")) && (await t.main('return M.store.data.settings.compactMode === true'))));
  await on("[...document.querySelectorAll('.seg button')].find((b) => b.textContent === 'Normal').click(); return 1");
  await on("document.querySelector('.tool-chip[data-id=screenshot]').click(); return 1");
  check('a toolbar button shows up in both', await t.until(async () => (await on("return lw.querySelectorAll('.lw-buttons > span').length === document.querySelectorAll('.tool-chip.on:not([data-id=home])').length")) && (await t.ui("return !document.getElementById('screenshot-btn').hidden"))));

  // switches that depend on another
  await on("document.querySelector('[data-tab=features]').click(); return 1");
  await on("document.getElementById('call-mode').click(); return 1");
  check('what belongs to a switch waits while it’s off', await t.until(() => on("return document.getElementById('call-float').disabled && document.getElementById('call-float').closest('.set').classList.contains('waits')")));
  await on("document.getElementById('call-mode').click(); return 1");

  // the keyboard
  await on("document.querySelector('[data-tab=shortcuts]').click(); return 1");
  const rowOf = (id) => `document.querySelector('.key-row[data-id="${id}"]')`;
  check('each shortcut shows its keys', (await on(`return ${rowOf('shelf')}.querySelector('.key-btn').textContent`)) === '⌥⌘B' && (await on("return document.querySelectorAll('.key-btn kbd').length > 100")));
  check('the keyboard lights the keys that do something', await on("const k = (n) => document.querySelector(`.k[data-key='${n}']`); return k('T').classList.contains('lit') && !k('B').classList.contains('lit')"));
  await on("document.querySelector(\".k.mod[data-key='Alt']\").click(); return 1");
  check('…with the ones chosen on it', await on("const k = (n) => document.querySelector(`.k[data-key='${n}']`); return k('B').classList.contains('lit') && !!document.querySelector('.key-row[data-id=shelf]') && !document.querySelector('.key-row[data-id=new-tab]')"));
  await on("document.querySelector('.board-filter button').click(); return 1");
  await on(`${rowOf('shelf')}.querySelector('.key-btn').click(); return 1`);
  await on("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', code: 'KeyJ', metaKey: true, altKey: true, shiftKey: true, bubbles: true, cancelable: true })); return 1");
  check('new keys are kept, and the menu follows', await t.until(async () => (await t.main("return M.getShortcutAccelerator('shelf', 'x')")) === 'CmdOrCtrl+Alt+Shift+J' && /⌥⇧⌘J/.test(await on(`return ${rowOf('shelf')}.textContent`))));
  await on(`${rowOf('shelf')}.querySelector('.plain').click(); return 1`);
  check('…until they’re restored', await t.until(async () => !(await t.main("return Object.hasOwn(M.store.data.settings.shortcuts, 'shelf')"))));

  await t.main("M.createTab(w, 'browser://shortcuts/'); return 1");
  check('the old address of the shortcuts leads here', await t.until(async () => /^browser:\/\/settings\/#shortcuts/.test(await active())));
}

// ---------------------------------------------------------------- hints, and the shelf's handle

async function hints() {
  const H = 'browser://hint';
  const hint = (js) => t.main(`const hints = req('./lib/hints'); const guide = req('./lib/guide'); ${js}`);
  const forget = () => hint("M.store.data.hinted = {}; M.store.data.tried = {}; hints.close(w); return 1");
  const now = () => t.main('return w.hint ? w.hint.id : null');

  const edge = () => t.ui("const e = document.getElementById('shelf-edge'); return e.hidden ? 'none' : e.classList.contains('empty') ? 'empty' : 'full'");
  check('the shelf has a handle while it’s empty', await t.until(async () => (await edge()) === 'empty'));
  await t.main("M.store.data.settings.shelfOnDrag = false; M.sendTabs(w); return 1");
  check('…unless it’s switched off', await t.until(async () => (await edge()) === 'none'));
  await t.main("M.store.data.settings.shelfOnDrag = true; M.sendTabs(w); return 1");
  const first = await t.open(t.at('site', '/One'));
  await t.main("req('./lib/shelf').dragging(M.activeTab(w).wc, true); return 1");
  const pocket = () => t.inPage('browser://shelf', "return document.body.dataset.mode === 'pocket' ? document.querySelector('#pocket > span').textContent : ''");
  check('the first drag says what the shelf is for', await t.until(async () => (await pocket()) === 'Drop it here for later'));
  await t.shot('pocket', 'browser://shelf');
  await t.main("const s = req('./lib/shelf'); s.dragging(M.activeTab(w).wc, false); s.addText('kept'); return 1");
  check('…once something was on it the handle is full', await t.until(async () => (await edge()) === 'full'));
  await t.until(() => t.main('return !w.shelf || !w.shelf.view.getVisible()'));
  await t.main("req('./lib/shelf').dragging(M.activeTab(w).wc, true); return 1");
  check('…and it only gives its name', await t.until(async () => (await pocket()) === 'Shelf'));
  await t.main("req('./lib/shelf').dragging(M.activeTab(w).wc, false); return 1");

  // many tabs
  await forget();
  await t.main("for (let i = 0; i < 8; i++) M.createTab(w, 'about:blank', { background: true }); return 1");
  await sleep(2000);
  check('no hint while there are few tabs', (await now()) === null, `${await t.main('return w.tabs.length')} tabs`);
  await t.main("for (let i = 0; i < 3; i++) M.createTab(w, 'about:blank', { background: true }); return 1");
  check('many tabs: Step back is mentioned', await t.until(async () => (await now()) === 'step-back'));
  check('…with its keys, in sight', await t.until(() => t.inPage(H, "return document.body.classList.contains('in') && document.querySelector('#text .caps').textContent === '⌥⌘L' || document.querySelector('#text .caps').textContent.length > 1")));
  check('…at the bottom of the page, over it', await t.main('const b = w.hint.view.getBounds(); const { area } = M.pagesArea(w); return b.y + b.height === area.y + area.height && w.win.contentView.children.at(-1) === w.hint.view'));
  await sleep(700);
  await t.shot('hint', H);
  await t.inPage(H, "document.getElementById('close').click(); return 1");
  check('it can be closed', await t.until(async () => (await now()) === null));
  await hint("hints.opened(w); return 1");
  await sleep(300);
  check('it comes once', (await now()) === null);
  await hint("hints.show(w, 'highlight'); return 1");
  await sleep(300);
  check('…and no other one on the same day', (await now()) === null);

  await forget();
  await hint("M.store.data.settings.hints = false; hints.opened(w); return 1");
  await sleep(300);
  check('none with hints switched off', (await now()) === null);
  await hint("M.store.data.settings.hints = true; guide.used(w, 'step-back'); hints.opened(w); return 1");
  await sleep(300);
  check('none for what you know already', (await now()) === null);

  // back and forth
  await forget();
  const second = await t.open(t.at('site', '/Two'));
  for (let i = 0; i < 6; i++) await t.main(`M.selectTab(w, ${i % 2 ? second : first}); return 1`);
  check('back and forth between two tabs: side by side', await t.until(async () => (await now()) === 'arrange'));
  await t.until(() => t.inPage(H, "return document.body.classList.contains('in')"));
  await t.inPage(H, "document.getElementById('try').click(); return 1");
  check('Try it does it', await t.until(async () => (await t.main("return req('./lib/split').ids(w).length")) === 2 && (await now()) === null));
  await t.main("req('./lib/split').end(w); return 1");

  // closing and reopening (with few tabs again, or their hint comes first)
  await t.main(`for (const x of [...w.tabs]) if (![${first}, ${second}].includes(x.id)) M.closeTab(w, x.id); return 1`);
  await sleep(1600);
  await forget();
  const gone = [];
  for (const n of ['a', 'b', 'c']) gone.push(await t.open(t.at('site', `/${n}`)));
  await t.main(`for (const id of ${JSON.stringify(gone)}) M.closeTab(w, id); return 1`);
  check('closing tabs you opened yourself is nothing', (await now()) === null);
  for (let i = 0; i < 3; i++) (await t.main("M.runShortcutAction('reopen-tab', w); return 1"), await sleep(150));
  check('bringing back three: the Time machine', await t.until(async () => (await now()) === 'time-machine'));
  await forget();
  await t.main(`M.selectTab(w, ${second}); return 1`);
  for (const n of ['x', 'y', 'z']) {
    await t.inPage(t.at('site', '/Two'), `const a = document.createElement('a'); a.href = '/${n}'; a.target = '_blank'; a.textContent = 'x'; a.style = 'position:fixed;left:0;top:0;width:90px;height:40px;z-index:99;background:#fff'; document.body.append(a); return 1`);
    await sleep(150);
    await t.click(t.at('site', '/Two'), 30, 20);
    await t.until(() => t.main(`return M.activeTab(w).fromLink && M.activeTab(w).wc.getURL().endsWith('/${n}')`));
    await t.main(`M.closeTab(w, M.activeTab(w).id); M.selectTab(w, ${second}); return 1`);
  }
  check('three links opened only for a moment: a quick look', await t.until(async () => (await now()) === 'peek'));

  // copying
  await forget();
  await t.main(`M.selectTab(w, ${second}); return 1`);
  const copy = "hints.key(w, { type: 'keyDown', key: 'c', meta: true });";
  await hint(`${copy}${copy} return 1`);
  check('copying twice is nothing', (await now()) === null);
  await hint(`${copy} return 1`);
  check('…a third time on one page: the highlighter', await t.until(async () => (await now()) === 'highlight'));
  await t.until(() => t.inPage(H, "return document.body.classList.contains('in')"));
  await t.inPage(H, "document.getElementById('more').click(); return 1");
  check('“More like this” opens the guide at it', await t.until(async () => (await active()) === 'browser://guide/#highlight'));
  await t.until(async () => (await now()) === null);
  const priv = await hint("hints.close(w); M.store.data.hinted = {}; M.store.data.tried = {}; const p = M.createWindow({ private: true }); const shown = await hints.show(p, 'highlight'); p.win.close(); return shown");
  check('never in a private window', priv === false);
  check('every hint has a feature, and its keys', await hint("return Object.entries(hints.HINTS).every(([id, h]) => guide.FEATURES.some((f) => f.id === id) && [...h.text.matchAll(/\\{([^}]+)\\}/g)].every(([, c]) => M.getShortcutAccelerator(c, M.SHORTCUT_GROUPS.flatMap((g) => g.items).find((x) => x.id === c).defaultAcc)))"));
}

t.start();
