'use strict';

// The one search box (lib/search.js, ui/box.js) in all its places: what it finds and in which order, the
// address bar, ⌘K, the new tab, the launcher; private windows and a shared screen.
//
//   node scripts/box-test.js            all parts, two at a time
//   node scripts/box-test.js <part>     finding | address | anywhere | newtab | launcher
//
// Needs no network: the pages come from a small server of its own. Nothing is copied for real.

const http = require('http');
const { check, harness, same, sleep } = require('./test-harness');

const site = http.createServer((q, s) => {
  const name = decodeURIComponent(q.url.slice(1)) || 'Start';
  const color = ['#e9e2d6', '#dfe8e4', '#e6e0ee', '#10131c'][name.length % 4];
  s.setHeader('content-type', 'text/html');
  s.end(`<!doctype html><title>${name}</title><body style="margin:0;padding:70px;font:20px/1.5 system-ui;background:${color};color:${color === '#10131c' ? '#eee' : '#222'}"><h1 style="font-size:54px;margin:0 0 20px">${name}</h1><p>${'Some words about it. '.repeat(20)}</p>`);
});

const t = harness({ file: __filename, ports: 9140, site, parts: { finding, address, anywhere, newtab, launcher } });

// ---------------------------------------------------------------- tools

const VISITS = [['https://github.com/', 'GitHub', 30], ['https://github.com/operecs/browser/issues', 'Issues · operecs/browser', 9], ['https://gitlab.com/', 'GitLab', 2], ['https://news.ycombinator.com/', 'Hacker News', 14], ['https://www.youtube.com/', 'YouTube', 20], ['https://en.wikipedia.org/wiki/Lisbon', 'Lisbon - Wikipedia', 3]];
const visits = () => t.main(`const H = req('./history-db'); const now = Date.now(); for (let i = 30; i--; ) for (const [u, n, k] of ${JSON.stringify(VISITS)}) if (i < k) H.addVisit(u, n, now - i * 3600000 + n.length); return 1`);
const pages = async (...names) => { for (const n of names) (await t.open(t.at('site', `/${encodeURI(n)}`)), await t.until(() => t.main("await req('./lib/stepback').keepPicture(tab); return !!tab.preview"), 4000)); };
const find = (text, how = {}, who = 'w') => t.main(`return req('./lib/search').find(${who}, ${JSON.stringify(text)}, ${JSON.stringify(how)})`);
const names = (got, section) => got.rows.filter((r) => section === undefined || r.section === section).map((r) => r.title);
const first = (got) => [got.rows[0].kind, got.rows[0].title];
const url = () => t.main('return M.activeTab(w).wc.getURL()');
const goesTo = (want) => t.until(async () => (await url()) === want, 6000);

// Types letter by letter, as a keyboard does (the completion is typed over)
const typing = (field, text) => `const f = document.getElementById('${field}'); f.focus(); f.value = ''; for (const c of ${JSON.stringify(text)}) { f.setRangeText(c, f.selectionStart, f.selectionEnd, 'end'); f.dispatchEvent(new InputEvent('input', { inputType: 'insertText' })); await new Promise((r) => setTimeout(r, 25)); } await browserAPI.boxFind('x', {}); await new Promise((r) => setTimeout(r, 350));`; // (asked last, answered last: by then the box has its rows)
const pressing = (field, key, more = {}) => `document.getElementById('${field}').dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true, ...${JSON.stringify(more)} })); await new Promise((r) => setTimeout(r, 160));`;
// One place of the box: its page, its field, its card
function box(run, field, card) {
  return {
    type: (text) => run(`${typing(field, text)} return document.getElementById('${field}').value`),
    press: (key, more) => run(`${pressing(field, key, more)} return 1`),
    rows: () => run(`return [...document.querySelectorAll('#${card} .bx-row')].map((r) => [r.dataset.kind, r.querySelector('.t').textContent])`),
    sel: () => run(`const r = document.querySelector('#${card} .bx-row.sel'); return r && [r.dataset.kind, r.querySelector('.t').textContent]`),
    foot: () => run(`return document.querySelector('#${card} .bx-foot').innerText.replace(/\\s+/g, ' ')`),
    text: () => run(`return document.querySelector('#${card} .bx-in').innerText`),
    value: () => run(`return document.getElementById('${field}').value`),
    peek: () => run("const p = document.querySelector('.bx-peek'); return p && !p.hidden ? [!!p.querySelector('img'), p.innerText.replace(/\\s+/g, ' ')] : null"),
  };
}

