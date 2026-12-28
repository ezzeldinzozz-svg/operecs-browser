'use strict';

// The phone's page with two computers behind it: the browser and Operecs Player. Both are stand-ins
// that speak the protocol of lib/remote.js, so nothing here can turn a computer off. The page is the
// real one, in a bare Electron window the size of a phone, and the relay is the real server.
// The browser's own side is tested in remote-test.js.
//   node scripts/remote-page-test.js   (SHOTS=<folder> saves pictures)

const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SERVER = 'http://127.0.0.1:9120';
const INSPECT = 9121;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, detail) => {
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail && !ok ? ` — ${detail}` : ''}`);
};
const until = async (fn, ms = 8000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await Promise.resolve().then(fn).catch(() => false);
    if (v || Date.now() > end) return v;
    await sleep(100);
  }
};

// ---- a computer: one room of the relay, and what it was told to do

class Computer {
  constructor(secret, first) {
    const key = (info, len) => Buffer.from(crypto.hkdfSync('sha256', secret, 'operecs-remote-v1', info, len));
    Object.assign(this, { room: key('room', 16).toString('hex'), token: key('token', 32).toString('hex'), enc: key('enc', 32), got: [], phones: 0, first, session: crypto.randomBytes(12).toString('hex'), stop: new AbortController() });
    this.listen().catch(() => {});
  }
  async listen() {
    const res = await fetch(`${SERVER}/v1/remote/${this.room}/events?role=pc`, { headers: { authorization: `Bearer ${this.token}` }, signal: this.stop.signal });
    let text = '';
    for await (const part of res.body) {
      text += Buffer.from(part).toString('utf8');
      let end;
      while ((end = text.indexOf('\n\n')) !== -1) {
        const [type, data] = [/^event: (.*)$/m.exec(text.slice(0, end)), /^data: (.*)$/m.exec(text.slice(0, end))];
        text = text.slice(end + 2);
        if (!type || !data) continue;
        if (type[1] === 'here') {
          const n = Number(JSON.parse(data[1]).phone) || 0;
          if (n > this.phones && this.first) await this.first(this);
          this.phones = n;
        } else if (type[1] === 'msg') this.got.push(this.open(data[1]));
      }
    }
  }
  open(blob) {
    const buf = Buffer.from(blob, 'base64');
    const d = crypto.createDecipheriv('aes-256-gcm', this.enc, buf.subarray(0, 12));
    d.setAAD(Buffer.from('phone'));
    d.setAuthTag(buf.subarray(buf.length - 16));
    return JSON.parse(Buffer.concat([d.update(buf.subarray(12, -16)), d.final()]).toString('utf8'));
  }
  send(msg) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', this.enc, iv);
    c.setAAD(Buffer.from('pc'));
    const body = Buffer.concat([c.update(JSON.stringify({ session: this.session, ...msg }), 'utf8'), c.final()]);
    return fetch(`${SERVER}/v1/remote/${this.room}/send?role=pc`, { method: 'POST', headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ blob: Buffer.concat([iv, body, c.getAuthTag()]).toString('base64') }) });
  }
  told = (c) => this.got.filter((m) => m.t === 'cmd' && (!c || m.c === c));
  close = () => this.stop.abort();
}

const cover = (a, b) => `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 100"><linearGradient id="g" x2="1" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient><path fill="url(#g)" d="M0 0h160v100H0z"/><circle cx="112" cy="42" r="19" fill="#fff" opacity=".82"/><path d="M0 100V78l34-26 30 24 26-18 70 42z" opacity=".45"/></svg>`).toString('base64')}`;
const media = (tab, title, artist, more) => ({ tab, title, artist, playing: true, position: 754, duration: 3120, volume: 0.7, rate: 1, player: true, next: true, previous: true, ...more });
const BROWSER = {
  t: 'state', name: 'MacBook Pro', platform: 'darwin', files: true, pointer: false, computer: { level: 0.5, muted: false }, power: { on: true, timer: null },
  tabs: [
    { id: 1, title: 'Slow piano for a long evening', site: 'music.example', active: true, media: 'playing', muted: false },
    { id: 2, title: 'How to grow tomatoes on a balcony', site: 'garden.example', active: false, media: '', muted: false },
  ],
  media: media(1, 'Slow piano for a long evening', 'music.example', { playing: false }),
};
const QUEUE = {
  t: 'state', app: 'player', name: 'Living room PC', platform: 'win32', files: false, pointer: false, computer: null, power: { on: false, timer: null },
  tabs: [
    { id: 'a', title: 'The Long Way Round', site: '', active: true, media: 'playing', muted: false },
    { id: 'b', title: 'Night Trains, part two: the border and everything after it', site: '', active: false, media: '', muted: false },
    { id: 'c', title: 'Harbour', site: '', active: false, media: '', muted: false },
  ],
  media: media('a', 'The Long Way Round', '2024 · 1080p'),
};

async function target() {
  const list = await (await fetch(`http://127.0.0.1:${INSPECT}/json`)).json();
  const ws = new WebSocket(list.find((x) => x.url.startsWith(SERVER)).webSocketDebuggerUrl);
  await new Promise((r, j) => ((ws.onopen = r), (ws.onerror = j)));
  return ws;
}
async function devtools(method, params) {
  const ws = await target();
  const answer = await new Promise((r) => {
    ws.onmessage = (m) => r(JSON.parse(m.data));
    ws.send(JSON.stringify({ id: 1, method, params }));
  });
  ws.close();
  return answer.result;
}
const phone = async (body) => {
  const r = await devtools('Runtime.evaluate', { expression: `(async () => { ${body} })()`, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || 'eval failed');
  return r.result.value;
};
const shot = async (name) => {
  if (!process.env.SHOTS) return;
  await sleep(700);
  fs.writeFileSync(path.join(process.env.SHOTS, `${name}.png`), Buffer.from((await devtools('Page.captureScreenshot', {})).data, 'base64'));
};
const tap = (sel) => phone(`document.querySelector(${JSON.stringify(sel)}).click(); return 1;`);
const shows = (code, ms) => until(() => phone(`return ${code}`), ms);
const visible = (id) => `$('${id}').getClientRects().length > 0`;
const go = async (hash) => {
  await phone(`location.replace('/remote${hash}'); setTimeout(() => location.reload(), 50); return 1;`);
  await sleep(600);
};

(async () => {
  const [data, phoneDir] = ['server', 'phone'].map((n) => fs.mkdtempSync(path.join(os.tmpdir(), `operecs-page-${n}-`)));
  const server = spawn(process.execPath, [path.join(ROOT, 'sync-server', 'server.js')], { env: { ...process.env, PORT: '9120', DATA: data, WEBSITE: path.join(ROOT, 'website') }, stdio: 'ignore' });
  fs.writeFileSync(path.join(phoneDir, 'package.json'), '{"main":"main.js"}');
  fs.writeFileSync(
    path.join(phoneDir, 'main.js'),
    `const { app, BrowserWindow } = require('electron'); app.setPath('userData', ${JSON.stringify(path.join(phoneDir, 'data'))}); if (app.dock) app.dock.hide();
     app.whenReady().then(() => { const w = new BrowserWindow({ width: 390, height: 844, useContentSize: true, show: false, webPreferences: { sandbox: true, backgroundThrottling: false } });
       w.webContents.setUserAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) Version/18.5 Mobile Safari/604.1'); w.loadURL(${JSON.stringify(SERVER)} + '/remote'); });`,
  );
  await until(async () => (await fetch(`${SERVER}/v1/health`)).ok);
  const win = spawn(require('electron'), [phoneDir, `--remote-debugging-port=${INSPECT}`], { stdio: 'ignore' });
  const computers = [];
  const computer = (secret, state, image) => {
    const c = new Computer(secret, async (me) => {
      await me.send(me.state);
      if (image) await me.send({ t: 'art', image });
    });
    c.state = state;
    c.now = (change) => c.send((c.state = { ...c.state, ...change }));
    computers.push(c);
    return c;
  };
  const b64url = (buf) => Buffer.from(buf).toString('base64url');
  // shows a code, waits for the phone's key and lets it in (or not)
  const scan = async (suffix, state, image, ok = true) => {
    const secret = crypto.randomBytes(32);
    const code = computer(secret);
    code.first = null;
    await go(`#p=${b64url(secret)}${suffix}`);
    const ask = await until(() => code.got.find((m) => m.t === 'pair'));
    const c = ok && ask ? computer(Buffer.from(ask.key, 'base64'), state, image) : null;
    await code.send({ t: 'paired', ok });
    return c;
  };
  try {
    await until(() => phone("return !!$('pair-title').textContent"), 20000);

    console.log('Only the browser');
    const key = crypto.randomBytes(32);
    const browser = computer(key, BROWSER, cover('#7a3cff', '#ff7ab8'));
    await go(`#k=${b64url(key)}`); // a link from before there was a player
    check('an earlier link still works', await shows("$('app').classList.contains('live') && $('pc').textContent === 'MacBook Pro'"));
    check('no switch with one of them', !(await phone(`return ${visible('switch')}`)));
    check('tabs, touchpad and files are there', await phone(`return $('list').textContent === 'Tabs' && ${visible('open-pad')} && ${visible('share')} && document.querySelectorAll('#tabs li').length === 2`));

    console.log('Adding Operecs Player');
    check('saying no there leaves the browser as it was', (await scan('&a=player', QUEUE, '', false)) === null && (await shows("$('pair-title').textContent === 'Not allowed'")) && (await phone("return localStorage.getItem('key').length === 43 && !localStorage.getItem('key-player')")));
    await tap('#pair-again');
    check('and one tap goes back to it', await shows("$('app').classList.contains('live') && $('pc').textContent === 'MacBook Pro'"));
    const player = await scan('&a=player', QUEUE, cover('#0f6d7a', '#ffb45c'));
    check('its code adds it', await shows("$('app').classList.contains('live') && $('pc').textContent === 'Living room PC'"));
    check('the browser keeps its key', (await phone("return localStorage.getItem('key')")) === b64url(key) && (await phone("return localStorage.getItem('key-player').length")) === 43);
    check('the address has both, and no code', /^#k=[\w-]{43}&kp=[\w-]{43}$/.test(await phone('return location.hash')));
    check('the switch is there, on the player', await phone(`return ${visible('switch')} && document.querySelector('[data-app=player]').getAttribute('aria-pressed') === 'true'`));
    await phone("$('toast').hidden = true; return 1;");

    console.log('The player');
    check('a queue instead of tabs', await phone("return $('list').textContent === 'Queue' && $('count').textContent === '3' && document.querySelectorAll('#tabs li').length === 3"));
    check('nothing it can’t do is shown', await phone(`return !(${visible('open-pad')}) && !(${visible('share')}) && !(${visible('computer-volume')}) && !(${visible('open-power')})`));
    check('the box says what it opens', (await phone("return $('link').placeholder")) === 'Link to a video or song');
    check('its own cover', await shows(`$('art').src === ${JSON.stringify(cover('#0f6d7a', '#ffb45c'))}`));
    check('the glow is above the page’s background', await phone("return getComputedStyle($('app')).isolation === 'isolate' && $('glow').naturalWidth > 0"));
    await shot('1-player');
    await tap('#toggle');
    await phone("document.querySelectorAll('#tabs .go')[1].click(); document.querySelectorAll('#tabs .x')[2].click(); $('link').value = 'https://video.example/film.mp4'; $('send').requestSubmit(); return 1;");
    await until(() => player.told('open').length);
    check('it does what the phone says', player.told().map((m) => `${m.c} ${m.tab || m.text || ''}`.trim()).join() === 'toggle,select b,close c,open https://video.example/film.mp4', JSON.stringify(player.told()));
    check('and the browser hears none of it', browser.told().length === 0);

    console.log('The switch');
    await player.now({}); // (the tap on pause was only a test: it plays on)
    await shows("$('toggle-icon').getAttribute('href') === '#i-pause'");
    await tap('[data-app=browser]');
    check('the browser is back at once', await phone(`return $('pc').textContent === 'MacBook Pro' && $('list').textContent === 'Tabs' && $('app').classList.contains('live') && ${visible('open-pad')} && $('art').src === ${JSON.stringify(cover('#7a3cff', '#ff7ab8'))}`));
    check('it shows that the player is playing', await phone("return document.querySelector('[data-app=player]').classList.contains('playing') && !document.querySelector('[data-app=browser]').classList.contains('playing')"));
    await shot('2-browser');
    const before = player.told().length;
    await tap('#toggle');
    check('buttons go to the browser now', !!(await until(() => browser.told('toggle').length)) && player.told().length === before);
    await player.now({ media: { ...QUEUE.media, playing: false } });
    check('news from the player doesn’t change the page', (await shows("!document.querySelector('[data-app=player]').classList.contains('playing')")) && (await phone("return $('title').textContent")) === BROWSER.media.title);
    await tap('[data-app=player]');
    await go('');
    check('the last choice is kept', await shows("$('app').classList.contains('live') && $('pc').textContent === 'Living room PC'"));

    console.log('Turning the computer off');
    await player.now({ media: QUEUE.media, power: { on: true, timer: null } });
    check('the button shows once the player allows it', await shows(visible('open-power')));
    await tap('#open-power');
    check('it says which computer', (await phone("return $('power-title').textContent")) === 'Turn off Living room PC');
    await shot('3-power');
    await phone("document.querySelector('[name=when][value=media]').click(); $('power-go').click(); return 1;");
    const ends = await until(() => player.told('power')[0]);
    check('“when this ends”', ends && ends.action === 'shutdown' && ends.media === true && ends.minutes === undefined, JSON.stringify(ends));
    await phone("$('power').showModal(); document.querySelector('[name=action][value=sleep]').click(); document.querySelector('[name=when][value=\"30\"]').click(); $('power-go').click(); return 1;");
    const nap = await until(() => player.told('power')[1]);
    check('sleep in 30 minutes', nap && nap.action === 'sleep' && nap.minutes === 30, JSON.stringify(nap));
    check('only the player was told', browser.told('power').length === 0);
    await player.now({ power: { on: true, timer: { action: 'sleep', left: 30 * 60000, media: '', now: false } } });
    check('the timer shows', await shows("/^Sleeps in (30:00|29:5)/.test($('timer-text').textContent)"));
    await shot('4-timer');
    await tap('[data-app=browser]');
    check('also from the browser’s side, with its name', await shows("/^Operecs Player: Sleeps in 29:/.test($('timer-text').textContent)"), await phone("return $('timer-text').textContent"));
    await shot('5-timer-from-browser');
    await tap('#timer');
    check('and Cancel reaches the right one', !!(await until(() => player.told('power-cancel').length)) && browser.told('power-cancel').length === 0);
    await player.now({ power: { on: false, timer: null } });
    check('then it’s gone', await shows("$('timer').hidden"));

    console.log('Odds and ends');
    await tap('[data-app=player]');
    await player.now({ tabs: [], media: null, power: undefined });
    check('an empty queue says so', await shows(`${visible('empty')} && $('idle').textContent === 'Nothing is playing' && $('count').textContent === '' && $('glow').hidden`));
    await shot('6-empty');
    player.close();
    check('closed: it names the player', await shows("$('state').textContent === 'Computer is off, asleep or Operecs Player is closed'"));
    check('the browser isn’t bothered', (await tap('[data-app=browser]')) === 1 && (await phone("return $('app').classList.contains('live')")));
    const both = await phone('return location.hash');
    await phone('localStorage.clear(); return 1;');
    await go(both);
    check('a Home Screen link with both works on its own', await shows(`$('app').classList.contains('live') && ${visible('switch')}`));
    check('nothing is wider than the phone', await phone('return document.documentElement.scrollWidth <= innerWidth'));
    await phone('localStorage.clear(); return 1;');
    await go('#kp=nonsense');
    check('a damaged link says so', await shows("$('pair-title').textContent === 'This link doesn’t work'"));
    const alone = await scan('&a=player', { ...QUEUE, power: { on: true, timer: null } }, '');
    check('the player alone: no switch, everything else', alone && (await shows(`$('app').classList.contains('live') && !(${visible('switch')}) && $('list').textContent === 'Queue' && location.hash.startsWith('#kp=')`)));
    check('a file without a cover gets a moving picture', await phone("return document.querySelectorAll('#idle s').length === 7 && $('cover').classList.contains('moving') && $('art').hidden && $('glow').hidden"));
    await shot('7-player-alone');
    await go(`#p=${b64url(crypto.randomBytes(32))}&a=player`);
    check('an old code names the player', await shows("$('pair-title').textContent === 'That code has expired' && $('pair-text').textContent.includes('Operecs Player')", 15000));
    await shot('8-expired');
  } catch (err) {
    failures++;
    console.log(`  FAIL test run stopped: ${err.stack || err.message}`);
  } finally {
    for (const c of computers) c.close();
    for (const p of [win, server]) {
      p.kill();
      setTimeout(() => p.kill('SIGKILL'), 2000).unref();
    }
    await sleep(2500);
    for (const dir of [data, phoneDir]) fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
    console.log(failures ? `\n${failures} check(s) failed.` : '\nAll phone page checks passed.');
    process.exit(failures ? 1 : 0);
  }
})();
