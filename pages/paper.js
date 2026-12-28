'use strict';

// The paper (lib/later.js): pages saved for later, laid out as a front page; each opens as a story to
// read, or is read aloud, one after another. Everything shown comes from the copies kept on this
// computer. The words are a website's, so they are only ever set as text, never as markup.

(() => {
  const $ = (id) => document.getElementById(id);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const make = (tag, cls = '', text = '') => Object.assign(document.createElement(tag), { className: cls, textContent: text });
  const DRAW = {
    back: '<svg viewBox="0 0 16 16"><path d="M9.750 3.750 5.500 8l4.250 4.250"/></svg>',
    tick: '<svg viewBox="0 0 16 16"><path d="m3.500 8.500 3 3 6-7"/></svg>',
    out: '<svg viewBox="0 0 16 16"><path d="M6.500 3.500h-3v9h9v-3M9.250 3.250h3.500v3.500M12.500 3.500 7.750 8.250"/></svg>',
    ear: '<svg viewBox="0 0 16 16"><path d="M2.750 6.250v3.500H5l3 2.500v-8.500l-3 2.500z"/><path d="M10.500 6.100a2.700 2.700 0 0 1 0 3.800M12.300 4.300a5.200 5.200 0 0 1 0 7.400"/></svg>',
    play: '<svg viewBox="0 0 20 20"><path d="M6 3.800a.8.8 0 0 1 1.200-.7l9.200 6.200a.8.8 0 0 1 0 1.400l-9.200 6.200a.8.8 0 0 1-1.200-.7z"/></svg>',
    pause: '<svg viewBox="0 0 20 20"><rect x="4.500" y="3.500" width="4" height="13" rx="1.200"/><rect x="11.500" y="3.500" width="4" height="13" rx="1.200"/></svg>',
    x: '<svg viewBox="0 0 16 16"><path d="m4 4 8 8M12 4l-8 8"/></svg>',
  };
  const plural = (n, one) => `${n} ${one}${n === 1 ? '' : 's'}`;
  const long = (m) => (m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`);

  let stories = []; // this edition, the story on top first; stories finished while it's open stay in it
  const done = new Set();
  let shown = null; // the story on screen
  const urls = new Map(); // pictures: "id.n" -> a promise of its address
  const picture = (id, n) => {
    const key = `${id}.${n}`;
    if (!urls.has(key)) urls.set(key, browserAPI.paperPicture(id, n).then((bytes) => (bytes ? URL.createObjectURL(new Blob([bytes])) : '')));
    return urls.get(key);
  };
  async function show(img, id, n) {
    const src = await picture(id, n);
    if (!src) return void (img.closest('.shot, .hero, figure') || img).remove();
    img.src = src;
    await img.decode().catch(() => {});
    img.classList.add('on');
  }

  // ---------------------------------------------------------------- the front page

  const edition = () => { const h = new Date().getHours(); return h >= 4 && h < 12 ? 'Morning' : h >= 12 && h < 17 ? 'Afternoon' : 'Evening'; };
  function masthead() {
    const name = `${edition()} Paper`;
    $('name').setAttribute('aria-label', name);
    $('name').replaceChildren(...[...name].map((c, i) => { const s = make('span', 'l', c === ' ' ? '\u00a0' : c); s.style.setProperty('--i', i); s.setAttribute('aria-hidden', 'true'); return s; }), make('i', 'stop'));
    const now = new Date();
    $('ear-date').replaceChildren(make('b', '', now.toLocaleDateString('en-US', { weekday: 'long' })), now.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }));
    const left = stories.filter((s) => s.words && !done.has(s.id));
    const listen = make('button', '', 'Listen to all of it');
    listen.addEventListener('click', () => player.start(left[0] || stories.find((s) => s.words)));
    $('ear-time').replaceChildren(make('b', '', plural(left.length, 'story').replace('storys', 'stories')), `${long(left.reduce((n, s) => n + s.minutes, 0))} to read`, make('br'));
    if (left.length) $('ear-time').append(listen);
  }

  function item(s, cls, { says = true, shot = true } = {}) {
    const e = make('div', `item ${cls}`);
    e.dataset.id = s.id;
    e.lang = s.lang || 'en';
    e.dir = s.dir;
    if (done.has(s.id)) e.classList.add('done');
    if (s.coming) e.classList.add('coming');
    if (shot && s.lead) {
      const box = make('div', 'shot');
      const img = make('img');
      img.alt = '';
      box.append(img);
      e.append(box);
      show(img, s.id, s.lead.n);
    }
    const kicker = make('p', 'kicker');
    if (/^data:image\//.test(s.icon)) kicker.append(Object.assign(make('img'), { src: s.icon, alt: '' }));
    kicker.append(make('span', '', [s.site, s.minutes && `${s.minutes} min`, s.coming && 'on its way'].filter(Boolean).join(' \u00b7 ')));
    const h = make('h2');
    const a = make('a');
    a.href = s.url;
    a.append(make('u', '', s.title));
    a.addEventListener('click', (ev) => {
      if (ev.metaKey || ev.ctrlKey || !s.words) { ev.preventDefault(); return void browserAPI.paperOpen(s.url); }
      ev.preventDefault();
      open(s.id, e);
    });
    h.append(a);
    const words = make('div');
    words.append(kicker, h);
    if (e.firstChild && /lead|w12/.test(cls)) e.append(kicker, h);
    else e.append(...words.childNodes);
    if (says && (s.opening.length || s.excerpt)) {
      const p = make('div', 'says');
      if (cls.includes('lead') && s.opening.length) p.append(...s.opening.map((t) => make('p', '', t)));
      else p.textContent = s.excerpt && s.excerpt.length > 60 ? s.excerpt : s.opening[0] || s.excerpt;
      e.append(p);
    }
    const tick = make('button', 'tick');
    tick.innerHTML = DRAW.tick; // fixed drawing
    tick.title = done.has(s.id) ? 'Put it back' : 'Done with it';
    tick.setAttribute('aria-label', tick.title);
    tick.addEventListener('click', (ev) => { ev.stopPropagation(); finish(s.id, !done.has(s.id), true); });
    e.append(tick);
    return e;
  }

  function front(arrive = false) {
    const full = stories.filter((s) => s.words || s.coming);
    const brief = stories.filter((s) => !s.words && !s.coming);
    const box = $('stories');
    const [lead, ...rest] = full;
    const out = [];
    if (lead) {
      out.push(item(lead, `lead edge${rest.length ? '' : ' alone'}${lead.lead ? '' : ' wordy'}`));
      const beside = rest.splice(0, 2);
      if (beside.length) {
        const side = make('div', 'side');
        beside.forEach((s, i) => side.append(item(s, '', { shot: i === 0 || !!lead.lead })));
        out.push(side);
      }
      while (rest.length) {
        const row = rest.splice(0, rest.length === 4 ? 2 : 3);
        row.forEach((s, i) => out.push(item(s, `tier w${12 / row.length}${i ? '' : ' edge'}`)));
      }
    }
    box.replaceChildren(...out);
    box.querySelectorAll('.item').forEach((e, i) => e.style.setProperty('--i', i));
    $('briefs').hidden = !brief.length;
    $('briefs').lastElementChild.replaceChildren(...brief.map((s) => item(s, '', { says: false })));
    const over = full.length > 0 && full.every((s) => done.has(s.id));
    $('over').hidden = !over;
    if (over) $('over').textContent = `That was the paper. ${long(full.reduce((n, s) => n + s.minutes, 0))} well spent.`;
    masthead();
    $('front').classList.toggle('arrive', arrive);
    $('none').hidden = stories.length > 0;
    $('front').hidden = !stories.length || !!shown;
    document.title = stories.length ? `${edition()} Paper` : 'Paper';
  }

  let undoing = 0;
  function finish(id, yes, say = false) {
    if (yes) done.add(id);
    else done.delete(id);
    browserAPI.paperRead(id, yes);
    if (!shown) front();
    if (!say || !yes) return void ($('toast').hidden = true);
    const s = stories.find((x) => x.id === id);
    $('toast').firstElementChild.textContent = `Done with \u201c${s.title.length > 38 ? `${s.title.slice(0, 36).trimEnd()}\u2026` : s.title}\u201d`;
    $('toast').hidden = false;
    $('toast').lastElementChild.onclick = () => finish(id, false);
    clearTimeout(undoing);
    undoing = setTimeout(() => ($('toast').hidden = true), 6000);
  }

  // ---------------------------------------------------------------- one story

  const move = async (change, from = null, to = null) => { // headline and picture fly between the two
    const name = (el, on) => {
      if (!el) return;
      const [h, p] = [el.querySelector('h1, h2'), el.querySelector('.hero, .shot')];
      if (h) h.style.viewTransitionName = on ? 'headline' : '';
      if (p) p.style.viewTransitionName = on ? 'picture' : '';
    };
    if (calm.matches || !document.startViewTransition || document.hidden) return change();
    name(from, true);
    let target = null;
    const t = document.startViewTransition(async () => {
      name(from, false);
      await change();
      target = to && to();
      name(target, true);
    });
    await t.finished.catch(() => {});
    name(target, false);
  };
  const cardOf = (id) => document.querySelector(`#front .item[data-id="${CSS.escape(id)}"]`);

  let spot = 0; // where the front page was scrolled to
  async function open(id, from = null) {
    const s = await browserAPI.paperStory(id);
    if (!s) return;
    const hero = s.lead && s.lead.n !== 'p' ? await picture(id, s.lead.n) : '';
    if (!shown) spot = scrollY;
    const at = from || (shown ? null : cardOf(id));
    await move(async () => {
      shown = s;
      $('front').hidden = true;
      $('toast').hidden = true;
      await build(s, hero);
      $('story').hidden = false;
      scrollTo(0, 0);
      if (location.hash !== `#${id}`) history.pushState({ id }, '', `#${id}`);
      document.title = s.title;
    }, at, () => $('story'));
    line();
    player.follow();
  }
  async function close(push = true) {
    if (!shown) return;
    const { id } = shown;
    await move(() => {
      shown = null;
      $('story').hidden = true;
      $('story').replaceChildren();
      front();
      scrollTo(0, spot);
      if (push) history.pushState({}, '', location.pathname);
    }, scrollY < innerHeight * 0.8 ? $('story') : null, () => cardOf(id));
  }
  addEventListener('popstate', () => { const id = location.hash.slice(1); if (id) open(id); else close(false); });

  const order = () => stories.filter((s) => s.words);
  const after = (id, by = 1) => { const l = order(); return l[l.findIndex((s) => s.id === id) + by] || null; };

  async function build(s, hero) {
    const box = $('story');
    const nav = make('nav');
    const tool = (label, svg, fn) => { const b = make('button'); b.innerHTML = svg; b.append(label); b.addEventListener('click', fn); return b; };
    nav.append(tool('The paper', DRAW.back, () => close()), make('span', 'gap'), tool('Listen', DRAW.ear, () => player.start(s)), tool('Original page', DRAW.out, () => browserAPI.paperOpen(s.url)), tool('Done', DRAW.tick, () => { finish(s.id, true); const n = order().find((x) => !done.has(x.id)); if (n) open(n.id); else close(); }));
    const head = make('header');
    const kicker = make('p', 'kicker');
    const known = stories.find((x) => x.id === s.id);
    if (known && /^data:image\//.test(known.icon)) kicker.append(Object.assign(make('img'), { src: known.icon, alt: '' }));
    kicker.append(make('span', '', [s.site || new URL(s.url).hostname.replace(/^www\./, ''), `${s.minutes} min`].join(' \u00b7 ')));
    const h = make('h1', '', s.title);
    head.append(kicker, h);
    const when = s.published && !isNaN(new Date(s.published)) ? new Date(s.published).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '';
    if (s.byline || when) head.append(make('p', 'by', [s.byline && (/^by /i.test(s.byline) ? s.byline : `By ${s.byline}`), when].filter(Boolean).join(', ')));
    head.lang = s.lang || 'en';
    head.dir = s.dir;
    box.replaceChildren(nav, head);
    if (hero) {
      const f = make('div', 'hero');
      const img = Object.assign(make('img'), { src: hero, alt: '' });
      if (s.lead.w && s.lead.h) f.style.aspectRatio = `${s.lead.w} / ${s.lead.h}`;
      f.append(img);
      box.append(f);
      await img.decode().catch(() => {});
    }
    const text = make('div', 'text');
    text.lang = s.lang || 'en';
    text.dir = s.dir;
    s.blocks.forEach((b, i) => {
      if (b.t === 'img') {
        if (s.lead && b.n === s.lead.n) return; // it's on top already
        const f = make('figure', b.w > 900 && b.w > b.h ? 'wide' : '');
        const img = Object.assign(make('img'), { alt: b.alt || '' });
        if (b.w && b.h) Object.assign(img, { width: b.w, height: b.h });
        f.append(img);
        if (b.cap) f.append(make('figcaption', '', b.cap));
        show(img, s.id, b.n);
        return void text.append(f);
      }
      const e = b.t === 'li' || b.t === 'tr' ? make('div', b.t) : make({ p: 'p', h2: 'h2', h3: 'h3', q: 'blockquote', pre: 'pre' }[b.t] || 'p');
      e.dataset.n = i;
      for (const [words, flags = '', href = ''] of b.r) {
        let n = document.createTextNode(words);
        for (const [f, tag] of [['c', 'code'], ['i', 'em'], ['b', 'strong']]) if (flags.includes(f)) { const x = make(tag); x.append(n); n = x; }
        if (href) {
          const a = make('a');
          a.href = href;
          a.addEventListener('click', (ev) => { ev.preventDefault(); browserAPI.paperOpen(href); });
          a.append(n);
          n = a;
        }
        e.append(n);
      }
      text.append(e);
    });
    box.append(text);
    const next = after(s.id);
    const end = make('div', 'end');
    end.append(make('small', '', next ? `Next \u00b7 ${next.minutes} min` : 'The last story'));
    const go = make('button', '', next ? next.title : 'Back to the paper');
    go.addEventListener('click', () => { finish(s.id, true); if (next) open(next.id); else close(); });
    end.append(go);
    box.append(end);
    ended.disconnect();
    ended.observe(end);
  }
  // Read to the end: done with it
  const ended = new IntersectionObserver((list) => { if (shown && scrollY > 200 && list.some((e) => e.isIntersecting) && !done.has(shown.id)) finish(shown.id, true); });

  const line = () => { const most = document.documentElement.scrollHeight - innerHeight; $('read-line').style.transform = `scaleX(${shown && most > 40 ? Math.min(1, scrollY / most) : 0})`; };
  addEventListener('scroll', line, { passive: true });
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    if (e.key === 'Escape' && shown) close();
    else if (shown && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) { const n = after(shown.id, e.key === 'ArrowRight' ? 1 : -1); if (n) open(n.id); }
    else if (e.key === 'l') player.on ? player.toggle() : player.start(shown || order().find((s) => !done.has(s.id)));
    else if (e.key === ' ' && player.on && e.target.tagName !== 'BUTTON') player.toggle();
    else return;
    e.preventDefault();
  });

  // ---------------------------------------------------------------- read aloud, one after another

  const player = (() => {
    const RATES = [1, 1.2, 1.5, 1.8, 0.85];
    const kept = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { return null; } };
    let rate = RATES.includes(Number(kept('paper-rate'))) ? Number(kept('paper-rate')) : 1;
    let now = null; // { story, parts: [{ text, n, from }], part, char, before }
    let talking = false;
    let turn = 0; // utterances of an earlier turn are over
    let scrolled = 0; // the reader scrolled away by hand at…

    // a title, then its paragraphs; long ones by sentences
    function partsOf(s) {
      const parts = [{ text: s.title, n: -1, from: 0 }];
      s.blocks.forEach((b, n) => {
        if (!b.r || b.t === 'pre') return;
        const text = b.r.map((r) => r[0]).join('');
        if (text.length < 700) return parts.push({ text, n, from: 0 });
        let part = null;
        for (const { segment, index } of new Intl.Segmenter(s.lang || 'en', { granularity: 'sentence' }).segment(text)) {
          if (!part || part.text.length + segment.length > 600) parts.push((part = { text: '', n, from: index }));
          part.text += segment;
        }
      });
      return parts;
    }
    const ODD = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|kathy|ralph|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley)\b/i;
    function voicesFor(lang) {
      const two = (lang || 'en').slice(0, 2).toLowerCase();
      const good = (v) => (/premium/i.test(v.name) ? 3 : /enhanced|siri/i.test(v.name) ? 2 : v.default ? 1 : 0);
      return speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(two) && !ODD.test(v.name)).sort((a, b) => good(b) - good(a) || a.name.localeCompare(b.name));
    }
    function voices() {
      const list = voicesFor(now && now.story.lang);
      const was = kept('paper-voice');
      $('p-voice').replaceChildren(...list.map((v) => new Option(v.name.replace(/\s*\(English.*?\)/, ''), v.voiceURI, false, v.voiceURI === was)));
      $('p-voice').hidden = list.length < 2;
      return list.find((v) => v.voiceURI === $('p-voice').value) || list[0] || null;
    }

    function rangeIn(part, from, to) { // characters of what is said, in the story on screen
      if (!shown || shown.id !== now.story.id) return null;
      const el = part.n < 0 ? $('story').querySelector('h1') : $('story').querySelector(`[data-n="${part.n}"]`);
      if (!el) return null;
      const range = document.createRange();
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let at = 0;
      let begun = false;
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (!begun && at + n.length > part.from + from) { range.setStart(n, part.from + from - at); begun = true; }
        if (begun && at + n.length >= part.from + to) { range.setEnd(n, part.from + to - at); return range; }
        at += n.length;
      }
      return begun ? (range.setEndAfter(el.lastChild), range) : null;
    }
    function light(char, length) {
      const part = now.parts[now.part];
      const sentence = [...new Intl.Segmenter(now.story.lang || 'en', { granularity: 'sentence' }).segment(part.text)].find((x) => char < x.index + x.segment.length);
      const set = (name, range) => (range ? CSS.highlights.set(name, new Highlight(range)) : CSS.highlights.delete(name));
      const all = sentence && rangeIn(part, sentence.index, sentence.index + sentence.segment.trimEnd().length);
      set('sentence', all);
      const word = length ? rangeIn(part, char, char + length) : null;
      if (CSS.highlights.has('sentence') && word) { const h = new Highlight(word); h.priority = 1; CSS.highlights.set('word', h); } else CSS.highlights.delete('word');
      if (!all || Date.now() - scrolled < 5000) return;
      const r = all.getBoundingClientRect();
      if (r.top < innerHeight * 0.16 || r.bottom > innerHeight * 0.66) scrollTo({ top: scrollY + r.top - innerHeight * 0.3, behavior: calm.matches ? 'instant' : 'smooth' });
    }
    for (const type of ['wheel', 'touchmove']) addEventListener(type, () => (scrolled = Date.now()), { passive: true });

    function draw() {
      $('player').hidden = !now;
      if (!now) return;
      $('p-play').innerHTML = talking ? DRAW.pause : DRAW.play;
      $('p-play').setAttribute('aria-label', talking ? 'Pause' : 'Play');
      $('p-title').textContent = now.story.title;
      $('p-rate').textContent = `${rate}\u00d7`;
      const l = order();
      if ($('p-blocks').childElementCount !== l.length) {
        $('p-blocks').replaceChildren(...l.map((s) => {
          const b = make('button');
          b.title = s.title;
          b.setAttribute('aria-label', s.title);
          b.style.flexGrow = Math.max(1, s.minutes);
          b.addEventListener('click', () => start(s));
          return b;
        }));
      }
      progress();
    }
    function progress() {
      const total = now.parts.reduce((n, p) => n + p.text.length, 0);
      const at = (now.parts.slice(0, now.part).reduce((n, p) => n + p.text.length, 0) + now.char) / Math.max(1, total);
      const l = order();
      const i = l.findIndex((s) => s.id === now.story.id);
      [...$('p-blocks').children].forEach((b, k) => b.style.setProperty('--at', k < i ? 1 : k === i ? at : 0));
      const left = (l.slice(i + 1).reduce((n, s) => n + s.words, 0) + l[i].words * (1 - at)) / (175 * rate);
      $('p-left').textContent = left < 1 ? 'almost done' : `${long(Math.round(left))} left`;
    }

    function say() {
      const mine = ++turn;
      speechSynthesis.cancel();
      const part = now.parts[now.part];
      if (!part) return next();
      const from = now.char;
      const u = new SpeechSynthesisUtterance(part.text.slice(from));
      u.voice = voices();
      if (now.story.lang) u.lang = u.voice ? u.voice.lang : now.story.lang;
      u.rate = rate;
      u.onboundary = (e) => {
        if (mine !== turn || e.name === 'sentence') return;
        now.char = from + e.charIndex;
        light(now.char, e.charLength || (/^\S+/.exec(part.text.slice(now.char)) || [''])[0].length);
        progress();
      };
      u.onend = () => { if (mine === turn && talking) { now.part++; now.char = 0; now.part < now.parts.length ? say() : next(); } };
      u.onerror = (e) => { if (mine === turn && !/interrupted|canceled/.test(e.error)) pause(); };
      talking = true;
      light(from, 0);
      speechSynthesis.speak(u);
      draw();
    }
    async function next() {
      finish(now.story.id, true);
      const n = after(now.story.id);
      if (!n) return stop();
      await start(n, shown && shown.id === now.story.id);
    }
    async function start(s, along = true) {
      if (!s) return;
      const story = s.blocks ? s : await browserAPI.paperStory(s.id);
      if (!story) return;
      turn++;
      speechSynthesis.cancel();
      now = { story, parts: partsOf(story), part: 0, char: 0 };
      scrolled = 0;
      draw();
      if (along && (!shown || shown.id !== story.id)) await open(story.id);
      if (now && now.story === story) say();
    }
    function pause() { talking = false; turn++; speechSynthesis.cancel(); draw(); }
    const toggle = () => (talking ? pause() : say());
    function stop() {
      talking = false;
      turn++;
      speechSynthesis.cancel();
      now = null;
      CSS.highlights.delete('sentence');
      CSS.highlights.delete('word');
      draw();
    }
    $('p-stop').innerHTML = DRAW.x;
    $('p-play').addEventListener('click', toggle);
    $('p-stop').addEventListener('click', stop);
    $('p-rate').addEventListener('click', () => { rate = RATES[(RATES.indexOf(rate) + 1) % RATES.length]; kept('paper-rate', rate); talking ? say() : draw(); });
    $('p-voice').addEventListener('change', () => { kept('paper-voice', $('p-voice').value); if (talking) say(); });
    speechSynthesis.addEventListener('voiceschanged', () => now && voices());
    addEventListener('pagehide', () => speechSynthesis.cancel());
    return { get on() { return !!now; }, start, stop, toggle, follow: () => now && shown && shown.id === now.story.id && light(now.char, 0) };
  })();

  // ---------------------------------------------------------------- begin

  async function load(arrive = false) {
    const { stories: next, top } = await browserAPI.paper();
    // finished ones stay where they are until the paper is opened again
    const ids = new Set(next.map((s) => s.id));
    const kept = stories.filter((s) => !ids.has(s.id) && done.has(s.id));
    const first = kept.some((s) => stories[0] && s.id === stories[0].id) ? stories[0].id : top;
    stories = [...next, ...kept].sort((a, b) => (b.id === first) - (a.id === first) || b.added - a.added);
    if (!shown) front(arrive);
  }
  browserAPI.onPaper(() => load());
  (async () => {
    await load(true);
    if (!stories.length) return;
    browserAPI.paperSeen();
    if (location.hash) open(location.hash.slice(1));
    setTimeout(() => $('front').classList.remove('arrive'), 2200);
    if (stories.some((s) => s.coming)) browserAPI.fillPaper();
  })();
})();
