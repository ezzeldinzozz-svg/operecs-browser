'use strict';

// Phone remote: control media, tabs and (if allowed) power from a phone, from anywhere. The phone
// opens website/remote.html; messages go through the relay in sync-server/server.js, end-to-end
// encrypted, so the server can't read them or make up commands.
//
// Pairing: Settings shows a QR code with a one-time secret (in the link's #fragment, which browsers
// never send to a server). It works once and for 5 minutes. The phone makes its own key, sends it
// encrypted with that secret, and is added only after "Allow" on this computer. Every phone has its
// own key and room, so each can be removed alone. Keys are kept encrypted with the system keychain.
//
// Messages: AES-256-GCM with the sender ("pc" / "phone") as additional data. Commands carry this
// run's session id and a number that only goes up, so a recorded "shut down" can't be replayed.
//
//   pc -> phone   { t: 'state', session, name, platform, tabs, media, power, computer (its volume) }, { t: 'icons' }, { t: 'art' }, { t: 'note', text }, { t: 'file', id, ok, name | why }
//   phone -> pc   { t: 'cmd', session, seq, c: <COMMANDS key>, ...arguments }

const crypto = require('crypto');
const os = require('os');
const { app, dialog, nativeImage, net, safeStorage } = require('electron');
const M = require('./context');
const historyDb = require('../history-db');
const power = require('./power');
const files = require('./remote-files');
const qr = require('../qr');
const { keychainReady } = require('../sync');
const { isWeb, resolveInput, siteOf } = require('./urls');

const SERVER = (!app.isPackaged && process.env.OPERECS_REMOTE_SERVER) || 'https://browser.operecs.com';
const PAIRING_TIME = 5 * 60 * 1000;
const MAX_PHONES = 10;
const MAX_TABS = 100;
const QUIET = 50000; // the server beats every 20 s; a stream silent for longer is dead

const b64 = (buf) => Buffer.from(buf).toString('base64');
const clip = (v, n) => String(v === undefined || v === null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);

// ---- one encrypted connection through the relay

class Link {
  constructor(secret, onMessage, onHere) {
    const key = (info, len) => Buffer.from(crypto.hkdfSync('sha256', secret, 'operecs-remote-v1', info, len));
    this.room = key('room', 16).toString('hex');
    this.token = key('token', 32).toString('hex');
    this.enc = key('enc', 32);
    this.onMessage = onMessage;
    this.onHere = onHere;
    this.phones = 0; // connected right now
    this.closed = false;
    this.queue = Promise.resolve(); // messages go out in order
    this.listen();
  }
  async listen() {
    let wait = 1000;
    while (!this.closed) {
      this.abort = new AbortController();
      let quiet = null;
      const alive = () => {
        clearTimeout(quiet);
        quiet = setTimeout(() => this.abort.abort(), QUIET);
      };
      try {
        alive();
        const res = await net.fetch(`${SERVER}/v1/remote/${this.room}/events?role=pc`, {
          headers: { authorization: `Bearer ${this.token}` },
          signal: this.abort.signal,
          cache: 'no-store',
        });
        if (!res.ok) throw new Error(`server answered ${res.status}`);
        this.connected = true;
        wait = 1000;
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let text = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          alive();
          text += value;
          if (text.length > 2e6) throw new Error('message too large');
          let end;
          while ((end = text.indexOf('\n\n')) !== -1) {
            this.event(text.slice(0, end));
            text = text.slice(end + 2);
          }
        }
      } catch {
        // offline, the server restarted, or the stream went quiet: connect again
      }
      clearTimeout(quiet);
      this.connected = false;
      this.setHere(0);
      if (this.closed) return;
      await new Promise((r) => setTimeout(r, wait));
      wait = Math.min(wait * 2, 60000);
    }
  }
  event(block) {
    const type = /^event: (.*)$/m.exec(block);
    const data = /^data: (.*)$/m.exec(block);
    if (!type || !data) return;
    try {
      if (type[1] === 'here') this.setHere(Number(JSON.parse(data[1]).phone) || 0);
      else if (type[1] === 'msg') {
        const msg = this.open(data[1]);
        if (msg) this.onMessage(msg);
      }
    } catch (err) {
      console.error('remote:', err);
    }
  }
  setHere(n) {
    const came = n > this.phones;
    this.phones = n;
    if (this.onHere) this.onHere(n, came);
  }
  open(blob) {
    try {
      const buf = Buffer.from(blob, 'base64');
      const d = crypto.createDecipheriv('aes-256-gcm', this.enc, buf.subarray(0, 12));
      d.setAAD(Buffer.from('phone'));
      d.setAuthTag(buf.subarray(buf.length - 16));
      const msg = JSON.parse(Buffer.concat([d.update(buf.subarray(12, -16)), d.final()]).toString('utf8'));
      return msg && typeof msg === 'object' ? msg : null;
    } catch {
      return null; // not from our phone
    }
  }
  send(msg) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', this.enc, iv);
    c.setAAD(Buffer.from('pc'));
    const body = Buffer.concat([c.update(JSON.stringify(msg), 'utf8'), c.final()]);
    const blob = b64(Buffer.concat([iv, body, c.getAuthTag()]));
    this.queue = this.queue
      .then(() =>
        net.fetch(`${SERVER}/v1/remote/${this.room}/send?role=pc`, {
          method: 'POST',
          headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' },
          body: JSON.stringify({ blob }),
          signal: AbortSignal.timeout(10000),
        }),
      )
      .catch(() => {});
    return this.queue;
  }
  close() {
    this.closed = true;
    if (this.abort) this.abort.abort();
  }
}

