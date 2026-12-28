'use strict';

// Record and replay (lib/replay.js). Recording: what you click, type and choose in the page becomes a
// list of steps, each saying what it was done to in several ways, so that it is found again when the
// page has changed a little. Replaying: this finds the next one and shows it; the click itself is a real
// one, made by the browser. Where something can't be found, you do it once and it is learned.

const { bar, button, calm, clamp, icon, layer, make, spring } = require('./kit');
const { ipc } = globalThis.operecsPage;

const tidy = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const loose = (s) => tidy(s).toLowerCase().replace(/\d+/g, '#'); // "Inbox (3)" is "Inbox (4)" tomorrow

// ---- saying what something is

const DOES = 'a[href], button, input, select, textarea, summary, label, option, [role=button], [role=link], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=option], [role=tab], [role=checkbox], [role=switch], [role=radio], [role=combobox], [contenteditable=""], [contenteditable=true], [onclick]';
const FIELD = 'input:not([type=button]):not([type=submit]):not([type=reset]):not([type=checkbox]):not([type=radio]):not([type=image]):not([type=file]):not([type=range]), textarea';
const field = (el) => (el.matches && el.matches(FIELD) ? el : el.isContentEditable ? editorOf(el) : null);
const editorOf = (el) => { let e = el; while (e.parentElement && e.parentElement.isContentEditable) e = e.parentElement; return e; };
const valueOf = (el) => ('value' in el && !el.isContentEditable ? el.value : el.innerText);
function actor(e) {
  const el = e.composedPath().find((x) => x instanceof Element);
  if (!el) return null;
  for (let x = el; x; x = x.parentElement || (x.getRootNode().host ?? null)) if (x.matches(DOES)) return x;
  return el;
}
function labelOf(el) {
  const by = (el.getAttribute('aria-labelledby') || '').split(/\s+/).map((id) => id && el.getRootNode().getElementById && el.getRootNode().getElementById(id)).filter(Boolean).map((x) => x.textContent).join(' ');
  const own = tidy(el.getAttribute('aria-label')) || tidy(by) || (el.labels && el.labels.length ? tidy(el.labels[0].innerText) : '');
  if (own) return own.slice(0, 80);
  if (el.matches(FIELD) || el.localName === 'select' || el.isContentEditable) return tidy(el.placeholder || el.getAttribute('data-placeholder') || el.title || el.name).slice(0, 80);
  if (el.localName === 'input') return tidy(el.value || el.alt || el.title || el.name).slice(0, 80);
  const image = el.querySelector('img[alt], svg title');
  return (tidy(el.innerText) || tidy(el.title) || (image && tidy(image.getAttribute('alt') || image.textContent)) || '').slice(0, 80);
}
const roleOf = (el) => el.getAttribute('role') || { A: 'link', BUTTON: 'button', SELECT: 'list', TEXTAREA: 'field', SUMMARY: 'button', LABEL: 'label' }[el.tagName] || (el.matches(FIELD) || el.isContentEditable ? 'field' : el.localName === 'input' ? el.type : '');
const steady = (s) => s.length < 40 && !/\d{3,}|[a-f0-9]{7,}|^(css|sc|jsx|emotion|_)|--|__[\w-]{5,}$|:/.test(s) && !/^(?=.*\d)(?=.*[a-z])(?=.*[A-Z])/.test(s);

