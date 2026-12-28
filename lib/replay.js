'use strict';

// Record and replay: do something on a site once, and one key does it again (⌃⌥1 to ⌃⌥9), or a routine
// does (lib/routines.js). The page's side, page-tools/replay.js, writes down what was clicked and typed
// and finds it again; the clicks and keys of a replay are real ones, sent from here. Passwords and card
// numbers are never written down: a replay waits while you (or your saved passwords) fill them in.
// Names from main.js are reached through M (lib/context.js).
//
// store.data.replays: [{ id, name, url, key: 1–9 | null, made, used, steps }]. A step: { do: 'go' | 'click'
// | 'type' | 'choose' | 'key', find: what it is done to (describe() in page-tools/replay.js), name, value,
// ask: 'ask' | 'date' | 'copied' | 'secret' (where the value comes from; none: the same each time), stop }.

const { clipboard } = require('electron');
const historyDb = require('../history-db');
const pagetools = require('./pagetools');
const { awake, untraced } = require('./tabs');
const { internalName, isWeb, siteOf } = require('./urls');
const M = require('./context');

const MOST = 200; // recordings
const LONG = 400; // steps in one
const DO = ['go', 'click', 'type', 'choose', 'key'];
const ASK = ['ask', 'date', 'copied', 'secret'];
const pause = (ms) => new Promise((r) => setTimeout(r, ms));
const cut = (v, n) => String(v ?? '').slice(0, n);
const list = () => (M.store.data.replays ||= []);
const find = (id) => list().find((r) => r.id === id) || null;

let taking = null; // the recording being made: { tab, url, steps, acted, off }
let playing = null; // { id, rec, tab, w, i, at, told, over }

// ---- steps

function cleanFind(f) {
  if (!f || typeof f !== 'object' || typeof f.css !== 'string' || !f.css) return null;
  return { css: cut(f.css, 1500), marks: (Array.isArray(f.marks) ? f.marks : []).slice(0, 4).map((m) => cut(m, 400)), tag: cut(f.tag, 40), role: cut(f.role, 40), name: cut(f.name, 80), kind: cut(f.kind, 20) };
}
function cleanStep(s) {
  if (!s || typeof s !== 'object' || !DO.includes(s.do)) return null;
  const at = cleanFind(s.find);
  if (s.do === 'go') return isWeb(s.url) ? { do: 'go', url: cut(s.url, 4000), name: siteOf(s.url).replace(/^www\./, '') } : null;
  if (!at && s.do !== 'key') return null;
  const ask = ASK.includes(s.ask) ? s.ask : null;
  return {
    do: s.do, name: cut(s.name, 80), ...(at ? { find: at } : {}),
    ...(s.do === 'type' || s.do === 'choose' ? { value: ask === 'secret' ? '' : cut(s.value, 4000) } : {}), ...(s.do === 'choose' ? { label: cut(s.label, 80) } : {}),
    ...(s.do === 'key' ? { key: cut(s.key, 20), ...(s.shift === true ? { shift: true } : {}), ...(s.ctrl === true ? { ctrl: true } : {}), ...(s.alt === true ? { alt: true } : {}) } : {}),
    ...(typeof s.kind === 'string' ? { kind: cut(s.kind, 20) } : {}), ...(ask ? { ask } : {}), ...(s.stop === true || s.risky === true ? { stop: true } : {}),
  };
}

function changed() {
  M.store.save();
  M.buildMenu(); // (their names are in it)
  M.sendAll();
  for (const t of M.allTabs()) if (awake(t) && internalName(t.wc.getURL()) === 'routines') t.wc.send('routines:changed');
}

// ---- recording

