'use strict';

// The pictures of your tabs (Step back, and pointing at a tab), kept over a restart: without them every
// tab would be an empty card until it's opened again. One file per tab in <profile>/pictures, named by
// a random id the saved session holds, and encrypted with a key that is itself kept with the system
// keychain's (as cookies are). Never for private windows, web apps or Operecs' own pages. Clearing the
// history removes them; so does a day without a tab that needs them.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { app, safeStorage } = require('electron');
const { isWeb } = require('./urls');
const { pageOf, untraced } = require('./tabs');
const M = require('./context');

const DAY = 86400000;
const folder = () => path.join(app.getPath('userData'), 'pictures');
const fileOf = (id) => path.join(folder(), id);
const goodId = (id) => typeof id === 'string' && /^[0-9a-f]{24}$/.test(id);

let key = null;
function theKey() {
  if (key) return key;
  if (!safeStorage.isEncryptionAvailable()) return null;
  try {
    key = Buffer.from(safeStorage.decryptString(Buffer.from(M.store.data.pictureKey, 'base64')), 'base64');
  } catch {
    // the first time, or a profile brought over from another computer: the old ones can't be read
    fs.rmSync(folder(), { recursive: true, force: true });
    key = crypto.randomBytes(32);
    M.store.data.pictureKey = safeStorage.encryptString(key.toString('base64')).toString('base64');
    M.store.save();
  }
  return key;
}

// jpeg: the picture; at and ratio as in tab.picture
async function save(tab, jpeg) {
  if (untraced(tab) || tab.w.app || tab.w.agent || !isWeb(pageOf(tab).url)) return;
  tab.pictureId ||= crypto.randomBytes(12).toString('hex');
  await write(fileOf(tab.pictureId), tab.picture, jpeg);
}

// One encrypted picture in a file (also lib/timeline.js); at: when it was taken, ratio: height / width
async function write(file, { at, ratio }, jpeg) {
  const k = theKey();
  if (!k) return;
  const head = Buffer.alloc(16);
  head.writeDoubleLE(at, 0);
  head.writeDoubleLE(ratio, 8);
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', k, iv);
  const body = Buffer.concat([c.update(head), c.update(jpeg), c.final()]);
  await fs.promises.mkdir(path.dirname(file), { recursive: true, mode: 0o700 });
  const part = `${file}.${crypto.randomBytes(3).toString('hex')}`; // two may be on their way
  await fs.promises.writeFile(part, Buffer.concat([iv, c.getAuthTag(), body]), { mode: 0o600 });
  await fs.promises.rename(part, file);
}

// { at, ratio, jpeg }, or null when there is none that can be read
async function read(file) {
  try {
    const data = await fs.promises.readFile(file);
    const d = crypto.createDecipheriv('aes-256-gcm', theKey(), data.subarray(0, 12));
    d.setAuthTag(data.subarray(12, 28));
    const plain = Buffer.concat([d.update(data.subarray(28)), d.final()]);
    return { at: plain.readDoubleLE(0), ratio: plain.readDoubleLE(8), jpeg: plain.subarray(16) };
  } catch {
    return null;
  }
}

// A tab that came back (a saved session, a reopened tab) gets the picture it had.
async function load(tab, id) {
  if (!goodId(id) || untraced(tab)) return;
  if (!M.allTabs().some((t) => t !== tab && t.pictureId === id)) tab.pictureId = id; // (a duplicated tab gets a file of its own)
  const p = await read(fileOf(id));
  if (!p || tab.preview) return; // none was kept, or it has a newer one by now
  tab.preview = `data:image/jpeg;base64,${p.jpeg.toString('base64')}`;
  tab.picture = { at: p.at, ratio: p.ratio };
}

// Every picture a tab could still come back with.
function wanted() {
  const ids = new Set();
  const all = (histories) => (histories || []).forEach((h) => h && h.picture && ids.add(h.picture));
  for (const w of M.windows) {
    for (const t of w.tabs) if (t.pictureId) ids.add(t.pictureId);
    all(w.closedTabs.map((c) => c.history));
  }
  for (const w of (M.store.data.session && M.store.data.session.windows) || []) all(w.tabs);
  all((M.store.data.tidy || []).map((x) => x.history));
  return ids;
}

async function sweep() {
  const names = await fs.promises.readdir(folder()).catch(() => []);
  const keep = wanted();
  for (const name of names) {
    if (keep.has(name)) continue;
    const file = fileOf(name);
    const s = await fs.promises.stat(file).catch(() => null);
    if (s && Date.now() - s.mtimeMs > DAY) await fs.promises.rm(file, { force: true });
  }
}

// "Clear browsing data" with history: the pictures made since then.
async function forget(since = 0) {
  if (!since) return fs.promises.rm(folder(), { recursive: true, force: true });
  for (const name of await fs.promises.readdir(folder()).catch(() => [])) {
    const s = await fs.promises.stat(fileOf(name)).catch(() => null);
    if (s && s.mtimeMs >= since) await fs.promises.rm(fileOf(name), { force: true });
  }
}

function init() {
  const run = () => sweep().catch((err) => console.warn('Tab pictures:', err.message));
  setTimeout(run, 60000).unref();
  setInterval(run, DAY / 4).unref();
}

module.exports = { forget, init, load, read, save, sweep, write };
