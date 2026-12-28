'use strict';

// Live pieces on the new tab page (lib/pieces.js): each is there at once as it last looked, then
// becomes current; a violet block says it is live. Drag to put them in another order.

(() => {
  const box = document.getElementById('pieces');
  const cards = new Map(); // id -> { card, img, when, at }
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const [WIDE, TALL] = [560, 160]; // a row of equal height, as wide as each piece is
  let first = true;

  const make = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text || '' });
  const drawing = (...paths) => {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', '0 0 16 16');
    for (const d of paths) { const p = document.createElementNS('http://www.w3.org/2000/svg', 'path'); p.setAttribute('d', d); svg.append(p); }
    return svg;
  };
  const action = (label, paths, fn) => {
    const b = make('button');
    b.title = label;
    b.setAttribute('aria-label', label);
    b.append(drawing(...paths));
    b.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); fn(b); });
    return b;
  };

  function ago(at) {
    const m = Math.round((Date.now() - at) / 60000);
    if (m < 1) return 'just now';
    if (m < 60) return `${m} min ago`;
    if (m < 1440) return `${Math.round(m / 60)} h ago`;
    return new Date(at).toLocaleDateString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  }
  const sized = (c, w, h) => {
    const k = Math.min(1, WIDE / w, TALL / h);
    c.view.style.width = `${Math.round(w * k)}px`;
    c.view.style.aspectRatio = `${w} / ${h}`;
  };
  const say = (c) => {
    c.card.classList.toggle('live', !!c.live);
    c.when.textContent = c.floating ? 'floating' : c.lost ? 'the page has changed' : c.live ? 'live' : c.at ? ago(c.at) : '';
  };

  function build(p) {
    const card = make('figure', 'piece');
    card.draggable = true;
    const link = make('a', 'piece-view');
    link.href = p.url;
    link.title = p.title || p.url;
    link.draggable = false;
    const name = make('figcaption');
    if (/^data:image\//.test(p.icon || '')) { const i = make('img'); i.src = p.icon; i.alt = ''; name.append(i); }
    const when = make('small');
    name.append(make('span', '', p.name || p.title), make('i'), when);
    const acts = make('div', 'piece-acts');
    acts.append(
      action('Float over every app', ['M13.500 8.250V4a1.250 1.250 0 0 0-1.250-1.250h-8.500A1.250 1.250 0 0 0 2.500 4v6a1.250 1.250 0 0 0 1.250 1.250H6', 'M8.750 9.250h4.750v4H8.750z'], () => browserAPI[c.floating ? 'unfloatPiece' : 'floatPiece'](p.id)),
      action('Remove', ['M4.250 4.250l7.500 7.500M11.750 4.250l-7.500 7.500'], () => remove(p.id)),
    );
    card.append(link, acts, name);
    const c = { card, view: link, when, at: 0, live: false, floating: false, lost: false };
    card.addEventListener('dragstart', (e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', p.url); dragging = p.id; requestAnimationFrame(() => card.classList.add('held')); });
    card.addEventListener('dragend', () => { card.classList.remove('held'); dragging = null; const after = card.nextElementSibling; browserAPI.movePiece(p.id, after ? after.dataset.id : ''); });
    card.dataset.id = p.id;
    cards.set(p.id, c);
    return c;
  }

  // The new picture appears through the old one
  function picture(c, image, at) {
    c.at = at;
    if (!image || c.image === image) return;
    c.image = image;
    const img = make('img');
    img.alt = '';
    img.src = image;
    img.decode().then(() => {
      c.view.append(img);
      const old = [...c.view.children].filter((x) => x !== img);
      if (!old.length || calm.matches) return old.forEach((x) => x.remove());
      img.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, easing: 'ease-out' }).finished.then(() => old.forEach((x) => x.remove()), () => {});
    }, () => {});
  }

  // Cards glide to their new places
  function gliding(change) {
    const was = new Map([...box.children].map((x) => [x, x.getBoundingClientRect()]));
    change();
    if (calm.matches) return;
    for (const x of box.children) {
      const [a, b] = [was.get(x), x.getBoundingClientRect()];
      if (!a) { if (!first) x.animate([{ opacity: 0, transform: 'translateY(-26px) scale(.9)' }, { opacity: 1, transform: 'none' }], { duration: 520, easing: 'cubic-bezier(.2,1.25,.3,1)' }); continue; }
      if (Math.abs(a.x - b.x) + Math.abs(a.y - b.y) > 1) x.animate([{ transform: `translate(${a.x - b.x}px, ${a.y - b.y}px)` }, { transform: 'none' }], { duration: 340, easing: 'cubic-bezier(.2,.9,.25,1)' });
    }
  }

  async function load() {
    const list = await browserAPI.pieces();
    gliding(() => {
      for (const [id, c] of cards) if (!list.some((p) => p.id === id)) { c.card.remove(); cards.delete(id); }
      list.forEach((p, i) => {
        const c = cards.get(p.id) || build(p);
        if (box.children[i] !== c.card) box.insertBefore(c.card, box.children[i] || null);
        Object.assign(c, { live: p.live, floating: p.floating, lost: p.lost });
        c.card.classList.toggle('floating', p.floating);
        sized(c, p.w, p.h);
        picture(c, p.image, p.at);
        say(c);
      });
      box.hidden = !list.length;
    });
    first = false;
    return list.length;
  }

  let toast = null;
  async function remove(id) {
    await browserAPI.removePiece(id);
    if (toast) toast.remove();
    toast = make('div', 'piece-undo', 'Removed');
    toast.setAttribute('role', 'status');
    const b = make('button', '', 'Undo');
    b.addEventListener('click', () => { browserAPI.undoPiece(); toast.remove(); });
    toast.append(b);
    document.body.append(toast);
    const mine = toast;
    setTimeout(() => mine.remove(), 8000);
  }

  let dragging = null;
  box.addEventListener('dragover', (e) => {
    const held = dragging && cards.get(dragging);
    if (!held) return;
    e.preventDefault();
    const over = e.target.closest('.piece');
    if (!over || over === held.card || over.getAnimations().length) return;
    const r = over.getBoundingClientRect();
    gliding(() => box.insertBefore(held.card, e.clientX > r.x + r.width / 2 ? over.nextElementSibling : over));
  });
  box.addEventListener('drop', (e) => dragging && e.preventDefault());

  browserAPI.onPieces(load);
  browserAPI.onPiecePicture((p) => {
    const c = cards.get(p.id);
    if (!c) return;
    sized(c, p.w, p.h);
    picture(c, p.image, p.at);
    Object.assign(c, { live: true, lost: false });
    say(c);
  });
  browserAPI.onPieceRest((id) => { const c = cards.get(id); if (c) { c.live = false; say(c); } });
  const watch = async () => { if (!document.hidden) await load(); browserAPI.watchPieces(!document.hidden); };
  document.addEventListener('visibilitychange', watch);
  setInterval(() => cards.forEach(say), 30000);
  watch();
})();