const recording = (w) => !!taking && (!w || taking.tab.w === w);
function record(w) {
  if (taking) return finish(taking.steps.length > 0);
  if (playing) return stop();
  const tab = M.activeTab(w);
  if (!awake(tab) || !isWeb(tab.wc.getURL())) return M.say(w, 'Open the page to record on first');
  if (untraced(tab) || w.app || w.agent) return M.say(w, 'Nothing is written down here');
  taking = { url: tab.wc.getURL(), steps: [], acted: Date.now(), tab: null, off: null };
  watch(tab);
  M.sendTabs(w);
}
// The tab the recording goes on in; a click may open another
function watch(tab) {
  if (taking.off) taking.off();
  const { wc } = tab;
  taking.tab = tab;
  const begin = () => { if (taking && taking.tab === tab) pagetools.start(wc, 'recorder', { steps: taking.steps.slice(-40).map((s) => ({ ...s })) }).catch(() => {}); };
  const ready = () => { if (isWeb(wc.getURL())) begin(); };
  const moved = (d) => {
    // gone somewhere by the address bar, a bookmark or Back; what follows from a click comes by itself
    if (!d.isMainFrame || d.isSameDocument || !taking || Date.now() - taking.acted < 2500 || !isWeb(d.url)) return;
    const last = taking.steps.at(-1);
    if (last && last.do === 'go') taking.steps.pop(); // (on the way to somewhere else)
    if (taking.steps.length) taking.steps.push(cleanStep({ do: 'go', url: d.url }));
    else taking.url = d.url;
  };
  const gone = () => { if (taking && taking.tab === tab) finish(taking.steps.length > 0, true); };
  wc.on('dom-ready', ready);
  wc.on('did-start-navigation', moved);
  wc.once('destroyed', gone);
  taking.off = () => { wc.off('dom-ready', ready); wc.off('did-start-navigation', moved); wc.off('destroyed', gone); if (!wc.isDestroyed()) pagetools.stop(wc, 'recorder'); };
  begin();
}
// A click opened a new tab: recording and replaying go on there
function followed(tab, opener) {
  if (!opener || tab.burner) return;
  if (taking && taking.tab === opener && Date.now() - taking.acted < 2500) watch(tab);
  if (playing && playing.tab === opener) playing.tab = tab;
}

function heard(tab, step, again) {
  if (!taking || taking.tab !== tab) return;
  const next = cleanStep(step);
  if (!next) return;
  taking.acted = Date.now();
  if (again && taking.steps.length) taking.steps[taking.steps.length - 1] = next;
  else if (taking.steps.length < LONG) taking.steps.push(next);
}
function undo(tab) {
  if (!taking || taking.tab !== tab) return;
  taking.steps.pop();
  taking.acted = Date.now();
  tab.wc.send('replay:steps', taking.steps.slice(-40));
}
const freeKey = () => [1, 2, 3, 4, 5, 6, 7, 8, 9].find((k) => !list().some((r) => r.key === k)) || null;
const keyText = (key) => { const acc = key && M.getShortcutAccelerator(`replay-${key}`, `Ctrl+Alt+${key}`); return acc ? acc.split('+').map((k) => ({ ctrl: '⌃', alt: '⌥', shift: '⇧', cmdorctrl: '⌘', cmd: '⌘' })[k.toLowerCase()] || k) : null; };

