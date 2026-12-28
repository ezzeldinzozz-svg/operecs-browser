'use strict';

// One feature as a card: its moving picture, what it's for, how to use it, and a button that starts it.
// Used by the Guide and What's new. `state`: browserAPI.guideState(), `s`: browserAPI.getSettings().

const make = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const TICK = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.75 8.5 3 3 5.500-6.500"/></svg>';

// "Press {shelf} and…", with the keys the command has now
function howText(text, s) {
  const p = make('p', 'how');
  for (const part of text.split(/(\{[^}]+\})/)) {
    if (!part.startsWith('{')) {
      p.append(part);
      continue;
    }
    const id = part.slice(1, -1);
    const acc = accOf(s, id);
    if (acc) p.append(capsEl(acc));
    else p.append(`“${(s.shortcutGroups.flatMap((g) => g.items).find((c) => c.id === id) || {}).label || id}” in the menus`); // (its shortcut was taken away)
  }
  return p;
}

function featureCard(f, state, s) {
  const card = make('article', 'fcard');
  card.id = f.id;
  card.classList.toggle('tried', state.tried.includes(f.id));
  const h = make('h3', '', f.name);
  const tick = make('span', 'tick');
  tick.innerHTML = TICK;
  tick.title = 'You’ve used this';
  h.append(tick);
  const foot = make('footer');
  if (f.cmd || f.go) {
    const button = make('button', 'try', f.cmd ? 'Try it' : f.id === 'space-look' ? 'Try it' : 'Open its settings');
    const place = f.on === 'local' ? state.local : f.on ? state.page : null;
    if (place) button.title = `On ${place}`;
    const note = make('small', 'where', place ? `on ${place}` : '');
    button.addEventListener('click', async () => {
      const r = await browserAPI.guideTry(f.id);
      if (!r || !r.need) return;
      note.textContent = r.need === 'local' ? 'Open a site that runs on this computer first.' : 'Open any page first, then come back or use its keys there.';
      note.classList.add('need');
    });
    foot.append(button, note);
  }
  const acc = f.cmd && accOf(s, f.cmd);
  if (acc) foot.append(capsEl(acc));
  const body = make('div', 'fbody');
  body.append(h, make('p', 'line', f.line), howText(f.how, s), foot);
  card.append(scene(f.id), body);
  return card;
}
