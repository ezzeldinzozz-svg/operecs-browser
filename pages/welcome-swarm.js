'use strict';

// A see-through window over the browser that lets every click pass (lib/welcome.js opens it):
// the pop-ups around the welcome window, which tells it how it goes over a BroadcastChannel
// ({ at, hush, into }), or with #fly the dot that lands in the logo of the new tab.

const clamp = (v) => Math.min(1, Math.max(0, v));
const smooth = (t) => t * t * (3 - 2 * t);

// [html, x, y] in pixels from the welcome window's corner (it's 860 × 560): around it, and over its
// edges, but clear of its close button and of what's written in it
const JUNK = [
  ['<div><b>🍪 We value your privacy</b><small>So do our many, many partners.</small><u>Accept all</u><u>Manage</u><em>✕</em></div>', -60, 486],
  ['<div class="prize"><b>🎉 YOU ARE TODAY’S WINNER!</b><u>CLAIM PRIZE</u></div>', 858, 34],
  ['<div class="sale"><b>−70%</b>ENDS TONIGHT</div>', -48, 172],
  ['<div class="video"><span>▶</span><small>Ad · Your video starts in 30</small><em>✕</em></div>', 926, 440],
  ['<div class="js">tracker.js</div>', 205, -14],
  ['<div><b>Allow notifications?</b><small>news.example wants to interrupt you</small><u>Allow</u><u>Later</u></div>', 596, -48],
  ['<div class="chat">Hi there! 👋 Can I help you?</div>', 940, 262],
  ['<div class="timer"><b>00:09:59</b>Your cart is expiring</div>', -96, 318],
  ['<div class="green"><b>Wait! Don’t go!</b><small>Join our newsletter for 5% off</small></div>', 338, -78],
  ['<div class="js">pixel.gif</div>', 796, 158],
  ['<div class="pink"><b>🔥 Only 2 left!</b></div>', 152, 574],
  ['<div class="cyan"><b>It’s better in the app</b><u>Open app</u></div>', 652, 600],
  ['<div class="js">fingerprint.js</div>', 52, 408],
  ['<div><b>Please turn off your ad blocker</b><small>Pretty please.</small></div>', 318, 636],
  ['<div class="js">analytics.js</div>', 804, 330],
  ['<div class="pink"><b>★★★★★ Rate us!</b></div>', 1010, 146],
  ['<div class="green"><b>1 new message (3)</b></div>', 48, -62],
  ['<div class="js">retarget.js</div>', -190, 408],
  ['<div class="timer"><b>SKIP AD ▸</b>in 5 seconds</div>', 478, 584],
  ['<div><b>📍 Share your location?</b><small>So we can follow you better</small><u>Sure</u></div>', 902, 594],
  ['<div class="cyan"><b>Sign up to keep reading</b><small>1 free article left</small></div>', -156, 66],
  ['<div class="sale"><b>FREE*</b>*not free</div>', 772, -92],
  ['<div class="js">heatmap.js</div>', 1064, 344],
];
const CARD_MS = 0.24; // how much of the hold each one takes to go

function swarm() {
  const cards = JUNK.map(([html, x, y], i) => {
    const node = Object.assign(document.createElement('div'), { className: 'jk', innerHTML: html });
    node.style.setProperty('--in', `${0.1 + i * 0.055}s`);
    node.style.setProperty('--fd', `${-i * 0.37}s`);
    document.body.append(node);
    return { node, x, y, from: 0.02 + (i / JUNK.length) * 0.72, turn: i % 2 ? 1 : -1 };
  });
  let last = '';
  const talk = new BroadcastChannel('welcome');
  const place = ({ at, hush, into }) => {
    const key = [at.x, at.y, hush, into.x, into.y].join();
    if (key === last) return;
    last = key;
    for (const c of cards) {
      const e = smooth(clamp((hush - c.from) / CARD_MS));
      const dx = c.x - into.x;
      const dy = c.y - into.y;
      const a = e * 2.1 * c.turn;
      const k = 1 - e;
      c.node.style.visibility = e === 1 ? 'hidden' : '';
      const x = at.x + into.x + (dx * Math.cos(a) - dy * Math.sin(a)) * k;
      const y = at.y + into.y + (dx * Math.sin(a) + dy * Math.cos(a)) * k;
      c.node.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${e * 260 * c.turn}deg) scale(${1 - e * 0.94})`;
    }
  };
  document.body.style.visibility = 'hidden'; // until it's known where the window is
  talk.onmessage = ({ data }) => {
    if (data.hello) return;
    place(data);
    document.body.style.visibility = '';
  };
  talk.postMessage({ hello: true, count: JUNK.length });
}

// from { x, y, size, color } (its middle) to { x, y, width, height, color }: a hop, and it lands
// eslint-disable-next-line no-unused-vars
function fly(from, to) {
  const dot = Object.assign(document.createElement('i'), { id: 'dot' });
  document.body.append(dot);
  const steps = 60;
  const far = Math.hypot(to.x - from.x, to.y - from.y);
  dot.style.width = dot.style.height = `${from.size}px`;
  const run = dot.animate(Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const k = smooth(clamp((t - 0.18) / 0.82)); // it crouches first
    const crouch = t < 0.18 ? Math.sin((t / 0.18) * Math.PI) * 0.16 : 0;
    const w = from.size * (to.width / from.size) ** k * (1 + crouch);
    const h = from.size * (to.height / from.size) ** k * (1 - crouch);
    const x = from.x + (to.x - from.x) * k;
    const y = from.y + (to.y - from.y) * k - Math.sin(Math.PI * k) * Math.min(190, 60 + far * 0.25) + (crouch * from.size) / 2;
    return {
      transform: `translate(${x - from.size / 2}px, ${y - from.size / 2}px) rotate(${k * 360}deg) scale(${w / from.size}, ${h / from.size})`,
      backgroundColor: k < 0.5 ? from.color : to.color,
      borderRadius: `${k * 12}%`,
    };
  }), { duration: 1050, fill: 'both' });
  return run.finished.then(() => true);
}

if (location.hash !== '#fly') swarm();
