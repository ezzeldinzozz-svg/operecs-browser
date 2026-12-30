'use strict';

// Extensions that talk to an app on this computer (lib/nativehost.js): a real extension and a small real
// app on this system, and what Windows would answer, pretended. And who opens web links (lib/defaultbrowser.js).
//   node scripts/native-test.js [talk | windows | links]   (after `npm run build`)

const { execFileSync } = require('child_process');
const fs = require('fs');
const http = require('http');
const os = require('os');
const path = require('path');
const { check, harness, same } = require('./test-harness');

const NAME = 'com.operecs.test';
const isWin = process.platform === 'win32';
const site = http.createServer((q, s) => s.end('<title>x</title>'));

// Says back what it hears, cut in two and with a second message right behind; "bye" ends it
const NODE_APP = `#!${process.execPath}
let rest = Buffer.alloc(0);
const pack = (m) => { const b = Buffer.from(JSON.stringify(m)); const h = Buffer.alloc(4); h.writeUInt32LE(b.length); return Buffer.concat([h, b]); };
process.stdin.on('data', (d) => {
  rest = Buffer.concat([rest, d]);
  while (rest.length >= 4 && rest.length >= 4 + rest.readUInt32LE(0)) {
    const n = rest.readUInt32LE(0); const m = JSON.parse(rest.toString('utf8', 4, 4 + n)); rest = rest.subarray(4 + n);
    if (m.bye) process.exit(0);
    const out = Buffer.concat([pack({ echo: m.text }), pack({ from: process.argv[2] })]);
    process.stdout.write(out.subarray(0, 7)); setTimeout(() => process.stdout.write(out.subarray(7)), 60);
  }
});`;
const WINDOWS_APP = `using System; using System.IO; using System.Text; using System.Threading;
class A { static byte[] P(string s) { var b = Encoding.UTF8.GetBytes(s); var r = new byte[b.Length + 4]; BitConverter.GetBytes(b.Length).CopyTo(r, 0); b.CopyTo(r, 4); return r; }
static bool Fill(Stream s, byte[] b) { int n = 0; while (n < b.Length) { int k = s.Read(b, n, b.Length - n); if (k <= 0) return false; n += k; } return true; }
static void Main(string[] a) { var i = Console.OpenStandardInput(); var o = Console.OpenStandardOutput(); var h = new byte[4];
while (Fill(i, h)) { var b = new byte[BitConverter.ToInt32(h, 0)]; if (!Fill(i, b)) return; var t = Encoding.UTF8.GetString(b); if (t.Contains("bye")) return;
var x = P(t.Replace("\\"text\\"", "\\"echo\\"")); var y = P("{\\"from\\":\\"" + a[0] + "\\"}"); o.Write(x, 0, 7); o.Flush(); Thread.Sleep(60); o.Write(x, 7, x.Length - 7); o.Write(y, 0, y.Length); o.Flush(); } } }`;

