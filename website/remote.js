'use strict';

// Phone side of the remote (the computer's side is lib/remote.js, which explains the protocol).
// Everything is encrypted here before it leaves; the server only passes it on.
//   #p=<one-time secret>  from the QR code: make a key, ask the computer to accept this phone
//                         (&a=player: the code is from Operecs Player, not from the browser)
//   #k=<this phone's key> afterwards, kept in the address too, so "Add to Home Screen" keeps working
//   #kp=<key>             the same for Operecs Player; one address can have both

const $ = (id) => document.getElementById(id);
const enc = new TextEncoder();
const dec = new TextDecoder();
const toB64 = (buf) => {
  let s = '';
  for (const b of new Uint8Array(buf)) s += String.fromCharCode(b);
  return btoa(s);
};
const fromB64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const toUrl = (buf) => toB64(buf).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

// ---- encrypted connection

class Link {
  constructor(onMessage, onChange) {
    Object.assign(this, { onMessage, onChange, pc: 0, online: false, closed: false, queue: Promise.resolve() });
  }
  async start(secret) {
    const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
    const bits = (info, n) => crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt: enc.encode('operecs-remote-v1'), info: enc.encode(info) }, base, n * 8);
    this.room = hex(await bits('room', 16));
    this.token = hex(await bits('token', 32));
    this.key = await crypto.subtle.importKey('raw', await bits('enc', 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
    this.listen();
    return this;
  }
  async listen() {
    let wait = 800;
    while (!this.closed) {
      const abort = (this.abort = new AbortController());
      let quiet = 0;
      const alive = () => {
        clearTimeout(quiet);
        quiet = setTimeout(() => abort.abort(), 50000);
      };
      try {
        alive();
        const res = await fetch(`/v1/remote/${this.room}/events?role=phone`, { headers: { authorization: `Bearer ${this.token}` }, signal: abort.signal, cache: 'no-store' });
        if (!res.ok) throw new Error(res.status);
        this.online = true;
        wait = 800;
        const reader = res.body.getReader();
        let text = '';
        const utf = new TextDecoder();
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          alive();
          text += utf.decode(value, { stream: true });
          let end;
          while ((end = text.indexOf('\n\n')) !== -1) {
            await this.event(text.slice(0, end));
            text = text.slice(end + 2);
          }
        }
      } catch {
        // connect again
      }
      clearTimeout(quiet);
      this.online = false;
      this.pc = 0;
      this.onChange();
      if (this.closed) return;
      await new Promise((r) => {
        this.hurry = r;
        setTimeout(r, wait);
      });
      wait = Math.min(wait * 2, 15000);
    }
  }
  async event(block) {
    const type = /^event: (.*)$/m.exec(block);
    const data = /^data: (.*)$/m.exec(block);
    if (!type || !data) return;
    if (type[1] === 'here') {
      this.pc = JSON.parse(data[1]).pc;
      return this.onChange();
    }
    let msg;
    try {
      const buf = fromB64(data[1]);
      msg = JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.subarray(0, 12), additionalData: enc.encode('pc') }, this.key, buf.subarray(12))));
    } catch {
      return; // not from our computer
    }
    this.onMessage(msg);
  }
  // Resolves with how many computers got it.
  send(msg) {
    const go = async () => {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const body = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode('phone') }, this.key, enc.encode(JSON.stringify(msg))));
      const all = new Uint8Array(12 + body.length);
      all.set(iv);
      all.set(body, 12);
      const res = await fetch(`/v1/remote/${this.room}/send?role=phone`, { method: 'POST', headers: { authorization: `Bearer ${this.token}`, 'content-type': 'application/json' }, body: JSON.stringify({ blob: toB64(all) }) });
      return res.ok ? (await res.json()).delivered : 0;
    };
    const sent = this.queue.then(go, go);
    this.queue = sent.catch(() => 0);
    return this.queue;
  }
  // back from the background: phones cut streams silently
  wake() {
    if (this.abort && Date.now() - (this.woke || 0) > 1000) this.abort.abort();
    this.woke = Date.now();
    if (this.hurry) this.hurry();
  }
  close() {
    this.closed = true;
    if (this.abort) this.abort.abort();
  }
}

