// Operecs website. No framework: each block below wires one part of the page.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  // Reveal on scroll, staggered within each section.
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }, { rootMargin: '0px 0px -8% 0px' });
  $$('section').forEach((sec) => $$('.reveal', sec).forEach((el, i) => { el.style.setProperty('--d', `${Math.min(i, 6) * 0.07}s`); io.observe(el); }));

  // Nav border once the page moves.
  const nav = $('#nav');
  const onScroll = () => nav.classList.toggle('scrolled', scrollY > 20);
  addEventListener('scroll', onScroll, { passive: true }); onScroll();

  // Loud, then quiet. Pop-ups pile up around the headline; scrolling (or a click) sends them into its
  // full stop, the letters lose their weight, and the full stop grows until it is the next section.
  const loud = $('.loud');
  if (loud) {
    const small = innerWidth <= 720;
    // [html, x, y] in % of the screen; the third and fourth numbers are for phones (left out there without them)
    const JUNK = [
      ['<div><b>🍪 We value your privacy</b><small>So do our many, many partners.</small><u>Accept all</u><u>Manage</u><em>✕</em></div>', 13, 81, 27, 82],
      ['<div class="prize"><b>🎉 YOU ARE TODAY’S WINNER!</b><u>CLAIM PRIZE</u></div>', 85, 21, 70, 15],
      ['<div class="sale"><b>−70%</b>ENDS TONIGHT</div>', 8, 25, 17, 14],
      ['<div class="video"><span>▶</span><small>Ad · Your video starts in 30</small><em>✕</em></div>', 88, 77, 78, 83],
      ['<div class="js">tracker.js</div>', 30, 17, 40, 24],
      ['<div><b>Allow notifications?</b><small>news.example wants to interrupt you</small><u>Allow</u><u>Later</u></div>', 67, 13],
      ['<div class="chat">Hi there! 👋 Can I help you?</div>', 92, 52, 72, 26],
      ['<div class="timer"><b>00:09:59</b>Your cart is expiring</div>', 10, 55, 24, 90],
      ['<div class="green"><b>Wait! Don’t go!</b><small>Join our newsletter for 5% off</small></div>', 39, 13],
      ['<div class="js">pixel.gif</div>', 74, 30, 88, 75],
      ['<div class="pink"><b>🔥 Only 2 left!</b></div>', 23, 26, 12, 26],
      ['<div class="cyan"><b>It’s better in the app</b><u>Open app</u></div>', 77, 91, 62, 91],
      ['<div class="js">fingerprint.js</div>', 22, 66, 14, 76],
      ['<div><b>Please turn off your ad blocker</b><small>Pretty please.</small></div>', 19, 93],
      ['<div class="js">analytics.js</div>', 70, 81],
      ['<div class="pink"><b>★★★★★ Rate us!</b></div>', 94, 33],
      ['<div class="green"><b>1 new message (3)</b></div>', 21, 8],
      ['<div class="js">retarget.js</div>', 5, 66],
      ['<div class="timer"><b>SKIP AD ▸</b>in 5 seconds</div>', 45, 85],
      ['<div><b>📍 Share your location?</b><small>So we can follow you better</small><u>Sure</u></div>', 81, 64],
      ['<div class="cyan"><b>Sign up to keep reading</b><small>1 free article left</small></div>', 3, 41],
      ['<div class="sale"><b>FREE*</b>*not free</div>', 54, 19],
      ['<div class="js">heatmap.js</div>', 95, 65],
    ].filter((x) => !small || x[3]);
    const box = $('#junk'), dot = $('#dot'), flood = $('#flood'), head = $('#loudH'), copy = $('#loudCopy'), mark = $('#loudMark'), count = $('#loudCount');
    const clamp = (v) => Math.min(1, Math.max(0, v));
    const cards = JUNK.map(([html, x, y, sx, sy], i) => {
      const el = document.createElement('div');
      el.className = 'jk'; el.innerHTML = html;
      el.style.setProperty('--in', `${.1 + i * .05}s`); el.style.setProperty('--fd', `${-i * .37}s`);
      box.append(el);
      const c = { el, x: (small ? sx : x) / 100, y: (small ? sy : y) / 100, from: .04 + (i / JUNK.length) * .36, turn: i % 2 ? 1 : -1, deep: .4 + (i * 7 % 10) / 10, hit: 0 };
      el.addEventListener('click', () => { c.hit ||= performance.now(); });
      return c;
    });
    const put = (c, x, y, scale, turn) => { c.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) rotate(${turn}deg) scale(${scale})`; };
    if (calm) {
      loud.classList.add('still');
      cards.forEach((c) => { c.el.style.left = `${c.x * 100}%`; c.el.style.top = `${c.y * 100}%`; put(c, 0, 0, 1, 0); });
    } else {
      let p = -1, mx = 0, my = 0, sx = 0, sy = 0, near = true, left = -1, weight = 0, bump = 0;
      const pin = $('.loud-pin');
      addEventListener('pointermove', (e) => { mx = e.clientX / innerWidth - .5; my = e.clientY / innerHeight - .5; }, { passive: true });
      new IntersectionObserver(([e]) => { near = e.isIntersecting; if (near) requestAnimationFrame(frame); }).observe(loud);
      function frame(now) {
        if (!near) return;
        requestAnimationFrame(frame);
        const W = pin.clientWidth, H = pin.clientHeight;
        const goal = clamp(-loud.getBoundingClientRect().top / (loud.offsetHeight - H));
        p = p < 0 ? goal : p + (goal - p) * .16;
        if (Math.abs(goal - p) < .0004) p = goal;
        sx += (mx - sx) * .06; sy += (my - sy) * .06;

        const hush = clamp((p - .04) / .5);
        const w = Math.round(800 - 560 * hush);
        if (w !== weight) { weight = w; head.style.fontWeight = w; }
        loud.classList.toggle('hushed', p > .5);
        const out = clamp((p - .3) / .14);
        copy.style.opacity = 1 - out; copy.style.transform = `translateY(${out * 40}px)`; copy.style.visibility = out === 1 ? 'hidden' : '';

        const pr = pin.getBoundingClientRect(), r = dot.getBoundingClientRect();
        const dx = r.left - pr.left + r.width / 2, dy = r.top - pr.top + r.height / 2;
        let still = 0;
        for (const c of cards) {
          const t = Math.max(clamp((p - c.from) / .14), c.hit ? clamp((now - c.hit) / 520) : 0);
          const e = t * t * (3 - 2 * t);
          if (t < 1) still++;
          else if (!c.gone) bump = 1;
          c.gone = t === 1;
          c.el.style.visibility = c.gone ? 'hidden' : '';
          const bx = c.x * W - sx * 60 * c.deep - dx, by = c.y * H - sy * 60 * c.deep - dy;
          const a = e * 2.1 * c.turn, k = 1 - e;
          put(c, dx + (bx * Math.cos(a) - by * Math.sin(a)) * k, dy + (bx * Math.sin(a) + by * Math.cos(a)) * k, 1 - e * .96, e * 260 * c.turn);
        }
        if (still !== left) {
          left = still;
          count.innerHTML = still ? `<b>${still}</b> ${still === 1 ? 'thing wants' : 'things want'} your attention. ${small ? 'Scroll' : 'Scroll, or click one,'} to make it stop.` : 'There. Keep scrolling.';
        }
        bump *= .88;
        const f = clamp((p - .6) / .18), e = f * f * (3 - 2 * f);
        const from = r.width * (1 + (1 - still / cards.length) * .35 + bump * .5);
        const off = (from - r.width) / 2 * (1 - e); // grows up and to the right of the letters, on their line
        const full = 2.35 * Math.max(dx, W - dx, dy, H - dy);
        flood.style.transform = `translate(${dx + off}px, ${dy - off}px) scale(${from * Math.pow(full / from, e) / 100})`;
        const m = clamp((p - .77) / .1), me = 1 - Math.pow(1 - m, 3);
        mark.style.opacity = me; mark.style.transform = `translate(-50%, -50%) scale(${.86 + .14 * me})`;
      }
    }
  }

  // The promise, lit word by word as it scrolls by.
  const sayEl = $('#say');
  if (sayEl && !calm) {
    const words = sayEl.textContent.split(' ').map((t) => { const x = document.createElement('span'); x.textContent = t; return x; });
    sayEl.replaceChildren(...words.flatMap((x) => [x, ' ']));
    const sec = $('.say');
    const light = () => {
      const r = sec.getBoundingClientRect();
      if (r.bottom < 0 || r.top > innerHeight) return;
      const p = (-r.top + innerHeight * .25) / (r.height - innerHeight) * (words.length + 3);
      words.forEach((x, i) => x.style.setProperty('--o', Math.min(1, Math.max(.13, p - i)).toFixed(2)));
    };
    addEventListener('scroll', light, { passive: true }); addEventListener('resize', light); light();
  }

  // The three keys: they go down by themselves once, and whenever they're clicked or really pressed.
  const caps = $('#caps');
  if (caps) {
    const press = () => { caps.classList.add('down'); setTimeout(() => caps.classList.remove('down'), 620); };
    const go = () => { press(); setTimeout(() => $('#lxq').focus({ preventScroll: calm }), 420); };
    caps.addEventListener('click', go);
    addEventListener('keydown', (e) => { if (e.code === 'Space' && e.shiftKey && (e.metaKey || e.ctrlKey)) { e.preventDefault(); $('#lx').scrollIntoView({ block: 'center' }); go(); } });
    new IntersectionObserver(([e], o) => { if (e.isIntersecting) { o.disconnect(); setTimeout(press, 700); } }, { threshold: 1 }).observe(caps);
  }

  // The shelf: buttons jump to a group, arrows move by a screen, and both follow what you scroll to.
  const rail = $('#rail');
  if (rail) {
    const items = $$('li', rail), jumps = $$('[data-to]'), prev = $('#shelfPrev'), next = $('#shelfNext');
    const pad = () => parseFloat(getComputedStyle(rail).paddingLeft);
    // On computers the section stays put while scrolling down moves the cards sideways; then the page
    // goes on. Phones, short windows and reduced motion swipe the shelf itself.
    const shelf = $('.shelf'), pin = $('#shelfPin');
    const roomy = matchMedia('(min-width: 901px) and (min-height: 640px)');
    const FAST = 2; // there are many cards: they move two pixels for each one scrolled
    let pinned = false, travel = 0;
    const slide = () => { if (pinned) rail.scrollLeft = Math.min(travel, Math.max(0, -shelf.getBoundingClientRect().top * FAST)); };
    const fit = () => {
      pinned = roomy.matches && !calm;
      shelf.classList.toggle('pinned', pinned);
      travel = rail.scrollWidth - rail.clientWidth;
      shelf.style.height = pinned ? `${pin.offsetHeight + travel / FAST + 140}px` : '';
      slide();
    };
    addEventListener('scroll', slide, { passive: true }); addEventListener('resize', fit); fit();
    document.fonts?.ready.then(fit);
    pin.addEventListener('wheel', (e) => { // sideways on a trackpad works too
      if (!pinned || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault(); scrollBy({ top: e.deltaX / FAST, behavior: 'instant' });
    }, { passive: false });
    rail.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (pinned && d && e.target.type !== 'range') { e.preventDefault(); step(d); } });
    const to = (x) => (pinned
      ? scrollTo({ top: shelf.getBoundingClientRect().top + scrollY + Math.min(travel, Math.max(0, x)) / FAST, behavior: 'smooth' })
      : rail.scrollTo({ left: x, behavior: calm ? 'auto' : 'smooth' }));
    jumps.forEach((b) => b.addEventListener('click', () => to(items.find((li) => li.dataset.g === b.dataset.to).offsetLeft - rail.offsetLeft - pad())));
    const step = (d) => to(rail.scrollLeft + d * Math.max(1, Math.floor((rail.clientWidth - pad()) / (items[0].offsetWidth + 18))) * (items[0].offsetWidth + 18));
    prev.addEventListener('click', () => step(-1)); next.addEventListener('click', () => step(1));
    const follow = () => {
      const at = rail.scrollLeft, end = at >= rail.scrollWidth - rail.clientWidth - 4;
      const li = end ? items[items.length - 1] : items.find((x) => x.offsetLeft - rail.offsetLeft - pad() > at - 200) || items[0];
      jumps.forEach((b) => b.setAttribute('aria-pressed', b.dataset.to === li.dataset.g));
      prev.disabled = at < 4; next.disabled = end;
    };
    rail.addEventListener('scroll', follow, { passive: true }); addEventListener('resize', follow); follow();
    const onScreen = new IntersectionObserver((es) => { for (const e of es) e.target.classList.toggle('seen', e.isIntersecting); });
    items.forEach((li) => onScreen.observe(li));
  }

  // The window lies back and stands up as you scroll to it.
  const win = $('#window'), stage = $('#stage');
  if (win && !calm) {
    let raf = 0;
    const tilt = () => {
      raf = 0;
      const r = stage.getBoundingClientRect();
      const t = Math.min(1, Math.max(0, 1 - (r.top - innerHeight * 0.18) / (innerHeight * 0.62)));
      const e = 1 - Math.pow(1 - t, 3);
      win.style.setProperty('--tilt', `${22 * (1 - e)}deg`);
      win.style.setProperty('--scale', (0.94 + 0.06 * e).toFixed(4));
    };
    addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(tilt); }, { passive: true });
    addEventListener('resize', tilt); tilt();
  }

  // Tabs in the window switch the page, the address and the shield count.
  const urls = {
    newtab: '<span class="hint">Search or enter address</span>',
    article: '<span class="host">fieldnotes.blog</span>/slow-web',
    tasks: '<span class="host">lisbon.example</span>/three-days',
    split: '<span class="host">lisbon.example</span>/three-days',
  };
  const shields = { newtab: 14, article: 31, tasks: 9, split: 7 };
  const shieldEl = $('#shieldCount');
  $$('.tab').forEach((tab) => tab.addEventListener('click', () => {
    const v = tab.dataset.view;
    $$('.tab').forEach((t) => t.classList.toggle('active', t === tab));
    $$('.view').forEach((el) => el.classList.toggle('show', el.dataset.view === v));
    win.dataset.view = v;
    peek(false);
    $('#url').innerHTML = urls[v];
    countTo(shieldEl, shields[v], 500);
  }));

  // The link in the article opens a peek over it.
  function peek(on) {
    $('#peek').hidden = !on;
    $('#peekLink').setAttribute('aria-expanded', on);
  }
  if ($('#peek')) {
    $('#peekLink').addEventListener('click', () => { peek(true); $('#peekClose').focus({ preventScroll: true }); });
    $('#peekClose').addEventListener('click', () => { peek(false); $('#peekLink').focus({ preventScroll: true }); });
    $('#peek').addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#peekClose').click(); });
  }

  // A set of tabs: click, or arrow keys once one has the focus.
  function pickTabs(tabs, then = () => {}) {
    const show = (t, focus) => {
      for (const x of tabs) {
        x.setAttribute('aria-selected', x === t);
        x.tabIndex = x === t ? 0 : -1;
        $('#' + x.getAttribute('aria-controls')).hidden = x !== t;
      }
      if (focus) t.focus();
      then(t);
    };
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => show(t));
      t.addEventListener('keydown', (e) => {
        const d = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
        if (d) { e.preventDefault(); show(tabs[(i + d + tabs.length) % tabs.length], true); }
      });
    });
  }

  // Numbers count up when they first come into view.
  function countTo(el, to, ms = 1400, suffix = '') {
    const from = parseInt(el.textContent.replace(/\D/g, ''), 10) || 0;
    if (calm) { el.textContent = to.toLocaleString('en-US') + suffix; return; }
    const t0 = performance.now();
    const step = (now) => {
      const k = Math.min(1, (now - t0) / ms), e = 1 - Math.pow(1 - k, 4);
      el.textContent = Math.round(from + (to - from) * e).toLocaleString('en-US') + suffix;
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  const counters = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) {
      countTo(e.target, +e.target.dataset.count, 1800, e.target.dataset.suffix || '');
      counters.unobserve(e.target);
    }
  }, { threshold: .6 });
  $$('[data-count]').forEach((el) => counters.observe(el));

  // Typing in the new tab search box.
  async function typeLoop(el, phrases, onDone) {
    for (let i = 0; ; i = (i + 1) % phrases.length) {
      const p = phrases[i];
      for (let c = 1; c <= p.length; c++) { el.textContent = p.slice(0, c); await wait(55 + Math.random() * 60); }
      if (onDone) await onDone(p, true);
      await wait(1900);
      if (onDone) await onDone(p, false);
      for (let c = p.length; c >= 0; c--) { el.textContent = p.slice(0, c); await wait(22); }
      await wait(350);
    }
  }
  const typed = $('#typed');
  if (typed) {
    if (calm) typed.textContent = 'quiet browsers for mac';
    else typeLoop(typed, ['quiet browsers for mac', 'how many trackers on a news site', 'pasta al limone recipe']);
  }

  // Address bar answers.
  const barTyped = $('#barTyped'), barAnswer = $('#barAnswer');
  const answers = { '12 km in miles': '7.456 mi', '1280 / 16 * 9': '720', '72°F in C': '22.22 °C', '3 hours in minutes': '180 min' };
  let barStarted = false;
  const startBar = () => {
    if (barStarted || !barTyped) return; barStarted = true;
    if (calm) { barTyped.textContent = '12 km in miles'; $('b', barAnswer).textContent = answers['12 km in miles']; barAnswer.classList.add('on'); return; }
    typeLoop(barTyped, Object.keys(answers), async (p, shown) => {
      if (shown) { $('b', barAnswer).textContent = answers[p]; barAnswer.classList.add('on'); } else barAnswer.classList.remove('on');
    });
  };

  // The menu on phones, and which section you're in.
  const menuBtn = $('#menuBtn'), menu = $('#menu');
  if (menuBtn) {
    const open = (on) => { menu.hidden = !on; menuBtn.setAttribute('aria-expanded', on); };
    menuBtn.addEventListener('click', () => open(menu.hidden));
    menu.addEventListener('click', (e) => e.target.closest('a') && open(false));
    document.addEventListener('click', (e) => { if (!menu.hidden && !e.target.closest('.nav')) open(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !menu.hidden) { open(false); menuBtn.focus(); } });
    const links = new Map($$('.nav-links a[href^="#"]:not(.nav-cta)').map((a) => [a.getAttribute('href').slice(1), a]));
    const near = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) for (const [id, a] of links) a.classList.toggle('here', id === ({ back: 'new', together: 'new', more: 'new', pieces: 'new', burner: 'privacy' }[e.target.id] || e.target.id)); }, { rootMargin: '-45% 0px -50% 0px' });
    $$('main > section').forEach((x) => near.observe(x));
  }

  // The launcher: made-up tabs and notes, but the same reader of times as the app (when.js).
  const lxq = $('#lxq'), lxl = $('#lxl');
  if (lxq) {
    const ICON = { tab: '<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M2 6.25h12"/>', note: '<rect x="3" y="2.5" width="10" height="11" rx="1.75"/><path d="M5.75 6h4.5M5.75 9h2.75"/>', history: '<circle cx="8" cy="8" r="5.75"/><path d="M8 4.9V8l2.1 1.4"/>', command: '<path d="m3.25 4.75 3.25 3.25-3.25 3.25M8.25 11.25h4.5"/>', task: '<circle cx="8" cy="8" r="5.75"/><path d="m5.75 8.1 1.6 1.6 2.9-3.2"/>', search: '<circle cx="7" cy="7" r="4.25"/><path d="m13 13-2.9-2.9"/>' };
    const HAVE = [
      ['tab', 'Three slow days in Lisbon', 'lisbon.example/three-days'], ['tab', 'Inbox', 'mail.example'], ['tab', 'The slow web, revisited', 'fieldnotes.blog/slow-web'],
      ['note', 'Trip to Lisbon', 'Book the tram, pack the camera'], ['note', 'Meeting with Sara', 'Budget, dates, next steps'], ['note', 'Sourdough', '500 g flour, 350 g water'],
      ['history', 'Flights to Lisbon', 'flights.example/lis'], ['history', 'How to feed a sourdough starter', 'bread.example/starter'], ['history', 'Quiet mechanical keyboards', 'keys.example/quiet'],
      ['command', 'New Private Window', 'Window'], ['command', 'Record This Tab', 'Page'], ['command', 'Take Screenshot', 'Page'], ['command', 'Focus and Time per Site', 'Page'],
    ];
    const NAMES = { tab: 'Open tabs', note: 'Notes', command: 'Commands', history: 'History' };
    let rows = [], at = 0, mine = false;
    const timeOf = (t) => new Date(t).toLocaleString(undefined, { weekday: 'long', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    const make = (tag, props, ...kids) => { const el = Object.assign(document.createElement(tag), props); el.append(...kids); return el; };
    const mark = () => rows.forEach((r, i) => r.el.setAttribute('aria-selected', i === at));
    function draw() {
      const text = lxq.value.trim(), q = text.toLowerCase();
      const words = q.split(/\s+/).filter(Boolean);
      const hits = HAVE.filter(([k, t, s]) => (q ? words.every((w) => `${t} ${s}`.toLowerCase().includes(w)) : k === 'tab' || k === 'note'));
      const out = [];
      rows = []; at = 0;
      const add = (kind, title, sub, run) => {
        const icon = make('span', {}); icon.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true">${ICON[kind]}</svg>`;
        const el = make('div', { className: 'lx-row' }, icon, make('div', {}, make('b', { textContent: title }), make('small', { textContent: sub })));
        el.setAttribute('role', 'option');
        const i = rows.length;
        el.addEventListener('pointermove', () => { at = i; mark(); });
        el.addEventListener('click', run);
        rows.push({ el, run }); out.push(el);
      };
      const read = text && window.operecsWhen ? window.operecsWhen(text) : { text, due: null };
      const task = () => add('task', `Add task: ${read.text}`, read.due ? timeOf(read.due) : 'No reminder', () => { say(read.due ? `Added. In Operecs you'd be reminded ${timeOf(read.due)}.` : 'Added to your tasks.'); lxq.value = ''; draw(); });
      if (read.due) task();
      for (const kind of ['tab', 'note', 'command', 'history']) {
        const some = hits.filter((x) => x[0] === kind).slice(0, 3);
        if (some.length) out.push(make('p', { className: 'lx-sec', textContent: NAMES[kind] }));
        for (const [, t, s] of some) add(kind, t, s, () => say({ tab: 'In Operecs, that tab comes to the front.', note: 'In Operecs, the note opens beside the page.', history: 'In Operecs, that page opens in a tab.', command: 'In Operecs, that runs right away.' }[kind]));
      }
      if (text) { add('search', text, 'Search or open', () => say('In Operecs, this searches the web.')); if (!read.due) task(); }
      lxl.replaceChildren(...out);
      mark();
    }
    lxq.addEventListener('input', () => { mine = true; draw(); });
    lxq.addEventListener('focus', () => { mine = true; });
    lxq.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { at = (at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length; mark(); rows[at].el.scrollIntoView({ block: 'nearest' }); }
      else if (e.key === 'Enter' && rows[at]) rows[at].run();
      else if (e.key === 'Escape') { lxq.value = ''; draw(); }
      else return;
      e.preventDefault();
    });
    $$('[data-try]').forEach((b) => b.addEventListener('click', () => { mine = true; lxq.value = b.dataset.try; draw(); if (matchMedia('(pointer: fine)').matches) lxq.focus({ preventScroll: true }); }));
    draw();
    // Shows itself once when it comes into view; the moment you touch it, it's yours.
    if (!calm) new IntersectionObserver(async ([e], o) => {
      if (!e.isIntersecting) return;
      o.disconnect();
      await wait(900);
      for (const text of ['lisbon', 'call Anna tomorrow at 3']) {
        for (let c = 1; c <= text.length; c++) { if (mine) return; lxq.value = text.slice(0, c); draw(); await wait(70); }
        for (let n = 0; n < 24; n++) { if (mine) return; await wait(100); }
      }
    }, { threshold: .6 }).observe($('#lx'));
  }

  // Focus: the clock on its card.
  const clock = $('#focusClock');
  if (clock && !calm) {
    let left = 42 * 60 + 10;
    setInterval(() => { left = left > 1 ? left - 1 : 3600; clock.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`; }, 1000);
  }

  // After a click on Download: the steps for the first time light up.
  $$('a.btn[data-download], a[data-dl]').forEach((a) => a.addEventListener('click', () => {
    if (!/\.(dmg|exe)$/.test(a.href)) return;
    const steps = $('#steps');
    steps.classList.add('now');
    setTimeout(() => steps.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'center' }), 500);
  }));

  // What's new: tasks being written, a recording's clock, and bars that hide.
  const taskTyped = $('#taskTyped');
  if (taskTyped) {
    const said = [['call Anna tomorrow at 3', 'Call Anna', 'Tomorrow, 15:00'], ['pay rent on 1 january', 'Pay rent', '1 Jan, 9:00'], ['water the plants friday morning', 'Water the plants', 'Friday, 9:00'], ['stretch in 20 minutes', 'Stretch', 'In 20 min']];
    const list = $('#taskList'), when = $('#taskWhen');
    const add = ([, text, time]) => {
      const row = document.createElement('div');
      row.className = 'd-task';
      for (const [tag, t] of [['i', ''], ['span', text], ['small', time]]) row.append(Object.assign(document.createElement(tag), { textContent: t }));
      list.prepend(row);
      while (list.children.length > 3) list.lastChild.remove();
    };
    add(said[2]); add(said[1]);
    if (calm) { taskTyped.textContent = said[0][0]; when.textContent = `\u201c${said[0][1]}\u201d \u00b7 ${said[0][2]}`; }
    else {
      let seen = false;
      new IntersectionObserver(([e]) => { seen = e.isIntersecting; }).observe(list);
      (async () => {
        for (let i = 0; ; i = (i + 1) % said.length) {
          while (!seen || document.hidden) await wait(400);
          const task = said[i];
          for (let c = 1; c <= task[0].length; c++) { taskTyped.textContent = task[0].slice(0, c); await wait(50 + Math.random() * 45); }
          when.textContent = `\u201c${task[1]}\u201d \u00b7 ${task[2]}`;
          await wait(1300);
          taskTyped.textContent = when.textContent = '';
          add(task);
          await wait(1700);
        }
      })();
    }
    let sec = 7;
    if (!calm) setInterval(() => { sec = (sec + 1) % 600; $('#recTime').textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; }, 1000);
    const hide = $('#hideDemo');
    const flip = () => hide.setAttribute('aria-pressed', hide.getAttribute('aria-pressed') !== 'true');
    let own = false;
    hide.addEventListener('click', () => { own = true; flip(); });
    if (!calm) setInterval(() => { if (!own) flip(); }, 2600);
  }

  // Drawings with a choice in them: the button pressed decides how the drawing looks. They go through
  // their choices by themselves until somebody chooses.
  for (const [id, key, every] of [['quad', 'shape', 0], ['restyle', 'look', 2600], ['looks', 'look', 2800], ['sideDemo', 'app', 3200]]) {
    const el = $('#' + id);
    if (!el) continue;
    const buttons = $$(`button[data-${key}]`, el);
    const pick = (b) => { el.dataset[key] = b.dataset[key]; buttons.forEach((x) => x.setAttribute('aria-pressed', x === b)); };
    let own = calm || !every;
    buttons.forEach((b) => b.addEventListener('click', () => { own = true; pick(b); }));
    if (!own) setInterval(() => { if (!own && el.closest('.seen')) pick(buttons[(buttons.findIndex((b) => b.dataset[key] === el.dataset[key]) + 1) % buttons.length]); }, every);
  }
  const vol = $('#vol');
  if (vol) {
    const bars = $('#volBars');
    bars.innerHTML = Array.from({ length: 24 }, (_, i) => `<i style="animation-delay:${-(i * 37 % 90) / 100}s;animation-duration:${.5 + (i * 7 % 5) / 8}s"></i>`).join('');
    const set = () => {
      $('#volN').textContent = vol.value; vol.style.setProperty('--at', `${vol.value / 3}%`);
      bars.style.setProperty('--hot', Math.max(0, (vol.value - 100) / 200));
      [...bars.children].forEach((b, i) => b.style.setProperty('--v', vol.value / 300 * (38 + 62 * Math.abs(Math.sin(i * 1.7 + .6)))));
    };
    vol.addEventListener('input', set); set();
  }
  const paperDay = $('#paperDay');
  if (paperDay) paperDay.textContent = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });

  // Features: a list on the left, its panel on the right. It only changes when you ask it to.
  const box = $('#principles');
  if (box) {
    const tabs = $$('[role="tab"]', box);
    pickTabs(tabs, (on) => {
      $$('.p-panel', box).forEach((p) => p.classList.toggle('show', p.id === on.getAttribute('aria-controls')));
      if (on.id === 't-bar') startBar();
      if (on.id === 't-sync') scramble();
    });
    const panels = $('.p-panels', box);
    panels.addEventListener('pointermove', (e) => { const b = panels.getBoundingClientRect(); panels.style.setProperty('--mx', `${e.clientX - b.left}px`); panels.style.setProperty('--my', `${e.clientY - b.top}px`); });
  }

  // Horizontal / vertical tabs toggle.
  const demoTabs = $('.demo-tabs');
  $$('.seg button').forEach((b) => b.addEventListener('click', () => {
    demoTabs.dataset.layout = b.dataset.layout;
    $$('.seg button').forEach((x) => x.setAttribute('aria-pressed', x === b));
  }));

  // Extension switches.
  $$('.ext em').forEach((sw) => sw.addEventListener('click', () => sw.classList.toggle('on')));

  // Sync: what the server sees is noise.
  const cipher = $('#cipher');
  let scrambling = 0;
  function scramble() {
    if (!cipher || calm) return;
    clearInterval(scrambling);
    const hex = '0123456789abcdef';
    scrambling = setInterval(() => {
      cipher.textContent = Array.from({ length: 14 }, (_, i) => (i === 4 || i === 9 ? '·' : hex[Math.random() * 16 | 0])).join('');
    }, 90);
  }

  // Link cleaner.
  const dirty = $('#dirty'), cleanBtn = $('#cleanBtn');
  if (dirty) {
    const base = 'https://shop.example.com/lamp/aurora';
    const junk = ['?utm_source=newsletter', '&utm_medium=email', '&utm_campaign=autumn_sale', '&fbclid=IwAR2xQ9k_Lm7Tz', '&gclid=Cj0KCQjw8'];
    const render = () => { dirty.classList.remove('clean'); dirty.innerHTML = `<span class="base">${base}</span>` + junk.map((j) => `<span class="tr">${j}</span>`).join(''); cleanBtn.textContent = 'Clean this link'; };
    render();
    cleanBtn.addEventListener('click', () => {
      if (dirty.classList.contains('clean')) return render();
      dirty.classList.add('clean'); cleanBtn.textContent = 'Show the original';
      $('#cleanFoot').textContent = `${junk.length} tracking tags removed. The page is the same; the trail isn't.`;
    });
    new IntersectionObserver(([e], o) => { if (e.isIntersecting) { setTimeout(() => { if (!dirty.classList.contains('clean')) cleanBtn.click(); }, 1400); o.disconnect(); } }, { threshold: .8 }).observe(dirty);
  }

  // Keyboard: lights up the keys of the shortcut you point at.
  const kb = $('#kb');
  if (kb) {
    const rows = [
      ['esc', '1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-', '=', 'delete:w15'],
      ['tab:w15', 'q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p', '[', ']', '\\'],
      ['caps:w18', 'a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', ';', "'", 'return:w18'],
      ['shift:w22', 'z', 'x', 'c', 'v', 'b', 'n', 'm', ',', '.', '/', 'shift:w22'],
      ['fn', 'ctrl', 'opt', 'cmd:w125', ':w6', 'cmd:w125', 'opt', '←', '→'],
    ];
    const label = { cmd: '⌘', shift: '⇧', opt: '⌥', ctrl: '⌃', delete: '⌫', return: '↩', tab: '⇥', caps: '⇪' };
    kb.innerHTML = rows.map((r) => `<div class="kb-row">${r.map((k) => {
      const [name, cls] = k.split(':');
      return `<span class="key ${cls || ''}" data-k="${name}">${label[name] || name.toUpperCase()}</span>`;
    }).join('')}</div>`).join('');
    const items = $$('#shortcuts li');
    const light = (li) => {
      items.forEach((x) => x.classList.toggle('on', x === li));
      const keys = li ? li.dataset.keys.split(' ') : [];
      $$('.key', kb).forEach((k) => k.classList.toggle('lit', keys.includes(k.dataset.k)));
    };
    let auto = 0, n = 0;
    const cycle = () => { light(items[n++ % items.length]); };
    const startAuto = () => { if (calm) return light(items[0]); clearInterval(auto); cycle(); auto = setInterval(cycle, 1800); };
    items.forEach((li) => li.addEventListener('pointerenter', () => { clearInterval(auto); light(li); }));
    $('#shortcuts').addEventListener('pointerleave', startAuto);
    new IntersectionObserver(([e], o) => { if (e.isIntersecting) { startAuto(); o.disconnect(); } }, { threshold: .4 }).observe(kb);
  }

  // Changes page: filter releases by kind of change.
  const timeline = $('#timeline');
  $$('.filters button').forEach((b) => b.addEventListener('click', () => {
    const f = b.dataset.filter;
    $$('.filters button').forEach((x) => x.setAttribute('aria-pressed', x === b));
    $$('.rel', timeline).forEach((rel) => {
      let any = false;
      $$('.grp, li[data-type]', rel).forEach((el) => { const on = f === 'all' || el.dataset.type === f; el.hidden = !on; any ||= on; });
      rel.hidden = !any;
      if (any) rel.classList.add('in');
    });
    $('.empty', timeline).hidden = $$('.rel:not([hidden])', timeline).length > 0;
  }));

  // Copy the Homebrew command.
  const toast = $('#toast');
  let toastT = 0;
  function say(msg) {
    toast.textContent = msg;
    toast.classList.add('on');
    clearTimeout(toastT);
    toastT = setTimeout(() => toast.classList.remove('on'), 2600);
  }
  $$('[data-copy]').forEach((b) => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(b.dataset.copy); say('Copied. Paste it in Terminal.'); }
    catch { say(b.dataset.copy); }
  }));

  // Buttons lean toward the cursor.
  if (!calm && matchMedia('(pointer: fine)').matches) {
    $$('.magnetic').forEach((b) => {
      b.addEventListener('pointermove', (e) => { const r = b.getBoundingClientRect(); b.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * .18}px, ${(e.clientY - r.top - r.height / 2) * .3}px)`; });
      b.addEventListener('pointerleave', () => { b.style.transform = ''; });
    });
    $$('.card').forEach((c) => c.addEventListener('pointermove', (e) => { const r = c.getBoundingClientRect(); c.style.setProperty('--mx', `${e.clientX - r.left}px`); c.style.setProperty('--my', `${e.clientY - r.top}px`); }));
  }

  // The download button fits the visitor's computer. Everything is worked out here in the page.
  const uaData = navigator.userAgentData;
  const ua = navigator.userAgent;
  const os = /Android|iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1) ? 'other' // iPads say they're Macs
    : /Windows/.test(ua) ? 'win' : /Macintosh/.test(ua) ? 'mac' : 'other';
  // Every Mac browser's user agent says "Intel". Chromium tells the truth when asked; in Safari and
  // Firefox the graphics chip does: only Apple's own reads ASTC textures, others are named.
  async function isIntelMac() {
    let gpu = '';
    try {
      const gl = document.createElement('canvas').getContext('webgl');
      const info = gl && gl.getExtension('WEBGL_debug_renderer_info');
      gpu = gl ? String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)) : '';
      if (/Apple M\d/.test(gpu) || (gl && gl.getExtension('WEBGL_compressed_texture_astc'))) return false;
    } catch {}
    try {
      const { architecture } = uaData ? await uaData.getHighEntropyValues(['architecture']) : {};
      if (architecture) return architecture === 'x86';
    } catch {}
    return /Intel|AMD|Radeon|NVIDIA|GeForce/i.test(gpu) || gpu === 'Apple GPU'; // Safari on an Intel Mac says "Apple GPU" too
  }
  const FILES = { arm: /-arm64\.dmg$/, intel: /^Operecs-[\d.]+\.dmg$/, win: /^Operecs-Setup-.*\.exe$/ };
  const NAMES = { arm: 'macOS on Apple silicon', intel: 'macOS on Intel', win: 'Windows', other: 'For Mac and Windows computers' };
  const LABELS = { arm: 'Download for Mac', intel: 'Download for Intel Mac', win: 'Download for Windows', other: 'See the downloads' };
  document.documentElement.dataset.os = os;
  const computer = os === 'mac' ? isIntelMac().then((intel) => (intel ? 'intel' : 'arm')) : Promise.resolve(os);
  computer.then((kind) => {
    $$('[data-dl-label]').forEach((el) => { el.textContent = LABELS[kind]; });
    $$('[data-platform]').forEach((el) => { el.textContent = NAMES[kind]; });
  });
  // Point the buttons at the newest release's files (without this they open its page).
  Promise.all([computer, fetch('https://api.github.com/repos/ezzeldinzozz-svg/operecs-browser/releases/latest').then((r) => (r.ok ? r.json() : Promise.reject()))])
    .then(([kind, rel]) => {
      const file = (k) => ((rel.assets || []).find((a) => FILES[k] && FILES[k].test(a.name)) || {}).browser_download_url;
      if (file(kind)) $$('a[data-download]').forEach((a) => { if (!a.classList.contains('nav-cta')) a.href = file(kind); });
      $$('a[data-dl]').forEach((a) => { if (file(a.dataset.dl)) a.href = file(a.dataset.dl); });
      if (rel.tag_name) $$('[data-version]').forEach((el) => { el.textContent = rel.tag_name; });
    })
    .catch(() => {});
})();
