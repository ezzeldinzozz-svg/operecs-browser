'use strict';

// The sync server by itself (sync-server/server.js), over HTTP and without a browser; how two browsers
// use it is in sync-test.js. Takes a few seconds:  node scripts/server-test.js

const { spawn } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const PORT = 8798;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, detail) => {
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail !== undefined && detail !== '' ? ` — ${detail}` : ''}`);
};

const chain = (n) => String(n).repeat(32).slice(0, 32);
const record = (n, blob = 'AAAA') => ({ id: String(n).repeat(32).slice(0, 32), blob });
const TOKEN = 'a'.repeat(64);
async function ask(method, id, body, token = TOKEN) {
  const res = await fetch(`http://127.0.0.1:${PORT}/v1/chains/${id}${method === 'DELETE' ? '' : '/records'}`, {
    method,
    headers: { authorization: `Bearer ${token}` },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}

(async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'operecs-server-'));
  const site = path.join(data, 'site');
  fs.mkdirSync(site);
  fs.writeFileSync(path.join(site, 'index.html'), '<title>Home</title><script src="/main.js"></script>');
  fs.writeFileSync(path.join(site, '404.html'), '<title>Nothing here</title>');
  const server = spawn(process.execPath, [path.join(ROOT, 'sync-server', 'server.js')], {
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', DATA: data, MAX_CHAINS: '2', WEBSITE: site },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  try {
    for (let i = 0; i < 50 && !(await fetch(`http://127.0.0.1:${PORT}/v1/health`).then((r) => r.ok, () => false)); i++) await sleep(100);

    // room for two chains: asking for ones that don't exist takes none of it
    const asked = await Promise.all([4, 5, 6].map((n) => ask('GET', chain(n))));
    check('a chain nobody started is empty', asked.every((r) => r.status === 200 && r.body.records.length === 0 && r.body.seq === 0));
    check('…and takes no room', (await ask('PUT', chain(1), { records: [record(1)] })).status === 200 && (await ask('PUT', chain(2), { records: [record(1)] })).status === 200);
    check('a full server says so', (await ask('PUT', chain(3), { records: [record(1)] })).status === 503);
    check('another token is refused', (await ask('GET', chain(1), null, 'b'.repeat(64))).status === 403);

    const put = await ask('PUT', chain(1), { records: [record(7, 'AAAA'), record(8), record(7, 'BBBB')] });
    const got = (await ask('GET', chain(1))).body;
    check('the same record twice in one upload is stored once, the later one', put.status === 200 && got.records.filter((r) => r.id === record(7).id).map((r) => r.blob).join() === 'BBBB');
    check('the upload’s answer is where a device goes on from', put.body.seq === got.seq && got.records.length === 3, `${put.body.seq} ${got.seq}`);
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(data, 'sync.sqlite'), { readOnly: true });
    const row = db.prepare('SELECT records, bytes FROM chains WHERE id = ?').get(chain(1));
    db.close();
    check('…and is counted once', row.records === 3 && row.bytes === 12, JSON.stringify(row));
    check('a bad record stores nothing', (await ask('PUT', chain(1), { records: [record(9), { id: 'x', blob: 'A' }] })).status === 400 && (await ask('GET', chain(1))).body.records.length === 3);

    // a chain deleted by one device while another is in the middle of an upload
    const slow = http.request({ host: '127.0.0.1', port: PORT, method: 'PUT', path: `/v1/chains/${chain(1)}/records`, headers: { authorization: `Bearer ${TOKEN}` } });
    const answer = new Promise((resolve, reject) => slow.on('response', (r) => (r.resume(), resolve(r.statusCode))).on('error', reject));
    slow.write('{"records":[');
    await sleep(200);
    check('a chain can be deleted', (await ask('DELETE', chain(1))).status === 204);
    slow.end(`${JSON.stringify(record(9))}]}`);
    check('an upload that was on its way doesn’t bring it back', (await answer) === 410);
    check('…and its devices are told', (await ask('GET', chain(1))).status === 410);
    check('deleting a chain that never was does nothing', (await ask('DELETE', chain(4))).status === 204 && (await ask('PUT', chain(4), { records: [record(1)] })).status === 200);

    const home = await fetch(`http://127.0.0.1:${PORT}/`);
    check('the website is served, its files marked with this start', home.status === 200 && /main\.js\?v=\w+"/.test(await home.text()));
    check('an address that isn’t there gets the website’s own page', await fetch(`http://127.0.0.1:${PORT}/nope`).then(async (r) => r.status === 404 && /Nothing here/.test(await r.text())));
    check('nothing outside the website is served', (await fetch(`http://127.0.0.1:${PORT}/%2e%2e/sync.sqlite`)).status === 404);
  } catch (err) {
    check(`stopped: ${err.stack || err.message}`, false);
  } finally {
    server.kill();
    await sleep(300);
    fs.rmSync(data, { recursive: true, force: true, maxRetries: 5 });
    console.log(failures ? `\n${failures} check(s) failed.` : '\nAll checks passed.');
    process.exit(failures ? 1 : 0);
  }
})();
