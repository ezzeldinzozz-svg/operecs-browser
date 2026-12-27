'use strict';

// Sync: settings, bookmarks, history, open tabs, addresses, site permissions, zoom, ad-block
// exceptions and the extension list, between your devices, through a sync server (sync-server/,
// on our VPS). End-to-end encrypted: the server stores only encrypted records.
//
// A "sync chain" is a 32-byte secret, the sync code. Every device of the chain derives from it:
//   chain id   (public, names the chain on the server)
//   token      (proves to the server that a device belongs to the chain; it keeps its hash)
//   enc key    (AES-256-GCM key for every record; never leaves the device)
//   id key     (record ids are HMACs, so the server can't tell what a record is about)
// The code is kept in the macOS keychain (safeStorage), never in the profile file.
//
// Records: { t: type, k: key, m: modified (Unix ms), d: deleted?, v: value }. Each device keeps
// `known[t\nk] = [m, hash]` for what it last sent or applied. A round: push what changed locally
// (current state vs `known`), then pull everything newer than the last server sequence number and
// apply records newer than what we know (last writer wins per key). Per-device records (open
// tabs, extension list, device name) are owned by one device each and never conflict.
// History is append-only: new visits since the last pushed row id, plus deletion events.
// Sent tabs ('st', on whenever sync is): a page sent to one device; that device opens it once,
// then deletes the record.

const crypto = require('crypto');
const os = require('os');
const { safeStorage, net } = require('electron');

const DEFAULT_SERVER = 'https://browser.operecs.com'; // ours (Coolify on the VPS, see HANDOFF.md)
const ROUND_EVERY = 2 * 60 * 1000; // background sync
const LOCAL_DEBOUNCE = 5000; // after a local change
const MAX_PUT = 500; // records per upload
const HISTORY_BATCH = 2000;

// Settings that belong to this computer, not to you
const LOCAL_SETTINGS = new Set(['applePasswords', 'launcher', 'siteTime', 'downloadDir', 'notesFolder', 'proxyMode', 'proxyServer', 'proxyBypass', 'proxyPac', 'crashReports', 'disabledExtensions', 'installedApps', 'linkRules', 'agentAccess', 'agentReadTabs', 'remoteControl', 'remotePower', 'remotePointer', 'runInBackground', 'startAtLogin']);

const TYPES = {
  settings: ['set'],
  bookmarks: ['bm'],
  history: ['hv', 'hx'],
  tabs: ['tabs'],
  addresses: ['adr'],
  sites: ['perm', 'zoom', 'allow'],
  extensions: ['ext'],
};
const PER_DEVICE = new Set(['tabs', 'ext', 'dev']);

let ctx = null; // { store, bookmarks, historyDb, settingKeys, applySetting, openTabs, extensions, changed }
let keys = null; // derived from the code
let timer = null;
let roundTimer = null;
let running = null;
let suspended = false; // while applying remote changes
let progress = null; // { phase: 'sending' | 'getting', done, total (0: not known) } while a round runs
let queued = null; // the round that follows the running one
let chainRun = 0; // goes up when sync starts or stops: a round of the chain before that ends

// ---- keys and records

