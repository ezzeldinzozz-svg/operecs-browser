'use strict';

// A routine as a sentence: read() finds what a sentence like "weekdays at 9, open linear.app and close
// social media until 5" asks for, and where in it each part stands; write() says a routine back in words.
// Rules only, nothing is sent anywhere. For the page (pages/routines.js) and for lib/routines.js.

(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.routineWords = make();
})(globalThis, () => {
  const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const WORK = [1, 2, 3, 4, 5];
  const ALL = [0, 1, 2, 3, 4, 5, 6];
  // sites people call by one word
  const GROUPS = {
    social: { name: 'social media', words: /social(?: media| networks?| apps?)?/, sites: ['facebook.com', 'instagram.com', 'x.com', 'twitter.com', 'tiktok.com', 'reddit.com', 'snapchat.com', 'threads.com', 'threads.net', 'bsky.app', 'pinterest.com', 'tumblr.com'] },
    video: { name: 'video sites', words: /(?:videos?|video sites|streaming|films?|movies)/, sites: ['youtube.com', 'netflix.com', 'twitch.tv', 'primevideo.com', 'disneyplus.com', 'vimeo.com', 'dailymotion.com', 'hulu.com', 'max.com'] },
    news: { name: 'news', words: /(?:the )?news(?: sites)?/, sites: ['news.google.com', 'cnn.com', 'bbc.com', 'bbc.co.uk', 'nytimes.com', 'theguardian.com', 'aljazeera.net', 'aljazeera.com', 'reuters.com', 'news.ycombinator.com', 'theverge.com'] },
    shops: { name: 'shops', words: /(?:shops?|shopping(?: sites)?|stores)/, sites: ['amazon.com', 'amazon.eg', 'amazon.ae', 'amazon.sa', 'amazon.co.uk', 'ebay.com', 'noon.com', 'aliexpress.com', 'etsy.com', 'temu.com', 'shein.com'] },
  };
  const NAMES = {
    gmail: 'https://mail.google.com/', 'google calendar': 'https://calendar.google.com/', calendar: 'https://calendar.google.com/', 'google drive': 'https://drive.google.com/', drive: 'https://drive.google.com/',
    youtube: 'https://www.youtube.com/', github: 'https://github.com/', linear: 'https://linear.app/', slack: 'https://app.slack.com/client', notion: 'https://www.notion.so/', figma: 'https://www.figma.com/files',
    whatsapp: 'https://web.whatsapp.com/', telegram: 'https://web.telegram.org/', twitter: 'https://x.com/', reddit: 'https://www.reddit.com/', instagram: 'https://www.instagram.com/', facebook: 'https://www.facebook.com/', tiktok: 'https://www.tiktok.com/',
    linkedin: 'https://www.linkedin.com/feed/', netflix: 'https://www.netflix.com/', twitch: 'https://www.twitch.tv/', spotify: 'https://open.spotify.com/', chatgpt: 'https://chatgpt.com/', claude: 'https://claude.ai/', outlook: 'https://outlook.live.com/mail/', trello: 'https://trello.com/', jira: 'https://www.atlassian.com/software/jira', amazon: 'https://www.amazon.com/',
    paper: 'browser://paper/', 'morning paper': 'browser://paper/', notes: 'browser://notes/', tasks: 'browser://tasks/',
  };
  const OURS = { paper: 'the paper', 'morning paper': 'the paper', notes: 'your notes', tasks: 'the task manager' };
  const BRANDS = { github: 'GitHub', youtube: 'YouTube', whatsapp: 'WhatsApp', tiktok: 'TikTok', linkedin: 'LinkedIn', chatgpt: 'ChatGPT' };
  const called = (name) => BRANDS[name] || name.replace(/^\w/, (c) => c.toUpperCase());
  const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pad = (n) => String(n).padStart(2, '0');
  const minutes = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
  const clock = (n) => `${pad(Math.floor((((n % 1440) + 1440) % 1440) / 60))}:${pad((((n % 1440) + 1440) % 1440) % 60)}`;
  const siteOf = (url) => { try { const u = new URL(url); return u.protocol === 'browser:' ? u.hostname : u.hostname.replace(/^www\./, ''); } catch { return ''; } };

  // "9", "9:30", "9am", "17.15" → minutes; loose: no am or pm was said
  const TIME = String.raw`(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|o['’]clock)?`;
  function timeOf(h, m, half) {
    let hour = Number(h);
    if (hour > 24 || Number(m || 0) > 59) return null;
    const said = /^[ap]/i.exec(half || '');
    if (said) hour = (hour % 12) + (said[0].toLowerCase() === 'p' ? 12 : 0);
    return { at: (hour % 24) * 60 + Number(m || 0), loose: !said && hour <= 12 && !/^0\d/.test(h) };
  }

  // known: [{ name, url }] (bookmarks, the pages you visit most); replays: [{ id, name }]; spaces: [name]
  function read(text, { known = [], replays = [], spaces = [] } = {}) {
    const out = { days: null, at: null, till: null, pages: [], these: false, block: [], quiet: false, look: null, space: null, replay: null, tidy: false, spans: [] };
    // what is understood is blanked, so that no word is read twice; the places stay as they are
    let left = text.toLowerCase();
    const take = (re, kind, fn) => {
      for (let m; (m = re.exec(left)); ) {
        const lead = (m.groups && m.groups.lead) || '';
        if (fn(m) === false) return;
        const i = m.index + lead.length;
        const n = m[0].length - lead.length;
        out.spans.push({ i, n, kind });
        left = left.slice(0, i) + '\u0000'.repeat(n) + left.slice(i + n);
        if (!re.global) return;
        re.lastIndex = 0;
      }
    };
    // names in quotes or of your own come first: "run Monday report" isn't about Mondays
    for (const r of [...replays].sort((a, b) => b.name.length - a.name.length)) take(new RegExp(String.raw`\b(?:run|replay|play|do)\s+["“”']?${escape(r.name.toLowerCase())}["“”']?`), 'replay', () => { out.replay = r.id; });
    for (const s of spaces) take(new RegExp(String.raw`\b(?:in|to|switch to|go to)\s+(?:the\s+|my\s+)?["“”']?${escape(s.toLowerCase())}["“”']?\s*(?:space|workspace)?(?![\w.])`), 'space', () => { out.space = s; });

    // ---- days
    const day = (w) => DAYS.findIndex((d) => d.toLowerCase().startsWith(w.slice(0, 3)));
    const D = '(mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?|sun)(?:day)?s?';
    const add = (list) => { out.days = [...new Set([...(out.days || []), ...list])].sort((a, b) => a - b); };
    take(/\b(?:on\s+|every\s+|all\s+)?(?:week\s?days?|work(?:ing)?\s?days?)\b/, 'days', () => add(WORK));
    take(/\b(?:on\s+|every\s+|at\s+|the\s+)*week\s?ends?\b/, 'days', () => add([0, 6]));
    take(/\b(?:every\s?day|daily|each day|every (?:morning|evening|night)|each (?:morning|evening))\b/, 'days', () => add(ALL));
    take(new RegExp(String.raw`\b(?:from\s+|on\s+|every\s+)*${D}\s*(?:to|till|until|through|[-–])\s*${D}\b`), 'days', (m) => {
      const [a, b] = [day(m[1]), day(m[2])];
      const list = [];
      for (let i = a; ; i = (i + 1) % 7) { list.push(i); if (i === b || list.length > 7) break; }
      add(list);
    });
    take(new RegExp(String.raw`\b(?:on\s+|every\s+)*${D}\b`, 'g'), 'days', (m) => add([day(m[1])]));

    // ---- times
    let [at, till] = [null, null];
    take(/\b(?:when|once|as soon as)\s+(?:i\s+(?:first\s+)?(?:open|start)|(?:the browser|operecs|it)\s+(?:opens|starts))(?:\s+(?:the browser|operecs|my computer|my mac))?|\b(?:first thing|on start(?:up)?|at startup)\b/, 'at', () => { out.at = 'start'; });
    take(new RegExp(String.raw`\b(?:from\s+|between\s+)${TIME}\s*(?:to|till|until|and|[-–])\s*${TIME}(?![\w.]*\w)`), 'at', (m) => { at = timeOf(m[1], m[2], m[3]); till = timeOf(m[4], m[5], m[6]); if (!at || !till) return false; if (at.loose && m[6] && /^p/i.test(m[6]) && at.at + 720 < till.at) at = { at: at.at + 720, loose: false }; return true; });
    take(new RegExp(String.raw`\b(?:until|till|’til|'til|til)\s+${TIME}(?![\w]*\w)`), 'till', (m) => { till = timeOf(m[1], m[2], m[3]); return !!till; });
    take(/\b(?:until|till)\s+(noon|midday|midnight|evening|tonight)\b/, 'till', (m) => { till = { at: { noon: 720, midday: 720, midnight: 0, evening: 1080, tonight: 1200 }[m[1]], loose: false }; });
    if (!at) take(new RegExp(String.raw`\b(?:at|by|from|@)\s*${TIME}(?![\w]*\w)`), 'at', (m) => { at = timeOf(m[1], m[2], m[3]); return !!at; });
    if (!at) take(/\b(?:at\s+)?(noon|midday|midnight)\b/, 'at', (m) => { at = { at: m[1] === 'midnight' ? 0 : 720, loose: false }; });
    if (!at) take(new RegExp(String.raw`(?<lead>^|[\s,])(\d{1,2})(?:(?:[:.](\d{2}))\s*(am|pm)?|\s*(am|pm))(?![\w.])`), 'at', (m) => { at = timeOf(m[2], m[3], m[4] || m[5]); return !!at; });
    const part = /\b(morning|afternoon|evening|night)s?\b/.exec(text.toLowerCase());
    if (at && at.loose) {
      const late = part ? part[1] !== 'morning' : at.at < 6 * 60; // "at 5" is hardly five in the morning
      if (late && at.at < 720) at.at += 720;
    }
    if (!at && part && out.at !== 'start') at = { at: { morning: 480, afternoon: 840, evening: 1140, night: 1320 }[part[1]], loose: false };
    if (at) out.at = clock(at.at);
    if (till) {
      if (till.loose && at && till.at <= at.at && till.at < 720) till.at += 720;
      else if (till.loose && !at && till.at < 7 * 60) till.at += 720;
      out.till = clock(till.at);
    }
    take(/\bfor\s+(an?|half an|\d+(?:[.,]5)?)\s*(hours?|hrs?|h|minutes?|mins?|m)\b/, 'till', (m) => {
      const n = /^half/.test(m[1]) ? 0.5 : /^an?$/.test(m[1]) ? 1 : Number(m[1].replace(',', '.'));
      const long = Math.round(/^h/.test(m[2]) ? n * 60 : n);
      if (out.at === 'start' || !out.at) out.long = long;
      else out.till = clock(minutes(out.at) + long);
    });

    // ---- what to do
    take(/\b(?:and\s+)?(?:put|close|clear)\s+(?:them|those|these|everything|the tabs|the pages|it)\s*(?:all\s+)?(?:away\s+)?(?:again\s+|after(?:wards?)?|at the end|when (?:it['’]s )?(?:over|done))+/, 'tidy', () => { out.tidy = true; });
    take(/\b(?:hold|no|mute|pause|silence|without|stop)\s+(?:all\s+|my\s+)?notifications?\b|\b(?:quiet(?:ly)?|do not disturb|be quiet)\b/, 'quiet', () => { out.quiet = true; });
    take(/\b(?:(?:go|turn|switch to|use|in)\s+)?(dark|light)(?:\s+(?:mode|look|theme))\b|\bgo (dark|light)\b/, 'look', (m) => { out.look = m[1] || m[2]; });
    take(/\b(?:open\s+)?(?:these|my|the|all my|all)\s+(?:open\s+)?tabs(?:\s+(?:i have\s+)?(?:open\s+)?now)?\b/, 'pages', () => { out.these = true; });

    // each site belongs to the verb before it
    const verbs = [...left.matchAll(/\b(open|show|load|start|block|close|shut|keep away|keep|hide|no|avoid|without)\b/g)].map((m) => ({ i: m.index, off: !/open|show|load|start/.test(m[1]) }));
    const off = (i) => { const v = verbs.filter((x) => x.i < i).at(-1); return !!v && v.off; };
    const found = [];
    for (const [id, g] of Object.entries(GROUPS)) take(new RegExp(String.raw`(?<lead>^|[^\w.])${g.words.source}(?![\w.]*\w)`), 'block', (m) => { if (!off(m.index + 1)) return false; found.push({ i: m.index, block: `@${id}` }); return true; });
    out.names = {}; // what the sentence called them
    const site = (m, url, name) => {
      const i = m.index + ((m.groups && m.groups.lead) || '').length;
      const away = off(i);
      found.push(away ? { i, block: siteOf(url) } : { i, page: url });
      if (name && !away) out.names[url] = name;
      out.kind = away ? 'block' : 'pages';
    };
    const each = (re, urlOf, name) => { for (let m; (m = re.exec(left)); ) { const url = urlOf(m); const lead = ((m.groups && m.groups.lead) || '').length; site(m, url, name); const [i, n] = [m.index + lead, m[0].length - lead]; out.spans.push({ i, n, kind: out.kind }); left = left.slice(0, i) + '\u0000'.repeat(n) + left.slice(i + n); } };
    each(/(?<lead>^|[\s,(])(?:https?:\/\/[^\s,]+|localhost(?::\d+)?(?:\/[^\s,]*)?|(?:[a-z0-9-]+\.)+[a-z]{2,}(?::\d+)?(?:\/[^\s,]*)?)/, (m) => {
      const raw = text.slice(m.index + m.groups.lead.length, m.index + m[0].length).replace(/[.;:!?)]+$/, '');
      return /^https?:/i.test(raw) ? raw : `${/^localhost/i.test(raw) ? 'http' : 'https'}://${raw}${raw.includes('/') ? '' : '/'}`;
    });
    const own = known.filter((k) => k.name && k.name.length > 2).map((k) => [k.name.toLowerCase(), k.url]);
    for (const [name, url] of [...own, ...Object.entries(NAMES)].sort((a, b) => b[0].length - a[0].length)) each(new RegExp(String.raw`(?<lead>^|[\s,])(?:my\s+|the\s+)?${escape(name)}(?![\w.]*\w)`), () => url, OURS[name] || called(name));
    found.sort((a, b) => a.i - b.i);
    out.pages = [...new Set(found.filter((f) => f.page).map((f) => f.page))];
    out.block = [...new Set(found.filter((f) => f.block).map((f) => f.block))];
    delete out.kind;
    out.spans.sort((a, b) => a.i - b.i);
    out.does = !!(out.pages.length || out.these || out.block.length || out.quiet || out.look || out.space || out.replay);
    return out;
  }

  // ---- and back into words

  const list = (names) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`);
  const same = (a, b) => a.length === b.length && b.every((x) => a.includes(x));
  function daysIn(days) {
    if (!days || days.length === 7) return 'Every day';
    if (same(days, WORK)) return 'Weekdays';
    if (same(days, [0, 6])) return 'Weekends';
    if (days.length === 1) return `${DAYS[days[0]]}s`;
    const week = [1, 2, 3, 4, 5, 6, 0].filter((d) => days.includes(d));
    const order = week.map((d) => (d + 6) % 7);
    if (week.length > 2 && order.at(-1) - order[0] === week.length - 1) return `${DAYS[week[0]]} to ${DAYS[week.at(-1)]}`;
    return list(week.map((d) => (week.length > 3 ? DAYS[d].slice(0, 3) : DAYS[d])));
  }
  const short = (t) => t.replace(/^0/, '');
  const whenIn = (r) => `${daysIn(r.days)}${r.at === 'start' ? ', when Operecs opens' : ` at ${short(r.at)}`}`;
  const blockName = (b) => (b[0] === '@' ? (GROUPS[b.slice(1)] || { name: b.slice(1) }).name : b);
  const sitesOf = (block) => [...new Set((block || []).flatMap((b) => (b[0] === '@' ? (GROUPS[b.slice(1)] || { sites: [] }).sites : [b])))];
  // [{ kind, text }]: what it does, in the order it does it
  function doesIn(r, { replayName = '' } = {}) {
    const out = [];
    const till = r.till ? ` until ${short(r.till)}` : r.long ? ` for ${r.long % 60 ? `${r.long} minutes` : r.long === 60 ? 'an hour' : `${r.long / 60} hours`}` : '';
    if (r.space) out.push({ kind: 'space', text: `goes to ${r.space}` });
    if (r.pages && r.pages.length) {
      const names = r.pages.map((p) => p.name || siteOf(p.url || p));
      out.push({ kind: 'pages', text: `opens ${names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : list(names)}` });
    }
    if (r.block && r.block.length) out.push({ kind: 'block', text: `keeps ${list(r.block.map(blockName))} closed${till}` });
    if (r.quiet) out.push({ kind: 'quiet', text: `holds notifications${r.block && r.block.length ? '' : till}` });
    if (r.look) out.push({ kind: 'look', text: `goes ${r.look}` });
    if (r.replay) out.push({ kind: 'replay', text: `runs ${replayName ? `“${replayName}”` : 'a recording'}` });
    if (r.tidy && till) out.push({ kind: 'tidy', text: 'puts its tabs away after' });
    return out;
  }
  // a name for one that has none
  function nameFor(r) {
    const at = r.at === 'start' ? null : minutes(r.at);
    if (r.days && same(r.days, [0, 6])) return 'Weekend';
    if (r.block && r.block.length && r.till && r.pages && r.pages.length) return 'Work';
    if (r.block && r.block.length) return 'Focus';
    if (at === null || at < 11 * 60) return 'Morning';
    if (at < 14 * 60) return 'Midday';
    if (at < 18 * 60) return 'Afternoon';
    return at < 21 * 60 ? 'Evening' : 'Night';
  }

  return { ALL, DAYS, GROUPS, WORK, blockName, clock, daysIn, doesIn, minutes, nameFor, read, short, siteOf, sitesOf, whenIn };
});