// ---- phones

const links = new Map(); // phone id -> { link, session, seq, sent: {}, icons: Set }
let ticker = null;
let pairing = null; // { link, url, until, timer, busy }

const data = () => (M.store.data.remote ||= { phones: [] });
const enabled = () => !!M.store.data.settings.remoteControl;
const computerName = () => clip(os.hostname().replace(/\.local$/, '').replace(/-/g, ' '), 60) || 'This computer';

function connect(phone) {
  if (links.has(phone.id)) return;
  let secret;
  keychainReady();
  try {
    secret = Buffer.from(safeStorage.decryptString(Buffer.from(phone.key, 'base64')), 'base64');
  } catch {
    return; // the keychain refused: the phone has to be added again
  }
  const p = { id: phone.id, session: crypto.randomBytes(12).toString('hex'), seq: 0, sent: {}, icons: new Set() };
  p.link = new Link(
    secret,
    (msg) => onCommand(p, msg),
    (n, came) => {
      if (came) {
        p.sent = {}; // someone new is looking: everything again
        p.icons.clear();
        phone.seen = Date.now();
        M.store.save();
        tick();
      }
      watch();
    },
  );
  links.set(phone.id, p);
}

function apply() {
  if (!enabled()) {
    stopPairing();
    power.cancel();
    for (const p of links.values()) p.link.close();
    links.clear();
    return watch();
  }
  for (const phone of data().phones) connect(phone);
}

function removePhone(id) {
  const p = links.get(id);
  if (p) p.link.close();
  links.delete(id);
  data().phones = data().phones.filter((x) => x.id !== id);
  M.store.save();
  watch();
}

function startPairing() {
  if (!enabled()) return { error: 'Turn the remote on first.' };
  if (!keychainReady()) return { error: 'The system keychain is not available.' };
  if (data().phones.length >= MAX_PHONES) return { error: `You can add up to ${MAX_PHONES} phones. Remove one first.` };
  stopPairing();
  const secret = crypto.randomBytes(32);
  const url = `${SERVER}/remote#p=${secret.toString('base64url')}`;
  const mine = { url, until: Date.now() + PAIRING_TIME, link: null, timer: setTimeout(stopPairing, PAIRING_TIME) };
  mine.link = new Link(secret, (msg) => onPair(mine, msg));
  pairing = mine;
  return { url, svg: qr.svg(url), until: mine.until };
}

function stopPairing() {
  if (!pairing) return;
  clearTimeout(pairing.timer);
  pairing.link.close();
  pairing = null;
}

async function onPair(mine, msg) {
  if (mine !== pairing || mine.busy || msg.t !== 'pair' || typeof msg.key !== 'string') return;
  const key = Buffer.from(msg.key, 'base64');
  if (key.length !== 32) return;
  mine.busy = true; // one phone per code
  const name = clip(msg.name, 40) || 'Phone';
  const w = M.focusedWindow();
  const { response } = await dialog.showMessageBox(...(w ? [w.win] : []), {
    type: 'question',
    message: `Let “${name}” control this browser?`,
    detail: 'It can see and switch your tabs, open pages and control what is playing, from anywhere. Only allow a phone you just scanned the code with.',
    buttons: ['Allow', 'Don’t Allow'],
    defaultId: 0,
    cancelId: 1,
  });
  const ok = response === 0 && mine === pairing && enabled();
  if (ok) {
    const phone = { id: crypto.randomBytes(8).toString('hex'), name, added: Date.now(), seen: Date.now(), key: b64(safeStorage.encryptString(b64(key))) };
    data().phones.push(phone);
    M.store.save();
    connect(phone);
  }
  await mine.link.send({ t: 'paired', ok });
  if (mine === pairing) stopPairing();
}

