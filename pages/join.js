'use strict';

// Someone sent a link to a space of tabs they share (lib/shared.js): what is in it and who, before you
// come in. Nothing is opened and nobody is told until you press the button.

(() => {
  const $ = (id) => document.getElementById(id);
  const api = window.browserAPI;
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const dark = matchMedia('(prefers-color-scheme: dark)');
  const SPRING = 'linear(0, 0.009, 0.035 2.1%, 0.141, 0.281 6.7%, 0.723 12.9%, 0.938 16.7%, 1.017, 1.077, 1.121, 1.149 24.3%, 1.159, 1.163, 1.161, 1.154 29.9%, 1.129 32.8%, 1.051 39.6%, 1.017 43.1%, 0.991, 0.977 51%, 0.974 53.8%, 0.975 57.1%, 0.997 69.8%, 1.003 76.9%, 1.004 83.8%, 1)';
  const SHOWN = 8;
  let space = null;
  let me = null;
  let draw = null;
  const code = () => location.hash.slice(1);
  function make(tag, cls = '', text = '') {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  const first = (name) => (name.trim()[0] || '?').toUpperCase();
  const names = (list) => (list.length > 3 ? `${list.slice(0, 2).join(', ')} and ${list.length - 2} more` : list.join(', ').replace(/, ([^,]*)$/, ' and $1'));

  function paint() {
    const look = space && space.look;
    $('space').hidden = !look;
    document.body.classList.toggle('look', !!look);
    if (!look) return;
    const t = spaceLook.tones(look, dark.matches);
    for (const [k, v] of [['--accent', t.accent], ['--accent-text', t.accentText], ['--bg', t.canvas]]) document.documentElement.style.setProperty(k, v);
    draw ||= spaceLook.painter($('space'));
    if (draw) draw({ look, dark: dark.matches, win: [innerWidth, innerHeight], at: [0, 0], size: [innerWidth, innerHeight] });
  }
  function title(text) {
    $('name').replaceChildren(text, make('i'));
  }
  const say = (text, bad = false) => { $('note').textContent = text; $('note').classList.toggle('bad', bad); };
  function mine() {
    $('face').textContent = first($('me').value || me.name);
    $('face').style.setProperty('--who', me.color);
  }

  // Why there is nothing to come into
  const CLOSED = {
    gone: ['It was shared once.', 'This space is closed', 'Whoever made it stopped sharing it. Ask them for a new link.'],
    none: ['Something is missing.', 'Not a whole link', 'Links to shared spaces are long. Ask for it again, or copy all of it.'],
    offline: ['No answer.', 'Can\u2019t look inside', 'The server can\u2019t be reached right now.'],
    private: ['You\u2019re in a private window.', 'Not from here', 'Open the link in a normal window to come in.'],
  };
  async function look() {
    title('');
    say('Looking inside\u2026');
    const got = await api.peekShared(code());
    space = got.state === 'ok' ? got : null;
    paint();
    if (!space) {
      const [who, name, note] = CLOSED[got.state] || CLOSED.none;
      $('who').textContent = who;
      title(name);
      say(note);
      if (got.state === 'offline') {
        const again = make('button', '', 'Try again');
        again.addEventListener('click', look);
        $('note').append(again);
      }
      return;
    }
    me = space.me;
    document.title = space.name;
    const { people, tabs } = space;
    $('faces').replaceChildren(...people.slice(0, 6).map((p) => { const f = make('span', '', first(p.name)); f.style.setProperty('--who', p.color); return f; }));
    $('who').textContent = space.already ? 'You\u2019re already in.' : `${people.length ? `${names(people.map((p) => p.name))} ${people.length > 1 ? 'share' : 'shares'}` : 'Someone shares'} ${tabs.length === 1 ? 'a tab' : tabs.length ? `${tabs.length} tabs` : 'a space'} with you.`;
    title(space.name);
    $('tabs').replaceChildren(...tabs.slice(0, SHOWN).map((t) => {
      const li = make('li');
      if (t.icon) li.append(Object.assign(make('img'), { src: t.icon, alt: '' }));
      else li.append(make('b', '', first(t.site || t.title)));
      li.append(make('span', '', t.title));
      li.title = t.site;
      return li;
    }), ...(tabs.length > SHOWN ? [make('li', 'rest', `and ${tabs.length - SHOWN} more`)] : []));
    $('me').value = me.name;
    $('me').hidden = $('face').hidden = space.already;
    $('go').textContent = space.already ? 'Go there' : 'Come in';
    $('come').hidden = false;
    say(space.already ? '' : 'You\u2019ll all see the same tabs, live: what one opens, moves or closes there, everyone sees. Your other spaces stay yours.');
    mine();
    if (!space.already) $('me').select();
    else $('go').focus();
    if (calm.matches) return;
    const come = (els, by, from, delay = 0) => [...els].forEach((e, i) => e.animate([from, { opacity: 1, transform: 'none' }], { duration: 720, delay: delay + i * by, easing: SPRING, fill: 'backwards' }));
    come($('faces').children, 70, { opacity: 0, transform: 'translateY(26px) scale(.4) rotate(-24deg)' });
    come([$('who'), $('name')], 60, { opacity: 0, transform: 'translateY(18px)' }, 120);
    come($('tabs').children, 38, { opacity: 0, transform: 'translateY(22px) scale(.92)' }, 260);
    come([$('come'), $('note')], 60, { opacity: 0, transform: 'translateY(16px)' }, 420);
  }
  $('face').addEventListener('click', () => {
    me.color = me.colors[(me.colors.indexOf(me.color) + 1) % me.colors.length];
    mine();
    if (!calm.matches) $('face').animate([{ transform: 'rotate(-90deg) scale(.7)' }, { transform: 'none' }], { duration: 420, easing: SPRING });
  });
  $('me').addEventListener('input', mine);
  $('come').addEventListener('submit', async (e) => {
    e.preventDefault();
    $('go').disabled = true;
    // its tabs go ahead, up into the strip
    const up = calm.matches ? [] : [...$('tabs').children].map((li, i) => li.animate([{ transform: 'none', opacity: 1 }, { transform: `translateY(${-li.getBoundingClientRect().bottom - 40}px) scale(.8)`, opacity: 0 }], { duration: 460, delay: i * 28, easing: 'cubic-bezier(.6, 0, .8, .3)', fill: 'forwards' }));
    await Promise.all(up.map((a) => a.finished.catch(() => {})));
    const r = await api.joinShared(code(), { name: $('me').value, color: me.color });
    if (!r || !r.error) return; // (the window shows the space by now)
    for (const a of up) a.cancel();
    $('go').disabled = false;
    say(r.error, true);
  });
  window.addEventListener('resize', paint);
  window.addEventListener('hashchange', look);
  dark.addEventListener('change', paint);
  look();
})();
