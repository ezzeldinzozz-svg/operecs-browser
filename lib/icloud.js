'use strict';

// iCloud passwords in our own list under sign-in fields, for as long as Apple doesn't let Operecs start its
// password helper itself (HANDOFF.md). BrowserOS neo may, so a small extension there (neo-extension/) carries
// the messages (lib/neolink.js), and the pairing and the reading happen here (lib/applehelper.js).
// Setting up writes the extension, with a key of its own, into a folder in the profile; the user adds that
// folder in neo. The folder being there is what "on" means; nothing about it is in the settings or in sync.
// A password is read only when a login was picked in the list, after Touch ID where the Mac has it.
// Names from main.js are reached through M (lib/context.js).

const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { app, shell, systemPreferences } = require('electron');
const M = require('./context');
const applepass = require('./applepass');
const { WrongCode, helper } = require('./applehelper');
const neolink = require('./neolink');

const SOURCE = path.join(__dirname, '..', 'neo-extension');
const FILES = ['manifest.json', 'relay.js'];
const APPS = ['/Applications', path.join(os.homedir(), 'Applications')].map((d) => path.join(d, 'BrowserOS neo.app'));
const LOOPBACK = /^(localhost|.+\.localhost|127\.0\.0\.1|\[::1\])$/;

let link = null; // listening for the extension
let apple = null; // the helper at the other end, once there
let ready = false; // …and it answered
let problem = ''; // why the helper can't be reached

const folder = () => path.join(app.getPath('userData'), 'neo-extension');
const neoApp = () => APPS.find((p) => fs.existsSync(p)) || null;
const supported = () => process.platform === 'darwin' && (!!link || !!neoApp());

function pair() {
  try {
    const p = JSON.parse(fs.readFileSync(path.join(folder(), 'pair.json'), 'utf8'));
    return Number.isInteger(p.port) && /^[0-9a-f]{64}$/.test(p.key) ? p : null;
  } catch {
    return null;
  }
}

// off: not set up · away: neo isn't open (or the extension isn't in it) · broken: no helper · locked: wants the code · open
const state = () => (!link ? 'off' : !apple ? 'away' : problem ? 'broken' : !ready ? 'away' : apple.open() ? 'open' : 'locked');
const status = () => ({ supported: supported(), state: state(), problem, folder: link ? folder() : '' });

function changed() {
  for (const { signIn: s } of M.windows) if (s && !(s.code && state() === 'locked')) offer(s.tab, s.info);
}

function start() {
  const p = process.platform === 'darwin' && pair();
  if (!p || link) return;
  for (const f of FILES) fs.writeFileSync(path.join(folder(), f), fs.readFileSync(path.join(SOURCE, f))); // the one of this version
  let say = null;
  const reach = () => {
    ready = false;
    problem = '';
    const mine = (apple = helper((m) => say({ t: 'send', m }), changed));
    mine.begin().then(() => (ready = true), (err) => (problem = err.message)).then(() => apple === mine && changed());
  };
  link = neolink.listen(p, {
    open(s) {
      say = s;
      if (apple) apple.end();
      say({ t: 'reach' });
    },
    message(d) {
      if (d.t === 'up') reach();
      else if (d.t === 'got' && apple) apple.hear(d.m);
      else if (d.t === 'down' && apple) {
        problem = String(d.why || 'the password helper stopped').slice(0, 200);
        apple.end();
        changed();
      }
    },
    close() {
      if (apple) apple.end();
      apple = null;
      ready = false;
      problem = '';
      changed();
    },
  });
}

const freePort = () => new Promise((resolve, reject) => {
  const s = net.createServer().once('error', reject);
  s.listen(0, '127.0.0.1', () => {
    const { port } = s.address();
    s.close(() => resolve(port));
  });
});

async function setUp() {
  if (process.platform !== 'darwin') return;
  if (!pair()) {
    const port = await freePort();
    fs.mkdirSync(folder(), { recursive: true, mode: 0o700 });
    fs.writeFileSync(path.join(folder(), 'pair.json'), JSON.stringify({ port, key: crypto.randomBytes(32).toString('hex') }), { mode: 0o600 });
  }
  start();
}

function turnOff() {
  if (link) link.stop();
  if (apple) apple.end();
  link = apple = null;
  ready = false;
  problem = '';
  for (const f of ['pair.json', ...FILES]) fs.rmSync(path.join(folder(), f), { force: true });
}

