'use strict';

// Point and fix (lib/fix.js): on a site of one's own, click what looks wrong and say what should be
// different. Each place gets a numbered pin; all of them go to Claude Code together, and while it works
// the pins stay where they are, across the reloads that come with it, and turn into what was done.

const { bar, button, calm, choose, clamp, icon, layer, make } = require('./kit');
const { ipc, selectorFor } = globalThis.operecsPage;

const ICONS = {
  send: ['M8 13V3.500M4 7.250 8 3.250l4 4'],
  folder: ['M2.500 4.500a1 1 0 0 1 1-1h3l1.500 1.750h4.500a1 1 0 0 1 1 1v5.750a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z'],
  copy: ['M5.750 5.750h7.500v7.500h-7.500z', 'M10.250 5.500V2.750h-7.500v7.500H5.500'],
  terminal: ['M3 4.500 6 7.500 3 10.500M7.500 11.500h5.500'],
  tick: ['m3.500 8.500 3 3 6-7'],
};

const CSS = `
  .pin { position: fixed; left: 0; top: 0; z-index: 1; display: grid; place-items: center; width: 28px; height: 28px; margin: -14px 0 0 -14px; padding: 0; border: 0; border-radius: 8px; background: #7c4dff; color: #fff; font-size: 14px; font-weight: 600; box-shadow: 0 0 0 2px #fff, 0 6px 18px rgba(20, 8, 50, .45); pointer-events: auto; cursor: pointer; }
  .pin:hover { background: #8f66ff; }
  .pin.fresh { animation: drop .5s cubic-bezier(.2, 1.5, .4, 1); }
  @keyframes drop { from { opacity: 0; scale: 1.9; translate: 0 -30px; } }
  .pin svg { width: 18px; height: 18px; stroke-width: 2; }
  .working .pin::before { content: ''; position: absolute; inset: 0; border-radius: 8px; background: #7c4dff; z-index: -1; animation: ring 1.7s ease-out infinite; animation-delay: calc(var(--n) * 180ms); }
  @keyframes ring { from { opacity: .7; } to { opacity: 0; scale: 2.3; } }
  .done .pin { background: #14935a; } .done .pin.fresh { animation: turn .6s cubic-bezier(.2, 1.4, .4, 1) calc(var(--n) * 90ms) both; }
  @keyframes turn { 0% { transform: var(--at) rotateY(0); } 50% { transform: var(--at) rotateY(90deg); } 100% { transform: var(--at) rotateY(0); } }
  .say-by { position: fixed; left: 0; top: 0; max-width: 300px; margin: -15px 0 0 22px; padding: 6px 12px; border-radius: 9px; background: #0c0b10; color: #f2eff6; border: 1px solid rgba(242, 239, 246, .16); font-size: 13px; line-height: 18px; box-shadow: 0 14px 34px -10px rgba(0, 0, 0, .55); pointer-events: none; animation: out .4s cubic-bezier(.2, 1, .3, 1) calc(.3s + var(--n) * 90ms) both; }
  .say-by.left { margin: -15px 22px 0 0; }
  @keyframes out { from { opacity: 0; clip-path: inset(0 100% 0 0 round 9px); } to { clip-path: inset(-40px round 9px); } }
  .frame { position: fixed; border-radius: 6px; box-shadow: 0 0 0 2px #9b6cff, 0 0 0 200vmax rgba(7, 5, 12, .42); pointer-events: none; }
  .shade { position: fixed; inset: 0; pointer-events: auto; }
  .note { position: fixed; left: 0; top: 0; z-index: 3; width: 312px; border-radius: 14px; background: #0c0b10; color: #f2eff6; border: 1px solid rgba(242, 239, 246, .16); box-shadow: 0 24px 60px -12px rgba(0, 0, 0, .65), 0 2px 8px rgba(0, 0, 0, .3); pointer-events: auto; transform-origin: 0 0; animation: grow .32s cubic-bezier(.2, 1.25, .35, 1); }
  @keyframes grow { from { opacity: 0; scale: .8; } }
  .note textarea { display: block; width: 100%; min-height: 76px; max-height: 40vh; padding: 13px 14px 6px; border: 0; background: none; color: #f2eff6; font-size: 15px; line-height: 21px; resize: none; outline: 0; field-sizing: content; }
  .note textarea::placeholder { color: #948fa0; }
  .note .foot { display: flex; align-items: center; gap: 6px; padding: 6px; }
  .where { flex: 1; min-width: 0; padding: 0 8px; color: #a8a3b2; font: 400 11.5px/16px ui-monospace, Menlo, monospace; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .where * { font: inherit; }
  .where b { color: #c6aeff; }
  .bar button.folder { background: none; color: #a8a3b2; padding: 0 9px; max-width: 220px; }
  .bar button.folder:hover { background: rgba(242, 239, 246, .09); color: #f2eff6; }
  .bar button.folder span { overflow: hidden; text-overflow: ellipsis; }
  .bar .busy { position: relative; width: 14px; height: 14px; margin-left: 12px; }
  .bar .busy u { position: absolute; width: 6px; height: 6px; border-radius: 1.5px; background: #9b6cff; animation: walk 1.6s cubic-bezier(.6, 0, .3, 1) infinite; }
  .bar .busy u:nth-child(2) { animation-delay: -.8s; background: #c6aeff; }
  @keyframes walk { 0%, 100% { translate: 0 0; } 25% { translate: 8px 0; } 50% { translate: 8px 8px; } 75% { translate: 0 8px; } }
  .bar .now { min-width: 200px; max-width: 420px; padding: 0 10px 0 4px; font-weight: 500; overflow: hidden; text-overflow: ellipsis; }
  .bar .now.next { animation: next .3s ease; }
  @keyframes next { from { opacity: 0; translate: 0 6px; } }
  .bar .time { color: #a8a3b2; font: 400 12px/16px ui-monospace, Menlo, monospace; padding-right: 8px; font-variant-numeric: tabular-nums; }
`;

