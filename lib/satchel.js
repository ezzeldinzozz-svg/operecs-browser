'use strict';

// Operecs Satchel (the owner's server of Markdown pages, grouped by project) for notes: a note
// linked to a page stays in step with it, both ways. Talks to the server's MCP address with an
// access key kept encrypted on this computer. Names from main.js are reached through M.
//
// store.data.satchel: { url, key (encrypted) }
// store.data.satchelLinks: { note file: { project, title, version, hash } }: the page's version and
// the note's text when they were last the same. Satchel refuses a change made from an older version.

const crypto = require('crypto');
const os = require('os');
const { net, safeStorage } = require('electron');
const M = require('./context');

const hash = (text) => crypto.createHash('sha256').update(text).digest('hex');
const links = () => (M.store.data.satchelLinks ||= {});
const linkOf = (file) => (Object.hasOwn(links(), file) ? links()[file] : null);

// "satchel.example.com" -> its MCP address. Only https, or this computer.
function addressOf(text) {
  const t = String(text || '').trim();
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
  } catch {
    return '';
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return '';
  if (url.username || url.password || (!url.hostname.includes('.') && !local)) return '';
  return `${url.origin}/mcp`;
}

async function call(tool, args = {}, settings = M.store.data.satchel) {
  if (!settings) throw new Error('Satchel isn’t connected');
  let key = settings.plainKey;
  if (!key) {
    try {
      key = safeStorage.decryptString(Buffer.from(settings.key, 'base64'));
    } catch {
      throw new Error('the saved access key can’t be read; connect Satchel again in Settings');
    }
  }
  let res;
  try {
    res = await net.fetch(settings.url, {
      method: 'POST',
      credentials: 'omit',
      redirect: 'error', // the key only ever goes to the address the user typed
      signal: AbortSignal.timeout(15000),
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: tool, arguments: args } }),
    });
  } catch {
    throw Object.assign(new Error('Satchel can’t be reached right now'), { offline: true });
  }
  if (res.status === 401) throw new Error('Satchel doesn’t accept this access key');
  if (!res.ok) throw new Error(`Satchel answered ${res.status}`);
  const text = await res.text();
  let reply;
  try {
    reply = JSON.parse(/^\s*\{/.test(text) ? text : /^data:\s*(.+)$/m.exec(text)[1]);
  } catch {
    throw new Error('this address isn’t a Satchel');
  }
  const said = reply.result && reply.result.content && reply.result.content[0] ? reply.result.content[0].text : '';
  if (reply.error || !reply.result || reply.result.isError) throw new Error(String((reply.error && reply.error.message) || said || 'Satchel refused').slice(0, 300));
  return JSON.parse(said);
}

async function connect(address, key) {
  const url = addressOf(address);
  if (!url) throw new Error('Enter an https address, like satchel.example.com');
  const k = String(key || '').trim();
  if (!k || /\s/.test(k) || k.length > 500) throw new Error('Enter the access key');
  if (!safeStorage.isEncryptionAvailable()) throw new Error('This computer can’t keep the key safely');
  await call('list_projects', {}, { url, plainKey: k }); // works before it's kept
  M.store.data.satchel = { url, key: safeStorage.encryptString(k).toString('base64') };
  M.store.save();
}

