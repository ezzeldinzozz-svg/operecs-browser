'use strict';

// The recording itself (lib/recorder.js starts it): the tab's picture and sound, the microphone
// mixed in, cut to an area if one was chosen, sent to disk in one-second pieces.

const operecsRecorder = (() => {
  const button = document.getElementById('record');
  const TYPES = ['video/mp4;codecs=avc1.640033,mp4a.40.2', 'video/mp4;codecs=avc1.4d0033,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm'];
  let now = null;

  const clock = () => {
    const s = Math.floor((Date.now() - now.since) / 1000);
    button.lastElementChild.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  // Cuts every picture down to the area. The numbers must be even for the video's color format.
  function cut(track, { rect, width }) {
    const reader = new MediaStreamTrackProcessor({ track });
    const writer = new MediaStreamTrackGenerator({ kind: 'video' });
    const even = (n) => Math.max(0, Math.floor(n / 2) * 2);
    reader.readable.pipeThrough(new TransformStream({
      transform(frame, out) {
        const scale = frame.visibleRect.width / width; // the picture's pixels for one point of the page
        const x = Math.min(even(rect.x * scale), frame.visibleRect.width - 2);
        const y = Math.min(even(rect.y * scale), frame.visibleRect.height - 2);
        const w = Math.max(2, even(Math.min(rect.width * scale, frame.visibleRect.width - x)));
        const h = Math.max(2, even(Math.min(rect.height * scale, frame.visibleRect.height - y)));
        const part = new VideoFrame(frame, { visibleRect: { x: frame.visibleRect.x + x, y: frame.visibleRect.y + y, width: w, height: h }, displayWidth: w, displayHeight: h });
        frame.close();
        out.enqueue(part);
      },
    })).pipeTo(writer.writable).catch(() => {});
    return writer;
  }

  async function start(opts) {
    if (now) return '';
    const tab = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30, max: 60 } }, audio: true });
    const all = [...tab.getTracks()];
    const source = tab.getVideoTracks()[0];
    const video = opts.rect ? cut(source, opts) : source;
    let sound = tab.getAudioTracks()[0] || null;
    let mixer = null;
    if (opts.voice) {
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }).catch(() => null);
      if (mic) {
        all.push(...mic.getTracks());
        mixer = new AudioContext();
        const mixed = mixer.createMediaStreamDestination();
        for (const s of [sound && new MediaStream([sound]), mic]) if (s) mixer.createMediaStreamSource(s).connect(mixed);
        sound = mixed.stream.getAudioTracks()[0];
      }
    }
    const type = TYPES.find((t) => MediaRecorder.isTypeSupported(t));
    const recorder = new MediaRecorder(new MediaStream([video, sound].filter(Boolean)), { mimeType: type, videoBitsPerSecond: 8_000_000, videoKeyFrameIntervalDuration: 2000 }); // MP4 only hands out what's complete up to a keyframe
    let queue = Promise.resolve(); // pieces go out in order
    recorder.ondataavailable = ({ data }) => {
      if (data.size) queue = queue.then(async () => window.browserAPI.recordChunk(new Uint8Array(await data.arrayBuffer())));
    };
    recorder.onstop = async () => {
      clearInterval(now.timer);
      now = null;
      for (const t of all) t.stop();
      if (mixer) mixer.close();
      button.hidden = true;
      await queue;
      await window.browserAPI.recordDone(recorder.mimeType || type);
    };
    source.addEventListener('ended', stop); // the tab was closed
    now = { recorder, since: Date.now(), timer: setInterval(clock, 500) };
    button.title = opts.noVoice ? 'Recording without your voice (the microphone isn’t allowed). Click to stop.' : 'Stop recording';
    button.hidden = false;
    clock();
    recorder.start(1000);
    return type;
  }
  function stop() {
    if (now && now.recorder.state !== 'inactive') now.recorder.stop();
  }
  button.addEventListener('click', stop);
  window.browserAPI.onRecordStop(stop);
  return { start, stop };
})();
