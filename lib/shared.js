'use strict';

// Spaces several people share: everyone who has the link sees the same tabs, in the same order and
// groups, and who is on which. A shared space is a chain of its own on the sync server (as in sync.js),
// closed with a secret that is only in the link: the server can't read any of it (lib/vault.js).
//
//   store.data.shared: [{ id, name, title, key, me, mine, seq, since, recs, out, news }]
//     id: its chain; name: what the space is called here (title: for everyone); key: the secret, closed
//     by the keychain; recs: every record as last known; out: the ones still to send; news: what the
//     others did
//   store.data.sharedMe: { name, color }   what the others see of you
//
// Records { t, k, m, v | d }: the later one wins (m: when, in ms).
//   tab   { url, title, pos, g, by }       pos: its place among the others; by: who took it there
//   grp   { name, color }                  a tab group
//   who   { name, color }                  someone who has the space
//   space { name, look }
//   icon  { icon }                         a site's icon (k: the site), for those who never went there
//
// Live messages, stored nowhere: { t: 'here', id, tab, away }, { t: 'at', … } (a pointer on a page two
// people look at), { t: 'come', id, tab } ("have a look at this").
//
// In a tab: tab.shared = { id, k } (its space and record), tab.own (in the space, but only yours),
// tab.sharedUrl (the address last sent or taken over), tab.news (what someone did to it while you
// were reading it, for you to decide).

const { execFile } = require('child_process');
const crypto = require('crypto');
const os = require('os');
const { clipboard, net, powerMonitor, safeStorage, ShareMenu, app } = require('electron');
const { DEFAULT_SERVER, keychainReady } = require('../sync');
const { isWeb, siteOf } = require('./urls');
const { pageOf } = require('./tabs');
const { stream } = require('./stream');
const { vault } = require('./vault');
const memory = require('./memory');
const pagetools = require('./pagetools');
const spaces = require('./spaces');
const M = require('./context');

const SERVER = (!app.isPackaged && process.env.OPERECS_SPACE_SERVER) || DEFAULT_SERVER;
const LABEL = 'operecs-space-v1';
const COLORS = ['#8f63ff', '#ff7452', '#1fa971', '#2f8fe5', '#e0508f', '#c98a10', '#0fa596', '#7a869a'];
const HOME = 'Default'; // everything opens there: never shared itself
const STEP = 1024; // between two neighbors' places
const AWAY = 180; // s without touching the computer
const POLL = 10000; // while the server has no live line
const NEWS = 40;

const list = () => (M.store.data.shared ||= []);
const named = (name) => list().find((s) => s.name === name) || null;
const rooms = new Map(); // id -> { s, v, link, line, online, live, people, … }
const clip = (v, n) => String(v ?? '').replace(/[\p{Cc}\u200b-\u200f\u202a-\u202e\u2066-\u2069]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const newId = () => crypto.randomBytes(16).toString('hex');

// ---- you, as the others see you

// taken: colors others have
function myself(taken = []) {
  const free = COLORS.filter((c) => !taken.includes(c));
  const { sharedMe } = M.store.data;
  if (sharedMe) return sharedMe;
  return { name: ownName || clip(os.userInfo().username.replace(/[._-]+/g, ' ').replace(/\b\p{L}/gu, (c) => c.toUpperCase()), 40), color: free[0] || COLORS[0] };
}
let ownName = ''; // your first name, as macOS knows it: only a suggestion, nobody gets it before you share
function askName() {
  if (process.platform === 'darwin') execFile('/usr/bin/id', ['-F'], (err, out) => { if (!err) ownName = clip(out, 80).split(' ')[0].slice(0, 40); });
}
function setMe({ name, color } = {}) {
  const me = myself();
  M.store.data.sharedMe = { name: clip(name, 40) || me.name, color: COLORS.includes(color) ? color : me.color };
  for (const r of rooms.values()) put(r, 'who', r.s.me, M.store.data.sharedMe);
  M.store.save();
  show();
}

// ---- links

const LINK = new RegExp(`^${SERVER.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/space/?#([\\w-]{43})$`);
// The page that asks whether to come in, for a link to a shared space
function inviteFor(url) {
  const m = LINK.exec(String(url || '').trim()) || /^operecs:\/\/space\/?#([\w-]{43})$/.exec(String(url || '').trim()); // (from the web page, in another browser)
  return m ? `browser://join/#${m[1]}` : null;
}
const isInvite = (url) => /^browser:\/\/join\/#[\w-]{43}$/.test(url);
const secretOf = (code) => (/^[\w-]{43}$/.test(String(code)) ? Buffer.from(code, 'base64url') : null);

// ---- talking to the server

async function ask(v, method, path, body) {
  const res = await net.fetch(`${SERVER}/v1/chains/${v.chain}${path}`, {
    method,
    headers: { authorization: `Bearer ${v.token}`, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
    credentials: 'omit',
  });
  if (res.status === 204) return null;
  if (res.status === 410) throw Object.assign(new Error('gone'), { gone: true });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || `The server answered ${res.status}.`), { status: res.status });
  return json;
}
const GROUP = /^[\w-]{1,60}$/;
const num = (n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) < 1e12;
// Everything that arrives was made by someone else's browser: only what is as it should be counts
const SHAPES = {
  tab: (v) => isWeb(v.url) && v.url.length <= 4096 && num(v.pos) && { url: v.url, title: clip(v.title, 300), pos: v.pos, g: GROUP.test(v.g) ? v.g : null, by: clip(v.by, 64) },
  grp: (v) => ({ name: clip(v.name, 32) || 'Group', color: M.GROUP_COLORS[v.color] ? v.color : 'violet' }),
  who: (v) => ({ name: clip(v.name, 40) || 'Someone', color: COLORS.includes(v.color) ? v.color : COLORS[0] }),
  space: (v) => clip(v.name, 40) && { name: clip(v.name, 40), look: spaces.clean(v.look && { ...v.look, image: undefined }) ?? null },
  icon: (v) => /^data:image\/(png|jpeg|webp|gif|x-icon|vnd\.microsoft\.icon|svg\+xml);base64,[A-Za-z0-9+/=]+$/.test(v.icon) && v.icon.length <= 24000 && { icon: v.icon },
};
function read(v, { id, blob }) {
  const rec = v.open(id, blob);
  if (!rec || typeof rec.k !== 'string' || rec.k.length > 260 || !Object.hasOwn(SHAPES, rec.t) || !(rec.m > 0 && rec.m < 1e14)) return null;
  if (v.id(rec.t, rec.k) !== id) return null; // moved to another id
  if (rec.d) return { key: `${rec.t}\n${rec.k}`, rec: { m: rec.m, d: true, ...(rec.by ? { by: clip(rec.by, 64) } : {}) } };
  const value = rec.v && typeof rec.v === 'object' && SHAPES[rec.t](rec.v);
  return value ? { key: `${rec.t}\n${rec.k}`, rec: { m: rec.m, v: value } } : null;
}

