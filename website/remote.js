'use strict';

// Phone side of the remote (the computer's side is lib/remote.js, which explains the protocol).
// Everything is encrypted here before it leaves; the server only passes it on.
//   #p=<one-time secret>  from the QR code: make a key, ask the computer to accept this phone
//   #k=<this phone's key> afterwards, kept in the address too, so "Add to Home Screen" keeps working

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

function say(title, text, again = false) {
  $('app').hidden = true;
  $('pair').hidden = false;
  $('pair-title').textContent = title;
  $('pair-text').textContent = text;
  $('pair-again').hidden = !again;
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

async function pair(secret) {
  say('Connecting…', 'Keep the code open on your computer.');
  const key = crypto.getRandomValues(new Uint8Array(32));
  let asked = false;
  let answered = false;
  const link = new Link(
    (msg) => {
      if (msg.t !== 'paired' || answered) return;
      answered = true;
      link.close();
      if (!msg.ok) return say('Not allowed', 'The computer said no. Show a new QR code there to try again.');
      history.replaceState(null, '', `#k=${toUrl(key)}`);
      remember(toUrl(key));
      run(key);
    },
    async () => {
      if (link.pc && !asked) {
        asked = true;
        say('Choose Allow on your computer', 'It’s asking whether this phone may control it.');
        link.send({ t: 'pair', key: toB64(key), name: phoneName() });
      }
    },
  );
  await link.start(secret);
  setTimeout(() => {
    if (!asked && !answered) say('That code has expired', 'Show a new one in Operecs: Settings → Phone remote → Show QR code.', true);
  }, 12000);
}

function remember(key) {
  try {
    localStorage.setItem('key', key);
  } catch {
    // private mode: the address still has it
  }
}

// ---- the remote

let link = null;
let state = null;
let got = 0; // when the state came, by this phone's clock
let seq = 0;
const icons = {};
let held = ''; // slider being dragged

const cmd = (c, args = {}) => {
  if (!state) return;
  seq = Math.max(seq + 1, Date.now());
  link.send({ t: 'cmd', session: state.session, seq, c, ...args }).then((n) => {
    if (!n) toast('The computer didn’t answer.');
  });
};

// Sent without a toast when one is lost: the touchpad sends many small ones.
const quiet = (c, args = {}) => {
  if (!state) return;
  seq = Math.max(seq + 1, Date.now());
  link.send({ t: 'cmd', session: state.session, seq, c, ...args });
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
  $('reach').hidden = !(state && state.pointer);
  const v = state && state.computer;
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
const reach = () => (whole && state && state.pointer ? { whole: true } : {});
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

async function run(key) {
  $('pair').hidden = true;
  $('app').hidden = false;
  link = new Link((msg) => {
    if (msg.t === 'state') {
      state = msg;
      got = Date.now();
      draw();
    } else if (msg.t === 'art') {
      for (const id of ['art', 'glow']) {
        const ok = /^data:image\//.test(msg.image);
        $(id).hidden = !ok;
        if (ok) $(id).src = msg.image;
      }
      $('idle').hidden = !!msg.image;
    } else if (msg.t === 'icons') {
      Object.assign(icons, msg.icons);
      tabsKey = '';
      if (state) drawTabs();
    } else if (msg.t === 'file') {
      const done = answers.get(msg.id);
      if (done) done(msg);
    } else if (msg.t === 'note') toast(String(msg.text));
  }, draw);
  await link.start(key);
  draw();
  setInterval(clock, 500);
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
  const m = state.media;
  return Math.min(m.duration || Infinity, m.position + (m.playing ? ((Date.now() - got) / 1000) * m.rate : 0));
};

function draw() {
  drawComputerVolume();
  const live = !!(link.online && link.pc && state);
  $('app').classList.toggle('live', live);
  $('state').textContent = live ? 'Connected' : !link.online ? 'Connecting…' : link.pc ? 'Connecting…' : 'Computer is off, asleep or Operecs is closed';
  $('pc').textContent = state ? state.name : 'Your computer';
  $('open-power').hidden = !live || !state.power.on;
  $('share').hidden = !live || !state.files;
  if (!state) return;
  const m = state.media;
  $('player').classList.toggle('quiet', !m);
  if (!m) {
    $('art').hidden = $('glow').hidden = true;
    $('idle').hidden = false;
    $('idle').textContent = 'Nothing is playing';
  } else {
    $('idle').textContent = m.artist;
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
  drawTabs();
  clock();
}

function clock() {
  if (!state) return;
  if (state.media && state.media.duration && held !== 'seek') {
    slide($('seek'), (position() / state.media.duration) * 1000);
    $('pos').textContent = time(position());
  }
  const t = state.power.timer;
  $('timer').hidden = !t;
  if (t) {
    const what = { shutdown: 'Shuts down', restart: 'Restarts', sleep: 'Sleeps', lock: 'Locks' }[t.action];
    $('timer-text').textContent = t.media && !t.now ? `${what} when “${t.media}” ends` : `${what} in ${time((t.left - (Date.now() - got)) / 1000)}`;
  }
}

let tabsKey = '';
function drawTabs() {
  const key = JSON.stringify(state.tabs);
  if (key === tabsKey) return; // don't rebuild under the finger
  tabsKey = key;
  $('count').textContent = state.tabs.length;
  $('tabs').replaceChildren(
    ...state.tabs.map((t) => {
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
        icon.textContent = (t.title[0] || '?').toUpperCase();
      }
      const words = document.createElement('div');
      const b = document.createElement('b');
      b.textContent = t.title;
      const small = document.createElement('small');
      small.textContent = [t.media === 'playing' ? 'Playing' : '', t.muted ? 'Muted' : '', t.site].filter(Boolean).join(' · ') || 'Operecs';
      words.append(b, small);
      go.append(icon, words);
      go.addEventListener('click', () => cmd('select', { tab: t.id }));
      const x = document.createElement('button');
      x.className = 'x';
      x.setAttribute('aria-label', `Close ${t.title}`);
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
    if (c === 'toggle' && state && state.media) {
      state.media.position = position();
      got = Date.now();
      state.media.playing = !state.media.playing; // answer the finger now; the computer confirms
      draw();
    }
    cmd(c, b.dataset.by ? { by: Number(b.dataset.by) } : {});
  });
}
$('seek').addEventListener('input', () => {
  held = 'seek';
  slide($('seek'), $('seek').value);
  $('pos').textContent = time(($('seek').value / 1000) * state.media.duration);
});
$('seek').addEventListener('change', () => {
  held = '';
  state.media.position = ($('seek').value / 1000) * state.media.duration;
  got = Date.now();
  cmd('seek', { to: state.media.position });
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
let sendingNow = false;
function progress(text, part = 0) {
  $('sending').hidden = !text;
  $('sending').firstElementChild.textContent = text;
  $('sending').lastElementChild.style.setProperty('--v', `${Math.round(part * 100)}%`);
}
// Tries a little longer than a tap would: phones lose the connection for a moment all the time.
async function surely(c, args) {
  for (let i = 0; i < 5; i++) {
    if (state) {
      seq = Math.max(seq + 1, Date.now());
      if (await link.send({ t: 'cmd', session: state.session, seq, c, ...args })) return true;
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
  sendingNow = true;
  $('share-files').disabled = true;
  let sent = 0;
  let why = '';
  for (const [i, file] of list.entries()) {
    const r = await sendFile(file, list.length > 1 ? `Sending ${i + 1} of ${list.length}` : `Sending ${file.name}`).catch(() => ({ ok: false, why: 'That file couldn’t be read.' }));
    if (r.ok) sent++;
    else why = r.why;
  }
  progress('');
  sendingNow = false;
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
  $('when-media').hidden = !(state.media && state.media.duration);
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
$('timer').addEventListener('click', () => cmd('power-cancel'));

document.addEventListener('visibilitychange', () => {
  if (!document.hidden && link) link.wake();
});

// ---- start

const hash = new URLSearchParams(location.hash.slice(1));
let saved = hash.get('k');
try {
  saved = saved || localStorage.getItem('key');
} catch {
  // no storage
}
try {
  if (hash.get('p')) {
    const secret = fromB64(hash.get('p'));
    history.replaceState(null, '', location.pathname); // works once: keep it out of the history
    pair(secret);
  } else if (saved) {
    remember(saved);
    history.replaceState(null, '', `#k=${saved}`);
    run(fromB64(saved));
  } else say('Connect your computer', 'In Operecs on your computer, open Settings → Phone remote, show the QR code and scan it with your camera.');
} catch {
  say('This link doesn’t work', 'Show a new QR code in Operecs: Settings → Phone remote.');
}
