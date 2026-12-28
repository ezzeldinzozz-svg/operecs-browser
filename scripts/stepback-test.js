'use strict';

// Step back (lib/stepback.js, ui/room.js, lib/pictures.js): the room with every tab, finding one by
// typing, closing by flicking, Quiet, the pinch, and pictures kept over a restart. Also the one way of
// moving that panels and tabs share.
//
//   node scripts/stepback-test.js            all parts, two at a time
//   node scripts/stepback-test.js <part>     room | closing | fingers | menu | leftovers | quieting | pinching | keeping | motion | mouse
//
// Needs no network: the pages come from a small server of its own.

const fs = require('fs');
const http = require('http');
const path = require('path');
const { check, harness, realMouse, same, sleep } = require('./test-harness');

const COLORS = ['#e7dfd2', '#10131c', '#f7f7f9', '#1f2a24', '#efe3f7', '#2b1a1a'];
const site = http.createServer((q, s) => {
  const url = new URL(q.url, 'http://x');
  const n = Number(url.pathname.slice(1).replace(/\D/g, '')) || 0;
  const extra = {
    '/keeps': "<script>addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); window.zoomed = (window.zoomed || 0) + 1; } }, { passive: false })</script>",
    '/asks': '<input id="f"><script>addEventListener("beforeunload", (e) => e.preventDefault())</script>',
  }[url.pathname] || '';
  s.setHeader('content-type', 'text/html');
  s.end(`<!doctype html><title>${url.pathname === '/' ? 'Start' : url.pathname.slice(1)} page</title><meta name="theme-color" content="${COLORS[n % 6]}"><body style="margin:0;font:20px system-ui;background:${COLORS[n % 6]};color:${n % 2 ? '#eee' : '#222'}"><h1 style="margin:50px;font-size:80px">${url.pathname.slice(1)}</h1>${'<p style="margin:20px 50px">Something to read here.</p>'.repeat(60)}${extra}`);
});

const state = () => t.ui('return room.state');
const settled = () => t.until(async () => { const s = await state(); return !s.running && (s.up ? s.g > 0.99 : true); });
const press = (key, more = {}) => t.ui(`$('room-q').dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true, ...${JSON.stringify(more)} })); await sleep(30); return 1`.replace('await sleep(30);', 'await new Promise((r) => setTimeout(r, 30));'));
const type = (text) => t.ui(`$('room-q').value = ${JSON.stringify(text)}; $('room-q').dispatchEvent(new Event('input')); await new Promise((r) => setTimeout(r, 350)); return 1`);
const back = async () => (await t.main("w.chromeView.webContents.send('room:toggle'); return 1"), await t.until(async () => (await state()).out), settled());
const gone = () => t.until(async () => !(await state()).up);
const at = (title) => t.ui(`const c = [...room.cards.values()].find((c) => c.info.title === ${JSON.stringify(title)}); if (!c) return null; const r = c.face.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]`);
const tabs = () => t.main('return w.tabs.map((x) => (x.pending ? x.pending.entries[x.pending.index].title : x.wc.getTitle()))');
const active = () => t.main('return M.activeTab(w).wc.getTitle()');
async function pages(names) {
  for (const n of names) {
    await t.open(t.at('site', `/${n}`));
    await t.until(() => t.main('return !!tab.preview')); // the picture is made just after the page has loaded
  }
}
// seen so many days ago
const age = (days) => t.main(`const d = ${JSON.stringify(days)}; for (const x of w.tabs) { const k = Object.keys(d).find((n) => x.wc.getTitle() === n + ' page'); if (k) x.lastShown = Date.now() - d[k] * 86400000 - 60000; } return 1`);

