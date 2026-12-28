'use strict';

// Runs inside a page (an isolated world, after Mozilla's Readability): takes the article out as plain
// pieces of text with a few marks, so nothing of a website's own code ever gets into the paper.
// Used by lib/later.js. Blocks: { t: 'p' | 'h2' | 'h3' | 'q' | 'li' | 'tr' | 'pre' | 'img', … }.

/* global Readability */
module.exports = function article() {
  const copy = document.cloneNode(true);
  // what an encyclopedia puts between its words
  for (const e of copy.querySelectorAll('.mw-editsection, sup.reference, .hatnote, .infobox, .navbox, .noprint, .mw-empty-elt')) e.remove();
  let found = new Readability(copy.cloneNode(true)).parse();
  if (!found || (found.length || 0) < 500) { // it found the wrong part: a page that says which is the main one is believed
    const main = copy.querySelector('article, #mw-content-text, main, [role=main]');
    const length = main ? main.textContent.replace(/\s+/g, ' ').length : 0;
    if (length > 1200 && main.querySelectorAll('p').length > 2) found = { ...found, content: main.innerHTML, length };
  }
  const meta = (...names) => { for (const n of names) { const e = document.querySelector(`meta[property="${n}"], meta[name="${n}"]`); if (e && e.content) return e.content.trim(); } return ''; };
  const web = (u) => { try { const x = new URL(u, document.baseURI); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
  const lead = web(meta('og:image:secure_url', 'og:image', 'twitter:image'));
  const base = { title: (found && found.title) || meta('og:title') || document.title, site: meta('og:site_name'), excerpt: meta('og:description', 'description', 'twitter:description'), lead };
  if (!found || !found.content || (found.length || 0) < 500) return { ...base, blocks: [] };

  const live = new Map(); // what the page really shows for each picture, and how large
  for (const i of document.images) {
    if (!i.naturalWidth) continue;
    const info = { src: i.currentSrc || i.src, w: i.naturalWidth, h: i.naturalHeight };
    for (const s of [i.src, i.currentSrc, ...String(i.srcset).split(',').map((x) => web(x.trim().split(/\s/)[0]))]) if (s) live.set(s, info);
  }
  const blocks = [];
  let runs = [];
  let kind = 'p';
  const flush = () => {
    // neighbours that look the same are one
    const out = [];
    for (const [text, flags, href] of runs) {
      const last = out.at(-1);
      if (last && last[1] === flags && last[2] === href) last[0] += text;
      else out.push([text, flags, href]);
    }
    if (kind !== 'pre') {
      out.forEach((r) => (r[0] = r[0].replace(/\s+/g, ' ')));
      if (out[0]) out[0][0] = out[0][0].trimStart();
      if (out.at(-1)) out.at(-1)[0] = out.at(-1)[0].trimEnd();
    }
    const r = out.filter((x) => x[0]).map((x) => (x[2] ? x : x[1] ? x.slice(0, 2) : x.slice(0, 1)));
    if (r.some((x) => /\S/.test(x[0]))) blocks.push({ t: kind, r });
    runs = [];
  };
  const as = (k, fn) => { flush(); const was = kind; kind = k; fn(); flush(); kind = was; };
  const picture = (img, caption) => {
    const src = web(img.getAttribute('src') || img.getAttribute('data-src') || '');
    const real = live.get(src) || { src, w: Number(img.getAttribute('width')) || 0, h: Number(img.getAttribute('height')) || 0 };
    if (!src || (real.w && real.w < 200) || /\.svg(\?|$)/i.test(src)) return;
    flush();
    if (!blocks.some((b) => b.src === real.src)) blocks.push({ t: 'img', src: real.src, w: real.w, h: real.h, alt: (img.alt || '').slice(0, 300), cap: caption.replace(/\s+/g, ' ').trim().slice(0, 400) });
  };
  const walk = (node, flags, href) => {
    for (const n of node.childNodes) {
      if (blocks.length > 1500) return;
      if (n.nodeType === 3) { if (n.data) runs.push([n.data, flags, href]); continue; }
      if (n.nodeType !== 1) continue;
      const tag = n.localName;
      if (/^(script|style|noscript|iframe|object|svg|button|form|input|video|audio)$/.test(tag)) continue;
      if (tag === 'br') runs.push([' ', flags, href]);
      else if (tag === 'img') picture(n, '');
      else if (tag === 'figure') {
        const cap = n.querySelector('figcaption');
        const imgs = [...n.querySelectorAll('img')];
        if (imgs.length) imgs.forEach((i, at) => picture(i, at === imgs.length - 1 && cap ? cap.textContent : ''));
        else as('p', () => walk(n, flags, href));
      } else if (tag === 'h1' || tag === 'h2') as('h2', () => walk(n, '', ''));
      else if (/^h[3-6]$/.test(tag)) as('h3', () => walk(n, '', ''));
      else if (tag === 'blockquote') as('q', () => walk(n, flags, href));
      else if (tag === 'li') as('li', () => walk(n, flags, href));
      else if (tag === 'pre') as('pre', () => runs.push([n.textContent.slice(0, 20000), '', '']));
      else if (tag === 'tr') as('tr', () => { [...n.children].forEach((c, i) => { if (i) runs.push([' \u00b7 ', flags, href]); walk(c, flags, href); }); });
      else if (/^(p|div|section|article|ul|ol|dl|dt|dd|table|tbody|thead|header|footer|main|aside)$/.test(tag)) { if (kind === 'q' || kind === 'li' || kind === 'tr') { flush(); walk(n, flags, href); flush(); } else as('p', () => walk(n, flags, href)); }
      else if (tag === 'b' || tag === 'strong') walk(n, flags.includes('b') ? flags : `${flags}b`, href);
      else if (tag === 'i' || tag === 'em' || tag === 'cite') walk(n, flags.includes('i') ? flags : `${flags}i`, href);
      else if (tag === 'code') walk(n, `${flags}c`, href);
      else if (tag === 'a') walk(n, flags, web(n.getAttribute('href') || '') || href);
      else walk(n, flags, href);
    }
  };
  walk(new DOMParser().parseFromString(found.content, 'text/html').body, '', '');
  flush();
  return { ...base, byline: found.byline || '', lang: found.lang || document.documentElement.lang || '', dir: found.dir === 'rtl' ? 'rtl' : 'ltr', published: found.publishedTime || meta('article:published_time') || '', blocks };
};
