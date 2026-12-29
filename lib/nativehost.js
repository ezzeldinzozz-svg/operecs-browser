'use strict';

// Extensions that talk to an app on this computer (chrome.runtime.connectNative), such as iCloud
// Passwords, 1Password or KeePassXC. It takes the place of the extension library's own launcher, which
// loses the app on Windows in ways the extension can only call "not installed":
//
// - it looked in one place of the registry and searched the answer for the word "(Default)", which other
//   languages translate
// - it refused apps from the Microsoft Store that are started by their alias (a link in
//   %LOCALAPPDATA%\Microsoft\WindowsApps), because such a link can't be opened as a file
// - messages that arrive in pieces, or two at once, or with other letters than a–z, broke
//
// Apple's helper is started by its alias first: by its full path Windows may run it outside its package,
// where it can't see that Passwords is turned on in iCloud for Windows.

const { execFile, spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { app } = require('electron');

const APPLE = {
  name: 'com.apple.passwordmanager',
  alias: 'iCloudPasswordsExtensionHelper.exe',
  extensions: ['pejdijmoenmkgeppbflobdenhhabjlaj', 'mfbcdcnpokpoajjciilocoachedjkima'], // Chrome's and Edge's
};
const MAX = 64 * 1024 * 1024; // no message is longer; anything that says so isn't talking our language

// ---------------------------------------------------------------- finding the app

// What `reg query <key> /ve` says: "    (Default)    REG_SZ    C:\…\app.json", the first word translated
const registryValue = (text) => (/\sREG_(?:EXPAND_)?SZ\s+(.+?)\s*$/m.exec(text) || [])[1] || null;

function askRegistry(key, view) {
  const reg = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'reg.exe');
  return new Promise((resolve) => execFile(reg, ['query', key, '/ve', `/reg:${view}`], { windowsHide: true, timeout: 5000 }, (err, out) => resolve(err ? null : registryValue(out))));
}

async function manifests(name, { platform = process.platform, env = process.env, ask = askRegistry } = {}) {
  const file = `${name}.json`;
  if (platform === 'win32') {
    const keys = [];
    for (const browser of ['Google\\Chrome', 'Chromium', 'Microsoft\\Edge']) {
      for (const hive of ['HKCU', 'HKLM']) for (const view of [32, 64]) keys.push([`${hive}\\Software\\${browser}\\NativeMessagingHosts\\${name}`, view]);
    }
    const found = await Promise.all(keys.map(([key, view]) => ask(key, view)));
    return [...new Set(found.filter(Boolean).map((f) => f.replace(/^"|"$/g, '').replace(/%([^%]+)%/g, (all, v) => env[v] || all)))];
  }
  const own = path.join(app.getPath('userData'), 'NativeMessagingHosts', file);
  if (platform === 'darwin') return [path.join('/Library/Google/Chrome/NativeMessagingHosts', file), path.join(os.homedir(), 'Library/Application Support/Google/Chrome/NativeMessagingHosts', file), own];
  return [path.join('/etc/opt/chrome/native-messaging-hosts', file), path.join(os.homedir(), '.config/google-chrome/NativeMessagingHosts', file), own];
}

const there = (file) => fs.promises.lstat(file).then(() => true, (err) => err.code !== 'ENOENT' && err.code !== 'ENOTDIR');

// The programs to try for this extension, the best one first, and why there are none
async function programs(name, extensionId, on = {}) {
  const { platform = process.platform, env = process.env, read = (f) => fs.promises.readFile(f, 'utf8'), exists = there } = on;
  const win = platform === 'win32';
  const p = win ? path.win32 : path;
  if (!/^\w+(\.\w+)*$/.test(name)) return { list: [], why: 'not a name' };
  const list = [];
  let why = 'not installed';
  for (const file of await manifests(name, on)) {
    let config;
    try {
      config = JSON.parse((await read(file)).replace(/^\uFEFF/, ''));
    } catch (err) {
      if (err.code !== 'ENOENT') why = `${file}: ${err.message}`;
      continue;
    }
    if (!config || config.name !== name || typeof config.path !== 'string' || config.type !== 'stdio' || !Array.isArray(config.allowed_origins)) why = `${file} isn't complete`;
    else if (!config.allowed_origins.includes(`chrome-extension://${extensionId}/`)) why = `${file} doesn't allow this extension`;
    else if (win) list.push(p.resolve(p.dirname(file), config.path)); // (may be given from where the file is)
    else if (p.isAbsolute(config.path)) list.push(config.path);
  }
  if (win && name === APPLE.name && APPLE.extensions.includes(extensionId) && env.LOCALAPPDATA) {
    const alias = p.join(env.LOCALAPPDATA, 'Microsoft', 'WindowsApps', APPLE.alias);
    if (await exists(alias)) list.unshift(alias);
  }
  return { list: [...new Set(list)], why };
}

