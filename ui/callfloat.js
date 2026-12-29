'use strict';

// The floating call (lib/calls.js): a live picture of the call's tab, moved and scaled so that only its
// largest video is seen; without one, your voice in blocks.

const floating = (() => {
  const api = window.browserAPI;
  const $ = (id) => document.getElementById(id);
  const { body } = document;
  const video = $('float-video');
  const voice = callKit.voice($('float-voice'), { cols: 30, rows: 11, size: 5, gap: 2, both: true });
  let call = null;
  let box = null;
  let stream = null;
  let sure = null;

  for (const [id, icon] of [['mic', 'mic'], ['cam', 'cam'], ['go', 'go'], ['leave', 'leave']]) $(`float-${id}`).innerHTML = callKit.icons[icon];
  $('float-leave').append(Object.assign(document.createElement('span'), { textContent: 'Leave?' }));
  const label = (id, text) => { $(id).title = $(id).ariaLabel = text; };
  label('float-go', 'Go to the call');
  label('float-leave', 'Leave the call');

  $('float-mic').addEventListener('click', () => api.callAct('mute'));
  $('float-cam').addEventListener('click', () => api.callAct('camera'));
  $('float-go').addEventListener('click', () => api.callAct('show'));
  $('float-away').addEventListener('click', () => api.callAct('away'));
  $('float-leave').addEventListener('click', () => {
    const b = $('float-leave');
    clearTimeout(sure);
    if (b.classList.contains('sure')) { b.classList.remove('sure'); return void api.callAct('leave'); }
    b.classList.add('sure');
    sure = setTimeout(() => b.classList.remove('sure'), 2600);
  });

  // the part of the page the video is in, filling the window
  function fit() {
    const on = !!(box && stream && video.videoWidth);
    body.classList.toggle('pictured', on);
    if (!on) return;
    const { clientWidth: W, clientHeight: H } = $('float-view');
    const [vw, vh] = [video.videoWidth, video.videoHeight];
    const [w, h] = [box.width * vw, box.height * vh];
    const k = Math.max(W / w, H / h);
    video.style.width = `${vw}px`;
    video.style.height = `${vh}px`;
    video.style.transform = `translate(${(W - w * k) / 2 - box.x * vw * k}px, ${(H - h * k) / 2 - box.y * vh * k}px) scale(${k})`;
  }
  video.addEventListener('resize', fit);
  video.addEventListener('loadeddata', fit);

  async function picture() {
    stop();
    stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 24 }, audio: false });
    video.srcObject = stream;
    const [track] = stream.getVideoTracks();
    track.addEventListener('ended', () => { if (stream && stream.getVideoTracks()[0] === track) stop(); });
    await video.play().catch(() => {});
    fit();
    return [video.videoWidth, video.videoHeight];
  }
  function stop() {
    if (!stream) return;
    for (const t of stream.getTracks()) t.stop();
    stream = null;
    video.srcObject = null;
    fit();
  }

  const tick = () => { $('float-time').textContent = call ? callKit.clock(call.since) : ''; };
  setInterval(tick, 1000);
  api.onCall((next) => {
    call = next;
    if (!call) return stop();
    const muted = call.muted || call.siteMuted;
    body.classList.toggle('muted', muted);
    body.classList.toggle('talking', call.talking);
    $('float-mic').classList.toggle('off', muted);
    $('float-cam').classList.toggle('off', call.camOff || call.siteCamOff);
    $('float-cam').hidden = !call.camera;
    label('float-mic', muted ? 'Unmute' : 'Mute');
    label('float-cam', call.camOff || call.siteCamOff ? 'Turn the camera on' : 'Turn the camera off');
    $('float-name').textContent = call.title || call.site;
    const icon = $('float-icon');
    icon.style.backgroundImage = call.icon ? `url("${call.icon}")` : '';
    icon.classList.toggle('letter', !call.icon);
    icon.textContent = call.icon ? '' : (call.site || '?').charAt(0).toUpperCase();
    $('float-say').textContent = body.classList.contains('hud') ? (call.muted || call.siteMuted ? 'Muted' : 'You can be heard') : 'You’re muted';
    voice.set(muted, call.talking);
    tick();
  });
  api.onCallLevel((v) => voice.feed(v));
  api.onCallBox((next) => { box = next; fit(); });
  api.onCallMode((mode) => {
    if (mode === 'gone') { body.classList.add('gone'); return void setTimeout(() => body.classList.contains('gone') && stop(), 200); }
    body.classList.toggle('hud', mode === 'hud');
    if (call) $('float-say').textContent = mode === 'hud' ? (call.muted || call.siteMuted ? 'Muted' : 'You can be heard') : 'You’re muted';
    requestAnimationFrame(() => body.classList.remove('gone'));
  });
  return { picture, get state() { return { box, live: !!stream, size: [video.videoWidth, video.videoHeight] }; } };
})();
