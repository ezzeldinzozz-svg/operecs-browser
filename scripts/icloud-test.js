'use strict';

// iCloud passwords through neo, with stand-ins at both ends: the real extension code (neo-extension/relay.js)
// runs here instead of in neo, and a pretend helper answers it the way Apple's does, with made-up logins.
//   node scripts/icloud-test.js

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const vm = require('vm');
const { check, harness, same, sleep } = require('./test-harness');
const { EXTENSION } = require('../lib/neolink');

const PAGES = {
  '/login': '<form><input id="user" autocomplete="username"><input id="pass" type="password"></form>',
  '/name-first': '<form><input id="user" autocomplete="username"></form>',
  '/join': '<form><input id="user" type="email"><input id="pass" type="password" autocomplete="new-password"><input id="again" type="password" autocomplete="new-password"></form>',
};
const site = http.createServer((req, res) => res.setHeader('content-type', 'text/html').end(`<!doctype html><title>Page</title><body style="padding:60px">${PAGES[req.url] || ''}`));
const t = harness({ file: __filename, ports: 9300, site, parts: { fill, guard } });
const { at, inPage, main, open, shot, until } = t;

// ---- the pretend helper: the other half of the pairing (the server's side of SRP-6a)

const N = BigInt(/N = BigInt\('(0x[0-9A-F]+)'\)/.exec(fs.readFileSync(path.join(__dirname, '..', 'lib', 'applehelper.js'), 'utf8'))[1]);
const sha = (...p) => crypto.createHash('sha256').update(Buffer.concat(p.map((x) => Buffer.from(x)))).digest();
const num = (b) => BigInt(`0x${b.toString('hex')}`);
const buf = (n) => Buffer.from(n.toString(16).padStart(Math.ceil(n.toString(16).length / 2) * 2, '0'), 'hex');
const pad = (b) => Buffer.concat([Buffer.alloc(384 - b.length), b]);
const pow = (b, e) => {
  let r = 1n;
  for (b %= N; e; e >>= 1n, b = (b * b) % N) if (e & 1n) r = (r * b) % N;
  return r;
};
const LOGINS = { 'login.localhost': { 'anna@mail.example': 'made-up-1', 'team@mail.example': 'made-up-2' }, 'many.localhost': Object.fromEntries(Array.from({ length: 25 }, (_, i) => [`person${i + 1}@mail.example`, `made-up-many-${i + 1}`])) };

function pretendHelper(reply, seen) {
  let s = null;
  const pake = (o) => reply({ cmd: 2, payload: { PAKE: Buffer.from(JSON.stringify(o)).toString('base64') } });
  return (m) => {
    seen.push(m);
    if (m.cmd === 14) return reply({ cmd: 14, capabilities: { shouldUseBase64: true, secretSessionVersion: 1 } });
    if (m.cmd === 2) {
      const d = JSON.parse(Buffer.from(m.msg.PAKE, 'base64'));
      if (d.MSG === 0) {
        const code = String(crypto.randomInt(1e6)).padStart(6, '0');
        const salt = crypto.randomBytes(16);
        const b = num(crypto.randomBytes(32));
        const v = pow(5n, num(sha(salt, sha(`${d.TID}:${code}`))));
        const B = (num(sha(buf(N), pad(buf(5n)))) * v + pow(5n, b)) % N;
        s = { id: d.TID, code, salt, b, v, B, A: Buffer.from(d.A, 'base64') };
        seen.code = code;
        return pake({ TID: s.id, MSG: 1, PROTO: 1, B: buf(B).toString('base64'), s: salt.toString('base64') });
      }
      const u = num(sha(pad(s.A), pad(buf(s.B))));
      const K = sha(buf(pow(num(s.A) * pow(s.v, u), s.b)));
      const hg = sha(pad(buf(5n)));
      const M = sha(sha(buf(N)).map((x, i) => x ^ hg[i]), sha(s.id), s.salt, s.A, buf(s.B), K);
      if (!M.equals(Buffer.from(d.M, 'base64'))) return pake({ TID: s.id, MSG: 3, ErrCode: 1 });
      s.key = K.subarray(0, 16);
      return pake({ TID: s.id, MSG: 3, ErrCode: 0, HAMK: sha(s.A, M, K).toString('base64') });
    }
    const sealed = Buffer.from(JSON.parse(m.payload.SMSG).SDATA, 'base64');
    const d = crypto.createDecipheriv('aes-128-gcm', s.key, sealed.subarray(-16));
    d.setAuthTag(sealed.subarray(-32, -16));
    const q = JSON.parse(d.update(sealed.subarray(0, -32), undefined, 'utf8') + d.final('utf8'));
    const saved = LOGINS[q.URL] || {};
    const Entries = m.cmd === 4 ? Object.keys(saved).map((USR) => ({ USR, sites: [q.URL] })) : saved[q.USR] ? [{ USR: q.USR, PWD: saved[q.USR] }] : [];
    const iv = crypto.randomBytes(16);
    const c = crypto.createCipheriv('aes-128-gcm', s.key, iv);
    const body = Buffer.concat([iv, c.update(JSON.stringify({ STATUS: Entries.length ? 0 : 3, Entries })), c.final(), c.getAuthTag()]);
    reply({ cmd: m.cmd, payload: { SMSG: { TID: s.id, SDATA: body.toString('base64') } } });
  };
}