// Connecting without copying a key: Operecs makes a secret and opens Satchel with its hash. The
// owner, signed in there, checks the short code and allows it; only then does the secret get a key.
const PAIR_MS = 5 * 60000;
let pairing = null; // { code, error } while waiting for the owner
const computer = () => os.hostname().replace(/\.(local|lan|home)$/i, '').replace(/[\x00-\x1f]/g, ' ').trim().slice(0, 60) || 'Computer';
function pair(w, address, every = 2000) {
  const url = addressOf(address);
  if (!url) throw new Error('Enter an https address, like satchel.example.com');
  const { origin } = new URL(url);
  const secret = crypto.randomBytes(32).toString('base64url');
  const challenge = hash(secret);
  const mine = (pairing = { code: `${challenge.slice(0, 3)}-${challenge.slice(3, 6)}`.toUpperCase(), error: '' });
  M.createTab(w, `${origin}/#/connect/${challenge}/${encodeURIComponent(computer())}`);
  const end = Date.now() + PAIR_MS;
  const ask = async () => {
    if (pairing !== mine) return; // cancelled, or started again
    if (Date.now() > end) return void (mine.error = 'Nobody allowed it in time. Try again.');
    try {
      const res = await net.fetch(`${origin}/api/connect/claim`, {
        method: 'POST',
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(10000),
        headers: { 'content-type': 'application/json', 'x-satchel': '1' },
        body: JSON.stringify({ secret }),
      });
      const { key } = res.ok ? await res.json() : {};
      if (res.status === 401 || res.status === 404) return void (mine.error = 'This Satchel needs an update first, or use an access key.');
      if (key && pairing === mine) {
        await connect(address, key);
        pairing = null;
        return;
      }
    } catch (err) {
      if (/^Satchel doesn/.test(err.message)) return void (mine.error = err.message);
      // not reached this time: ask again
    }
    setTimeout(ask, every);
  };
  ask();
  return mine.code;
}
const cancelPairing = () => void (pairing = null);

function disconnect() {
  delete M.store.data.satchel;
  delete M.store.data.satchelLinks; // the notes and the pages both stay
  M.store.save();
}
const state = () => ({ pairing: pairing && { ...pairing }, connected: !!M.store.data.satchel, host: M.store.data.satchel ? new URL(M.store.data.satchel.url).host : '' });

const projects = async () => (await call('list_projects')).map((p) => p.project);
const pages = async (project) => (await call('get_project_context', { project })).map((p) => p.title);

const remember = (file, project, title, version, text) => {
  links()[file] = { project, title, version, hash: hash(text) };
  M.store.save();
};
const missing = (err) => /^No page /.test(err.message);

async function create(file, project, title, text) {
  const { version } = await call('create_page', { project, title, body: text });
  remember(file, project, title, version, text);
}
async function readPage(project, title) {
  const page = await call('read_page', { project, title });
  return { project: page.project || project, title: page.title || title, body: String(page.body), version: Number(page.version) };
}
function unlink(file) {
  delete links()[file];
  M.store.save();
}
function renamed(from, to) {
  if (!linkOf(from)) return;
  links()[to] = links()[from];
  unlink(from);
}

// Brings a note and its page in step. `write(text)` changes the note; `choose` ('mine' | 'theirs')
// settles it when both changed since they last matched.
// -> { state: 'same' | 'sent' | 'received' | 'conflict' | 'gone' }
async function sync(file, text, write, choose) {
  const link = linkOf(file);
  if (!link) return { state: 'none' };
  let page;
  try {
    page = await readPage(link.project, link.title);
  } catch (err) {
    if (missing(err)) return { state: 'gone' };
    throw err;
  }
  if (page.body === text) {
    if (page.version !== link.version || link.hash !== hash(text)) remember(file, link.project, link.title, page.version, text);
    return { state: 'same' };
  }
  const mine = hash(text) !== link.hash;
  const theirs = page.version !== link.version;
  if (mine && theirs && !choose) return { state: 'conflict', theirs: page.body };
  if (choose === 'theirs' || (theirs && !mine)) {
    if ((await write(page.body)) === false) return { state: 'conflict', theirs: page.body }; // it changed while we asked
    remember(file, link.project, link.title, page.version, page.body);
    return { state: 'received' };
  }
  const { version } = await call('update_page', { project: link.project, title: link.title, body: text, base_version: page.version });
  remember(file, link.project, link.title, version, text);
  return { state: 'sent' };
}

module.exports = { addressOf, cancelPairing, connect, create, disconnect, linkOf, pages, pair, projects, readPage, remember, renamed, state, sync, unlink };
