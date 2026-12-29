'use strict';

// The toolbar's side of call mode (lib/calls.js) and safe sharing (lib/sharing.js): your voice, the
// clock, mute and camera while a page has the microphone; what is being shared, and whether the rest is
// hidden, while it sees your screen. Names of hidden tabs and bookmarks are drawn as blocks (veil()).

const calling = (() => {
  const $ = (id) => document.getElementById(id);
  const box = $('call');
  const icon = (name) => callKit.icons[name];
  const button = (id, name, title) => {
    const b = document.createElement('button');
    b.id = id;
    b.innerHTML = icon(name);
    b.title = b.ariaLabel = title;
    return b;
  };
  let call = null;
  let share = null;
  let ticking = null;

  // ---- the call

  const go = document.createElement('button');
  go.id = 'call-go';
  const meter = document.createElement('canvas');
  const time = document.createElement('span');
  go.append(meter, time);
  const mic = button('call-mic', 'mic', 'Mute');
  const cam = button('call-cam', 'cam', 'Turn the camera off');
  $('call-part').append(go, mic, cam);
  const voice = callKit.voice(meter, { cols: 9, rows: 5, size: 2.4, gap: 0.8, both: true });
  const keep = (e) => e.preventDefault(); // (the page keeps the keyboard)
  for (const b of [go, mic, cam]) b.addEventListener('mousedown', keep);
  go.addEventListener('click', () => api.callAct('show'));
  mic.addEventListener('click', () => api.callAct('mute'));
  cam.addEventListener('click', () => api.callAct('camera'));
  $('call-part').addEventListener('contextmenu', (e) => { e.preventDefault(); api.callMenu(); });

  const tick = () => { if (call) time.textContent = callKit.clock(call.since); };
  function tell(next) {
    const fresh = !!next && !call;
    call = next;
    $('call-part').hidden = !call;
    clearInterval(ticking);
    place();
    if (!call) return;
    ticking = setInterval(tick, 1000);
    tick();
    const muted = call.muted || call.siteMuted;
    box.classList.toggle('muted', muted);
    box.classList.toggle('talking', call.talking);
    mic.classList.toggle('off', muted);
    const stuck = call.siteMuted && !call.canMic && !call.muted; // muted on a page whose button we can't press
    mic.setAttribute('aria-pressed', String(muted));
    const key = call.key ? ` (${keyName(call.key)}, from any app)` : '';
    mic.title = mic.ariaLabel = call.talking ? `You’re muted${key}` : stuck ? 'You’re muted on the page itself: unmute there' : muted ? `Unmute${key}` : `Mute${key}`;
    cam.hidden = !call.camera;
    cam.classList.toggle('off', call.camOff || call.siteCamOff);
    cam.title = cam.ariaLabel = call.siteCamOff && !call.canCam && !call.camOff ? 'The camera is off on the page itself' : call.camOff || call.siteCamOff ? 'Turn the camera on' : 'Turn the camera off';
    go.title = go.ariaLabel = `Call: ${call.title || call.site}`;
    voice.set(muted, call.talking);
    if (fresh && !calm.matches) box.animate([{ opacity: 0, transform: 'scale(0.86)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: SPRING });
  }
  api.onCall(tell);
  api.onCallLevel((v) => call && voice.feed(v));
  api.callNow().then(tell).catch(() => {});
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => voice.draw());

  // "Ctrl+Alt+M" as it's written on the Mac's keys
  const SIGNS = { ctrl: '⌃', control: '⌃', alt: '⌥', option: '⌥', shift: '⇧', cmd: '⌘', command: '⌘', cmdorctrl: '⌘', commandorcontrol: '⌘' };
  const keyName = (acc) => api.keys(acc.split('+').map((p) => SIGNS[p.toLowerCase()] || p).join(''));

  // ---- the screen

  const what = document.createElement('span');
  what.id = 'share-what';
  const eye = button('share-eye', 'eye', '');
  const stop = document.createElement('button');
  stop.id = 'share-stop';
  stop.textContent = 'Stop';
  stop.title = stop.ariaLabel = 'Stop sharing';
  $('share-part').innerHTML = icon('screen');
  $('share-part').append(what, eye, stop);
  for (const b of [eye, stop]) b.addEventListener('mousedown', keep);
  eye.addEventListener('click', () => api.toggleVeil());
  stop.addEventListener('click', () => api.stopSharing());

  function place() {
    box.hidden = !call && !share;
    box.classList.toggle('both', !!call && !!share);
  }
  function sharing(next) {
    const was = share;
    share = next;
    $('share-part').hidden = !share;
    const veiled = !!share && share.veiled;
    if (veiled !== document.body.classList.contains('veiled')) {
      document.body.classList.toggle('veiled', veiled);
      if (!calm.matches) curtain(veiled);
    }
    if (!!was !== !!share) place();
    if (!share) return;
    what.textContent = share.kind === 'tab' ? 'Sharing a tab' : share.kind === 'window' ? 'Sharing a window' : 'Sharing your screen';
    $('share-part').title = `${share.site} sees ${share.kind === 'screen' ? 'your whole screen' : `“${share.name}”`}`;
    eye.hidden = !share.can;
    eye.classList.toggle('off', veiled);
    eye.title = eye.ariaLabel = veiled ? 'Your other tabs, bookmarks and notifications are hidden. Click to show them' : 'Hide your other tabs, bookmarks and notifications';
  }
  // A line of light runs over the bars, and the names turn to blocks behind it
  function curtain(on) {
    const line = $('veil-line');
    line.hidden = false;
    const wide = innerWidth;
    line.animate(on ? [{ transform: 'translateX(-140px)' }, { transform: `translateX(${wide}px)` }] : [{ transform: `translateX(${wide}px)` }, { transform: 'translateX(-140px)' }], { duration: 640, easing: 'cubic-bezier(.45,.05,.35,1)' }).finished.then(() => { line.hidden = true; }, () => {});
  }
  // A name as blocks; each appears when the line gets to it
  function veil(n, seed = 0) {
    const span = el('span', 'veil');
    span.setAttribute('aria-hidden', 'true');
    for (let i = 0; i < n; i++) {
      const b = el('i');
      b.style.setProperty('--w', String(7 + ((seed * 13 + i * 29) % 4) * 4));
      b.style.setProperty('--i', String(i));
      span.append(b);
    }
    return span;
  }

  return { sharing, veil, get here() { return call; } };
})();