// ---------------------------------------------------------------- parts

async function finding() {
  console.log('What it finds');
  await visits();
  await pages('Trip to Lisbon', 'GitHub pull requests', 'Weekly numbers');
  await t.main("await req('./lib/notes').create('Packing list', 'Passport, charger and the blue suitcase for Lisbon'); return 1");

  const git = await find('git', { complete: true });
  check('the address bar: your words first, finished to the page you mean', git.inline === 'github.com' && same(first(git), ['go', 'github.com']) && git.rows[0].sub === 'GitHub', JSON.stringify(first(git)));
  check('…then the open tab, then the pages, each once', same(names(git, 'Open tabs'), ['GitHub pull requests']) && same(names(git, 'Pages').sort(), ['GitLab', 'Issues · operecs/browser']), JSON.stringify(git.rows.map((r) => r.title)));
  check('an address reads as one', git.rows.find((r) => r.kind === 'tab').sub.endsWith('/GitHub pull requests') && !/https?:/.test(git.rows.map((r) => r.sub).join()));
  check('…in that order whether the address was finished or not', same([...new Set((await find('gith')).rows.map((r) => r.kind))], ['go', 'tab', 'page']));
  check('nothing is finished while you delete', (await find('git')).inline === '');
  check('⌘K: what fits best first', same(first(await find('downl', { first: 'best' })), ['command', 'Show Downloads']) && same(first(await find('reopen closed t', { first: 'best' })), ['command', 'Reopen Closed Tab']));
  check('…a command before a setting of the same name', same(await Promise.all(['history', 'shelf', 'zoom', 'tint'].map(async (q) => first(await find(q, { first: 'best' }))[0])), ['command', 'command', 'command', 'settings']));
  check('…its shortcut in the order the Mac writes it', same((await find('reopen closed t', { first: 'best' })).rows[0].keys, ['⇧', '⌘', 'T']));
  check('…a page you go to often beats a search', same(first(await find('you', { first: 'best', complete: true })), ['go', 'youtube.com']));
  check('…words nothing fits are a search', same(first(await find('qqxz vv', { first: 'best' })), ['go', 'qqxz vv']));
  check('letters that only fit loosely are listed when nothing fits better', !names(await find('git', { first: 'best' })).includes('Highlighter') && names(await find('setings', { first: 'best' })).includes('Settings'));
  check('one letter: only where a word begins', !names(await find('g', { first: 'best' })).includes('Lisbon - Wikipedia') && names(await find('g', { first: 'best' })).includes('GitHub pull requests'));
  check('words in any order', names(await find('tab reopen', { first: 'best' })).includes('Reopen Closed Tab') && names(await find('wikipedia lisbon')).includes('Lisbon - Wikipedia'));
  check('the start of a word finds commands from the address bar too, loose letters don’t', names(await find('settings'), 'Commands').includes('Settings') && !names(await find('stgs'), 'Commands').length);
  const sum = await find('12*7+3', { first: 'best' });
  check('a sum', sum.rows[0].kind === 'answer' && sum.rows[0].title === '87' && sum.rows[0].sub === '12 × 7 + 3', JSON.stringify(sum.rows[0]));
  check('a unit', /^6\.21/.test((await find('10 km in miles')).rows.find((r) => r.kind === 'answer').title));
  const task = await find('call Anna tomorrow at 3', { first: 'best' });
  check('a time in it makes a task', task.rows[0].kind === 'task' && task.rows[0].title === 'call Anna' && /3:00/.test(task.rows[0].sub), JSON.stringify(task.rows[0]));
  check('notes, by their name and by what is in them', names(await find('packing', { first: 'best' }), 'Notes').includes('Packing list') && names(await find('suitcase', { first: 'best' }), 'Notes').includes('Packing list'));
  check('a keyword searches that engine', (await find('google.com blue shoes')).rows[0].sub === 'Search Google' && (await find('google.com blue shoes')).rows[0].title === 'blue shoes');
  const empty = await find('');
  check('before you type: the tab you were in last comes first', same(names(empty, 'Go back to'), ['GitHub pull requests', 'Trip to Lisbon']) && empty.rows.some((r) => r.kind === 'command'), JSON.stringify(names(empty, 'Go back to')));
  check('only the tabs, for ⇧⌘A', same((await find('', { only: 'tab' })).rows.map((r) => r.kind), ['tab', 'tab']) && same(names(await find('lisbon', { only: 'tab' })), ['Trip to Lisbon']));

  console.log('What it keeps to itself');
  await t.main("const p = M.createWindow({ private: true }); p.win.setOpacity(0); globalThis.priv = p; await sleep(700); return 1");
  const priv = [...(await find('lisbon', { first: 'best' }, 'priv')).rows, ...(await find('packing', { first: 'best' }, 'priv')).rows, ...(await find('', {}, 'priv')).rows, ...(await find('buy milk at 5', { first: 'best' }, 'priv')).rows];
  check('a private window: no notes, tasks, saved pages or tabs of other windows', !priv.some((r) => ['note', 'task', 'later', 'tab'].includes(r.kind)), JSON.stringify(priv.map((r) => r.kind)));
  check('…and it adds no task', (await t.main("return req('./lib/search').addTask(priv, 'x at 5')")) === null);
  await t.main('priv.win.destroy(); return 1');
  const veiled = await t.main("const S = req('./lib/sharing'); const real = S.veils; S.veils = () => true; const s = req('./lib/search'); const out = []; for (const x of ['git', 'lisbon', 'packing', '']) for (const who of [w, s.NOBODY]) out.push(...(await s.find(who, x, { first: 'best', complete: true })).rows); const p = await s.peek(w, 'tab', w.tabs[1].id); S.veils = real; return { kinds: [...new Set(out.map((r) => r.kind))], text: JSON.stringify(out), p }");
  check('while others watch your screen: only commands and your own words, the launcher too', !/GitHub|github|Lisbon -|Packing/.test(veiled.text) && !veiled.kinds.some((k) => ['tab', 'page', 'note', 'later', 'task'].includes(k)) && veiled.p === null, veiled.kinds.join());

  const slow = await t.main("const s = req('./lib/search'); const H = req('./history-db'); for (let i = 0; i < 3000; i++) H.addVisit('https://site' + i + '.example/page', 'Page number ' + i, Date.now() - i * 1000); const at = performance.now(); for (const x of ['p', 'pa', 'pag', 'page', 'page n', 'page num']) await s.find(w, x, { first: 'best', complete: true }); return (performance.now() - at) / 6");
  check('fast with thousands of pages', slow < 30, `${slow.toFixed(1)} ms a letter`);
}