async function room() {
  await pages(['a1', 'b2', 'c3', 'd4', 'e5', 'f6', 'g7', 'h8', 'i9', 'j10', 'k11', 'l12']);
  await t.main("M.runShortcutAction('step-back', w); return 1");
  check('the shortcut steps back', await t.until(async () => (await state()).out));
  await settled();
  const s = await state();
  check('every tab is in the room', s.open === (await tabs()).length, `${s.open}`);
  check('the room lies over the page, and the box has the keyboard', await t.until(() => t.ui("return document.activeElement === $('room-q') && !$('room').hidden")) && (await t.main('return w.overlay')));
  const front = await t.ui("return [...room.cards.values()].filter((c) => c.at.d === 0).sort((a, b) => a.p.x - b.p.x).map((c) => c.info.title)");
  check('the last used stand in front, the one on screen first', same(front, ['l12 page', 'k11 page', 'j10 page']), JSON.stringify(front));
  check('each has its picture', (await t.ui("return [...room.cards.values()].filter((c) => /page$/.test(c.info.title) && c.img.hidden).length")) === 0);
  check('the bars are out of sight', (await t.ui("return [getComputedStyle($('toolbar')).opacity, getComputedStyle($('tabstrip')).opacity]")).every((x) => Number(x) < 0.02));
  await t.shot('room');
  check('nothing moves once it stands (no work while you look)', !(await state()).running);

  await press('ArrowRight');
  await press('ArrowUp');
  const chosen = await t.ui("const c = [...room.cards.values()].find((c) => c.el.classList.contains('sel')); return [c.at.d, $('room-q').getAttribute('aria-activedescendant') === c.el.id]");
  check('arrow keys walk from card to card', same(chosen, [1, true]), JSON.stringify(chosen));
  for (let i = 0; i < 4; i++) await press('ArrowUp');
  check('…and through the rows behind', (await t.until(async () => (await state()).walk >= 1)));
  await press('Escape');
  check('Esc goes back to the page', (await gone()) && (await active()) === 'l12 page');
  check('…which has the keyboard again', (await t.until(() => t.main('return !w.overlay && tab.wc.isFocused()'))) || !process.env.CI, '');
  check('…and the bars are back', (await t.ui("return $('toolbar').style.opacity + $('room').hidden")) === 'true');

  await back();
  await type('d4');
  const found = await state();
  check('typing finds a tab', found.found && found.found.cards.length === 1 && found.found.at === 0, JSON.stringify(found.found));
  await press('Enter');
  check('Enter goes into it', (await gone()) && (await active()) === 'd4 page');

  await back();
  await type('pin or unpin');
  check('…a command', /Pin or Unpin Tab/.test(await t.ui("return $('room-acts').innerText")));
  await press('Enter');
  check('…which runs, and brings you back', (await gone()) && (await t.main('return tab.pinned')));
  await t.main("M.runShortcutAction('pin-tab', w); return 1");
  await back();
  const before = (await tabs()).length;
  await type(t.at('site', '/new99'));
  await press('Enter');
  check('…or an address, in a new tab that you go into', (await t.until(async () => (await active()) === 'new99 page')) && (await gone()) && (await tabs()).length === before + 1);

  await back();
  const n = (await tabs()).length;
  await t.main('M.createTab(w, "browser://newtab/"); return 1');
  check('a new tab opened from the room goes into it', (await gone()) && (await tabs()).length === n + 1);
  await back();
  await t.ui('room.toggle(); await new Promise((r) => setTimeout(r, 60)); room.toggle(); return 1');
  await settled();
  check('changing your mind halfway turns it around', (await state()).out && (await state()).g > 0.99);
  await t.ui('room.toggle(); return 1');
  await gone();

  // side by side: both pages shrink from where they are, and return there
  await t.main("const [a, b] = w.tabs.filter((x) => /^(a1|b2) page/.test(x.wc.getTitle())); M.selectTab(w, a.id); req('./lib/split').toggle(w, b.id); await sleep(700); return 1");
  await back();
  check('two pages side by side both step back', (await t.ui('return [...room.cards.values()].filter((c) => c.sharp).length')) === 2);
  await press('Escape');
  check('…and return side by side', (await gone()) && (await t.main('return w.splits.length === 1 && w.tabs.filter((x) => x.view.getVisible()).length === 2')));
}

