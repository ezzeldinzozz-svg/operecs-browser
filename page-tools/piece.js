'use strict';

// Live pieces (lib/pieces.js): cutting a part out of a page, and, in the page that keeps it alive
// out of sight or in a floating window, showing nothing but that part.

const { bar, button, calm, choose, layer, make, nameOf } = require('./kit');
const { ipc, selectorFor, webFrame } = globalThis.operecsPage;

const ICONS = {
  page: ['M2.500 4.250a1.500 1.500 0 0 1 1.500-1.500h8a1.500 1.500 0 0 1 1.500 1.500v7.500a1.500 1.500 0 0 1-1.500 1.500H4a1.500 1.500 0 0 1-1.500-1.500z', 'M2.500 6h11', 'M8 8v3.500M6.250 9.750h3.500'],
  float: ['M13.500 8.250V4a1.250 1.250 0 0 0-1.250-1.250h-8.500A1.250 1.250 0 0 0 2.500 4v6a1.250 1.250 0 0 0 1.250 1.250H6', 'M8.750 9.250h4.750v4H8.750z'],
};

// The smallest part of the page that holds the whole cut, and where the cut lies in it
function anchorFor(rect) {
  const holds = (el) => { const r = el.getBoundingClientRect(); return r.x <= rect.x + 6 && r.y <= rect.y + 6 && r.right >= rect.x + rect.w - 6 && r.bottom >= rect.y + rect.h - 6; };
  let el = document.elementsFromPoint(rect.x + rect.w / 2, rect.y + rect.h / 2).find((x) => x.localName !== 'operecs-layer');
  while (el && el !== document.body && !holds(el)) el = el.parentElement;
  return el || document.body;
}

// ---- cutting