async function address() {
  console.log('In the address bar');
  await visits();
  await pages('Trip to Lisbon', 'GitHub pull requests', 'Weekly numbers');
  const bar = box(t.ui, 'address', 'suggest');
  const here = await url();
  await t.main('M.focusAddress(w); await sleep(600); return 1');
  check('⌘L opens it: the tabs you were in, nothing chosen, the address kept', (await bar.rows()).length > 4 && (await bar.sel()) === null && (await bar.value()) === here, JSON.stringify(await bar.rows()));
  await t.shot('address-empty');
  await bar.press('Escape');
  check('one Esc closes it', (await t.ui("return $('suggest').hidden && address.value")) === here && (await t.until(() => t.main('return !w.overlay'))));

  check('typing finishes the address', (await bar.type('gith')) === 'github.com');
  check('…and says what Enter does', /Open/.test(await bar.foot()) && same(await bar.sel(), ['go', 'github.com']), await bar.foot());
  await t.shot('address-typed');
  await bar.press('Backspace');
  check('the first Backspace takes the completion away', (await bar.value()) === 'gith');
  await bar.press('ArrowDown');
  await bar.press('ArrowDown');
  const page = await bar.sel();
  check('arrows walk on; a page puts its address in the field', page[0] === 'page' && (await bar.value()).startsWith('https://git'), JSON.stringify([page, await bar.value()]));
  await sleep(300);
  await bar.press('ArrowUp');
  await sleep(700);
  const peek = await bar.peek();
  check('a tab shows itself beside the box', peek && peek[0] && /GitHub pull requests/.test(peek[1]), JSON.stringify(peek));
  await t.shot('address-peek');
  await bar.press('Escape');
  check('Esc keeps what you typed, a second one brings the address back', (await bar.value()) === 'gith' && (await bar.press('Escape'), (await bar.value()) === here));

  await bar.type('lisbon wiki');
  await t.shot('address-words');
  await bar.press('ArrowDown');
  const before = await bar.rows();
  await bar.press('Delete', { shiftKey: true });
  await sleep(300);
  check('⇧⌫ forgets a page', before.some(([, n]) => n === 'Lisbon - Wikipedia') && !(await bar.rows()).some(([, n]) => n === 'Lisbon - Wikipedia') && (await t.main("return !req('./history-db').pagesMatching('wikipedia').length")), JSON.stringify(before));

  await bar.type(t.at('site', '/typed'));
  await bar.press('Enter');
  check('Enter goes there', await goesTo(t.at('site', '/typed')));
  const count = await t.main('return w.tabs.length');
  await bar.type(t.at('site', '/beside'));
  await bar.press('Enter', { metaKey: true });
  check('⌘↵ opens a new tab', (await goesTo(t.at('site', '/beside'))) && (await t.main('return w.tabs.length')) === count + 1);
  await bar.type('trip');
  await bar.press('ArrowDown');
  await bar.press('Enter');
  check('choosing a tab goes to it', await goesTo(t.at('site', '/Trip%20to%20Lisbon')));
  await t.ui(`const f = address; f.focus(); f.value = ${JSON.stringify(t.at('site', '/quick'))}; f.dispatchEvent(new InputEvent('input', { inputType: 'insertText' })); f.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return 1`);
  check('Enter right after the last letter works as well', await goesTo(t.at('site', '/quick')));

  await bar.type('buy milk tomorrow at 5');
  await bar.press('Enter', { altKey: true });
  await sleep(250);
  check('⌥↵ adds a task and says so', /remind you/.test(await bar.text()) && (await t.main("return req('./lib/todo').list()[0].text")) === 'buy milk', await bar.text());
  await t.shot('address-task');
  check('…then the box goes away', await t.until(() => t.ui("return $('suggest').hidden"), 3000));
  await bar.type('9*9');
  await bar.press('ArrowDown');
  await t.ui("globalThis.copied = []; navigator.clipboard.writeText = async (x) => void copied.push(x); return 1");
  await t.shot('address-sum');
  await bar.press('Enter');
  check('an answer is copied', same(await t.ui('return copied'), ['81']) && /Copied/.test(await bar.text()));
  await t.main("globalThis.sent = []; E.ipcMain.removeHandler('box:more'); E.ipcMain.handle('box:more', (_e, text) => (sent.push(text), ['tram 28 lisbon'])); return 1");
  await t.until(() => t.ui("return $('suggest').hidden"), 3000);
  await bar.type('tram');
  check('the search engine’s own suggestions come below your words', same((await bar.rows()).slice(0, 2), [['go', 'tram'], ['search', 'tram 28 lisbon']]) && same(await bar.sel(), ['go', 'tram']));
  await t.ui('address.blur(); return 1');
  await t.main("sent.length = 0; M.runShortcutAction('command-palette', w); await sleep(400); return 1");
  await box(t.ui, 'pal-input', 'pal-box').type('secret plan');
  check('…and nothing typed in ⌘K is sent to it', (await t.main('return sent.length')) === 0);
  await t.ui('closePalette(); return 1');
  await t.main("w.chromeView.webContents.send('focus-address', false); await sleep(400); return 1");
  check('a new tab that only puts the keyboard here opens nothing', await t.until(() => t.ui("return $('suggest').hidden")));
}

