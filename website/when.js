// Made from lib/when.js by scripts/website-changes.js: change it there.
(() => {
'use strict';

// "call Anna tomorrow at 3" → { text: 'call Anna', due: a time }. Plain rules, nothing leaves the
// computer. No other file is needed, so it can be tested alone (scripts/when-test.js).

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONTH = '(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)';
const PARTS = { morning: 9, noon: 12, afternoon: 14, evening: 18, tonight: 20, night: 20, midnight: 24 };
const DEFAULT_HOUR = 9;

function parse(input, now = new Date()) {
  let text = ` ${String(input || '').replace(/\s+/g, ' ').trim()} `;
  // takes the first match out of the text
  const take = (re) => {
    const m = re.exec(text);
    if (m) text = `${text.slice(0, m.index)} ${text.slice(m.index + m[0].length)}`;
    return m;
  };
  const day = (offset) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  const done = (due) => ({ text: text.replace(/\s+/g, ' ').replace(/\s+([,.!?])/g, '$1').replace(/,+([.!?])/g, '$1').replace(/[\s,]+$/, '').trim() || String(input).trim(), due });

  let m = take(/ in (\d{1,3}|an?|half an?) ?(minutes?|mins?|hours?|hrs?|h|days?|weeks?|months?)(?= |[,.!?])/i);
  let date = null;
  if (m) {
    const n = /^half/i.test(m[1]) ? 0.5 : /^a/i.test(m[1]) ? 1 : Number(m[1]);
    const unit = m[2].toLowerCase()[0] === 'm' && /^mo/i.test(m[2]) ? 'month' : m[2].toLowerCase()[0];
    if (unit === 'm') return done(now.getTime() + n * 60000);
    if (unit === 'h') return done(now.getTime() + n * 3600000);
    date = unit === 'month' ? new Date(now.getFullYear(), now.getMonth() + n, now.getDate()) : day(Math.round(n * (unit === 'w' ? 7 : 1)));
  }

  let hour = null;
  let minute = 0;
  let exact = false; // am/pm or 24-hour: no guessing
  const clock = (h, min, half) => {
    h = Number(h);
    if (h > 24 || Number(min || 0) > 59 || (half && (h < 1 || h > 12))) return false;
    hour = half ? (h % 12) + (/^p/i.test(half) ? 12 : 0) : h;
    minute = Number(min || 0);
    exact = !!half || h > 12 || h === 0;
    return true;
  };
  const time = [
    / (?:at |by |@ ?)?(\d{1,2})[:.](\d{2}) ?([ap])\.?m\.?(?= |[,.!?])/i,
    / (?:at |by |@ ?)?(\d{1,2}):(\d{2})()(?= |[,.!?])/i,
    / (?:at |by |@ ?)?(\d{1,2})() ?([ap])\.?m\.?(?= |[,.!?])/i,
    / (?:at |@ ?)(\d{1,2})()()(?= (?!(?:st|nd|rd|th|percent|%|euros?|dollars?|people)\b)|[,.!?])/i,
  ];
  for (const re of time) {
    const before = text;
    m = take(re);
    if (!m) continue;
    if (clock(m[1], m[2], m[3])) {
      if (/^0\d$/.test(m[1])) exact = true; // 09:00
      break;
    }
    text = before;
  }

  if (!date) {
    if (take(/ (?:the )?day after tomorrow(?= |[,.!?])/i)) date = day(2);
    else if (take(/ (?:tomorrow|tmrw|tmr)(?= |[,.!?])/i)) date = day(1);
    else if (take(/ today(?= |[,.!?])/i)) date = day(0);
    else if (take(/ next week(?= |[,.!?])/i)) date = day(((8 - now.getDay()) % 7) || 7);
  }
  const whole = text;
  if (!date && (m = take(new RegExp(` (?:on )?(?:(\\d{1,2})(?:st|nd|rd|th)?(?: of)? ${MONTH}|${MONTH} (\\d{1,2})(?:st|nd|rd|th)?)(?:,? (20\\d\\d))?(?= |[,.!?])`, 'i')))) {
    const month = MONTHS.indexOf((m[2] || m[3]).slice(0, 3).toLowerCase());
    const n = Number(m[1] || m[4]);
    const at = new Date(Number(m[5]) || now.getFullYear(), month, n);
    if (at.getDate() === n) {
      date = at;
      if (!m[5] && at < day(0)) date = new Date(now.getFullYear() + 1, month, n);
    } else text = whole; // 31 February
  }
  // full names anywhere; "sun" and "sat" are words too, so short ones need "on"/"next" or the end
  if (!date && (m = take(/ (?:(on|next|this) )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)(?= |[,.!?])/i) || take(/ (on|next|this) (sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat)(?= |[,.!?])/i) || take(/()? (sun|mon|tue|tues|wed|thu|thur|thurs|fri|sat) $/i))) {
    const to = DAYS.findIndex((d) => d.startsWith(m[2].toLowerCase().slice(0, 3)));
    let ahead = (to - now.getDay() + 7) % 7 || 7;
    // "next Friday" is the one of next week (weeks start on Monday)
    const left = (7 - now.getDay()) % 7; // days until this week's Sunday
    if (/^next$/i.test(m[1] || '') && ahead <= left) ahead += 7;
    date = day(ahead);
  }

  m = take(/ (?:in the |this |at |by )?(morning|noon|afternoon|evening|tonight|night|midnight)(?= |[,.!?])/i);
  if (m) {
    const part = m[1].toLowerCase();
    if (hour === null) {
      hour = PARTS[part];
      exact = true;
    } else if (!exact && hour < 12 && !['morning', 'noon', 'midnight'].includes(part)) {
      hour += 12;
      exact = true;
    } else if (part === 'morning') exact = true;
    if (!date && (part === 'tonight' || part !== 'morning')) date = hour === 24 || new Date(day(0)).setHours(hour, minute) > now.getTime() ? day(0) : null;
  }
  if (!date && hour === null) return done(null);

  const at = (d, h) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, minute).getTime();
  if (date) {
    const today = date.getTime() === day(0).getTime();
    if (hour === null) {
      // "today" alone: this evening, or in an hour when it's late
      return done(today ? Math.max(at(date, 18), now.getTime() + 3600000) : at(date, DEFAULT_HOUR));
    }
    let h = hour;
    if (!exact && h < 12 && (h < 7 || (today && at(date, h) <= now.getTime()))) h += 12;
    const due = at(date, h);
    return done(due > now.getTime() || !today ? due : now.getTime() + 3600000);
  }
  // only a time: the next one there is ("at 9" in the afternoon is 21:00)
  const tries = exact || hour >= 12 ? [hour] : hour < 7 ? [hour + 12] : [hour, hour + 12];
  for (const d of [0, 1]) for (const h of tries) if (at(day(d), h) > now.getTime() && (d === 0 || h === tries[0])) return done(at(day(d), h));
  return done(at(day(1), tries[0]));
}

window.operecsWhen = (text) => parse(text);
})();
