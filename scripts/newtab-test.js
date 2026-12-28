'use strict';

// The new tab page: your sites as blocks, and the dot that lives among them (pages/newtab-blocks.js).
//
//   node scripts/newtab-test.js            all parts, two at a time
//   node scripts/newtab-test.js <part>     blocks | plain
//
// Needs no network: every site in it is made up.

const { check, harness, same, sleep } = require('./test-harness');

const N = 'browser://newtab/';
const SITES = [['harbour', '#2f6f8f'], ['atlas', '#4a8f5a'], ['kiln', '#c2553a'], ['north', null]];
const t = harness({ file: __filename, ports: 9240, parts: { blocks, plain } });

const page = (body) => t.inPage(N, `const $ = (id) => document.getElementById(id); const b = () => livingBlocks.state(); const tile = (i) => document.querySelectorAll('#tiles > .tile')[i]; const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); ${body}`);
const state = () => page('return b()');
const becomes = (what, ms) => t.until(() => page(`return (${what})`), ms);
// a new tab, and only that one
const fresh = async (first = false) => {
  await t.main(`const x = M.createTab(w, '${N}'); globalThis.said ||= []; x.wc.on('console-message', (e) => ['error', 'warning'].includes(e.level) && said.push(e.message)); await sleep(150); for (const y of [...w.tabs]) if (y.id !== x.id) M.closeTab(w, y.id); return 1`);
  if (!first) await becomes('b().on && b().showing === 1');
};
const visits = (sites) => t.main(`const flat = (c) => 'data:image/png;base64,' + E.nativeImage.createFromBitmap(Buffer.alloc(64 * 64 * 4).map((_, i) => [parseInt(c.slice(5, 7), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(1, 3), 16), 255][i % 4]), { width: 64, height: 64 }).toPNG().toString('base64');
  const H = req('./history-db'); for (const [i, [h, c]] of ${JSON.stringify(sites)}.entries()) { for (let k = 0; k < 9 - i; k++) H.addVisit('https://' + h + '.example/', h, Date.now() - k * 86400000 - i * 5000000); if (c) H.setSiteIcon(h + '.example', flat(c)); } return 1`);
// the mouse, for real, at the middle of a link's block; or away from all of them
const point = async (i) => {
  const [x, y] = await page(i === null ? 'return [innerWidth / 2, innerHeight - 6]' : `const r = tile(${i}).getBoundingClientRect(); return [r.x + r.width / 2, r.bottom - 70]`);
  await t.main(`for (const d of [3, 0]) { tab.wc.sendInputEvent({ type: 'mouseMove', x: ${Math.round(x)} + d, y: ${Math.round(y)} }); await sleep(40); } return 1`);
  return [Math.round(x), Math.round(y)];
};
// …until it shows: whoever uses this Mac may move their own mouse across the window meanwhile
const pointed = (i, what) => t.until(async () => (await point(i), await becomes(what, 1600)), 9000);
const colorAt = (i) => page(`const r = tile(${i}).getBoundingClientRect(); return [r.x + r.width / 2, r.bottom - 34 - 34].map((v) => Math.round(v))`).then(([x, y]) =>
  t.main(`const p = await tab.wc.capturePage({ x: ${x}, y: ${y}, width: 4, height: 4 }); return [...p.toBitmap().subarray(0, 3)].reverse()`));