async function closing() {
  await pages(['a1', 'b2', 'c3', 'd4', 'e5']);
  await back();
  const n = (await tabs()).length;
  const from = await at('d4 page');
  await t.drag(from, [from[0] + 20, from[1] - 190]);
  check('a page flicked up is closed', await t.until(async () => (await tabs()).length === n - 1 && !(await tabs()).includes('d4 page')));
  await sleep(150);
  await t.shot('blocks');
  check('…falls into blocks', (await state()).blocks > 0);
  check('…which the dot swallows, and counts', await t.until(async () => (await state()).blocks === 0 && (await t.ui("return $('room-n').textContent")) === String(n - 1)));
  check('the room stays', (await state()).out);
  await settled();
  let c = await at('c3 page');
  await t.until(async () => { // (the others may still be closing the gap)
    const was = c;
    await sleep(150);
    return Math.hypot((c = await at('c3 page'))[0] - was[0], c[1] - was[1]) < 0.5;
  });
  await t.drag(c, [c[0] + 60, c[1] + 30]);
  await settled();
  const c2 = await at('c3 page');
  check('one that is only moved goes back to its place', (await tabs()).includes('c3 page') && Math.hypot(c2[0] - c[0], c2[1] - c[1]) < 12, JSON.stringify([c, c2].map((p) => p.map(Math.round))));
  await t.ui("const c = [...room.cards.values()].find((c) => c.info.title === 'c3 page'); c.shut.click(); return 1");
  check('its button closes it too', await t.until(async () => !(await tabs()).includes('c3 page')));
  await t.main('M.closeActiveTabs(w); return 1');
  check('closing the page you came from leaves you in the room', (await t.until(async () => !(await tabs()).includes('e5 page'))) && (await state()).out);
  await press('Escape');
  check('…and Esc goes into the next one', (await gone()) && (await active()) !== 'e5 page', await active());

  // a page that would lose something asks first
  await pages(['asks']);
  await t.main("tab.wc.focus(); tab.wc.sendInputEvent({ type: 'mouseDown', x: 60, y: 60, button: 'left', clickCount: 1 }); tab.wc.sendInputEvent({ type: 'mouseUp', x: 60, y: 60, button: 'left', clickCount: 1 }); await sleep(200); return 1");
  await back();
  const p = await at('asks page');
  await t.drag(p, [p[0], p[1] - 200]);
  const asked = await t.until(() => t.ui("return !$('dialog').hidden && getComputedStyle($('dialog')).zIndex > getComputedStyle($('room')).zIndex"), 3000);
  check('a page with unsaved changes asks, above the room', asked);
  if (asked) {
    await t.ui("$('dlg-actions').querySelector('button:not(.primary)').click(); return 1");
    await sleep(1200);
    check('…and staying puts its card back', (await tabs()).includes('asks page') && (await t.ui("return [...room.cards.values()].some((c) => c.info.title === 'asks page' && !c.leaving)")));
  }
}