const status = () => ({
  on: enabled(),
  phones: data().phones.map((p) => ({ id: p.id, name: p.name, seen: p.seen, here: !!(links.get(p.id) && links.get(p.id).link.phones) })),
  pairing: pairing ? { waiting: !pairing.busy, until: pairing.until } : null,
  online: [...links.values()].some((p) => p.link.connected),
});

// ---- what the phone shows

const userTabs = () => M.windows.filter((w) => !w.private && !w.agent && !w.win.isDestroyed()).flatMap((w) => w.tabs).slice(0, MAX_TABS);
const pageOf = (t) => {
  const entry = t.pending && t.pending.entries[t.pending.index];
  return entry ? { url: entry.url, title: entry.title } : t.wc.isDestroyed() ? { url: '', title: '' } : { url: t.wc.getURL(), title: t.wc.getTitle() };
};

function tabList() {
  const front = M.focusedWindow();
  return userTabs().map((t) => {
    const { url, title } = pageOf(t);
    const site = isWeb(url) ? siteOf(url) || '' : '';
    return { id: t.id, title: clip(title || site || 'New tab', 120), site, active: t.id === t.w.activeId && t.w === front, media: t.media || '', muted: !t.pending && !t.wc.isDestroyed() && t.wc.isAudioMuted() };
  });
}

let lastMediaTab = null;
function mediaTab() {
  const tabs = userTabs().filter((t) => t.media && !t.pending && !t.wc.isDestroyed());
  lastMediaTab = tabs.find((t) => t.media === 'playing' && t.id === lastMediaTab)?.id ?? (tabs.find((t) => t.media === 'playing') || tabs.find((t) => t.id === lastMediaTab) || tabs[0])?.id ?? null;
  return tabs.find((t) => t.id === lastMediaTab) || null;
}

// The player of a frame: what's audible first, then what's playing, then what was played longest.
const PLAYER = `const all = [...document.querySelectorAll('video, audio')].filter((x) => x.readyState > 0);
  const m = all.find((x) => !x.paused && !x.muted) || all.find((x) => !x.paused) || all.sort((a, b) => b.currentTime - a.currentTime)[0] || null;
  const handlers = window[Symbol.for('operecs.media')];`;
const READ_PLAYER = `(() => { ${PLAYER}
  const md = navigator.mediaSession && navigator.mediaSession.metadata;
  if (!m && !md) return null;
  const art = md && md.artwork && md.artwork.length ? md.artwork[md.artwork.length - 1].src : '';
  return { title: md ? md.title : '', artist: md ? md.artist : '', art, player: !!m,
    position: m ? m.currentTime : 0, duration: m && isFinite(m.duration) ? m.duration : 0, volume: m ? m.volume : 1,
    paused: m ? m.paused : navigator.mediaSession.playbackState !== 'playing', ended: !!(m && m.ended), rate: m ? m.playbackRate : 1,
    next: !!(handlers && handlers('nexttrack', true)), previous: !!(handlers && handlers('previoustrack', true)) };
})()`;

// Runs code in the tab's frames until one returns something.
async function inFrames(tab, code, gesture = false) {
  if (!tab || tab.wc.isDestroyed()) return null;
  for (const frame of tab.wc.mainFrame.framesInSubtree) {
    try {
      const r = await Promise.race([frame.executeJavaScript(code, gesture), new Promise((res) => setTimeout(() => res(null), 1500))]);
      if (r) return r;
    } catch {
      // frame went away
    }
  }
  return null;
}

async function mediaState() {
  const tab = mediaTab();
  if (!tab) return null;
  const r = await inFrames(tab, READ_PLAYER);
  const { url, title } = pageOf(tab);
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
  return {
    tab: tab.id,
    title: clip((r && r.title) || title, 160),
    artist: clip((r && r.artist) || siteOf(url) || '', 120),
    art: r && typeof r.art === 'string' && /^https?:/.test(r.art) ? r.art : '',
    playing: r ? !r.paused : tab.media === 'playing',
    position: r ? num(r.position) : 0,
    duration: r ? num(r.duration) : 0,
    volume: r ? Math.min(1, num(r.volume)) : 1,
    rate: r ? num(r.rate) || 1 : 1,
    player: !!(r && r.player),
    ended: !!(r && r.ended),
    next: !!(r && r.next),
    previous: !!(r && r.previous),
    at: Date.now(),
  };
}