async function anywhere() {
  console.log('⌘K');
  await visits();
  await t.open(t.at('site', '/Start'));
  await t.main("for (const x of [...w.tabs]) if (x.id !== tab.id) M.closeTab(w, x.id); await sleep(300); M.runShortcutAction('command-palette', w); await sleep(700); return 1");
  check('with no other tab, Enter does nothing before you type', (await box(t.ui, 'pal-input', 'pal-box').sel()) === null && (await t.ui("return !$('palette').hidden")));
  await t.ui('closePalette(); return 1');
  await t.main("M.createTab(w, 'browser://newtab/'); await sleep(300); M.closeTab(w, w.tabs[0].id); await sleep(300); return 1");
  await pages('Trip to Lisbon', 'GitHub pull requests', 'Weekly numbers');
  const k = box(t.ui, 'pal-input', 'pal-box');
  const show = (id = 'command-palette') => t.main(`M.runShortcutAction('${id}', w); await sleep(120); return 1`);
  await show();
  await t.shot('anywhere-flying');
  await sleep(900);
  check('it opens in the middle, the tab you were in chosen', same(await k.sel(), ['tab', 'GitHub pull requests']) && (await t.ui("return $('omnibox').getBoundingClientRect().width > 0 && getComputedStyle($('addrwrap')).opacity")) === '0', JSON.stringify(await k.sel()));
  check('…and shown beside it', !!(await k.peek()), JSON.stringify(await k.peek()));
  await t.shot('anywhere-empty');
  await k.press('Enter');
  check('↵ goes back to it', (await goesTo(t.at('site', '/GitHub%20pull%20requests'))) && (await t.until(() => t.main('return !w.overlay'))));
  check('…and the address bar has its field again', (await t.ui("return getComputedStyle($('omnibox')).borderColor !== 'rgba(0, 0, 0, 0)' && !document.body.classList.contains('box-out')")));

  await t.main('M.focusAddress(w); await sleep(300); return 1');
  await box(t.ui, 'address', 'suggest').type('weekly');
  await show();
  await sleep(500);
  check('what you were typing in the address bar comes along', (await k.value()) === 'weekly' && (await t.ui("return $('suggest').hidden")), await k.value());
  await show();
  check('⌘K again closes it', await t.until(() => t.ui("return $('palette').hidden")));

  await show();
  await k.type('pin or unpin');
  await t.shot('anywhere-command');
  await k.press('Enter');
  check('a command runs', await t.until(() => t.main('return tab.pinned')));
  await t.main("M.runShortcutAction('pin-tab', w); return 1");
  await show();
  await k.type('call Anna tomorrow at 3');
  await t.shot('anywhere-task');
  await k.type('g');
  await t.shot('anywhere-one-letter');
  await t.main('M.focusAddress(w); await sleep(500); return 1');
  check('⌘L brings the box back to the address bar', (await t.ui("return [$('palette').hidden, $('suggest').hidden]")).join() === 'true,false');
  await t.ui('address.blur(); return 1');

  await show('tab-search');
  await sleep(400);
  check('⇧⌘A lists the open tabs, and you can type', same((await k.rows()).map(([kind]) => kind), ['tab', 'tab']) && (await t.ui("return $('pal-input').placeholder")) === 'Search open tabs');
  await k.type('zzz');
  check('…it says when none fits', /No open tab/.test(await k.text()));
  await k.press('Escape');
  await show();
  check('the next ⌘K is about everything again', (await t.until(async () => (await k.rows()).some(([kind]) => kind === 'command'))) && /anything/.test(await t.ui("return $('pal-input').placeholder")));
  await k.press('Escape');

  await t.main("M.store.data.settings.theme = 'light'; E.nativeTheme.themeSource = 'light'; await sleep(500); return 1");
  await show();
  await k.type('git');
  await sleep(300);
  await t.shot('anywhere-light');
  await k.press('Escape');
}