// ---- neo, as far as the extension can tell

function pretendNeo(pair) {
  const seen = []; // everything that went through the extension
  const said = [];
  const sockets = [];
  const event = (list = []) => ({ list, addListener: (f) => list.push(f) });
  let running = 0;
  const chrome = {
    alarms: { create() {}, onAlarm: event() },
    runtime: {
      getURL: (f) => f, onInstalled: event(), onStartup: event(),
      connectNative() {
        running++;
        const [onMessage, onDisconnect] = [event(), event()];
        const hear = pretendHelper((m) => setTimeout(() => (said.push(JSON.stringify(m)), onMessage.list.forEach((f) => f(m)))), seen);
        return { onMessage, onDisconnect, postMessage: (m) => hear(structuredClone(m)), disconnect: () => running-- };
      },
    },
  };
  class Socket extends WebSocket {
    constructor(url) {
      super(url, { headers: { Origin: `chrome-extension://${EXTENSION}` } });
      sockets.push(this);
    }
  }
  let stopped = false;
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'neo-extension', 'relay.js'), 'utf8'), {
    chrome, crypto: crypto.webcrypto, TextEncoder, Uint8Array, JSON,
    WebSocket: Socket, fetch: async () => ({ json: async () => pair }), setTimeout: (f, ms) => setTimeout(() => stopped || f(), Math.min(ms, 300)),
  });
  return { seen, said, running: () => running, quit() { stopped = true; sockets.forEach((s) => s.close()); } };
}

const list = (body) => inPage('browser://ui/autofill.html', body);
const text = () => list("return document.getElementById('box').innerText.trim()").catch(() => '');
const shown = () => main('return !!w.autofillView && w.autofillView.getVisible()');
const IC = "const ic = req('./lib/icloud');";
const state = () => main(`${IC} return ic.status().state`);
const focus = (id) => main(`M.hideAutofill(w); await tab.wc.executeJavaScript("document.getElementById('${id}').dispatchEvent(new FocusEvent('focusin', { bubbles: true })); 1"); return 1`);
const values = () => main(`return tab.wc.executeJavaScript("[...document.querySelectorAll('input')].map((i) => i.value)")`);
const type = (digits) => list(`const i = document.getElementById('digits'); i.value = '${digits}'; i.dispatchEvent(new Event('input')); return 1`);

// Turned on, with a pretend neo; no finger is ever asked for and the real neo is never opened.
async function begin() {
  await main(`${IC} globalThis.fingers = []; globalThis.allow = true; globalThis.opened = 0; ic.finger = async (h) => { fingers.push(h); return allow; }; ic.openNeo = () => opened++; await ic.setUp(); return 1`);
  return main(`return JSON.parse(req('fs').readFileSync(req('path').join(E.app.getPath('userData'), 'neo-extension', 'pair.json'), 'utf8'))`);
}