// Two fingers on the trackpad: one movement does one thing.
async function fingers() {
  const names = ['a1', 'b2', 'c3', 'd4', 'e5'];
  await pages(names);
  await back();
  // fingers going up move a page's content up, or down for people who turned "natural" scrolling off
  const up = (await t.ui('return room.state.natural')) === false ? -1 : 1;
  const flick = (sizes, side = 0) => sizes.map((s) => [Math.round(s * side), s * up]);
  const has = async (name) => (await tabs()).includes(`${name} page`);
  const rest = () => sleep(420); // the fingers are off the trackpad

  const d4 = await at('d4 page');
  await t.wheel(d4, flick([4, 7, 9, 8]));
  const lifted = await at('d4 page');
  check('a page goes along with two fingers', lifted[1] < d4[1] - 12, `${Math.round(d4[1] - lifted[1])} px`);
  await rest();
  await settled();
  const home = await at('d4 page');
  check('…and goes back when it was only a little', (await has('d4')) && Math.hypot(home[0] - d4[0], home[1] - d4[1]) < 14, JSON.stringify([d4, home].map((p) => p.map(Math.round))));

  const n = (await tabs()).length;
  const glide = [30, 26, 22, 19, 16, 14, 12, 10, 8, 7, 6, 5, 4, 3, 2, 1, 1]; // what the trackpad sends after the fingers have left
  await t.wheel(d4, flick([6, 14, 26, 38, 40, 36, ...glide]));
  check('two fingers up close it', await t.until(async () => !(await has('d4'))));
  await rest();
  check('…and only it, however long that glides on', (await tabs()).length === n - 1, JSON.stringify(await tabs()));
  await settled();

  const c3 = await at('c3 page');
  await t.wheel(c3, [...flick([5, 12, 24], 0.3), ...flick([30, 34, 30], 1.3), ...flick(glide, 1.3)]);
  check('a flick that goes a little sideways closes too', await t.until(async () => !(await has('c3'))));
  check('…and doesn’t go back in time', !(await t.ui('return past.state.on || past.state.pos < 0')));
  await rest();
  await settled();

  const left = (await tabs()).length;
  const b2 = await at('b2 page');
  await t.wheel(b2, [[0, 40.000244 * up], [0, 84.000244 * up], [0, 120.000244 * up], [0, 120.000244 * up]], 40);
  await rest();
  check('a mouse wheel closes nothing', (await tabs()).length === left);
  await t.wheel(b2, flick([-6, -14, -26, -38, -36, -20]));
  await rest();
  check('fingers going down close nothing', (await tabs()).length === left);

  await press('Escape');
  await gone();
  await pages(['f6', 'g7', 'h8', 'i9', 'j10', 'k11', 'l12', 'm13', 'n14']);
  await back();
  const many = (await tabs()).length;
  await t.wheel(await at('m13 page'), flick([20, 40, 60, 60, 40, 20]));
  check('with more pages than fit, two fingers walk through the rows', await t.until(async () => (await state()).walk >= 1));
  await rest();
  check('…and close nothing', (await tabs()).length === many);
  check('…which the foot says', /Drag up/.test(await t.ui("return $('room-tips').textContent")));
}

// A right click on a page is a right click on its tab.
async function menu() {
  await pages(['a1', 'b2', 'c3', 'd4']);
  await t.main("E.Menu.prototype.popup = function () { globalThis.menu = this; }; return 1"); // (macOS's own menu would stay open)
  await back();
  const b2 = await at('b2 page');
  const right = (type, buttons) => ({ type, x: b2[0], y: b2[1], button: 'right', buttons, clickCount: 1 });
  await t.input(right('mousePressed', 2));
  await t.input(right('mouseReleased', 0));
  const labels = await t.until(() => t.main('return globalThis.menu && globalThis.menu.items.map((i) => i.label)'));
  check('a right click on a page opens the tab’s menu', labels && ['Reload', 'Pin', 'Close', 'Close Other Tabs', 'Reopen Closed Tab'].every((l) => labels.includes(l)), JSON.stringify(labels));
  check('…and doesn’t go into it', (await state()).out);
  await t.main("menu.items.find((i) => i.label === 'Close Other Tabs').click(); return 1");
  check('Close Other Tabs leaves only that one', await t.until(async () => same(await tabs(), ['b2 page'])), JSON.stringify(await tabs()));
  check('…and the room stays, with one page in it', (await t.until(async () => (await state()).open === 1)) && (await state()).out);
  await t.until(async () => (await state()).blocks === 0);
  await settled();
  await t.shot('alone');
  await press('Escape');
  check('…and Esc goes into it', (await gone()) && (await active()) === 'b2 page', await active());
}