// The way to an element inside the tree it is in; parts of web components are joined with " >>> "
function pathOf(el) {
  const root = el.getRootNode();
  const alone = (s) => { try { return root.querySelectorAll(s).length === 1; } catch { return false; } };
  const parts = [];
  for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
    if (e.id && steady(e.id) && alone(`#${CSS.escape(e.id)}`)) { parts.unshift(`#${CSS.escape(e.id)}`); break; }
    let part = CSS.escape(e.localName) + [...e.classList].filter(steady).slice(0, 2).map((c) => `.${CSS.escape(c)}`).join('');
    const sib = e.parentNode && e.parentNode.children ? [...e.parentNode.children].filter((x) => x.localName === e.localName) : [];
    if (sib.length > 1 && sib.filter((x) => x.matches(part)).length > 1) part = `${CSS.escape(e.localName)}:nth-of-type(${sib.indexOf(e) + 1})`;
    parts.unshift(part);
    if (alone(parts.join(' > '))) break;
  }
  const own = parts.join(' > ');
  return root.host ? `${pathOf(root.host)} >>> ${own}` : own;
}
function describe(el) {
  const marks = [];
  for (const a of ['data-testid', 'data-test-id', 'data-test', 'data-qa', 'data-cy', 'name', 'aria-label', 'autocomplete', 'href']) {
    const v = el.getAttribute(a);
    if (v && v.length < 160 && !(a === 'href' && /^(#|javascript:)/i.test(v)) && !(a === 'autocomplete' && /^(on|off)$/.test(v))) marks.push(`${CSS.escape(el.localName)}[${a}="${CSS.escape(v)}"]`);
  }
  return { css: pathOf(el), marks: marks.slice(0, 4), tag: el.localName, role: roleOf(el), name: labelOf(el), kind: el.localName === 'input' ? el.type : '' };
}

// ---- finding it again

const everywhere = (s, root = document, out = []) => {
  try { out.push(...root.querySelectorAll(s)); } catch { return out; }
  return out;
};
function follow(path) {
  let root = document;
  let el = null;
  for (const s of path.split(' >>> ')) {
    try { el = root && root.querySelector(s); } catch { return null; }
    if (!el) return null;
    root = el.shadowRoot;
  }
  return el;
}
function shown(el) {
  if (!el || !el.isConnected) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 1 || r.height < 1) return false;
  return el.checkVisibility ? el.checkVisibility({ checkOpacity: false, checkVisibilityCSS: true }) : true;
}
// sure: what is there now is certainly it; otherwise the best guess, taken only after a while
function locate(find) {
  const name = loose(find.name);
  const fits = (el) => el.localName === find.tag && (!find.kind || el.type === find.kind);
  const direct = follow(find.css);
  if (shown(direct) && fits(direct) && (!name || loose(labelOf(direct)) === name)) return { el: direct, sure: true };
  const marked = [];
  for (const s of find.marks || []) {
    const hits = everywhere(s).filter(shown);
    if (hits.length === 1 && fits(hits[0]) && (!name || loose(labelOf(hits[0])) === name)) return { el: hits[0], sure: true };
    if (hits.length === 1 && fits(hits[0])) marked.push(hits[0]);
  }
  if (name) {
    const twins = everywhere(find.tag).filter((el) => fits(el) && shown(el) && loose(labelOf(el)) === name);
    if (twins.length === 1) return { el: twins[0], sure: true };
    if (twins.length > 1) { // the one standing nearest to where it was in the page's tree
      const depth = find.css.split(/ > | >>> /);
      const like = (el) => { const p = pathOf(el).split(/ > | >>> /); let n = 0; while (n < p.length && n < depth.length && p.at(-1 - n) === depth.at(-1 - n)) n++; return n; };
      return { el: twins.sort((a, b) => like(b) - like(a))[0], sure: false };
    }
    const role = find.role && everywhere(DOES).filter((el) => shown(el) && roleOf(el) === find.role && loose(labelOf(el)) === name);
    if (role && role.length) return { el: role[0], sure: false };
  }
  if (marked[0]) return { el: marked[0], sure: false };
  // the same place with other words in it: only for what has no words of its own to go by
  if (shown(direct) && fits(direct) && (!name || /field|list|checkbox|radio|switch/.test(find.role))) return { el: direct, sure: !name };
  return null;
}

// ---- recording

const SECRET = /password|one-time-code|cc-|^(new|current)-password$/i;
const secret = (el) => el.type === 'password' || SECRET.test(el.autocomplete || '') || /\b(cvv|cvc|card.?number|passcode|otp|pin)\b/i.test(`${el.name} ${el.id} ${el.getAttribute('aria-label') || ''}`);
const NAMES = { go: (s) => `Open ${s.name}`, click: (s) => (s.name ? `Click \u201c${s.name}\u201d` : 'Click'), type: (s) => (s.ask === 'secret' ? `Type your ${s.name || 'password'}` : s.value ? `Type \u201c${s.value}\u201d` : `Clear ${s.name || 'the field'}`), choose: (s) => `Choose \u201c${s.label || s.value}\u201d`, key: (s) => `Press ${s.key}` };
const short = (t) => (!t ? 'it' : t.length > 26 ? `${t.slice(0, 24).trimEnd()}\u2026` : t);
const say = (s) => { const t = tidy(NAMES[s.do](s)); return t.length > 46 ? `${t.slice(0, 44).trimEnd()}\u2026` : t; };

const FILM = `
  .film { display: flex; align-items: center; gap: 4px; height: 34px; padding: 0 4px 0 8px; overflow: hidden; }
  .film i { flex: none; width: 9px; height: 9px; border-radius: 2.5px; background: rgba(242, 239, 246, .2); transition: background .2s, width .3s cubic-bezier(.2, .9, .25, 1.2); }
  .film i.done { background: #9b6cff; }
  .film i.now { width: 22px; background: linear-gradient(90deg, #9b6cff 50%, rgba(242, 239, 246, .24) 50%) 100% 0 / 200% 100%; animation: fill 1.1s linear infinite; }
  @keyframes fill { to { background-position: -100% 0; } }
  .film i.new { animation: pop .5s cubic-bezier(.2, .9, .25, 1.3); }
  @keyframes pop { from { scale: 0; background: #fff; } 60% { background: #fff; } }
  .rec { flex: none; width: 9px; height: 9px; margin-left: 12px; border-radius: 50%; background: #ff6a60; animation: rec 1.6s ease-in-out infinite; }
  @keyframes rec { 50% { opacity: .35; } }
  .bar .say { max-width: 380px; }
  .mark { position: fixed; border-radius: 9px; pointer-events: none; box-shadow: 0 0 0 2px #9b6cff, 0 0 0 6px rgba(155, 108, 255, .28); animation: mark .7s ease-out forwards; }
  @keyframes mark { from { scale: 1.06; } 40% { opacity: 1; scale: 1; } to { opacity: 0; } }
  button.icon { width: 34px; padding: 0; justify-content: center; }
`;
function film(n, at, fresh = -1) {
  const strip = make('span', 'film');
  strip.setAttribute('aria-hidden', 'true');
  const from = clamp(at - 9, 0, Math.max(0, n - 18));
  for (let i = from; i < Math.min(n, from + 18); i++) strip.append(make('i', i < at ? `done${i === fresh ? ' new' : ''}` : i === at ? 'now' : ''));
  return strip;
}

function recorder({ steps = [] }, ended) {
  const l = layer({ css: FILM });
  let n = steps.length;
  let last = steps.at(-1) || null;
  let typing = null; // the field being typed in: its step is said anew with each key
  let quiet = 0; // clicks the page makes itself, after a key or on a label
  const undo = button('', () => ipc.send('replay:undo'), { draw: ['M5.75 3.25 2.75 6.25l3 3M2.75 6.25h7a3.5 3.5 0 0 1 0 7h-3'], title: 'Take back the last step' });
  undo.className = 'icon';
  const b = bar(l, 'Recording', button('Cancel', () => ipc.send('replay:over', false)), button('Done', () => ipc.send('replay:over', true), { main: true }));
  const stop = b.box.lastChild;
  const cancel = stop.previousSibling;
  const draw = (fresh) => {
    b.say(last ? say(last) : 'Do it once, and it can be repeated');
    b.set(film(n, n, fresh ? n - 1 : -1), undo, cancel, stop);
    b.box.prepend(make('span', 'rec'));
    undo.hidden = !n;
    stop.disabled = !n;
    stop.style.opacity = n ? '' : '.4';
  };
  const mark = (el) => {
    const r = el.getBoundingClientRect();
    if (!r.width) return;
    const m = make('div', 'mark');
    Object.assign(m.style, { left: `${r.x - 3}px`, top: `${r.y - 3}px`, width: `${r.width + 6}px`, height: `${r.height + 6}px` });
    l.add(m);
    setTimeout(() => m.remove(), 720);
  };
  const add = (step, again = false) => {
    if (!again) n++;
    last = step;
    ipc.send('replay:step', step, again);
    draw(!again);
  };
  const own = (e) => e.composedPath().includes(l.host);

  const onClick = (e) => {
    if (!e.isTrusted || own(e) || performance.now() < quiet) return;
    const el = actor(e);
    if (!el || el.localName === 'select' || el.localName === 'option') return;
    if (el === document.documentElement || el === document.body) return;
    typing = null;
    if (el.localName === 'label' && el.control) quiet = performance.now() + 60; // (the browser clicks its field as well)
    const f = field(el);
    if (f && !f.isContentEditable && last && last.do === 'type' && last.find.css === pathOf(f)) return; // clicked into it again
    const find = describe(f || el);
    mark(f || el);
    add({ do: 'click', find, name: find.name, risky: risky(find) });
  };
  const onInput = (e) => {
    if (own(e)) return;
    const f = e.composedPath()[0] instanceof Element && field(e.composedPath()[0]);
    if (!f || (!e.isTrusted && f !== typing)) return;
    if (performance.now() < quiet && !valueOf(f)) return; // sent and emptied
    const hidden = secret(f);
    const step = { do: 'type', find: describe(f), name: labelOf(f), value: hidden ? '' : valueOf(f).slice(0, 4000), ...(hidden ? { ask: 'secret' } : {}), ...(f.type && f.localName === 'input' ? { kind: f.type } : {}) };
    // clicking into the field and typing is one step
    const again = typing === f || (last && last.do === 'click' && last.find.css === step.find.css);
    typing = f;
    add(step, again);
  };
  const onChange = (e) => {
    const el = e.composedPath()[0];
    if (own(e) || !e.isTrusted || !(el instanceof Element) || el.localName !== 'select') return;
    typing = null;
    const find = describe(el);
    mark(el);
    add({ do: 'choose', find, name: find.name, value: el.value, label: el.selectedOptions[0] ? tidy(el.selectedOptions[0].textContent).slice(0, 80) : el.value });
  };
  const onKey = (e) => {
    if (!e.isTrusted || own(e) || e.isComposing || e.repeat || e.metaKey) return;
    const el = e.composedPath()[0];
    const f = el instanceof Element && field(el);
    const what = { do: 'key', key: e.key, name: '', ...(e.shiftKey ? { shift: true } : {}), ...(e.ctrlKey ? { ctrl: true } : {}), ...(e.altKey ? { alt: true } : {}) };
    if (f) {
      if (!['Enter', 'Escape', 'ArrowDown', 'ArrowUp'].includes(e.key) || e.shiftKey) return;
      const many = f.localName === 'textarea' || f.isContentEditable;
      if (many && e.key !== 'Enter') return;
      const was = valueOf(f);
      const find = describe(f);
      if (!many) { typing = null; quiet = performance.now() + 80; return add({ ...what, find }); }
      quiet = performance.now() + 160;
      setTimeout(() => { // in a longer text Enter is a new line, unless the page made something else of it
        if (f.isConnected && valueOf(f).length > was.length) return;
        typing = null;
        add({ ...what, find });
      }, 70);
      return;
    }
    const button = el instanceof Element && el.closest('a[href], button, summary, [role=button], select');
    if (button || !(e.key.length === 1 && e.key !== ' ' ? true : ['Escape', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key))) return; // (Enter on a button is a click)
    typing = null;
    add(what);
  };
  const onBlur = () => { // the pointer went into a page inside this one: nothing can be seen from here
    setTimeout(() => { const el = document.activeElement; if (el && el.localName === 'iframe' && document.hasFocus() === false) b.say('What is inside this box can\u2019t be recorded'); }, 0);
  };
  const LISTEN = [['click', onClick], ['input', onInput], ['change', onChange], ['keydown', onKey]];
  for (const [type, fn] of LISTEN) window.addEventListener(type, fn, true);
  window.addEventListener('blur', onBlur);
  const back = (_e, list) => { n = list.length; last = list.at(-1) || null; typing = null; draw(); };
  ipc.on('replay:steps', back);
  draw();
  return () => {
    for (const [type, fn] of LISTEN) window.removeEventListener(type, fn, true);
    window.removeEventListener('blur', onBlur);
    ipc.removeListener('replay:steps', back);
    l.close();
    ended();
  };
}
// Things that can't be taken back: a replay stops in front of them and asks
const risky = (find) => /\b(pay|buy|purchase|place (?:the |your )?order|order now|check ?out|delete|remove|erase|send|transfer|publish|post|submit order|confirm|unsubscribe|sign out|log out)\b|شراء|ادفع|دفع|حذف|إرسال|ارسال|تأكيد/i.test(find.name) && /button|link|submit|menuitem/.test(find.role);

// Saved: what it is called, and the key that repeats it
function recorded({ id, name, key, n }, ended) {
  const l = layer({ css: `${FILM}
    .bar input { width: 220px; height: 34px; padding: 0 12px; border: 0; border-radius: 9px; background: rgba(242, 239, 246, .1); color: #f2eff6; font-size: 14px; outline: none; }
    .bar input:focus { box-shadow: 0 0 0 2px #9b6cff; }
    .bar kbd { display: inline-block; min-width: 22px; margin-left: 3px; padding: 2px 6px; border-radius: 6px; background: #f2eff6; color: #0b0614; font-size: 12px; font-weight: 600; text-align: center; }
  `, keys(e) { if (e.key !== 'Escape' && e.key !== 'Enter') return false; close(); return true; } });
  const input = make('input');
  input.value = name;
  input.maxLength = 60;
  input.spellcheck = false;
  input.setAttribute('aria-label', 'Name');
  const close = (then) => {
    ipc.send('replay:named', id, input.value, then || '');
    l.close();
    ended();
  };
  const b = bar(l, 'Saved');
  b.set(film(n, n, n - 1), input, button('Try it', () => close('play')), button('Steps', () => close('steps')), button('Done', () => close(), { main: true }));
  if (key) {
    const says = make('span', 'say');
    says.append('Repeat it with ', ...[...key].map((k) => make('kbd', '', k)));
    b.box.insertBefore(says, input.nextSibling);
  }
  b.box.querySelector('.say').remove();
  input.focus();
  input.select();
  return () => { l.close(); ended(); };
}

// ---- replaying

let stage = null; // what is over the page while a recording runs
function set({ n, i, at }) {
  if (!stage) {
    const l = layer({
      css: `${FILM}
        .ghost { position: fixed; left: 0; top: 0; width: 26px; height: 26px; margin: -3px 0 0 -3px; pointer-events: none; filter: drop-shadow(0 3px 6px rgba(0, 0, 0, .45)); }
        .ghost svg { width: 26px; height: 26px; fill: #9b6cff; stroke: #fff; stroke-width: 1.3; stroke-linejoin: round; overflow: visible; }
        .ring { position: fixed; left: 0; top: 0; pointer-events: none; border-radius: 9px; box-shadow: 0 0 0 2px #9b6cff, 0 0 0 7px rgba(155, 108, 255, .2); opacity: 0; transition: opacity .16s; }
        .ring.on { opacity: 1; }
        .ripple { position: fixed; width: 14px; height: 14px; margin: -7px 0 0 -7px; border-radius: 4px; background: #9b6cff; pointer-events: none; animation: ripple .5s ease-out forwards; }
        @keyframes ripple { to { scale: 4.5; opacity: 0; } }
        .bar.ask { box-shadow: 0 0 0 1.5px #ffbe55, 0 24px 60px -12px rgba(0, 0, 0, .65); }
      `,
      keys(e) { if (e.key !== 'Escape') return false; stage.end('stop'); return true; },
    });
    const ghost = make('div', 'ghost');
    ghost.append(icon('M3 2.5 13 7.25 8.5 8.75 6.5 13z'));
    const ring = make('div', 'ring');
    l.add(ring, ghost);
    const b = bar(l, 'Starting');
    const stop = button('Stop', () => stage.end('stop'));
    stage = { l, ghost, ring, b, stop, move: spring(([x, y]) => { ghost.style.transform = `translate(${x}px, ${y}px)`; }, 300, 32), expect: null, answer: null, end(v) { ipc.send('replay:told', v); if (stage && stage.answer) stage.answer(v); }, took: null };
    stage.took = (e) => { // your own click, while it is at work
      if (!e.isTrusted || e.composedPath().includes(l.host) || stage.learn) return;
      if (stage.expect && Math.hypot(e.clientX - stage.expect[0], e.clientY - stage.expect[1]) < 3) return void (stage.expect = null);
      ipc.send('replay:told', 'took');
    };
    window.addEventListener('pointerdown', stage.took, true);
    stage.move.to(at || [innerWidth / 2, innerHeight + 40], true);
  }
  stage.n = n;
  stage.i = i;
  return stage;
}
const show = (s, text, ...buttons) => {
  s.b.say(text);
  s.b.box.classList.toggle('ask', buttons.length > 0);
  s.b.set(film(s.n, s.i), ...(buttons.length ? buttons : []), s.stop);
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise((r) => { const t = setTimeout(r, 60); requestAnimationFrame(() => { clearTimeout(t); r(); }); });
// Buttons in the bar, and what was pressed
const choice = (s, text, ...options) => new Promise((done) => {
  s.answer = (v) => { s.answer = null; done(v); };
  show(s, text, ...options.map(([label, value, main]) => button(label, () => s.answer && s.answer(value), { main })));
});

// The next step: finds what it is done to and goes there. → { x, y, w, h, kind } to act on, or
// { over: 'stop' | 'skip' }, or { learned } when you did it yourself.
async function next({ step, i, n, at, slow = 8000 }) {
  const s = set({ n, i, at });
  show(s, say(step));
  if (step.do === 'key' && !step.find) return {};
  const began = performance.now();
  let hit = null;
  for (;;) {
    const found = locate(step.find);
    const age = performance.now() - began;
    // (two looks at the same place: a page still moving would be clicked beside it)
    if (found && (found.sure || age > 1600)) {
      found.el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' });
      const a = found.el.getBoundingClientRect();
      if (a.top < 70 || a.bottom > innerHeight - 90) found.el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' });
      const r1 = found.el.getBoundingClientRect();
      await frame();
      await wait(40);
      const r2 = found.el.getBoundingClientRect();
      if (found.el.isConnected && Math.abs(r1.x - r2.x) < 1 && Math.abs(r1.y - r2.y) < 1 && r2.width) { hit = found.el; break; }
    }
    if (age > 1500) s.b.say(`Looking for \u201c${step.name || 'it'}\u201d`);
    if (age > slow) break;
    await wait(90);
  }
  if (!hit) return learn(s, step);
  const r = hit.getBoundingClientRect();
  Object.assign(s.ring.style, { transform: `translate(${r.x - 4}px, ${r.y - 4}px)`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
  // the middle of it, or whichever part of it isn't covered
  const spots = [[0.5, 0.5], [0.25, 0.5], [0.75, 0.5], [0.5, 0.25], [0.5, 0.75], [0.1, 0.5]].map(([a, b]) => [r.x + r.width * a, r.y + r.height * b]);
  const free = ([x, y]) => { const top = document.elementsFromPoint(x, y).find((e) => e !== s.l.host); const inside = top && top.shadowRoot && hit.getRootNode() !== document; return top && (hit.contains(top) || top.contains(hit) || inside); };
  const spot = spots.find(free) || spots[0];
  s.move.to(spot);
  s.ring.classList.add('on');
  if (!calm()) await wait(330);
  if (step.stop) {
    const v = await choice(s, `${say(step)}?`, ['Skip', 'skip'], [step.do === 'click' ? 'Go ahead' : 'Do it', 'go', true]);
    if (v !== 'go') return { over: v };
    show(s, say(step));
  }
  if (step.ask === 'secret' && !valueOf(hit)) {
    hit.focus();
    s.learn = true; // (clicks are yours for now)
    const v = await choice(s, `Type your ${step.name || 'password'}`, ['Go on', 'go', true]);
    s.learn = false;
    return v === 'go' ? { done: true } : { over: v };
  }
  if (step.ask === 'secret') return { done: true }; // filled in already
  if (!calm()) { const ripple = make('div', 'ripple'); Object.assign(ripple.style, { left: `${spot[0]}px`, top: `${spot[1]}px` }); s.l.add(ripple); setTimeout(() => ripple.remove(), 520); }
  s.expect = spot;
  setTimeout(() => s.ring.classList.remove('on'), 260);
  s.hit = hit;
  return { x: spot[0], y: spot[1], real: hit.isContentEditable || hit.localName === 'textarea' || (hit.localName === 'input' && /^(text|search|email|url|tel|password|number|)$/.test(hit.type)) };
}
// It isn't there: you do this one, and from then on it is known by what you did
function learn(s, step) {
  s.learn = true;
  s.move.to([innerWidth / 2, innerHeight + 60]);
  return new Promise((done) => {
    const ends = (v) => { window.removeEventListener('click', onClick, true); s.learn = false; s.answer = null; done(v); };
    const onClick = (e) => {
      if (!e.isTrusted || e.composedPath().includes(s.l.host)) return;
      const el = actor(e);
      if (el) ends({ learned: describe(field(el) || el), clicked: true });
    };
    if (step.do === 'click') window.addEventListener('click', onClick, true);
    s.answer = (v) => ends({ over: v });
    show(s, step.do === 'click' ? `Can\u2019t find \u201c${short(step.name)}\u201d. Click it for me` : `\u201c${short(step.name)}\u201d isn\u2019t here`, button('Skip', () => ends({ over: 'skip' })));
  });
}
// Puts a value in, where typing wouldn't do (a date, a list), or didn't
function put({ value }) {
  const el = stage && stage.hit;
  if (!el || !el.isConnected) return false;
  if (el.isContentEditable) return tidy(el.innerText).includes(tidy(value));
  if (el.value === value) return true;
  const proto = { input: HTMLInputElement, textarea: HTMLTextAreaElement, select: HTMLSelectElement }[el.localName];
  if (!proto) return false;
  Object.getOwnPropertyDescriptor(proto.prototype, 'value').set.call(el, value); // (frameworks watch the element's own)
  el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  return el.value === value;
}
// The tab isn't in front, so there is no pointer to use
function press() {
  if (!stage || !stage.hit) return false;
  stage.expect = null;
  stage.hit.focus({ preventScroll: true });
  stage.hit.click();
  return true;
}
// What it needs to know first: [{ i, name, value }] → the values, or null
function questions({ list, name, n }) {
  const s = set({ n, i: 0 });
  s.ghost.hidden = true;
  return new Promise((done) => {
    const style = new CSSStyleSheet();
    style.replaceSync(`
      .q { position: fixed; left: 50%; top: 50%; translate: -50% -50%; width: min(420px, calc(100vw - 40px)); max-height: calc(100vh - 160px); overflow: auto; padding: 24px; border-radius: 18px; background: #0c0b10; color: #f2eff6; border: 1px solid rgba(242, 239, 246, .16); box-shadow: 0 0 0 200vmax rgba(7, 5, 12, .5), 0 40px 90px -20px rgba(0, 0, 0, .8); pointer-events: auto; cursor: default; animation: rise .36s cubic-bezier(.2, .9, .25, 1.08); }
      .q h2 { margin: 0 0 16px; font-size: 22px; font-weight: 600; letter-spacing: -.02em; line-height: 28px; }
      .q label { display: block; margin: 12px 0 0; font-size: 13px; color: #a8a3b2; }
      .q input { display: block; width: 100%; height: 42px; margin-top: 6px; padding: 0 13px; border: 0; border-radius: 10px; background: rgba(242, 239, 246, .08); color: #f2eff6; font-size: 15px; outline: none; }
      .q input:focus { box-shadow: 0 0 0 2px #9b6cff; }
      .q footer { display: flex; justify-content: flex-end; gap: 8px; margin-top: 20px; }
    `);
    s.l.root.adoptedStyleSheets = [...s.l.root.adoptedStyleSheets, style];
    const box = make('div', 'q');
    box.setAttribute('role', 'dialog');
    box.append(make('h2', '', name));
    const inputs = list.map((q) => { const label = make('label', '', q.name || 'What to type'); const input = make('input'); input.value = q.value || ''; label.append(input); box.append(label); return input; });
    const foot = make('footer');
    const end = (v) => { s.answer = null; box.remove(); s.ghost.hidden = false; s.b.box.hidden = false; done(v); };
    const go = () => end(Object.fromEntries(list.map((q, k) => [q.i, inputs[k].value])));
    foot.append(button('Cancel', () => end(null)), button('Go', go, { main: true }));
    box.append(foot);
    box.addEventListener('keydown', (e) => { if (e.isTrusted && e.key === 'Enter') { e.preventDefault(); go(); } });
    s.b.box.hidden = true;
    s.answer = () => end(null);
    s.l.add(box);
    inputs[0].focus();
    inputs[0].select();
  });
}
function paused() {
  const s = stage;
  if (!s) return 'stop';
  s.learn = true;
  return choice(s, 'You took over', ['Go on', 'go', true]).then((v) => { s.learn = false; return v; });
}
// The end: what was done, for a moment
async function finish({ text, good = true }) {
  const s = stage;
  if (!s) return;
  s.i = good ? s.n : s.i;
  s.b.say(text);
  s.b.box.classList.remove('ask');
  s.b.set(film(s.n, s.i));
  s.ring.classList.remove('on');
  s.move.to([s.move.at[0], innerHeight + 60]);
  window.removeEventListener('pointerdown', s.took, true);
  stage = null;
  await wait(good ? 1700 : 2600);
  if (!calm()) await s.b.box.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(14px)' }], { duration: 180, easing: 'ease-in' }).finished.catch(() => {});
  s.l.close();
}

module.exports = { ask: { 'replay-end': finish, 'replay-next': next, 'replay-paused': paused, 'replay-press': press, 'replay-put': put, 'replay-questions': questions }, describe, locate, recorded, recorder };
