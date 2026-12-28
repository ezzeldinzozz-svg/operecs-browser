'use strict';

// Shared by the command palette (ui.js) and the launcher (launcher.js): ranking and icons.

// how well `q` matches `text`: 0 = not at all; whole-start > word-start > inside > initials
function palScore(text, q) {
  const t = String(text || '').toLowerCase();
  if (!q) return 1;
  if (t.startsWith(q)) return 100 - Math.min(40, t.length - q.length) / 2;
  const at = t.indexOf(q);
  if (at > 0 && /[\s\-:/.(]/.test(t[at - 1])) return 70;
  if (at > 0) return 45;
  // the words' first letters ("rct" → "Reopen Closed Tab")
  const initials = t.split(/[\s\-:/.()&]+/).filter(Boolean).map((w) => w[0]).join('');
  if (q.length >= 2 && initials.startsWith(q)) return 65;
  // all of the query's letters in order, close together (typos and abbreviations)
  if (q.length < 3) return 0;
  let i = 0;
  let first = -1;
  let last = -1;
  for (let k = 0; k < t.length && i < q.length; k++) {
    if (t[k] === q[i]) {
      if (first < 0) first = k;
      last = k;
      i++;
    }
  }
  return i === q.length && last - first < q.length * 3 ? 15 : 0;
}

const PAL_ICONS = {
  command: '<path d="m3.25 4.75 3.25 3.25-3.25 3.25M8.25 11.25h4.5"/>',
  settings: '<path d="M2.25 5h6M11.75 5h2M2.25 11h2M7.75 11h6"/><circle cx="10" cy="5" r="1.75"/><circle cx="6" cy="11" r="1.75"/>',
  replay: '<path d="M13 8a5 5 0 1 1-1.6-3.65"/><path d="M13.25 2.5v2.75H10.5M6.75 6v4l3.25-2z"/>',
  routine: '<rect x="2.25" y="3" width="3" height="3" rx=".75"/><rect x="2.25" y="10" width="3" height="3" rx=".75"/><path d="M8 4.5h5.75M8 11.5h5.75"/>',
  tab: '<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M2 6.25h12"/>',
  bookmark: '<path d="m8 2.25 1.75 3.6 3.95.55-2.87 2.77.7 3.93L8 11.23 4.47 13.1l.7-3.93L2.3 6.4l3.95-.55z"/>',
  later: '<path d="M8 4.5C6.8 3.6 5 3.25 2.5 3.25v8.5c2.5 0 4.3.35 5.5 1.25 1.2-.9 3-1.25 5.5-1.25v-8.5C11 3.25 9.2 3.6 8 4.5z"/><path d="M8 4.5V13"/>',
  history: '<circle cx="8" cy="8" r="5.75"/><path d="M8 4.9V8l2.1 1.4"/>',
  note: '<rect x="3" y="2.5" width="10" height="11" rx="1.75"/><path d="M5.75 6h4.5M5.75 9h2.75"/>',
  task: '<circle cx="8" cy="8" r="5.75"/><path d="m5.75 8.1 1.6 1.6 2.9-3.2"/>',
  search: '<circle cx="7" cy="7" r="4.25"/><path d="m13 13-2.9-2.9"/>',
};