async function fill() {
  const pair = await begin();
  check('the folder for neo is written, its key only for this user', (await main("const fs = req('fs'); const d = req('path').join(E.app.getPath('userData'), 'neo-extension'); return fs.readdirSync(d).sort().join() + ' ' + (fs.statSync(d + '/pair.json').mode & 0o777).toString(8)")) === 'manifest.json,pair.json,relay.js 600');
  check('it waits for neo', (await state()) === 'away');
  const neo = pretendNeo(pair);
  check('neo connects, and the code is wanted', !!(await until(async () => (await state()) === 'locked', 6000)), await state());

  await open(at('login', '/login'));
  await focus('user');
  check('a sign-in field offers to unlock', !!(await until(async () => (await text()) === 'Unlock iCloud passwords…', 3000)), await text());
  await shot('unlock', 'browser://ui/autofill.html');
  check('no code on the screen before that', !neo.seen.code);
  await list("document.querySelector('.row').click(); return 1");
  check('then the code is asked for', !!(await until(async () => neo.seen.code && /6 digits/.test(await text()), 4000)), await text());
  await main("tab.wc.executeJavaScript(\"document.dispatchEvent(new FocusEvent('focusout')); 1\"); await sleep(400); return 1");
  check('the box stays while the field isn’t focused', await shown());
  await shot('code', 'browser://ui/autofill.html');
  const first = neo.seen.code;
  await type(first === '111111' ? '222222' : '111111');
  check('a wrong code brings a new one', !!(await until(async () => neo.seen.code !== first && /shows a new code/.test(await text()), 5000)), await text());
  await type(neo.seen.code);
  check('the right one shows this site’s logins', !!(await until(async () => /anna@mail.example[\s\S]*team@mail.example/.test(await text()), 5000)), await text());
  await shot('logins', 'browser://ui/autofill.html');
  check('nothing is filled in by itself', same(await values(), ['', '']) && (await main('return fingers.length')) === 0);

  await main('allow = false; return 1');
  await list("document.querySelectorAll('.row')[1].click(); return 1");
  await until(() => main('return fingers.length === 1'), 3000);
  await sleep(300);
  check('no finger, no password', same(await values(), ['', '']) && !neo.seen.some((m) => m.cmd === 5));
  await main('allow = true; return 1');
  await focus('pass');
  await until(async () => (await shown()) && /team@/.test(await text()), 3000);
  await list("document.querySelectorAll('.row')[1].click(); return 1");
  check('the picked login is filled in', !!(await until(async () => same(await values(), ['team@mail.example', 'made-up-2']), 4000)), (await values()).join());
  check('Touch ID names the site', (await main('return fingers.join()')) === 'login.localhost,login.localhost');
  const through = JSON.stringify(neo.seen) + neo.said.join('');
  const plain = through + [...through.matchAll(/[A-Za-z0-9+/=]{16,}/g)].map(([s]) => Buffer.from(s, 'base64').toString('latin1')).join('');
  check('neo saw neither the name, the password nor the code', !/made-up|mail\.example/.test(plain) && !through.includes(neo.seen.code));

  await main('fingers.length = 0; return 1');
  await open(at('login', '/name-first'));
  await focus('user');
  await until(async () => (await shown()) && /anna@/.test(await text()), 3000);
  const reads = neo.seen.filter((m) => m.cmd === 5).length;
  await list("document.querySelector('.row').click(); return 1");
  check('a page that asks for the name first gets only that', !!(await until(async () => same(await values(), ['anna@mail.example']), 3000)) && neo.seen.filter((m) => m.cmd === 5).length === reads && (await main('return fingers.length')) === 0);

  await open(at('many', '/login'));
  await focus('pass');
  check('every saved login is in the list', !!(await until(async () => (await shown()) && (await list("return document.querySelectorAll('.row').length")) === 25, 3000)), await text());
  await shot('many', 'browser://ui/autofill.html');
  const seenLast = () => list("const r = [...document.querySelectorAll('.row')].at(-1).getBoundingClientRect(); return r.bottom <= innerHeight");
  const before = await seenLast();
  await main("for (let i = 0; i < 12; i++) { w.autofillView.webContents.sendInputEvent({ type: 'mouseWheel', x: 100, y: 100, deltaX: 0, deltaY: -200, canScroll: true }); await sleep(60); } return 1");
  check('a long list scrolls to its end', !before && !!(await until(seenLast, 3000)) && (await shown()));
  await shot('many-end', 'browser://ui/autofill.html');
  await list("[...document.querySelectorAll('.row')].at(-1).click(); return 1");
  check('the last one can be picked', !!(await until(async () => same(await values(), ['person25@mail.example', 'made-up-many-25']), 4000)), (await values()).join());

  await open(at('login', '/join'));
  await focus('pass');
  await sleep(400);
  check('nothing is offered where a new account is made', !(await shown()));

  await open(at('login', '/login'));
  await main("ic = req('./lib/icloud'); ic.finger = async () => { await tab.wc.loadURL('" + at('other', '/login') + "'); return true; }; return 1".replace('ic =', 'const ic ='));
  await focus('pass');
  await until(async () => (await shown()) && /anna@/.test(await text()), 3000);
  await list("document.querySelector('.row').click(); return 1");
  await sleep(1500);
  check('a page that changed meanwhile gets nothing', same(await values(), ['', '']) && /other\.localhost/.test(await main('return tab.wc.getURL()')));

  neo.quit();
  check('neo closes: the pairing is over', !!(await until(async () => (await state()) === 'away', 4000)));
  check('and the helper was let go', !!(await until(async () => neo.running() === 0, 2000)));
}