// Pages from another time are built from blocks. Turning back halfway must leave none of them in the room.
async function leftovers() {
  await pages(['a1', 'b2', 'c3']);
  // two of them were closed an hour ago
  await t.main("for (const x of [...w.tabs]) if (/^(a1|b2) page/.test(x.wc.getTitle())) M.closeTab(w, x.id); await sleep(400); return 1");
  await t.main("req('./lib/timeline').write(); const db = req('./history-db').connection(); const by = 3600000; db.exec('UPDATE stretches SET start = start - ' + by + ', end = CASE WHEN end IS NULL THEN NULL ELSE end - ' + by + ' END; UPDATE looks SET time = time - ' + by + '; UPDATE visits SET time = time - ' + by); return 1");
  await pages(['d4']);
  await back();
  await t.until(() => t.ui('return past.state.stretches >= 3'));
  await t.ui('past.hop(-1); return 1');
  const building = await t.until(() => t.ui('return past.state.on && room.state.blocks > 0 && [...room.cards.values()].some((c) => c.building)'));
  check('closed pages come out of the full stop, block by block', building);
  await t.ui('past.go(Date.now() + 1000); return 1');
  check('back to now before they are done', await t.until(() => t.ui('return !past.state.on')));
  check('nothing of them stays in the room', await t.until(async () => (await state()).blocks === 0, 4000), `${(await state()).blocks} blocks`);
  check('…and it comes to rest', await t.until(async () => !(await state()).running, 4000));
  await t.shot('leftovers');
}

async function quieting() {
  await pages(['a1', 'b2', 'c3', 'd4', 'e5', 'f6']);
  await t.inPage(t.at('site', '/b2'), "const i = document.createElement('input'); document.body.prepend(i); i.focus(); return 1");
  await age({ a1: 9, c3: 5, d4: 4, e5: 1 });
  const order = await tabs();
  await back();
  check('it offers the ones from days ago', (await t.ui("return $('room-quiet').textContent")) === 'Quiet the 3 from days ago', await t.ui("return $('room-quiet').textContent"));
  await t.ui("$('room-quiet').click(); return 1");
  check('they go', await t.until(async () => (await tabs()).length === order.length - 3));
  await sleep(200);
  await t.shot('quiet');
  check('…to Tab → Put Away', (await t.main("return M.store.data.tidy.length")) === 3);
  check('…and can be put back', await t.until(async () => (await t.ui("return $('room-quiet').textContent")) === 'Put them back'));
  await t.until(async () => (await state()).blocks === 0);
  await t.ui("$('room-quiet').click(); return 1");
  check('put back, each is where it was', await t.until(async () => same(await tabs(), order)), JSON.stringify(await tabs()));
  check('…asleep, as old as before, with its picture', await t.main("const x = w.tabs.find((x) => x.pending && x.pending.entries[0].title === 'a1 page'); return !!x && Date.now() - x.lastShown > 8 * 86400000 && !!x.preview"));
  check('…and nothing is left in Put Away', (await t.main('return M.store.data.tidy.length')) === 0);
  await t.until(async () => (await t.ui("return $('room-quiet').textContent")) === 'Quiet the 3 from days ago');
  await settled();
  await t.ui("room.enter([...room.cards.values()].find((c) => c.info.title === 'a1 page')); return 1");
  check('going into one that sleeps wakes it', (await gone()) && (await active()) === 'a1 page' && !(await t.main('return !!tab.pending')));
}

async function pinching() {
  await pages(['a1', 'b2', 'c3']);
  const pinch = (by, times, where = 'tab.wc', gap = 12) => t.main(`for (let i = 0; i < ${times}; i++) { ${where}.sendInputEvent({ type: 'mouseWheel', x: 300, y: 300, deltaX: 0, deltaY: ${-by}, modifiers: ['control'], canScroll: true }); await sleep(${gap}); } return 1`);
  await pinch(8, 14);
  check('fingers together on a page: the room', await t.until(async () => (await state()).out));
  await settled();
  check('…all the way', (await state()).g > 0.99);
  await pinch(-9, 14, 'w.chromeView.webContents');
  check('fingers apart: back into the page', (await gone()) && (await active()) === 'c3 page');
  await pinch(4, 3);
  check('only a little: the page comes back by itself', (await sleep(200), await gone()));
  await pinch(-8, 10);
  await sleep(300);
  check('apart on a page does nothing', !(await state()).up);
  await pages(['keeps']);
  await pinch(8, 14);
  await sleep(400);
  check('a page that zooms by itself keeps the pinch', !(await state()).up && (await t.inPage(t.at('site', '/keeps'), 'return window.zoomed')) > 5);
}

