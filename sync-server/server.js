'use strict';

// Operecs sync server. Stores end-to-end encrypted records for "sync chains" and hands them to
// the other devices of the same chain. It never sees what is synced: every record is encrypted on
// the device with a key derived from the chain's sync code, and record ids are keyed hashes. The
// server only knows a chain id, a hash of its access token, record sizes and times.
//
//   PUT    /v1/chains/:chain/records   { records: [{ id, blob }] }  -> { seq }
//   GET    /v1/chains/:chain/records?since=N&limit=M                -> { records: [{ id, blob, seq }], seq, more }
//   DELETE /v1/chains/:chain                                         -> 204 (everything of the chain is deleted;
//                                                                      later requests for it get 410 Gone)
//   GET    /v1/health                                                -> { ok: true }
//
// Live, for spaces several people share (lib/shared.js in the browser): what is stored reaches the
// others at once, and small sealed messages (who is where) pass between them without being stored.
// me: a random id each listener chose for itself; it doesn't hear its own.
//
//   GET    /v1/chains/:chain/events?me=ID    -> text/event-stream: "new" { from, seq, records? }, "msg" <blob>,
//                                               "here" [ids], "gone" (the chain was deleted)
//   POST   /v1/chains/:chain/send?me=ID      { blob }  -> { delivered }
//
// Phone remote (lib/remote.js in the browser, website/remote.html on the phone): the server only
// passes encrypted messages between the computer and the phone that share a room, live and in
// memory; nothing is stored, and it can't read them. A room exists while someone is connected.
//
//   GET    /v1/remote/:room/events?role=pc|phone   -> text/event-stream: "here" { pc, phone }, "msg" <blob>
//   POST   /v1/remote/:room/send?role=pc|phone     { blob }  -> { delivered }
//
// Anything outside /v1 is the Operecs website, served from WEBSITE (a folder of static files; the
// Docker image copies the repository's website/ there). Without WEBSITE those paths are 404.
//
// Every chain request carries "Authorization: Bearer <token>". The first upload to a new chain
// registers the token's SHA-256; later requests must match it.
//
// Run: node server.js   (env: PORT=8787, HOST=127.0.0.1, DATA=./data). Put HTTPS in front of it
// (Caddy, nginx); the browser only syncs over https. Node 22.5 or later (node:sqlite).

const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1';
const DATA = process.env.DATA || path.join(__dirname, 'data');
const MAX_BODY = 8 * 1024 * 1024; // one upload
const MAX_BLOB = 256 * 1024; // one record (base64)
const MAX_RECORDS_PER_PUT = 1000;
const MAX_RECORDS_PER_CHAIN = 500000;
const MAX_BYTES_PER_CHAIN = 512 * 1024 * 1024;
const MAX_CHAINS = Number(process.env.MAX_CHAINS || 1000);
const WEBSITE = process.env.WEBSITE ? path.resolve(process.env.WEBSITE) : '';
const RATE_PER_MINUTE = 240; // requests per chain per minute

