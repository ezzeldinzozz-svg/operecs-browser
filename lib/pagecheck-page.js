// The checks themselves (lib/pagecheck.js runs this inside the page, in an isolated world; its
// value is what the panel shows). Only what a script can be sure about, in plain words: each
// issue says who it affects and what to do.
(() => {
  const MAX_ITEMS = 25;
  const found = []; // the elements of each issue, for operecsReveal()
  const issues = [];

  const style = (el) => getComputedStyle(el);
  const visible = (el) => {
    if (!el.isConnected || el.closest('[hidden], [inert]')) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && el.checkVisibility({ visibilityProperty: true, contentVisibilityAuto: true });
  };
  const hidden = (el) => !!el.closest('[aria-hidden="true"]');
  const words = (s) => String(s || '').replace(/\s+/g, ' ').trim();

  // A short way to find the element in the code: its tag with an id or class, inside its nearest named parent.
  const one = (el) => {
    const tag = el.tagName.toLowerCase();
    if (el.id) return `${tag}#${el.id}`;
    const cls = [...el.classList].filter((c) => c.length < 30).slice(0, 2);
    return tag + cls.map((c) => `.${c}`).join('');
  };
  const where = (el) => {
    const parent = el.id ? null : el.parentElement && el.parentElement.closest('[id], main, nav, header, footer, form, section, article');
    return (parent && parent !== document.body ? `${one(parent)} ${one(el)}` : one(el)).slice(0, 120);
  };

  // What a screen reader calls it (enough of the real rules for the common cases).
  function nameOf(el, seen = new Set()) {
    if (!el || seen.has(el)) return '';
    seen.add(el);
    const by = words(el.getAttribute('aria-labelledby'));
    if (by) {
      const text = words(by.split(' ').map((id) => { const x = document.getElementById(id); return x ? x.innerText || x.textContent : ''; }).join(' '));
      if (text) return text;
    }
    const label = words(el.getAttribute('aria-label'));
    if (label) return label;
    if (el.labels && el.labels.length) {
      const text = words([...el.labels].map((l) => l.innerText || l.textContent).join(' '));
      if (text) return text;
    }
    if (/^(IMG|AREA)$/.test(el.tagName) || (el.tagName === 'INPUT' && el.type === 'image')) return words(el.getAttribute('alt')) || words(el.title);
    if (el.tagName === 'INPUT' && /^(submit|reset|button)$/.test(el.type)) return words(el.value) || (el.type === 'button' ? '' : el.type);
    let text = words(el.innerText) || words(el.textContent);
    if (!text) {
      for (const inner of el.querySelectorAll('img, svg, [aria-label], [title]')) {
        if (inner.getAttribute('aria-hidden') === 'true') continue;
        text = inner.tagName.toLowerCase() === 'svg' ? words(inner.getAttribute('aria-label')) || words(inner.querySelector('title')?.textContent) : words(inner.getAttribute('aria-label')) || words(inner.getAttribute('alt')) || words(inner.title);
        if (text) break;
      }
    }
    return text || words(el.title);
  }

  function add(level, title, help, list) {
    if (!list.length) return;
    const items = list.map((x) => (x.el ? x : { el: x }));
    found.push(items.slice(0, MAX_ITEMS).map((x) => x.el));
    issues.push({ level, title, help, count: items.length, items: items.slice(0, MAX_ITEMS).map(({ el, note = '' }) => ({ where: where(el), note })) });
  }
  const whole = (level, title, help) => {
    found.push([]);
    issues.push({ level, title, help, count: 1, items: [] });
  };
  const all = (selector) => [...document.querySelectorAll(selector)];

  // ---- the page

  if (!words(document.title)) whole('problem', 'The page has no title', 'The title is the first thing a screen reader says, and what the tab, bookmarks and search results show.');
  if (!words(document.documentElement.lang)) whole('problem', 'The page doesn’t say its language', 'Without <html lang="en"> a screen reader may read it with the wrong pronunciation, and browsers can’t offer to translate it.');
  const viewport = document.querySelector('meta[name=viewport]');
  if (viewport && /user-scalable\s*=\s*(no|0)|maximum-scale\s*=\s*(0|1)(\.\d+)?\s*(,|$)/i.test(viewport.content)) whole('problem', 'Zooming is switched off', 'People who need larger text can’t pinch to zoom on a phone. Remove user-scalable=no and maximum-scale from the viewport tag.');

  // ---- pictures, buttons, links, fields

  add('problem', 'Pictures without a description', 'A screen reader can only say “image”. Add alt="…" with what the picture shows, or alt="" when it’s decoration.',
    all('img:not([alt]), area[href]:not([alt]), input[type=image]:not([alt])').filter((el) => visible(el) && !hidden(el) && !/^(presentation|none)$/.test(el.getAttribute('role')) && !nameOf(el))
      .map((el) => ({ el, note: words((el.currentSrc || el.src || '').split(/[?#]/)[0].split('/').pop()).slice(0, 60) })));
  add('problem', 'Buttons without a name', 'A screen reader says only “button”. Put text in it, or aria-label="…" on a button that is just an icon.',
    all('button, [role=button], input[type=button], summary').filter((el) => visible(el) && !hidden(el) && !nameOf(el)));
  add('problem', 'Links without a name', 'A screen reader reads out the address instead. Put text in the link, or a description on the picture inside it.',
    all('a[href], [role=link]').filter((el) => visible(el) && !hidden(el) && !nameOf(el)).map((el) => ({ el, note: words(el.getAttribute('href')).slice(0, 80) })));
  const fields = all('input:not([type=hidden], [type=submit], [type=button], [type=reset], [type=image]), select, textarea').filter((el) => visible(el) && !hidden(el) && !nameOf(el));
  add('problem', 'Fields without a label', 'Nobody using a screen reader can tell what to fill in. Add a <label for="…">, or aria-label="…".', fields.filter((el) => !words(el.placeholder)).map((el) => ({ el, note: el.type || '' })));
  add('warning', 'Fields named only by their placeholder', 'The hint disappears as soon as someone types. Add a label that stays, or at least aria-label="…".', fields.filter((el) => words(el.placeholder)).map((el) => ({ el, note: `“${words(el.placeholder).slice(0, 50)}”` })));

  // ---- contrast

  const canvas = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  canvas.canvas.width = canvas.canvas.height = 1;
  const colors = new Map();
  const rgba = (css) => {
    if (!colors.has(css)) {
      canvas.clearRect(0, 0, 1, 1);
      canvas.fillStyle = css;
      canvas.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = canvas.getImageData(0, 0, 1, 1).data;
      colors.set(css, [r, g, b, a / 255]);
    }
    return colors.get(css);
  };
  const over = (top, under) => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1);
  const light = ([r, g, b]) => {
    const [x, y, z] = [r, g, b].map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
    return 0.2126 * x + 0.7152 * y + 0.0722 * z;
  };
  const ratio = (a, b) => {
    const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
    return (hi + 0.05) / (lo + 0.05);
  };
  // The color behind an element, or null when a picture, gradient or see-through layer makes it a guess.
  const behind = (el) => {
    const layers = [];
    for (let e = el; e; e = e.parentElement) {
      const s = style(e);
      if (s.backgroundImage !== 'none' || s.backdropFilter !== 'none' || s.mixBlendMode !== 'normal' || Number(s.opacity) < 1 || s.filter !== 'none') return null;
      const c = rgba(s.backgroundColor);
      if (c[3] > 0) layers.push(c);
      if (c[3] === 1) return layers.reverse().reduce((under, top) => over(top, under));
      if (/^(fixed|absolute|sticky)$/.test(s.position)) return null; // what it floats over isn't its parent
    }
    const base = style(document.documentElement).colorScheme.includes('dark') && matchMedia('(prefers-color-scheme: dark)').matches ? [18, 18, 18, 1] : [255, 255, 255, 1];
    return layers.reverse().reduce((under, top) => over(top, under), base);
  };
  const faint = new Map();
  const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT);
  const until = performance.now() + 1500; // (a very long page: what was checked by then)
  while (walker.nextNode() && performance.now() < until && faint.size < 400) {
    const el = walker.currentNode.parentElement;
    if (!el || faint.has(el) || !/[\p{L}\p{N}]/u.test(walker.currentNode.data) || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|OPTION)$/.test(el.tagName) || el.closest('svg, :disabled, [aria-disabled=true]')) continue;
    if (!visible(el) || hidden(el)) continue;
    const s = style(el);
    if (s.webkitTextFillColor !== s.color || s.backgroundClip === 'text' || s.textShadow !== 'none') continue;
    const back = behind(el);
    const text = rgba(s.color);
    if (!back || !text[3]) continue;
    const size = parseFloat(s.fontSize);
    const large = size >= 24 || (size >= 18.66 && Number(s.fontWeight) >= 700);
    const r = ratio(over(text, back), back);
    if (r < (large ? 3 : 4.5) - 0.05) faint.set(el, { el, r, need: large ? 3 : 4.5 });
  }
  add('warning', 'Text that’s hard to read', 'It’s too close in color to what’s behind it, for people with low vision and for everyone in sunlight. Make it darker or lighter: 4.5 to 1 for normal text, 3 to 1 for large.',
    [...faint.values()].sort((a, b) => a.r / a.need - b.r / b.need).map(({ el, r, need }) => ({ el, note: `${r.toFixed(1)} to 1, needs ${need} · “${words(el.innerText).slice(0, 40)}”` })));

  // ---- structure and keyboard

  const headings = all('h1, h2, h3, h4, h5, h6, [role=heading]').filter((el) => visible(el) && !hidden(el));
  const depth = (el) => Number(el.getAttribute('aria-level')) || Number(el.tagName[1]) || 2;
  if (!headings.length) whole('warning', 'The page has no headings', 'Many people move through a page by its headings. Mark the titles of its parts with <h1>, <h2>…');
  else {
    if (!headings.some((h) => depth(h) === 1)) whole('warning', 'The page has no main heading', 'One <h1> should say what the page is about.');
    add('tip', 'Headings that skip a level', 'Going from an <h2> straight to an <h4> sounds like something is missing. Pick the level by its place, and the size with CSS.',
      headings.filter((h, i) => i && depth(h) > depth(headings[i - 1]) + 1).map((el) => ({ el, note: `level ${depth(el)} after ${depth(headings[headings.indexOf(el) - 1])} · “${words(el.innerText).slice(0, 40)}”` })));
  }
  if (!document.querySelector('main, [role=main]')) whole('tip', 'The main part isn’t marked', 'Put the page’s own content in <main>, so people can jump past the menus to it.');
  add('warning', 'Things to click that the keyboard can’t reach', 'They react to a click but can’t be reached with Tab. Use a <button> or a link.',
    all('div[onclick], span[onclick], li[onclick], td[onclick], img[onclick]').filter((el) => visible(el) && !hidden(el) && el.tabIndex < 0 && !el.querySelector('a[href], button, input') && !el.closest('a[href], button, label')));
  add('warning', 'Hidden from screen readers, but still reachable', 'Tab lands on it while a screen reader says nothing. Take aria-hidden off, or make it unfocusable too.',
    all('[aria-hidden=true] :is(a[href], button, input, select, textarea, [tabindex]), :is(a[href], button, input, select, textarea)[aria-hidden=true]').filter((el) => el.tabIndex >= 0 && !el.disabled && visible(el)));
  add('tip', 'Its own Tab order', 'A tabindex above 0 makes Tab jump around the page. Put things in the right order in the code instead.', all('[tabindex]').filter((el) => el.tabIndex > 0).map((el) => ({ el, note: `tabindex ${el.tabIndex}` })));
  add('warning', 'Embedded pages without a name', 'A screen reader can’t say what’s in them. Add title="…" to the <iframe>.', all('iframe').filter((el) => visible(el) && !hidden(el) && !nameOf(el)).map((el) => { let note = ''; try { note = new URL(el.src).host; } catch {} return { el, note }; }));
  const ids = new Map();
  for (const el of all('[id]')) ids.set(el.id, [...(ids.get(el.id) || []), el]);
  const used = new Set(all('[for], [aria-labelledby], [aria-describedby], [aria-controls]').flatMap((el) => ['for', 'aria-labelledby', 'aria-describedby', 'aria-controls'].flatMap((a) => words(el.getAttribute(a)).split(' '))));
  add('warning', 'The same id used twice', 'A label or description points at this id, and only the first one gets it.', [...ids].filter(([id, els]) => id && els.length > 1 && used.has(id)).map(([, els]) => ({ el: els[1] })));

  const order = { problem: 0, warning: 1, tip: 2 };
  const sorted = issues.map((issue, i) => ({ issue, els: found[i] })).sort((a, b) => order[a.issue.level] - order[b.issue.level]);
  const elements = sorted.map((x) => x.els);

  // ---- when it's shared

  const meta = (...names) => {
    for (const n of names) {
      const el = document.querySelector(`meta[property="${n}"], meta[name="${n}"]`);
      if (el && words(el.content)) return words(el.content);
    }
    return '';
  };
  const share = {
    title: meta('og:title', 'twitter:title') || words(document.title),
    description: meta('og:description', 'twitter:description', 'description'),
    site: meta('og:site_name') || location.hostname.replace(/^www\./, ''),
    image: meta('og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src'),
    large: meta('twitter:card') !== 'summary',
    notes: [],
  };
  const note = (level, text) => share.notes.push({ level, text });
  if (!share.image) note('problem', 'No picture: apps show a bare link, or pick one themselves. Add og:image.');
  if (!meta('og:title', 'twitter:title')) note('warning', 'No og:title, so the page’s own title is used.');
  else if (share.title.length > 70) note('tip', `The title is ${share.title.length} characters; most apps cut it at about 60.`);
  if (!share.description) note('warning', 'No description. Add og:description, and a description for search results.');
  else if (share.description.length > 200) note('tip', `The description is ${share.description.length} characters; most apps cut it at about 160.`);
  if (share.image && !meta('twitter:card')) note('tip', 'No twitter:card, so X shows the picture small. Use summary_large_image.');
  if (share.image && !meta('og:image:alt', 'twitter:image:alt')) note('tip', 'The picture has no description (og:image:alt) for people who can’t see it.');
  const canonical = document.querySelector('link[rel=canonical]');
  if (!canonical) note('tip', 'No canonical address, so copies of the page (with ?utm_… and the like) can count as different pages.');
  if (/noindex/i.test(meta('robots', 'googlebot'))) note('warning', 'Search engines are told not to list this page (robots: noindex).');
  try {
    if (share.image) share.image = new URL(share.image, location.href).href === share.image ? share.image : (note('warning', 'The picture’s address is relative; many apps need the whole address (https://…).'), new URL(share.image, location.href).href);
  } catch {}

  // ---- showing an element: a ring around it for a moment, in a layer the page's styles can't touch

  globalThis.operecsReveal = (issue, index) => {
    globalThis.operecsRing?.remove();
    const el = elements[issue]?.[index];
    if (!el || !el.isConnected) return;
    el.scrollIntoView({ block: 'center', inline: 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
    const host = document.createElement('operecs-ring');
    host.style.cssText = 'all: initial; position: fixed; inset: 0; z-index: 2147483647; pointer-events: none;';
    const ring = document.createElement('div');
    ring.style.cssText = 'position: absolute; border-radius: 8px; box-shadow: 0 0 0 2px #9b6cff, 0 0 0 5px rgba(155, 108, 255, 0.28), 0 0 0 200vmax rgba(8, 7, 11, 0.45); transition: opacity 0.25s;';
    host.attachShadow({ mode: 'closed' }).append(ring);
    (document.querySelector('dialog:modal') || document.documentElement).append(host);
    globalThis.operecsRing = host;
    const ends = performance.now() + 2600;
    const follow = () => {
      if (!host.isConnected) return;
      const r = el.getBoundingClientRect();
      Object.assign(ring.style, { left: `${r.left - 4}px`, top: `${r.top - 4}px`, width: `${r.width + 8}px`, height: `${r.height + 8}px` });
      if (performance.now() > ends - 250) ring.style.opacity = '0';
      if (performance.now() > ends) return host.remove();
      requestAnimationFrame(follow);
    };
    follow();
  };

  return { issues: sorted.map((x) => x.issue), share };
})();
