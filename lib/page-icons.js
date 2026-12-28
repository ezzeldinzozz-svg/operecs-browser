'use strict';

// The icons of the browser's own pages, drawn like the app's: a black tile, one bold white shape, and one
// violet square, which is the full stop of the logo. On a grid of 16, so that they stay sharp in a tab.
// Every page a tab can show has one here (scripts/pages-test.js checks).

const line = (d, w = 1.6) => `<path d="${d}" fill="none" stroke="#f4f4f4" stroke-width="${w}" stroke-linejoin="round"/>`;
const solid = (d) => `<path d="${d}" fill="#f4f4f4"/>`;
const dot = (x, y, s = 2.6) => `<path d="M${x} ${y}h${s}v${s}h-${s}z" fill="#c5abfe"/>`;

const SHAPES = {
  // (the O of the logo with its full stop, from brand/icon.svg)
  newtab: '<g transform="translate(1.3 10.6) scale(.081)"><path fill="#f4f4f4" fill-rule="evenodd" d="M66.5 2Q44.7 2 31.4-1.85 18.1-5.7 12.05-13.25 6-20.8 6-32T12.05-50.75Q18.1-58.3 31.4-62.15 44.7-66 66.5-66T101.6-62.15Q114.9-58.3 120.95-50.75 127-43.2 127-32T120.95-13.25Q114.9-5.7 101.6-1.85 88.3 2 66.5 2ZM66.5-17Q76.8-17 84.3-18.25 91.8-19.5 95.9-22.75 100-26 100-32T95.9-41.25Q91.8-44.5 84.3-45.75 76.8-47 66.5-47T48.45-45.75Q40.7-44.5 36.35-41.25 32-38 32-32T36.35-22.75Q40.7-19.5 48.45-18.25 56.2-17 66.5-17Z"/><path fill="#c5abfe" d="M134-15.1h25.4V0H134z"/></g>',
  settings: line('M3 5.5h4.6M11.6 5.5H13M3 10.5h1.2M7.8 10.5H13') + dot(8.2, 4.1, 2.8) + solid('M4.6 9.1h2.8v2.8H4.6z'),
  history: line('M4.2 5.4A4.6 4.6 0 1 1 3.4 8') + solid('M2.7 3.1v3.7h3.7z') + line('M8 5.2v2') + dot(6.9, 6.9, 2.4),
  bookmarks: solid('M4.2 2.8h7.6v10.6L8 10.5l-3.8 2.9z') + dot(6.7, 5, 2.6),
  downloads: line('M7 2.8v6M4 6.2l3 3 3-3M3 12.4h6.2') + dot(10.4, 10.6),
  extensions: solid('M3.2 3.2h4.2v4.2H3.2zM3.2 8.6h4.2v4.2H3.2zM8.6 8.6h4.2v4.2H8.6z') + dot(9.6, 3.2, 3.2),
  tasks: solid('M3 8.6h2.6V13H3zM6.7 5.4h2.6V13H6.7zM10.4 7h2.6v6h-2.6z') + dot(10.4, 3.2),
  focus: '<circle cx="8" cy="8" r="4.6" fill="none" stroke="#f4f4f4" stroke-width="1.7"/>' + dot(6.6, 6.6, 2.8),
  welcome: solid('M3 6.2l4.6 2.5v5L3 11.2zM13 6.2L8.4 8.7v5l4.6-2.5z') + '<path d="M8 2.4l4.7 2.6L8 7.6 3.3 5z" fill="#c5abfe"/>',
  whatsnew: solid('M6.8 3.2c.5 3.6 1.7 4.8 5 5.3-3.3.5-4.5 1.7-5 5.3-.5-3.6-1.7-4.8-5-5.3 3.3-.5 4.5-1.7 5-5.3z') + dot(10.8, 2.7),
  import: line('M5.8 8h3.6M7.6 5.4 10.2 8 7.6 10.6M9.4 3.2h3.5v9.6H9.4') + dot(2.8, 6.7),
  privacy: line('M8 2.9l4.5 1.5v3.5c0 2.6-1.8 4.4-4.5 5.4-2.7-1-4.5-2.8-4.5-5.4V4.4z') + dot(6.7, 6.3),
  licenses: line('M5.3 4.4 2.7 8l2.6 3.6M10.7 4.4 13.3 8l-2.6 3.6') + dot(6.7, 6.7),
  reader: line('M3 4.4h10M3 8h10M3 11.6h5') + dot(9.2, 10.3),
  pdf: line('M4 2.9h5.2L12 5.7v7.4H4zM8.8 3v3.1h3.1', 1.4) + dot(6.7, 7.9),
  notes: solid('M3 13l.7-3.3 6.6-6.6a.8.8 0 0 1 1.1 0l1.5 1.5a.8.8 0 0 1 0 1.1L6.3 12.3z') + dot(10.5, 10.4),
  shot: line('M3.5 6.3V3.5h2.8M9.7 3.5h2.8v2.8M12.5 9.7v2.8H9.7M6.3 12.5H3.5V9.7') + dot(6.7, 6.7),
  trails: line('M4.6 11.4V8.6Q4.6 7 6.2 7h3.6Q11.4 7 11.4 5.4V5') + solid('M3 9.9h3.2v3.2H3z') + dot(9.9, 2.9, 3),
  paper: solid('M3 3h10v2.4H3z') + dot(3, 7, 4.4) + line('M9 7.8h4M9 10.6h4', 1.5) + line('M3 12.9h10', 0.9),
  routines: solid('M4 3l7 5-7 5z') + dot(10.6, 10.4),
  join: '<g fill="none" stroke="#f4f4f4" stroke-width="1.5"><circle cx="5.9" cy="8" r="3.3"/><circle cx="10.1" cy="8" r="3.3"/></g>' + dot(6.9, 6.9, 2.2),
  guide: line('M5.2 6c0-1.7 1.2-2.7 2.8-2.7s2.8 1 2.8 2.5c0 1.8-2.8 1.8-2.8 3.9', 1.8) + dot(6.7, 10.7),
  error: solid('M6.6 2.8h2.8l-.4 6.4h-2z') + dot(6.7, 10.6),
  about: dot(6.7, 2.8) + solid('M5.2 6.6h4.1v4.6h1.5v1.9H5.2v-1.9h1.5V8.5H5.2z'),
};

// (the edge keeps the tile a tile on dark bars)
const TILE = '<rect width="16" height="16" rx="3.6" fill="#0b0910"/><rect x=".35" y=".35" width="15.3" height="15.3" rx="3.25" fill="none" stroke="#fff" stroke-opacity=".17" stroke-width=".7"/>';
const made = new Map();

// The icon of one of our own pages as a data: URL ('' for one without a tab, such as the shelf)
function pageIcon(name) {
  if (!SHAPES[name]) return '';
  if (!made.has(name)) made.set(name, `data:image/svg+xml;base64,${Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" width="64" height="64">${TILE}${SHAPES[name]}</svg>`).toString('base64')}`);
  return made.get(name);
}

module.exports = { ICONS: Object.keys(SHAPES), pageIcon };