const find = (p) => { try { return document.querySelector(p.s); } catch { return null; } };

// The pins, held to the parts they were put on however the page moves
function pinboard(l, onPin) {
  const all = new Map(); // pin -> { b, say }
  const box = l.add(make('div'));
  let id = 0;
  const place = () => {
    for (const [p, x] of all) {
      const r = p.el && p.el.isConnected ? p.el.getBoundingClientRect() : (p.el = find(p)) && p.el.getBoundingClientRect();
      x.b.hidden = !r || (!r.width && !r.height);
      if (x.say) x.say.hidden = x.b.hidden;
      if (x.b.hidden) continue;
      const [cx, cy] = [clamp(r.x + r.width * p.dx, 18, innerWidth - 18), r.y + r.height * p.dy];
      const at = `translate(${cx}px, ${cy}px)`;
      x.b.style.setProperty('--at', at);
      x.b.style.transform = at;
      if (!x.say) continue;
      const left = cx + 30 + x.say.offsetWidth > innerWidth;
      x.say.classList.toggle('left', left);
      x.say.style.transform = left ? `translate(calc(${cx}px - 100% - 22px), ${cy}px)` : at;
    }
    id = requestAnimationFrame(place);
  };
  id = requestAnimationFrame(place);
  l.onClose(() => cancelAnimationFrame(id));
  return {
    box,
    add(p, fresh = true) {
      const b = button('', () => onPin && onPin(p), { title: p.note || 'Pin' });
      b.className = `pin${fresh ? ' fresh' : ''}`;
      b.textContent = p.n;
      b.style.setProperty('--n', p.n);
      box.append(b);
      all.set(p, { b, say: null });
    },
    drop(p) { const x = all.get(p); if (x) x.b.remove(); all.delete(p); },
    number() { [...all.keys()].forEach((p, i) => { p.n = i + 1; all.get(p).b.textContent = p.n; }); },
    done(p, text) {
      const x = all.get(p);
      if (!x) return;
      x.b.replaceChildren(icon(ICONS.tick));
      x.b.classList.remove('fresh');
      void x.b.offsetWidth;
      x.b.classList.add('fresh');
      if (!text) return;
      x.say = make('div', 'say-by', text);
      x.say.style.setProperty('--n', p.n);
      box.append(x.say);
    },
    get pins() { return [...all.keys()]; },
  };
}