// ---- pairing

// What can be controlled. Each has a key and a line of its own, both stay open, and the switch chooses
// whose remote is on the screen. They may be on two different computers.
const APPS = {
  browser: { id: 'browser', name: 'Operecs', slot: 'key', short: 'k', where: 'Operecs: Settings → Phone remote' },
  player: { id: 'player', name: 'Operecs Player', slot: 'key-player', short: 'kp', where: 'Operecs Player' },
};
for (const a of Object.values(APPS)) Object.assign(a, { key: '', link: null, state: null, got: 0, art: '' }); // got: when the state came, by this phone's clock
const paired = () => Object.values(APPS).filter((a) => a.key);

function say(title, text, again = false) {
  $('app').hidden = true;
  $('pair').hidden = false;
  $('pair-title').textContent = title;
  $('pair-text').textContent = text;
  $('pair-again').hidden = !again && !paired().length;
  $('pair-again').textContent = paired().length ? 'Back to the remote' : 'Try again';
}
$('pair-again').addEventListener('click', () => location.reload());

function phoneName() {
  const ua = navigator.userAgent;
  const android = /Android[^;]*;\s*([^;)]+?)(?:\s+Build|\))/.exec(ua);
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (android) return android[1].trim() === 'K' ? 'Android phone' : android[1].trim();
  return 'Browser';
}

async function pair(secret, a) {
  say('Connecting…', 'Keep the code open on your computer.');
  $('pair-again').hidden = true;
  const key = crypto.getRandomValues(new Uint8Array(32));
  let asked = false;
  let answered = false;
  const link = new Link(
    (msg) => {
      if (msg.t !== 'paired' || answered) return;
      answered = true;
      link.close();
      if (!msg.ok) return say('Not allowed', 'The computer said no. Show a new QR code there to try again.');
      remember(a, toUrl(key));
      run(a);
      // (its Home Screen icon has a memory of its own there: the address it was made with)
      if (paired().length > 1 && /iPhone|iPad/.test(navigator.userAgent)) toast('Both are here now. If this page is on your Home Screen, add it there again.');
    },
    async () => {
      if (link.pc && !asked) {
        asked = true;
        say('Choose Allow on your computer', 'It’s asking whether this phone may control it.');
        $('pair-again').hidden = true;
        link.send({ t: 'pair', key: toB64(key), name: phoneName() });
      }
    },
  );
  await link.start(secret);
  setTimeout(() => {
    if (!asked && !answered) say('That code has expired', a.id === 'player' ? 'Show a new one in Operecs Player.' : 'Show a new one in Operecs: Settings → Phone remote → Show QR code.', true);
  }, 12000);
}

const kept = (name) => {
  try {
    return localStorage.getItem(name) || '';
  } catch {
    return ''; // no storage
  }
};
const keep = (name, value) => {
  try {
    localStorage.setItem(name, value);
  } catch {
    // private mode: the address still has the keys
  }
};
function remember(a, key) {
  a.key = key;
  keep(a.slot, key);
}

// ---- the remote

let on = APPS.browser; // the one on the screen
let seq = 0;
const icons = {};
let held = ''; // slider being dragged

const cmd = (c, args = {}, a = on) => {
  if (!a.state) return;
  seq = Math.max(seq + 1, Date.now());
  a.link.send({ t: 'cmd', session: a.state.session, seq, c, ...args }).then((n) => {
    if (!n) toast('The computer didn’t answer.');
  });
};

// Sent without a toast when one is lost: the touchpad sends many small ones.
const quiet = (c, args = {}) => {
  if (!on.state) return;
  seq = Math.max(seq + 1, Date.now());
  on.link.send({ t: 'cmd', session: on.state.session, seq, c, ...args });
};

