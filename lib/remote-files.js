'use strict';

// Phone remote, third part: photos, files and copied text sent from the phone. They arrive through
// the same encrypted, numbered commands as everything else (lib/remote.js), a file in parts of up
// to PART bytes. A finished file goes to the Downloads folder, marked as coming from outside like
// any download, and is never opened by itself.

const fs = require('fs');
const path = require('path');
const { Notification, clipboard, shell } = require('electron');
const { addReceived, markAsDownloaded, uniqueDownloadPath } = require('./downloads');

const PART = 256 * 1024;
const MAX_FILE = 200 * 1024 * 1024;
const FROM = 'https://browser.operecs.com/remote';
const QUIET = 60000; // a phone that stops half-way
const open = new Map(); // phone id → { id, name, size, got, next, fd, temp, final, timer }

// Only a file name: no folders, nothing hidden, nothing Windows or macOS can't write.
function safeName(name) {
  const base = String(name || '').split(/[/\\]/).pop().replace(/[\u0000-\u001f\u007f<>:"|?*\u202a-\u202e\u2066-\u2069]/g, '').replace(/^\.+/, '').replace(/[. ]+$/, '').trim();
  const ext = path.extname(base).slice(0, 12);
  const stem = path.basename(base, path.extname(base)).slice(0, 120) || 'From phone';
  return (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(stem) ? `_${stem}` : stem) + ext;
}

function drop(phone) {
  const f = open.get(phone);
  if (!f) return;
  open.delete(phone);
  clearTimeout(f.timer);
  try {
    if (f.fd !== null) fs.closeSync(f.fd);
  } catch {}
  fs.rmSync(f.temp, { force: true });
}

function tell(title, body, onClick) {
  if (!Notification.isSupported() || process.env.OPERECS_TEST_BACKGROUND) return;
  const n = new Notification({ title, body, silent: true });
  if (onClick) n.on('click', onClick);
  n.show();
}

const COMMANDS = {
  'file-start': ({ id, name, size }, p) => {
    drop(p.id);
    const no = (why) => void p.link.send({ t: 'file', id, ok: false, why });
    if (!Number.isInteger(size) || size < 0) return no('That file can’t be sent.');
    if (size > MAX_FILE) return no(`Files can be up to ${MAX_FILE / 1048576} MB.`);
    const final = uniqueDownloadPath(safeName(name));
    const temp = `${final}.part`;
    try {
      const f = { id, size, got: 0, next: 0, fd: fs.openSync(temp, 'wx'), temp, final, timer: null };
      f.timer = setTimeout(() => drop(p.id), QUIET);
      open.set(p.id, f);
    } catch {
      no('It couldn’t be saved on the computer.');
    }
  },
  'file-part': ({ id, n, data }, p) => {
    const f = open.get(p.id);
    if (!f || f.id !== id || n !== f.next || typeof data !== 'string') return;
    const buf = Buffer.from(data, 'base64');
    if (buf.length > PART || f.got + buf.length > f.size) return drop(p.id);
    clearTimeout(f.timer);
    f.timer = setTimeout(() => drop(p.id), QUIET);
    try {
      fs.writeSync(f.fd, buf);
      f.got += buf.length;
      f.next++;
    } catch {
      drop(p.id); // the disk is full, or the folder is gone: file-end says so
    }
  },
  'file-end': ({ id }, p) => {
    const f = open.get(p.id);
    const whole = f && f.id === id && f.got === f.size;
    if (!whole) {
      drop(p.id);
      return void p.link.send({ t: 'file', id, ok: false, why: 'It didn’t arrive in one piece. Try again.' });
    }
    open.delete(p.id);
    clearTimeout(f.timer);
    fs.closeSync(f.fd);
    const file = fs.existsSync(f.final) ? uniqueDownloadPath(path.basename(f.final)) : f.final;
    fs.renameSync(f.temp, file);
    markAsDownloaded(file, FROM); // so the system warns before a program from it runs
    addReceived(file, f.size, FROM);
    p.link.send({ t: 'file', id, ok: true, name: path.basename(file) });
    tell('From your phone', path.basename(file), () => shell.showItemInFolder(file));
  },
  copy: async ({ text }, p) => {
    const words = String(text || '').slice(0, 100000);
    if (!words.trim()) return;
    await clipboard.writeText(words);
    p.link.send({ t: 'note', text: 'Copied. Paste it on the computer.' });
    tell('Copied from your phone', words.replace(/\s+/g, ' ').slice(0, 120));
  },
};

module.exports = { COMMANDS, drop, safeName };
