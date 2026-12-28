'use strict';

// Time machine: the tape under the room of Step back (room.js). Drag it, or swipe sideways, and the room
// shows the pages that were open then. lib/timeline.js wrote down what was open and what was in front.
//
// The tape only runs while somebody was looking: time away is a short notch. A place on it is a number
// of pixels, 0 now and negative before, so older days can be added without moving anything.

const past = (() => {
  const tape = $('room-tape');
  const tip = $('room-tip');
  const cx = tape.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const MINUTE = 60000;
  const DAY = 86400000;
  const PAUSE = 10 * MINUTE; // nobody looking for this long is a notch
  const NOTCH = 22;
  const STEP = 6; // px per bar
  const TALL = 36; // px of the highest bar

  let host = null; // what the room does for us: show(list), now(), run()
  let ready = null; // the first days are loaded
  let all = new Map(); // stretch id -> stretch
  let looks = []; // [time, stretch id], oldest first
  let seen = new Map(); // tab key -> [times it was looked at]
  let icons = {};
  let colors = {}; // site -> its icon's color
  let begun = 0; // how far back is loaded, and how far there is
  let first = 0;
  let loading = false;
  let nowAt = 0;
  let zoom = 4; // px per minute
  let parts = []; // stretches of use, latest first: { t0, t1, x0, x1 }
  let bars = new Map(); // bar number -> { n, color, look }
  let pos = 0;
  let vel = 0;
  let goal = null;
  let held = null;
  let on = false;
  let space = null; // the space chosen at the foot, else the one that was in front
  let shown = ''; // what the room shows, so it's only told about changes
  let moment = null;
  let words = ''; // looked for: lights up when it was open
  let hover = null;
  let width = 0;
  const cache = new Map(); // stretch id -> picture

  // ---------------------------------------------------------------- what is known

  async function open(run) {
    host = run;
    all = new Map();
    looks = [];
    seen = new Map();
    bars = new Map();
    [pos, vel, goal, on, space, shown, words] = [0, 0, null, false, null, '', ''];
    ready = load();
    await ready;
  }

  async function load() {
    if (loading) return;
    loading = true;
    const d = await api.roomPast(begun && all.size ? begun : 0).catch(() => null);
    loading = false;
    if (!d) return;
    if (!all.size) nowAt = d.now;
    begun = d.from;
    first = d.first;
    for (const s of d.stretches) all.set(s.id, s);
    looks = [...d.looks, ...looks];
    seen = new Map();
    for (const [t, id] of looks) {
      const s = all.get(id);
      if (s) (seen.get(s.key) || seen.set(s.key, []).get(s.key)).push(t);
    }
    Object.assign(icons, d.icons);
    for (const [site, icon] of Object.entries(d.icons)) if (icon && !colors[site]) colorOf(site, icon);
    measure();
    if (host) host.run();
  }

  // The liveliest color of a site's icon.
  async function colorOf(site, icon) {
    colors[site] = 'wait';
    const img = new Image();
    img.src = icon;
    await img.decode().catch(() => {});
    delete colors[site];
    if (!img.naturalWidth) return;
    const c = new OffscreenCanvas(8, 8).getContext('2d', { willReadFrequently: true });
    c.drawImage(img, 0, 0, 8, 8);
    const px = c.getImageData(0, 0, 8, 8).data;
    let best = null;
    for (let i = 0; i < px.length; i += 4) {
      if (px[i + 3] < 160) continue;
      const [r, g, b] = [px[i], px[i + 1], px[i + 2]];
      const life = Math.max(r, g, b) - Math.min(r, g, b);
      if (!best || life > best.life) best = { life, r, g, b };
    }
    if (best && best.life > 40) colors[site] = `rgb(${best.r}, ${best.g}, ${best.b})`;
    bars.clear();
    if (host) host.run();
  }

  function measure() {
    parts = [];
    bars.clear();
    // when somebody was looking, latest first
    let end = nowAt;
    for (let i = looks.length - 1; i >= 0; i--) {
      const [t, id] = looks[i];
      if (id) {
        const last = parts[parts.length - 1];
        if (last && last.t0 - end < PAUSE) last.t0 = t;
        else if (end > t) parts.push({ t0: t, t1: end });
      }
      end = t;
    }
    let x = 0;
    for (const p of parts) {
      p.x1 = x;
      p.x0 = x - Math.max(6, ((p.t1 - p.t0) / MINUTE) * zoom);
      x = p.x0 - NOTCH;
    }
  }

  const farthest = () => (parts.length ? parts[parts.length - 1].x0 : 0);
  // (the last second of a stretch of use isn't its end: that's when everything was closed)
  function timeAt(x) {
    for (const p of parts) {
      if (x >= p.x0) return Math.min(p === parts[0] ? p.t1 : p.t1 - 1000, p.t0 + ((x - p.x0) / (p.x1 - p.x0)) * (p.t1 - p.t0));
    }
    return parts.length ? parts[parts.length - 1].t0 : nowAt;
  }
  function xAt(t) {
    for (const p of parts) if (t >= p.t0) return t >= p.t1 ? p.x1 : p.x0 + ((t - p.t0) / (p.t1 - p.t0)) * (p.x1 - p.x0);
    return farthest();
  }

  const openAt = (s, t) => s.start <= t && (s.end === null || s.end > t);
  function lookAt(t) {
    let [a, b] = [0, looks.length - 1];
    let found = -1;
    while (a <= b) {
      const m = (a + b) >> 1;
      if (looks[m][0] <= t) [found, a] = [m, m + 1];
      else b = m - 1;
    }
    while (found >= 0 && !all.has(looks[found][1])) found--;
    return found < 0 ? null : all.get(looks[found][1]);
  }

  // The room as it was: its cards, and the spaces there were.
  function roomAt(t) {
    const front = lookAt(t);
    const then = [...all.values()].filter((s) => openAt(s, t) && (!front || s.win === front.win));
    const spaces = new Map();
    for (const s of then) if (!s.pinned) spaces.set(s.space, (spaces.get(s.space) || 0) + 1);
    const here = space && spaces.has(space) ? space : front ? front.space : [...spaces.keys()][0];
    const list = then.filter((s) => s.pinned || s.space === here).map((s) => {
      const times = seen.get(s.key) || [];
      let at = s.start;
      for (let i = times.length - 1; i >= 0; i--) if (times[i] <= t) {
        at = times[i];
        break;
      }
      return { ...s, seen: front && s.id === front.id ? t : at };
    });
    return { t, list, spaces, here };
  }

  // ---------------------------------------------------------------- words

  const clock = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  const midnight = (t) => new Date(t).setHours(0, 0, 0, 0);
  function dayOf(t, long = false) {
    const days = Math.round((midnight(nowAt) - midnight(t)) / DAY);
    if (!days) return 'Today';
    if (days === 1) return 'Yesterday';
    return new Date(t).toLocaleDateString([], days < 7 ? { weekday: 'long' } : { weekday: long ? 'long' : 'short', day: 'numeric', month: long ? 'long' : 'short' });
  }
  const label = (t) => `${dayOf(t)}, ${clock(t)}`;

  // "yesterday 3pm", "monday", "2 hours ago", "dec 24" → a time before now, or null
  function timeOf(input) {
    const text = String(input).toLowerCase().replace(/\s+/g, ' ').trim();
    const now = new Date();
    let m = /^(\d{1,3}|an?|half an) ?(m|min|mins|minutes?|h|hrs?|hours?|d|days?|w|weeks?) ago$/.exec(text);
    if (m) {
      const n = /^half/.test(m[1]) ? 0.5 : /^a/.test(m[1]) ? 1 : Number(m[1]);
      return Date.now() - n * { m: MINUTE, h: 60 * MINUTE, d: DAY, w: 7 * DAY }[m[2][0]];
    }
    const day = (back) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - back);
    const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
    const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    let rest = text;
    let date = null;
    let hour = null;
    const take = (re) => {
      const r = re.exec(rest);
      if (r) rest = `${rest.slice(0, r.index)} ${rest.slice(r.index + r[0].length)}`.trim();
      return r;
    };
    if (take(/^last night\b/)) [date, hour] = [day(1), 21];
    else if (take(/^yesterday\b/)) date = day(1);
    else if (take(/^(today|this)\b/)) date = day(0);
    else if ((m = take(/^(?:last |on )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b/))) date = day((now.getDay() - DAYS.indexOf(m[1]) + 7) % 7 || 7);
    else if ((m = take(/^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{1,2})(?:st|nd|rd|th)?\b/)) || (m = take(/^(\d{1,2})(?:st|nd|rd|th)? (jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/))) {
      const [mon, d] = /^\d/.test(m[1]) ? [m[2], m[1]] : [m[1], m[2]];
      date = new Date(now.getFullYear(), MONTHS.indexOf(mon), Number(d));
      if (date > now) date.setFullYear(date.getFullYear() - 1);
    }
    if (!date) return null;
    if ((m = take(/\b(morning|noon|afternoon|evening|night)\b/))) hour = { morning: 9, noon: 12, afternoon: 15, evening: 19, night: 22 }[m[1]];
    if ((m = take(/(?:\bat )?\b(\d{1,2})(?:[:.](\d{2}))? ?(am|pm)?\b/))) {
      hour = Number(m[1]);
      if (hour > 23) return null;
      if (m[3]) hour = (hour % 12) + (m[3] === 'pm' ? 12 : 0);
      else if (hour && hour < 8) hour += 12; // "yesterday at 3" is the afternoon
      hour += Number(m[2] || 0) / 60;
    }
    if (rest.replace(/\b(at|in|the)\b/g, '').trim()) return null; // it says something else as well
    const t = date.getTime() + (hour ?? 12) * 60 * MINUTE;
    return t < Date.now() ? t : null;
  }

  // ---------------------------------------------------------------- moving

  // Called for every frame of the room; true while something moves.
  function step(dt) {
    let moving = false;
    if (held) {
      moving = true;
    } else if (goal !== null) {
      const k = calm.matches ? 1 : 1 - Math.exp(-dt * 9);
      pos += (goal - pos) * k;
      if (Math.abs(goal - pos) < 0.4) [pos, goal] = [goal, null];
      moving = true;
    } else if (Math.abs(vel) > 4) {
      pos += vel * dt;
      vel *= Math.exp(-dt * 3.4);
      moving = true;
    } else vel = 0;
    const end = farthest();
    if (pos > 0) pos = held ? pos * 0.4 : 0; // a little give at both ends
    if (pos < end && !loading) {
      if (begun > first + 1000) load();
      else pos = held ? end + (pos - end) * 0.4 : end;
    }
    if (pos < end + innerWidth && begun > first + 1000 && !loading && all.size) load();
    tell();
    draw();
    return moving;
  }

  function tell() {
    const away = pos < -3 && parts.length > 0;
    if (!away) {
      if (on) {
        on = false;
        [shown, moment, space] = ['', null, null];
        light(null);
        host.now();
      }
      return;
    }
    const t = timeAt(pos);
    on = true;
    const r = roomAt(t);
    moment = r;
    light(t);
    const sig = `${r.here}|${r.list.map((s) => s.id).join()}|${r.list.reduce((a, s) => (s.seen > a.seen ? s : a), { seen: 0 }).id}`;
    const changed = sig !== shown;
    shown = sig;
    host.show(r, changed, speed());
  }
  const speed = () => (held ? Math.abs(held.v) : goal !== null ? Math.abs(goal - pos) * 9 : Math.abs(vel));

  const glide = (x) => {
    goal = Math.max(farthest(), Math.min(0, x));
    vel = 0;
    host.run();
  };
  const home = () => glide(0);
  async function go(t) {
    await ready;
    while (t < begun && begun > first + 1000) await load();
    glide(xAt(t));
  }
  // The nearest change of the room before or after this moment.
  function hop(by, day = false) {
    const t = timeAt(goal ?? pos);
    if (day) return go(by < 0 ? midnight(t) - 1 : Math.min(nowAt, midnight(t) + DAY + 12 * 60 * MINUTE));
    let best = by < 0 ? parts.length && parts[parts.length - 1].t0 : nowAt;
    for (const s of all.values()) for (const at of [s.start, s.end]) {
      if (at === null) continue;
      if (by < 0 ? at < t - 20000 && at > best : at > t + 20000 && at < best) best = at;
    }
    glide(best === nowAt ? 0 : xAt(best) + (by < 0 ? -1 : 1));
  }

  // The light of that time of day, on the floor of the room and in the air.
  const SKY = [ // hour, then low and high for dark, low and high for light
    [0, [22, 24, 66], [9, 9, 26], [205, 206, 232], [226, 227, 243]],
    [5, [40, 30, 78], [14, 11, 34], [216, 206, 232], [233, 228, 245]],
    [7, [98, 48, 60], [30, 18, 36], [250, 214, 200], [252, 236, 230]],
    [10, [38, 52, 84], [15, 19, 32], [208, 226, 246], [238, 245, 252]],
    [15, [48, 46, 66], [18, 17, 28], [226, 226, 240], [245, 244, 250]],
    [18, [112, 58, 34], [36, 20, 26], [252, 218, 184], [253, 239, 224]],
    [20, [66, 32, 80], [22, 13, 36], [230, 206, 234], [241, 230, 245]],
    [24, [22, 24, 66], [9, 9, 26], [205, 206, 232], [226, 227, 243]],
  ];
  let lit = '';
  function light(t) {
    const floor = $('room-light');
    if (t === null) {
      floor.style.removeProperty('--room-low');
      floor.style.removeProperty('--room-high');
      return void (lit = '');
    }
    const d = new Date(t);
    const h = d.getHours() + d.getMinutes() / 60;
    const i = SKY.findIndex((s) => s[0] > h) - 1;
    const [a, b] = [SKY[i], SKY[i + 1]];
    const f = (h - a[0]) / (b[0] - a[0]);
    const mix = (k) => `rgb(${a[k].map((v, n) => Math.round(v + (b[k][n] - v) * f)).join(', ')})`;
    const [low, high] = dark.matches ? [mix(1), mix(2)] : [mix(3), mix(4)];
    if (lit === low + high) return;
    lit = low + high;
    floor.style.setProperty('--room-low', low);
    floor.style.setProperty('--room-high', high);
  }

  // ---------------------------------------------------------------- drawing

  function bar(n) {
    let b = bars.get(n);
    if (b) return b;
    const x = -(n + 0.5) * STEP;
    const p = parts.find((q) => x >= q.x0 && x <= q.x1);
    if (!p) b = { n: 0 };
    else {
      const t = timeAt(x);
      const s = lookAt(t);
      let count = 0;
      for (const o of all.values()) if (openAt(o, t)) count++;
      const own = s && colors[s.site] && colors[s.site] !== 'wait' ? colors[s.site] : '';
      b = { n: count, color: own, look: s, t };
    }
    bars.set(n, b);
    return b;
  }
  const matches = (t) => {
    for (const s of all.values()) if (openAt(s, t) && `${s.title} ${s.site}`.toLowerCase().includes(words)) return true;
    return false;
  };

  const headAt = () => {
    const far = Math.min(1, -Math.min(0, pos) / 420);
    const ease = far * far * (3 - 2 * far);
    return (width - 44) * (1 - ease) + (width / 2) * ease;
  };

  let style = null;
  function draw() {
    const W = tape.clientWidth;
    const H = tape.clientHeight;
    if (!W) return;
    const px = Math.min(2, devicePixelRatio);
    if (tape.width !== Math.round(W * px) || tape.height !== Math.round(H * px)) {
      tape.width = Math.round(W * px);
      tape.height = Math.round(H * px);
      style = null;
    }
    width = W;
    style ||= getComputedStyle(tape);
    const fg = style.getPropertyValue('--fg').trim();
    const quiet = style.getPropertyValue('--quiet').trim();
    const violet = style.getPropertyValue('--violet').trim();
    cx.setTransform(px, 0, 0, px, 0, 0);
    cx.clearRect(0, 0, W, H);
    const head = headAt();
    const base = H - 20;
    const to = Math.ceil((head - pos) / STEP) + 1;
    const least = farthest();
    for (let n = Math.max(0, Math.floor((head - pos - W) / STEP)); n < to; n++) {
      const x = -(n + 1) * STEP - pos + head;
      if (x < -STEP || x > W || -(n + 1) * STEP < least - STEP) continue;
      const b = bar(n);
      const near = Math.max(0, 1 - Math.abs(x + 2 - head) / 110);
      const lens = near * near * (3 - 2 * near);
      const edge = Math.max(0, Math.min(1, x / 90));
      if (!b.n) {
        cx.globalAlpha = 0.28 * edge;
        cx.fillStyle = quiet;
        cx.fillRect(x + 1, base - 2, 2, 2);
        continue;
      }
      const hit = words && (b.hit?.[0] === words ? b.hit : (b.hit = [words, matches(b.t)]))[1];
      const h = (6 + (TALL - 6) * (1 - Math.exp(-b.n / 11))) * (1 + lens * 0.34);
      cx.globalAlpha = edge * (words ? (hit ? 1 : 0.14) : 0.46 + lens * 0.54);
      cx.fillStyle = words && hit ? violet : b.color || (dark.matches ? '#6c6678' : '#a7a2b2');
      cx.beginPath();
      cx.roundRect(x, base - h, 4, h, 1.4);
      cx.fill();
    }
    labels(head, base, fg, quiet, W);
    // where we are
    cx.globalAlpha = 1;
    cx.fillStyle = on ? fg : quiet;
    cx.fillRect(head - 0.75, on ? 0 : 10, 1.5, base - (on ? 0 : 10));
    cx.fillStyle = violet;
    cx.fillRect(head - 3.5, base - 3.5, 7, 7);
  }

  function labels(head, base, fg, quiet, W) {
    cx.textBaseline = 'alphabetic';
    const y = base + 15;
    let edge = W + 8; // the left edge of what was written last, coming from the right
    let day = null;
    const put = (x, words2, strong) => {
      cx.font = strong ? '500 11.5px Outfit, sans-serif' : '10px "Azeret Mono", monospace';
      const w = cx.measureText(words2).width;
      if (strong) x = Math.min(x, W - w - 8); // the last day's name is never cut off
      if (x + w > edge - 14 || x < 6) return;
      cx.globalAlpha = Math.min(1, Math.max(0.15, x / 60)) * (strong ? 0.95 : 0.8);
      cx.fillStyle = strong ? fg : quiet;
      cx.fillText(words2, x, y);
      edge = x;
    };
    const sx = (t) => xAt(t) - pos + head;
    // where each day begins; the day at the left edge stays there while it lasts
    const days = [];
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      for (let t = p.t0; ; t = midnight(t) + DAY + 1) {
        if (t > p.t1) break;
        const d = midnight(t);
        if (d !== day) days.push({ d, x: sx(t), t });
        day = d;
      }
    }
    const marks = days.map((d, i) => ({ x: Math.max(d.x, Math.min(16, (days[i + 1] ? days[i + 1].x : Infinity) - 90)), text: dayOf(d.t), strong: true, from: d.x, to: days[i + 1] ? days[i + 1].x : Infinity })).filter((m) => m.to > 0 && m.from < W);
    for (const p of parts) {
      if (p.x1 - pos + head < 0) break;
      if (p.x0 - pos + head > W) continue;
      const every = zoom > 5 ? 30 : zoom > 1.6 ? 60 : 180;
      for (let t = Math.ceil(p.t0 / (every * MINUTE)) * every * MINUTE; t < p.t1; t += every * MINUTE) {
        const x = sx(t);
        if (x > 0 && x < W && !marks.some((m) => m.strong && Math.abs(m.x + 30 - x) < 62)) marks.push({ x, text: clock(t).replace(/:00(?= ?[AP]M)/i, '') });
      }
    }
    for (const m of marks.sort((a, b) => b.x - a.x)) put(m.x, m.text, m.strong);
  }

  // ---------------------------------------------------------------- hands

  tape.addEventListener('mousedown', (e) => e.preventDefault()); // the box keeps the keyboard
  tape.addEventListener('pointerdown', (e) => {
    if (e.button || !parts.length) return;
    tape.setPointerCapture(e.pointerId);
    held = { x: e.clientX, from: pos, head: headAt(), v: 0, last: [e.clientX, performance.now()], moved: false };
    goal = null;
    vel = 0;
    host.run();
  });
  tape.addEventListener('pointermove', (e) => {
    if (!held) return point(e);
    const dx = e.clientX - held.x;
    if (Math.abs(dx) > 3) held.moved = true;
    if (!held.moved) return;
    tip.hidden = true;
    const t = performance.now();
    held.v = held.v * 0.6 + ((held.last[0] - e.clientX) / Math.max(1, t - held.last[1])) * 1000 * 0.4;
    held.last = [e.clientX, t];
    pos = held.from - dx;
    host.run();
  });
  const drop = (e) => {
    if (!held) return;
    const h = held;
    held = null;
    if (!h.moved) return glide(pos + e.clientX - h.head);
    vel = performance.now() - h.last[1] < 80 ? Math.max(-6000, Math.min(6000, h.v)) : 0;
    host.run();
  };
  tape.addEventListener('pointerup', drop);
  tape.addEventListener('pointercancel', drop);
  tape.addEventListener('pointerleave', () => ((tip.hidden = true), (hover = null)));

  // Pointing at the tape says what was in front then.
  function point(e) {
    const x = pos + e.clientX - headAt();
    const p = x <= 0 && parts.find((q) => x >= q.x0 && x <= q.x1);
    if (!p) return void (tip.hidden = true);
    const t = timeAt(x);
    const s = lookAt(t);
    hover = t;
    const name = document.createElement('b');
    name.textContent = s ? s.title || s.site : '';
    const icon = s && icons[s.site] ? document.createElement('img') : null;
    if (icon) icon.src = icons[s.site];
    tip.replaceChildren(...(icon ? [icon] : []), name, el('small', '', label(t)));
    tip.hidden = false;
    const w = tip.offsetWidth;
    tip.style.left = `${Math.max(12, Math.min(innerWidth - w - 12, e.clientX - w / 2))}px`;
  }

  let rested = null;
  function swipe(dx) {
    if (!parts.length) return;
    goal = null;
    vel = 0;
    pos += dx;
    clearTimeout(rested);
    rested = setTimeout(() => pos > -30 && pos < 0 && home(), 160);
    host.run();
  }
  function stretchTape(by, at) { // a pinch on the tape, or ⌘ and the wheel
    const t = timeAt(pos + at - headAt());
    const x = at - headAt();
    zoom = Math.max(0.5, Math.min(14, zoom * Math.exp(-by * 0.012)));
    measure();
    pos = Math.min(0, xAt(t) - x);
    if (!on && pos > -3) pos = 0;
    host.run();
  }

  // ---------------------------------------------------------------- pictures

  async function pictures(ids) {
    const missing = ids.filter((id) => !cache.has(id));
    if (missing.length) {
      for (const p of await api.roomPastPictures(missing)) cache.set(p.id, p);
      for (const id of missing) if (!cache.has(id)) cache.set(id, null);
      while (cache.size > 160) cache.delete(cache.keys().next().value);
    }
    return ids.map((id) => cache.get(id)).filter(Boolean);
  }

  return {
    clock, dayOf, go, home, hop, icons: () => icons, label, open, pictures, step, stretchTape, swipe, timeOf,
    look: (text) => ((words = text.length > 1 ? text.toLowerCase() : ''), host && host.run()),
    inSpace: (name) => ((space = name), (shown = ''), host.run()),
    reset: () => ([pos, vel, goal, on, shown, space, moment] = [0, 0, null, false, '', null, null], light(null), (tip.hidden = true)),
    restyle: () => (style = null),
    get on() { return on; },
    get moment() { return moment; },
    get state() { return { on, pos, goal, zoom, parts: parts.length, stretches: all.size, at: on ? timeAt(pos) : null, cards: moment ? moment.list.length : 0, begun, first }; },
  };
})();