// ---- the computer's own volume
$('cv').addEventListener('input', () => {
  held = 'cv';
  slide($('cv'), $('cv').value);
});
$('cv').addEventListener('change', () => {
  held = '';
  cmd('computer-volume', { to: $('cv').value / 100 });
});
$('cv-mute').addEventListener('click', () => cmd('computer-volume', { mute: true }));
for (const b of document.querySelectorAll('[data-cv]')) {
  b.addEventListener('click', () => cmd('computer-volume', b.dataset.cv === 'mute' ? { mute: true } : { step: Number(b.dataset.cv) }));
}
function drawComputerVolume() {
  $('reach').hidden = !(on.state && on.state.pointer);
  const v = on.state && on.state.computer;
  $('computer-volume').hidden = !v;
  if (!v) return;
  $('cv-slider').hidden = !!v.steps;
  $('cv-steps').hidden = !v.steps;
  if (!v.steps && held !== 'cv') slide($('cv'), v.muted ? 0 : Math.round(v.level * 100));
}

// ---- touchpad and keyboard
// "Whole computer" shows only when it's turned on in the computer's Settings
let whole = false;
for (const b of document.querySelectorAll('[data-reach]')) {
  b.addEventListener('click', () => {
    whole = b.dataset.reach === 'computer';
    for (const x of document.querySelectorAll('[data-reach]')) x.setAttribute('aria-checked', String(x === b));
  });
}
const reach = () => (whole && on.state && on.state.pointer ? { whole: true } : {});
$('open-pad').addEventListener('click', () => $('pad').showModal());
$('pad-close').addEventListener('click', () => $('pad').close());
for (const b of document.querySelectorAll('[data-click]')) b.addEventListener('click', () => cmd('click', { button: b.dataset.click, ...reach() }));
for (const b of document.querySelectorAll('[data-key]')) b.addEventListener('click', () => cmd('key', { key: b.dataset.key, ...reach() }));
$('keys').addEventListener('beforeinput', (e) => {
  if (e.inputType === 'insertText' || e.inputType === 'insertReplacementText' || e.inputType === 'insertFromPaste') quiet('type', { text: e.data || (e.dataTransfer && e.dataTransfer.getData('text')) || '', ...reach() });
  else if (e.inputType === 'deleteContentBackward') quiet('key', { key: 'Backspace', ...reach() });
  else if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') quiet('key', { key: 'Enter', ...reach() });
  else return;
  e.preventDefault();
});
$('keys').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    quiet('key', { key: 'Enter', ...reach() });
  }
});

{
  const touches = new Map(); // pointerId -> { x, y }
  let start = null; // { at, fingers, moved }
  let move = { dx: 0, dy: 0, scroll: false };
  let timer = null;
  const flush = () => {
    timer = null;
    if (!move.dx && !move.dy) return;
    quiet(move.scroll ? 'scroll' : 'pointer', { dx: Math.round(move.dx), dy: Math.round(move.dy), ...reach() });
    move = { dx: 0, dy: 0, scroll: move.scroll };
  };
  const surface = $('surface');
  surface.addEventListener('pointerdown', (e) => {
    surface.setPointerCapture(e.pointerId);
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 1) start = { at: Date.now(), fingers: 1, moved: 0 };
    else if (start) start.fingers = Math.max(start.fingers, touches.size);
  });
  surface.addEventListener('pointermove', (e) => {
    const t = touches.get(e.pointerId);
    if (!t) return;
    const dx = e.clientX - t.x;
    const dy = e.clientY - t.y;
    t.x = e.clientX;
    t.y = e.clientY;
    if (start) start.moved += Math.abs(dx) + Math.abs(dy);
    const scroll = touches.size > 1;
    if (scroll !== move.scroll) flush();
    move.scroll = scroll;
    // two fingers move together: count one; faster swipes go further
    if (scroll && e.pointerId !== touches.keys().next().value) return;
    const speed = scroll ? 2.5 : 1.6 + Math.min(2, Math.hypot(dx, dy) / 12);
    move.dx += dx * speed;
    move.dy += dy * speed;
    timer ||= setTimeout(flush, 80);
  });
  const end = (e) => {
    if (!touches.delete(e.pointerId) || touches.size || !start) return;
    if (start.moved < 10 && Date.now() - start.at < 300) cmd('click', { button: start.fingers > 1 ? 'right' : 'left', ...reach() });
    start = null;
    flush();
  };
  surface.addEventListener('pointerup', end);
  surface.addEventListener('pointercancel', end);
}