const openNeo = () => neoApp() && execFile('open', ['-g', neoApp()], () => {});
const showFolder = () => shell.showItemInFolder(path.join(folder(), 'manifest.json'));

// ---------------------------------------------------------------- under a sign-in field

// The site whose logins may be offered: secure, or a server on this computer.
function hostOf(tab) {
  try {
    const u = new URL(tab.wc.getURL());
    return u.protocol === 'https:' || (u.protocol === 'http:' && LOOPBACK.test(u.hostname)) ? u.hostname : null;
  } catch {
    return null;
  }
}

const APPLE_ROW = { id: 'passwords', label: 'Fill from Apple Passwords…', key: true };

// Shows what there is for this field. w.signIn: { tab, info, host, names, code } while it's up.
async function offer(tab, info) {
  const { w } = tab;
  const host = hostOf(tab);
  const mine = (w.signIn = { tab, info, host, names: [], code: false });
  const rest = applepass.offered() ? [APPLE_ROW] : [];
  const now = host ? state() : 'off';
  let items = rest;
  if (now === 'open') {
    try {
      const names = await apple.names(host);
      if (w.signIn !== mine) return; // the field was left meanwhile
      mine.names = names;
    } catch {}
    if (state() === 'open' && mine.names.length) items = mine.names.map((label, i) => ({ id: `login:${i}`, label: label || 'No user name', detail: 'iCloud passwords' }));
    else if (state() !== 'open' && w.signIn === mine) return void offer(tab, info);
  } else if (now === 'locked') items = [{ id: 'unlock', label: 'Unlock iCloud passwords…', key: true }];
  else if (now === 'away' && neoApp()) items = [{ id: 'neo', label: 'Open neo for iCloud passwords', key: true }, ...rest];
  if (items.length) M.showSignIn(tab, info, { items });
  else M.hideAutofill(w);
}

function askCode(w, message = '') {
  const s = w.signIn;
  if (!s) return;
  s.code = true; // stays while the field isn't focused (the digits are typed into the list)
  M.showSignIn(s.tab, s.info, { items: [], code: { message } });
  w.autofillView.webContents.focus();
}

async function unlock(w) {
  askCode(w);
  try {
    await apple.showCode();
  } catch (err) {
    if (w.signIn?.code) askCode(w, `That didn’t work: ${err.message}.`);
  }
}

async function code(w, digits) {
  const s = w.signIn;
  if (!s?.code || !apple || !/^\d{6}$/.test(digits)) return;
  try {
    await apple.enterCode(digits);
  } catch (err) {
    if (w.signIn !== s) return;
    askCode(w, err instanceof WrongCode ? 'Not that one. Your Mac shows a new code.' : `That didn’t work: ${err.message}.`);
    if (apple) apple.showCode().catch(() => {});
    return;
  }
  if (w.signIn !== s) return;
  s.tab.wc.focus();
  offer(s.tab, s.info);
}

// Asked every time; a Mac without Touch ID (or with its lid closed) goes by the click on the login.
async function finger(host) {
  if (!systemPreferences.canPromptTouchID()) return true;
  return systemPreferences.promptTouchID(`fill in your password for ${host}`).then(() => true, () => false);
}

async function login(w, n) {
  const s = w.signIn;
  const user = s && s.names[n];
  M.hideAutofill(w);
  if (user === undefined || !apple || s.tab.wc.isDestroyed()) return;
  let found = { username: user, password: '' };
  if (s.info.password) {
    if (!(await module.exports.finger(s.host))) return;
    found = apple && (await apple.password(s.host, user).catch(() => null));
  }
  const { wc } = s.tab;
  if (!found || wc.isDestroyed() || hostOf(s.tab) !== s.host) return; // the page went elsewhere
  wc.focus();
  wc.mainFrame.send('autofill:login', { host: s.host, ...found });
}

// A row of the list was picked. True: it was one of ours.
function choose(w, id) {
  if (id === 'unlock') unlock(w);
  else if (id === 'neo') M.hideAutofill(w), openNeo();
  else if (/^login:\d+$/.test(id)) login(w, Number(id.slice(6)));
  else return false;
  return true;
}

module.exports = { choose, code, finger, neoApp, offer, on: () => !!link, openNeo, setUp, showFolder, start, status, turnOff };