async function newtab() {
  console.log('On a new tab');
  await visits();
  await pages('Trip to Lisbon', 'GitHub pull requests');
  const at = 'browser://newtab/';
  const n = box((body) => t.inPage(at, body), 'q', 'nt-box');
  await t.open(at);
  await t.until(() => t.inPage(at, "return !!document.querySelector('#nt-box .bx-list')"));
  await sleep(500);
  check('it stays closed until you want it', await t.inPage(at, "return document.getElementById('nt-box').hidden"));
  await t.main("M.runShortcutAction('command-palette', w); await sleep(700); return 1");
  check('⌘K opens the box that is there, not another one', same(await n.sel(), ['tab', 'GitHub pull requests']) && (await t.ui("return $('palette').hidden")), JSON.stringify(await n.sel()));
  await t.shot('newtab-empty', at);
  await t.main("M.runShortcutAction('command-palette', w); await sleep(200); return 1");
  check('…and closes it', await t.inPage(at, "return document.getElementById('nt-box').hidden"));
  check('typing: the same rows as the address bar', (await n.type('gith')) === 'github.com' && same(await n.rows(), (await find('gith', { complete: true })).rows.map((r) => [r.kind, r.title])));
  await t.shot('newtab-typed', at);
  await n.press('Escape');
  await t.main("E.nativeTheme.themeSource = 'light'; await sleep(400); return 1");
  await n.type('lisb');
  await sleep(300);
  await t.shot('newtab-light', at);
  await t.main("E.nativeTheme.themeSource = 'dark'; await sleep(300); return 1");
  await n.press('ArrowDown');
  await n.press('Enter');
  check('↵ on a tab switches to it', await goesTo(t.at('site', '/Trip%20to%20Lisbon')));
  await t.main("M.selectTab(w, w.tabs.at(-1).id); await sleep(300); return 1");
  check('…and leaves an empty box behind', (await n.value()) === '');
  await n.type(t.at('site', '/there'));
  await n.press('Enter', { metaKey: true }).catch(() => {}); // (the page goes away while it answers)
  check('an empty new tab is used up, even with ⌘↵', (await goesTo(t.at('site', '/there'))) && (await t.main('return w.tabs.filter((x) => /newtab/.test(x.wc.getURL())).length')) === 1);
}