// ---------------------------------------------------------------- talking to it

// Each message is its length in bytes (4 of them, the smallest first), then JSON
function pack(message) {
  const body = Buffer.from(JSON.stringify(message));
  const head = Buffer.alloc(4);
  head.writeUInt32LE(body.length);
  return Buffer.concat([head, body]);
}

function unpacker(onMessage) {
  let rest = Buffer.alloc(0);
  return (data) => {
    rest = Buffer.concat([rest, data]);
    while (rest.length >= 4) {
      const size = rest.readUInt32LE(0);
      if (size > MAX) throw new Error('not a message');
      if (rest.length < 4 + size) return;
      const text = rest.toString('utf8', 4, 4 + size);
      rest = rest.subarray(4 + size);
      onMessage(JSON.parse(text));
    }
  };
}

// One conversation. If a program can't be started, or leaves without a word, the next one gets its turn.
function talk(name, extensionId, { onMessage, onClose }) {
  let child = null;
  let closed = false;
  let answered = false;
  let said = []; // until the first answer: the next program has to hear it too
  const write = (message) => child.stdin.write(pack(message));

  function close(why) {
    if (closed) return;
    closed = true;
    if (why) console.warn(`Native app ${name}: ${why}`);
    if (child) child.kill();
    child = null;
    onClose();
  }
  function start(list, why) {
    if (closed) return;
    const [program, ...others] = list;
    if (!program) return close(why);
    const origin = `chrome-extension://${extensionId}/`;
    let it;
    try {
      it = spawn(program, process.platform === 'win32' ? [origin, '--parent-window=0'] : [origin]);
    } catch (err) {
      return start(others, err.message);
    }
    child = it;
    let over = false;
    const ended = (reason) => {
      if (over || child !== it) return;
      over = true;
      child = null;
      if (answered) close();
      else start(others, reason);
    };
    const read = unpacker((message) => {
      answered = true;
      said = [];
      if (!closed) onMessage(message);
    });
    it.stdout.on('data', (data) => {
      try {
        read(data);
      } catch (err) {
        close(err.message);
      }
    });
    it.stderr.resume(); // (nobody reads it, but a full pipe would stop the app)
    it.stdin.on('error', () => {}); // it has left; "close" follows
    it.on('error', (err) => ended(err.message));
    it.on('close', (code) => ended(`${program} left (${code})`));
    said.forEach(write);
  }
  programs(name, extensionId).then(({ list, why }) => start(list, why)).catch((err) => close(err.message));

  return {
    send(message) {
      if (closed) return;
      if (!answered) said.push(message);
      if (child) write(message);
    },
    close: () => close(),
  };
}

// ---------------------------------------------------------------- for the extension library

function install(extensions) {
  const { router } = extensions.ctx;
  const open = new Map();
  const tell = (sender, ...args) => {
    try {
      sender.send(...args);
    } catch {} // the extension's worker has ended
  };
  const needs = { permission: 'nativeMessaging' };

  router.handle('runtime.connectNative', async ({ extension, sender }, id, name) => {
    const channel = `crx-native-msg-${id}`;
    const host = talk(String(name), extension.id, {
      onMessage: (message) => tell(sender, channel, message),
      onClose: () => {
        open.delete(id);
        sender.ipc.off(channel, hear);
        tell(sender, `${channel}-disconnect`);
      },
    });
    const hear = (_event, message) => host.send(message);
    sender.ipc.on(channel, hear);
    open.set(id, host);
  }, needs);

  router.handle('runtime.disconnectNative', (_event, id) => open.get(id)?.close(), needs);

  router.handle('runtime.sendNativeMessage', ({ extension }, name, message) => new Promise((resolve) => {
    const host = talk(String(name), extension.id, {
      onMessage: (answer) => {
        resolve(answer);
        host.close();
      },
      onClose: () => resolve(undefined),
    });
    host.send(message);
  }), needs);
}

module.exports = { install, pack, programs, registryValue, unpacker };
