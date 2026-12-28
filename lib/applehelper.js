'use strict';

// How Apple's password helper is spoken to: a pairing with the 6 digits macOS shows (SRP-6a, RFC 5054's
// 3072-bit group), then questions and answers under AES-GCM with the key that both sides worked out.
// The digits and the key never leave this process, so whatever carries the messages can't read them.
//
// The protocol was worked out by others, and this file follows their work, licensed under Apache-2.0:
//   icloud-passwords-firefox, © au2001 (https://github.com/au2001/icloud-passwords-firefox)
//   Open Passwords, © the Open Passwords contributors (https://github.com/ManiForoughi2/open-passwords)
// Changed here: rewritten for Node's crypto, apart from the connection, with only what filling needs.

const crypto = require('crypto');

const PAIR = 2;
const NAMES = 4;
const PASSWORD = 5;
const ABILITIES = 14;
const ENDED = new Set([9, 10]); // passwords switched off, or signed out: pair again
const GHOST_SEARCH = 5;
const SEARCH = 2;
const TOUCH_ID = 60000; // the helper may ask for a finger before it hands out a password
const CODE_LASTS = 3 * 60000;

const N = BigInt('0xFFFFFFFFFFFFFFFFC90FDAA22168C234C4C6628B80DC1CD129024E088A67CC74020BBEA63B139B22514A08798E3404DDEF9519B3CD3A431B302B0A6DF25F14374FE1356D6D51C245E485B576625E7EC6F44C42E9A637ED6B0BFF5CB6F406B7EDEE386BFB5A899FA5AE9F24117C4B1FE649286651ECE45B3DC2007CB8A163BF0598DA48361C55D39A69163FA8FD24CF5F83655D23DCA3AD961C62F356208552BB9ED529077096966D670C354E4ABC9804F1746C08CA18217C32905E462E36CE3BE39E772C180E86039B2783A2EC07A28FB5C55DF06F4C52C9DE2BCBF6955817183995497CEA956AE515D2261898FA051015728E5A8AAAC42DAD33170D04507A33A85521ABDF1CBA64ECFB850458DBEF0A8AEA71575D060C7DB3970F85A6E1E4C7ABF5AE8CDB0933D71E8C94E04A25619DCEE3D2261AD2EE6BF12FFA06D98A0864D87602733EC86A64521F2B18177B200CBBE117577A615D6C770988C0BAD946E208E24FA074E5AB3143DB5BFCE0FD108E4B82D120A93AD2CAFFFFFFFFFFFFFFFF');
const g = 5n;
const SIZE = 384;

const sha = (...parts) => parts.reduce((h, p) => h.update(p), crypto.createHash('sha256')).digest();
const number = (bytes) => BigInt(`0x${bytes.toString('hex') || '0'}`);
const bytes = (n) => {
  const h = n.toString(16);
  return Buffer.from(h.length % 2 ? `0${h}` : h, 'hex');
};
const pad = (b, size = SIZE) => Buffer.concat([Buffer.alloc(Math.max(0, size - b.length)), b]);
const mod = (a) => ((a % N) + N) % N;
function power(base, exponent) {
  let result = 1n;
  for (let b = mod(base), e = exponent; e > 0n; e >>= 1n, b = (b * b) % N) if (e & 1n) result = (result * b) % N;
  return result;
}
const wrap = (o) => Buffer.from(JSON.stringify(o)).toString('base64');
const unwrap = (s) => JSON.parse(Buffer.from(s, 'base64').toString('utf8'));

class WrongCode extends Error {}