let toastTimer = 0;
function toast(text) {
  $('toast').textContent = text;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 5000);
}

const alive = (a) => !!(a.link && a.link.online && a.link.pc && a.state);
const isPlayer = () => on.id === 'player' || !!on.state && on.state.app === 'player';

function run(first) {
  $('pair').hidden = true;
  $('app').hidden = false;
  history.replaceState(null, '', `#${paired().map((a) => `${a.short}=${a.key}`).join('&')}`);
  for (const a of paired()) {
    a.link = new Link((msg) => heard(a, msg), () => (a === on ? draw() : drawSwitch()));
    a.link.start(fromB64(a.key));
  }
  show(first);
  setInterval(clock, 500);
}

function heard(a, msg) {
  if (msg.t === 'state') {
    a.state = msg;
    a.got = Date.now();
    if (a === on) draw();
    else drawSwitch();
  } else if (msg.t === 'art') {
    a.art = /^data:image\//.test(msg.image) ? msg.image : '';
    if (a === on) drawArt();
  } else if (msg.t === 'icons') {
    Object.assign(icons, msg.icons);
    tabsKey = '';
    if (a === on) drawTabs();
  } else if (msg.t === 'file') {
    const done = answers.get(msg.id);
    if (done) done(msg);
  } else if (msg.t === 'note') toast(String(msg.text));
}

// ---- the switch between the browser and the player, there once this phone knows both

