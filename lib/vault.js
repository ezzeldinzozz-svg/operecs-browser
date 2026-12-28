'use strict';

// What only the holders of one secret can read. Everything Operecs keeps on the sync server (sync.js,
// lib/shared.js) is closed with it: the server sees a chain id, a token and sealed records, whose ids
// are keyed hashes, so it can't tell what any of them is about.

const crypto = require('crypto');

// label: what the secret is for; the same secret gives other keys under another label
function vault(secret, label) {
  const derive = (info, length) => Buffer.from(crypto.hkdfSync('sha256', secret, label, info, length));
  const enc = derive('enc', 32);
  const ids = derive('id', 32);
  return {
    chain: derive('chain', 16).toString('hex'),
    token: derive('token', 32).toString('hex'),
    id: (t, k) => crypto.createHmac('sha256', ids).update(`${t}\n${k}`).digest('hex'),
    // about: what it belongs to (a record's id); opened under anything else, it stays closed
    seal(about, value) {
      const iv = crypto.randomBytes(12);
      const c = crypto.createCipheriv('aes-256-gcm', enc, iv);
      c.setAAD(Buffer.from(about));
      const body = Buffer.concat([c.update(JSON.stringify(value), 'utf8'), c.final()]);
      return Buffer.concat([iv, body, c.getAuthTag()]).toString('base64');
    },
    open(about, blob) {
      try {
        const buf = Buffer.from(blob, 'base64');
        const d = crypto.createDecipheriv('aes-256-gcm', enc, buf.subarray(0, 12));
        d.setAAD(Buffer.from(about));
        d.setAuthTag(buf.subarray(buf.length - 16));
        return JSON.parse(Buffer.concat([d.update(buf.subarray(12, buf.length - 16)), d.final()]).toString('utf8'));
      } catch {
        return null; // not ours or damaged: ignored
      }
    },
  };
}

module.exports = { vault };
