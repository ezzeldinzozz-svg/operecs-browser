'use strict';

// Check This Page: what would trip up people using the page (accessibility), how it looks when its
// link is shared, and what it wrote to the console, in the side panel (lib/side.js, drawn by
// ui/side.js). The checks run inside the page, in a world of their own that the page can't see
// (lib/pagecheck-page.js); nothing leaves this computer except the request for the share picture,
// which the page itself points to.
// Names from main.js are reached through M (lib/context.js).

const fs = require('fs');
const path = require('path');
const { clipboard, nativeImage } = require('electron');
const { displayUrl, isWeb, siteOf } = require('./urls');
const { awake } = require('./tabs');
const M = require('./context');

const WORLD = 1203;
const MAX_MESSAGES = 60;
const CODE = fs.readFileSync(path.join(__dirname, 'pagecheck-page.js'), 'utf8');
const side = () => require('./side');
const results = new WeakMap(); // the page's webContents → { url, checking, issues, share, at }

const inPage = (wc, code) => wc.executeJavaScriptInIsolatedWorld(WORLD, [{ code }]);

// ---------------------------------------------------------------- the console

// Every tab keeps its latest errors and warnings, so they're there when the panel opens.
function watch(tab) {
  const { wc } = tab;
  const messages = [];
  tab.messages = messages;
  wc.on('did-navigate', () => {
    messages.length = 0;
    changed(tab);
  });
  wc.on('console-message', (e) => {
    const level = e.level;
    if (level !== 'error' && level !== 'warning') return;
    const text = String(e.message || '').replace(/%c/g, '').slice(0, 600);
    const source = String(e.sourceId || '');
    const same = messages.find((m) => m.level === level && m.text === text && m.source === source && m.line === e.lineNumber);
    if (same) same.count++;
    else {
      messages.push({ level, text, source, line: e.lineNumber || 0, count: 1 });
      if (messages.length > MAX_MESSAGES) messages.shift();
    }
    changed(tab);
  });
}

let telling = null;
function changed(tab) {
  if (!M.liveWindow(tab.w) || tab.w.side !== 'check' || tab.id !== tab.w.activeId) return;
  clearTimeout(telling); // a page can write a lot at once
  telling = setTimeout(() => side().sendAll(), 120);
}

// ---------------------------------------------------------------- the checks

async function check(w) {
  const tab = M.activeTab(w);
  if (!awake(tab)) return;
  const { wc } = tab;
  const url = wc.getURL();
  if (!isWeb(url)) return void side().send(w);
  const result = { url, checking: true, issues: (results.get(wc) || {}).url === url ? results.get(wc).issues : null, share: null };
  results.set(wc, result);
  side().send(w);
  try {
    const found = await inPage(wc, CODE);
    if (results.get(wc) !== result) return; // checked again meanwhile
    Object.assign(result, { checking: false, issues: found.issues, share: found.share, at: Date.now() });
    side().send(w);
    if (found.share.image) await picture(wc, result);
  } catch (err) {
    Object.assign(result, { checking: false, error: 'This page can’t be checked.' });
    console.warn('Page check:', err.message);
  }
  if (M.liveWindow(w)) side().send(w);
}

// The picture shown when the link is shared, fetched the way the page itself would.
async function picture(wc, result) {
  const { share } = result;
  const give = (note) => share.notes.push({ level: 'problem', text: note });
  if (!isWeb(share.image)) return give('The picture’s address isn’t a complete web address (https://…).');
  let res;
  try {
    res = await wc.session.fetch(share.image, { credentials: 'omit', signal: AbortSignal.timeout(15000) });
  } catch {
    return give('The picture couldn’t be loaded.');
  }
  const type = (res.headers.get('content-type') || '').split(';')[0].trim();
  if (!res.ok) return give(`The picture couldn’t be loaded (${res.status}).`);
  const data = Buffer.from(await res.arrayBuffer());
  if (!type.startsWith('image/') || data.length > 12e6) return give(type.startsWith('image/') ? 'The picture is larger than 12 MB; most apps will skip it.' : 'The picture’s address isn’t a picture.');
  const img = nativeImage.createFromBuffer(data);
  if (img.isEmpty()) share.picture = data.length < 1.5e6 ? `data:${type};base64,${data.toString('base64')}` : ''; // (WebP, SVG: only drawn)
  else {
    const { width, height } = img.getSize();
    share.size = `${width} × ${height}`;
    if (width < 600 || height < 315) share.notes.push({ level: 'warning', text: `The picture is ${width} × ${height}. Below 600 × 315 it’s shown small, or not at all; 1200 × 630 is best.` });
    share.picture = `data:image/jpeg;base64,${(width > 760 ? img.resize({ width: 760, quality: 'better' }) : img).toJPEG(82).toString('base64')}`;
  }
}