async function talk() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'operecs-native-'));
  const ext = path.join(dir, 'ext');
  fs.mkdirSync(ext);
  fs.writeFileSync(path.join(ext, 'manifest.json'), JSON.stringify({ manifest_version: 3, name: 'Talker', version: '1.0', permissions: ['nativeMessaging'], background: { service_worker: 'sw.js' } }));
  fs.writeFileSync(path.join(ext, 'p.html'), '<title>p</title>');
  fs.writeFileSync(path.join(ext, 'sw.js'), `
    self.log = [];
    const port = chrome.runtime.connectNative('${NAME}');
    port.onMessage.addListener((m) => log.push(m));
    port.onDisconnect.addListener(() => log.push('closed'));
    port.postMessage({ text: 'héllo كلمة' });
    const none = chrome.runtime.connectNative('com.operecs.missing');
    none.onDisconnect.addListener(() => (self.missing = true));
    chrome.runtime.onMessage.addListener((m, s, answer) => { if (m === 'bye') port.postMessage({ bye: 1 }); answer({ log, missing: !!self.missing }); });`);
  const program = path.join(dir, isWin ? 'app.exe' : 'app');
  if (isWin) {
    fs.writeFileSync(path.join(dir, 'app.cs'), WINDOWS_APP);
    execFileSync(path.join(process.env.SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe'), ['/nologo', `/out:${program}`, path.join(dir, 'app.cs')]);
  } else fs.writeFileSync(program, NODE_APP, { mode: 0o755 });

  // (the id comes from the folder, so it's asked for before the app is told whom to trust)
  const id = await t.main(`const s = E.session.defaultSession.extensions; const e = await s.loadExtension(${JSON.stringify(ext)}); s.removeExtension(e.id); return e.id`);
  const file = isWin ? path.join(dir, `${NAME}.json`) : path.join(await t.main("return E.app.getPath('userData')"), 'NativeMessagingHosts', `${NAME}.json`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `\uFEFF${JSON.stringify({ name: NAME, path: isWin ? 'app.exe' : program, type: 'stdio', allowed_origins: [`chrome-extension://${id}/`] })}`);
  const key = `HKCU\\Software\\Google\\Chrome\\NativeMessagingHosts\\${NAME}`;
  if (isWin) execFileSync('reg', ['add', key, '/ve', '/t', 'REG_SZ', '/d', file, '/f']);
  try {
    await t.main(`await E.session.defaultSession.extensions.loadExtension(${JSON.stringify(ext)}); return 1`);
    const page = `chrome-extension://${id}/p.html`;
    await t.open(page);
    const ask = (what) => t.inPage(page, `return await chrome.runtime.sendMessage('${what}')`);
    const said = await t.until(async () => { const a = await ask('how'); return a && a.log.length >= 2 && a; }, 8000);
    check('an extension reaches its app, with every letter whole', !!said && said.log[0].echo === 'héllo كلمة', JSON.stringify(said));
    check('…which is told who asks', !!said && said.log[1].from === `chrome-extension://${id}/`);
    check('an app that isn’t there is a closed connection', !!(await t.until(async () => (await ask('how')).missing, 8000)));
    await ask('bye');
    check('and so is one that leaves', !!(await t.until(async () => (await ask('how')).log.at(-1) === 'closed', 5000)));
  } finally {
    if (isWin) execFileSync('reg', ['delete', key, '/f']);
  }
}

// What Windows says, in the shapes seen in the wild
async function windows() {
  const N = "const native = req('./lib/nativehost'); const APPLE = 'com.apple.passwordmanager'; const ID = 'pejdijmoenmkgeppbflobdenhhabjlaj';";
  const value = (line) => t.main(`${N} return native.registryValue(${JSON.stringify(`\r\nHKEY_CURRENT_USER\\Software\\X\r\n    ${line}\r\n\r\n`)})`);
  check('the registry’s answer is read in any language', same([await value('(Default)    REG_SZ    C:\\a b\\x.json'), await value('(Standard)    REG_SZ    C:\\a b\\x.json'), await value('(par défaut)    REG_SZ    C:\\a b\\x.json')], Array(3).fill('C:\\a b\\x.json')));
  const full = 'C:\\Program Files\\WindowsApps\\AppleInc.iCloud_1\\iCloudPasswordsExtensionHelper.exe';
  const alias = 'C:\\Users\\me\\AppData\\Local\\Microsoft\\WindowsApps\\iCloudPasswordsExtensionHelper.exe';
  const find = (o, id = 'ID') => t.main(`${N} const keys = ${JSON.stringify(o.keys || {})}; const r = await native.programs(${o.name ? JSON.stringify(o.name) : 'APPLE'}, ${id}, { platform: 'win32', env: { LOCALAPPDATA: 'C:\\\\Users\\\\me\\\\AppData\\\\Local' }, ask: async (k, v) => keys[k.split('\\\\')[0] + ' ' + (k.includes('Edge') ? 'edge' : k.includes('Google') ? 'chrome' : 'other') + ' ' + v] || null, read: async (f) => { const c = ${JSON.stringify(o.files || {})}[f]; if (!c) throw Object.assign(new Error('none'), { code: 'ENOENT' }); return JSON.stringify(c); }, exists: async () => ${!!o.alias} }); return r.list`);
  const manifest = (p, ids = ['pejdijmoenmkgeppbflobdenhhabjlaj'], name = 'com.apple.passwordmanager') => ({ name, description: 'x', path: p, type: 'stdio', allowed_origins: ids.map((i) => `chrome-extension://${i}/`) });
  const usual = { keys: { 'HKLM chrome 64': 'C:\\i\\m.json' }, files: { 'C:\\i\\m.json': manifest(full) } };
  check('iCloud is started by its Store alias, then by its path', same(await find({ ...usual, alias: true }), [alias, full]), JSON.stringify(await find({ ...usual, alias: true })));
  check('without an alias, by its path', same(await find(usual), [full]));
  check('the alias is enough when the registry has nothing', same(await find({ alias: true }), [alias]));
  check('…but only for Apple’s extension', same(await find({ alias: true }, "'a'.repeat(32)"), []));
  check('the 32-bit side of the registry counts', same(await find({ keys: { 'HKCU chrome 32': 'C:\\i\\m.json' }, files: usual.files }), [full]));
  check('a path from where the file is', same(await find({ keys: usual.keys, files: { 'C:\\i\\m.json': manifest('bin\\h.exe') } }), ['C:\\i\\bin\\h.exe']));
  check('an app that doesn’t allow the extension isn’t started', same(await find({ keys: usual.keys, files: { 'C:\\i\\m.json': manifest(full, ['b'.repeat(32)]) } }), []));
  check('nothing there is nothing', same(await find({}), []));
}

// Whether Operecs is the default browser: what Windows says, not what Electron's own check says
async function links() {
  const ask = (answers, old = false) => t.main(`const { isDefault } = req('./lib/defaultbrowser'); const answers = ${JSON.stringify(answers)};
    return isDefault({ isDefaultProtocolClient: () => ${old}, getApplicationInfoForProtocol: async (url) => { const path = answers[url.split(':')[0]]; if (!path) throw new Error('nobody'); return { path }; } }, { platform: 'win32', exe: ${JSON.stringify('C:\\Users\\me\\AppData\\Local\\Programs\\browser\\Operecs.exe')} })`);
  const [ours, edge] = ['c:\\users\\me\\appdata\\local\\programs\\BROWSER\\operecs.exe', 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'];
  check('picked in Windows’ settings, it is the default browser', (await ask({ http: ours, https: ours })) === true);
  check('…also when the path comes in quotes', (await ask({ http: `"${ours}"`, https: ours })) === true);
  check('another browser is not', (await ask({ http: edge, https: edge }, true)) === false);
  check('nor when only half the links come here', (await ask({ http: ours, https: edge }, true)) === false);
  check('where Windows has no answer, the old check counts', (await ask({}, true)) === true && (await ask({}, false)) === false);
  if (!isWin) return;
  // the real thing, with a kind of link of our own (Windows lets no program choose the browser)
  const [mine, other] = ['operecs-test-mine', 'operecs-test-other'];
  const exe = await t.main('return process.execPath');
  const reg = (...args) => execFileSync('reg', args, { stdio: 'ignore' });
  try {
    for (const [scheme, command] of [[mine, `"${exe}" --opened "%1"`], [other, '"C:\\Windows\\System32\\notepad.exe" "%1"']]) {
      reg('add', `HKCU\\Software\\Classes\\${scheme}`, '/v', 'URL Protocol', '/d', '', '/f');
      reg('add', `HKCU\\Software\\Classes\\${scheme}\\shell\\open\\command`, '/ve', '/d', command, '/f');
    }
    const real = (protocols) => t.main(`return req('./lib/defaultbrowser').isDefault(E.app, { protocols: ${JSON.stringify(protocols)} })`);
    check('Windows itself: links that open here', (await real([mine])) === true, await t.main(`return JSON.stringify([E.app.isDefaultProtocolClient('${mine}'), await E.app.getApplicationInfoForProtocol('${mine}://').then((i) => i.path, (e) => e.message)])`));
    check('…and ones that don’t', (await real([other])) === false && (await real([mine, other])) === false);
    check('…and this computer’s browser is another', (await real(['http', 'https'])) === false, await t.main("return E.app.getApplicationInfoForProtocol('https://').then((i) => i.path, (e) => e.message)"));
  } finally {
    for (const scheme of [mine, other]) reg('delete', `HKCU\\Software\\Classes\\${scheme}`, '/f');
  }
}

const t = harness({ file: __filename, ports: 9560, site, parts: { talk, windows, links } });
t.start();