function cut(_options, ended) {
  let chooser = null;
  const l = layer({
    css: `
      .card { position: fixed; border-radius: 10px; background: #fff; box-shadow: 0 0 0 1px rgba(255, 255, 255, .22), 0 40px 90px -20px rgba(0, 0, 0, .8); pointer-events: none; will-change: transform; }
      .dark { position: fixed; inset: 0; background: rgba(7, 5, 12, .56); pointer-events: auto; }
    `,
    keys(e, on) {
      if (e.key === 'Escape') { finish(); return true; }
      if (on && e.key === 'Enter') return false; // a button has the focus
      return chooser ? chooser.key(e) : false;
    },
  });
  const b = bar(l, 'Cut out what you want to keep an eye on', button('Cancel', () => finish()));
  b.say('Cut out what you want to keep an eye on', '\u2191 more   \u2193 less   or drag');
  const finish = () => { l.close(); ended(); };

  const begin = () => {
    chooser = choose(l, { done: async (part) => {
      if (!part || (part.rect.w < 24 || part.rect.h < 16)) return;
      const visible = { x: Math.max(0, part.rect.x), y: Math.max(0, part.rect.y) };
      visible.w = Math.min(innerWidth, part.rect.x + part.rect.w) - visible.x;
      visible.h = Math.min(innerHeight, part.rect.y + part.rect.h) - visible.y;
      const anchor = part.free ? anchorFor(part.rect) : part.el;
      const rule = anchor === document.body ? { s: 'body' } : selectorFor(anchor);
      if (!rule) return b.say('This part can\u2019t be found again later. Try \u2191 for the part around it');
      const a = anchor.getBoundingClientRect();
      const spec = {
        s: rule.s, w: Math.round(part.rect.w), h: Math.round(part.rect.h), vw: innerWidth, vh: innerHeight,
        inset: part.free ? { x: Math.round(part.rect.x - a.x), y: Math.round(part.rect.y - a.y) } : null,
        name: part.free || /\d/.test(nameOf(part.el)) ? document.title : nameOf(part.el), // (a number in it would soon be an old one)
      };
      // the picture is taken without the tool in it
      l.host.style.setProperty('visibility', 'hidden', 'important');
      await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const made = await ipc.invoke('pieces:cut', spec, { x: visible.x, y: visible.y, width: visible.w, height: visible.h }).catch(() => null);
      l.host.style.removeProperty('visibility');
      if (!made) return b.say('That didn\u2019t work here. Try another part');
      chooser.end();
      chooser = null;
      lift(made, visible, part.free ? 6 : Math.min(40, parseFloat(getComputedStyle(part.el).borderTopLeftRadius) || 4));
    } });
  };

  // The part comes off the page; the page stays behind in the dark
  function lift(made, r, round) {
    const dark = make('div', 'dark');
    const card = make('canvas', 'card');
    Object.assign(card.style, { left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`, borderRadius: `${round}px` });
    createImageBitmap(new Blob([made.jpeg], { type: 'image/jpeg' })).then((image) => { // (drawn from its bytes: a site may forbid pictures from elsewhere)
      Object.assign(card, { width: image.width, height: image.height });
      card.getContext('2d').drawImage(image, 0, 0);
    });
    l.root.insertBefore(dark, b.box);
    l.root.insertBefore(card, b.box);
    const tilt = r.x + r.w / 2 < innerWidth / 2 ? 1.2 : -1.2;
    const up = `translateY(-10px) scale(1.03) rotate(${tilt}deg)`;
    card.animate([{ transform: 'none', boxShadow: '0 0 0 1px rgba(255,255,255,.22), 0 0 0 rgba(0,0,0,0)' }, { transform: up }], { duration: calm() ? 0 : 460, easing: 'cubic-bezier(.2,1.3,.3,1)', fill: 'forwards' });
    dark.addEventListener('click', (e) => e.isTrusted && finish());
    const away = async (where) => {
      b.box.hidden = true;
      if (where === 'page') {
        // up into the tabs, where the new tab page comes from
        const x = innerWidth / 2 - (r.x + r.w / 2);
        const flight = card.animate([{ transform: up, opacity: 1 }, { transform: `translate(${x * 0.55}px, ${-r.y * 0.6}px) scale(.55) rotate(0deg)`, opacity: 1, offset: 0.6 }, { transform: `translate(${x}px, ${-r.y - r.h}px) scale(.12)`, opacity: 0 }], { duration: calm() ? 0 : 620, easing: 'cubic-bezier(.5,0,.3,1)', fill: 'forwards' });
        dark.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 620, fill: 'forwards' });
        ipc.invoke('pieces:keep', made.id, 'page');
        ended(); // the next cut may begin while this one still says goodbye
        await flight.finished.catch(() => {});
        b.box.hidden = false;
        b.set(button('Done', finish, { main: true }));
        b.say('It lives on your new tab page now');
        dark.remove();
        card.remove();
        setTimeout(finish, 2600);
      } else {
        await ipc.invoke('pieces:keep', made.id, 'float', { x: r.x, y: r.y, width: r.w, height: r.h }).catch(() => {});
        card.animate([{ transform: up, opacity: 1 }, { transform: 'none', opacity: 0 }], { duration: calm() ? 0 : 260, fill: 'forwards' });
        await dark.animate([{ opacity: 1 }, { opacity: 0 }], { duration: calm() ? 0 : 320, fill: 'forwards' }).finished.catch(() => {});
        finish();
      }
    };
    b.set(
      button('Keep on new tab page', () => away('page'), { main: true, draw: ICONS.page }),
      button('Float over everything', () => away('float'), { draw: ICONS.float }),
      button('Cut again', () => { dark.remove(); card.remove(); ipc.invoke('pieces:drop', made.id); b.set(button('Cancel', () => finish())); b.say('Cut out what you want to keep an eye on', '\u2191 more   \u2193 less   or drag'); begin(); }),
    );
    b.say(made.name);
    b.box.querySelector('button').focus();
  }
  begin();
  return () => l.close();
}

// ---- keeping alive: everything but the piece steps out of the way, and the browser hears where it is

function host({ s, inset, w, h, float }) {
  webFrame.insertCSS('html { scrollbar-width: none !important; scroll-behavior: auto !important; } [data-operecs-away] { visibility: hidden !important; pointer-events: none !important; }', { cssOrigin: 'user' });
  let el = null;
  let told = '';
  let searching = Date.now();
  const alone = () => {
    for (const x of document.querySelectorAll('[data-operecs-away]')) x.removeAttribute('data-operecs-away');
    for (let at = el; at && at !== document.body; at = at.parentElement) {
      for (const x of at.parentElement.children) if (x !== at && x.localName !== 'operecs-layer') x.setAttribute('data-operecs-away', '');
    }
  };
  const look = () => {
    if (el && !el.isConnected) { el = null; searching = Date.now(); }
    if (!el) {
      el = document.querySelector(s);
      if (el) { alone(); el.scrollIntoView({ block: 'start', inline: 'start', behavior: 'instant' }); }
    } else alone.due && alone();
    alone.due = false;
    const r = el && el.getBoundingClientRect();
    let tell;
    if (r && r.width > 4 && r.height > 4) tell = inset ? { x: r.x + inset.x, y: r.y + inset.y, w, h } : { x: r.x, y: r.y, w: r.width, h: r.height };
    else if (Date.now() - searching > 15000) tell = { lost: true };
    else return;
    const text = JSON.stringify(tell);
    if (text !== told) ipc.send('pieces:at', tell);
    told = text;
  };
  new MutationObserver((list) => { if (list.some((m) => m.addedNodes.length && ![...m.addedNodes].every((n) => el && el.contains(n)))) alone.due = true; }).observe(document.documentElement, { childList: true, subtree: true });
  look();
  setInterval(look, 400);
  if (float) controls();

  // A floating piece shows what can be done with it while the pointer is on it
  function controls() {
    const l = layer({ css: `
      .grip { position: fixed; display: flex; gap: 2px; padding: 3px; border-radius: 10px; background: rgba(12, 11, 16, .92); border: 1px solid rgba(242, 239, 246, .18); box-shadow: 0 8px 24px rgba(0, 0, 0, .4); pointer-events: auto; opacity: 0; transition: opacity .16s; transform-origin: 100% 0; }
      .grip.on { opacity: 1; }
      .grip button { width: 26px; height: 24px; padding: 0; justify-content: center; border-radius: 7px; background: none; }
      .grip button:hover { background: rgba(242, 239, 246, .16); }
      .grip .move { cursor: grab; }
    ` });
    const grip = make('div', 'grip');
    const act = (what) => () => ipc.send('pieces:act', what);
    const move = button('', () => {}, { draw: 'M8 2.250v11.500M2.250 8h11.500M6.250 4 8 2.250 9.750 4M6.250 12 8 13.750 9.750 12M4 6.250 2.250 8 4 9.750M12 6.250 13.750 8 12 9.750', title: 'Move' });
    move.classList.add('move');
    move.addEventListener('pointerdown', (e) => {
      if (!e.isTrusted) return;
      move.setPointerCapture(e.pointerId);
      ipc.send('pieces:act', 'grab');
      move.addEventListener('pointerup', () => ipc.send('pieces:act', 'release'), { once: true });
    });
    grip.append(
      move,
      button('', act('open'), { draw: ['M6.500 3.500H4A1.250 1.250 0 0 0 2.750 4.750V12A1.250 1.250 0 0 0 4 13.250h7.250A1.250 1.250 0 0 0 12.500 12V9.500', 'M9.250 2.750h4v4M13 3 7.500 8.500'], title: 'Open the page' }),
      button('', act('page'), { draw: ICONS.page, title: 'Put it on the new tab page' }),
      button('', act('close'), { draw: 'M4.250 4.250l7.500 7.500M11.750 4.250l-7.500 7.500', title: 'Close' }),
    );
    l.add(grip);
    let timer = 0;
    const show = () => {
      const at = JSON.parse(told || '{}');
      const k = 1 / (globalThis.operecsScale || 1); // the buttons keep their size however large the piece is made
      Object.assign(grip.style, { left: '0', top: '0', transform: `translate(${(at.x || 0) + (at.w || 0) - 8 * k - grip.offsetWidth}px, ${(at.y || 0) + 8 * k}px) scale(${k})` });
      grip.classList.add('on');
      clearTimeout(timer);
      timer = setTimeout(() => grip.classList.remove('on'), 1800);
    };
    window.addEventListener('mousemove', show, true);
    document.documentElement.addEventListener('mouseleave', () => grip.classList.remove('on'));
  }
}

module.exports = { cut, host };