function point(_options, ended) {
  let chooser = null;
  let card = null;
  let last = [innerWidth / 2, innerHeight / 2];
  let info = { local: false, folder: '', name: '', claude: false };
  const track = (e) => (last = [e.clientX, e.clientY]);
  window.addEventListener('pointerup', track, true);
  const l = layer({ css: CSS, keys(e, on) {
    if (card) {
      if (e.key === 'Escape') { card.close(false); return true; }
      if (e.key === 'Enter' && !e.shiftKey) { card.close(true); return true; }
      return false;
    }
    if (e.key === 'Escape') { finish(); return true; }
    if (e.key === 'Enter' && e.metaKey && board.pins.length) { send('work'); return true; }
    if (on && e.key === 'Enter') return false;
    return chooser ? chooser.key(e) : false;
  } });
  l.onClose(() => window.removeEventListener('pointerup', track, true));
  const finish = () => { l.close(); ended(); };
  const board = pinboard(l, (p) => !card && write(p));
  const b = bar(l, 'Click what looks wrong');

  const folderChip = () => {
    const f = button('', async () => { const x = await ipc.invoke('fix:folder').catch(() => null); if (x) { info = x; draw(); } }, { draw: ICONS.folder, title: info.folder ? `${info.folder}: choose another folder` : 'Which folder is this site in?' });
    f.className = 'folder';
    f.append(make('span', '', info.folder ? info.name : 'Choose its folder'));
    return f;
  };
  function draw() {
    const n = board.pins.length;
    b.say(n ? `${n} thing${n > 1 ? 's' : ''} to fix` : 'Click what looks wrong', n ? '' : '\u2191 more   \u2193 less');
    const ready = info.local && info.claude;
    b.set(...(n ? [
      ...(ready ? [folderChip(), button('Send to Claude Code', () => send('work'), { main: true, draw: ICONS.send })] : []),
      button(ready ? '' : 'Copy for Claude Code', () => send('copy'), { main: !ready, draw: ICONS.copy, title: 'Copy it all, to paste where you like' }),
    ] : []), button('Cancel', () => finish()));
  }

  function begin() {
    chooser = choose(l, { free: false, fine: true, done: (part) => {
      if (!part) return;
      const rule = part.el === document.body ? { s: 'body' } : selectorFor(part.el);
      if (!rule) return b.say('This part can\u2019t be pointed at. Try \u2191 for the part around it');
      const r = part.rect;
      const p = { el: part.el, s: rule.s, dx: clamp((last[0] - r.x) / r.w, 0, 1), dy: clamp((last[1] - r.y) / r.h, 0, 1), n: board.pins.length + 1, note: '', look: null };
      board.add(p);
      write(p, true);
    } });
  }
  function rest() { if (chooser) chooser.end(); chooser = null; }

  // What should be different here?
  function write(p, fresh = false) {
    rest();
    const el = p.el && p.el.isConnected ? p.el : find(p);
    if (!el) return begin();
    const frame = make('div', 'frame');
    const shade = make('div', 'shade');
    const box = make('div', 'note');
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-label', `What is wrong here? (${p.n})`);
    const area = make('textarea');
    area.placeholder = 'What should be different?';
    area.setAttribute('aria-label', 'What should be different?');
    area.maxLength = 4000;
    area.value = p.note;
    const where = make('div', 'where');
    const tell = () => {
      const tag = `<${el.localName}${el.classList[0] ? ` .${el.classList[0]}` : ''}>`;
      where.replaceChildren();
      if (p.look && p.look.file) where.append(make('b', '', `${p.look.file.split('/').pop()}${p.look.line ? `:${p.look.line}` : ''}`), ` ${tag}`);
      else if (p.look && p.look.names[0]) where.append(make('b', '', p.look.names[0]), ` ${tag}`);
      else where.append(tag);
      where.title = p.look && p.look.file ? p.look.file : p.s;
    };
    const foot = make('div', 'foot');
    const done = button(fresh ? 'Add' : 'Save', () => close(true), { main: true });
    foot.append(where, ...(fresh ? [] : [button('Remove', () => { area.value = ''; close(false, true); })]), done);
    box.append(area, foot);
    shade.addEventListener('pointerdown', (e) => e.isTrusted && close(!!area.value.trim()));
    l.root.insertBefore(shade, l.root.firstChild);
    l.root.insertBefore(frame, shade.nextSibling);
    l.add(box);
    let id = 0;
    const place = () => {
      const r = el.getBoundingClientRect();
      Object.assign(frame.style, { left: `${r.x - 3}px`, top: `${r.y - 3}px`, width: `${r.width + 6}px`, height: `${r.height + 6}px`, borderRadius: `${(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 3) + 3}px` });
      const [x, y] = [r.x + r.width * p.dx, r.y + r.height * p.dy];
      const [w, h] = [box.offsetWidth, box.offsetHeight];
      const right = x + 24 + w < innerWidth - 12;
      box.style.transformOrigin = right ? '0 0' : '100% 0';
      box.style.transform = `translate(${clamp(right ? x + 24 : x - 24 - w, 12, innerWidth - w - 12)}px, ${clamp(y - 14, 12, innerHeight - h - 90)}px)`;
      id = requestAnimationFrame(place);
    };
    place();
    tell();
    area.focus();
    if (!p.look) {
      const r = el.getBoundingClientRect();
      l.host.style.setProperty('visibility', 'hidden', 'important'); // the picture is of the page alone
      requestAnimationFrame(() => requestAnimationFrame(async () => {
        const looking = ipc.invoke('fix:look', p.s, { x: r.x, y: r.y, width: r.width, height: r.height }).catch(() => null);
        setTimeout(() => { l.host.style.removeProperty('visibility'); area.focus(); }, 90);
        p.look = (await looking) || { id: '', names: [], file: '', line: 0 };
        tell();
      }));
    }
    function close(keep, remove = false) {
      if (!card) return;
      card = null;
      cancelAnimationFrame(id);
      const text = area.value.trim();
      if (keep && text) p.note = text;
      if (remove || !p.note) { board.drop(p); board.number(); }
      frame.remove();
      shade.remove();
      box.remove();
      draw();
      begin();
    }
    card = { close };
  }

  async function send(how) {
    if (how === 'work' && !info.folder) {
      const x = await ipc.invoke('fix:folder').catch(() => null);
      if (!x || !x.folder) return;
      info = x;
    }
    rest();
    b.box.hidden = true;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); // the overview shows the pins, not the bar
    const pins = board.pins.map((p) => ({ n: p.n, s: p.s, dx: p.dx, dy: p.dy, note: p.note, look: p.look ? p.look.id : '' }));
    const ok = await ipc.invoke('fix:send', how, pins).catch(() => null);
    if (how === 'work' && ok) return finish(); // from here on it's the browser that shows it (fixing, below)
    b.box.hidden = false;
    b.set(button('Done', finish, { main: true }));
    b.say(ok ? 'Copied. Paste it into Claude Code' : 'That didn\u2019t work');
  }

  ipc.invoke('fix:begin').then((x) => { info = x || info; draw(); }, () => {});
  draw();
  begin();
  return () => l.close();
}