async function launcher() {
  console.log('In the launcher');
  await visits();
  await pages('Trip to Lisbon', 'GitHub pull requests', 'Weekly numbers');
  const at = 'browser://ui/launcher.html';
  const l = box((body) => t.inPage(at, body), 'q', 'card');
  const L = "const L = req('./lib/launcher');";
  await t.main(`${L} L.show(); await sleep(1200); return 1`);
  await t.until(() => t.inPage(at, "return document.querySelectorAll('.bx-row').length > 3"));
  await t.shot('launcher-empty', at);
  check('it lists every tab, the last one first', same((await l.rows())[0], ['tab', 'Weekly numbers']), JSON.stringify(await l.rows()));
  check('a tab shows itself beside it', await t.until(async () => (await l.peek()) && (await l.peek())[0], 2500));
  await l.type('call Anna tomorrow at 3');
  await t.shot('launcher-task', at);
  await l.press('Enter');
  check('↵ on a sentence with a time adds a task', (await t.main("return req('./lib/todo').list()[0].text")) === 'call Anna' && /remind you/.test(await l.text()));
  await t.main(`${L} L.show(); await sleep(500); return 1`);
  await l.type('water the plants');
  await l.press('Enter', { metaKey: true });
  check('⌘↵ makes a task of anything here', (await t.main("return req('./lib/todo').list().some((x) => x.text === 'water the plants' && !x.due)")));
  await t.main(`${L} L.show(); await sleep(500); return 1`);
  const count = await t.main('return w.tabs.length');
  await l.type(t.at('site', '/far'));
  await l.press('Enter');
  check('an address opens in a tab of its own', (await goesTo(t.at('site', '/far'))) && (await t.main('return w.tabs.length')) === count + 1);
  await t.main(`${L} L.show(); await sleep(500); return 1`);
  await l.type('trip');
  await l.press('Enter');
  check('a tab comes to the front', await goesTo(t.at('site', '/Trip%20to%20Lisbon')));
  await t.main(`${L} L.show(); await sleep(400); return 1`);
  await t.inPage(at, "document.body.dispatchEvent(new MouseEvent('mousemove', { bubbles: true })); return 1");
  check('beside the box, clicks go to what is behind it', await t.main(`${L} const win = L._window(); let seen = null; const real = win.setIgnoreMouseEvents; win.setIgnoreMouseEvents = (on, o) => (seen = [on, o.forward], real.call(win, on, o)); L.through(true); return JSON.stringify(seen) === '[true,true]'`));
}

t.start();
