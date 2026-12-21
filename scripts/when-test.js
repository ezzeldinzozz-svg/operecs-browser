'use strict';

// The times in tasks ("tomorrow at 3"): node scripts/when-test.js

const { parse } = require('../lib/when');

const NOW = new Date(2026, 11, 21, 14, 10); // a Monday afternoon
const CASES = [
  ['call Anna tomorrow at 3', 'call Anna', '2026-12-22 15:00'],
  ['tomorrow call Anna', 'call Anna', '2026-12-22 09:00'],
  ['call Anna at 9', 'call Anna', '2026-12-21 21:00'],
  ['call Anna at 9am', 'call Anna', '2026-12-22 09:00'],
  ['call Anna at 3', 'call Anna', '2026-12-21 15:00'],
  ['call Anna at 2', 'call Anna', '2026-12-22 14:00'],
  ['stand-up at 09:30', 'stand-up', '2026-12-22 09:30'],
  ['dinner 7.30pm on friday', 'dinner', '2026-12-25 19:30'],
  ['dinner friday at 8 in the evening', 'dinner', '2026-12-25 20:00'],
  ['pay rent on 1 january', 'pay rent', '2027-01-01 09:00'],
  ['party dec 31st at 22:00', 'party', '2026-12-31 22:00'],
  ['trip 5 may 2027', 'trip', '2027-05-05 09:00'],
  ['stretch in 20 minutes', 'stretch', '2026-12-21 14:30'],
  ['check oven in half an hour', 'check oven', '2026-12-21 14:40'],
  ['review in 2 weeks', 'review', '2027-01-04 09:00'],
  ['monday plan the week', 'plan the week', '2026-12-28 09:00'],
  ['see dentist next friday', 'see dentist', '2027-01-01 09:00'],
  ['report next week', 'report', '2026-12-28 09:00'],
  ['movie tonight', 'movie', '2026-12-21 20:00'],
  ['water plants today', 'water plants', '2026-12-21 18:00'],
  ['call mum this evening', 'call mum', '2026-12-21 18:00'],
  ['run tomorrow morning', 'run', '2026-12-22 09:00'],
  ['gym on wed', 'gym', '2026-12-23 09:00'],
  ['submit form, tomorrow at 17:00!', 'submit form!', '2026-12-22 17:00'],
  // no time in these: words that only look like one
  ['buy sun cream', 'buy sun cream', null],
  ['buy 3 lemons', 'buy 3 lemons', null],
  ['read chapter 3.15', 'read chapter 3.15', null],
  ['march for peace', 'march for peace', null],
  ['look at 5 euros offer', 'look at 5 euros offer', null],
  ['meeting on 31 february', 'meeting on 31 february', null],
  ['tomorrow', 'tomorrow', '2026-12-22 09:00'],
  ['', '', null],
];
const show = (t) => {
  if (t === null) return null;
  const d = new Date(t);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
};
let failures = 0;
for (const [said, text, due] of CASES) {
  const r = parse(said, NOW);
  const ok = r.text === text && show(r.due) === due;
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} "${said}"${ok ? '' : ` — got "${r.text}" ${show(r.due)}, wanted "${text}" ${due}`}`);
}
console.log(failures ? `\n${failures} check(s) failed.` : '\nAll time checks passed.');
process.exit(failures ? 1 : 0);