async function guard() {
  const pair = await begin();
  const url = `ws://127.0.0.1:${pair.port}/neo`;
  const from = (origin, talk) => new Promise((done) => {
    const ws = new WebSocket(url, origin ? { headers: { Origin: origin } } : {});
    let opened = false;
    ws.onopen = () => ((opened = true), talk && ws.send(JSON.stringify({ t: 'hello', n: 'ab'.repeat(32) })));
    ws.onmessage = ({ data }) => talk && talk(ws, JSON.parse(data));
    ws.onerror = ws.onclose = () => done(opened);
    setTimeout(() => done('still open'), 6500);
  });
  check('a web page can’t connect', (await from('https://evil.example')) === false);
  check('nor a program without an origin', (await from('')) === false);
  check('without the key it’s cut off', (await from(`chrome-extension://${EXTENSION}`, (ws) => ws.send(JSON.stringify({ t: 'proof', proof: '00'.repeat(32) })))) === true && (await state()) === 'away');
  check('one that says nothing is cut off too', (await from(`chrome-extension://${EXTENSION}`)) === true);

  // someone else on the port, without the key: the extension says nothing to them
  const heard = [];
  await main(`${IC} ic.turnOff(); return 1`);
  check('turned off: the key and the extension are gone', (await main("return req('fs').readdirSync(req('path').join(E.app.getPath('userData'), 'neo-extension')).length")) === 0 && (await state()) === 'off');
  await sleep(300);
  const { listen } = require('../lib/neolink');
  const impostor = listen({ port: pair.port, key: 'cd'.repeat(32) }, { open: () => heard.push('open'), message: (d) => heard.push(d), close() {} });
  const neo = pretendNeo(pair);
  await sleep(1500);
  check('an impostor on the port gets nothing', heard.length === 0 && neo.seen.length === 0 && neo.running() === 0);
  neo.quit();
  impostor.stop();

  // Settings
  await open('browser://settings/#neo-passwords');
  const page = (body) => inPage('browser://settings/', body);
  check('Settings offers it when neo is there', !!(await until(async () => (await page("return document.getElementById('neo-main').textContent")) === 'Set up' || (await main(`${IC} return !ic.neoApp()`)), 4000)));
  await main(`${IC} await ic.setUp(); return 1`);
  await page('location.reload(); return 1').catch(() => {});
  check('and shows the steps while it waits', !!(await until(() => page("return !document.getElementById('neo-steps').hidden && document.getElementById('neo-main').textContent === 'Turn off'"), 5000)));
  await page("document.getElementById('neo-passwords').scrollIntoView({ block: 'center' }); return 1");
  await sleep(500);
  await shot('settings', 'browser://settings/');
}

t.start();