function show(a) {
  on = a;
  held = '';
  keep('app', a.id);
  draw();
}
function drawSwitch() {
  $('switch').hidden = paired().length < 2;
  $('switch').classList.toggle('second', on.id === 'player');
  for (const b of $('switch').children) {
    const a = APPS[b.dataset.app];
    const playing = alive(a) && !!a.state.media && a.state.media.playing;
    b.setAttribute('aria-pressed', String(a === on));
    b.classList.toggle('playing', playing);
    b.setAttribute('aria-label', `${b.textContent.trim()}${playing ? ', playing' : ''}`);
  }
}
const calm = matchMedia('(prefers-reduced-motion: reduce)');
for (const b of $('switch').children) {
  b.addEventListener('click', () => {
    const a = APPS[b.dataset.app];
    if (a === on) return;
    show(a);
    const from = calm.matches ? 'none' : `translateX(${a.id === 'player' ? 28 : -28}px)`;
    for (const el of $('app').children) if (el !== $('switch') && el !== $('glow')) el.animate([{ opacity: 0, transform: from }, { transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.22, 1, .36, 1)' });
  });
}

const time = (s) => {
  s = Math.max(0, Math.floor(s));
  const h = Math.floor(s / 3600);
  return `${h ? `${h}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}` : Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const slide = (input, value) => {
  input.value = value;
  input.style.setProperty('--v', `${((input.value - input.min) / (input.max - input.min)) * 100}%`);
};
const position = () => {
  const m = on.state.media;
  return Math.min(m.duration || Infinity, m.position + (m.playing ? ((Date.now() - on.got) / 1000) * m.rate : 0));
};

function drawArt() {
  const image = (on.state && on.state.media && on.art) || '';
  for (const id of ['art', 'glow']) {
    $(id).hidden = !image;
    if (image && $(id).src !== image) $(id).src = image;
  }
  $('idle').hidden = !!image;
}

function draw() {
  drawSwitch();
  drawComputerVolume();
  const live = alive(on);
  const { state } = on;
  const online = !!(on.link && on.link.online);
  $('app').classList.toggle('live', live);
  $('state').textContent = live ? 'Connected' : !online || on.link.pc ? 'Connecting…' : `Computer is off, asleep or ${on.name} is closed`;
  $('pc').textContent = state ? state.name : 'Your computer';
  $('open-power').hidden = !live || !state.power || !state.power.on;
  $('share').hidden = !live || !state.files;
  drawSending();
  const player = isPlayer();
  $('touch').hidden = player;
  $('link').placeholder = player ? 'Link to a video or song' : 'Link or search';
  $('list').textContent = player ? 'Queue' : 'Tabs';
  const m = state && state.media;
  $('player').classList.toggle('quiet', !m);
  $('cover').classList.toggle('moving', !!m && m.playing);
  if (!m) $('idle').textContent = 'Nothing is playing';
  else {
    // files rarely have a cover: the player gets a picture that moves with it
    if (!player) $('idle').textContent = m.artist;
    else if (!$('idle').querySelector('s')) $('idle').replaceChildren(...bars(7));
    $('title').textContent = m.title;
    $('artist').textContent = m.artist;
    $('toggle-icon').setAttribute('href', m.playing ? '#i-pause' : '#i-play');
    document.querySelector('[data-c=next]').disabled = !m.next;
    document.querySelector('[data-c=previous]').disabled = !m.previous;
    for (const b of document.querySelectorAll('.skip')) b.disabled = !m.player;
    $('progress').hidden = !m.duration;
    $('volume').disabled = !m.player;
    if (held !== 'volume') slide($('volume'), Math.round(m.volume * 100));
    $('dur').textContent = time(m.duration);
  }
  drawArt();
  drawTabs();
  clock();
}

const left = (a) => a.state.power.timer.left - (Date.now() - a.got);
// The computer that is about to turn off, whichever remote is on the screen
const ending = () => [on, ...paired()].find((a) => a.state && a.state.power && a.state.power.timer && (alive(a) || left(a) > 0));
function clock() {
  if (on.state && on.state.media && on.state.media.duration && held !== 'seek') {
    slide($('seek'), (position() / on.state.media.duration) * 1000);
    $('pos').textContent = time(position());
  }
  const a = ending();
  $('timer').hidden = !a;
  if (a) {
    const t = a.state.power.timer;
    const what = { shutdown: 'Shuts down', restart: 'Restarts', sleep: 'Sleeps', lock: 'Locks' }[t.action];
    $('timer-text').textContent = `${a === on ? '' : `${a.name}: `}${t.media && !t.now ? `${what} when “${t.media}” ends` : `${what} in ${time(left(a) / 1000)}`}`;
  }
}

let tabsKey = '';
const bars = (n = 3) => Array.from({ length: n }, () => document.createElement('s'));
function drawTabs() {
  const tabs = on.state ? on.state.tabs : [];
  const key = JSON.stringify([on.id, tabs]);
  if (key === tabsKey) return; // don't rebuild under the finger
  tabsKey = key;
  const player = isPlayer();
  $('count').textContent = tabs.length || '';
  $('empty').hidden = !player || !on.state || tabs.length > 0;
  $('tabs').replaceChildren(
    ...tabs.map((t) => {
      const li = document.createElement('li');
      li.className = `${t.active ? 'active ' : ''}${t.media === 'playing' ? 'playing' : ''}`;
      const go = document.createElement('button');
      go.className = 'go';
      let icon;
      if (icons[t.site]) {
        icon = document.createElement('img');
        icon.alt = '';
        icon.src = icons[t.site];
      } else {
        icon = document.createElement('i');
        if (player && t.media === 'playing') icon.append(...bars());
        else icon.textContent = (t.title[0] || '?').toUpperCase();
      }
      const words = document.createElement('div');
      const b = document.createElement('b');
      b.textContent = t.title;
      const small = document.createElement('small');
      small.textContent = [t.media === 'playing' ? 'Playing' : player && t.media ? 'Paused' : '', t.muted ? 'Muted' : '', t.site].filter(Boolean).join(' · ') || (player ? '' : 'Operecs');
      words.append(b, ...(small.textContent ? [small] : []));
      go.append(icon, words);
      go.addEventListener('click', () => cmd('select', { tab: t.id }));
      const x = document.createElement('button');
      x.className = 'x';
      x.setAttribute('aria-label', player ? `Take ${t.title} out of the queue` : `Close ${t.title}`);
      x.innerHTML = '<svg class="i"><use href="#i-x"/></svg>';
      x.addEventListener('click', () => cmd('close', { tab: t.id }));
      li.append(go, x);
      return li;
    }),
  );
}

for (const b of document.querySelectorAll('[data-c]')) {
  b.addEventListener('click', () => {
    const c = b.dataset.c;
    if (c === 'toggle' && on.state && on.state.media) {
      on.state.media.position = position();
      on.got = Date.now();
      on.state.media.playing = !on.state.media.playing; // answer the finger now; the computer confirms
      draw();
    }
    cmd(c, b.dataset.by ? { by: Number(b.dataset.by) } : {});
  });
}
$('seek').addEventListener('input', () => {
  held = 'seek';
  slide($('seek'), $('seek').value);
  $('pos').textContent = time(($('seek').value / 1000) * on.state.media.duration);
});
$('seek').addEventListener('change', () => {
  held = '';
  on.state.media.position = ($('seek').value / 1000) * on.state.media.duration;
  on.got = Date.now();
  cmd('seek', { to: on.state.media.position });
});
let volumeAt = 0;
$('volume').addEventListener('input', () => {
  held = 'volume';
  slide($('volume'), $('volume').value);
  if (Date.now() - volumeAt < 150) return;
  volumeAt = Date.now();
  cmd('volume', { to: $('volume').value / 100 });
});
$('volume').addEventListener('change', () => {
  held = '';
  cmd('volume', { to: $('volume').value / 100 });
});

$('send').addEventListener('submit', (e) => {
  e.preventDefault();
  const text = $('link').value.trim();
  if (!text) return;
  cmd('open', { text });
  $('link').value = '';
  $('link').blur();
});

// ---- photos, files and text for the computer

const PART = 256 * 1024; // as in lib/remote-files.js
const answers = new Map(); // file id → what to do with the computer's answer
let sendingNow = null; // the app they go to: it stays the same when the switch is used meanwhile
const drawSending = () => ($('sending').hidden = sendingNow !== on || !$('sending').firstElementChild.textContent);
function progress(text, part = 0) {
  $('sending').firstElementChild.textContent = text;
  $('sending').lastElementChild.style.setProperty('--v', `${Math.round(part * 100)}%`);
  drawSending();
}
// Tries a little longer than a tap would: phones lose the connection for a moment all the time.
async function surely(c, args) {
  const a = sendingNow || on;
  for (let i = 0; i < 5; i++) {
    if (a.state) {
      seq = Math.max(seq + 1, Date.now());
      if (await a.link.send({ t: 'cmd', session: a.state.session, seq, c, ...args })) return true;
    }
    await new Promise((r) => setTimeout(r, 1000 + i * 1000));
  }
  return false;
}
async function sendFile(file, label) {
  const id = hex(crypto.getRandomValues(new Uint8Array(8)));
  const answer = new Promise((resolve) => answers.set(id, resolve));
  const lost = { ok: false, why: 'The computer didn’t answer.' };
  let refused = null;
  answer.then((a) => (refused = a));
  try {
    if (!(await surely('file-start', { id, name: file.name || 'Photo.jpg', size: file.size }))) return lost;
    for (let n = 0; n * PART < file.size && !refused; n++) {
      progress(label, (n * PART) / file.size);
      const data = toB64(await file.slice(n * PART, (n + 1) * PART).arrayBuffer());
      if (!(await surely('file-part', { id, n, data }))) return lost;
    }
    if (!refused && !(await surely('file-end', { id }))) return lost;
    progress(label, 1);
    return await Promise.race([answer, new Promise((r) => setTimeout(() => r(lost), 15000))]);
  } finally {
    answers.delete(id);
  }
}
$('share-files').addEventListener('click', () => $('files').click());
$('files').addEventListener('change', async () => {
  const list = [...$('files').files];
  $('files').value = '';
  if (!list.length || sendingNow) return;
  sendingNow = on;
  $('share-files').disabled = true;
  let sent = 0;
  let why = '';
  for (const [i, file] of list.entries()) {
    const r = await sendFile(file, list.length > 1 ? `Sending ${i + 1} of ${list.length}` : `Sending ${file.name}`).catch(() => ({ ok: false, why: 'That file couldn’t be read.' }));
    if (r.ok) sent++;
    else why = r.why;
  }
  progress('');
  sendingNow = null;
  $('share-files').disabled = false;
  toast(why ? (list.length > 1 ? `Sent ${sent} of ${list.length}. ${why}` : why) : sent === 1 ? 'Saved in Downloads on the computer.' : `${sent} files saved in Downloads on the computer.`);
});
// what's typed in the box, or else what the phone has copied
$('share-text').addEventListener('click', async () => {
  let text = $('link').value.trim();
  if (!text) text = await navigator.clipboard.readText().catch(() => '');
  if (!text) return toast('Type or paste the text in the box first.');
  cmd('copy', { text: text.slice(0, 100000) });
  $('link').value = '';
});

// ---- power

const pick = (name) => document.querySelector(`input[name=${name}]:checked`).value;
function drawPower() {
  const action = pick('action');
  const when = pick('when');
  const verb = { shutdown: 'Shut down', sleep: 'Sleep', restart: 'Restart', lock: 'Lock' }[action];
  $('power-go').textContent = when === '0' ? `${verb} now` : when === 'media' ? `${verb} when this ends` : when === 'at' ? `${verb} at ${$('at').value || '…'}` : `${verb} in ${{ 15: '15 minutes', 30: '30 minutes', 60: '1 hour', 120: '2 hours' }[when]}`;
  $('power-go').disabled = when === 'at' && !$('at').value;
  $('power-note').textContent = action === 'lock' ? '' : `A ${action === 'sleep' ? '15' : '60'}-second countdown shows on the computer first. ${action === 'shutdown' ? 'You can’t turn it back on from here.' : ''}`;
}
$('open-power').addEventListener('click', () => {
  $('power-title').textContent = `Turn off ${on.state.name || 'the computer'}`; // (the other remote may be another computer's)
  $('when-media').hidden = !(on.state.media && on.state.media.duration);
  if ($('when-media').hidden && pick('when') === 'media') document.querySelector('input[name=when][value="0"]').checked = true;
  drawPower();
  $('power').showModal();
});
$('power').addEventListener('input', drawPower);
$('at').addEventListener('focus', () => {
  $('when-at').checked = true;
  drawPower();
});
$('power').addEventListener('click', (e) => e.target === $('power') && $('power').close('close'));
$('power').addEventListener('close', () => {
  if ($('power').returnValue !== 'go') return;
  $('power').returnValue = '';
  const when = pick('when');
  const args = { action: pick('action') };
  if (when === 'media') args.media = true;
  else if (when === 'at') {
    const [h, m] = $('at').value.split(':').map(Number);
    const at = new Date();
    at.setHours(h, m, 0, 0);
    if (at <= new Date()) at.setDate(at.getDate() + 1);
    args.minutes = (at - new Date()) / 60000;
  } else args.minutes = Number(when);
  cmd('power', args);
});
$('timer').addEventListener('click', () => {
  const a = ending();
  if (a) cmd('power-cancel', {}, a);
});

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) for (const a of paired()) if (a.link) a.link.wake();
});

// ---- start

const hash = new URLSearchParams(location.hash.slice(1));
const good = (key) => /^[\w-]{43}$/.test(key || '');
let broken = false;
for (const a of Object.values(APPS)) {
  const key = [hash.get(a.short), kept(a.slot)].find(good);
  if (key) remember(a, key);
  else broken ||= hash.has(a.short);
}
if (hash.has('p')) {
  history.replaceState(null, '', location.pathname); // works once: keep it out of the history
  const a = hash.get('a') === 'player' ? APPS.player : APPS.browser;
  if (good(hash.get('p'))) pair(fromB64(hash.get('p')), a);
  else say('This link doesn’t work', `Show a new QR code in ${a.where}.`);
} else if (paired().length) run(paired().find((a) => a.id === kept('app')) || paired()[0]);
else if (broken) say('This link doesn’t work', `Show a new QR code in ${APPS.browser.where}.`);
else say('Connect your computer', 'In Operecs on your computer, open Settings → Phone remote, show the QR code and scan it with your camera.');
