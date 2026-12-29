'use strict';

// The small moving pictures of the features (Guide, What's new, hints, Settings). Each is a drawing on a
// stage of 320 × 180, made of the parts below, and a script: what moves, and where it is when. They run
// only while they can be seen, and stand still at their best moment with reduced motion.
//
//   SCENES.shelf = [drawing, { '.part': 'at x,y o(pacity) s(cale) r(otation) c(lipped from the right, %) …' }, seconds, still]
//
// A script is written as moments divided by "/": "0 0,0 / 30 / 50 120,8 o0". The first number is when, in
// percent; what isn't given stays as it was.

const NUM = '(-?[\\d.]+)';
let picN = 0;

// ---------------------------------------------------------------- parts

const box = (x, y, w, h, cls = 'card', r = 4) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" class="${cls}"/>`;
const lines = (x, y, ...widths) => widths.map((w, i) => box(x, y + i * 7, w, 3, 'ln', 1.5)).join('');
const head = (x, y, w) => box(x, y, w, 6, 'hd', 2);
const word = (x, y, text, cls = 'tx') => `<text x="${x}" y="${y}" class="${cls}">${text}</text>`;
const g = (cls, inner, at = '') => `<g${at ? ` transform="translate(${at})"` : ''}><g class="${cls}">${inner}</g></g>`; // (outer: its place, inner: what moves)
const win = (x, y, w, h, inner = '', bar = true) => `<g>${box(x, y, w, h, 'win', 7)}${bar ? `<circle cx="${x + 8}" cy="${y + 7}" r="1.6" class="dot"/><circle cx="${x + 13.500}" cy="${y + 7}" r="1.6" class="dot"/><circle cx="${x + 19}" cy="${y + 7}" r="1.6" class="dot"/>${box(x + 28, y + 4, w - 40, 6, 'pill', 3)}<path d="M${x} ${y + 14}h${w}" class="hair"/>` : ''}${inner}</g>`;
const cursor = (at, cls = 'cur') => g(cls, '<path d="M0 0v13.500l3.600-3.300 2.300 5.300 2.300-1-2.300-5.200h4.900z" class="arrow"/>', at);
const cap = (x, y, text, cls = 'cap') => { const w = Math.max(17, text.length * 6 + 8); return `<g class="${cls}">${box(x, y, w, 17, 'key', 4.500)}<text x="${x + w / 2}" y="${y + 11.800}" class="kt">${text}</text></g>`; };
const SKIES = { sea: ['#0f5c7a', '#6fd3cf', '#fff1c9', '#0b3f57', '#125f73'], dusk: ['#3a2a8c', '#ff8f7a', '#ffe0a8', '#2a1b5c', '#5b3391'], wood: ['#1d6b57', '#c8e6a0', '#fdf6d0', '#12473c', '#2c7f5c'], sand: ['#c4513f', '#ffc27a', '#fff3d6', '#8c3140', '#d9704a'] };
function pic(x, y, w, h, kind = 'sea', r = 4) {
  const [top, low, sun, near, far] = SKIES[kind];
  const id = `sc${++picN}`;
  return `<g><defs><linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${top}"/><stop offset="1" stop-color="${low}"/></linearGradient><clipPath id="${id}c">${box(x, y, w, h, '', r)}</clipPath></defs><g clip-path="url(#${id}c)"><svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="0 0 60 40" preserveAspectRatio="xMidYMid slice"><rect x="-60" y="-40" width="180" height="120" fill="url(#${id})"/><circle cx="41" cy="16" r="6" fill="${sun}"/><path d="M-60 30Q-20 18 8 26T60 22T120 28V90H-60z" fill="${far}"/><path d="M-60 36Q-10 26 20 33T70 30T120 34V90H-60z" fill="${near}"/></svg></g></g>`;
}
const page = (x, y, w, kind) => `${pic(x, y, w, w * 0.5, kind)}${head(x, y + w * 0.5 + 6, w * 0.7)}${lines(x, y + w * 0.5 + 17, w, w * 0.92, w * 0.6)}`;

// ---------------------------------------------------------------- the scenes

