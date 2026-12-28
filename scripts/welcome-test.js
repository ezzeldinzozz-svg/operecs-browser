'use strict';

// Bringing things over from other browsers, and the welcome window, in a throwaway profile with
// made-up browsers' folders. Run after `npm run build`:
//   node scripts/welcome-test.js [arc|welcome|closing|plainly|mouse]   (SHOTS=<folder> saves pictures)

const fs = require('fs');
const os = require('os');
const path = require('path');
const { check, harness, realMouse, same, sleep } = require('./test-harness');

// ---------------------------------------------------------------- a made-up home folder

const CHROME_EPOCH = 11644473600;
function chromiumHistory(file, pages) {
  const { DatabaseSync } = require('node:sqlite');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec('CREATE TABLE urls (id INTEGER PRIMARY KEY, url TEXT, title TEXT); CREATE TABLE visits (id INTEGER PRIMARY KEY, url INTEGER, visit_time INTEGER)');
  pages.forEach(([url, title], i) => {
    db.prepare('INSERT INTO urls VALUES (?, ?, ?)').run(i + 1, url, title);
    db.prepare('INSERT INTO visits VALUES (?, ?, ?)').run(i + 1, i + 1, BigInt(Math.floor(Date.now() / 1000) - 3600 * (i + 1) + CHROME_EPOCH) * 1000000n);
  });
  db.close();
}
const tab = (id, parentID, title, url, own = null) => ({ id, parentID, title: own, childrenIds: [], data: { tab: { savedTitle: title, savedURL: url } } });
const holder = (id, childrenIds) => ({ id, parentID: null, title: null, childrenIds, data: { itemContainer: { containerType: {} } } });

// Arc's folder, as its own files are laid out
function arcHome() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'operecs-home-'));
  const arc = path.join(home, 'Library', 'Application Support', 'Arc');
  chromiumHistory(path.join(arc, 'User Data', 'Default', 'History'), [['https://linear.app/', 'Linear'], ['https://figma.com/', 'Figma']]);
  chromiumHistory(path.join(arc, 'User Data', 'Profile 1', 'History'), [['https://work.example/', 'Work']]);
  fs.writeFileSync(path.join(arc, 'User Data', 'Local State'), JSON.stringify({ profile: { info_cache: { Default: { name: 'Home' }, 'Profile 1': { name: 'Work' }, 'System Profile': { name: 'System' }, 'Profile 9': { name: 'Empty' } } } }));
  const items = [
    holder('fav', ['f1', 'f2']), tab('f1', 'fav', 'Gmail', 'https://mail.google.com/'), tab('f2', 'fav', 'Calendar', 'https://calendar.google.com/'),
    // in the order of childrenIds, not of the file
    holder('p1', ['b', 'folder', 'split', 'a']),
    tab('a', 'p1', 'Linear – Inbox', 'https://linear.app/inbox', 'Linear'), tab('b', 'p1', 'GitHub', 'https://github.com/'),
    { id: 'folder', parentID: 'p1', title: 'Reading', childrenIds: ['r1', 'inner'], data: { list: {} } },
    tab('r1', 'folder', 'An article', 'https://example.com/a'),
    { id: 'inner', parentID: 'folder', title: 'Later', childrenIds: ['r2'], data: { list: {} } }, tab('r2', 'inner', 'Another', 'https://example.com/b'),
    { id: 'split', parentID: 'p1', title: null, childrenIds: ['s1', 's2'], data: { splitView: {} } }, tab('s1', 'split', 'Left', 'https://example.com/left'), tab('s2', 'split', 'Right', 'https://example.com/right'),
    holder('u1', ['t1']), tab('t1', 'u1', 'Today only', 'https://example.com/today'),
    holder('p2', []), tab('c', 'p2', 'Figma', 'https://figma.com/'), tab('bad', 'p2', 'Arc page', 'arc://boost'), { id: 'loop', parentID: 'p2', title: 'Loop', childrenIds: ['loop'], data: { list: {} } },
  ];
  const spaces = [
    's-1', { id: 's-1', title: 'Work', newContainerIDs: [{ unpinned: { _0: { shared: {} } } }, 'u1', { pinned: {} }, 'p1'], containerIDs: ['unpinned', 'u1', 'pinned', 'p1'] },
    's-2', { id: 's-2', containerIDs: ['pinned', 'p2', 'unpinned', 'nothing'] },
    's-3', { id: 's-3', title: 'Empty', containerIDs: ['pinned', 'gone'] },
  ];
  fs.writeFileSync(path.join(arc, 'StorableSidebar.json'), JSON.stringify({ version: 1, sidebar: { containers: [{ global: {} }, { spaces, items: items.flatMap((i) => [i.id, i]), topAppsContainerIDs: [{ default: true }, 'fav'] }] } }));
  return home;
}