async function keeping() {
  await pages(['a1', 'b2', 'c3']);
  const dir = await t.main("return req('path').join(E.app.getPath('userData'), 'pictures')");
  const saved = await t.until(async () => fs.existsSync(dir) && fs.readdirSync(dir).filter((f) => /^[0-9a-f]{24}$/.test(f)).length === 3);
  check('each page leaves a picture in the profile', saved, fs.existsSync(dir) ? String(fs.readdirSync(dir).length) : 'no folder');
  const raw = fs.readFileSync(path.join(dir, fs.readdirSync(dir)[0]));
  check('…encrypted', !raw.includes(Buffer.from([0xff, 0xd8, 0xff])) && !raw.includes(Buffer.from('JFIF')));
  // a window that comes back from a saved session
  await t.main("w.kept = req('./lib/context'); const snap = JSON.parse(JSON.stringify(M.store.data.session.windows[0])); const x = M.createWindow({ session: snap }); await sleep(900); x.win.setOpacity(0); return 1");
  const back2 = await t.main("const x = M.windows[1]; return x.tabs.filter((t) => t.pending).map((t) => !!t.preview && t.picture.ratio > 0.2)");
  check('tabs that come back asleep have their pictures', back2.length >= 2 && back2.filter(Boolean).length >= 2, JSON.stringify(back2));
  await t.main('M.windows[1].win.destroy(); return 1');
  const n = fs.readdirSync(dir).length;
  await t.main("const p = M.createWindow({ private: true }); p.win.setOpacity(0); M.createTab(p, " + JSON.stringify(t.at('site', '/d4')) + "); await sleep(1500); const has = !!M.activeTab(p).preview; p.win.destroy(); return has");
  check('a private window leaves none', fs.readdirSync(dir).length === n);
  await t.main("await M.clearBrowsingData(w, { range: 'all', history: true }); await sleep(300); return 1");
  check('clearing the history removes them', !fs.existsSync(dir) || !fs.readdirSync(dir).length);
}