// Shows one of the elements an issue is about.
function reveal(w, issue, index) {
  const tab = M.activeTab(w);
  if (!tab || tab.wc.isDestroyed() || !Number.isInteger(issue) || !Number.isInteger(index)) return;
  inPage(tab.wc, `typeof operecsReveal === 'function' && operecsReveal(${issue}, ${index})`).catch(() => {});
}

function toggle(w) {
  if (!w) return;
  if (w.side === 'check') side().close(w);
  else side().open(w, 'check');
}
function closed(w) {
  w.checkedTab = null;
  const tab = M.activeTab(w);
  if (tab && !tab.wc.isDestroyed()) inPage(tab.wc, `typeof operecsReveal === 'function' && operecsReveal(-1)`).catch(() => {});
}

// Another tab came to the front, or its page finished loading: check that one.
function follow(w) {
  const tab = w.side === 'check' ? M.activeTab(w) : null;
  if (!tab || tab.wc.isDestroyed()) return;
  const key = `${tab.wc.id} ${tab.wc.getURL()}`;
  if (w.checkedTab === key || tab.wc.isLoadingMainFrame()) return;
  w.checkedTab = key;
  setImmediate(() => check(w));
}
function loaded(tab) {
  if (!M.liveWindow(tab.w) || tab.w.side !== 'check' || tab.id !== tab.w.activeId) return;
  tab.w.checkedTab = null;
  follow(tab.w);
}

function state(w) {
  const tab = M.activeTab(w);
  if (!tab || tab.wc.isDestroyed()) return null;
  const url = tab.wc.getURL();
  const r = results.get(tab.wc);
  const mine = r && r.url === url ? r : null;
  return {
    web: isWeb(url),
    site: siteOf(url) || displayUrl(url),
    checking: !mine || mine.checking,
    error: (mine && mine.error) || '',
    issues: (mine && mine.issues) || [],
    share: (mine && mine.share) || null,
    messages: tab.messages || [],
  };
}

// The whole result as text, to hand to whoever fixes it.
function report(w) {
  const s = state(w);
  if (!s || !s.web) return '';
  const tab = M.activeTab(w);
  const lines = [`# Page check: ${tab.wc.getTitle() || s.site}`, tab.wc.getURL(), '', '## Accessibility'];
  if (!s.issues.length) lines.push('No problems found by the automatic checks.');
  for (const i of s.issues) {
    lines.push('', `### ${i.title} (${i.level}, ${i.count})`, i.help);
    for (const item of i.items) lines.push(`- \`${item.where}\`${item.note ? `: ${item.note}` : ''}`);
  }
  if (s.share) {
    lines.push('', '## When shared', `- Title: ${s.share.title || '(none)'}`, `- Description: ${s.share.description || '(none)'}`, `- Picture: ${s.share.image || '(none)'}${s.share.size ? ` (${s.share.size})` : ''}`);
    for (const n of s.share.notes) lines.push(`- ${n.level}: ${n.text}`);
  }
  lines.push('', '## Console');
  if (!s.messages.length) lines.push('No errors or warnings.');
  for (const m of s.messages) lines.push(`- ${m.level}${m.count > 1 ? ` ×${m.count}` : ''}: ${m.text}${m.source ? ` (${m.source}:${m.line})` : ''}`);
  return lines.join('\n');
}
const copy = (w) => {
  const text = report(w);
  if (text) clipboard.writeText(text);
  return !!text;
};

module.exports = { check, closed, copy, follow, loaded, report, reveal, state, toggle, watch };