const grid = [['sea', 0, 0], ['sand', 1, 0], ['wood', 2, 0], ['dusk', 0, 1], ['sea', 1, 1], ['sand', 2, 1], ['wood', 0, 2], ['dusk', 1, 2], ['sea', 2, 2]];
const SCENES = {
  search: [
    `${g('panel', `${box(60, 26, 200, 128, 'win', 12)}<circle cx="78" cy="44" r="4.500" class="stroke"/><path d="m81.500 47.500 3.500 3.500" class="stroke"/>${word(92, 48, 'boats at nine', 'tx big typed')}<path d="M60 60h200" class="hair"/>${g('hl', box(66, 66, 188, 20, 'soft', 6))}${pic(74, 70, 12, 12, 'sea', 3)}${lines(94, 74.500, 92)}${word(246, 79, 'Tab', 'tx sm end')}${box(74, 92, 12, 12, 'ac', 3)}${lines(94, 96.500, 70)}${word(246, 101, 'Note', 'tx sm end')}${box(74, 114, 12, 12, 'card', 3)}${lines(94, 118.500, 104)}${word(246, 123, 'Command', 'tx sm end')}${box(74, 136, 12, 12, 'card', 3)}${lines(94, 140.500, 60)}${word(246, 145, 'Setting', 'tx sm end')}`)}`,
    { '.panel': '0 0,10 o0 s.94 / 7 0,0 o1 s1 / 94 / 100 0,0 o0 s.97', '.typed': '0 c100 / 9 c100 / 34 c0 / 100', '.hl': '0 0,0 o0 / 34 o0 / 38 o1 / 50 / 56 0,22 / 64 / 70 0,44 / 78 / 84 0,0 / 100' }, 7, 0.6],

  'new-tab': [
    `${[0, 1, 2, 3].map((i) => g(`k${i}`, `<path d="M3 4l9-15h28l5 15z" class="lid"/>${box(0, 0, 48, 48, 'card', 6)}${box(14, 14, 20, 20, `sky${i}`, 5)}`, `${28 + i * 62},96`)).join('')}${g('hop', box(-8, -16, 16, 16, 'ac', 3.500))}${box(80, 22, 160, 28, 'win', 9)}${lines(94, 34.500, 66)}`,
    { '.hop': '0 176,42 / 4 / 11 176,91 / 13 s.86 / 16 s1 / 24 176,91 / 29 145,58 / 34 114,91 / 36 s.86 / 41 114,83 s1 / 50 114,83 / 56 176,46 / 62 238,91 / 64 s.86 / 69 238,83 s1 / 78 238,83 / 83 268,64 / 89 290,144 / 91 s.86 / 94 s1 o1 / 99 o0 / 100 176,42 o0', '.k0': '0 0,0 / 100', '.k1': '0 0,0 / 34 0,0 / 36 0,4 / 41 0,-8 / 50 0,-8 / 56 0,0 / 100', '.k2': '0 0,0 / 11 0,0 / 13 0,4 / 17 0,0 / 100', '.k3': '0 0,0 / 62 0,0 / 64 0,4 / 69 0,-8 / 78 0,-8 / 83 0,0 / 100' }, 7, 0.46],

  'step-back': [
    `${g('room', grid.map(([k, x, y], i) => `<g class="t${i}">${pic(77 + x * 57, 37 + y * 37, 52, 32, k, 4)}</g>`).join(''))}${cursor('0,0')}`,
    { '.room': '0 0,0 s7.2 / 12 / 34 0,0 s1 / 62 / 84 -410,-266 s7.2 / 100', '.cur': '0 170,96 o0 / 36 170,96 o0 / 40 o1 / 54 214,126 / 58 s.85 / 62 s1 / 66 o0 / 100' }, 7, 0.45],

  shelf: [
    `${win(18, 18, 250, 144, `${head(34, 44, 90)}${lines(34, 58, 96, 88, 94, 60)}${lines(34, 124, 210, 180, 120)}`)}${g('slot', box(148, 46, 96, 60, 'gap', 5))}${g('pocket', `${box(262, 48, 62, 84, 'win', 12)}${box(275, 62, 32, 38, 'gap', 6)}${word(291, 118, 'Shelf', 'tx sm mid')}`)}${g('thing', pic(148, 46, 96, 60, 'dusk', 5))}${cursor('0,0')}`,
    { '.pocket': '0 70,0 / 16 70,0 / 26 0,0 / 66 / 76 70,0 / 100', '.thing': '0 0,0 s1 r0 / 16 / 22 0,-4 s.92 / 46 95,5 s.42 r7 / 66 / 76 165,5 / 77 o0 / 90 0,0 o0 s1 r0 / 97 o1 / 100', '.slot': '0 o0 / 16 o0 / 20 o1 / 88 / 94 o0 / 100', '.cur': '0 260,150 o0 / 6 o1 / 14 200,78 / 18 s.88 / 22 / 46 294,84 / 50 s1 / 60 250,140 / 66 o0 / 100' }, 7, 0.47],

  'side-apps': [
    `${win(18, 18, 284, 144, `<g class="pg">${page(34, 42, 118, 'wood')}</g>`)}${g('side', `${box(200, 32, 102, 130, 'pane', 0)}<circle cx="214" cy="46" r="5" class="ac"/>${lines(224, 44.500, 44)}<path d="M200 58h102" class="hair"/>${g('b1', box(208, 68, 58, 15, 'card', 7))}${g('b2', box(232, 89, 62, 15, 'ac', 7))}${g('b3', box(208, 110, 44, 15, 'card', 7))}${g('b4', box(248, 131, 46, 15, 'ac', 7))}`)}`,
    { '.side': '0 104,0 / 10 / 22 0,0 / 90 / 100 104,0', '.b1': '0 0,8 o0 / 28 / 32 0,0 o1 / 100', '.b2': '0 0,8 o0 / 40 / 44 0,0 o1 / 100', '.b3': '0 0,8 o0 / 54 / 58 0,0 o1 / 100', '.b4': '0 0,8 o0 / 68 / 72 0,0 o1 / 100' }, 7, 0.8],

  'save-later': [
    `${g('stack', `<g transform="rotate(-5 258 100)">${box(222, 74, 72, 52, 'card', 5)}</g><g transform="rotate(4 258 100)">${box(222, 72, 72, 52, 'card', 5)}</g>`)}${win(18, 18, 178, 144, page(32, 42, 112, 'sand'))}${g('glass', '<circle cx="0" cy="0" r="4.200" class="stroke ac-s"/><circle cx="11" cy="0" r="4.200" class="stroke ac-s"/><path d="M4.200 0h2.600" class="stroke ac-s"/>', '172,25')}${g('copy', `${box(28, 36, 120, 112, 'card', 5)}${page(34, 42, 108, 'sand')}`)}${cursor('0,0')}`,
    { '.copy': '0 0,0 o0 s1 / 26 o0 / 30 o1 / 54 170,6 s.56 r-4 / 86 / 94 o0 / 100', '.glass': '0 s1 / 22 / 25 s1.5 / 32 s1 / 100', '.cur': '0 120,130 o0 / 5 o1 / 20 176,28 / 24 s.85 / 28 s1 / 44 200,60 / 52 o0 / 100', '.stack': '0 0,0 / 52 / 56 0,3 / 60 0,0 / 100' }, 6, 0.6],

  paper: [
    `${g('news', `${box(82, 14, 156, 156, 'sheet', 2)}<text x="160" y="35" class="paper-name">The Paper</text><path d="M92 41h136M92 44h136" class="inkline"/>${pic(130, 52, 60, 44, 'dusk', 1)}${['92', '196'].map((x) => [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((i) => `<rect x="${x}" y="${52 + i * 8}" width="${i % 5 === 4 ? 20 : 32}" height="2.500" class="inkbar"/>`).join('')).join('')}${[0, 1, 2, 3, 4, 5, 6].map((i) => `<rect x="130" y="${103 + i * 8}" width="${i === 6 ? 36 : 60}" height="2.500" class="inkbar"/>`).join('')}`)}`,
    { '.news': '0 0,0 s.05 r-720 o0 / 4 o1 / 26 0,0 s1 r-3 / 88 s1.03 r-2 / 96 0,-14 o0 / 100' }, 7, 0.6],

  highlight: [
    `${win(34, 18, 252, 144, `${head(56, 40, 120)}${g('m1', box(54, 56.500, 206, 9, 'mark', 2))}${g('m2', box(54, 67.500, 118, 9, 'mark', 2))}${[0, 1, 2, 3, 4, 5, 6, 7].map((i) => box(56, 59.500 + i * 11, [202, 196, 200, 188, 202, 170, 198, 90][i], 3, 'ln', 1.5)).join('')}`)}${g('note', `${box(180, 84, 84, 32, 'win lift', 6)}${lines(190, 94, 62, 40)}`)}${g('pen', '<path d="M0 0 6-15l9 6z" class="ac"/><path d="M7-16 21-38l9 6-14 22z" class="penbody"/>')}`,
    { '.m1': '0 c100 / 12 c100 / 36 c0 / 100', '.m2': '0 c100 / 40 c100 / 56 c0 / 100', '.pen': '0 40,40 o0 / 8 o1 / 12 54,64 / 36 258,64 / 40 54,75 / 56 172,75 / 62 220,50 / 66 o0 / 100', '.note': '0 0,6 o0 s.9 / 66 / 72 0,0 o1 s1 / 94 / 100 o0' }, 7, 0.8],

  notes: [
    `${win(18, 18, 284, 144, page(34, 42, 112, 'sea'))}${box(186, 32, 116, 130, 'pane', 0)}<path d="M186 32v130" class="hair"/>${word(198, 52, 'Weekend', 'tx big')}${[['Book the boat', 70], ['Call Anna', 88], ['Pack the tent', 106]].map(([t, y], i) => `<rect x="198" y="${y - 7}" width="9" height="9" rx="2.500" class="stroke"/>${g(`tick${i}`, `<rect x="198" y="${y - 7}" width="9" height="9" rx="2.500" class="ac"/><path d="m200 ${y - 2.500} 2 2 3.500-4" class="tickline"/>`)}${word(213, y + 0.500, t, `tx ty${i}`)}`).join('')}${g('link', `${box(198, 122, 78, 16, 'soft', 8)}${pic(203, 125, 10, 10, 'sea', 5)}${lines(218, 128.500, 48)}`)}`,
    { '.ty0': '0 c100 / 6 / 16 c0 / 100', '.ty1': '0 c100 / 18 / 28 c0 / 100', '.ty2': '0 c100 / 30 / 40 c0 / 100', '.link': '0 0,6 o0 / 46 / 50 0,0 o1 / 100', '.tick0': '0 o0 s.4 / 58 / 62 o1 s1 / 100', '.tick1': '0 o0 s.4 / 70 / 74 o1 s1 / 100', '.tick2': '0 o0 / 100' }, 7, 0.85],

  tasks: [
    `${box(40, 48, 240, 34, 'win', 10)}${g('when', box(103, 55, 91, 20, 'soft', 5))}${word(54, 69.500, 'call Anna tomorrow at 3', 'tx big typed')}${g('row', `${box(40, 96, 240, 36, 'card', 10)}<circle cx="60" cy="114" r="6" class="stroke"/>${word(74, 117.500, 'Call Anna', 'tx big')}<path d="M206 118v-5a5 5 0 0 1 10 0v5l1.500 2h-13zM209.500 122.500h3" class="stroke ac-s bell"/>${word(224, 117.500, 'Tue 15:00', 'tx sm acx')}`)}`,
    { '.typed': '0 c100 / 5 / 40 c0 / 100', '.when': '0 o0 / 44 o0 / 50 o1 / 100', '.row': '0 0,-16 o0 s.96 / 56 / 64 0,0 o1 s1 / 95 / 100 o0', '.bell': '0 r0 / 72 r0 / 74 r14 / 76 r-12 / 78 r9 / 80 r-6 / 82 r0 / 100' }, 6.5, 0.7],

  screenshot: [
    `${g('shot', `${box(52, 20, 216, 140, 'win lift', 7)}${pic(60, 28, 200, 84, 'wood', 4)}${head(60, 121, 90)}${lines(60, 134, 180, 150)}`)}<path class="ring draw" d="M196 40c22-6 44 4 42 22s-30 26-50 20-24-34 10-43" pathLength="100"/><path class="ring draw2" d="M120 100c16 4 34-2 52-16m-10-1 11-1-2 11" pathLength="100"/>${g('blur', [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => box(60 + (i % 5) * 18, 120 + (i > 4 ? 5 : 0), 18, 5, i % 3 ? 'ln' : 'hd', 0)).join(''))}${g('flash', '<rect width="320" height="180" fill="#fff"/>')}`,
    { '.flash': '0 o0 / 4 o0 / 6 o.9 / 14 o0 / 100', '.shot': '0 s1.12 / 6 / 16 s1 / 100', '.draw': '0 d100 / 24 d100 / 44 d0 / 100', '.draw2': '0 d100 / 48 d100 / 62 d0 / 100', '.blur': '0 o0 / 70 o0 / 74 o1 / 100' }, 6.5, 0.85],

  'time-machine': [
    `${g('wall', [['sea', 0], ['sand', 1], ['wood', 2], ['dusk', 3], ['sea', 4], ['sand', 5], ['dusk', 6], ['wood', 7]].map(([k, i]) => `<g transform="translate(${-216 + i * 78} ${i % 2 ? 4 : 0})">${box(0, 30, 70, 78, 'card', 5)}${pic(4, 34, 62, 42, k, 3)}${lines(6, 84, 54, 40)}</g>`).join(''))}<path d="M20 136h280" class="hair"/>${Array.from({ length: 29 }, (_, i) => `<path d="M${20 + i * 10} ${i % 7 ? 132 : 128}V136" class="hair"/>`).join('')}${g('knob', `<path d="M0 124v20" class="ac-s stroke"/><circle cy="136" r="5" class="ac"/>`, '290,0')}${g('d1', word(160, 163, 'Now', 'tx mid'))}${g('d2', word(160, 163, 'Yesterday, 16:20', 'tx mid'))}${g('d3', word(160, 163, 'Last Tuesday', 'tx mid'))}`,
    { '.wall': '0 0,0 / 10 / 36 140,0 / 50 / 76 226,0 / 88 / 100 0,0', '.knob': '0 0,0 / 10 / 36 -96,0 / 50 / 76 -212,0 / 88 / 100 0,0', '.d1': '0 o1 / 14 / 18 o0 / 94 / 98 o1 / 100', '.d2': '0 o0 / 20 / 28 o1 / 52 / 58 o0 / 100', '.d3': '0 o0 / 60 / 68 o1 / 90 / 94 o0 / 100' }, 8, 0.45],

  trails: [
    `<path class="way w1" d="M46 92C80 92 74 46 112 46" pathLength="100"/><path class="way w2" d="M46 92C80 92 74 132 112 132" pathLength="100"/><path class="way w3" d="M142 46C176 46 164 72 196 72" pathLength="100"/><path class="way w4" d="M142 46C176 46 164 22 196 22" pathLength="100"/><path class="way hot w5" d="M226 72C254 72 246 110 272 110" pathLength="100"/>${[['a0', 20, 78, 'sea'], ['a1', 108, 32, 'sand'], ['a2', 108, 118, 'wood'], ['a3', 192, 58, 'dusk'], ['a4', 192, 8, 'sea'], ['a5', 262, 96, 'sand']].map(([c, x, y, k]) => g(c, `${box(x - 2, y - 2, 42, 30, 'card', 6)}${pic(x, y, 38, 26, k, 4)}`)).join('')}`,
    { '.a0': '0 s.3 o0 / 3 / 8 s1 o1 / 100', '.w1': '0 d100 / 10 / 20 d0 / 100', '.a1': '0 s.3 o0 / 18 / 23 s1 o1 / 100', '.w2': '0 d100 / 24 / 34 d0 / 100', '.a2': '0 s.3 o0 / 32 / 37 s1 o1 / 100', '.w4': '0 d100 / 36 / 45 d0 / 100', '.a4': '0 s.3 o0 / 43 / 48 s1 o1 / 100', '.w3': '0 d100 / 48 / 57 d0 / 100', '.a3': '0 s.3 o0 / 55 / 60 s1 o1 / 100', '.w5': '0 d100 / 62 / 71 d0 / 100', '.a5': '0 s.3 o0 / 69 / 75 s1.15 o1 / 80 s1 / 100' }, 7, 0.9],

  'cut-piece': [
    `${g('whole', win(18, 18, 190, 144, `${lines(34, 42, 120, 100)}${box(34, 62, 110, 52, 'card', 6)}${lines(34, 126, 150, 130, 60)}`))}${g('piece', `${box(34, 62, 110, 52, 'win lift', 6)}<circle cx="50" cy="80" r="6" fill="#5fd3b2"/><circle cx="128" cy="80" r="6" fill="#ff8f7a"/>${g('s1', word(89, 85, '2 : 1', 'tx score mid'))}${g('s2', word(89, 85, '3 : 1', 'tx score mid'))}${word(89, 104, '78’', 'tx sm mid')}`)}${g('cut', '<rect x="32" y="60" width="114" height="56" rx="7" class="dash"/>')}${cursor('0,0')}`,
    { '.cut': '0 o0 / 14 o0 / 18 o1 / 32 / 36 o0 / 100', '.cur': '0 230,150 o0 / 5 o1 / 18 116,98 / 30 s.85 / 34 s1 / 52 262,104 / 58 o0 / 100', '.piece': '0 0,0 s1 / 32 / 36 0,-3 s1.04 / 54 152,-4 s1.1 / 94 / 100 152,-4 o0', '.whole': '0 0,0 o1 / 56 / 68 -40,0 o.18 / 94 / 100 0,0 o1', '.s1': '0 o1 / 76 / 78 o0 / 100', '.s2': '0 o0 s.7 / 76 / 80 o1 s1.25 / 85 s1 / 100' }, 7, 0.82],

  restyle: [
    `${box(28, 18, 184, 144, 'sheet', 7)}${g('old', `<rect x="42" y="34" width="86" height="8" rx="2" fill="#2b2b33"/>${[0, 1, 2, 3, 4].map((i) => `<rect x="42" y="${50 + i * 7}" width="${[150, 142, 148, 130, 90][i]}" height="3" rx="1.500" fill="#9a9aa6"/>`).join('')}<rect x="42" y="92" width="46" height="14" rx="2" fill="#2f6fed"/>${[0, 1, 2, 3].map((i) => `<rect x="42" y="${116 + i * 7}" width="${[148, 140, 150, 80][i]}" height="3" rx="1.500" fill="#9a9aa6"/>`).join('')}`)}${g('new', `<rect x="28" y="18" width="184" height="144" rx="7" fill="#2a1d18"/><rect x="42" y="34" width="112" height="11" rx="3" fill="#ffd9a0"/>${[0, 1, 2, 3].map((i) => `<rect x="42" y="${56 + i * 10}" width="${[150, 138, 146, 92][i]}" height="4" rx="2" fill="#c9a88c"/>`).join('')}<rect x="42" y="100" width="58" height="18" rx="9" fill="#ff9d5c"/>${[0, 1, 2].map((i) => `<rect x="42" y="${128 + i * 10}" width="${[148, 140, 70][i]}" height="4" rx="2" fill="#c9a88c"/>`).join('')}`)}${box(228, 40, 76, 100, 'win lift', 9)}${[62, 88, 114].map((y, i) => `<path d="M240 ${y}h52" class="rail"/>${g(`n${i}`, `<circle cx="240" cy="${y}" r="5" class="ac"/>`)}`).join('')}`,
    { '.new': '0 c100 / 22 c100 / 46 c0 / 86 / 98 c100 / 100', '.n0': '0 8,0 / 18 / 40 40,0 / 86 / 98 8,0 / 100', '.n1': '0 14,0 / 46 / 56 34,0 / 88 / 98 14,0 / 100', '.n2': '0 10,0 / 58 / 68 26,0 / 88 / 98 10,0 / 100' }, 7, 0.75],

  'hide-element': [
    `${win(34, 18, 252, 144, `${head(52, 42, 110)}${lines(52, 55, 212, 200)}${g('below', `${lines(52, 122, 212, 190, 206, 120)}`)}`)}${g('ad', `${box(52, 74, 216, 40, 'loud', 6)}<text x="160" y="99" class="loudt">BUY NOW!!!</text>`)}${g('aim', '<rect x="49" y="71" width="222" height="46" rx="8" class="dash"/>')}${cursor('0,0')}`,
    { '.ad': '0 s1 r0 o1 / 6 r1 / 12 r-1 / 18 r0 / 38 / 46 s.02 o0 / 92 / 98 s1 o1 / 100', '.aim': '0 o0 / 26 / 30 o1 / 38 / 42 o0 / 100', '.below': '0 0,0 / 42 / 54 0,-46 / 90 / 98 0,0 / 100', '.cur': '0 260,150 o0 / 8 o1 / 28 190,96 / 36 s.84 / 40 s1 / 60 240,130 / 66 o0 / 100' }, 6, 0.32],

  reader: [
    `${box(18, 18, 284, 144, 'win', 7)}${g('n1', box(30, 30, 60, 120, 'card', 4))}${g('n2', box(236, 30, 54, 56, 'loud', 4))}${g('n3', box(236, 94, 54, 56, 'card', 4))}${g('n4', box(102, 128, 122, 22, 'loud', 4))}${g('art', `${head(112, 34, 90)}${lines(112, 48, 96, 92, 96, 88, 94, 90, 96, 84, 60)}`)}`,
    { '.n1': '0 0,0 o1 / 18 / 32 -70,0 o0 / 88 / 98 0,0 o1 / 100', '.n2': '0 0,0 o1 / 22 / 36 70,-20 o0 / 88 / 98 0,0 o1 / 100', '.n3': '0 0,0 o1 / 24 / 38 70,20 o0 / 88 / 98 0,0 o1 / 100', '.n4': '0 0,0 o1 / 26 / 38 0,50 o0 / 88 / 98 0,0 o1 / 100', '.art': '0 0,0 s1 / 34 / 50 0,10 s1.32 / 88 / 98 0,0 s1 / 100' }, 6, 0.65],

  'hide-bars': [
    `<svg x="18" y="18" width="284" height="144" viewBox="0 0 284 144">${pic(0, 0, 284, 144, 'dusk', 7)}${g('bars', `${box(0, -20, 284, 48, 'win', 7)}${box(10, 6, 60, 8, 'card', 4)}${box(74, 6, 60, 8, 'pill', 4)}${box(40, 18, 180, 7, 'pill', 3.5)}`)}</svg>${cap(130, 134, '⇧⌘F', 'cap press')}`,
    { '.bars': '0 0,0 / 22 / 36 0,-34 / 70 / 84 0,0 / 100', '.press': '0 s1 / 18 / 21 s.88 / 25 s1 / 66 / 69 s.88 / 73 s1 / 100' }, 5, 0.5],

  arrange: [
    `${g('p0', pic(18, 18, 140, 144, 'sea', 6))}${g('p1', pic(162, 18, 140, 144, 'sand', 6))}${g('q0', pic(18, 18, 140, 70, 'sea', 6))}${g('q1', pic(162, 18, 140, 70, 'sand', 6))}${g('q2', pic(18, 92, 140, 70, 'wood', 6))}${g('q3', pic(162, 92, 140, 70, 'dusk', 6))}`,
    { '.p0': '0 0,0 o1 / 30 / 36 o0 / 92 / 98 o1 / 100', '.p1': '0 0,0 o1 / 30 / 36 o0 / 92 / 98 o1 / 100', '.q0': '0 o0 / 28 / 32 o1 / 92 / 98 o0 / 100', '.q1': '0 o0 / 28 / 32 o1 / 92 / 98 o0 / 100', '.q2': '0 0,80 o0 / 34 / 46 0,0 o1 / 88 / 94 0,80 o0 / 100', '.q3': '0 0,80 o0 / 42 / 54 0,0 o1 / 88 / 94 0,80 o0 / 100' }, 6, 0.7],

  'space-look': [
    `${g('l1', '<rect width="320" height="180" fill="#123a4a"/><circle cx="250" cy="20" r="110" fill="#1f7f86" opacity=".6"/>')}${g('l2', '<rect width="320" height="180" fill="#4a1a35"/><circle cx="60" cy="170" r="130" fill="#d9704a" opacity=".6"/>')}${g('l3', '<rect width="320" height="180" fill="#1e2b17"/><circle cx="270" cy="150" r="130" fill="#7ea04a" opacity=".55"/>')}${win(74, 44, 228, 118, `${pic(84, 66, 96, 60, 'sea')}${lines(190, 70, 90, 80, 86, 50)}${lines(84, 136, 196, 160)}`)}${['Work', 'Trip', 'Home'].map((t, i) => `${g(`s${i}`, box(14, 50 + i * 26, 50, 20, 'light', 6))}<text x="39" y="${63.500 + i * 26}" class="spacet">${t}</text>`).join('')}`,
    { '.l1': '0 o1 / 100', '.l2': '0 o0 / 28 / 38 o1 / 100', '.l3': '0 o0 / 60 / 70 o1 / 92 / 100 o0', '.s0': '0 o1 / 28 / 32 o0 / 94 / 100 o1', '.s1': '0 o0 / 28 / 32 o1 / 60 / 64 o0 / 100', '.s2': '0 o0 / 60 / 64 o1 / 94 / 98 o0 / 100' }, 8, 0.45],

  peek: [
    `${win(18, 18, 284, 144, `${head(36, 42, 120)}${lines(36, 56, 240, 228, 236)}${box(36, 78, 74, 3.5, 'ac', 1.5)}${box(114, 78, 150, 3, 'ln', 1.5)}${lines(36, 88, 230, 238, 120, 236, 226, 160)}`)}${g('veil', '<rect x="18" y="32" width="284" height="130" fill="#000" opacity=".45"/>')}${g('pop', `${box(86, 40, 148, 112, 'win lift', 8)}${page(98, 50, 124, 'sand')}`)}${cap(22, 146, '⇧', 'cap press')}${cursor('0,0')}`,
    { '.press': '0 o0 / 12 / 15 o1 / 34 / 38 o0 / 100', '.veil': '0 o0 / 28 / 34 o1 / 78 / 84 o0 / 100', '.pop': '0 -84,-14 s.05 o0 / 28 / 40 0,0 s1 o1 / 78 / 86 0,20 s.9 o0 / 100', '.cur': '0 200,130 o0 / 6 o1 / 20 72,80 / 26 s.84 / 30 s1 / 52 262,110 / 74 s1 / 77 s.84 / 80 s1 / 88 o0 / 100' }, 6.5, 0.6],

  'burner-tab': [
    `${g('page', win(60, 18, 200, 144, page(76, 42, 168, 'dusk')))}${g('edge', '<path d="M56 0q12-9 24-2t24-1 24-3 24 4 24-5 24 3 24-3 24 5 20 2v9q-14 5-28 0t-28 3-28-2-30 4-28-4-26 2-26-3-18-1z" class="fire"/><path d="M56 3q12-5 24 0t24-2 24 1 24 1 24-2 24 1 24 0 24 1 20 1v3q-104 6-212 0z" class="fire2"/>')}${[[90, 0], [130, 1], [170, 2], [205, 3], [240, 4]].map(([x, i]) => g(`ash${i}`, `<circle cx="${x}" cy="150" r="${1.6 + (i % 3) * 0.500}" class="ember"/>`)).join('')}`,
    { '.page': '0 b0 o1 / 18 / 70 b100 / 76 b100 o0 / 78 b0 o0 / 86 o1 / 100', '.edge': '0 0,164 o0 / 16 0,164 o0 / 20 o1 / 70 0,18 o1 / 75 0,10 o0 / 100', '.ash0': '0 0,0 o0 / 30 / 34 0,-10 o1 / 60 -14,-110 o0 / 100', '.ash1': '0 0,0 o0 / 36 / 40 0,-20 o1 / 70 16,-130 o0 / 100', '.ash2': '0 0,0 o0 / 26 / 30 0,-10 o1 / 58 -10,-120 o0 / 100', '.ash3': '0 0,0 o0 / 44 / 48 0,-40 o1 / 76 12,-140 o0 / 100', '.ash4': '0 0,0 o0 / 34 / 38 0,-20 o1 / 66 -16,-120 o0 / 100' }, 6, 0.42],

  routines: [
    `<circle cx="84" cy="90" r="46" class="win"/>${Array.from({ length: 12 }, (_, i) => `<path d="M84 50v${i % 3 ? 4 : 8}" transform="rotate(${i * 30} 84 90)" class="stroke"/>`).join('')}<g class="hand hour"><path d="M84 90V66" class="stroke thick"/></g><g class="hand min"><path d="M84 90V56" class="stroke ac-s"/></g><circle cx="84" cy="90" r="3" class="ac"/>${g('w0', win(156, 26, 74, 52, pic(162, 45, 62, 28, 'sea', 3)))}${g('w1', win(238, 26, 66, 52, pic(244, 45, 54, 28, 'wood', 3)))}${g('w2', win(156, 88, 148, 66, `${pic(162, 107, 60, 42, 'sand', 3)}${lines(230, 110, 66, 58, 62, 30)}`))}`,
    { '.min': '0 r0 / 30 r720 / 100', '.hour': '0 r210 / 30 r270 / 100', '.w0': '0 s.4 o0 / 32 / 38 s1.05 o1 / 41 s1 / 92 / 98 s.9 o0 / 100', '.w1': '0 s.4 o0 / 38 / 44 s1.05 o1 / 47 s1 / 92 / 98 s.9 o0 / 100', '.w2': '0 s.4 o0 / 44 / 50 s1.04 o1 / 53 s1 / 92 / 98 s.9 o0 / 100' }, 7, 0.7],

  'record-task': [
    `${win(18, 18, 212, 144, `${box(34, 46, 80, 18, 'card', 5)}${box(34, 78, 160, 18, 'card', 5)}${box(34, 112, 60, 20, 'ac', 6)}`)}${[[62, 55, 0], [120, 87, 1], [64, 122, 2]].map(([x, y, i]) => g(`o${i}`, `<circle cx="${x}" cy="${y}" r="9" class="ring thin"/>`)).join('')}${[[262, 50, 0], [262, 78, 1], [262, 106, 2]].map(([x, y, i]) => g(`st${i}`, `<circle cx="${x - 12}" cy="${y}" r="3.500" class="ac"/>${box(x - 3, y - 1.500, 36, 3, 'ln', 1.5)}`)).join('')}${cap(246, 130, '⌃⌥1', 'cap press')}${cursor('0,0')}`,
    { '.cur': '0 200,150 o0 / 4 o1 / 12 62,55 / 24 120,87 / 36 64,122 / 48 190,150 / 62 / 67 62,55 / 73 120,87 / 79 64,122 / 90 190,150 / 98 o0 / 100', '.o0': '0 s.2 o0 / 12 / 13 o1 / 18 s1.6 o0 / 67 s.2 / 68 o1 / 72 s1.6 o0 / 100', '.o1': '0 s.2 o0 / 24 / 25 o1 / 30 s1.6 o0 / 73 s.2 / 74 o1 / 78 s1.6 o0 / 100', '.o2': '0 s.2 o0 / 36 / 37 o1 / 42 s1.6 o0 / 79 s.2 / 80 o1 / 84 s1.6 o0 / 100', '.st0': '0 0,5 o0 / 13 / 17 0,0 o1 / 96 / 100 o0', '.st1': '0 0,5 o0 / 25 / 29 0,0 o1 / 96 / 100 o0', '.st2': '0 0,5 o0 / 37 / 41 0,0 o1 / 96 / 100 o0', '.press': '0 o.35 s1 / 54 / 57 o1 s1.1 / 60 s.9 / 64 s1 / 100' }, 8, 0.4],

  focus: [
    `${[['#ff8f7a', 40, 44], ['#5fd3b2', 40, 90], ['#ffc27a', 40, 136]].map(([c, x, y], i) => g(`s${i}`, `<rect x="${x - 14}" y="${y - 14}" width="28" height="28" rx="8" fill="${c}"/><circle cx="${x}" cy="${y}" r="5" fill="#fff" opacity=".8"/>`)).join('')}<path d="M124 20v140" class="gate"/><circle cx="222" cy="90" r="52" class="track"/><path d="M222 38a52 52 0 1 1-.01 0" class="ring arc" pathLength="100"/>${g('t1', word(222, 95, '25:00', 'tx score mid'))}${g('t2', word(222, 95, '12:30', 'tx score mid'))}${g('t3', word(222, 95, '01:00', 'tx score mid'))}`,
    { '.s0': '0 0,0 / 12 / 20 64,0 / 26 44,0 / 32 0,0 / 100', '.s1': '0 0,0 / 34 / 42 64,0 / 48 44,0 / 54 0,0 / 100', '.s2': '0 0,0 / 58 / 66 64,0 / 72 44,0 / 78 0,0 / 100', '.arc': '0 d0 / 4 d0 / 96 d96 / 100 d0', '.t1': '0 o1 / 30 / 32 o0 / 98 / 100 o1', '.t2': '0 o0 / 32 / 34 o1 / 68 / 70 o0 / 100', '.t3': '0 o0 / 70 / 72 o1 / 96 / 98 o0 / 100' }, 8, 0.44],

  'link-rules': [
    `${box(20, 62, 108, 56, 'win', 9)}${lines(32, 74, 84, 78)}${box(32, 92, 52, 4, 'ac', 2)}${box(32, 102, 64, 3, 'ln', 1.5)}<path d="M128 90C168 90 170 46 204 46" class="way hot w1" pathLength="100"/><path d="M128 90C168 90 170 134 204 134" class="way" pathLength="100"/>${box(204, 24, 96, 44, 'card', 9)}${word(216, 42, 'Work', 'tx')}${box(204, 112, 96, 44, 'card', 9)}${word(216, 130, 'Home', 'tx')}${lines(216, 140, 60)}${g('land', box(216, 50, 66, 10, 'ac', 5))}${g('ball', '<circle r="5" class="ac glow"/>')}`,
    { '.w1': '0 d100 / 20 / 40 d0 / 92 / 100 d100', '.ball': '0 60,94 o0 / 10 / 14 o1 / 20 128,90 / 30 168,68 / 40 208,48 / 43 o0 / 100', '.land': '0 s.2 o0 / 40 / 48 s1.08 o1 / 52 s1 / 92 / 100 o0' }, 5.5, 0.6],

  popups: [
    `${win(18, 18, 284, 144, `${pic(32, 46, 160, 90, 'dusk', 5)}<path d="M104 78v26l22-13z" fill="#fff" opacity=".9"/>${lines(206, 50, 78, 66, 74, 40)}`)}${g('mark', `${box(266, 20.500, 20, 10, 'ac', 5)}<text x="276" y="28.700" class="kt on">1</text>`)}${g('ad', `${box(150, 62, 128, 82, 'win lift', 8)}<rect x="160" y="76" width="108" height="36" rx="5" fill="#c4513f"/><text x="214" y="99" class="kt on">WIN!!!</text>${lines(160, 120, 100, 70)}`)}${cursor('0,0')}`,
    { '.cur': '0 250,150 o1 / 18 112,92 / 22 s.84 / 26 s1 / 100 112,92', '.ad': '0 s.3 o0 / 24 / 32 s.9 o1 / 38 s.96 / 46 s.2 o0 / 100', '.mark': '0 s.2 o0 / 44 / 50 s1.25 o1 / 55 s1 / 94 / 98 o0 / 100' }, 6, 0.6],

  extensions: [
    `${win(18, 18, 284, 144, `${lines(34, 56, 110, 96, 104, 60)}${[[276, 21], [281.500, 21], [276, 26.500], [281.500, 26.500]].map(([x, y]) => box(x, y, 4, 4, 'hd', 1)).join('')}`)}${g('out', box(262, 21, 9.500, 9.500, 'ac', 2.500))}${g('list', `${box(164, 44, 116, 96, 'win lift', 8)}${['ac', 'hd', 'hd'].map((c, i) => `${box(174, 56 + i * 26, 13, 13, c, 3.500)}${lines(194, 61 + i * 26, 46)}`).join('')}<circle cx="265" cy="88.500" r="3" class="ln"/><circle cx="265" cy="114.500" r="3" class="ln"/>`)}${g('pin', '<circle cx="265" cy="62.500" r="4.500" fill="#9b6cff"/>')}${cursor('0,0')}`,
    { '.cur': '0 150,150 / 14 281,26 / 18 s.84 / 22 s1 / 44 265,64 / 48 s.84 / 52 s1 / 100', '.list': '0 0,-10 o0 / 18 / 24 0,0 o1 / 88 / 94 0,-10 o0 / 100', '.pin': '0 s.4 o0 / 48 / 54 s1.2 o1 / 58 s1 / 88 / 94 o0 / 100', '.out': '0 s.2 o0 / 50 / 57 s1.2 o1 / 61 s1 / 96 / 100 o0' }, 7, 0.7],

  'video-tools': [
    `${pic(48, 14, 224, 106, 'dusk', 8)}<path d="M151 54v26l22-13z" fill="#fff" opacity=".85"/>${box(28, 130, 264, 36, 'win', 7)}${Array.from({ length: 9 }, (_, i) => pic(32 + i * 29, 134, 27, 28, ['dusk', 'sea', 'sand', 'wood'][i % 4], 2)).join('')}${g('loop', '<rect x="118" y="130" width="88" height="36" rx="5" class="loopbox"/>')}${g('play', '<path d="M0 126v44" class="playhead"/>', '32,0')}${word(262, 32, '0.5×', 'tx speed end')}`,
    { '.play': '0 0,0 / 34 150,0 / 40 172,0 / 41 88,0 / 60 172,0 / 61 88,0 / 80 172,0 / 81 88,0 / 100 172,0', '.loop': '0 o0 s.8 / 28 / 34 o1 s1 / 100', '.speed': '0 o0 / 44 / 48 o1 / 100' }, 8, 0.52],

  'share-space': [
    `${win(14, 34, 138, 104, `${pic(24, 56, 64, 42, 'sea', 4)}${lines(96, 60, 46, 40, 44, 24)}${lines(24, 108, 114, 90)}${g('nt', box(96, 92, 40, 10, 'ac', 5))}`)}${win(168, 34, 138, 104, `${pic(178, 56, 64, 42, 'sea', 4)}${lines(250, 60, 46, 40, 44, 24)}${lines(178, 108, 114, 90)}${g('nt', box(250, 92, 40, 10, 'ac', 5))}`)}<path d="M152 86h16" class="way hot link" pathLength="100"/>${g('who', `<circle cx="30" cy="152" r="7" class="ac"/><circle cx="296" cy="152" r="7" fill="#ff8f7a"/>${word(42, 155.500, 'You', 'tx')}${word(284, 155.500, 'Mia', 'tx end')}`)}${cursor('0,0')}${g('mia', '<path d="M0 0v13.500l3.600-3.300 2.300 5.300 2.300-1-2.300-5.200h4.900z" fill="#ff8f7a"/>')}`,
    { '.cur': '0 60,110 / 24 116,96 / 28 s.85 / 32 s1 / 60 40,74 / 100 60,110', '.mia': '0 214,110 / 26 270,96 / 62 194,74 / 100 214,110', '.nt': '0 s.2 o0 / 29 / 36 s1.1 o1 / 40 s1 / 92 / 98 o0 / 100' }, 7, 0.5],

  'call-mute': [
    `<svg x="30" y="22" width="124" height="82" viewBox="0 0 124 82"><rect width="124" height="82" rx="8" fill="#c4513f"/><path d="M28 90c0-25 13-34 34-34s34 9 34 34z" fill="#ffc27a"/><rect x="55" y="42" width="14" height="18" rx="7" fill="#ffd9b8"/><circle cx="62" cy="34" r="15" fill="#ffd9b8"/><path d="M46 35c-2-14 6-21 16-21s18 7 16 21c-3-7-8-10-16-10s-13 3-16 10z" fill="#2a1b2e"/></svg><svg x="166" y="22" width="124" height="82" viewBox="0 0 124 82"><rect width="124" height="82" rx="8" fill="#2c7f5c"/><path d="M28 90c0-25 13-34 34-34s34 9 34 34z" fill="#c8e6a0"/><rect x="55" y="42" width="14" height="18" rx="7" fill="#e8b48c"/><circle cx="62" cy="34" r="15" fill="#e8b48c"/><path d="M46 35c-2-14 6-21 16-21s18 7 16 21c-3-7-8-10-16-10s-13 3-16 10z" fill="#2a1b2e"/></svg>${g('r2', '<circle cx="136" cy="140" r="25" class="ring thin"/>')}${g('r1', '<circle cx="136" cy="140" r="19" class="ring thin"/>')}${box(121, 125, 30, 30, 'win', 15)}<path d="M136 131.500a3 3 0 0 0-3 3v5a3 3 0 0 0 6 0v-5a3 3 0 0 0-3-3zM130 139a6 6 0 0 0 12 0M136 145v3" class="stroke"/><path d="m128 132 16 16" class="slash" pathLength="100"/>${cap(166, 131, '⌃⌥M', 'cap press')}`,
    { '.r1': '0 s.9 o.9 / 8 s1.12 / 16 s.92 / 26 s1.16 / 34 s.94 / 42 s1.1 / 46 s.8 o0 / 82 / 86 s.95 o.9 / 93 s1.12 / 100 s.9', '.r2': '0 s.85 o.45 / 10 s1.14 / 20 s.86 / 30 s1.18 / 40 s.9 / 46 s.7 o0 / 82 / 88 s1.05 o.45 / 100 s.85', '.press': '0 s1 / 41 / 44 s.88 / 48 s1 / 78 / 81 s.88 / 85 s1 / 100', '.slash': '0 d100 / 44 / 49 d0 / 81 / 85 d100 / 100' }, 6.5, 0.6],

  'safe-sharing': [
    `${box(18, 18, 284, 144, 'win', 7)}${[0, 1, 2, 3].map((i) => `${box(26 + i * 62, 25, 58, 13, i ? 'card' : 'soft', 4)}${box(31 + i * 62, 30, 34, 3, i ? 'ln' : 'hd', 1.5)}`).join('')}<path d="M18 43h284" class="hair"/>${pic(34, 56, 148, 90, 'sea', 5)}${lines(196, 60, 88, 80, 86, 50)}${[1, 2, 3].map((i) => g(`v${i}`, box(26 + i * 62, 25, 58, 13, 'cover', 4))).join('')}${g('bub', `${box(196, 112, 96, 30, 'win lift', 7)}<circle cx="209" cy="127" r="5" class="ac"/>${lines(220, 122, 60, 44)}`)}${g('share', `${box(112, 146, 96, 20, 'ac', 10)}<text x="160" y="159" class="kt on">Sharing</text>`)}`,
    { '.bub': '0 20,0 o0 / 8 / 14 0,0 o1 / 30 / 38 110,0 o0 / 100', '.share': '0 0,16 o0 / 26 / 32 0,0 o1 / 90 / 97 0,16 o0 / 100', '.v1': '0 c100 / 32 / 38 c0 / 90 / 97 c100 / 100', '.v2': '0 c100 / 36 / 42 c0 / 90 / 97 c100 / 100', '.v3': '0 c100 / 40 / 46 c0 / 90 / 97 c100 / 100' }, 6.5, 0.65],

  'phone-remote': [
    `${box(24, 26, 182, 112, 'win', 8)}${pic(31, 33, 168, 98, 'dusk', 4)}<path d="M88 146h54l6 10H82z" class="card"/>${g('pl', '<path d="M106 66v32l27-16z" fill="#fff"/>')}${g('pa', '<path d="M106 66h9v32h-9zM121 66h9v32h-9z" fill="#fff"/>')}<path d="M226 92c-6-8-6-18 0-26M219 98c-11-13-11-26 0-38" class="wave ac-s stroke"/>${box(238, 32, 62, 122, 'win lift', 11)}${pic(245, 42, 48, 48, 'dusk', 6)}${lines(251, 98, 36, 24)}<circle cx="269" cy="128" r="13" class="ac"/>${g('sl', '<path d="M265.500 121.500v13l10-6.500z" fill="#fff"/>')}${g('sa', '<path d="M264.500 122h3v12h-3zM270.500 122h3v12h-3z" fill="#fff"/>')}${g('tap', '<circle cx="269" cy="128" r="13" class="ring"/>')}`,
    { '.tap': '0 s.6 o0 / 22 / 23 o1 / 32 s1.9 o0 / 64 s.6 / 65 o1 / 74 s1.9 o0 / 100', '.wave': '0 o0 / 24 / 27 o1 / 36 o0 / 66 / 69 o1 / 78 o0 / 100', '.sl': '0 o1 / 23 / 25 o0 / 65 / 67 o1 / 100', '.sa': '0 o0 / 23 / 25 o1 / 65 / 67 o0 / 100', '.pl': '0 o.95 / 28 / 31 o0 / 70 / 73 o.95 / 100', '.pa': '0 s.8 o0 / 28 / 31 s1.1 o.95 / 38 s1 / 46 o0 / 100' }, 6, 0.32],

  point: [
    `${win(18, 18, 284, 144, `${head(40, 46, 130)}${lines(40, 62, 180, 160, 100)}`)}${g('bad', '<rect x="40" y="96" width="64" height="22" fill="#8b8794"/><text x="72" y="110.500" class="kt on">Send</text>')}${g('good', `${box(40, 94, 84, 26, 'ac', 13)}<text x="82" y="111" class="kt on">Send</text>`)}${g('pin', '<circle cx="104" cy="96" r="8" class="ac glow"/><text x="104" y="99.500" class="kt on">1</text>')}${g('ask', `${box(132, 84, 150, 40, 'win lift', 8)}${word(144, 101, 'Rounder, and in', 'tx a1')}${word(144, 114, 'our violet', 'tx a2')}`)}${cursor('0,0')}`,
    { '.cur': '0 240,150 o0 / 5 o1 / 16 98,108 / 20 s.84 / 24 s1 / 36 o0 / 100', '.pin': '0 0,-14 s.4 o0 / 20 / 26 0,0 s1 o1 / 70 / 76 s.4 o0 / 100', '.ask': '0 -10,0 o0 / 26 / 32 0,0 o1 / 60 / 66 o0 / 100', '.a1': '0 c100 / 33 / 45 c0 / 100', '.a2': '0 c100 / 46 / 53 c0 / 100', '.bad': '0 o1 / 68 / 72 o0 / 98 / 100 o1', '.good': '0 s.7 o0 / 68 / 74 s1.08 o1 / 78 s1 / 97 / 100 o0' }, 7, 0.52],

  'device-mode': [
    `${[[24, 30, 118, 120, 'g0', 98], [158, 22, 78, 136, 'g1', 62], [252, 34, 46, 112, 'g2', 34]].map(([x, y, w, h, c, iw], i) => `${box(x, y, w, h, 'win lift', i ? 9 : 7)}<svg x="${x + 5}" y="${y + 7}" width="${w - 10}" height="${h - 14}" viewBox="0 0 ${w - 10} ${h - 14}">${g(`flow ${c}`, `${pic(0, 0, w - 10, (w - 10) * 0.55, 'wood', 3)}${head(0, (w - 10) * 0.55 + 6, iw * 0.7)}${lines(0, (w - 10) * 0.55 + 18, iw, iw * 0.9, iw * 0.95, iw * 0.6)}${pic(0, (w - 10) * 0.55 + 52, w - 10, (w - 10) * 0.6, 'sand', 3)}${lines(0, (w - 10) * 1.15 + 60, iw, iw * 0.9, iw * 0.95, iw * 0.6, iw, iw * 0.8)}`)}</svg>`).join('')}`,
    { '.flow': '0 0,0 / 16 / 44 0,-62 / 58 / 84 0,0 / 100' }, 6, 0.3],

  'page-check': [
    `${win(18, 18, 172, 144, `${pic(32, 42, 144, 56, 'sea', 4)}${box(32, 106, 60, 6, 'faint', 2)}${lines(32, 120, 144, 130, 80)}`)}${box(204, 30, 98, 120, 'win lift', 9)}${[0, 1, 2, 3].map((i) => `<g>${g(`i${i}`, `${i === 1 ? '<circle cx="219" cy="69" r="5" fill="#f5a524"/><path d="M219 66.500v3M219 71.400h.01" class="onw"/>' : `<circle cx="219" cy="${45 + i * 24}" r="5" fill="#2ecc8f"/><path d="m216.700 ${45.200 + i * 24} 1.700 1.700 3-3.400" class="onw"/>`}${lines(231, 41 + i * 24, [58, 50, 62, 44][i], [36, 58, 30, 52][i])}`)}</g>`).join('')}${g('aim', '<rect x="28" y="102" width="68" height="14" rx="4" class="dash warn"/>')}${g('scan', '<path d="M22 0h164" class="playhead"/>')}`,
    { '.scan': '0 0,34 o0 / 6 o1 / 40 0,156 o1 / 44 o0 / 100', '.i0': '0 -6,0 o0 / 14 / 19 0,0 o1 / 100', '.i1': '0 -6,0 o0 / 24 / 29 0,0 o1 / 60 / 100', '.i2': '0 -6,0 o0 / 34 / 39 0,0 o1 / 100', '.i3': '0 -6,0 o0 / 44 / 49 0,0 o1 / 100', '.aim': '0 s1.3 o0 / 56 / 62 s1 o1 / 72 s1.06 / 80 s1 / 94 / 100 o0' }, 6.5, 0.75],
};

// ---------------------------------------------------------------- making them move

function framesOf(script) {
  const now = { x: 0, y: 0, o: 1, s: 1, r: 0, c: null, b: null, d: null };
  const frames = script.split('/').map((part) => {
    const [at, ...rest] = part.trim().split(/\s+/);
    for (const t of rest) {
      const xy = new RegExp(`^${NUM},${NUM}$`).exec(t);
      if (xy) [now.x, now.y] = [Number(xy[1]), Number(xy[2])];
      else now[t[0]] = Number(t.slice(1));
    }
    return { at: Number(at) / 100, ...now };
  });
  const has = (k) => frames.some((f) => f[k] !== null);
  return frames.map((f) => ({
    offset: f.at,
    transform: `translate(${f.x}px, ${f.y}px) rotate(${f.r}deg) scale(${f.s})`,
    opacity: f.o,
    ...(has('c') ? { clipPath: `inset(-30% ${f.c ?? 0}% -30% -2%)` } : {}),
    ...(has('b') ? { clipPath: `inset(-2% -5% ${f.b ?? 0}% -5%)` } : {}),
    ...(has('d') ? { strokeDashoffset: (f.d ?? 0) * 1.06 } : {}),
    easing: 'cubic-bezier(0.5, 0, 0.2, 1)',
  }));
}

const calmScenes = matchMedia('(prefers-reduced-motion: reduce)');
const running = new WeakMap(); // element -> its animations
const seen = new IntersectionObserver((entries) => {
  for (const e of entries) for (const a of running.get(e.target) || []) e.isIntersecting && !calmScenes.matches ? a.play() : a.pause();
}, { threshold: 0.2 });

function scene(id) {
  const box = document.createElement('div');
  box.className = `scene scene-${id}`;
  box.setAttribute('aria-hidden', 'true');
  const made = SCENES[id];
  if (!made) return box;
  const [art, moves, seconds, still] = made;
  box.innerHTML = `<svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice">${art}</svg>`;
  const all = [];
  for (const [part, script] of Object.entries(moves)) {
    const frames = framesOf(script);
    for (const el of box.querySelectorAll(part)) {
      el.classList.add('moves');
      const a = el.animate(frames, { duration: seconds * 1000, iterations: Infinity });
      a.pause();
      a.currentTime = still * seconds * 1000;
      all.push(a);
    }
  }
  running.set(box, all);
  seen.observe(box);
  return box;
}

if (typeof module !== 'undefined') module.exports = { SCENES };