// The one way of moving that panels and tabs share (style.css, ui.js)
async function motion() {
  await pages(['a1', 'b2', 'c3', 'd4', 'e5']);
  const look = (id) => t.ui(`const s = getComputedStyle($('${id}')); return [$('${id}').hidden, s.display !== 'none', Number(s.opacity)]`);
  await t.ui("$('site').click(); return 1");
  check('a panel opens', await t.until(async () => same(await look('sitepopup'), [false, true, 1])));
  const from = await t.ui("const b = $('site').getBoundingClientRect(), p = $('sitepopup'); return [p.offsetLeft + parseFloat(getComputedStyle(p).transformOrigin), b.x + b.width / 2]");
  check('…out of its button', Math.abs(from[0] - from[1]) < 2, JSON.stringify(from));
  await t.ui('closeSitePopup(); return 1');
  const going = await t.ui("const s = getComputedStyle($('sitepopup')); return [$('sitepopup').hidden, s.display !== 'none', overlayOpen, s.pointerEvents]");
  check('closing, it is still seen on its way back', same(going, [true, true, true, 'none']), JSON.stringify(going));
  check('…and then the page is on top again', (await t.until(() => t.main('return !w.overlay'))) && (await t.until(async () => !(await look('sitepopup'))[1], 200)));
  await t.ui('await openPalette(); closePalette(); return 1');
  check('a box that is leaving takes no more typing', (await t.ui("return document.activeElement !== $('pal-input')")));
  await t.ui('await openPalette(); return 1');
  await sleep(300);
  check('opened again at once, it stays', (await t.main('return w.overlay')) && !(await look('palette'))[0]);
  await t.ui('closePalette(); return 1');
  await t.until(() => t.main('return !w.overlay'));

  await t.ui("window.nodes = tabEls(); return 1");
  const same2 = () => t.ui('const now = tabEls(); return nodes.filter((n) => now.includes(n)).length');
  const all = (await tabs()).length;
  await t.main("const x = w.tabs.find((x) => x.wc.getTitle() === 'c3 page'); M.selectTab(w, x.id); return 1");
  const slid = await t.until(() => t.ui("const a = tablist.querySelector('.tab.active .lit'); return a && a.closest('.tab').textContent.includes('c3') && (a.getAnimations().length > 0 || 'missed')"), 1500);
  check('the highlight slides to the tab you pick', slid === true, String(slid));
  check('…and no tab is made again for it', (await same2()) >= all - 1, `${await same2()} of ${all}`);
  await t.main("const x = w.tabs.find((x) => x.wc.getTitle() === 'b2 page'); M.closeTab(w, x.id); return 1");
  const ghost = await t.until(() => t.ui("return document.querySelectorAll('.tab.ghost').length || (tabEls().length < nodes.length ? 'missed' : 0)"), 1500);
  check('a closed tab is seen to go', ghost === 1, String(ghost));
  check('…and leaves nothing behind', await t.until(() => t.ui("return !document.querySelector('.tab.ghost') && !tablist.classList.contains('moving')")));
  check('the strip shows the tabs that are open, in order', same(await t.ui("return tabEls().map((e) => e.querySelector('.title').textContent)"), await tabs()));
  await t.main("const x = w.tabs.find((x) => x.wc.getTitle() === 'e5 page'); M.moveTab ? M.moveTab(w, x.id, w.tabs[1].id) : w.tabs.splice(1, 0, ...w.tabs.splice(w.tabs.indexOf(x), 1)); M.sendTabs(w); return 1");
  check('…also after one has moved', await t.until(async () => same(await t.ui("return tabEls().map((e) => e.querySelector('.title').textContent)"), await tabs())), JSON.stringify(await tabs()));
  await sleep(500);
  check('…each at rest in its own place', await t.ui("const x = tabEls().map((e) => e.getBoundingClientRect()); return x.every((r, i) => !i || r.left >= x[i - 1].right - 1) && !tabEls().some((e) => e.getAnimations().some((a) => a.id === 'glide' && a.playState === 'running'))"));
}

// Real AppKit mouse events: what drags the window must not swallow clicks in the room, nor the other way around.
async function mouse() {
  const addon = realMouse();
  await pages(['a1', 'b2', 'c3', 'd4', 'e5', 'f6', 'g7', 'h8', 'i9', 'j10']);
  await t.main("w.win.setIgnoreMouseEvents(false); return 1");
  const h = await t.main('return w.win.getContentSize()[1]');
  const real = async ([x, y]) => t.main(`const { tap } = req(${JSON.stringify(addon)}); const hn = w.win.getNativeWindowHandle(); const p = [${Math.round(x)}, ${Math.round(y)}]; tap(hn, 0, ...p); await sleep(90); const r = tap(hn, 1, ...p); await sleep(60); return r`);
  const button = await t.ui("const r = $('stepback').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]");
  await real(button);
  check('the button at the end of the tabs steps back', await t.until(async () => (await state()).out));
  await settled();
  const [box] = await t.ui("const r = $('room-box').getBoundingClientRect(); return [[r.x + r.width / 2, r.y + 8]]");
  const was = await t.main('return w.win.getPosition()');
  await real(box);
  check('the box takes a click where the toolbar was', (await state()).out && same(was, await t.main('return w.win.getPosition()')));
  const far = await t.ui("const c = [...room.cards.values()].filter((c) => c.at.d >= 1 && c.at.o > 0.3).pop(); const r = c.face.getBoundingClientRect(); return [c.info.title, [r.x + r.width / 2, r.y + r.height / 2]]");
  await real(far[1]);
  check('a card far back takes one too', (await gone()) && (await active()) === far[0], `${far[0]} at ${far[1].map(Math.round)} of ${h}`);
}

const t = harness({ file: __filename, parts: { room, closing, fingers, menu, leftovers, quieting, pinching, keeping, motion, mouse }, ports: 8860, site });
t.start();