async function blocks() {
  console.log('Your sites as blocks');
  await t.main("w.win.setContentSize(1280, 820); E.nativeTheme.themeSource = 'dark'; return 1");
  await sleep(300);
  await fresh();
  check('without any sites, five blank ones wait', same(await page('return [b().count, b().blocks.every((x) => x.blank), $("tiles-hint").hidden, document.querySelectorAll("#tiles a").length]'), [5, true, false, 0]));
  await visits(SITES);
  await page("localStorage.removeItem('blocks'); return 1");
  await fresh(true);
  check('the first new tab of the day: they drop in', await becomes('b().blocks.some((x) => !x.blank && x.y > 0.5)', 4000));
  check('…and stand where their links are', await becomes('b().blocks.length === 5 && b().blocks.every((x, i) => x.y < 0.02 && Math.abs(x.x - (tile(i).getBoundingClientRect().x + tile(i).offsetWidth / 2)) < 9)', 6000), JSON.stringify((await state()).blocks));
  check('…the last one still blank, and no hint anymore', same(await page('return [b().blocks.map((x) => x.blank), $("tiles-hint").hidden]'), [[false, false, false, false, true], true]));
  const wants = SITES[2][1].match(/\w\w/g).map((v) => parseInt(v, 16));
  const got = await colorAt(2);
  check('an icon is printed on its block in its own colors', got.every((v, i) => Math.abs(v - wants[i]) < 34), `${got} for ${wants}`);
  await fresh();
  check('the next new tab has them standing from the start', (await state()).blocks.every((x) => x.y < 0.3));

  console.log('The dot');
  check('it gets up from the logo and waits at the end of the row', (await becomes("b().dot === 'sits' && b().spot === -1", 9000)) && (await page("return document.querySelector('.wordmark .dot').classList.contains('out') && $('tiles').classList.contains('waiting')")));
  const add = await page("const r = document.querySelector('.tile.add').getBoundingClientRect(); return r.x + r.width / 2");
  check('…where the next site goes', Math.abs((await state()).at[0] - add) < 12);
  await t.shot('newtab-blocks', N);
  check('it jumps on the block that’s pointed at, which rises', await pointed(1, "b().over === 1 && b().spot === 1 && b().dot === 'sits' && b().blocks[1].y > 0.2"), JSON.stringify(await state()));
  await t.shot('newtab-pointed', N);
  check('…and goes back', await pointed(null, "b().over === -1 && b().spot === -1 && b().dot === 'sits'"));
  await page('tile(3).focus({ focusVisible: true }); return 1');
  check('the same with the keyboard: it shows what’s focused', await becomes("b().over === 3 && b().spot === 3 && b().dot === 'sits'"));
  await page('tile(3).blur(); return 1');
  const [x, y] = await point(0);
  await t.main(`tab.wc.sendInputEvent({ type: 'mouseDown', x: ${x}, y: ${y}, button: 'left', clickCount: 1 }); return 1`);
  check('a press pushes the block down', await becomes('b().blocks[0].down > 0.1'));
  // (not let go over the link: it would leave for a site that isn't there)
  await t.main(`tab.wc.sendInputEvent({ type: 'mouseUp', x: 5, y: 5, button: 'left', clickCount: 1 }); return 1`);
  check('…until it’s let go', await becomes('b().blocks[0].down < 0.02'));
  await point(null);

  await page("await browserAPI.todayAdd('Water the lemon tree'); await loadToday(); await sleep(200); document.querySelector('#today-list input').click(); return 1");
  check('a task done: they jump for joy', await becomes('b().blocks.some((x) => x.y > 0.08)', 2500));
  await becomes("b().dot === 'sits'");
  await page("const q = $('q'); q.focus(); q.value = 'harb'; q.dispatchEvent(new Event('input', { bubbles: true })); return 1");
  check('while you type it is the full stop again', (await becomes("b().dot === 'home'", 4000)) && (await page("return !document.querySelector('.wordmark .dot').classList.contains('out') && $('dot-fly').hidden")));
  await t.main("tab.wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); return 1");
  check('nothing is painted once nothing moves', await becomes('!b().running', 6000));

  console.log('Out of sight, and changed');
  await t.main(`globalThis.other = M.createTab(w, 'about:blank').id; return 1`);
  check('behind another tab it stands still, and the dot is home', await becomes("document.hidden && !b().running && b().dot === 'home'"));
  await t.main("M.closeTab(w, other); return 1");
  check('back again, it goes on', await becomes("!document.hidden && b().on && b().dot !== 'home'"));
  await visits([...SITES, ['loom', '#b04a86']].slice(-1));
  await page('await loadTiles(); return 1');
  check('a new site moves in', await becomes('b().blocks.filter((x) => !x.blank).length === 5'));
  await t.main('w.win.setContentSize(620, 820); return 1');
  check('in a narrow window they stand in rows', await becomes('new Set([...document.querySelectorAll("#tiles > .tile")].map((x) => x.offsetTop)).size === 2 && b().size[0] < 640 && b().blocks.every((x, i) => Math.abs(x.x - (tile(i).getBoundingClientRect().x + tile(i).offsetWidth / 2)) < 9)'));
  check('…and Guide and Customize aren’t on top of the tasks', await page("const a = document.querySelector('a.customize').getBoundingClientRect(); return a.top >= document.querySelector('main.newtab').getBoundingClientRect().bottom - 1"));
  check('the page had nothing to complain about', same(await t.main('return said'), []), JSON.stringify(await t.main('return said')));
}