// ---- records of ours

const now = (old) => Math.max(Date.now(), old ? old.m + 1 : 0);
function put(r, t, k, v) {
  const key = `${t}\n${k}`;
  const old = r.s.recs[key];
  if (v ? old && JSON.stringify(old.v) === JSON.stringify(v) : !old || old.d) return;
  r.s.recs[key] = v ? { m: now(old), v } : { m: now(old), d: true, by: r.s.me };
  if (!r.s.out.includes(key)) r.s.out.push(key);
  M.store.save();
  clearTimeout(r.sendTimer);
  r.sendTimer = setTimeout(() => send(r), 90);
}
async function send(r) {
  if (r.sending || r.over || !r.s.out.length) return;
  r.sending = true;
  clearTimeout(r.sendTimer);
  const { s, v } = r;
  const sent = s.out.slice(0, 400).map((key) => [key, s.recs[key]]);
  let wait = 0;
  try {
    const records = sent.map(([key, rec]) => {
      const [t, k] = key.split('\n');
      return { id: v.id(t, k), blob: v.seal(v.id(t, k), { t, k, ...rec }) };
    });
    const { seq } = await ask(v, 'PUT', `/records?me=${s.me}`, { records });
    s.out = s.out.filter((key) => !sent.some(([k, rec]) => k === key && s.recs[k] === rec));
    if (seq === s.seq + sent.length) s.seq = seq; // nobody else's came in between
    M.store.save();
    r.tries = 0;
  } catch (err) {
    if (err.gone) return void ended(r);
    r.tries = (r.tries || 0) + 1;
    wait = Math.min(60000, 1500 * 2 ** r.tries);
  } finally {
    r.sending = false;
  }
  if (s.out.length) r.sendTimer = setTimeout(() => send(r), wait);
}

// ---- records of the others

async function pull(r) {
  if (r.over) return;
  if (r.pulling) return void (r.more = true);
  r.pulling = true;
  try {
    for (let more = true; more; ) {
      const got = await ask(r.v, 'GET', `/records?since=${r.s.seq}&limit=1000`);
      if (r.over) return;
      take(r, got.records, got.seq);
      more = got.more;
    }
  } catch (err) {
    if (err.gone) ended(r);
  } finally {
    r.pulling = false;
    if (r.more) {
      r.more = false;
      pull(r);
    }
  }
}
function take(r, records, seq) {
  const { s } = r;
  const changes = [];
  for (const raw of records) {
    const got = read(r.v, raw);
    if (!got) continue;
    const old = s.recs[got.key];
    if (old && (old.m > got.rec.m || (old.m === got.rec.m && JSON.stringify(old) >= JSON.stringify(got.rec)))) continue;
    s.recs[got.key] = got.rec;
    s.out = s.out.filter((k) => k !== got.key); // ours was older
    changes.push({ key: got.key, old, rec: got.rec });
  }
  s.seq = seq;
  M.store.save();
  if (changes.length) arrange(r, changes);
}

// ---- its tabs here