// ---------------------------------------------------------------- while Claude Code works, and after

let shown = null;
function fixing(job) {
  if (shown && shown.id === job.id) return void shown.update(job);
  if (shown) shown.close();
  if (!document.body) return void addEventListener('DOMContentLoaded', () => fixing(job), { once: true });
  const l = layer({ css: CSS });
  const board = pinboard(l, null);
  for (const p of job.pins) board.add({ ...p, el: null }, false);
  const box = make('div', 'bar');
  const now = make('span', 'now');
  const time = make('span', 'time');
  const busy = make('span', 'busy');
  busy.append(make('u'), make('u'));
  now.setAttribute('role', 'status');
  l.add(box);
  let state = '';
  const clock = setInterval(tick, 1000);
  function tick() {
    const s = Math.max(0, Math.round((Date.now() - job.began) / 1000));
    time.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }
  const close = () => { clearInterval(clock); l.close(); shown = null; };
  const away = () => { ipc.send('fix:away'); close(); };
  function say(text) {
    if (now.textContent === text) return;
    now.textContent = text;
    now.classList.remove('next');
    void now.offsetWidth;
    if (!calm()) now.classList.add('next');
  }
  function update(next) {
    Object.assign(job, next);
    if (job.state !== state) {
      state = job.state;
      if (state === 'working') box.replaceChildren(busy, now, time, button('Stop', () => ipc.send('fix:stop')));
      else {
        clearInterval(clock);
        const good = state === 'done';
        if (good) for (const p of board.pins) board.done(p, (job.answers || {})[p.n] || '');
        const more = button(good ? 'Go on in Terminal' : 'Open in Terminal', () => { ipc.send('fix:terminal'); away(); }, { draw: ICONS.terminal });
        now.style.padding = '0 10px 0 12px';
        box.replaceChildren(now, ...(job.session ? [more] : []), button('Done', away, { main: true }));
        now.title = job.text || '';
      }
      board.box.className = state;
    }
    say(state === 'working' ? job.line : state === 'done' ? (job.files ? `Done. ${job.files} file${job.files > 1 ? 's' : ''} changed` : 'Done. No file was changed') : state === 'stopped' ? 'Stopped' : job.line || 'That didn\u2019t work');
  }
  shown = { id: job.id, update, close };
  update(job);
  tick();
}
const unfix = () => shown && shown.close();

module.exports = { fixing, point, unfix };
