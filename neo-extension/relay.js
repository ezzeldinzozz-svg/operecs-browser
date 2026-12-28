'use strict';

// Runs in BrowserOS neo, which macOS lets start Apple's password helper. It carries messages between that
// helper and Operecs (lib/neolink.js) and nothing else: names and passwords pass through encrypted, with a
// key that only Operecs and the helper have, so neither this extension nor anything else in neo can read them.
// pair.json (written by Operecs) holds the port and the key both sides prove to each other before a word is said.

const HELPER = 'com.apple.passwordmanager';
const PASSED_ON = new Set([2, 4, 5, 14]); // pairing, names for a site, one password, what the helper can do
const TRY_AGAIN = 5000;

let socket = null;
let helper = null;

const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function prove(key, words) {
  const raw = Uint8Array.from(key.match(/../g), (x) => parseInt(x, 16));
  const k = await crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(words)));
}

function letGo() {
  if (helper) helper.disconnect();
  helper = null;
}

function reach(say) {
  letGo();
  const port = chrome.runtime.connectNative(HELPER);
  helper = port;
  port.onMessage.addListener((m) => helper === port && say({ t: 'got', m }));
  port.onDisconnect.addListener(() => {
    const why = chrome.runtime.lastError?.message || '';
    if (helper !== port) return;
    helper = null;
    say({ t: 'down', why });
  });
  say({ t: 'up' });
}

async function connect() {
  if (socket) return;
  let ws = null;
  try {
    const { port, key } = await (await fetch(chrome.runtime.getURL('pair.json'))).json();
    if (socket) return; // (another call was quicker)
    ws = socket = new WebSocket(`ws://127.0.0.1:${port}/neo`);
    const mine = hex(crypto.getRandomValues(new Uint8Array(32)));
    const say = (o) => ws.readyState === 1 && ws.send(JSON.stringify(o));
    let known = false;
    ws.onopen = () => say({ t: 'hello', n: mine });
    ws.onmessage = async ({ data }) => {
      const d = JSON.parse(data);
      if (!known) {
        // whoever sits on that port has to have the key
        if (d.t !== 'hello' || d.proof !== (await prove(key, `operecs:${mine}:${d.n}`))) return ws.close();
        known = true;
        say({ t: 'proof', proof: await prove(key, `neo:${mine}:${d.n}`) });
        return;
      }
      if (d.t === 'reach') reach(say);
      else if (d.t === 'send' && helper && PASSED_ON.has(d.m?.cmd)) helper.postMessage(d.m);
      // (anything else, such as the regular 'ping', only keeps this worker awake)
    };
    ws.onclose = () => {
      if (socket !== ws) return;
      socket = null;
      letGo(); // the helper runs only while Operecs does
      setTimeout(connect, TRY_AGAIN);
    };
  } catch {
    if (socket === ws) socket = null;
  }
}

chrome.alarms.create('connect', { periodInMinutes: 0.5 }); // wakes this worker when Operecs wasn't there
chrome.alarms.onAlarm.addListener(connect);
chrome.runtime.onStartup.addListener(connect);
chrome.runtime.onInstalled.addListener(connect);
connect();
