'use strict';

// A space several people share (lib/shared.js), in the toolbar: everyone's face, on the tab they are
// looking at and hopping along as they go; the panel behind them, with the link, who is where and what
// changed; and "have a look at this".

const crowd = (() => {
  const b = $('people');
  let now = null;
  let from = new Map(); // who -> where their face was, before the strip was drawn again
  let up = false; // the panel is open
  const initial = (name) => (name.trim()[0] || '?').toUpperCase();
  function face(p, cls = '') {
    const f = el('span', `fc ${cls}${p.away ? ' away' : ''}`, initial(p.name));
    f.style.setProperty('--who', p.color);
    f.dataset.who = p.id || '';
    f.title = p.away ? `${p.name}, away` : p.name;
    return f;
  }

  // ---- on the tabs

  function onTab(m) {
    const box = el('span', 'faces');
    if (m.own) {
      box.innerHTML = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8s2.2-3.75 6-3.75S14 8 14 8s-2.200 3.750-6 3.750S2 8 2 8zM3 13 13 3"/></svg>';
      box.title = 'Only you see this tab';
      return box;
    }
    for (const p of m.faces.slice(0, 3)) box.append(face(p));
    if (m.faces.length > 3) box.append(el('span', 'fc more', `+${m.faces.length - 3}`));
    if (!m.faces.length && m.fresh) {
      const dot = el('i', 'fresh');
      dot.style.setProperty('--who', m.fresh.color);
      box.title = `${m.fresh.name} added this`;
      box.append(dot);
    }
    return box;
  }
  const all = () => document.querySelectorAll('.tab:not(.ghost) .fc[data-who], #people .fc[data-who]');
  function before() {
    from = new Map();
    for (const f of all()) {
      const r = f.getBoundingClientRect();
      const tab = f.closest('.tab');
      if (r.width && !from.has(f.dataset.who)) from.set(f.dataset.who, { x: r.left, y: r.top, at: tab ? tab.dataset.id : '' });
    }
  }
  // A face that is on another tab now gets there in a hop
  function after() {
    if (calm.matches || document.hidden) return;
    for (const f of document.querySelectorAll('.tab:not(.ghost) .fc[data-who]')) {
      const was = from.get(f.dataset.who);
      const tab = f.closest('.tab').dataset.id;
      if (!was || was.at === tab) continue;
      const r = f.getBoundingClientRect();
      if (!r.width) continue;
      const fly = f.cloneNode(true);
      fly.classList.add('fly');
      Object.assign(fly.style, { left: `${r.left}px`, top: `${r.top}px` });
      document.body.append(fly);
      f.style.opacity = '0';
      const [dx, dy] = [was.x - r.left, was.y - r.top];
      const lift = Math.min(9, 4 + Math.abs(dx) / 40);
      const time = Math.min(620, 340 + Math.abs(dx) * 0.5);
      fly.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: time, easing: 'cubic-bezier(.5, 0, .2, 1)' });
      fly.animate([{ translate: '0 0', scale: '1' }, { translate: `0 ${-lift}px`, scale: '1.2', offset: 0.45 }, { translate: '0 0', scale: '1.12 .86', offset: 0.86 }, { translate: '0 0', scale: '1' }], { duration: time + 90, easing: 'ease-in-out' }).finished.catch(() => {}).then(() => {
        fly.remove();
        f.style.opacity = '';
      });
    }
  }

  // ---- in the toolbar

  const call = $('comeover');
  function show(state) {
    const old = now;
    now = state;
    b.hidden = !state;
    call.hidden = !state || !state.call;
    if (!state) {
      if (up && old) close();
      return;
    }
    const people = [...state.people].sort((x, y) => x.away - y.away);
    const look = JSON.stringify([state.me, people.map((p) => [p.id, p.name, p.color, p.away]), state.live, state.online, state.follow, state.news]);
    if (b.look !== look) {
      const had = new Set([...b.querySelectorAll('.fc')].map((f) => f.dataset.who));
      b.look = look;
      b.replaceChildren(...people.slice(0, 4).map((p) => face(p, state.follow === p.id ? 'led' : '')), ...(people.length > 4 ? [el('span', 'fc more', `+${people.length - 4}`)] : []), ...(people.length ? [] : [face(state.me, 'me')]));
      const dot = el('i', `line ${state.live ? 'live' : state.online ? 'slow' : 'off'}`);
      b.append(dot);
      if (state.news) b.append(el('span', 'pn', String(state.news)));
      const names = people.filter((p) => !p.away).map((p) => p.name);
      b.title = names.length ? `${names.join(', ')} ${names.length > 1 ? 'are' : 'is'} here` : `\u201c${state.name}\u201d is shared`;
      b.ariaLabel = b.title;
      if (old && !calm.matches) for (const f of b.querySelectorAll('.fc[data-who]')) if (!had.has(f.dataset.who)) f.animate([{ transform: 'scale(0) rotate(-40deg)' }, { transform: 'none' }], { duration: 460, easing: SPRING });
    }
    if (state.call && call.look !== JSON.stringify(state.call)) {
      call.look = JSON.stringify(state.call);
      const go = el('button', 'co-go');
      go.append(face(state.call), el('span', '', state.call.title ? `Look at \u201c${state.call.title}\u201d` : 'Come and look'));
      go.title = `${state.call.name} wants to show you this`;
      go.addEventListener('click', () => api.sharedAct('answer', true));
      const no = el('button', 'co-no');
      no.innerHTML = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="m4.500 4.500 7 7M11.500 4.500l-7 7"/></svg>';
      no.title = no.ariaLabel = 'Not now';
      no.addEventListener('click', () => api.sharedAct('answer', false));
      call.replaceChildren(go, no);
      if (!calm.matches) call.animate([{ opacity: 0, transform: 'translateX(18px) scale(.94)' }, { opacity: 1, transform: 'none' }], { duration: 460, easing: SPRING });
    }
    if (!state.call) call.look = '';
    const seen = JSON.stringify([state.people, state.live, state.online, state.follow, state.news]);
    if (up && b.seen !== seen) draw();
    b.seen = seen;
  }

  // ---- the panel

  const pop = $('sitepopup');
  const COPY = '<svg class="ico" viewBox="0 0 16 16" aria-hidden="true"><path d="M6.750 9.250a2.750 2.750 0 0 0 3.900 0l2.300-2.300a2.750 2.750 0 0 0-3.900-3.900l-.8.8M9.250 6.750a2.750 2.750 0 0 0-3.900 0l-2.300 2.300a2.750 2.750 0 0 0 3.900 3.900l.8-.8"/></svg>';
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'now' : m < 60 ? `${m} min` : m < 1440 ? `${Math.round(m / 60)} h` : new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); };
  function button(text, cls, fn) {
    const x = el('button', cls, text);
    x.addEventListener('click', fn);
    return x;
  }
  function mine(me, sub) {
    const row = el('div', 'pp-row me');
    const f = el('button', 'pp-face');
    f.append(face(me, 'big'));
    f.title = f.ariaLabel = 'Another color';
    const name = el('input');
    Object.assign(name, { type: 'text', value: me.name, maxLength: 40, ariaLabel: 'Your name, as the others see it', spellcheck: false });
    const save = () => api.setSharedMe({ name: name.value, color: me.color });
    f.addEventListener('click', () => {
      me.color = me.colors[(me.colors.indexOf(me.color) + 1) % me.colors.length];
      f.replaceChildren(face({ ...me, name: name.value || me.name }, 'big'));
      if (!calm.matches) f.firstChild.animate([{ transform: 'rotate(-90deg) scale(.7)' }, { transform: 'none' }], { duration: 380, easing: SPRING });
      save();
    });
    name.addEventListener('change', save);
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') name.blur(); });
    const words = el('div', 'pp-words');
    words.append(name, el('span', '', sub));
    row.append(f, words);
    return row;
  }
  // Not shared yet: what it means, your name, and the button
  function invite(d) {
    const title = el('h3', 'pp-title', d.fixed ? 'A space for you and others' : `Share \u201c${d.name}\u201d`);
    const lead = el('p', 'pp-lead', d.fixed ? 'Everyone in it sees the same tabs, live, and where each of you is.' : `Everyone with the link sees ${d.tabs === 1 ? 'its tab' : d.tabs ? `its ${d.tabs} tabs` : 'the same tabs'}, live, and where each of you is.`);
    const err = el('p', 'pp-err');
    err.hidden = true;
    const name = el('input', 'pp-name');
    Object.assign(name, { type: 'text', maxLength: 40, placeholder: 'Trip to Lisbon', ariaLabel: 'Name of the space', spellcheck: false });
    const along = el('label', 'pp-along');
    const box = el('input');
    box.type = 'checkbox';
    along.append(box, el('span', '', `Take \u201c${d.tab}\u201d along`));
    const go = button(d.fixed ? 'Make it' : 'Share it', 'pp-main', async () => {
      go.disabled = true;
      const r = await api.startSharing({ name: name.value, take: box.checked });
      go.disabled = false;
      if (r && r.error) {
        err.textContent = r.error;
        err.hidden = false;
        return name.focus();
      }
      draw();
    });
    name.addEventListener('keydown', (e) => { if (e.key === 'Enter') go.click(); });
    pop.append(title, lead);
    if (d.fixed) pop.append(name, ...(d.tab ? [along] : []));
    pop.append(mine(d.me, 'What the others see of you'), err, go, el('p', 'pp-safe', 'Only people with the link can read it. Our server can\u2019t.'));
    if (d.fixed) setTimeout(() => name.focus(), 60);
  }
  function draw() {
    const at = document.activeElement && pop.contains(document.activeElement) && document.activeElement.closest('.me') ? 'me' : null;
    if (at) return void pop.addEventListener('focusout', () => setTimeout(() => up && draw(), 60), { once: true }); // (you are writing your name)
    api.sharedDetails().then((d) => {
      if (!up) return;
      const top = pop.scrollTop;
      pop.textContent = '';
      if (!d.shared) return d.can ? invite(d) : void pop.append(el('h3', 'pp-title', 'Not here'), el('p', 'pp-lead', 'Spaces are shared from a normal window.'));
      const head = el('div', 'pp-head');
      head.append(el('h3', 'pp-title', d.name), el('span', `pp-state ${d.live ? 'live' : d.online ? '' : 'off'}`, d.live ? 'Live' : d.online ? 'Every few seconds' : 'Offline'));
      pop.append(head);
      if (!d.online) pop.append(el('p', 'pp-lead', 'What you change is kept, and sent when you\u2019re back.'));
      const list = el('div', 'pp-list');
      for (const p of d.people) {
        const row = el('div', `pp-row${p.here ? '' : ' gone'}`);
        const go = el('button', 'pp-go');
        const words = el('span', 'pp-words');
        words.append(el('b', '', p.name), el('span', '', p.on && !p.away ? `On \u201c${p.on}\u201d` : p.here ? 'Away for a moment' : 'Not here now'));
        go.append(face({ ...p, away: !p.here || p.away }, 'big'), words);
        go.disabled = !p.tab;
        go.title = p.tab ? 'Go there' : '';
        go.addEventListener('click', () => { api.switchToTab(p.tab); close(); });
        row.append(go);
        if (p.here) {
          const led = d.follow === p.id;
          const f = button(led ? 'Following' : 'Follow', `pp-follow${led ? ' on' : ''}`, () => api.sharedAct('follow', p.id).then(draw));
          f.title = led ? 'Stop going where they go' : 'Go where they go';
          row.append(f);
        }
        list.append(row);
      }
      list.append(mine(d.me, d.people.length ? 'You' : 'You, so far'));
      pop.append(list);
      const link = el('div', 'pp-link');
      const copy = button('', 'pp-main', () => {
        api.sharedAct('copy');
        copy.lastChild.textContent = 'Copied';
        copy.classList.add('done');
        setTimeout(() => { copy.lastChild.textContent = 'Copy the link'; copy.classList.remove('done'); }, 1600);
      });
      copy.innerHTML = COPY;
      copy.append(el('span', '', 'Copy the link'));
      link.append(copy, button('Send\u2026', 'pp-more', () => api.sharedAct('send')));
      pop.append(link);
      if (d.canCall) pop.append(button('Show the others this page', 'pp-wide', (e) => { api.sharedAct('come'); e.currentTarget.textContent = 'They were asked to come'; e.currentTarget.disabled = true; }));
      if (d.news.length) {
        const news = el('div', 'pp-news');
        news.append(el('div', 'sec-title', 'What changed'));
        for (const n of d.news) {
          const row = el('div', `pn-row${n.new ? ' new' : ''}`);
          const what = el('span', 'pn-what');
          what.append(el('b', '', n.who.name), ` ${n.what} `, el('q', '', n.title));
          row.append(face(n.who), what);
          if (n.what === 'closed') row.append(button('Put back', 'pn-back', () => { api.sharedAct('back', n.i); close(); }));
          else if (n.tab) { row.classList.add('can'); row.addEventListener('click', () => { api.switchToTab(n.tab); close(); }); row.append(el('time', '', ago(n.at))); }
          else row.append(el('time', '', ago(n.at)));
          news.append(row);
        }
        pop.append(news);
      }
      const foot = el('div', 'pp-foot');
      const end = button(d.mine ? 'Stop sharing' : 'Leave', 'pp-end', () => {
        if (!end.classList.contains('sure')) {
          end.classList.add('sure');
          end.textContent = d.mine ? 'Everyone keeps the tabs. Stop?' : 'You keep the tabs. Leave?';
          return;
        }
        api.sharedAct(d.mine ? 'stop' : 'leave').then((ok) => (ok === false ? (end.textContent = 'Not possible offline') : close()));
      });
      foot.append(end);
      pop.append(foot);
      pop.scrollTop = top;
    });
  }
  function open() {
    if (!pop.hidden) closeSitePopup();
    up = true;
    pop.classList.remove('media');
    pop.classList.add('right', 'crowd');
    pop.ariaLabel = 'Shared space';
    pop.textContent = '';
    draw();
    anchorPopup(pop, b.hidden ? $('profile') : b);
    pop.hidden = false;
    $('backdrop').hidden = false;
    setOverlay();
  }
  function close() {
    if (up) closeSitePopup();
  }
  new MutationObserver(() => { // (closed from anywhere)
    if (!pop.hidden || !up) return;
    up = false;
    pop.classList.remove('crowd');
    pop.ariaLabel = 'Site information';
  }).observe(pop, { attributes: true, attributeFilter: ['hidden'] });
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', () => (up ? close() : open()));
  api.onSharedPanel(open);

  return { after, before, onTab, show, get state() { return now; } };
})();
