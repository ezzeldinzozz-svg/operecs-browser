'use strict';

// A messenger made for a whole window (a list, and the open chat beside it), shown in a narrow side
// panel the way it looks on a phone: the list, or the chat with an arrow back (lib/sideapps.js).
// Nothing is moved in the page. Its columns are found by where they lie on the screen, from the two
// places in it that keep their names (list, chat), and get attributes the style below goes by.

const { button, layer } = require('./kit');
const { ipc, webFrame } = globalThis.operecsPage;

const CSS = `
  [data-operecs-fit] { min-width: 0 !important; max-width: none !important; }
  [data-operecs-pane="one"] { flex: 1 1 100% !important; width: 100% !important; min-width: 0 !important; max-width: none !important; }
  [data-operecs-pane="over"] { width: auto !important; right: 0 !important; max-width: none !important; }
  [data-operecs-pane="away"] { position: absolute !important; top: 0 !important; height: 100% !important; max-height: 100vh !important; overflow: hidden !important; visibility: hidden !important; pointer-events: none !important; }
  [data-operecs-pane="none"] { display: none !important; }
  [data-operecs-head] { padding-inline-start: 52px !important; }
`;
const MARKS = ['data-operecs-fit', 'data-operecs-pane', 'data-operecs-head'];

function onepane({ list, chat, below }) {
  webFrame.insertCSS(CSS, { cssOrigin: 'user' });
  let view = 'list';
  let last = null; // the chat that was open the last time
  let sign = '';
  let told = null;
  let timer = null;

  const l = layer({ css: '.back { position: fixed; width: 36px; height: 36px; padding: 0; justify-content: center; border-radius: 50%; background: none; pointer-events: auto; } .back:hover { background: rgba(128, 128, 128, .22); } .back svg { width: 20px; height: 20px; }' });
  const back = button('', () => { view = 'list'; look(true); }, { draw: 'M9.750 3.750 5.500 8l4.250 4.250', title: 'Back to the chats' });
  back.classList.add('back');
  back.hidden = true;
  l.add(back);

  const tell = (on) => { if (on !== told) ipc.send('side:pane', on); told = on; };
  const clear = () => { for (const m of MARKS) for (const e of document.querySelectorAll(`[${m}]`)) e.removeAttribute(m); };
  const big = (r, share) => r.width >= innerWidth * share && r.height >= innerHeight * 0.4;

  // The column the list is in, and what lies beside it
  function columns(L, C) {
    for (let el = L; el.parentElement && el !== document.body; el = el.parentElement) {
      const a = el.getBoundingClientRect();
      const others = [...el.parentElement.children].filter((x) => x !== el).map((x) => ({ x, r: x.getBoundingClientRect() }));
      const beside = others.filter(({ x, r }) => (C && x.contains(C)) || (big(r, 0.25) && (r.left >= a.right - 4 || r.right <= a.left + 4)));
      if (!beside.length) continue;
      return {
        col: el, beside: beside.sort((p, q) => p.r.left - q.r.left).map((o) => o.x),
        over: others.filter((o) => !beside.includes(o) && big(o.r, 0.15) && Math.abs(o.r.left - a.left) < 8).map((o) => o.x), // (a list of contacts that slides over the chats)
        rail: others.filter((o) => !beside.includes(o) && o.r.width > 0 && o.r.width < 110 && o.r.height > innerHeight * 0.5).map((o) => o.x),
      };
    }
    return null;
  }

  function look(anew = false) {
    const L = document.querySelector(list);
    const C = document.querySelector(chat);
    if (C !== last) { if (C) view = 'chat'; last = C; }
    if (!C) view = 'list';
    const now = [innerWidth, innerHeight, !!L, !!C, view, L && L.isConnected && path(L)].join();
    if (!anew && now === sign) return;
    clear();
    back.hidden = true;
    const narrow = innerWidth < below;
    const found = L && columns(L, C);
    tell(!!found);
    if (found && narrow) {
      for (let e = found.col.parentElement; e; e = e.parentElement) e.setAttribute('data-operecs-fit', '');
      const set = (els, what) => { for (const e of els) e.setAttribute('data-operecs-pane', what); };
      if (view === 'list') {
        const floats = (e) => /absolute|fixed/.test(getComputedStyle(e).position);
        set([found.col, ...found.over.filter((e) => !floats(e))], 'one');
        set(found.over.filter(floats), 'over');
        set(found.beside, 'none');
      } else {
        set([found.col, ...found.over], 'away'); // (still laid out: it keeps its place)
        set(found.rail, 'none');
        set(found.beside, 'none');
        found.beside.at(-1).setAttribute('data-operecs-pane', 'one'); // the chat, or what it opened beside it
        const head = C.querySelector('header');
        if (found.beside.at(-1).contains(C)) {
          if (head) head.setAttribute('data-operecs-head', '');
          const r = head ? head.getBoundingClientRect() : { left: 0, top: 0, right: innerWidth, height: 56 };
          const rtl = head && getComputedStyle(head).direction === 'rtl';
          Object.assign(back.style, { left: `${rtl ? r.right - 46 : r.left + 10}px`, top: `${r.top + r.height / 2 - 18}px`, color: getComputedStyle(head || C).color, scale: rtl ? '-1 1' : '' });
          back.hidden = false;
        }
      }
    }
    sign = [innerWidth, innerHeight, !!L, !!C, view, L && path(L)].join();
  }
  // How many columns there are on the way up from the list: something opened or closed beside it
  const path = (L) => { let s = ''; for (let e = L.parentElement; e && e !== document.documentElement; e = e.parentElement) s += `${[...e.children].filter((x) => x.childElementCount).length}.`; return s; };

  const soon = () => { timer ||= setTimeout(() => { timer = null; look(); }, 80); };
  const eyes = new MutationObserver(soon);
  eyes.observe(document.documentElement, { childList: true, subtree: true });
  const onSize = () => soon();
  // the chat that is open already, chosen in the list again
  const onClick = (e) => {
    const at = e.target instanceof Element && e.target.closest(list) && e.target.closest('[role="row"], [role="listitem"], [role="gridcell"]');
    if (e.isTrusted && at) setTimeout(() => { if (document.querySelector(chat)) { view = 'chat'; look(); } }, 120);
  };
  addEventListener('resize', onSize);
  addEventListener('click', onClick, true);
  look();
  return () => { eyes.disconnect(); clearTimeout(timer); removeEventListener('resize', onSize); removeEventListener('click', onClick, true); clear(); l.close(); };
}

module.exports = { onepane };
