'use strict';

// Plays tabs whose volume was changed (lib/volume.js says which): the tab's own sound is silenced
// while it's captured here, and comes out again louder or quieter. Above 100% a limiter keeps the
// loudest moments from distorting.

const operecsVolume = (() => {
  const playing = new Map(); // the tab's page id → { context, gain, tracks }

  function level(id, percent) {
    const p = playing.get(id);
    if (p) p.gain.gain.setTargetAtTime(percent / 100, p.context.currentTime, 0.03); // (a jump would click)
  }

  async function start(id, percent) {
    stop(id);
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: { width: 16, height: 16, frameRate: 1 }, // (sound alone can't be asked for)
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 },
    });
    for (const t of stream.getVideoTracks()) t.stop();
    const track = stream.getAudioTracks()[0];
    if (!track) throw new Error('no sound to change');
    const context = new AudioContext({ latencyHint: 'interactive' });
    const gain = context.createGain();
    gain.gain.value = 1;
    const limiter = new DynamicsCompressorNode(context, { threshold: -2, knee: 0, ratio: 20, attack: 0.002, release: 0.15 });
    context.createMediaStreamSource(new MediaStream([track])).connect(gain).connect(limiter).connect(context.destination);
    playing.set(id, { context, gain, track });
    track.addEventListener('ended', () => {
      if (playing.get(id)?.track !== track) return;
      stop(id);
      window.browserAPI.volumeEnded(id);
    });
    await context.resume();
    level(id, percent);
  }

  function stop(id) {
    const p = playing.get(id);
    if (!p) return;
    playing.delete(id);
    p.track.stop();
    p.context.close();
  }

  return { level, playing, start, stop };
})();
