'use strict';

// A line to the server that stays open (server-sent events): what happens there arrives as it happens.
// It connects again by itself, later and later, for as long as it isn't closed.

const { net } = require('electron');

const QUIET = 50000; // ms without a sign of life (the server sends one every 20 s): connect again
const LONGEST = 60000; // between two tries

// up(): connected; down(status): not any more (status: the server's refusal, 0 without one);
// event(type, data): something arrived. → { close(), again() }
function stream(url, token, { up = () => {}, down = () => {}, event }) {
  let abort = null;
  let closed = false;
  let wake = null;
  let wait = 1000;
  const heard = (block) => {
    const type = /^event: (.*)$/m.exec(block);
    const data = /^data: (.*)$/m.exec(block);
    if (!type || !data) return;
    try {
      event(type[1], data[1]);
    } catch (err) {
      console.error('stream:', err);
    }
  };
  (async () => {
    while (!closed) {
      abort = new AbortController();
      let status = 0;
      let quiet = null;
      const alive = () => {
        clearTimeout(quiet);
        quiet = setTimeout(() => abort.abort(), QUIET);
      };
      try {
        alive();
        const res = await net.fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: abort.signal, cache: 'no-store', credentials: 'omit' });
        if (!res.ok) {
          status = res.status;
          throw new Error(`server answered ${status}`);
        }
        wait = 1000;
        up();
        const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
        let text = '';
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          alive();
          text += value;
          if (text.length > 2e6) throw new Error('message too large');
          for (let end; (end = text.indexOf('\n\n')) !== -1; text = text.slice(end + 2)) heard(text.slice(0, end));
        }
      } catch {
        // offline, the server restarted, or the line went quiet
      }
      clearTimeout(quiet);
      if (closed) return;
      down(status);
      await new Promise((r) => {
        wake = r;
        setTimeout(r, wait);
      });
      wait = Math.min(wait * 2, LONGEST);
    }
  })();
  return {
    close() { closed = true; if (abort) abort.abort(); if (wake) wake(); },
    again() { wait = 1000; if (wake) wake(); }, // now, not later (the network is back)
  };
}

module.exports = { stream };