const usual = (w) => !w.private && !w.app && !w.agent && M.liveWindow(w);
const inside = (tab, s) => usual(tab.w) && !tab.burner && !tab.wc.isDestroyed() && (tab.pinned ? !!tab.shared && tab.shared.id === s.id : (tab.workspace || HOME) === s.name);
const tabsOf = (s) => M.windows.filter(usual).flatMap((w) => w.tabs.filter((t) => t.shared && t.shared.id === s.id));
const tabFor = (s, k) => tabsOf(s).find((t) => t.shared.k === k) || null;
// The one window its tabs are in
const homeOf = (s) => (tabsOf(s)[0] || {}).w || M.windows.find((w) => usual(w) && (w.activeWorkspace || HOME) === s.name) || null;
const recOf = (s, k) => s.recs[`tab\n${k}`];
const alive = (s, t) => Object.entries(s.recs).filter(([key, rec]) => key.startsWith(`${t}\n`) && rec.v).map(([key, rec]) => ({ k: key.slice(t.length + 1), ...rec.v }));
const whoIs = (r, id) => (r.s.recs[`who\n${id}`] || {}).v || { name: 'Someone', color: COLORS[7] };
// A place in the browser where someone is in the middle of something: nothing there changes by itself
const busy = async (tab) => M.onScreen(tab) || !!M.captureState(tab) || (!tab.pending && (tab.wc.isCurrentlyAudible() || tab.wc.isDevToolsOpened() || (await memory.typedIn(tab))));

function group(w, r, g) {
  const v = g && (r.s.recs[`grp\n${g}`] || {}).v;
  if (!v) return null;
  w.groups ||= [];
  const have = w.groups.find((x) => x.id === g);
  if (have) Object.assign(have, v);
  else w.groups.push({ id: g, ...v, collapsed: false });
  return g;
}
function make(w, r, { k, url, title, g }) {
  const tab = M.createTab(w, url, {
    background: true, lazy: true, // asleep: nothing loads until you open it
    history: { entries: [{ url, title: title || url }], index: 0, workspace: r.s.name, shared: { id: r.s.id, k } },
  });
  tab.groupId = group(w, r, g);
  tab.favicon = iconOf(r, url);
  return tab;
}
const iconOf = (r, url) => ((r.s.recs[`icon\n${siteOf(url)}`] || {}).v || {}).icon || '';
// The space is opened in a window: its tabs, if they aren't in one yet
function fill(w, name) {
  const s = named(name);
  const r = s && rooms.get(s.id);
  if (!r || !usual(w)) return;
  const home = homeOf(s);
  if (home && home !== w && tabsOf(s).length) return;
  r.busy = true;
  for (const v of alive(s, 'tab').sort((a, b) => a.pos - b.pos)) if (!tabFor(s, v.k)) make(w, r, v);
  order(w, r);
  r.busy = false;
}
// Where the space is already open, if that is another window
function elsewhere(w, name) {
  const s = named(name);
  const home = s && usual(w) && homeOf(s);
  return home && home !== w && tabsOf(s).length ? home : null;
}
// The tabs of the space take their shared order; everything else in the strip stays where it is
function order(w, r) {
  const at = w.tabs.flatMap((t, i) => (t.shared && t.shared.id === r.s.id && !t.pinned && recOf(r.s, t.shared.k)?.v ? [i] : []));
  const sorted = at.map((i) => w.tabs[i]).sort((a, b) => recOf(r.s, a.shared.k).v.pos - recOf(r.s, b.shared.k).v.pos);
  at.forEach((i, n) => { w.tabs[i] = sorted[n]; });
  M.normalizeOrder(w);
}

// What the others changed, done here too
function arrange(r, changes) {
  const { s } = r;
  const w = homeOf(s);
  const first = !r.ready; // everything that happened while the browser was closed
  const told = [];
  const tell = (what, by, v, k) => {
    if (!by || by === s.me) return;
    s.news.unshift({ what, by, title: clip(v.title, 120) || siteOf(v.url), url: v.url, k, at: Date.now(), new: true });
    s.news.length = Math.min(s.news.length, NEWS);
    told.push({ what, by, title: s.news[0].title });
  };
  r.busy = true;
  for (const { key, old, rec } of changes) {
    const [t, k] = key.split('\n');
    if (t === 'space' && rec.v) {
      s.title = rec.v.name;
      if (JSON.stringify(spaces.shareable(s.name)) !== JSON.stringify(rec.v.look)) spaces.setLook(s.name, rec.v.look);
      if (s.name !== rec.v.name) spaces.rename(s.name, rec.v.name); // (stays as it is if you have another of that name)
    }
    if (t === 'grp' && w && (w.groups || []).some((g) => g.id === k)) group(w, r, k);
    if (t !== 'tab') continue;
    const tab = tabFor(s, k);
    if (rec.d) {
      if (old && old.v) tell('closed', rec.by, old.v, k);
      if (tab) close(r, tab, rec.by);
      continue;
    }
    if (!tab) {
      if (!old || old.d) tell('added', rec.v.by, rec.v, k);
      if (w) {
        const made = make(w, r, { k, ...rec.v });
        if (rec.v.by !== s.me && !first) made.fresh = rec.v.by;
      }
      continue;
    }
    if (!tab.pinned) tab.groupId = group(tab.w, r, rec.v.g);
    if (rec.v.url !== tab.sharedUrl && rec.v.by !== s.me) move(r, tab, rec.v);
    else if (tab.pending && rec.v.title) tab.pending.entries[tab.pending.index].title = rec.v.title;
  }
  if (w) {
    w.groups = (w.groups || []).filter((g) => w.tabs.some((t) => t.groupId === g.id));
    order(w, r);
    if (told.length && !first && (w.activeWorkspace || HOME) === s.name) M.say(w, inWords(r, told));
  }
  r.busy = false;
  show(r);
  where(r);
  if (w) M.saveSession();
}
function inWords(r, told) {
  const [{ what, by }] = told;
  const same = told.every((x) => x.what === what && x.by === by);
  if (!same) return `${told.length} changes in \u201c${r.s.name}\u201d`;
  return `${whoIs(r, by).name} ${what} ${told.length > 1 ? `${told.length} tabs` : `\u201c${clip(told[0].title, 40)}\u201d`}`;
}