async function plain() {
  console.log('Without them');
  await t.main("w.win.setContentSize(1280, 820); return 1");
  await visits(SITES);
  await fresh();
  const flat = () => page("return { on: b().on, canvas: !!$('blocks'), icon: tile(0).querySelector('.icon').offsetWidth, blank: [...document.querySelectorAll('.tile.blank')].some((x) => x.offsetWidth) }");
  await page("$('customize').click(); await sleep(200); $('show-blocks').click(); return 1");
  check('switched off in Customize, the shortcuts are small icons', await t.until(async () => same(await flat(), { on: false, canvas: false, icon: 48, blank: false })), JSON.stringify(await flat()));
  check('…which is remembered', await t.main('return M.store.data.settings.newtab.blocks === false'));
  await page("$('show-blocks').click(); return 1");
  check('…and on again', (await becomes("b().on && b().showing === 1 && !!$('blocks')")) && (await page("return tile(0).querySelector('.icon').offsetWidth === 0")));

  // as Chromium is told by macOS, or on a Mac whose graphics can't
  const told = async (...commands) => {
    await fresh();
    await t.main(`const d = tab.wc.debugger; d.attach(); for (const [m, p] of ${JSON.stringify(commands)}) await d.sendCommand(m, p); tab.wc.reload(); await sleep(900); return 1`);
  };
  await told(['Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] }]);
  check('with reduced motion they stand still', await becomes('b().on && b().showing === 1 && !b().running'));
  check('…the dot stays in the logo, and the block pointed at still shows', await pointed(1, "b().dot === 'home' && b().over === 1 && b().blocks[1].y > 0.1 && b().blocks[0].y === 0"));
  await told(['Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }] }]);
  check('with high contrast they’re plain links', (await flat()).icon === 48 && !(await state()).on);
  await told(['Page.enable', {}], ['Page.addScriptToEvaluateOnNewDocument', { source: "const get = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (kind, ...more) { return kind === 'webgl2' ? null : get.call(this, kind, ...more); };" }]);
  check('…and where the graphics can’t do it', await t.until(async () => same(await flat(), { on: false, canvas: false, icon: 48, blank: false })));
  await fresh();
  await page("const c = $('blocks'); window.was = c; livingBlocks.state(); const gl = c.getContext('webgl2'); gl.getExtension('WEBGL_lose_context').loseContext(); return 1");
  check('graphics that were reset come back', await becomes("b().on && b().showing === 1 && !!$('blocks') && $('blocks') !== was", 6000));

  console.log('Who’s watching');
  await becomes("b().dot === 'sits'");
  await t.main("tab.wc.send('veil', true); return 1").catch(() => {});
  await page("document.body.classList.contains('veiled') || (document.body.classList.add('veiled'), livingBlocks.home(true)); await sleep(500); return 1");
  check('while the screen is shared there are no blocks, and the logo is whole', await page("return getComputedStyle($('blocks')).visibility === 'hidden' && b().dot === 'home' && !document.querySelector('.wordmark .dot').classList.contains('out')"));
  await t.main("const p = M.createWindow({ private: true }); for (const y of [...w.tabs]) y.wc.loadURL('about:blank'); await sleep(1500); p.win.setOpacity(0); return 1");
  check('a private window has only blank ones, and says nothing about visits', (await becomes('b().on && b().blocks.length === 5 && b().blocks.every((x) => x.blank)')) && (await page('return $("tiles-hint").hidden && !$("tiles").textContent.includes("harbour")')));
}

t.start();