fs.mkdirSync(DATA, { recursive: true });
const db = new DatabaseSync(path.join(DATA, 'sync.sqlite'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA synchronous = NORMAL;
  CREATE TABLE IF NOT EXISTS chains (
    id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL,
    created INTEGER NOT NULL,
    used INTEGER NOT NULL,
    bytes INTEGER NOT NULL DEFAULT 0,
    records INTEGER NOT NULL DEFAULT 0
  );
  CREATE TABLE IF NOT EXISTS records (
    chain TEXT NOT NULL,
    id TEXT NOT NULL,
    blob TEXT NOT NULL,
    seq INTEGER NOT NULL,
    PRIMARY KEY (chain, id)
  );
  CREATE INDEX IF NOT EXISTS records_seq ON records (chain, seq);
  CREATE TABLE IF NOT EXISTS counters (chain TEXT PRIMARY KEY, seq INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS deleted (chain TEXT PRIMARY KEY, at INTEGER NOT NULL);
`);

const q = {
  chain: db.prepare('SELECT * FROM chains WHERE id = ?'),
  chainCount: db.prepare('SELECT COUNT(*) AS n FROM chains'),
  addChain: db.prepare('INSERT INTO chains (id, token_hash, created, used) VALUES (?, ?, ?, ?)'),
  touch: db.prepare('UPDATE chains SET used = ? WHERE id = ?'),
  stats: db.prepare('UPDATE chains SET bytes = bytes + ?, records = records + ? WHERE id = ?'),
  existing: db.prepare('SELECT length(blob) AS size FROM records WHERE chain = ? AND id = ?'),
  upsert: db.prepare(
    'INSERT INTO records (chain, id, blob, seq) VALUES (?, ?, ?, ?) ON CONFLICT (chain, id) DO UPDATE SET blob = excluded.blob, seq = excluded.seq',
  ),
  nextSeq: db.prepare(
    'INSERT INTO counters (chain, seq) VALUES (?, 1) ON CONFLICT (chain) DO UPDATE SET seq = seq + 1 RETURNING seq',
  ),
  seq: db.prepare('SELECT seq FROM counters WHERE chain = ?'),
  since: db.prepare('SELECT id, blob, seq FROM records WHERE chain = ? AND seq > ? ORDER BY seq LIMIT ?'),
  dropRecords: db.prepare('DELETE FROM records WHERE chain = ?'),
  dropCounter: db.prepare('DELETE FROM counters WHERE chain = ?'),
  dropChain: db.prepare('DELETE FROM chains WHERE id = ?'),
  wasDeleted: db.prepare('SELECT 1 FROM deleted WHERE chain = ?'),
  markDeleted: db.prepare('INSERT OR REPLACE INTO deleted (chain, at) VALUES (?, ?)'),
};

const sha256 = (s) => crypto.createHash('sha256').update(s).digest('hex');
const sameHash = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));
const CHAIN_RE = /^[0-9a-f]{32}$/;
const ID_RE = /^[0-9a-f]{32,64}$/;
const BLOB_RE = /^[A-Za-z0-9+/=]+$/;

const hits = new Map(); // chain -> { minute, count }
function rateLimited(chain) {
  const minute = Math.floor(Date.now() / 60000);
  const h = hits.get(chain);
  if (!h || h.minute !== minute) {
    hits.set(chain, { minute, count: 1 });
    return false;
  }
  return ++h.count > RATE_PER_MINUTE;
}
setInterval(() => (hits.clear(), said.clear()), 10 * 60 * 1000).unref();

function send(res, status, body) {
  const json = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    'x-robots-tag': 'noindex, nofollow, noarchive',
  });
  res.end(json);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const parts = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('too large'), { status: 413 }));
        req.destroy();
      } else parts.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(parts).toString('utf8')));
    req.on('error', reject);
  });
}

// Whether this request may use the chain; answers it if not. A chain is registered by its first upload,
// so asking for one that doesn't exist (a mistyped code) takes no room.
function authorize(req, res, chain, counted = true) {
  const m = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization || '');
  if (!m) return send(res, 401, { error: 'token required' }), false;
  const hash = sha256(m[1]);
  // a chain deleted by one of its devices stays deleted: the others are told to stop
  if (q.wasDeleted.get(chain)) return send(res, 410, { error: 'deleted' }), false;
  const row = q.chain.get(chain);
  if (row && !sameHash(row.token_hash, hash)) return send(res, 403, { error: 'wrong token' }), false;
  if (counted && rateLimited(chain)) return send(res, 429, { error: 'slow down' }), false;
  const now = Date.now();
  if (row) q.touch.run(now, chain);
  else if (req.method === 'PUT') {
    if (q.chainCount.get().n >= MAX_CHAINS) return send(res, 503, { error: 'server full' }), false;
    q.addChain.run(chain, hash, now, now);
  }
  return true;
}

// Several changes as one: all of them happen, or none.
function transaction(fn) {
  db.exec('BEGIN');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

async function putRecords(req, res, chain, me) {
  let body;
  try {
    body = JSON.parse(await readBody(req));
  } catch (err) {
    return send(res, err.status || 400, { error: err.status ? 'too large' : 'bad json' });
  }
  const records = body && Array.isArray(body.records) ? body.records : null;
  if (!records || records.length > MAX_RECORDS_PER_PUT) return send(res, 400, { error: 'records: array of at most ' + MAX_RECORDS_PER_PUT });
  for (const r of records) {
    if (!r || typeof r.id !== 'string' || !ID_RE.test(r.id) || typeof r.blob !== 'string' || r.blob.length > MAX_BLOB || !BLOB_RE.test(r.blob)) {
      return send(res, 400, { error: 'bad record' });
    }
  }
  const row = q.chain.get(chain); // as it is now: other uploads, or a deletion, may have come in between
  if (!row) return send(res, 410, { error: 'deleted' });
  const latest = [...new Map(records.map((r) => [r.id, r])).values()]; // the last one wins, and counts once
  let bytes = 0;
  let added = 0;
  for (const r of latest) {
    const old = q.existing.get(chain, r.id);
    bytes += r.blob.length - (old ? old.size : 0);
    if (!old) added++;
  }
  if (row.records + added > MAX_RECORDS_PER_CHAIN || row.bytes + bytes > MAX_BYTES_PER_CHAIN) return send(res, 507, { error: 'chain storage full' });
  const from = (q.seq.get(chain) || { seq: 0 }).seq;
  transaction(() => {
    for (const r of latest) q.upsert.run(chain, r.id, r.blob, q.nextSeq.get(chain).seq);
    q.stats.run(bytes, added, chain);
  });
  const { seq } = q.seq.get(chain) || { seq: 0 };
  // small changes come along; for more, the others ask
  const small = latest.reduce((n, r) => n + r.blob.length, 0) < 64 * 1024;
  tell(chain, me, 'new', JSON.stringify({ from, seq, ...(small ? { records: latest.map(({ id, blob }) => ({ id, blob })) } : {}) }));
  send(res, 200, { seq });
}

function getRecords(res, chain, url) {
  const since = Math.max(0, Number(url.searchParams.get('since')) || 0);
  const limit = Math.min(2000, Math.max(1, Number(url.searchParams.get('limit')) || 500));
  const rows = q.since.all(chain, since, limit + 1);
  const more = rows.length > limit;
  const records = rows.slice(0, limit);
  const seq = records.length ? records[records.length - 1].seq : since;
  send(res, 200, { records, seq, more });
}

function deleteChain(res, chain) {
  if (q.chain.get(chain)) {
    transaction(() => {
      q.dropRecords.run(chain);
      q.dropCounter.run(chain);
      q.dropChain.run(chain);
      q.markDeleted.run(chain, Date.now());
    });
  }
  tell(chain, '', 'gone', '1');
  for (const { res: line } of listeners.get(chain) || []) line.end();
  res.writeHead(204).end();
}

// ---- live: what happens in a chain, to everyone listening to it

const listeners = new Map(); // chain -> Set<{ me, res }>
const MAX_LISTENING = 40; // per chain
const MESSAGES_PER_MINUTE = 3000; // per chain
const ME_RE = /^[0-9a-f]{16,64}$/;
const said = new Map(); // chain -> { minute, count }

function tell(chain, me, type, data) {
  let n = 0;
  for (const l of listeners.get(chain) || []) {
    if (l.me === me) continue;
    l.res.write(`event: ${type}\ndata: ${data}\n\n`);
    n++;
  }
  return n;
}
const whoIsHere = (chain) => tell(chain, '', 'here', JSON.stringify([...new Set([...(listeners.get(chain) || [])].map((l) => l.me))]));

function listen(req, res, chain, me) {
  if (!q.chain.get(chain)) return send(res, 409, { error: 'nothing here yet' });
  const all = listeners.get(chain) || new Set();
  if (all.size >= MAX_LISTENING) return send(res, 429, { error: 'too many connections' });
  listeners.set(chain, all);
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-store, no-transform',
    'x-accel-buffering': 'no',
    'x-content-type-options': 'nosniff',
  });
  const one = { me, res };
  all.add(one);
  res.on('close', () => {
    all.delete(one);
    if (all.size) whoIsHere(chain);
    else if (listeners.get(chain) === all) listeners.delete(chain);
  });
  whoIsHere(chain);
}

async function pass(req, res, chain, me) {
  const minute = Math.floor(Date.now() / 60000);
  const s = said.get(chain);
  if (!s || s.minute !== minute) said.set(chain, { minute, count: 1 });
  else if (++s.count > MESSAGES_PER_MINUTE) return send(res, 429, { error: 'slow down' });
  let blob;
  try {
    blob = JSON.parse(await readBody(req)).blob;
  } catch (err) {
    return send(res, err.status || 400, { error: 'bad json' });
  }
  if (typeof blob !== 'string' || blob.length > 16 * 1024 || !BLOB_RE.test(blob)) return send(res, 400, { error: 'bad message' });
  return send(res, 200, { delivered: tell(chain, me, 'msg', blob) });
}

// The website: static files, "/changes" finds changes.html, unknown paths get the 404 page.
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.png': 'image/png', '.ico': 'image/x-icon',
  '.xml': 'application/atom+xml; charset=utf-8', '.txt': 'text/plain; charset=utf-8', '.json': 'application/json',
};
// The site is private to people who have the link: no indexing, no crawling, no archiving.
const NOINDEX = { 'X-Robots-Tag': 'noindex, nofollow, noarchive, nosnippet' };
const NEW_HOST = 'browser.operecs.com';
// Cloudflare keeps scripts and styles for hours, whatever we ask. Pages therefore link them with
// this server's start time (main.js?v=…), so a deploy shows at once and never mixes old and new.
const DEPLOY = Date.now().toString(36);
const page = (file) => Buffer.from(fs.readFileSync(file, 'utf8').replace(/((?:href|src)="\/?[\w-]+\.(?:css|js))"/g, `$1?v=${DEPLOY}"`));
function serveWebsite(req, res, url) {
  // The old address keeps answering /v1 for installed apps; its pages move to the new host.
  const host = String(req.headers.host || '').split(':')[0].toLowerCase();
  if (host === 'operecs.ezzeddin.work') {
    res.writeHead(301, { Location: `https://${NEW_HOST}${url.pathname}${url.search}`, ...NOINDEX });
    return res.end();
  }
  if (url.pathname === '/robots.txt') {
    res.writeHead(200, { 'Content-Type': TYPES['.txt'], 'Cache-Control': 'public, max-age=300', ...NOINDEX });
    return res.end(req.method === 'HEAD' ? undefined : 'User-agent: *\nDisallow: /\n');
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, { error: 'method not allowed' });
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { return send(res, 400, { error: 'bad path' }); }
  if (rel.endsWith('/')) rel += 'index.html';
  const candidates = path.extname(rel) ? [rel] : [`${rel}.html`, `${rel}/index.html`];
  for (const c of candidates) {
    const file = path.join(WEBSITE, path.normalize(c));
    if (!file.startsWith(WEBSITE + path.sep)) break;
    let stat;
    try { stat = fs.statSync(file); } catch { continue; }
    if (!stat.isFile()) continue;
    const ext = path.extname(file);
    const html = ext === '.html' ? page(file) : null;
    res.writeHead(200, {
      'Content-Type': TYPES[ext] || 'application/octet-stream',
      'Content-Length': html ? html.length : stat.size,
      // File names aren't versioned, so only fonts and images (which rarely change) cache long.
      'Cache-Control': ['.woff2', '.png', '.ico'].includes(ext) ? 'public, max-age=86400' : 'public, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      ...NOINDEX,
    });
    if (req.method === 'HEAD') return res.end();
    if (html) return res.end(html);
    return fs.createReadStream(file).on('error', () => res.destroy()).pipe(res); // the headers have gone: only the connection can say it failed
  }
  const notFound = path.join(WEBSITE, '404.html');
  if (fs.existsSync(notFound)) {
    res.writeHead(404, { 'Content-Type': TYPES['.html'], 'Cache-Control': 'public, max-age=300', ...NOINDEX });
    return req.method === 'HEAD' ? res.end() : res.end(page(notFound));
  }
  return send(res, 404, { error: 'not found' });
}

// ---- phone remote: a live, encrypted pipe between a computer and a phone

const rooms = new Map(); // room -> { hash, pc: Set<res>, phone: Set<res>, minute, count }
const MAX_ROOMS = 5000;
const MAX_LISTENERS = 8; // per side of a room
const MAX_REMOTE_BLOB = 512 * 1024;
const REMOTE_PER_MINUTE = 1800; // messages per room per minute
const HEARTBEAT = 20000; // keeps proxies from closing quiet streams, and lets clients notice dead ones

setInterval(() => {
  for (const r of rooms.values()) for (const res of [...r.pc, ...r.phone]) res.write(': beat\n\n');
  for (const all of listeners.values()) for (const { res } of all) res.write(': beat\n\n');
}, HEARTBEAT).unref();

function announce(r) {
  const data = JSON.stringify({ pc: r.pc.size, phone: r.phone.size });
  for (const res of [...r.pc, ...r.phone]) res.write(`event: here\ndata: ${data}\n\n`);
}

async function remote(req, res, room, action, role) {
  const m = /^Bearer ([0-9a-f]{64})$/.exec(req.headers.authorization || '');
  if (!m) return send(res, 401, { error: 'token required' });
  if (role !== 'pc' && role !== 'phone') return send(res, 400, { error: 'role' });
  const hash = sha256(m[1]);
  let r = rooms.get(room);
  if (r && !sameHash(r.hash, hash)) return send(res, 403, { error: 'wrong token' });
  if (action === 'events' && req.method === 'GET') {
    if (!r) {
      if (rooms.size >= MAX_ROOMS) return send(res, 503, { error: 'server full' });
      r = { hash, pc: new Set(), phone: new Set(), minute: 0, count: 0 };
      rooms.set(room, r);
    }
    if (r[role].size >= MAX_LISTENERS) return send(res, 429, { error: 'too many connections' });
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-store, no-transform',
      'x-accel-buffering': 'no',
      'x-content-type-options': 'nosniff',
    });
    r[role].add(res);
    res.on('close', () => {
      r[role].delete(res);
      if (!r.pc.size && !r.phone.size) rooms.delete(room);
      else announce(r);
    });
    return announce(r);
  }
  if (action === 'send' && req.method === 'POST') {
    if (!r) return send(res, 200, { delivered: 0 });
    const minute = Math.floor(Date.now() / 60000);
    if (r.minute !== minute) Object.assign(r, { minute, count: 0 });
    if (++r.count > REMOTE_PER_MINUTE) return send(res, 429, { error: 'slow down' });
    let blob;
    try {
      blob = JSON.parse(await readBody(req)).blob;
    } catch (err) {
      return send(res, err.status || 400, { error: 'bad json' });
    }
    if (typeof blob !== 'string' || blob.length > MAX_REMOTE_BLOB || !BLOB_RE.test(blob)) return send(res, 400, { error: 'bad message' });
    const to = [...r[role === 'pc' ? 'phone' : 'pc']];
    for (const out of to) out.write(`event: msg\ndata: ${blob}\n\n`);
    return send(res, 200, { delivered: to.length });
  }
  return send(res, 405, { error: 'method not allowed' });
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    if (req.method === 'GET' && url.pathname === '/v1/health') return send(res, 200, { ok: true });
    if (WEBSITE && !url.pathname.startsWith('/v1/')) return serveWebsite(req, res, url);
    const rm = /^\/v1\/remote\/([0-9a-f]{32})\/(events|send)$/.exec(url.pathname);
    if (rm) return await remote(req, res, rm[1], rm[2], url.searchParams.get('role'));
    const lm = /^\/v1\/chains\/([0-9a-f]{32})\/(events|send)$/.exec(url.pathname);
    if (lm) {
      const [, chain, what] = lm;
      const me = url.searchParams.get('me') || '';
      if (req.method !== (what === 'events' ? 'GET' : 'POST')) return send(res, 405, { error: 'method not allowed' });
      if (!ME_RE.test(me)) return send(res, 400, { error: 'me' });
      if (!authorize(req, res, chain, what === 'events')) return;
      return what === 'events' ? listen(req, res, chain, me) : await pass(req, res, chain, me);
    }
    const m = /^\/v1\/chains\/([^/]+)(\/records)?$/.exec(url.pathname);
    if (!m || !CHAIN_RE.test(m[1])) return send(res, 404, { error: 'not found' });
    const chain = m[1];
    const records = !!m[2];
    if (!(records && (req.method === 'GET' || req.method === 'PUT')) && !(!records && req.method === 'DELETE')) {
      return send(res, 405, { error: 'method not allowed' });
    }
    if (!authorize(req, res, chain)) return;
    if (req.method === 'PUT') return await putRecords(req, res, chain, url.searchParams.get('me') || '');
    if (req.method === 'GET') return getRecords(res, chain, url);
    return deleteChain(res, chain);
  } catch (err) {
    console.error(err);
    if (!res.headersSent) send(res, 500, { error: 'server error' });
  }
});

server.requestTimeout = 60000;
server.listen(PORT, HOST, () => console.log(`Operecs sync server on http://${HOST}:${PORT}`));
module.exports = server;