// Someone went on in a tab. One you aren't looking at goes along, asleep; the one you read stays until you say.
async function move(r, tab, v) {
  if (r.follow !== v.by && (await busy(tab))) {
    if (pageOf(tab).url === v.url) return void (tab.sharedUrl = v.url);
    tab.news = { by: v.by, url: v.url, title: v.title };
    return void news(tab);
  }
  go(tab, v, r);
}
function go(tab, v, r) {
  tab.news = null;
  if (tab.w.tabs.indexOf(tab) < 0 || pageOf(tab).url === v.url) return void (tab.sharedUrl = v.url);
  tab.sharedUrl = v.url;
  tab.sharedAt = Date.now();
  if (M.onScreen(tab)) return void tab.wc.loadURL(v.url).catch(() => {});
  if (!tab.pending) memory.sleepTab(tab);
  if (!tab.pending) return void tab.wc.loadURL(v.url).catch(() => {});
  const past = tab.pending.entries.slice(0, tab.pending.index + 1).slice(-24);
  tab.pending = { ...tab.pending, entries: [...past, { url: v.url, title: v.title || v.url }], index: past.length };
  tab.favicon = iconOf(r, v.url);
  tab.preview = '';
  M.sendTabs(tab.w);
}
async function close(r, tab, by) {
  if (await busy(tab)) {
    tab.shared = null;
    tab.own = true;
    tab.news = { by, room: r.s.id, gone: true, title: pageOf(tab).title };
    news(tab);
    return show(r);
  }
  tab.shared = null; // (closing it is no news for the others)
  if (tab.w.tabs.includes(tab)) M.finishCloseTab(tab, M.tabHistory(tab));
}

// ---- what you change, for the others

let looking = null;
// Something about tabs may have changed (called for every update of the tab strip)
function look() {
  if (!rooms.size || looking) return;
  looking = setTimeout(() => {
    looking = null;
    for (const r of rooms.values()) if (!r.busy) note(r);
  }, 160);
}
function note(r) {
  const { s } = r;
  if (!r.ready) return; // what the others did first
  for (const x of M.windows.filter(usual)) {
    for (const tab of x.tabs) {
      if (tab.wc.isDestroyed() || tab.closing) continue;
      if (!inside(tab, s)) {
        if (tab.shared && tab.shared.id === s.id) { // moved to another space
          put(r, 'tab', tab.shared.k, null);
          tab.shared = null;
        }
        continue;
      }
      if (tab.own) continue;
      const { url, title } = pageOf(tab);
      if (!isWeb(url) || LINK.test(url)) continue;
      if (!tab.shared) {
        tab.shared = { id: s.id, k: newId() };
        tab.sharedUrl = url;
        put(r, 'tab', tab.shared.k, { url, title: clip(title, 300), pos: NaN, g: tab.groupId, by: s.me });
      }
      const rec = recOf(s, tab.shared.k);
      if (!rec || !rec.v) continue;
      const v = { ...rec.v };
      if (url !== tab.sharedUrl) {
        tab.sharedUrl = url;
        // only where you went yourself: a page that sends itself on (to sign in, to your own copy) doesn't take the others along
        if ((tab.lastInput || 0) > (tab.sharedAt || 0) || (tab.wentAt || 0) > (tab.sharedAt || 0)) {
          Object.assign(v, { url, title: clip(title, 300), by: s.me });
          tab.news = null;
        }
      } else if (v.by === s.me && v.url === url && title && !tab.wc.isLoading() && v.title !== clip(title, 300) && Date.now() - (tab.titleAt || 0) > 8000) {
        v.title = clip(title, 300); // (sites that count in their title don't talk all the time)
        tab.titleAt = Date.now();
      }
      if (!tab.pinned) v.g = tab.groupId || null;
      const g = v.g && (x.groups || []).find((y) => y.id === v.g);
      if (g) put(r, 'grp', g.id, { name: g.name, color: g.color });
      const icon = siteOf(url) && !s.recs[`icon\n${siteOf(url)}`] && SHAPES.icon({ icon: M.tabIcon(tab) });
      if (icon) put(r, 'icon', siteOf(url), icon);
      put(r, 'tab', tab.shared.k, v);
    }
  }
  for (const x of M.windows.filter(usual)) places(x, r);
  where(r);
}
// Only the tabs that were moved get a new place: the longest run that is still in order stays
function places(w, r) {
  const mine = w.tabs.filter((t) => t.shared && t.shared.id === r.s.id && !t.pinned && recOf(r.s, t.shared.k)?.v);
  const pos = mine.map((t) => recOf(r.s, t.shared.k).v.pos);
  const best = pos.map(() => 1);
  const from = pos.map(() => -1);
  let end = -1;
  pos.forEach((p, i) => {
    if (!num(p)) return void (best[i] = 0);
    for (let j = 0; j < i; j++) if (num(pos[j]) && pos[j] < p && best[j] + 1 > best[i]) [best[i], from[i]] = [best[j] + 1, j];
    if (end < 0 || best[i] > best[end]) end = i;
  });
  const keep = new Set();
  for (let i = end; i >= 0; i = from[i]) keep.add(i);
  mine.forEach((t, i) => {
    if (keep.has(i)) return;
    const before = i ? pos[i - 1] : null;
    const next = pos.findIndex((_p, j) => j > i && keep.has(j));
    const after = next < 0 ? null : pos[next];
    pos[i] = before === null ? (after === null ? STEP : after - STEP) : after === null ? before + STEP : before + (after - before) / (next - i + 1);
    put(r, 'tab', t.shared.k, { ...recOf(r.s, t.shared.k).v, pos: pos[i] });
  });
}
// A tab is closed by hand: it is closed for everyone
function closed(tab) {
  const r = tab.shared && rooms.get(tab.shared.id);
  if (r) put(r, 'tab', tab.shared.k, null);
}
// For a tab that comes back (a restart, ⇧⌘T): its record, if there still is one and no other tab has it
function recordFor(history) {
  const at = history && history.shared;
  const s = at && list().find((x) => x.id === at.id);
  return s && recOf(s, at.k)?.v && !tabFor(s, at.k) ? { id: s.id, k: at.k } : null;
}
function looked(name) {
  const s = named(name);
  const r = s && rooms.get(s.id);
  if (r && !r.busy) put(r, 'space', '', { name: s.title, look: spaces.shareable(name) });
}
function renamed(old, name) {
  const s = named(old);
  if (!s) return;
  s.name = name;
  const r = rooms.get(s.id);
  if (!r || r.busy) return;
  s.title = name;
  put(r, 'space', '', { name, look: spaces.shareable(name) });
}
function keepOwn(tab, own) {
  if (own) closed(tab);
  tab.own = own;
  tab.shared = null;
  tab.news = null;
  look();
  M.sendTabs(tab.w);
  M.saveSession();
}

