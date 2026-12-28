'use strict';

// Puts the page tools (page-tools/, bundled into gen/page-tools.js) into a page and starts one. They
// arrive with their first use there, in the isolated world capture-preload.js runs in: pages can't
// see them, and pages that need none are not slowed down by them.

const fs = require('fs');
const path = require('path');
const { isWeb } = require('./urls');
const M = require('./context');

const WORLD = 999; // Electron's world for preload scripts
const FILE = path.join(__dirname, '..', 'gen', 'page-tools.js');
let code = null;

const inWorld = (wc, js) => wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code: js }]);
async function bring(wc) {
  if (wc.isDestroyed() || !isWeb(wc.getURL())) return false;
  if (!(await inWorld(wc, '!!globalThis.operecsTools || !globalThis.operecsPage'))) {
    code ||= await fs.promises.readFile(FILE, 'utf8');
    await inWorld(wc, `${code}\n;0`);
  }
  return !wc.isDestroyed();
}
async function start(wc, name, options = {}) {
  if (!(await bring(wc))) return false;
  wc.send('tools:start', name, options);
  return true;
}
// One question to a tool, and its answer (never comes if the page leaves meanwhile: the caller watches for that)
async function ask(wc, name, options = {}) {
  if (!(await bring(wc))) throw new Error('not a web page');
  return inWorld(wc, `operecsTools.ask(${JSON.stringify(name)}, ${JSON.stringify(options)})`);
}
// The same in one frame of the page: a player is often a page of its own inside another. The browser's
// isolated world is only in the page itself, so there the tool runs in the frame's own. hear: what it may
// ask for, by channel: (frame, ...args) => answer. A frame can only ask while a tool is there, and gets
// nothing that isn't about its own tab.
const BRIDGE = `(() => {
  const K = Symbol.for('operecs.tools');
  if (window[K]) return false;
  const [out, waiting] = [[], new Map()];
  let [wake, n] = [null, 0];
  const plain = (v) => (v instanceof Uint8Array ? { bytes: v.toBase64() } : v); // (bytes don't come through as they are)
  const push = (m) => { m[2] = m[2].map(plain); out.push(m); if (wake) { wake(out.splice(0)); wake = null; } };
  Object.defineProperty(window, K, { value: {
    next: () => new Promise((r) => (out.length ? r(out.splice(0)) : (wake = r))),
    answer: (id, v) => { const r = waiting.get(id); waiting.delete(id); if (r) r(v); },
  } });
  window.operecsPage = { selectorFor: () => null, ipc: { on() {}, send: (c, ...a) => push([0, c, a]), invoke: (c, ...a) => new Promise((r) => { waiting.set(++n, r); push([n, c, a]); }) } };
  return true;
})()`;
async function startIn(wc, frame, name, options = {}, hear = {}) {
  if (frame === wc.mainFrame) return start(wc, name, options);
  if (frame.isDestroyed() || !isWeb(frame.url)) return false;
  code ||= await fs.promises.readFile(FILE, 'utf8');
  if (await frame.executeJavaScript(BRIDGE)) {
    await frame.executeJavaScript(`(() => {${code}\n})()`);
    listen(frame, hear).catch(() => {}); // until the frame is gone
  }
  return frame.executeJavaScript(`operecsTools.start(${JSON.stringify(name)}, ${JSON.stringify(options)})`, true);
}
const back = (v) => (v && typeof v.bytes === 'string' ? new Uint8Array(Buffer.from(v.bytes, 'base64')) : v);
async function listen(frame, hear) {
  while (!frame.isDestroyed()) {
    for (const [id, channel, args] of await frame.executeJavaScript("window[Symbol.for('operecs.tools')].next()")) {
      const answer = Object.hasOwn(hear, channel) && Array.isArray(args) ? await Promise.resolve(hear[channel](frame, ...args.map(back))).catch(() => null) : null;
      if (id) await frame.executeJavaScript(`window[Symbol.for('operecs.tools')].answer(${Number(id)}, ${JSON.stringify(answer ?? null)})`);
    }
  }
}
const stop = (wc, name) => !wc.isDestroyed() && wc.send('tools:stop', name);

// For lib/ipc.js: a message from a tool, sent by the tab's own page (never a frame inside it)
function fromPage(e) {
  if (!e.senderFrame || e.senderFrame !== e.sender.mainFrame || !isWeb(e.senderFrame.url)) return null;
  return M.tabOfWc(e.sender);
}

module.exports = { ask, fromPage, start, startIn, stop };
