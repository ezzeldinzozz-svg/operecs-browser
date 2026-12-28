'use strict';

// How well typed text fits a name. The search box's engine ranks everything with it (lib/search.js),
// and Step back its cards (ui/room.js), so this file runs in the main process and in the toolbar.

// 0 = not at all; the start > the start of a word > every word somewhere > inside > first letters
function matchScore(text, q) {
  const t = String(text || '').toLowerCase();
  if (!q) return 1;
  if (t.startsWith(q)) return 100 - Math.min(40, t.length - q.length) / 2;
  const at = t.indexOf(q);
  if (at > 0 && /[\s\-:/.(]/.test(t[at - 1])) return 70;
  if (at > 0) return 45;
  // several words, in any order ("tab reopen")
  if (/\s/.test(q)) {
    const words = q.split(/\s+/).filter(Boolean);
    if (words.every((w) => t.includes(w))) return words.every((w) => t.startsWith(w) || /[\s\-:/.(]/.test(t[t.indexOf(w) - 1] || '')) ? 62 : 40;
  }
  // the words' first letters ("rct" → "Reopen Closed Tab")
  const initials = t.split(/[\s\-:/.()&]+/).filter(Boolean).map((w) => w[0]).join('');
  if (q.length >= 2 && initials.startsWith(q)) return 65;
  // all of the letters in order, close together (typos and abbreviations)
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

if (typeof module !== 'undefined') module.exports = { matchScore };