// send(message) goes to the helper; what it says comes in through hear(). onLocked: the pairing is over.
function helper(send, onLocked = () => {}) {
  const waiting = new Map(); // command -> { resolve, reject, timer }: answers carry no number of their own…
  let line = Promise.resolve(); // …so one question at a time
  let base64 = false;
  let id = '';
  let a = 0n;
  let offer = null; // { B, salt, at }: a code is on the screen
  let key = null;

  const text = (b, prefix = true) => (base64 ? b.toString('base64') : (prefix ? '0x' : '') + b.toString('hex'));
  const raw = (s) => (base64 ? Buffer.from(s, 'base64') : Buffer.from(String(s).replace(/^0x/, '').replace(/^(?=(..)*.$)/, '0'), 'hex'));
  const inTurn = (fn) => {
    const run = line.then(fn, fn);
    line = run.catch(() => {});
    return run;
  };

  function ask(cmd, body = {}, ms = 6000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        waiting.delete(cmd);
        reject(new Error('the password helper didn’t answer'));
      }, ms);
      waiting.set(cmd, { resolve, reject, timer });
      send({ cmd, ...body });
    });
  }

  function hear(m) {
    const w = waiting.get(m?.cmd);
    if (w) {
      waiting.delete(m.cmd);
      clearTimeout(w.timer);
      w.resolve(m);
    }
    if (ENDED.has(m?.cmd) && key) {
      key = null;
      onLocked();
    }
  }

  function end() {
    key = offer = null;
    for (const w of waiting.values()) {
      clearTimeout(w.timer);
      w.reject(new Error('the connection closed'));
    }
    waiting.clear();
  }

  const begin = () => inTurn(async () => {
    const { capabilities = {} } = await ask(ABILITIES);
    if (![undefined, 1].includes(capabilities.secretSessionVersion)) throw new Error('this version of macOS pairs in another way');
    base64 = !!capabilities.shouldUseBase64;
    id = text(crypto.randomBytes(16));
    a = number(crypto.randomBytes(32));
  });

  // macOS shows six digits. (A second time replaces them, so not while the first are still good.)
  const showCode = () => inTurn(async () => {
    if (key || (offer && Date.now() - offer.at < CODE_LASTS)) return;
    offer = null;
    const pake = { TID: id, MSG: 0, A: text(bytes(power(g, a))), VER: '1.0', PROTO: [1] };
    const said = unwrap((await ask(PAIR, { msg: { QID: 'm0', PAKE: wrap(pake), HSTBRSR: 'Chrome' } })).payload.PAKE);
    if (said.TID !== id || String(said.MSG) !== '1' || said.PROTO !== 1 || said.ErrCode !== undefined) throw new Error(`pairing was refused (${said.ErrCode ?? 'unexpected answer'})`);
    const B = number(raw(said.B));
    const salt = raw(said.s);
    if (B <= 0n || B >= N || !salt.length) throw new Error('pairing was refused (bad number)');
    offer = { B, salt, at: Date.now() };
  });

  const enterCode = (code) => inTurn(async () => {
    if (!offer) throw new WrongCode();
    const { B, salt } = offer;
    offer = null; // good for one try
    const [Ab, Bb] = [bytes(power(g, a)), bytes(B)];
    const u = number(sha(pad(Ab), pad(Bb)));
    if (u === 0n) throw new Error('pairing was refused (bad number)');
    const k = number(sha(bytes(N), pad(bytes(g))));
    const x = number(sha(salt, sha(`${id}:${code}`)));
    const K = sha(bytes(power(B - k * power(g, x), a + u * x)));
    const [hN, hg] = [sha(bytes(N)), sha(pad(bytes(g)))];
    const M = sha(hN.map((b, i) => b ^ hg[i]), sha(id), salt, Ab, Bb, K);
    const said = unwrap((await ask(PAIR, { msg: { QID: 'm2', PAKE: wrap({ TID: id, MSG: 2, M: text(M, false) }) } })).payload.PAKE);
    if (said.ErrCode === 1) throw new WrongCode();
    if (said.TID !== id || String(said.MSG) !== '3' || said.ErrCode) throw new Error(`pairing was refused (${said.ErrCode ?? 'unexpected answer'})`);
    // the helper proves that it knows the code too
    const proof = raw(said.HAMK);
    const expected = sha(Ab, M, K);
    if (proof.length !== expected.length || !crypto.timingSafeEqual(proof, expected)) throw new Error('that wasn’t Apple’s helper');
    key = K.subarray(0, 16);
  });

  function seal(o) {
    const iv = crypto.randomBytes(16);
    const c = crypto.createCipheriv('aes-128-gcm', key, iv);
    return Buffer.concat([c.update(JSON.stringify(o)), c.final(), c.getAuthTag(), iv]);
  }
  function unseal(b) {
    if (b.length < 32) throw new Error('an answer was damaged');
    const d = crypto.createDecipheriv('aes-128-gcm', key, b.subarray(0, 16), { authTagLength: 16 });
    d.setAuthTag(b.subarray(-16));
    return JSON.parse(Buffer.concat([d.update(b.subarray(16, -16)), d.final()]).toString('utf8'));
  }

  const question = (cmd, name, host, body, ms) => inTurn(async () => {
    if (!key) throw new Error('locked');
    const payload = { QID: name, SMSG: JSON.stringify({ TID: id, SDATA: text(seal(body)) }) };
    const said = await ask(cmd, { tabId: 1, frameId: 0, url: host, payload }, ms);
    const m = typeof said.payload.SMSG === 'string' ? JSON.parse(said.payload.SMSG) : said.payload.SMSG;
    if (m.TID !== id || !key) throw new Error('an answer for someone else');
    const { STATUS, Entries } = unseal(raw(m.SDATA));
    if (STATUS === 3) return []; // nothing saved
    if (STATUS !== 0) {
      if (STATUS === 9) (key = null), onLocked();
      throw new Error(`the password helper said no (${STATUS})`);
    }
    return Entries || [];
  });

  return {
    begin, end, enterCode, hear, showCode,
    open: () => !!key,
    // user names saved for a site, each once
    async names(host) {
      const found = await question(NAMES, 'CmdGetLoginNames4URL', host, { ACT: GHOST_SEARCH, URL: host });
      return [...new Map(found.map((e) => [String(e.USR || '').trim().toLowerCase(), String(e.USR || '')])).values()];
    },
    // asked by the page's own host, never by one the answer named
    async password(host, user) {
      const [e] = await question(PASSWORD, 'CmdGetPassword4LoginName', host, { ACT: SEARCH, URL: host, USR: user }, TOUCH_ID);
      return e && typeof e.PWD === 'string' ? { username: String(e.USR ?? user), password: e.PWD } : null;
    },
  };
}

module.exports = { WrongCode, helper };