// ---- who is where

const others = (r) => [...r.people.values()].filter((p) => p.id !== r.s.me && r.s.recs[`who\n${p.id}`]?.v); // (their name comes a moment after them)
const message = (r, msg) => ask(r.v, 'POST', `/send?me=${r.s.me}`, { blob: r.v.seal('live', { ...msg, id: r.s.me }) }).catch(() => {});
function where(r, again = false) {
  if (!r.online) return;
  const w = homeOf(r.s);
  const tab = w && (w.activeWorkspace || HOME) === r.s.name && !w.win.isMinimized() ? M.activeTab(w) : null;
  const at = { tab: tab && tab.shared && tab.shared.id === r.s.id ? tab.shared.k : null, away: powerMonitor.getSystemIdleTime() > AWAY };
  if (r.follow && at.tab !== (r.people.get(r.follow) || {}).tab) follow(r, null); // you went your own way
  if (again || JSON.stringify(at) !== r.at) {
    r.at = JSON.stringify(at);
    message(r, { t: 'here', ...at });
  }
  together(r);
}
// Two or more on the same page: they see each other's pointers (page-tools/peers.js)
function together(r) {
  const w = homeOf(r.s);
  const tab = w && M.activeTab(w);
  if (!tab || tab.pending || !tab.shared || tab.shared.id !== r.s.id || (w.activeWorkspace || HOME) !== r.s.name) return;
  const people = others(r).filter((p) => p.tab === tab.shared.k && !p.away).map((p) => ({ id: p.id, ...whoIs(r, p.id), follow: r.follow === p.id }));
  const key = JSON.stringify([tab.id, people, tab.wc.getURL().replace(/#.*$/, '')]);
  if (key === r.together || (!people.length && !tab.peers)) return;
  r.together = key;
  tab.peers = people.length > 0;
  pagetools.ask(tab.wc, 'peers', { people }).catch(() => { r.together = ''; });
}
const pageKey = (url) => crypto.createHash('sha256').update(url.replace(/#.*$/, '')).digest('hex').slice(0, 16);
// Your pointer, from the page
function pointed(tab, p) {
  const r = tab.shared && rooms.get(tab.shared.id);
  if (!r || !p || !M.onScreen(tab) || !others(r).some((x) => x.tab === tab.shared.k)) return;
  message(r, { t: 'at', tab: tab.shared.k, page: pageKey(tab.wc.getURL()), p: { s: clip(p.s, 400), x: +p.x || 0, y: +p.y || 0, X: +p.X || 0, Y: +p.Y || 0, c: !!p.c } });
}
function hear(r, blob) {
  const m = r.v.open('live', blob);
  if (!m || typeof m.id !== 'string' || m.id === r.s.me) return;
  const w = homeOf(r.s);
  if (m.t === 'here') {
    const old = r.people.get(m.id);
    r.people.set(m.id, { id: m.id, tab: typeof m.tab === 'string' ? m.tab : null, away: !!m.away });
    if (r.people.size > 64) r.people.delete(r.people.keys().next().value);
    if (!old) where(r, true); // someone new: they want to know where you are, too
    if (r.follow === m.id && m.tab && w) {
      const tab = tabFor(r.s, m.tab);
      if (tab && w.activeId !== tab.id) M.selectTab(w, tab.id);
    }
    show(r);
    return void together(r);
  }
  const tab = w && M.activeTab(w);
  if (m.t === 'at' && tab && tab.shared && tab.shared.k === m.tab && m.p && typeof m.p === 'object' && !tab.pending && pageKey(tab.wc.getURL()) === m.page) {
    tab.wc.send('peers:at', { id: m.id, s: String(m.p.s || ''), x: +m.p.x || 0, y: +m.p.y || 0, X: +m.p.X || 0, Y: +m.p.Y || 0, c: !!m.p.c });
  }
  if (m.t === 'come') {
    const there = tabFor(r.s, m.tab);
    if (!there || !w) return;
    if (there.id === w.activeId && (w.activeWorkspace || HOME) === r.s.name) return;
    r.call = { by: m.id, tab: m.tab, at: Date.now() };
    show(r);
  }
}

// What someone did to the page you are reading, as a line over it (page-tools/peers.js)
function news(tab) {
  if (!tab.news || !M.onScreen(tab)) return;
  const r = rooms.get(tab.news.room || (tab.shared || {}).id);
  if (!r) return void (tab.news = null);
  const { by, gone, title } = tab.news;
  pagetools.ask(tab.wc, 'peer-news', { who: whoIs(r, by), gone: !!gone, title: clip(title, 80) }).catch(() => {});
}
function answered(tab, what) {
  const n = tab.news;
  const r = n && rooms.get(n.room || (tab.shared || {}).id);
  tab.news = null;
  if (!r) return;
  if (what === 'go' && n.url) go(tab, n, r);
  if (what === 'close' && n.gone) M.closeTab(tab.w, tab.id);
  if (what === 'back' && n.gone) keepOwn(tab, false);
}

// ---- opening and ending the line

function open(s) {
  if (rooms.has(s.id)) return rooms.get(s.id);
  let secret;
  keychainReady();
  try {
    secret = secretOf(safeStorage.decryptString(Buffer.from(s.key, 'base64')));
  } catch {
    return null; // the keychain refused: nothing is shared until it opens again
  }
  if (!secret) return null;
  const r = { s, v: vault(secret, LABEL), link: `${SERVER}/space#${secret.toString('base64url')}`, people: new Map(), online: false, ready: false, follow: null };
  rooms.set(s.id, r);
  begin(r);
  return r;
}
async function begin(r) {
  if (r.s.out.length) await send(r); // (a new space begins with its first records)
  if (r.over) return;
  await pull(r);
  if (r.over) return;
  const w = homeOf(r.s);
  if (w) fill(w, r.s.name);
  for (const tab of tabsOf(r.s)) { // where the others went while the browser was closed
    const rec = recOf(r.s, tab.shared.k);
    if (rec && rec.v && rec.v.by !== r.s.me && rec.v.url !== pageOf(tab).url) move(r, tab, rec.v);
  }
  r.ready = true;
  note(r);
  r.line = stream(`${SERVER}/v1/chains/${r.v.chain}/events?me=${r.s.me}`, r.v.token, {
    up() {
      r.online = true;
      clearInterval(r.poll);
      r.poll = null;
      pull(r);
      send(r);
      where(r, true);
      show(r);
    },
    down(status) {
      r.online = false;
      r.people.clear();
      if (status === 410) return ended(r);
      if (status === 404 && !r.poll) r.poll = setInterval(() => pull(r), POLL); // (a server from before live spaces)
      show(r);
    },
    event(type, data) {
      if (type === 'msg') return hear(r, data);
      if (type === 'gone') return ended(r);
      const d = JSON.parse(data);
      if (type === 'here') {
        for (const id of r.people.keys()) if (!d.includes(id)) r.people.delete(id);
        show(r);
        return together(r);
      }
      if (type !== 'new') return;
      if (d.from === r.s.seq && d.records && !r.pulling) take(r, d.records, d.seq);
      else if (d.seq > r.s.seq) pull(r);
    },
  });
}
function shut(r) {
  r.over = true;
  clearInterval(r.poll);
  clearTimeout(r.sendTimer);
  if (r.line) r.line.close();
  rooms.delete(r.s.id);
}
// Shared no more: its tabs stay, as a space of your own
function forget(r) {
  shut(r);
  M.store.data.shared = list().filter((s) => s !== r.s);
  for (const w of M.windows) {
    for (const t of w.tabs) {
      if (t.shared && t.shared.id === r.s.id) t.shared = t.news = null;
      if ((t.workspace || HOME) === r.s.name) t.own = t.fresh = null;
      if (t.peers && !t.pending && !t.wc.isDestroyed()) pagetools.ask(t.wc, 'peers', { people: [] }).catch(() => {});
    }
  }
  M.store.save();
  M.saveSession();
  M.buildMenu();
  show();
}
function ended(r) {
  if (r.over) return;
  const w = homeOf(r.s) || M.windows.find(usual);
  forget(r);
  if (w) M.say(w, `\u201c${r.s.name}\u201d isn\u2019t shared any more. Its tabs are yours`);
}
async function leave(id) {
  const r = rooms.get(id);
  if (!r) return;
  put(r, 'who', r.s.me, null);
  await send(r);
  forget(r);
}
async function stop(id) {
  const r = rooms.get(id);
  if (!r) return false;
  try {
    await ask(r.v, 'DELETE', '');
  } catch (err) {
    if (!err.gone) return false; // (offline: the others would go on with it)
  }
  forget(r);
  return true;
}

// ---- starting one, and coming into one

const taken = (name) => name === HOME || !!named(name) || M.windows.some((w) => (w.workspaces || []).includes(name));
function add(secret, s) {
  s.key = safeStorage.encryptString(secret.toString('base64url')).toString('base64');
  list().push(s);
  M.store.save();
  const r = open(s);
  M.buildMenu();
  return r;
}
// The space the window shows gets shared. From the Default space a new one is made (take: with the tab in front).
function start(w, { name, take: along } = {}) {
  if (!usual(w) || !keychainReady()) return { error: 'The system keychain is not available.' };
  let here = w.activeWorkspace || HOME;
  if (named(here)) return { ok: true };
  const front = M.activeTab(w);
  if (here === HOME) {
    here = clip(name, 40);
    if (!here) return { error: 'Give it a name.' };
    if (taken(here)) return { error: `You already have a space called \u201c${here}\u201d.` };
    if (!w.workspaces.includes(here)) w.workspaces.push(here);
    if (along && front && isWeb(pageOf(front).url) && !front.pinned && !front.burner) front.workspace = here;
    M.switchWorkspace(w, here);
  }
  M.store.data.sharedMe ||= myself();
  const secret = crypto.randomBytes(32);
  const r = add(secret, { id: vault(secret, LABEL).chain, name: here, title: here, me: newId(), mine: true, seq: 0, since: Date.now(), recs: {}, out: [], news: [] });
  put(r, 'who', r.s.me, M.store.data.sharedMe);
  put(r, 'space', '', { name: here, look: spaces.shareable(here) });
  show(r);
  return { ok: true };
}
// What is in a space, before you come in
async function peek(code) {
  const secret = secretOf(code);
  if (!secret) return { state: 'none' };
  const v = vault(secret, LABEL);
  const mine = list().find((s) => s.id === v.chain);
  try {
    const recs = {};
    for (let since = 0, more = true; more; ) {
      const got = await ask(v, 'GET', `/records?since=${since}&limit=1000`);
      for (const x of got.records.map((raw) => read(v, raw)).filter(Boolean)) recs[x.key] = x.rec;
      since = got.seq;
      more = got.more;
    }
    const s = { recs };
    const [space] = alive(s, 'space');
    if (!space) return { state: 'none' };
    const tabs = alive(s, 'tab').sort((a, b) => a.pos - b.pos);
    return {
      state: 'ok', name: space.name, look: space.look, already: !!mine, me: { ...myself(alive(s, 'who').map((p) => p.color)), colors: COLORS },
      tabs: tabs.map((t) => ({ title: t.title || siteOf(t.url), site: siteOf(t.url), icon: (recs[`icon\n${siteOf(t.url)}`]?.v || {}).icon || '' })),
      people: alive(s, 'who').filter((p) => !mine || p.k !== mine.me).map(({ name, color }) => ({ name, color })),
    };
  } catch (err) {
    return { state: err.gone ? 'gone' : 'offline' };
  }
}
async function join(tab, code, me) {
  const { w } = tab;
  const secret = secretOf(code);
  if (!secret || !usual(w)) return { error: 'This link isn\u2019t complete.' };
  const id = vault(secret, LABEL).chain;
  const mine = list().find((s) => s.id === id);
  if (!mine) {
    if (!keychainReady()) return { error: 'The system keychain is not available.' };
    const there = await peek(code);
    if (there.state !== 'ok') return { error: there.state === 'offline' ? 'The server can\u2019t be reached right now.' : 'This space isn\u2019t shared any more.' };
    setMe(me);
    let name = there.name;
    for (let n = 2; taken(name); n++) name = `${there.name} ${n}`;
    const s = { id, name, title: there.name, me: newId(), mine: false, seq: 0, since: Date.now(), recs: {}, out: [], news: [] };
    if (!w.workspaces.includes(name)) w.workspaces.push(name);
    const r = add(secret, s);
    if (!r) return { error: 'The system keychain is not available.' };
    for (let i = 0; i < 100 && !r.ready && !r.over; i++) await new Promise((done) => setTimeout(done, 100));
    put(r, 'who', s.me, M.store.data.sharedMe);
    spaces.setLook(name, there.look);
    M.switchWorkspace(w, name);
  } else M.switchWorkspace(w, mine.name);
  const at = w.tabs.indexOf(tab);
  if (at >= 0) M.finishCloseTab(tab, null); // (the invitation)
  return { ok: true };
}

// ---- the toolbar

const face = (r, id) => ({ id, ...whoIs(r, id) });
function follow(r, id) {
  r.follow = id && r.people.has(id) ? id : null;
  r.together = '';
  const p = r.follow && r.people.get(r.follow);
  const tab = p && p.tab && tabFor(r.s, p.tab);
  if (tab) M.switchToTab(tab.w, tab.id);
  together(r);
  show(r);
}
// Draws it again, in every window or in the one a space is in
function show(r) {
  const w = r && homeOf(r.s);
  for (const x of w ? [w] : M.windows.filter(usual)) M.sendTabs(x);
}
function state(w) {
  if (!usual(w)) return null;
  const name = w.activeWorkspace || HOME;
  const s = named(name);
  const r = s && rooms.get(s.id);
  if (!r) return null;
  const id = (k) => (tabFor(s, k) || {}).id || null;
  if (r.call && Date.now() - r.call.at > 60000) r.call = null;
  return {
    id: s.id, name, online: r.online || !!r.poll, live: r.online, me: face(r, s.me),
    people: others(r).map((p) => ({ ...face(r, p.id), tab: p.tab && id(p.tab), away: p.away || !p.tab })),
    follow: r.follow,
    call: r.call && { ...face(r, r.call.by), title: (recOf(s, r.call.tab)?.v || {}).title || '' },
    news: s.news.filter((n) => n.new).length,
  };
}
// For the tab strip: who is on it, whether only you see it, and who brought it
function mark(w, tab) {
  if (tab.id === w.activeId) tab.fresh = null;
  const r = tab.shared && rooms.get(tab.shared.id);
  if (!r) return tab.own && named(tab.workspace || HOME) ? { own: true } : null;
  const faces = others(r).filter((p) => p.tab === tab.shared.k).map((p) => ({ ...face(r, p.id), away: p.away }));
  return faces.length || tab.fresh ? { faces, fresh: tab.fresh ? face(r, tab.fresh) : null } : null;
}
// The whole story, for the panel behind the faces
function details(w) {
  const name = w.activeWorkspace || HOME;
  const s = usual(w) ? named(name) : null;
  const r = s && rooms.get(s.id);
  const front = M.activeTab(w);
  if (!r) return { shared: false, can: usual(w), name, fixed: name === HOME, tab: front && isWeb(pageOf(front).url) && !front.burner ? pageOf(front).title || siteOf(pageOf(front).url) : '', me: { ...myself(), colors: COLORS }, tabs: w.tabs.filter((t) => !t.pinned && (t.workspace || HOME) === name && isWeb(pageOf(t).url)).length };
  const out = {
    shared: true, name, mine: s.mine, link: r.link, online: r.online || !!r.poll, live: r.online, follow: r.follow,
    me: { ...face(r, s.me), colors: COLORS },
    people: alive(s, 'who').filter((p) => p.k !== s.me).map(({ k, name: n, color }) => {
      const p = r.people.get(k);
      const at = p && p.tab && recOf(s, p.tab)?.v;
      return { id: k, name: n, color, here: !!p, away: !!p && (p.away || !p.tab), on: at ? at.title || siteOf(at.url) : '', tab: at ? (tabFor(s, p.tab) || {}).id || null : null };
    }).sort((a, b) => b.here - a.here),
    news: s.news.slice(0, 12).map((n, i) => ({ i, what: n.what, title: n.title, at: n.at, new: !!n.new, who: face(r, n.by), tab: (tabFor(s, n.k) || {}).id || null })),
    canCall: !!(front && front.shared) && others(r).some((p) => p.tab !== front.shared.k),
  };
  for (const n of s.news) delete n.new;
  M.store.save();
  setImmediate(() => show(r));
  return out;
}
// What is pressed there
function act(w, what, arg) {
  const s = named(w.activeWorkspace || HOME);
  const r = s && rooms.get(s.id);
  if (!r) return null;
  if (what === 'copy') return void clipboard.writeText(r.link);
  if (what === 'send' && process.platform === 'darwin') return void new ShareMenu({ texts: [`Come into \u201c${s.title}\u201d, a space of tabs we share`], urls: [r.link] }).popup({ window: w.win });
  if (what === 'follow') return follow(r, arg === r.follow ? null : String(arg));
  if (what === 'come') return void message(r, { t: 'come', tab: (M.activeTab(w).shared || {}).k });
  if (what === 'answer') {
    const there = arg && r.call && tabFor(s, r.call.tab);
    r.call = null;
    if (there) M.switchToTab(w, there.id);
    return show(r);
  }
  if (what === 'back') { // a tab someone closed
    const n = s.news[Number(arg)];
    if (n && n.what === 'closed' && isWeb(n.url)) M.createTab(w, n.url);
    return;
  }
  if (what === 'leave') return leave(s.id);
  if (what === 'stop') return stop(s.id);
  return null;
}
function tabMenu(tab) {
  if (!usual(tab.w) || tab.pinned || !named(tab.workspace || HOME)) return [];
  return [{ label: 'Only I See This Tab', type: 'checkbox', checked: !!tab.own, click: () => keepOwn(tab, !tab.own) }];
}
// Shown again: someone may have gone on, or closed it
function shown(tab) {
  if (tab.news) setTimeout(() => news(tab), 250);
  look();
}
// A page is there: pointers and news belong over it again
function follows(tab) {
  const r = tab.shared && rooms.get(tab.shared.id);
  if (r) {
    r.together = '';
    tab.peers = false;
    together(r);
  }
  news(tab);
}

// Also when a window is minimized or comes back: macOS slows the timers of an app nobody sees
const whereabouts = () => { for (const r of rooms.values()) where(r); };

function init() {
  askName();
  for (const s of list()) open(s);
  setInterval(whereabouts, 15000).unref(); // (away, and back)
  powerMonitor.on('resume', () => { for (const r of rooms.values()) if (r.line) r.line.again(); });
}

module.exports = { act, answered, closed, details, elsewhere, fill, follows, init, inviteFor, isInvite, join, look, looked, mark, names: () => list().map((s) => s.name), peek, pointed, recordFor, renamed, setMe, shown, start, state, tabMenu, whereabouts };