// ---------------------------------------------------------------- the checks

const useHome = (home) => main(`req('os').homedir = () => ${JSON.stringify(home)}; return 1`);
const outline = "const outline = (n) => (n.type === 'folder' ? { [n.title]: n.children.map(outline) } : n.title);";

async function arc() {
  console.log('Coming from Arc');
  const home = arcHome();
  try {
    await useHome(home);
    const list = await main("return req('./lib/importer').listSources()");
    check('both of its profiles are found, by name', same(list.map((s) => s.name), ['Arc (Home)', 'Arc (Work)']), JSON.stringify(list.map((s) => [s.name, s.has])));
    check('its favorites and spaces count as bookmarks', list[0].has.bookmarks && list[0].spaces && !list[1].has.bookmarks);
    const r = await main("return req('./lib/importer').runImport('chromium:Arc', { bookmarks: true, history: true })");
    check('counts', same(r, { from: 'Arc (Home)', bookmarks: { count: 9 }, history: { count: 2 } }), JSON.stringify(r));
    const tree = await main(`${outline} return outline(req('./bookmarks').tree().bar.children.at(-1))`);
    const wanted = { 'Imported from Arc (Home)': [{ Favorites: ['Gmail', 'Calendar'] }, { Work: ['GitHub', { Reading: ['An article', { Later: ['Another'] }] }, 'Left', 'Right', 'Linear'] }, { 'Space 2': ['Figma'] }] };
    check('favorites, spaces, folders and their order are kept', same(tree, wanted), JSON.stringify(tree));
    const second = await main("return req('./lib/importer').runImport('chromium:Arc:Profile 1', { bookmarks: true, history: true })");
    check('the second profile brings its own history', same(second, { from: 'Arc (Work)', history: { count: 1 } }), JSON.stringify(second));
    for (const [what, text] of [['cut short', '{"sidebar": {"cont'], ['of another shape', '{"sidebar": {"containers": [{"spaces": 3}, null, {"spaces": [null, {"title": 7}], "items": [null, "x", {"id": 4}]}]}}'], ['empty', '{}']]) {
      fs.writeFileSync(path.join(home, 'Library', 'Application Support', 'Arc', 'StorableSidebar.json'), text);
      const bad = await main("return req('./lib/importer').runImport('chromium:Arc', { bookmarks: true })");
      check(`a sidebar file ${what} brings nothing, without failing`, same(bad, { from: 'Arc (Home)', bookmarks: { count: 0 } }), JSON.stringify(bad));
    }
    fs.rmSync(path.join(home, 'Library', 'Application Support', 'Arc', 'User Data', 'Profile 1'), { recursive: true });
    check('with one profile it’s just “Arc”', same(await main("return req('./lib/importer').listSources().map((s) => s.name)"), ['Arc']));
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}

// ---- the welcome window, on a real first run

const PAGE = 'browser://welcome/';
const page = (body) => inPage(PAGE, body);
const W = "const W = req('./lib/welcome'); const n = W._now(); const win = n && n.win;";
const welcomeMain = (body) => main(`${W} ${body}`);
const scene = (name) => until(() => page(`return at === '${name}' && !moving`));
const mouse = (type, [x, y]) => welcomeMain(`win.webContents.sendInputEvent({ type: '${type}', x: ${Math.round(x)}, y: ${Math.round(y)}, button: 'left', clickCount: 1 }); return 1`);
const click = async (p) => (await mouse('mouseDown', p), await sleep(40), mouse('mouseUp', p));
const middle = (selector) => page(`const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]`);
const press = (selector) => middle(selector).then(click);
// presses the scene's main button, for real, and waits for the next one
async function onward(name) {
  await press(`#${await page('return at')} .cta`);
  return scene(name);
}
const closed = () => until(() => main("return !req('./lib/welcome')._now()"));
const ready = () => until(() => page("return !!settings.searchEngines && !$('loud').hidden && blocks.state().unit < 70"));
// From here on the only other browsers are the made-up ones. (The page can't reload itself, that's
// blocked.) Never goes on with the ones that are really on this computer.
async function pretend(home) {
  await useHome(home);
  await page('window.old = true; return 1');
  await welcomeMain('win.webContents.reload(); return 1');
  await until(() => page('return !window.old'));
  await ready();
  const names = await until(() => page("return loaded && sources.map((s) => s.name)"));
  if (!names || names.some((n) => !/^Arc \((Home|Work)\)$/.test(n))) throw new Error('the made-up browsers aren’t in place');
}
const GLASS = "E.BrowserWindow.getAllWindows().concat(E.BaseWindow.getAllWindows()).find((x) => !x.isDestroyed() && x.webContents && /swarm/.test(x.webContents.getURL()))";

async function welcome() {
  console.log('The welcome window, from start to finish');
  const home = arcHome();
  try {
    check('a first run opens the browser, and a small window over it', await until(() => welcomeMain("return tab.wc.getURL() === 'browser://newtab/' && w.tabs.length === 1 && !!win && win.isVisible()")));
    const look = await welcomeMain('return { size: win.getSize(), parent: win.getParentWindow() === w.win, close: win.isClosable(), move: win.isMovable(), rest: [win.isResizable(), win.isMaximizable(), win.isFullScreenable(), win.isMinimizable()], at: win.getBounds(), b: w.win.getContentBounds() }');
    check('it’s an ordinary one: it can be moved and closed, and stays over the browser', same(look.size, [860, 560]) && look.parent && look.close && look.move && !look.rest.some(Boolean), JSON.stringify(look));
    check('in the middle of it', Math.abs(look.at.x + 430 - look.b.x - look.b.width / 2) < 2 && look.at.y > look.b.y);
    await pretend(home);
    check('the blocks are drawn', await page("return blocks !== nothing && $('blocks').width >= 860 && blocks.state().time > 0"));
    check('pop-ups spill out around it', await until(async () => (await inPage(`${PAGE}welcome-swarm.html`, "const all = [...document.querySelectorAll('.jk')]; return document.body.style.visibility === '' && all.length === 23")) && (await page('return !!corner'))));
    const glass = () => main(`const g = ${GLASS}; return g && { b: g.getBounds(), focus: g.isFocusable(), at: req('./lib/welcome')._now().win.getBounds() }`);
    const before = await glass();
    check('in a see-through window that’s larger', before.b.width > 860 && before.b.height > 560 && !before.focus, JSON.stringify(before.b));
    await welcomeMain('const [x, y] = win.getPosition(); win.setPosition(x + 40, y + 30); await sleep(200); return 1');
    const after = await glass();
    check('they come along when it’s moved', after.b.x - before.b.x === after.at.x - before.at.x && after.b.y - before.b.y === after.at.y - before.at.y && after.at.x !== before.at.x, JSON.stringify([before.b, after.b]));
    await welcomeMain('const [x, y] = win.getPosition(); win.setPosition(x - 40, y - 30); await sleep(200); return 1');

    // held for a while, then let go
    const button = await middle('#hold');
    const gone = () => inPage(`${PAGE}welcome-swarm.html`, "return [...document.querySelectorAll('.jk')].filter((c) => c.style.visibility === 'hidden').length");
    await mouse('mouseDown', button);
    await sleep(1400);
    const half = { ...(await page("return { hush, count: parseInt($('loud-count').textContent) }")), gone: await gone() };
    check('holding the button pulls them in, one after the other', half.hush > 0.3 && half.gone > 2 && half.gone < 23 && half.count < 23, JSON.stringify(half));
    await mouse('mouseUp', button);
    check('letting go brings them back', (await until(() => page("return at === 'loud' && hush === 0"))) && (await until(async () => !(await gone()))));
    await mouse('mouseDown', button);
    const quiet = await scene('quiet');
    await mouse('mouseUp', button);
    check('held to the end, it’s quiet: one side of the cube fills the window', quiet && (await until(() => page("const s = blocks.square(); return s.size > innerWidth && blocks.state().flat > 0.99 && $('loud').hidden"))));
    check('and the pop-ups’ window is gone', await until(() => main(`return !${GLASS}`)));
    await sleep(1900);
    await shot('welcome-quiet', PAGE);

    check('next: your other browsers', await onward('bring'));
    check('the first one found is picked, and Arc’s spaces are mentioned', await page("const b = document.querySelectorAll('.browser'); return b.length === 2 && b[0].ariaPressed === 'true' && b[1].ariaPressed === 'false' && /favorites and spaces/.test($('bring-note').textContent)"));
    await press('.browser:nth-child(2)');
    await press('#bring-go');
    await until(() => page("return !!document.querySelector('#bits svg')"));
    await shot('welcome-pour', PAGE);
    check('it brings everything, and says how much', await until(() => page("return $('bring-go').textContent === 'Continue' && $('n-bookmarks').textContent === '9' && $('n-history').textContent === '3'"), 15000), await page("return $('counts').innerText.replace(/\\s+/g, ' ')"));
    check('for real', await main("return req('./bookmarks').tree().bar.children.map((n) => n.title).includes('Imported from Arc (Home)')"));
    check('nothing is left lying around', await until(() => page("return !$('bits').childElementCount")));

    check('next: how it looks', await onward('yours'));
    await press('#tabs label:nth-of-type(2)');
    await press('#look label:nth-of-type(3)');
    check('tabs go to the side in the real one, at once', await until(() => main('return M.store.data.settings.verticalTabs === true && tab.view.getBounds().x > 100')));
    await press('#colors label:nth-child(3)');
    check('dark, and another color', await until(() => main("return M.store.data.settings.theme === 'dark' && E.nativeTheme.themeSource === 'dark' && M.store.data.settings.accentColor === 'emerald'")));
    check('the blocks take both', await until(() => page("const c = blocks.colors(); return c.dark && c.accent === settings.accentColors.find((x) => x.id === 'emerald').hex")));
    await shot('welcome-yours', PAGE);

    check('next: protection', await onward('shield'));
    check('it shows how it’s set', await page("return document.querySelector('input[name=level]:checked').value === settings.protectionLevel && $('level-text').textContent.length > 40"));
    const level = () => main("return req('./lib/protection').level()");
    await press('#levels label:nth-of-type(1)');
    check('off', await until(async () => (await level()) === 'off'));
    await press('#levels label:nth-of-type(3)');
    check('strict', await until(async () => (await level()) === 'strict'));

    check('next: search', await onward('search'));
    await press('#engines label:nth-of-type(4)');
    check('another search engine', await until(() => main("return M.store.data.settings.searchEngine === 'brave'")), await main('return M.store.data.settings.searchEngine'));

    check('next: three moves', await onward('moves'));
    const low = () => welcomeMain('const b = win.getBounds(); const o = w.win.getContentBounds(); return { size: [b.width, b.height], under: o.y + o.height - b.y - b.height, off: Math.abs(b.x + b.width / 2 - o.x - o.width / 2) }');
    check('the window makes itself small, at the browser’s lower edge', await until(async () => ((b) => same(b.size, [820, 270]) && b.under >= 0 && b.under < 60 && b.off < 2)(await low())), JSON.stringify(await low()));
    const type = (keyCode, modifiers) => welcomeMain(`for (const type of ['keyDown', 'keyUp']) win.webContents.sendInputEvent({ type, keyCode: '${keyCode}', modifiers: ${JSON.stringify(modifiers)} }); await sleep(500); return 1`);
    const tried = () => page("return [...document.querySelectorAll('#keys .tried')].map((l) => l.dataset.id)");
    await type('K', ['meta']);
    check('⌘K opens the browser’s search box and is ticked off', same(await tried(), ['command-palette']) && (await inPage('browser://newtab/', "return !document.getElementById('nt-box').hidden")));
    await main("tab.wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); await sleep(300); return 1");
    await type('A', ['meta', 'alt']);
    check('⌥⌘A opens the side panel', same(await tried(), ['command-palette', 'side-apps']) && (await main('return !!w.sideBox')));
    await main("req('./lib/launcher').toggle(); await sleep(400); req('./lib/launcher').hide(); return 1");
    check('all three: a natural', same(await tried(), ['command-palette', 'side-apps', 'launcher']) && (await page("return $('moves-title').textContent")) === 'You’re a natural.');
    await type('A', ['meta', 'alt']);
    await shot('welcome-moves', PAGE);

    // the end: the dot flies into the logo
    await main("M.store.data.settings.verticalTabs = false; M.layout(w); await sleep(300); return 1");
    await press('#finish');
    const flight = await until(() => inPage(`${PAGE}welcome-swarm.html#fly`, "const d = document.getElementById('dot'); if (!d) return null; const a = d.getAnimations()[0]; await a.finished; const r = d.getBoundingClientRect(); return { x: r.x + r.width / 2 + screenX, y: r.y + r.height / 2 + screenY }"));
    check('the window goes', await closed());
    const logo = await inPage('browser://newtab/', "const d = document.querySelector('.wordmark .dot'); await new Promise((r) => setTimeout(r, 600)); const r = d.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2, seen: getComputedStyle(d).visibility }");
    const view = await main('const b = tab.view.getBounds(); const o = w.win.getContentBounds(); return { x: b.x + o.x, y: b.y + o.y }');
    check('and its dot lands on the full stop of the new tab’s logo', !!flight && Math.hypot(flight.x - view.x - logo.x, flight.y - view.y - logo.y) < 2 && logo.seen === 'visible', JSON.stringify({ flight, at: [view.x + logo.x, view.y + logo.y], seen: logo.seen }));
    check('nothing is left behind', await until(() => main(`return !${GLASS} && M.windows.length === 1 && w.tabs.length === 1`)));
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
}

async function closing() {
  console.log('Closing it, and opening it again');
  const open = () => main("req('./lib/welcome').open(w); return 1").then(ready);
  await ready();
  check('that it was shown is remembered before anything is clicked', await main("const f = req('path').join(E.app.getPath('userData'), 'browser-data.json'); for (let i = 0; i < 30 && !req('fs').existsSync(f); i++) await sleep(200); return JSON.parse(req('fs').readFileSync(f, 'utf8')).welcomed"));
  await until(() => page('return !!corner'));
  await welcomeMain('win.close(); return 1');
  check('closed, it’s gone, with its pop-ups', (await closed()) && (await until(() => main(`return !${GLASS}`))));
  check('the browser stays as it was', await main("return M.windows.length === 1 && w.tabs.length === 1 && tab.wc.getURL() === 'browser://newtab/'"));
  await main('M.createWindow(); await sleep(1500); return 1');
  check('another browser window doesn’t bring it back', await main("return !req('./lib/welcome')._now()"));
  await main('M.windows[1].win.close(); await sleep(400); return 1');

  await main("const m = E.Menu.getApplicationMenu().items.find((i) => i.role === 'help').submenu.items.find((i) => /Welcome/.test(i.label)); m.click(); return 1");
  check('Help → Welcome to Operecs opens it again', await ready());
  await welcomeMain("win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'W', modifiers: ['meta'] }); return 1");
  check('⌘W closes it, not the tab behind it', (await closed()) && (await main('return w.tabs.length')) === 1);
  await open();
  await press('#skip');
  check('so does Skip', await closed());
  await main("tab.wc.loadURL('browser://welcome/'); return 1");
  check('browser://welcome opens the window, and leaves a new tab', (await ready()) && (await until(() => main("return tab.wc.getURL() === 'browser://newtab/' && w.tabs.length === 1"))));
  await main("req('./lib/welcome').open(w); return 1");
  check('there’s only ever one', await main("return E.webContents.getAllWebContents().filter((c) => c.getURL() === 'browser://welcome/').length === 1"));
  check('only its own page can ask for these things', await inPage('browser://newtab/', "return browserAPI.welcomeDo('swarm', true).then((r) => !r, () => true)"));
  check('a private window has none', await main("const p = M.createWindow({ private: true }); const at = req('./lib/welcome')._now(); at.win.destroy(); await sleep(200); const r = req('./lib/welcome').open(p) === null; p.win.close(); await sleep(300); return r"));

  // moved, the blocks swing; and it stays where it was put
  await useHome('/nowhere');
  await open();
  await page("corner = null; await go('quiet'); return 1");
  await sleep(1500);
  await page('step(1); return 1');
  check('without other browsers, the next step is how it looks', await scene('yours'));
  await sleep(1500);
  await page('step(1); return 1');
  await scene('shield');
  await page("setTimeout(() => { document.querySelector('input[value=strict]').click(); }); return 1");
  await sleep(1800);
  const still = await page('return blocks.state().rest');
  await welcomeMain('const [x, y] = win.getPosition(); for (let i = 1; i <= 8; i++) { win.setPosition(x - i * 12, y - i * 6); await sleep(16); } return 1');
  const swing = await page('let most = 0; for (let i = 0; i < 20; i++) { most = Math.max(most, blocks.state().rest); await new Promise((r) => setTimeout(r, 10)); } return most');
  check('the blocks swing when the window is dragged', swing > still + 0.2, `${still.toFixed(2)} → ${swing.toFixed(2)}`);
  const put = await welcomeMain('const b = win.getBounds(); return [b.x + b.width / 2, b.y + b.height / 2]');
  await page("await go('moves'); return 1");
  const now = await until(() => welcomeMain('const b = win.getBounds(); return b.width === 820 && b.height === 270 && [b.x + b.width / 2, b.y + b.height / 2]'));
  check('where it was put, it stays', !!now && Math.hypot(now[0] - put[0], now[1] - put[1]) < 3, JSON.stringify([put, now]));
  await page("$('back').click(); return 1");
  check('Back goes back, and it’s large again', (await scene('search')) && (await until(() => welcomeMain('return win.getSize()[0] === 860 && win.getSize()[1] === 560'))));
  // nothing sticks out or lies on something else
  const bad = [];
  for (const s of ['yours', 'shield', 'search']) {
    await page(`if (at !== '${s}') await go('${s}'); return 1`);
    await sleep(900);
    const r = await page(`const box = [...$('${s}').children].filter((c) => c.getClientRects().length).map((c) => c.getBoundingClientRect()); const foot = $('foot').getBoundingClientRect().top; return { top: Math.min(...box.map((b) => b.top)), low: foot - Math.max(...box.map((b) => b.bottom)) }`);
    if (r.top < 40 || r.low < 0) bad.push([s, r]);
  }
  check('every step fits between the window’s buttons and the bar', !bad.length, bad.length ? JSON.stringify(bad) : '');
  // on another page behind it, there's no logo to fly to
  await main("tab.wc.loadURL('browser://privacy/'); await sleep(500); return 1");
  await page("await go('moves'); $('finish').click(); return 1");
  check('with another page behind it, it just goes', (await closed()) && (await main(`return !${GLASS}`)));
  await main("const other = M.createWindow(); await sleep(900); req('./lib/welcome').open(other); await sleep(600); const up = !!req('./lib/welcome')._now(); other.win.close(); return up").then((up) => up || Promise.reject(new Error('it didn’t open over the second window')));
  check('it goes with its browser window', (await closed()) && (await until(() => main("return M.windows.length === 1 && !E.webContents.getAllWebContents().some((c) => c.getURL() === 'browser://welcome/')"))));
}

// for people who asked their Mac for less motion, and Macs without WebGL; by keyboard alone
async function plainly() {
  console.log('Without motion, without WebGL, without a mouse');
  await ready();
  await pretend('/nowhere');
  const again = async (setup) => {
    await welcomeMain(`const d = win.webContents.debugger; if (!d.isAttached()) d.attach('1.3'); await d.sendCommand('Page.enable'); ${setup}; win.webContents.reload(); await sleep(700); return 1`);
    return until(() => page("return !!settings.searchEngines && !$('loud').hidden"));
  };
  const key = (keyCode, type) => welcomeMain(`win.webContents.sendInputEvent({ type: '${type}', keyCode: '${keyCode}' }); return 1`);
  const enter = async () => (await key('Return', 'keyDown'), await welcomeMain("win.webContents.sendInputEvent({ type: 'char', keyCode: '\\u000d' }); return 1"), key('Return', 'keyUp'));
  const through = async () => {
    for (const next of ['yours', 'shield', 'search', 'moves']) {
      await sleep(next === 'yours' ? 2000 : 150);
      await enter();
      if (!(await scene(next))) return next;
    }
    await sleep(300);
    await enter();
    return (await closed()) ? 'closed' : 'not closed';
  };
  await welcomeMain('win.webContents.focus(); return 1');
  await key('Space', 'keyDown');
  await sleep(60);
  await key('Space', 'keyUp');
  check('a short press of Space makes it quiet', await scene('quiet'));
  const went = await through();
  check('Enter goes on, to the end', went === 'closed', went);

  await main("req('./lib/welcome').open(w); return 1");
  await ready();
  check('less motion', await again("await d.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })"));
  const t0 = await page('return blocks.state().time');
  await sleep(400);
  check('the blocks stand still, and the button only needs a click', (await page('return calm && blocks.state().time')) === t0 && (await page("return document.activeElement === $('hold') && $('hold').textContent")) === 'Make it quiet');
  await enter();
  check('quiet', (await scene('quiet')) && (await page("return blocks.state().flat === 1")));
  const calm = await through();
  check('and on to the end', calm === 'closed', calm);

  await main("req('./lib/welcome').open(w); return 1");
  await ready();
  check('no WebGL', (await again("await d.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: 'HTMLCanvasElement.prototype.getContext = () => null' })")) && (await page('return blocks === nothing')));
  await sleep(300);
  await press('#hold');
  check('it gets quiet all the same, and can be read', (await scene('quiet')) && (await page("return getComputedStyle(document.body).backgroundColor === 'rgb(155, 108, 255)'")));
  await sleep(1900);
  await shot('welcome-plain', PAGE);
  const plain = await through();
  check('and everything else is there', plain === 'closed', plain);
}

// Presses as macOS hands them out: on a button they're the page's, anywhere else they move the window.
async function mouseOnly() {
  console.log('With a real mouse');
  const addon = realMouse();
  await ready();
  await pretend('/nowhere');
  const send = (kind, [x, y]) => welcomeMain(`return req(${JSON.stringify(addon)}).tap(win.getNativeWindowHandle(), ${kind}, ${x}, ${y})`);
  const tap = async (p) => (await send(0, p), await sleep(90), await send(1, p), sleep(250));
  const on = (selector) => middle(selector).then(tap);
  await page("window.seen = []; addEventListener('pointerdown', (e) => seen.push(e.target.id || e.target.tagName), true); return 1");
  for (const p of [[430, 40], [120, 300], [430, 330], [700, 520]]) await tap(p);
  check('anywhere else, a press is for moving the window', same(await page('return seen'), []), JSON.stringify(await page('return seen')));
  const button = await middle('#hold');
  await send(0, button);
  await sleep(1100);
  check('holding the button works', (await page('return hush')) > 0.2, await page('return hush'));
  await send(1, button);
  check('and letting go', await until(() => page('return hush === 0')));
  await page('window.raf = requestAnimationFrame; window.requestAnimationFrame = (f) => setTimeout(() => raf(f), 250); return 1');
  await sleep(300);
  await send(0, button);
  await sleep(1300);
  check('it takes no longer on a busy Mac', (await page('return hush')) > 0.2, await page('return hush'));
  await send(1, button);
  await page('window.requestAnimationFrame = raf; return 1');
  await until(() => page('return hush === 0'));
  await sleep(300);
  await send(0, button);
  check('and holding it to the end', await scene('quiet'));
  await send(1, button);
  await sleep(1900);
  for (const next of ['yours', 'shield', 'search', 'moves']) {
    await on(`#${await page('return at')} .cta`);
    check(`next: ${next}`, await scene(next));
    await sleep(800);
    if (next === 'yours') {
      await on('#tabs label:nth-of-type(2)');
      await on('#colors label:nth-child(3)');
      check('its choices', await until(() => main("return M.store.data.settings.verticalTabs && M.store.data.settings.accentColor === 'emerald'")));
    }
    if (next === 'shield') (await on('#levels label:nth-of-type(3)'), check('its levels', await until(() => main("return req('./lib/protection').level() === 'strict'"))));
    if (next === 'search') (await on('#engines label:nth-of-type(2)'), check('its engines', await until(() => main("return M.store.data.settings.searchEngine === 'google'"))));
  }
  await on('#back');
  check('Back', await scene('search'));
  await sleep(800);
  await on('#skip');
  check('Skip', await closed());
  fs.rmSync(path.dirname(addon), { recursive: true, force: true });
}

const t = harness({ file: __filename, parts: { arc, welcome, closing, plainly, mouse: mouseOnly }, ports: 8830, fresh: ['welcome', 'closing', 'plainly', 'mouse'] });
const { inPage, main, shot, ui, until } = t;
t.start();
