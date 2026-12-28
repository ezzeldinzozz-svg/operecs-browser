'use strict';

// The line to the small extension in BrowserOS neo (neo-extension/): a WebSocket on 127.0.0.1 that only it
// may use. Both sides first prove that they have the key in pair.json, which Operecs wrote into the
// extension's folder; a web page is refused by its Origin, another program by not having the key.

const crypto = require('crypto');
const http = require('http');

const EXTENSION = 'mfbcdcnpokpoajjciilocoachedjkima'; // one of the two ids Apple's helper answers
const MAX = 512 * 1024;
const PING_EVERY = 20000; // an extension's worker is put to sleep after 30 quiet seconds

const prove = (key, words) => crypto.createHmac('sha256', Buffer.from(key, 'hex')).update(words).digest('hex');
const equal = (a, b) => typeof a === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

function frame(op, body) {
  const n = body.length;
  const head = n < 126 ? Buffer.from([0x80 | op, n]) : n < 65536 ? Buffer.from([0x80 | op, 126, n >> 8, n & 255]) : Buffer.alloc(10);
  if (n >= 65536) {
    head[0] = 0x80 | op;
    head[1] = 127;
    head.writeBigUInt64BE(BigInt(n), 2);
  }
  return Buffer.concat([head, body]);
}

// The frames a client sends, as whole texts. Anything out of order ends the connection.
function reader(socket, onText) {
  let buffer = Buffer.alloc(0);
  let parts = [];
  return (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const last = !!(buffer[0] & 0x80);
      const op = buffer[0] & 15;
      let size = buffer[1] & 127;
      let at = 2;
      if (size === 126) {
        if (buffer.length < 4) return;
        size = buffer.readUInt16BE(2);
        at = 4;
      } else if (size === 127) {
        if (buffer.length < 10) return;
        size = Number(buffer.readBigUInt64BE(2));
        at = 10;
      }
      if (!(buffer[1] & 0x80) || size + parts.reduce((n, p) => n + p.length, 0) > MAX) return void socket.destroy();
      if (buffer.length < at + 4 + size) return;
      const mask = buffer.subarray(at, at + 4);
      const body = Buffer.from(buffer.subarray(at + 4, at + 4 + size));
      for (let i = 0; i < size; i++) body[i] ^= mask[i & 3];
      buffer = buffer.subarray(at + 4 + size);
      if (op === 8) return void socket.end(frame(8, Buffer.alloc(0)));
      if (op === 9) socket.write(frame(10, body));
      if (op > 2) continue;
      parts.push(body);
      if (!last) continue;
      const text = Buffer.concat(parts).toString('utf8');
      parts = [];
      onText(text);
    }
  };
}

// on: { open(say), message(d), close() }, for the one proven connection at a time (a newer one replaces it)
function listen({ port, key }, on) {
  let current = null;
  const server = http.createServer((_req, res) => res.writeHead(404).end());
  server.on('upgrade', (req, socket) => {
    socket.on('error', () => {});
    const accept = req.headers['sec-websocket-key'];
    if (req.url !== '/neo' || req.headers.host !== `127.0.0.1:${port}` || req.headers.origin !== `chrome-extension://${EXTENSION}` || !accept) return void socket.destroy();
    const answer = crypto.createHash('sha1').update(`${accept}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${answer}\r\n\r\n`);

    const say = (o) => socket.writable && socket.write(frame(1, Buffer.from(JSON.stringify(o))));
    const mine = crypto.randomBytes(32).toString('hex');
    let theirs = null;
    let ping = null;
    const late = setTimeout(() => socket.destroy(), 5000);
    socket.on('data', reader(socket, (text) => {
      let d;
      try {
        d = JSON.parse(text);
      } catch {
        return void socket.destroy();
      }
      if (current === socket) return void on.message(d);
      if (!theirs && d?.t === 'hello' && /^[0-9a-f]{64}$/.test(d.n)) {
        theirs = d.n;
        return void say({ t: 'hello', n: mine, proof: prove(key, `operecs:${theirs}:${mine}`) });
      }
      if (!theirs || d?.t !== 'proof' || !equal(d.proof, prove(key, `neo:${theirs}:${mine}`))) return void socket.destroy();
      clearTimeout(late);
      const before = current;
      current = socket;
      if (before) before.destroy();
      ping = setInterval(() => say({ t: 'ping' }), PING_EVERY);
      on.open(say);
    }));
    socket.on('close', () => {
      clearTimeout(late);
      clearInterval(ping);
      if (current !== socket) return;
      current = null;
      on.close();
    });
  });
  let retry = null;
  const start = () => server.listen(port, '127.0.0.1');
  server.on('error', () => (retry = setTimeout(start, 15000))); // another Operecs has the port
  start();
  return {
    stop() {
      clearTimeout(retry);
      server.close();
      if (current) current.destroy();
    },
  };
}

module.exports = { EXTENSION, listen, prove };
