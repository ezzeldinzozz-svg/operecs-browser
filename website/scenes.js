/* The landing page's four big pieces: Step back and Time machine (#back), the shared space (#together),
   live pieces (#pieces) and the burner tab (#burner). Each only works while it can be seen; with reduced
   motion they stand still. The pages in them are drawn by pictures.js. */
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const part = (p, a, b) => clamp((p - a) / (b - a)); // how far p is between a and b
  const smooth = (t) => t * t * (3 - 2 * t);
  const inOut = (t) => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
  const make = (tag, className, html = '') => Object.assign(document.createElement(tag), { className, innerHTML: html });
  const PICS = window.operecsPictures;

  // Calls draw(now) every frame while the element is near the screen.
  function whileSeen(el, draw) {
    let seen = false;
    const loop = (now) => { if (!seen) return; draw(now); requestAnimationFrame(loop); };
    new IntersectionObserver(([e]) => { const was = seen; seen = e.isIntersecting; if (seen && !was) requestAnimationFrame(loop); }, { rootMargin: '10% 0px' }).observe(el);
    return () => seen;
  }
  // How far a pinned section has been scrolled, 0 to 1
  const scrolled = (el, H) => clamp(-el.getBoundingClientRect().top / Math.max(1, el.offsetHeight - H));

  // ---- Step back, then Time machine: the page you're on shrinks into a wall of pages, and the wall
  // turns over, page by page, to what was open earlier. It ends by going into a page as violet as the
  // section that comes next.
  const back = $('#back');
  if (back && PICS) {
    const pin = $('.back-pin', back), room = $('#room'), world = $('#roomWorld'), clock = $('#backClock'), tape = $('#tape'), needle = $('#needle'), hints = $('#roomHints');
    const says = $$('[data-say]', back), title = $('#backTitle');
    // Now, by rows, and what is behind each when time goes back (null: that tab wasn't open yet)
    const NOW = ['cal', 'music', 'arch', 'film', 'mail', 'type', 'map', 'poster', 'lamp', 'chart', 'slow', 'recipe', 'stars', 'docs', 'code', 'match', 'news', 'leaf', 'lisbon', 'chat', 'weather'];
    const THEN = ['stars', 'docs', null, 'lamp', 'weather', 'leaf', null, 'chat', 'map', 'lisbon', 'trip', 'flights', 'arch', 'film', null, 'recipe', 'type', 'cal', 'match', null, 'poster'];
    const chance = (i) => Math.abs(Math.sin(i * 91.7 + 1.3) * 43758.5) % 1;
    const face = (key, side) => { const x = PICS[key]; return `<div class="rf ${side}"><div class="rp">${x.svg}</div><p>${x.name}<small>${x.site}</small></p></div>`; };
    const cards = NOW.map((key, i) => {
      const col = i % 7 - 3, row = Math.floor(i / 7) - 1, then = THEN[i], main = key === 'slow';
      const el = make('div', main ? 'rc main' : 'rc', face(key, 'now') + (then ? face(then, 'then') : ''));
      world.append(el);
      return { el, col, row, main, bare: !then, turnsAt: main ? .735 : .49 + (3 - col) / 6 * .16 + chance(i) * .07, deep: main ? 0 : (chance(i + 40) - .5) * 70 };
    });

    let W = 0, H = 0, cw = 0, ch = 0, full = 1, phone = false;
    const place = () => {
      W = pin.clientWidth; H = pin.clientHeight; phone = W < 720;
      cw = phone ? W * .44 : Math.min(Math.max(W / 6.9, H * .19), H * .25); // larger on a tablet held upright, smaller in a low window
      ch = cw * .625;
      full = Math.max(W / cw, H / ch) * 1.01;
      room.style.setProperty('--cw', `${cw}px`);
      const across = cw * 1.13, down = ch + Math.max(30, ch * .3), bend = phone ? .16 : .2, R = across / bend;
      for (const c of cards) {
        const a = c.col * bend;
        c.x = R * Math.sin(a); c.y = c.row * down; c.z = R * (1 - Math.cos(a)) * .9 + c.deep; c.a = -a * 57.3;
        c.el.hidden = phone && Math.abs(c.col) > 1;
      }
    };

    // The tape: five days of hours, higher where more was going on
    const HOURS = 120, now0 = new Date();
    const busy = (h) => { const at = new Date(now0 - h * 3600000).getHours(); return at < 7 ? .04 : .18 + .82 * chance(h + 200) * Math.sin((at - 6) / 18 * Math.PI); };
    $('#tapeBars').innerHTML = Array.from({ length: HOURS }, (_, i) => `<i style="height:${Math.round(busy(HOURS - 1 - i) * 100)}%"></i>`).join('');
    const midnight = now0.getHours() + now0.getMinutes() / 60;
    $('#tapeDays').innerHTML = [0, 1, 2, 3, 4].map((d) => {
      const day = new Date(now0); day.setDate(day.getDate() - d);
      const at = 100 - (midnight + d * 24) / HOURS * 100;
      return at < -1 ? '' : `<span style="left:${at}%">${d === 0 ? 'Today' : d === 1 ? 'Yesterday' : day.toLocaleDateString('en-US', { weekday: 'long' })}</span>`;
    }).join('');
    const GONE = 108; // hours the tape goes back in all
    const sayTime = (h) => {
      if (h < .02) return 'Right now';
      const at = new Date(now0 - h * 3600000), days = Math.round((new Date(now0).setHours(0, 0, 0, 0) - new Date(at).setHours(0, 0, 0, 0)) / 86400000);
      return `${days === 0 ? 'Today' : days === 1 ? 'Yesterday' : at.toLocaleDateString('en-US', { weekday: 'long' })}, ${at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`;
    };

    const FROM = .47, TO = .8; // the part of the way that is about time
    const show = (el, on, up = 24) => { el.style.opacity = on; el.style.transform = `translateY(${(1 - on) * up}px)`; el.style.visibility = on < .01 ? 'hidden' : ''; };
    function draw(p, tx = 0, ty = 0) {
      const out = inOut(part(p, .03, .27)), dive = inOut(part(p, .87, 1)), away = out * (1 - dive); // away: 0 in a page, 1 back in the room
      const zoom = Math.pow(full, 1 - away);
      // (perspective() here, not the property on #room: Safari shows the wall flat with that)
      world.style.transform = `translate(${W / 2}px, ${H / 2}px) perspective(1300px) translateY(${-H * .115 * away}px) scale3d(${zoom}, ${zoom}, 1) rotateX(${-ty * 7 * away}deg) rotateY(${tx * 10 * away}deg)`;
      room.style.setProperty('--names', smooth(part(away, .8, 1)));
      room.style.setProperty('--round', `${Math.min(10, cw * .035) * away}px`);
      for (const c of cards) {
        if (c.el.hidden) continue;
        const turn = smooth(part(p, c.turnsAt, c.turnsAt + .055));
        const lift = Math.sin(turn * Math.PI) * 90;
        c.el.style.transform = `translate3d(${c.x}px, ${c.y}px, ${c.z * away + lift}px) rotateY(${c.a * away}deg) rotateX(${turn * 180}deg)`;
        // Only what can be seen is drawn: pages this large take a lot of memory.
        const near = c.main || (Math.abs(c.x) * zoom * 1.05 - cw * zoom * .6 < W / 2 && Math.abs(c.y) * zoom - ch * zoom * .6 < H * .62);
        if (near !== c.near) { c.near = near; c.el.style.visibility = near ? '' : 'hidden'; }
        const state = turn === 0 ? 'now' : turn === 1 ? 'then' : 'turning';
        if (state !== c.state) { c.state = state; c.el.dataset.state = state; }
        c.el.classList.toggle('gone', c.bare && turn > .5);
      }
      const q = part(p, FROM, TO), hours = GONE * Math.pow(q, 1.35);
      const word = p > FROM ? sayTime(hours) : '';
      if (word && clock.textContent !== word) clock.textContent = word;
      needle.style.left = `${100 - hours / HOURS * 100}%`;
      tape.style.setProperty('--then', `${100 - hours / HOURS * 100}%`);
      const first = Math.min(smooth(part(p, .19, .26)), 1 - smooth(part(p, .42, .46))), second = Math.min(smooth(part(p, .455, .5)), 1 - smooth(part(p, .84, .88)));
      show(title, first); show(clock.parentElement, second); show(tape, second, 0); show(hints, first, 0);
      says.forEach((el, i) => show(el, i ? second : first));
      back.style.setProperty('--shade', Math.max(first, second));
      back.style.setProperty('--melt', 1 - part(p, .93, .985));
    }

    place();
    if (calm) { back.classList.add('still'); draw(.36); addEventListener('resize', () => { place(); draw(.36); }); }
    else {
      let p = -1, mx = 0, my = 0, sx = 0, sy = 0;
      addEventListener('resize', place);
      pin.addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { mx = e.clientX / W - .5; my = e.clientY / H - .5; } }, { passive: true });
      whileSeen(back, () => {
        const goal = scrolled(back, H);
        p = p < 0 ? goal : p + (goal - p) * .14;
        if (Math.abs(goal - p) < .0003) p = goal;
        sx += (mx - sx) * .06; sy += (my - sy) * .06;
        draw(p, sx, sy);
      });
      // Drag along the tape: the page scrolls to that moment.
      let holding = false;
      const seek = (e) => {
        const r = tape.getBoundingClientRect(), hours = clamp((r.right - e.clientX) / r.width) * HOURS;
        const at = FROM + Math.pow(clamp(hours / GONE), 1 / 1.35) * (TO - FROM);
        scrollTo({ top: back.getBoundingClientRect().top + scrollY + at * (back.offsetHeight - H), behavior: 'instant' });
      };
      tape.addEventListener('pointerdown', (e) => { holding = true; tape.setPointerCapture(e.pointerId); seek(e); });
      tape.addEventListener('pointermove', (e) => { if (holding) seek(e); });
      for (const type of ['pointerup', 'pointercancel']) tape.addEventListener(type, () => { holding = false; });
    }
  }

  // ---- A shared space: two computers with the same tabs. Yours is the left one: what you do in it
  // happens in the other, too. Mia does things of their own.
  const pair = $('#pair');
  if (pair && PICS) {
    const CURSOR = '<svg viewBox="0 0 20 22" aria-hidden="true"><path d="M2 2l5.6 17 3.4-6.9 7.2-2.9z"/></svg>';
    const people = { you: { name: 'You', letter: 'Y', tab: 'lisbon', x: .3, y: .62, gx: .3, gy: .62 }, mia: { name: 'Mia', letter: 'M', tab: 'lisbon', x: .7, y: .4, gx: .7, gy: .4 } };
    const START = ['lisbon', 'arch', 'flights'], MORE = ['map', 'weather', 'recipe', 'music', 'cal'];
    let tabs = [...START], mine = false;
    const sides = Object.fromEntries(['you', 'mia'].map((who) => {
      const el = $(`[data-side="${who}"]`, pair), other = who === 'you' ? 'mia' : 'you';
      const body = $('.tw-body', el), row = $('.tw-tabs', el);
      const cursors = Object.fromEntries(['you', 'mia'].map((x) => { const c = make('span', `cur c-${x}`, `${CURSOR}<b>${who === x ? 'You' : x === 'you' ? 'Your friend' : 'Mia'}</b>`); body.append(c); return [x, c]; }));
      return [who, { el, body, row, cursors, other, at: null }];
    }));
    const noise = () => { const hex = '0123456789abcdef'; return Array.from({ length: 34 }, (_, i) => (i % 7 === 6 ? ' ' : hex[Math.random() * 16 | 0])).join(''); };
    const wire = $('#wire');
    let sent = 0;
    const send = () => { sent = performance.now(); };

    function render(fresh) {
      const held = [...sides.you.row.children].indexOf(document.activeElement); // (the tabs are drawn anew: the focus stays where it was)
      for (const [who, s] of Object.entries(sides)) {
        const me = people[who], them = people[s.other];
        s.row.replaceChildren(...tabs.map((key) => {
          const t = make('button', 'tw-tab', `<span>${PICS[key].name}</span>`);
          t.type = 'button'; t.tabIndex = who === 'you' ? 0 : -1;
          t.classList.toggle('on', me.tab === key); t.classList.toggle('fresh', key === fresh);
          if (who === 'you' && me.tab === key) t.setAttribute('aria-current', 'page');
          if (them.tab === key) t.append(make('i', `who w-${s.other}`, them.letter));
          if (who === 'you') t.addEventListener('click', () => { mine = true; go('you', key); });
          return t;
        }));
        if (who === 'you') {
          const add = make('button', 'tw-add', '+'); add.type = 'button'; add.setAttribute('aria-label', 'Open another tab for both');
          add.disabled = tabs.length > 4;
          add.addEventListener('click', () => { mine = true; open('you'); });
          s.row.append(add);
        }
        if (s.at !== me.tab) {
          s.at = me.tab;
          const old = $('.tw-page', s.body), page = make('div', 'tw-page', PICS[me.tab].svg);
          s.body.prepend(page); if (old) old.remove();
          $('.tw-url', s.el).textContent = PICS[me.tab].site;
        }
      }
      if (held >= 0) sides.you.row.children[Math.min(held, sides.you.row.children.length - 1)].focus({ preventScroll: true });
      send();
    }
    const go = (who, key) => { people[who].tab = key; render(); };
    function open(who) {
      const key = MORE.find((k) => !tabs.includes(k));
      if (!key || tabs.length > 4) return;
      tabs = [...tabs, key]; people[who].tab = key;
      render(key);
    }
    const drop = (key) => { tabs = tabs.filter((k) => k !== key); for (const p of Object.values(people)) if (p.tab === key) p.tab = tabs[0]; render(); };
    render();

    const left = sides.you.body;
    left.addEventListener('pointermove', (e) => { const r = left.getBoundingClientRect(); mine = true; people.you.gx = (e.clientX - r.left) / r.width; people.you.gy = (e.clientY - r.top) / r.height; send(); }, { passive: true });
    const drawCursors = (ease) => {
      for (const p of Object.values(people)) { p.x += (p.gx - p.x) * ease; p.y += (p.gy - p.y) * ease; }
      for (const [who, s] of Object.entries(sides)) for (const x of ['you', 'mia']) {
        const c = s.cursors[x], there = people[x].tab === people[who].tab;
        c.style.left = `${people[x].x * 100}%`; c.style.top = `${people[x].y * 100}%`;
        c.classList.toggle('off', !there || (who === 'you' && x === 'you' && mine)); // yours is the real one
      }
    };
    if (calm) drawCursors(1);
    else {
      const seen = whileSeen(pair, (now) => {
        drawCursors(.11);
        if (now - sent < 700 && now % 90 < 17) wire.textContent = noise();
      });
      wire.textContent = noise();
      const move = async (who, x, y, ms = 900) => { if (who === 'you' && mine) return; people[who].gx = x; people[who].gy = y; send(); await wait(ms); };
      const ping = (who, words) => { for (const s of Object.values(sides)) { const c = s.cursors[who]; c.classList.add('ping'); setTimeout(() => c.classList.remove('ping'), 1500); if (words) { const b = $('b', c), was = b.textContent; b.textContent = words; setTimeout(() => { b.textContent = was; }, 1900); } } };
      (async () => {
        for (;;) {
          while (!seen() || document.hidden) await wait(300);
          await move('mia', .7, .38, 700); await move('you', .34, .3, 900);
          await move('mia', .24, .27, 1000); ping('mia', 'Here?'); await wait(1700);
          if (tabs.length < 5) open('mia');
          const theirs = people.mia.tab;
          await wait(900); await move('mia', .72, .3, 1000); ping('mia', 'Look at this'); await wait(1300);
          if (!mine) { go('you', theirs); await move('you', .5, .55, 900); await move('you', .66, .42, 1100); } else await wait(1200);
          await move('mia', .5, .62, 1100); await move('mia', .3, .5, 1100);
          if (!mine) go('you', 'lisbon');
          await wait(900);
          people.mia.tab = tabs.includes('arch') ? 'arch' : tabs[0]; render();
          await wait(1900);
          if (tabs.length > 3 && !START.includes(theirs) && people.you.tab !== theirs) drop(theirs);
          await wait(1200);
          people.mia.tab = people.you.tab; render();
          await wait(700);
        }
      })();
    }
  }

  // ---- Live pieces: click a part of the page and it flies to the new tab, alive in both places. From
  // there it can float over the rest of this page.
  const cuts = $('#cuts');
  if (cuts) {
    const slots = $$('.slot', cuts), parts = $$('.piece', cuts), again = $('#cutAgain');
    const live = (name, value) => $$(`[data-live="${name}"]`).forEach((el) => { if (el.textContent !== value) { el.textContent = value; el.classList.remove('tick'); void el.offsetWidth; el.classList.add('tick'); } });
    // What goes on in the pieces
    let seconds = 73 * 60 + 41, goals = 2, course = Array.from({ length: 34 }, (_, i) => 38 + Math.sin(i / 4.3) * 7 + Math.sin(i * 2.1) * 3.2 + i * .62), stops = 6;
    const curve = () => {
      const lo = Math.min(...course) - 4, hi = Math.max(...course) + 4;
      const at = course.map((v, i) => `${(i / (course.length - 1) * 200).toFixed(1)} ${(70 - (v - lo) / (hi - lo) * 60).toFixed(1)}`);
      $$('[data-line]').forEach((el) => el.setAttribute('d', `M${at.join('L')}`)); $$('[data-area]').forEach((el) => el.setAttribute('d', `M${at.join('L')}L200 80 0 80z`));
      live('price', (course[course.length - 1] * 3.17).toFixed(2));
    };
    const tick = () => {
      seconds++;
      live('clock', `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`);
      course = [...course.slice(1), clamp(course[course.length - 1] + (Math.random() - .47) * 6, 20, 90)];
      curve();
      if (seconds % 9 === 0) { stops = stops > 1 ? stops - 1 : 6; live('stops', stops === 1 ? 'Next stop: you' : `${stops} stops away`); $$('[data-van]').forEach((el) => { el.style.left = `${8 + (6 - stops) / 5 * 78}%`; }); }
      if (seconds % 17 === 0) live('train', `${2 + seconds % 5} min`);
      if (seconds % 47 === 0 && goals < 5) { goals++; live('goals', String(goals)); }
    };
    curve();
    if (!calm) {
      let seen = false;
      new IntersectionObserver(([e]) => { seen = e.isIntersecting; }).observe(cuts);
      setInterval(() => { if ((seen || $('.floating')) && !document.hidden) tick(); }, 1000);
    }

    const say = (on) => { again.hidden = !on; };
    async function cut(from) {
      if (from.classList.contains('cut')) return;
      const slot = slots.find((s) => !s.firstElementChild);
      if (!slot) return;
      from.classList.add('cut'); from.setAttribute('aria-pressed', 'true');
      const copy = make('div', 'landed', $('.pc', from).outerHTML), tools = make('span', 'lt', '<button type="button" data-do="float" aria-label="Let it float over the page">Float</button><button type="button" data-do="put" aria-label="Put it back">×</button>');
      copy.append(tools); copy.dataset.from = from.dataset.piece;
      slot.append(copy); slot.classList.add('taken'); say(true);
      if (calm) return;
      const a = from.getBoundingClientRect(), b = copy.getBoundingClientRect(), k = a.width / b.width, dx = a.left - b.left, dy = a.top - b.top;
      copy.classList.add('flying');
      const side = Math.min(120, Math.abs(dx) * .22 + 40);
      await copy.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${k})`, offset: 0, easing: 'cubic-bezier(.3, 0, .3, 1)' },
        { transform: `translate(${dx}px, ${dy - 16}px) scale(${k * 1.05}) rotate(-2deg)`, offset: .22, easing: 'cubic-bezier(.5, 0, .2, 1)' },
        { transform: `translate(${dx * .42}px, ${dy * .5 - side}px) scale(${1 + (k - 1) * .45}) rotate(5deg)`, offset: .6, easing: 'cubic-bezier(.3, 0, .2, 1)' },
        { transform: 'none', offset: 1 },
      ], { duration: 1050, transformOrigin: '0 0' }).finished.catch(() => {});
      copy.classList.remove('flying');
    }
    function put(copy) {
      const from = parts.find((x) => x.dataset.piece === copy.dataset.from), slot = copy.closest('.slot') || slots.find((s) => s.dataset.waits === copy.dataset.from);
      if (slot) { slot.classList.remove('taken', 'out'); delete slot.dataset.waits; slot.replaceChildren(); }
      copy.remove(); from.classList.remove('cut'); from.setAttribute('aria-pressed', 'false');
      say(slots.some((s) => s.classList.contains('taken')));
    }
    // Out of the page's new tab, over everything, as over the other apps of a Mac
    function float(copy) {
      $$('.floating').forEach(put);
      const slot = copy.closest('.slot'), a = copy.getBoundingClientRect();
      slot.classList.add('out'); slot.dataset.waits = copy.dataset.from;
      copy.classList.add('floating'); document.body.append(copy);
      const b = copy.getBoundingClientRect();
      if (!calm) copy.animate([{ transform: `translate(${a.left - b.left}px, ${a.top - b.top}px) scale(${a.width / b.width})` }, { transform: 'none' }], { duration: 700, easing: 'cubic-bezier(.3, 0, .1, 1)' });
      let hold = null;
      copy.addEventListener('pointerdown', (e) => { if (e.target.closest('button')) return; const r = copy.getBoundingClientRect(); hold = { x: e.clientX - r.left, y: e.clientY - r.top, w: r.width, h: r.height }; copy.setPointerCapture(e.pointerId); });
      copy.addEventListener('pointermove', (e) => { if (hold) Object.assign(copy.style, { right: 'auto', bottom: 'auto', left: `${clamp(e.clientX - hold.x, 8, innerWidth - hold.w - 8)}px`, top: `${clamp(e.clientY - hold.y, 8, innerHeight - hold.h - 8)}px` }); });
      for (const type of ['pointerup', 'pointercancel']) copy.addEventListener(type, () => { hold = null; });
    }
    let touched = false;
    parts.forEach((x) => { x.addEventListener('click', () => { touched = true; cut(x); }); x.addEventListener('pointerenter', () => { touched = true; }); });
    document.addEventListener('click', (e) => { const b = e.target.closest('.landed [data-do]'); if (b) (b.dataset.do === 'put' ? put : float)(b.closest('.landed')); });
    again.addEventListener('click', () => $$('.landed').forEach(put));
    // Cuts the first one by itself, so it's clear what to do with the others
    new IntersectionObserver(async ([e], o) => {
      if (!e.isIntersecting) return;
      o.disconnect();
      if (calm) return;
      await wait(900);
      if (touched) return;
      parts[0].classList.add('aim'); await wait(900); parts[0].classList.remove('aim');
      if (!touched) cut(parts[0]);
    }, { threshold: .55 }).observe(cuts);
  }

  // ---- The burner tab: the page burns as you scroll, from its tab outwards, with the browser's own fire
  // (ui/burner.js) made to go on burning when you stop.
  const burn = $('#burner');
  if (burn && !calm) {
    const canvas = $('#fire'), pin = $('.burn-pin', burn);
    const gl = canvas.getContext('webgl', { premultipliedAlpha: true, antialias: false, powerPreference: 'high-performance' });
    const VERT = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0., 1.); }';
    const FRAG = `
      precision highp float;
      uniform sampler2D page;
      uniform vec2 size, from;
      uniform vec4 box;
      uniform float t, s, k, reach;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
        return mix(mix(hash(i), hash(i + vec2(1., 0.)), f.x), mix(hash(i + vec2(0., 1.)), hash(i + vec2(1., 1.)), f.x), f.y);
      }
      float when(vec2 p) { return distance(p, from) / reach * .6 + noise(p / (170. * k)) * .3 + noise(p / (46. * k) + 7.) * .13; }
      bool within(vec2 p) { return p.x > box.x && p.y > box.y && p.x < box.x + box.z && p.y < box.y + box.w; }
      vec3 heat(float h) { return mix(mix(vec3(.55, .07, .02), vec3(1., .36, .08), smoothstep(0., .5, h)), vec3(1., .9, .66), smoothstep(.5, 1., h)); }
      void main() {
        vec2 p = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y);
        vec4 col = vec4(0.);
        float B = 15. * k;
        if (within(p)) {
          vec2 q = p - box.xy, r = vec2(26. * k), h = box.zw * .5;
          float corner = length(max(abs(q - h) - h + r, 0.)) - r.x;
          vec2 cell = floor(p / B), mid = (cell + .5) * B;
          float past = t - mix(when(mid), when(p), .35) - hash(cell) * .05;
          float alive = .5 + .5 * sin(s * (3. + 5. * hash(cell + 2.)) + hash(cell) * 40.);
          vec2 shake = past > -.12 ? vec2(noise(p / (14. * k) + s * 3.) - .5, noise(p / (14. * k) - s * 3. + 3.) - .5) * 8. * k * smoothstep(-.12, 0., past) : vec2(0.);
          vec3 c = texture2D(page, (q + shake) / box.zw).rgb;
          float near = smoothstep(-.17, 0., past);
          c = mix(c, c * vec3(.42, .26, .2), near * .85);
          c += heat(near) * pow(near, 3.) * (.55 + .4 * alive);
          float glow = smoothstep(.0, .035, past) * (1. - smoothstep(.05, .17, past));
          c = mix(c, heat(clamp(1. - smoothstep(.02, .16, past) - .3 * alive, 0., 1.)), smoothstep(0., .03, past));
          float left = 1. - smoothstep(.05, .2, past + .03 * alive);
          vec2 d = abs(p - mid) / (B * .5);
          float block = 1. - smoothstep(left - .06, left + .02, max(d.x, d.y) * step(.0001, past));
          float a = (1. - smoothstep(-.7, .7, corner)) * (past < 0. ? 1. : block * step(.001, left));
          col = vec4(c * a, a * (1. - glow * .15));
        }
        // sparks: rise from wherever it burns, for as long as it does
        float G = 34. * k;
        for (int y = 0; y < 8; y++) for (int x = -1; x < 2; x++) {
          vec2 g = floor(p / G) + vec2(float(x), float(y));
          float n = hash(g + 3.7);
          if (n < .4) continue;
          vec2 o = (g + vec2(hash(g), hash(g + 9.1))) * G;
          if (!within(o)) continue;
          float hot = t - when(o);
          if (hot < -.01 || hot > .26) continue;
          float u = fract(s * (.35 + .4 * n) + hash(g + 1.3) * 7.);
          vec2 at = o + vec2(sin(s * 3. + n * 40.) * 13. * k * u + (n - .7) * 60. * k * u, -(230. + 190. * n) * k * u * (1. - .35 * u));
          float w = (1.3 + 2.7 * hash(g + 5.)) * k * (1. - u * .75), much = smoothstep(-.01, .04, hot) * (1. - smoothstep(.16, .26, hot));
          vec2 e = abs(p - at);
          float on = (1. - smoothstep(w - .6, w + .6, max(e.x, e.y))) * much;
          float halo = exp(-dot(p - at, p - at) / (w * w * 9.)) * .33 * (1. - u) * much;
          vec3 hc = heat(1. - u);
          col.rgb = col.rgb * (1. - on) + hc * on * (1. - u * u) + hc * halo;
          col.a = max(col.a, max(on * (1. - u * u), halo * .6));
        }
        col.rgb = min(col.rgb, 1.); // never brighter than its own alpha: Safari turns that into green
        gl_FragColor = vec4(col.rgb, max(col.a, max(col.r, max(col.g, col.b))));
      }`;
    let at = null;
    const ready = () => {
      if (!gl) return false;
      const program = gl.createProgram();
      for (const [kind, code] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) { const s = gl.createShader(kind); gl.shaderSource(s, code); gl.compileShader(s); gl.attachShader(program, s); }
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
      gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const a = gl.getAttribLocation(program, 'a');
      gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
      at = Object.fromEntries(['size', 'from', 'box', 't', 's', 'k', 'reach'].map((n) => [n, gl.getUniformLocation(program, n)]));
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      return true;
    };

    // The page that burns, drawn for the size of the screen
    function sheet(w, h, k) {
      const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
      const x = c.getContext('2d'); x.scale(k, k);
      const font = (weight, size) => { x.font = `${weight} ${size}px Outfit, sans-serif`; };
      const round = (l, t, a, b, r, fill) => { x.fillStyle = fill; x.beginPath(); x.roundRect(l, t, a, b, r); x.fill(); };
      const small = w < 720, edge = small ? 22 : Math.max(40, w * .05), bar = small ? 50 : 58;
      x.fillStyle = '#f6f1e7'; x.fillRect(0, 0, w, h);
      x.fillStyle = '#1a1512'; x.fillRect(0, 0, w, bar);
      round(14, 9, small ? 190 : 250, bar - 18, 10, '#3a2a20');
      ['..T.', '.T#.', '.##T', '##h#', '#hh#', '.hh.'].forEach((row, j) => [...row].forEach((ch, i) => { if (ch !== '.') { x.fillStyle = ch === 'T' ? '#ffd9a0' : ch === 'h' ? '#ffb35c' : '#ff6a2b'; x.fillRect(28 + i * 3.6, bar / 2 - 10.8 + j * 3.6, 3.3, 3.3); } }));
      x.fillStyle = '#fbeee0'; x.textBaseline = 'middle'; font(500, 15); x.fillText('Presents for Mia', 52, bar / 2 + 1);
      x.textBaseline = 'alphabetic';
      const size = Math.min(small ? w * .2 : w * .125, h * .24);
      x.fillStyle = '#17120e'; font(700, size); if ('letterSpacing' in x) x.letterSpacing = `${-size * .055}px`;
      const top = bar + (small ? h * .1 : h * .07) + size * .8;
      const words = small ? ['Don’t', 'tell Mia.'] : ['Don’t tell Mia.'];
      words.forEach((t, i) => x.fillText(t, edge - size * .04, top + i * size * .92));
      if ('letterSpacing' in x) x.letterSpacing = '0px';
      const under = top + (words.length - 1) * size * .92;
      x.fillStyle = '#6b6055'; font(400, small ? 17 : 22); x.fillText(small ? 'Four presents they won’t see coming' : 'Four presents for a birthday they think you forgot', edge, under + (small ? 38 : 52));
      const cols = w < h ? 2 : 4, gap = small ? 12 : 20, tw = (w - edge * 2 - gap * (cols - 1)) / cols, y0 = under + (small ? 62 : 92), th = Math.max(90, cols === 2 ? (h - y0 - (small ? 34 : edge) - gap) / 2 : h - y0 - edge * .8);
      [['#ffd23f', 'A lamp', '€129'], ['#ff5a36', 'A record', '€24'], ['#2f6bff', 'A kite', '€38'], ['#12a06a', 'A plant', '€17']].forEach(([fill, name, price], i) => {
        const l = edge + (i % cols) * (tw + gap), t = y0 + Math.floor(i / cols) * (th + gap), cx = l + tw / 2, cy = t + th * .43, r = Math.min(tw, th) * .26;
        round(l, t, tw, th, 22, fill);
        x.save(); x.translate(cx, cy);
        if (i === 0) { x.fillStyle = '#17120e'; x.fillRect(-2, 0, 4, r * 1.15); x.beginPath(); x.ellipse(0, r * 1.15, r * .5, r * .08, 0, 0, 7); x.fill(); x.fillStyle = '#ff5a36'; x.beginPath(); x.arc(0, 0, r * .85, Math.PI, 0); x.fill(); }
        if (i === 1) { for (const [q, f] of [[1.15, '#17120e'], [.92, '#2c221b'], [.7, '#17120e'], [.4, '#ffd23f'], [.07, '#17120e']]) { x.fillStyle = f; x.beginPath(); x.arc(0, 0, r * q, 0, 7); x.fill(); } }
        if (i === 2) { x.fillStyle = '#fff'; x.beginPath(); x.moveTo(0, -r * 1.2); x.lineTo(r * .8, -r * .1); x.lineTo(0, r); x.lineTo(-r * .8, -r * .1); x.fill(); x.strokeStyle = '#17120e'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, -r * 1.2); x.lineTo(0, r); x.bezierCurveTo(r * .5, r * 1.3, -r * .5, r * 1.5, r * .2, r * 1.8); x.moveTo(-r * .8, -r * .1); x.lineTo(r * .8, -r * .1); x.stroke(); }
        if (i === 3) { for (const a of [-1, -.5, 0, .5, 1]) { x.save(); x.translate(0, r * .3); x.rotate(a); x.fillStyle = a % 1 ? '#7be0b0' : '#c9f7de'; x.beginPath(); x.ellipse(0, -r * .75, r * .24, r * .72, 0, 0, 7); x.fill(); x.restore(); } x.fillStyle = '#17120e'; x.beginPath(); x.moveTo(-r * .5, r * .3); x.lineTo(r * .5, r * .3); x.lineTo(r * .36, r * 1.15); x.lineTo(-r * .36, r * 1.15); x.fill(); }
        x.restore();
        const ink = i === 0 ? '#17120e' : '#fff'; x.fillStyle = ink; font(600, small ? 16 : 21); x.fillText(name, l + 20, t + th - (small ? 16 : 22)); x.textAlign = 'right'; font(400, small ? 15 : 19); x.fillText(price, l + tw - 20, t + th - (small ? 16 : 22)); x.textAlign = 'left';
      });
      return c;
    }

    if (ready()) {
      burn.classList.add('lit');
      let W = 0, H = 0, k = 1, p = -1, drawn = null, slow = 0, last = 0;
      const place = () => {
        W = pin.clientWidth; H = pin.clientHeight; k = Math.min(devicePixelRatio || 1, slow > 40 ? 1 : 1.5);
        const m = W < 720 ? 8 : 16, y = W < 720 ? 74 : 80, w = W - m * 2, h = H - m - y; // (below the menu)
        canvas.width = Math.round(W * k); canvas.height = Math.round(H * k);
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet(w, h, k));
        const from = [m + 120, y + 28];
        gl.uniform2f(at.size, canvas.width, canvas.height); gl.uniform2f(at.from, from[0] * k, from[1] * k);
        gl.uniform4f(at.box, m * k, y * k, w * k, h * k); gl.uniform1f(at.k, k); gl.uniform1f(at.reach, Math.hypot(W - from[0], H - from[1]) * k);
        drawn = null;
      };
      (document.fonts ? Promise.all([700, 500, 400].map((w) => document.fonts.load(`${w} 20px Outfit`))) : Promise.resolve()).then(place, place);
      addEventListener('resize', place);
      whileSeen(burn, (now) => {
        const goal = scrolled(burn, H || innerHeight);
        p = p < 0 ? goal : p + (goal - p) * .12;
        if (Math.abs(goal - p) < .0003) p = goal;
        const t = part(p, .1, .84) * 1.36 - .2, burning = t > -.19 && t < 1.15; // before and after, one picture is enough
        if (burning || drawn !== t) {
          gl.uniform1f(at.t, t); gl.uniform1f(at.s, now / 1000 % 1000); gl.drawArrays(gl.TRIANGLES, 0, 3);
          drawn = burning ? null : t;
          if (burning && k > 1 && now - last < 200) { slow = now - last > 26 ? slow + 1 : Math.max(0, slow - 1); if (slow > 40) place(); } // too much for this computer: fewer pixels
        }
        last = now;
        burn.style.setProperty('--heat', Math.sin(part(p, .14, .92) * Math.PI).toFixed(3));
        burn.style.setProperty('--ash', smooth(part(p, .52, .74)).toFixed(3));
      });
    }
  }
})();