// Cover art goes through this computer, so the phone never contacts the site.
let art = { url: '', image: '' };
async function coverOf(tab, url) {
  if (art.url === url) return art.image;
  art = { url, image: '' };
  if (!url || !tab) return '';
  try {
    const res = await tab.wc.session.fetch(url, { signal: AbortSignal.timeout(6000) });
    const buf = Buffer.from(await res.arrayBuffer());
    const img = buf.length < 4e6 ? nativeImage.createFromBuffer(buf) : null;
    if (img && !img.isEmpty() && art.url === url) art.image = `data:image/jpeg;base64,${b64(img.resize({ width: Math.min(480, img.getSize().width), quality: 'good' }).toJPEG(78))}`;
  } catch {
    // no cover
  }
  return art.image;
}

let ticking = false;
async function tick() {
  const open = [...links.values()].filter((p) => p.link.phones);
  if (!open.length || ticking) return;
  ticking = true;
  try {
    const media = await mediaState();
    const tabs = tabList();
    const cover = media ? await coverOf(userTabs().find((t) => t.id === media.tab), media.art) : '';
    for (const p of open) {
      // the phone moves the position forward itself; only a jump is news
      const drift = media && p.sent.media ? Math.abs(media.position - (p.sent.media.position + (p.sent.media.playing ? ((media.at - p.sent.media.at) / 1000) * p.sent.media.rate : 0))) : 0;
      const { position, at, art: _url, ended, ...rest } = media || {};
      const computer = input.computerVolume();
      const key = JSON.stringify([tabs, media ? rest : null, power.state(), !!M.store.data.settings.remotePower, computer, wholeComputer()]);
      if (key !== p.sent.key || drift > 2) {
        p.sent.key = key;
        p.sent.media = media;
        p.link.send({
          t: 'state', session: p.session, name: computerName(), platform: process.platform, tabs,
          media: media ? { ...rest, position } : null,
          power: { on: !!M.store.data.settings.remotePower, timer: timerState() },
          computer,
          files: true, // photos, files and text can be sent here
          pointer: wholeComputer(), // the touchpad may work outside Operecs
        });
      }
      if (cover !== p.sent.cover) {
        p.sent.cover = cover;
        p.link.send({ t: 'art', image: cover });
      }
      const icons = {};
      for (const { site } of tabs) {
        if (!site || p.icons.has(site)) continue;
        const icon = historyDb.siteIcon(site);
        if (!icon) continue;
        p.icons.add(site);
        if (icon.length < 12000 && /^data:image\//.test(icon)) icons[site] = icon;
      }
      if (Object.keys(icons).length) p.link.send({ t: 'icons', icons });
    }
  } finally {
    ticking = false;
  }
}

// `left`, not a time: the phone's clock may differ
function timerState() {
  const t = power.state();
  return t && { action: t.action, left: t.at ? Math.max(0, t.at - Date.now()) : 0, media: t.media || '', now: !!t.now };
}

// Looks once a second, only while a phone is connected.
function watch() {
  const needed = [...links.values()].some((p) => p.link.phones);
  if (needed && !ticker) ticker = setInterval(tick, 1000);
  if (!needed && ticker) {
    clearInterval(ticker);
    ticker = null;
  }
}

// ---- commands

const onPlayer = (code, gesture) => inFrames(mediaTab(), `(() => { ${PLAYER} ${code} })()`, gesture);
const number = (v, min, max) => Math.min(max, Math.max(min, Number(v) || 0));
const findTab = (id) => userTabs().find((t) => t.id === Number(id));

const input = require('./remote-input');
const pointer = require('./pointer');
const wholeComputer = () => {
  const p = pointer.state();
  return p.on && p.trusted;
};

const COMMANDS = {
  ...input.COMMANDS,
  ...files.COMMANDS,
  toggle: async () => {
    const tab = mediaTab();
    const done = await onPlayer(
      "const play = m ? m.paused : navigator.mediaSession.playbackState !== 'playing'; if (handlers && handlers(play ? 'play' : 'pause')) return true; if (!m) return false; play ? m.play().catch(() => {}) : m.pause(); return true;",
      true,
    );
    if (!done && tab) await M.toggleMedia(tab);
  },
  seek: ({ to, by }) => onPlayer(`if (!m) return false; m.currentTime = Math.max(0, ${to !== undefined ? number(to, 0, 1e6) : `m.currentTime + ${number(by, -600, 600)}`}); return true;`),
  volume: ({ to }) => onPlayer(`if (!m) return false; m.volume = ${number(to, 0, 1)}; if (m.volume > 0) m.muted = false; return true;`),
  next: () => onPlayer("return !!(handlers && handlers('nexttrack'));", true),
  previous: () => onPlayer("return !!(handlers && handlers('previoustrack'));", true),
  fullscreen: () => {
    const tab = mediaTab();
    if (tab) show(tab);
    return onPlayer("if (document.fullscreenElement) { document.exitFullscreen(); return true; } if (!m || m.tagName !== 'VIDEO') return false; (m.closest('.html5-video-player') || m).requestFullscreen().catch(() => {}); return true;", true);
  },
  select: ({ tab }) => findTab(tab) && show(findTab(tab)),
  close: ({ tab }) => findTab(tab) && M.closeTab(findTab(tab).w, Number(tab)),
  mute: ({ tab }) => findTab(tab) && !findTab(tab).pending && M.toggleMute(findTab(tab)),
  // an address, or words to search for, as typed in the address bar (web addresses only)
  open: ({ text }) => {
    const typed = clip(text, 2000);
    const address = typed && resolveInput(typed);
    if (!address || !isWeb(address)) return;
    const w = [M.focusedWindow(), ...M.windows].find((x) => x && !x.private && !x.agent && !x.app && !x.win.isDestroyed()) || M.createWindow({ empty: true });
    M.createTab(w, address);
  },
  power: async ({ action, minutes, media }) => {
    if (!M.store.data.settings.remotePower || !power.ACTIONS.includes(action)) return;
    if (!media) return power.schedule(action, { minutes: number(minutes, 0, 24 * 60) });
    const tab = mediaTab();
    const start = await mediaState();
    if (!tab || !start || !start.duration) return;
    // "when this ends": it says so, its tab moved on to something else near its end, or it's closed
    let last = start;
    power.schedule(action, {
      media: start.title,
      check: async () => {
        if (tab.wc.isDestroyed()) return null;
        const r = await inFrames(tab, READ_PLAYER);
        if (!r) return false;
        const now = { position: Number(r.position) || 0, duration: Number(r.duration) || 0 };
        const nearEnd = last.duration > 0 && last.position >= last.duration - 6;
        const over = r.ended || (nearEnd && (now.position < last.position - 1 || Math.abs(now.duration - last.duration) > 1));
        last = now;
        if (over && !r.paused) await inFrames(tab, `(() => { document.querySelectorAll('video, audio').forEach((x) => x.pause()); return true; })()`); // not into the next one
        return !!over;
      },
    });
  },
  'power-cancel': () => power.cancel(),
};

function show(tab) {
  M.selectTab(tab.w, tab.id);
  M.showWindow(tab.w);
}

async function onCommand(p, msg) {
  if (msg.t !== 'cmd' || msg.session !== p.session || !Number.isFinite(msg.seq) || msg.seq <= p.seq) return;
  p.seq = msg.seq;
  if (!Object.hasOwn(COMMANDS, msg.c)) return;
  await COMMANDS[msg.c](msg, p);
  setTimeout(tick, 150);
}

function init() {
  power.onChange(() => {
    tick();
  });
  power.onFail((action, err) => {
    console.error(`power: ${action} failed:`, err.message);
    const why = process.platform === 'darwin' ? ' On the Mac, allow Operecs to control System Events in System Settings → Privacy & Security → Automation.' : '';
    for (const p of links.values()) if (p.link.phones) p.link.send({ t: 'note', text: `That didn’t work.${why}` });
  });
  apply();
}

// Does the server offer the relay? (It answers 401 to a stranger, and 404 while it runs an older
// version.) Settings hides the phone remote until it does.
let serverReady = false;
async function available() {
  if (serverReady || enabled()) return true;
  try {
    const res = await net.fetch(`${SERVER}/v1/remote/${'0'.repeat(32)}/events?role=pc`, { credentials: 'omit', signal: AbortSignal.timeout(6000) });
    serverReady = res.status === 401;
    res.body?.cancel().catch(() => {});
  } catch {
    // offline: ask again next time Settings opens
  }
  return serverReady;
}

const cancelPower = () => power.cancel();

module.exports = { available, init, apply, cancelPower, status, startPairing, stopPairing, removePhone, _test: { power, links, mediaState } };