const B32 = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford base32
function encodeCode(bytes) {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const b of bytes) {
    value = (value << 8) | b;
    bits += 8;
    while (bits >= 5) {
      out += B32[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out.match(/.{1,4}/g).join('-');
}
function decodeCode(text) {
  const clean = String(text || '')
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
  if (!/^[0-9A-HJKMNP-TV-Z]{52}$/.test(clean)) return null;
  let bits = 0;
  let value = 0;
  const out = [];
  for (const c of clean) {
    value = (value << 5) | B32.indexOf(c);
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(out.slice(0, 32));
}

function deriveKeys(secret) {
  const hk = (info, len) => Buffer.from(crypto.hkdfSync('sha256', secret, 'operecs-sync-v1', info, len));
  return {
    chain: hk('chain', 16).toString('hex'),
    token: hk('token', 32).toString('hex'),
    enc: hk('enc', 32),
    id: hk('id', 32),
  };
}

const recordId = (t, k) => crypto.createHmac('sha256', keys.id).update(`${t}\n${k}`).digest('hex');

function seal(id, record) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keys.enc, iv);
  c.setAAD(Buffer.from(id));
  const body = Buffer.concat([c.update(JSON.stringify(record), 'utf8'), c.final()]);
  return Buffer.concat([iv, body, c.getAuthTag()]).toString('base64');
}
function open(id, blob) {
  try {
    const buf = Buffer.from(blob, 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', keys.enc, buf.subarray(0, 12));
    d.setAAD(Buffer.from(id));
    d.setAuthTag(buf.subarray(buf.length - 16));
    const json = Buffer.concat([d.update(buf.subarray(12, buf.length - 16)), d.final()]).toString('utf8');
    return JSON.parse(json);
  } catch {
    return null; // not ours or damaged: ignored
  }
}

// JSON with sorted keys, so the same value always hashes the same
function stable(v) {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v === undefined ? null : v);
}
const hashOf = (v) => crypto.createHash('sha256').update(stable(v)).digest('hex').slice(0, 32);
const guid = () => crypto.randomBytes(12).toString('hex');

// ---- state

const state = () => ctx.store.data.sync;
function ensureState() {
  const s = (ctx.store.data.sync ||= {});
  s.deviceId ||= guid();
  s.deviceName ||= os.hostname().replace(/\.local$/, '') || 'This computer';
  s.types ||= { settings: true, bookmarks: true, history: true, tabs: true, addresses: true, sites: true, extensions: true };
  s.known ||= {};
  s.remote ||= {}; // per-device records of the other devices: { tabs: { dev: v }, ext: {...}, dev: {...} }
  s.lastSeq ||= 0;
  s.historyPushedId ||= 0;
  return s;
}

function secret() {
  const s = state();
  if (!s || !s.codeEnc) return null;
  keychainReady();
  try {
    return decodeCode(safeStorage.decryptString(Buffer.from(s.codeEnc, 'base64')));
  } catch {
    return null;
  }
}

const enabledTypes = () => {
  const s = state();
  const out = new Set(['dev', 'st']);
  for (const [group, on] of Object.entries(s.types)) if (on) (TYPES[group] || []).forEach((t) => out.add(t));
  return out;
};

// ---- local state as records { "t\nk": value }

function ensureBookmarkGuids() {
  let added = false;
  const visit = (node) => {
    if (!node.guid) {
      node.guid = node.id === 'bar' || node.id === 'other' ? node.id : guid();
      added = true;
    }
    if (node.type === 'folder') node.children.forEach(visit);
  };
  visit(ctx.store.data.bookmarkTree.bar);
  visit(ctx.store.data.bookmarkTree.other);
  return added;
}

function snapshot(types) {
  const out = new Map();
  const add = (t, k, v) => types.has(t) && out.set(`${t}\n${k}`, v);
  const data = ctx.store.data;
  if (types.has('set')) {
    for (const k of ctx.settingKeys()) if (!LOCAL_SETTINGS.has(k) && data.settings[k] !== undefined) add('set', k, data.settings[k]);
  }
  if (types.has('bm')) {
    ensureBookmarkGuids();
    const visit = (node, parent, index) => {
      if (parent) {
        add('bm', node.guid, node.type === 'folder'
          ? { p: parent.guid, i: index, type: 'folder', title: node.title }
          : { p: parent.guid, i: index, type: 'bookmark', title: node.title, url: node.url, added: node.added || 0 });
      }
      if (node.type === 'folder') node.children.forEach((c, i) => visit(c, node, i));
    };
    visit(data.bookmarkTree.bar, null, 0);
    visit(data.bookmarkTree.other, null, 0);
  }
  if (types.has('adr')) {
    for (const a of data.addresses || []) {
      a.guid ||= guid();
      const { id, guid: g, ...rest } = a;
      add('adr', g, rest);
    }
  }
  if (types.has('perm')) for (const [origin, site] of Object.entries(data.permissions || {})) add('perm', origin, site);
  if (types.has('zoom')) for (const [site, level] of Object.entries(data.zoom || {})) add('zoom', site, level);
  if (types.has('allow')) for (const site of data.adblockAllowlist || []) add('allow', site, true);
  const me = state().deviceId;
  add('dev', me, { name: state().deviceName, platform: process.platform });
  if (types.has('tabs')) add('tabs', me, ctx.openTabs());
  if (types.has('ext')) add('ext', me, ctx.extensions());
  return out;
}

// ---- applying remote records

function applyRecords(list) {
  const data = ctx.store.data;
  const s = state();
  const bm = [];
  let settingsChanged = false;
  let changed = false;
  const visits = [];
  const received = [];
  for (const { r, key } of list) {
    if (r.t === 'st') {
      // a tab sent to this device: open it once, then delete it from the server
      const got = (s.receivedSends ||= []);
      if (!r.d && r.v && r.v.to === s.deviceId && typeof r.v.url === 'string' && !got.includes(r.k)) {
        got.push(r.k);
        if (got.length > 200) got.splice(0, got.length - 200);
        received.push({ url: r.v.url, title: String(r.v.title || ''), from: String(r.v.from || 'Another device') });
        (s.pendingSendAcks ||= []).push(r.k);
      }
      continue;
    }
    if (PER_DEVICE.has(r.t)) {
      if (r.k === s.deviceId) continue;
      const bucket = (s.remote[r.t] ||= {});
      if (r.d) delete bucket[r.k];
      else bucket[r.k] = { ...r.v, m: r.m };
      changed = true;
      continue;
    }
    if (r.t === 'hv') {
      visits.push(r.v);
      continue;
    }
    if (r.t === 'hx') {
      applyHistoryDeletion(r.v);
      changed = true;
      continue;
    }
    const known = s.known[key];
    if (known && known[0] >= r.m) continue; // we have this or newer
    s.known[key] = [r.m, r.d ? 'deleted' : hashOf(r.v)];
    switch (r.t) {
      case 'set':
        if (!ctx.settingKeys().includes(r.k) || LOCAL_SETTINGS.has(r.k)) break;
        if (r.d) break;
        data.settings[r.k] = r.v;
        ctx.applySetting(r.k, r.v);
        settingsChanged = true;
        break;
      case 'bm':
        bm.push(r);
        break;
      case 'adr': {
        const list = (data.addresses ||= []);
        const i = list.findIndex((a) => a.guid === r.k);
        if (r.d) {
          if (i !== -1) list.splice(i, 1);
        } else if (i !== -1) list[i] = { ...r.v, id: list[i].id, guid: r.k };
        else list.push({ ...r.v, id: Math.max(0, ...list.map((a) => a.id || 0)) + 1, guid: r.k });
        changed = true;
        break;
      }
      case 'perm':
        if (r.d) delete data.permissions[r.k];
        else data.permissions[r.k] = r.v;
        changed = true;
        break;
      case 'zoom':
        if (r.d) delete data.zoom[r.k];
        else data.zoom[r.k] = r.v;
        changed = true;
        break;
      case 'allow': {
        const set = new Set(data.adblockAllowlist || []);
        if (r.d) set.delete(r.k);
        else set.add(r.k);
        data.adblockAllowlist = [...set];
        changed = true;
        break;
      }
    }
  }
  if (bm.length) {
    applyBookmarks(bm);
    changed = true;
  }
  if (visits.length) {
    const before = ctx.historyDb.lastVisitId();
    const unpushedLocal = before > s.historyPushedId;
    if (ctx.historyDb.importVisits(visits.filter((v) => v && typeof v.url === 'string' && v.time > 0)) > 0) changed = true;
    // remote visits shouldn't be sent back; local ones made meanwhile still go out next round
    if (!unpushedLocal) s.historyPushedId = ctx.historyDb.lastVisitId();
  }
  return { changed: changed || settingsChanged, settingsChanged, received };
}

function applyHistoryDeletion(v) {
  if (!v || typeof v !== 'object') return;
  const whole = { url: typeof v.url === 'string', site: typeof v.site === 'string', since: v.time > 0, all: true };
  if (whole[v.op] === true) ctx.forgetHistory(v);
}

// Rebuild the bookmark tree from local nodes plus the newer remote ones.
function applyBookmarks(records) {
  const data = ctx.store.data;
  ensureBookmarkGuids();
  const nodes = new Map(); // guid -> { p, i, type, title, url, added, local }
  const visit = (node, parent, index) => {
    if (parent) nodes.set(node.guid, { p: parent.guid, i: index, type: node.type, title: node.title, url: node.url, added: node.added, local: node });
    if (node.type === 'folder') node.children.forEach((c, i) => visit(c, node, i));
  };
  visit(data.bookmarkTree.bar, null, 0);
  visit(data.bookmarkTree.other, null, 0);
  const firstMerge = !state().firstMergeDone;
  for (const r of records) {
    if (r.d) {
      nodes.delete(r.k);
      continue;
    }
    if (!r.v || !['folder', 'bookmark'].includes(r.v.type)) continue;
    // first time this device joins: a local bookmark the chain already has (same address, same
    // folder) is the same bookmark, not a second one
    if (firstMerge && r.v.type === 'bookmark') {
      for (const [g, n] of nodes) {
        if (g !== r.k && n.local && !n.remote && n.type === 'bookmark' && n.url === r.v.url && n.p === r.v.p) nodes.delete(g);
      }
    }
    nodes.set(r.k, { ...r.v, local: nodes.get(r.k)?.local, remote: true });
  }
  const children = new Map([['bar', []], ['other', []]]);
  for (const [g, n] of nodes) if (n.type === 'folder') children.set(g, []);
  // a parent that's gone (or a loop) puts the node in Other bookmarks
  const parentOf = (g, n) => {
    let p = n.p;
    const seen = new Set([g]);
    while (p && p !== 'bar' && p !== 'other') {
      if (seen.has(p) || !nodes.has(p)) return 'other';
      seen.add(p);
      p = nodes.get(p).p;
    }
    return children.has(n.p) ? n.p : 'other';
  };
  for (const [g, n] of nodes) children.get(parentOf(g, n)).push([g, n]);
  const build = (g) =>
    children
      .get(g)
      .sort((a, b) => a[1].i - b[1].i || (a[0] < b[0] ? -1 : 1))
      .map(([cg, n]) => {
        const id = n.local ? n.local.id : `b${data.bookmarkNextId++}`;
        const base = { id, guid: cg, type: n.type, title: n.title || '' };
        if (n.type === 'folder') return { ...base, children: build(cg) };
        return { ...base, url: n.url, added: n.added || Date.now(), ...(n.local && n.local.icon ? { icon: n.local.icon } : {}) };
      });
  data.bookmarkTree.bar.children = build('bar');
  data.bookmarkTree.other.children = build('other');
}

// ---- one round: push, then pull

const TIMEOUT = 30000; // per request
const TRIES = 4;
const PARALLEL = 3; // uploads at once

// What went wrong, in words someone can act on.
function plainError(err) {
  const m = String((err && err.message) || err);
  if (/INTERNET_DISCONNECTED|NETWORK_CHANGED/.test(m)) return 'You’re offline.';
  if (/NAME_NOT_RESOLVED|CONNECTION_|ADDRESS_UNREACHABLE|TimeoutError|timed? ?out|aborted/i.test(m)) return 'The sync server didn’t answer.';
  return m;
}

// Tries again when the connection drops for a moment or the server asks to slow down.
async function request(method, path, body, tries = TRIES) {
  const run = chainRun;
  for (let n = 1; ; n++) {
    if (!keys || run !== chainRun) throw Object.assign(new Error('stopped'), { stopped: true });
    const s = state();
    let wait = 1000 * 2 ** (n - 1);
    try {
      const res = await net.fetch(`${s.server}/v1/chains/${keys.chain}${path}`, {
        method,
        headers: { authorization: `Bearer ${keys.token}`, 'content-type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(TIMEOUT),
      });
      if (res.status === 204) return null;
      if (res.status === 410) throw Object.assign(new Error('Sync was turned off from another device.'), { gone: true });
      const json = await res.json().catch(() => ({}));
      if (run !== chainRun) throw Object.assign(new Error('stopped'), { stopped: true }); // an answer for the chain before
      if (res.ok) return json;
      const err = new Error(json.error || `The sync server answered ${res.status}.`);
      if (res.status === 429) wait = 10000;
      else if (res.status < 500) err.final = true; // asking again won't help
      throw err;
    } catch (err) {
      if (err.gone || err.final || err.stopped || n >= tries) throw err;
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

async function putAll(records, sent = () => {}) {
  const parts = [];
  for (let i = 0; i < records.length; i += MAX_PUT) parts.push(records.slice(i, i + MAX_PUT));
  const next = async () => {
    for (let part; (part = parts.shift()); ) {
      await request('PUT', '/records', { records: part });
      sent(part.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, parts.length) }, next));
}

async function push() {
  const s = state();
  const types = enabledTypes();
  const now = Date.now();
  const current = snapshot(types);
  const out = [];
  const sent = [];
  for (const [key, v] of current) {
    const h = hashOf(v);
    const known = s.known[key];
    if (known && known[1] === h) continue;
    const [t, k] = key.split('\n');
    const r = { t, k, m: Math.max(now, known ? known[0] + 1 : 0), v };
    out.push({ id: recordId(t, k), blob: seal(recordId(t, k), r) });
    sent.push([key, [r.m, h]]);
  }
  // gone locally: tell the others (only types we sync and own)
  for (const [key, known] of Object.entries(s.known)) {
    if (known[1] === 'deleted' || current.has(key)) continue;
    const [t, k] = key.split('\n');
    if (!types.has(t) || (PER_DEVICE.has(t) && k !== s.deviceId)) continue;
    const r = { t, k, m: Math.max(now, known[0] + 1), d: true };
    out.push({ id: recordId(t, k), blob: seal(recordId(t, k), r) });
    sent.push([key, [r.m, 'deleted']]);
  }
  // history deletions waiting to go out
  const deletes = s.pendingHistoryDeletes || [];
  for (const v of deletes) {
    const k = guid();
    out.push({ id: recordId('hx', k), blob: seal(recordId('hx', k), { t: 'hx', k, m: now, v }) });
  }
  // tabs sent to other devices, and sent tabs this device has opened (deleted)
  const sends = s.pendingSends || [];
  for (const { k, v } of sends) out.push({ id: recordId('st', k), blob: seal(recordId('st', k), { t: 'st', k, m: now, v }) });
  const acks = s.pendingSendAcks || [];
  for (const k of acks) out.push({ id: recordId('st', k), blob: seal(recordId('st', k), { t: 'st', k, m: now, d: true }) });
  // Until v0.31 ids were given out again after history was cleared, and the visits since then weren't
  // sent: send what there is (the server keeps a visit it already has once).
  if (s.historyPushedId > ctx.historyDb.lastVisitId()) s.historyPushedId = 0;
  const waiting = types.has('hv') ? ctx.historyDb.countVisitsAfter(s.historyPushedId) : 0;
  progress = { phase: 'sending', done: 0, total: out.length + waiting };
  const step = (n) => progress && (progress.done += n);
  if (out.length) await putAll(out, step);
  for (const [key, val] of sent) s.known[key] = val;
  // only what was sent: more may have come in meanwhile
  s.pendingHistoryDeletes = (s.pendingHistoryDeletes || []).filter((v) => !deletes.includes(v));
  s.pendingSends = (s.pendingSends || []).filter((x) => !sends.includes(x));
  s.pendingSendAcks = (s.pendingSendAcks || []).filter((k) => !acks.includes(k));
  ctx.store.save();
  // history last, it can be long: visits since the last pushed row. Each batch is remembered, so a
  // connection that drops only costs the batch it was in.
  if (types.has('hv')) {
    let rows;
    while ((rows = ctx.historyDb.visitsAfter(s.historyPushedId, HISTORY_BATCH)).length) {
      const batch = rows.map((row) => {
        const k = `${row.time}\n${row.url}`;
        const r = { t: 'hv', k, m: row.time, v: { url: row.url, title: row.title, time: row.time } };
        return { id: recordId('hv', k), blob: seal(recordId('hv', k), r) };
      });
      await putAll(batch, step);
      s.historyPushedId = rows[rows.length - 1].id;
      ctx.store.save();
    }
  }
  return out.length;
}

async function pull() {
  const s = state();
  let more = true;
  let total = 0;
  const types = enabledTypes();
  progress = { phase: 'getting', done: 0, total: 0 };
  while (more) {
    const page = await request('GET', `/records?since=${s.lastSeq}&limit=1000`);
    const list = [];
    for (const rec of page.records) {
      const r = open(rec.id, rec.blob);
      if (!r || typeof r.t !== 'string' || typeof r.k !== 'string' || typeof r.m !== 'number') continue;
      if (rec.id !== recordId(r.t, r.k)) continue; // a record moved to another id: ignore
      if (!types.has(r.t) && !PER_DEVICE.has(r.t)) continue;
      list.push({ r, key: `${r.t}\n${r.k}` });
    }
    if (list.length) {
      suspended = true;
      try {
        const res = applyRecords(list);
        if (res.changed) ctx.changed(res);
        if (res.received.length && ctx.tabsReceived) ctx.tabsReceived(res.received);
      } finally {
        suspended = false;
      }
    }
    total += list.length;
    progress.done += page.records.length;
    s.lastSeq = page.seq;
    more = page.more;
    ctx.store.save();
  }
  s.firstMergeDone = true;
  return total;
}

async function round() {
  if (!keys) return;
  if (running) {
    // what changed after this round looked goes out in one more, right after it
    if (!queued) queued = running.then(() => ((queued = null), round()));
    return queued;
  }
  const s = state();
  const run = chainRun;
  let gone = false;
  const mine = (async () => {
    try {
      // the first round of a device pulls first, so the chain's data wins over a fresh profile's
      if (!s.firstMergeDone) await pull();
      await push();
      await pull();
      s.lastSync = Date.now();
      s.lastError = '';
    } catch (err) {
      if (run !== chainRun) return; // turned off meanwhile: nothing went wrong
      s.lastError = plainError(err);
      gone = !!(err && err.gone);
    } finally {
      ctx.store.save();
      if (running === mine) running = progress = null;
      ctx.statusChanged();
    }
    // the chain was deleted from another device: sync stops here too (data on this device stays)
    if (gone) {
      await stop();
      ctx.store.data.sync.lastError = 'Sync was turned off from another device.';
      ctx.store.save();
    }
  })();
  running = mine;
  return mine;
}

// ---- public

function init(context) {
  ctx = context;
  if (!ctx.store.data.sync) return;
  ensureState();
  const code = secret();
  if (!code) return;
  keys = deriveKeys(code);
  roundTimer = setInterval(round, ROUND_EVERY);
  roundTimer.unref();
  setTimeout(round, 3000);
}

// Something changed locally (store saved, a page visited): sync a little later.
function localChanged() {
  if (!keys || suspended) return;
  clearTimeout(timer);
  timer = setTimeout(round, LOCAL_DEBOUNCE);
}

function validServer(url) {
  try {
    const u = new URL(String(url).trim());
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname);
    return (u.protocol === 'https:' || (local && u.protocol === 'http:')) && !u.username && !u.password ? u.origin : null;
  } catch {
    return null;
  }
}

// Linux without a keyring (no GNOME Keyring / KWallet): keep the code like Chrome does there, in
// Chromium's basic store, rather than refusing to sync.
function keychainReady() {
  if (safeStorage.isEncryptionAvailable()) return true;
  if (process.platform === 'linux' && typeof safeStorage.setUsePlainTextEncryption === 'function') {
    safeStorage.setUsePlainTextEncryption(true);
    return safeStorage.isEncryptionAvailable();
  }
  return false;
}

async function start({ server, code, deviceName }) {
  if (!keychainReady()) return { error: 'The system keychain is not available.' };
  const origin = validServer(server);
  if (!origin) return { error: 'The sync server must be an https:// address.' };
  const bytes = code ? decodeCode(code) : crypto.randomBytes(32);
  if (!bytes) return { error: 'That sync code is not valid. Check it and try again.' };
  const text = encodeCode(bytes);
  const s = ensureState();
  s.server = origin;
  if (deviceName) s.deviceName = String(deviceName).slice(0, 60);
  s.codeEnc = safeStorage.encryptString(text).toString('base64');
  s.known = {};
  s.remote = {};
  s.lastSeq = 0;
  s.historyPushedId = 0;
  s.firstMergeDone = !code; // a new chain has nothing to merge
  s.lastSync = 0;
  s.lastError = '';
  chainRun++;
  running = progress = null;
  keys = deriveKeys(bytes);
  // Is the server there, and (joining) does this code lead to anything? One quick question.
  try {
    const first = await request('GET', '/records?since=0&limit=1', undefined, 2);
    if (code && !first.records.length) {
      await stop();
      return { error: 'Nothing is synced with this code. Check it for typing mistakes, or wait until your other device has started syncing.' };
    }
  } catch (err) {
    if (err.stopped) return { error: '' };
    await stop();
    return { error: err.gone ? 'This sync chain was deleted. Start a new one.' : `Couldn’t start sync. ${plainError(err)}` };
  }
  ctx.store.save();
  clearInterval(roundTimer);
  roundTimer = setInterval(round, ROUND_EVERY);
  roundTimer.unref();
  round(); // in the background: a first one can take minutes with a long history (status() tells how far)
  return { ok: true };
}

// Turn sync off on this device; with `erase`, delete the chain from the server for every device.
async function stop({ erase = false } = {}) {
  let error = '';
  if (erase && keys) {
    try {
      await request('DELETE', '');
    } catch (err) {
      error = err.message;
    }
  }
  clearInterval(roundTimer);
  clearTimeout(timer);
  chainRun++;
  running = progress = null;
  keys = null;
  const s = ctx.store.data.sync;
  if (s) {
    delete s.codeEnc;
    if (s.server) s.lastServer = s.server;
    delete s.server;
    s.known = {};
    s.remote = {};
    s.lastSeq = 0;
    s.historyPushedId = 0;
  }
  ctx.store.save();
  ctx.statusChanged();
  return error ? { error } : { ok: true };
}

function code() {
  const c = secret();
  return c ? encodeCode(c) : '';
}

function status() {
  const s = ctx.store.data.sync;
  if (!s || !keys) return { on: false, deviceName: (s && s.deviceName) || os.hostname().replace(/\.local$/, ''), server: (s && s.server) || (s && s.lastServer) || DEFAULT_SERVER, lastError: (s && s.lastError) || '' };
  const devices = Object.entries(s.remote.dev || {}).map(([id, d]) => ({ id, name: d.name, platform: d.platform, seen: d.m }));
  return {
    on: true,
    server: s.server,
    deviceName: s.deviceName,
    types: s.types,
    lastSync: s.lastSync || 0,
    lastError: s.lastError || '',
    syncing: !!running,
    progress,
    first: !s.lastSync, // never finished a round yet
    devices,
  };
}

function setTypes(types) {
  const s = ensureState();
  for (const k of Object.keys(TYPES)) if (typeof types[k] === 'boolean') s.types[k] = types[k];
  // turned on again: compare everything once more
  if (keys) {
    for (const key of Object.keys(s.known)) if (!enabledTypes().has(key.split('\n')[0])) delete s.known[key];
    s.lastSeq = 0;
  }
  ctx.store.save();
  localChanged();
}

function setDeviceName(name) {
  const s = ensureState();
  s.deviceName = String(name || '').trim().slice(0, 60) || s.deviceName;
  ctx.store.save();
  localChanged();
}

// History deleted by the user (not by the "keep history for" setting): the other devices delete it too.
function historyDeleted(v) {
  const s = ctx.store.data.sync;
  if (!keys || !s || !s.types.history) return;
  (s.pendingHistoryDeletes ||= []).push(v);
  localChanged();
}

// Sends a page to another device of the chain (otherDevices()); it opens there on that device's
// next sync round (within about 2 minutes).
function sendTab({ to, url, title }) {
  const s = ctx.store.data.sync;
  if (!keys || !s) return { error: 'Sync is off.' };
  if (!s.remote.dev || !s.remote.dev[to]) return { error: 'That device is not in your sync chain.' };
  if (!/^https?:\/\//i.test(String(url))) return { error: 'Only web pages can be sent.' };
  (s.pendingSends ||= []).push({ k: guid(), v: { to, url: String(url), title: String(title || '').slice(0, 300), from: s.deviceName, at: Date.now() } });
  ctx.store.save();
  round();
  return { ok: true };
}

const otherDevices = () => {
  const s = ctx.store.data.sync;
  if (!keys || !s) return [];
  return Object.entries(s.remote.dev || {}).map(([id, d]) => ({ id, name: d.name || 'Another device', platform: d.platform, seen: d.m }));
};

const otherTabs = () => {
  const s = ctx.store.data.sync;
  if (!keys || !s) return [];
  const names = s.remote.dev || {};
  return Object.entries(s.remote.tabs || {}).map(([id, v]) => ({ device: (names[id] && names[id].name) || 'Another device', updated: v.m, windows: v.windows || [] }));
};

const otherExtensions = () => {
  const s = ctx.store.data.sync;
  if (!keys || !s) return [];
  const out = new Map();
  for (const v of Object.values(s.remote.ext || {})) for (const e of v.list || []) out.set(e.id, e);
  return [...out.values()];
};

module.exports = { LOCAL_SETTINGS, keychainReady, init, start, stop, round, code, status, setTypes, setDeviceName, localChanged, historyDeleted, sendTab, otherDevices, otherTabs, otherExtensions, validServer, _test: { encodeCode, decodeCode, deriveKeys, stable, store: () => ctx.store } };