function finish(keep, quiet = false) {
  const t = taking;
  if (!t) return null;
  taking = null;
  t.off();
  if (M.liveWindow(t.tab.w)) M.sendTabs(t.tab.w);
  if (!keep || !t.steps.length || list().length >= MOST) return null;
  const title = !t.tab.wc.isDestroyed() ? t.tab.wc.getTitle() : '';
  // named after the last thing pressed, which is usually what it was all for
  const last = t.steps.findLast((s) => s.do === 'click' && s.name && s.name.length < 34);
  const rec = { id: `p-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: cut((last && last.name) || title || siteOf(t.url), 60), url: t.url, key: freeKey(), made: Date.now(), used: 0, steps: t.steps };
  list().unshift(rec);
  changed();
  if (!quiet && awake(t.tab) && isWeb(t.tab.wc.getURL())) pagetools.start(t.tab.wc, 'recorded', { id: rec.id, name: rec.name, key: keyText(rec.key), n: rec.steps.length }).catch(() => {});
  return rec;
}
function named(tab, id, name, then) {
  const rec = find(id);
  if (!rec) return;
  if (String(name || '').trim()) rec.name = cut(String(name).trim(), 60);
  changed();
  if (then === 'play') play(id, { w: tab.w }).catch(() => {});
  if (then === 'steps') M.openInternalPage(tab.w, 'routines', `#${id}`);
}

// ---- replaying

// The day a recording was made, written as it was typed then: "28/12/2026" is typed as today's date
function today(value, made, now = new Date()) {
  const was = new Date(made);
  const two = (n) => String(n).padStart(2, '0');
  const month = (d, style) => d.toLocaleDateString('en-US', { month: style });
  const FORMATS = [
    (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, (d) => `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`, (d) => `${two(d.getMonth() + 1)}/${two(d.getDate())}/${d.getFullYear()}`,
    (d) => `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`, (d) => `${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()}`, (d) => `${two(d.getDate())}.${two(d.getMonth() + 1)}.${d.getFullYear()}`, (d) => `${two(d.getDate())}-${two(d.getMonth() + 1)}-${d.getFullYear()}`,
    (d) => `${month(d, 'short')} ${d.getDate()}, ${d.getFullYear()}`, (d) => `${month(d, 'long')} ${d.getDate()}, ${d.getFullYear()}`, (d) => `${d.getDate()} ${month(d, 'long')} ${d.getFullYear()}`, (d) => `${d.getDate()} ${month(d, 'short')} ${d.getFullYear()}`,
  ];
  return (FORMATS.find((f) => f(was) === String(value).trim()) || FORMATS[0])(now);
}

async function loaded(tab, ms = 20000) {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (tab.wc.isDestroyed()) return false;
    if (!tab.wc.isLoadingMainFrame() && isWeb(tab.wc.getURL())) return true;
    await pause(60);
  }
  return isWeb(tab.wc.getURL());
}
// A question to the page: asked again when the page left while it was thinking
async function ask(run, name, options) {
  for (let tries = 0; tries < 4 && !run.over; tries++) {
    const { tab } = run;
    if (!(await loaded(tab)) || run.over) return null;
    let left;
    const gone = new Promise((r) => { left = (d) => { if (!d || (d.isMainFrame && !d.isSameDocument)) r('left'); }; tab.wc.on('did-start-navigation', left); });
    const moved = (async () => { while (!run.over && run.tab === tab && !tab.wc.isDestroyed()) await pause(80); return 'left'; })(); // (another tab took over, or it was stopped)
    const answer = await Promise.race([pagetools.ask(tab.wc, name, options).then((v) => ({ v }), () => 'left'), gone, moved]);
    if (!tab.wc.isDestroyed()) tab.wc.off('did-start-navigation', left);
    if (answer !== 'left') return answer.v;
    await pause(120);
  }
  return null;
}

const inFront = (run) => run.tab.w.activeId === run.tab.id && M.liveWindow(run.tab.w) && run.tab.w.win.isVisible() && !run.tab.w.overlay;
async function click(run, { x, y }) {
  const { wc } = run.tab;
  if (!inFront(run)) return ask(run, 'replay-press', {});
  const k = wc.getZoomFactor();
  const at = { x: Math.round(x * k), y: Math.round(y * k) };
  wc.sendInputEvent({ type: 'mouseMove', ...at });
  await pause(24);
  wc.sendInputEvent({ type: 'mouseDown', ...at, button: 'left', clickCount: 1 });
  await pause(18);
  wc.sendInputEvent({ type: 'mouseUp', ...at, button: 'left', clickCount: 1 });
}
async function press(wc, { key, shift, ctrl, alt }) {
  const keyCode = { ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Enter: 'Return' }[key] || key;
  const modifiers = [shift && 'shift', ctrl && 'control', alt && 'alt'].filter(Boolean);
  wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
  if (key === 'Enter' || (key.length === 1 && !ctrl && !alt)) wc.sendInputEvent({ type: 'char', keyCode: key === 'Enter' ? '\r' : key, modifiers });
  wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
  await pause(30);
}
async function write(run, value) {
  const { wc } = run.tab;
  await pause(40);
  wc.selectAll();
  await pause(20);
  if (!value) return wc.delete();
  // in a few pieces, as if it was written: lists that suggest something wake up
  const bits = value.length > 60 ? [value] : value.match(/[\s\S]{1,3}/gu);
  for (const bit of bits) {
    if (run.over) return;
    await wc.insertText(bit);
    await pause(bits.length > 1 ? 22 : 0);
  }
}

// One step → false when the replay is over
async function step(run, s, given) {
  if (s.do === 'go') {
    run.at = null;
    await run.tab.wc.loadURL(s.url).catch(() => {});
    return !run.over;
  }
  const spot = await ask(run, 'replay-next', { step: s, i: run.i, n: run.rec.steps.length, at: run.at });
  if (run.over || !spot) return false;
  if (spot.over) return spot.over === 'skip';
  if (spot.learned) {
    s.find = cleanFind(spot.learned) || s.find;
    run.learned = true;
  }
  if (spot.done || spot.clicked) return true;
  run.acted = Date.now();
  if (s.do === 'key') {
    if (s.find && spot.real === false) await click(run, spot);
    await press(run.tab.wc, s);
  } else {
    run.at = [spot.x, spot.y];
    const value = given ?? s.value;
    if (s.do !== 'choose') await click(run, spot);
    if (s.do === 'type' && spot.real && inFront(run)) await write(run, value);
    if ((s.do === 'type' || s.do === 'choose') && !run.over) await ask(run, 'replay-put', { value });
  }
  await pause(60);
  return !run.over;
}

async function play(id, { w } = {}) {
  if (playing) return stop();
  if (taking) finish(false);
  const rec = find(id);
  if (!rec) return false;
  w = w && M.liveWindow(w) && !w.private && !w.app && !w.agent ? w : M.showBrowser();
  const here = M.activeTab(w);
  const run = (playing = { id, rec, w, tab: here, i: 0, at: null, over: null, began: Date.now() });
  const same = awake(here) && here.wc.getURL().replace(/#.*$/, '') === rec.url.replace(/#.*$/, '');
  // on its page already, or on an empty one: there; else beside what you are reading
  if (!same && awake(here) && !here.burner && internalName(here.wc.getURL()) === 'newtab') here.wc.loadURL(rec.url).catch(() => {});
  else if (!same || here.burner) run.tab = M.createTab(w, rec.url, { after: here });
  M.sendTabs(w);
  try {
    if (!same) await pause(150);
    const steps = rec.steps;
    const wanted = steps.map((s, i) => ({ s, i })).filter(({ s }) => s.ask === 'ask').map(({ s, i }) => ({ i, name: s.name, value: s.value }));
    const given = {};
    if (wanted.length) {
      const answers = await ask(run, 'replay-questions', { list: wanted, name: rec.name, n: steps.length });
      if (!answers) return end(run, 'stop');
      for (const { i } of wanted) given[i] = cut(answers[i], 4000);
    }
    steps.forEach((s, i) => {
      if (s.ask === 'date') given[i] = today(s.value, rec.made);
      if (s.ask === 'copied') given[i] = cut(clipboard.readText(), 4000);
    });
    for (; run.i < steps.length; run.i++) {
      if (!(await step(run, steps[run.i], given[run.i]))) return end(run, run.over || 'stop');
      if (run.took) {
        run.took = false;
        if ((await ask(run, 'replay-paused', {})) !== 'go') return end(run, 'stop');
      }
    }
    return end(run, 'done');
  } catch (err) {
    console.error('replay:', err);
    return end(run, 'stop');
  }
}
async function end(run, how) {
  if (playing !== run) return false;
  playing = null;
  run.over ||= how;
  const done = how === 'done';
  if (done) {
    run.rec.used = Date.now();
    run.rec.runs = (run.rec.runs || 0) + 1;
  }
  if (done || run.learned) changed();
  if (M.liveWindow(run.w)) M.sendTabs(run.w);
  const { tab } = run;
  if (awake(tab) && isWeb(tab.wc.getURL())) {
    if (done) await loaded(tab, 6000);
    const s = Math.max(1, Math.round((Date.now() - run.began) / 1000));
    pagetools.ask(tab.wc, 'replay-end', { text: done ? `${run.rec.name}: done in ${s} s` : 'Stopped', good: done }).catch(() => {});
  }
  return done;
}
function stop() {
  if (playing) playing.over = 'stop';
  return false;
}
// From the page: the Stop button or Escape, or a click of your own
function told(tab, what) {
  if (!playing || playing.tab !== tab) return;
  if (what === 'stop') stop();
  else if (what === 'took' && Date.now() - (playing.acted || 0) > 40) playing.took = true;
}

// ---- for the page of routines, the menus and the keys

const summary = (r) => ({ ...r, site: siteOf(r.url).replace(/^www\./, ''), icon: historyDb.siteIcon(siteOf(r.url)) || '', keys: keyText(r.key) });
const byKey = (key, w) => {
  const rec = list().find((r) => r.key === key);
  if (rec) return play(rec.id, { w });
  M.say(w, `Nothing is recorded for ${(keyText(key) || [key]).join('')} yet`);
  return false;
};
function update(id, changes = {}) {
  const rec = find(id);
  if (!rec) return;
  if (typeof changes.name === 'string' && changes.name.trim()) rec.name = cut(changes.name.trim(), 60);
  if (changes.key === null || (Number.isInteger(changes.key) && changes.key > 0 && changes.key < 10)) {
    for (const r of list()) if (changes.key && r.key === changes.key) r.key = rec.key; // the two change places
    rec.key = changes.key;
  }
  if (Array.isArray(changes.steps)) {
    const steps = changes.steps.slice(0, LONG).map(cleanStep).filter(Boolean);
    if (steps.length) rec.steps = steps;
  }
  changed();
}
function remove(id) {
  if (playing && playing.id === id) stop();
  M.store.data.replays = list().filter((r) => r.id !== id);
  for (const r of M.store.data.routines || []) if (r.replay === id) r.replay = null;
  changed();
}
const state = (w) => (taking && taking.tab.w === w ? { recording: taking.tab.id } : playing && playing.w === w ? { playing: playing.tab.id } : null);

// From an export (lib/backup.js): the ones that aren't here. A key that is taken stays with who has it.
function restored(items) {
  let n = 0;
  for (const r of items) {
    if (!r || !/^p-\w{4,40}$/.test(r.id) || find(r.id) || !isWeb(r.url) || !Array.isArray(r.steps) || list().length >= MOST) continue;
    const steps = r.steps.slice(0, LONG).map(cleanStep).filter(Boolean);
    if (!steps.length) continue;
    const key = Number.isInteger(r.key) && r.key >= 1 && r.key <= 9 && !list().some((x) => x.key === r.key) ? r.key : null;
    list().push({ id: r.id, name: cut(r.name, 60) || siteOf(r.url), url: cut(r.url, 4000), key, made: r.made > 0 ? r.made : Date.now(), used: r.used > 0 ? r.used : 0, steps });
    n++;
  }
  if (n) changed();
  return n;
}

module.exports = { byKey, cleanStep, find, finish, followed, heard, list, named, play, record, recording, remove, restored, state, stop, summary, today, told, undo, update };
