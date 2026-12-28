'use strict';

// Video tools: the strip of film along the bottom of a page (page-tools/video.js) and what it needs from
// here: a file for a saved frame, the pictures YouTube keeps ready of a video, the parts others marked as
// advertising (SponsorBlock, only when its owner turned that on), and the moments kept with a note. Those
// are kept with the highlights (lib/marks.js), so Notes has both.

const crypto = require('crypto');
const fs = require('fs');
const { clipboard, ClipboardItem, ipcMain, nativeImage, net, shell } = require('electron');
const { uniqueDownloadPath } = require('./downloads');
const marks = require('./marks');
const pagetools = require('./pagetools');
const settings = require('./settings');
const { untraced } = require('./tabs');
const { isWeb } = require('./urls');
const M = require('./context');

const videoId = (url) => { // on YouTube
  try {
    const u = new URL(url);
    if (!/(^|\.)youtube(-nocookie)?\.com$/.test(u.hostname)) return '';
    const id = u.searchParams.get('v') || (/^\/(?:shorts|embed|live)\/([\w-]{11})/.exec(u.pathname) || [])[1] || '';
    return /^[\w-]{11}$/.test(id) ? id : '';
  } catch {
    return '';
  }
};

// The page's largest video, one that plays before others, may be in a frame of it
const RATE = `(() => { let best = 0; for (const v of document.querySelectorAll('video')) { const r = v.getBoundingClientRect(); const s = r.width * r.height; if (v.readyState >= 1 && s > 5000) best = Math.max(best, s + (v.paused ? 0 : 1e8)); } return best; })()`;
async function frameOf(tab) {
  let [top, most] = [tab.wc.mainFrame, 0];
  await Promise.all(tab.wc.mainFrame.framesInSubtree.map(async (f) => {
    const n = await Promise.race([f.executeJavaScript(RATE).catch(() => 0), new Promise((r) => setTimeout(r, 700, 0))]);
    if (n > most) [top, most] = [f, n];
  }));
  return top;
}
async function start(w, tab = M.activeTab(w)) {
  if (!tab || tab.pending || !isWeb(tab.wc.getURL())) return;
  if (tab !== M.activeTab(tab.w)) M.selectTab(tab.w, tab.id);
  tab.wc.focus();
  const old = tab.videoFrame; // the same shortcut again closes it, wherever it is
  tab.videoFrame = null;
  const frame = old && !old.isDestroyed() ? old : await frameOf(tab);
  tab.videoFrame = frame;
  const hear = Object.fromEntries(Object.entries(ASKS).map(([channel, fn]) => [channel, (f, ...args) => fn(tab, f, ...args)]));
  await pagetools.startIn(tab.wc, frame, 'video', {}, hear).catch(() => {});
}

// ---------------------------------------------------------------- a frame, saved

const last = new WeakMap(); // tab -> { file, png }
const clock = (t) => `${t >= 3600 ? `${Math.floor(t / 3600)}.` : ''}${String(Math.floor(t / 60) % 60).padStart(2, '0')}.${String(Math.floor(t % 60)).padStart(2, '0')}`;
async function save(tab, bytes, t) {
  if (!(bytes instanceof Uint8Array) || bytes.length > 80e6) return null;
  const png = Buffer.from(bytes);
  const { width, height } = nativeImage.createFromBuffer(png).getSize();
  if (!width) return null;
  const title = tab.wc.getTitle().replace(/[/\\:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80).replace(/^\.+/, '') || 'Video';
  const file = uniqueDownloadPath(`${title} ${clock(Number(t) || 0)}.png`);
  await fs.promises.writeFile(file, png);
  last.set(tab, { file, png });
  return { width, height };
}
async function grab(tab, r, width) { // the page's own picture of it
  if (![r && r.x, r && r.y, r && r.width, r && r.height].every(Number.isFinite)) return null;
  const k = tab.wc.getZoomFactor();
  const b = tab.view.getBounds();
  const [x, y] = [Math.max(0, Math.round(r.x * k)), Math.max(0, Math.round(r.y * k))];
  const area = { x, y, width: Math.min(b.width - x, Math.round(r.width * k)), height: Math.min(b.height - y, Math.round(r.height * k)) };
  if (area.width < 8 || area.height < 8) return null;
  const image = await tab.wc.capturePage(area).catch(() => null);
  if (!image || image.isEmpty()) return null;
  return width ? image.resize({ width: Math.min(960, Number(width) || 480) }).toJPEG(80) : image.toPNG();
}

// ---------------------------------------------------------------- YouTube: pictures along the video

// What the player shows when its own bar is pointed at: sheets of small pictures, some seconds apart
const BOARD = `(() => { try { const p = document.querySelector('#movie_player'); const r = p && p.getPlayerResponse ? p.getPlayerResponse() : window.ytInitialPlayerResponse; return { id: r.videoDetails.videoId, seconds: Number(r.videoDetails.lengthSeconds), spec: r.storyboards.playerStoryboardSpecRenderer.spec }; } catch { return null; } })()`;
function boardFrom({ seconds, spec }) {
  const [base, ...levels] = String(spec).split('|');
  if (!/^https:\/\/i\d?\.ytimg\.com\//.test(base) || !(seconds > 0)) return null;
  const all = levels.map((l, n) => { const [w, h, count, cols, rows, every, name, sigh] = l.split('#'); return { n, w: +w, h: +h, count: +count, cols: +cols, rows: +rows, every: +every / 1000 || seconds / +count, name, sigh }; }).filter((l) => l.w > 0 && l.count > 1 && l.cols > 0 && l.rows > 0);
  const b = all.find((l) => l.w >= 160) || all.at(-1);
  if (!b) return null;
  const sheets = Array.from({ length: Math.min(200, Math.ceil(b.count / (b.cols * b.rows))) }, (_, i) => `${base.replace('$L', b.n).replace('$N', b.name.replace('$M', i))}&sigh=${b.sigh}`);
  return { w: b.w, h: b.h, cols: b.cols, rows: b.rows, count: b.count, every: b.every, sheets };
}

// ---------------------------------------------------------------- parts marked as advertising

// SponsorBlock is asked with the first four characters of the video's hash, which thousands of videos
// share, and answers for all of them: which one is watched stays here. No cookies go along.
const known = new Map(); // video id -> { at, parts }
async function partsOf(id) {
  const had = known.get(id);
  if (had && Date.now() - had.at < 3600000) return had.parts;
  const hash = crypto.createHash('sha256').update(id).digest('hex').slice(0, 4);
  try {
    const r = await net.fetch(`https://sponsor.ajay.app/api/skipSegments/${hash}?category=sponsor`, { credentials: 'omit', signal: AbortSignal.timeout(8000) });
    if (!r.ok && r.status !== 404) return [];
    const list = r.ok ? await r.json() : [];
    const parts = joined((Array.isArray(list) ? list : []).filter((x) => x && x.videoID === id).flatMap((x) => x.segments || []).filter((s) => s.actionType === 'skip' && Array.isArray(s.segment)).map((s) => s.segment.map(Number)));
    known.set(id, { at: Date.now(), parts });
    if (known.size > 300) known.delete(known.keys().next().value);
    return parts;
  } catch {
    return [];
  }
}
function joined(parts) { // sorted, and ones that touch made one
  const out = [];
  for (const [a, b] of parts.filter(([a, b]) => a >= 0 && b - a > 1).sort((x, y) => x[0] - y[0])) {
    if (out.length && a <= out.at(-1)[1] + 0.5) out.at(-1)[1] = Math.max(out.at(-1)[1], b);
    else out.push([a, b]);
  }
  return out;
}
const skipping = (tab) => M.store.data.settings.skipSponsors === true && !untraced(tab);
async function follow(tab) { // a page has opened, or became another without loading
  const id = videoId(tab.wc.getURL());
  if (!tab.skips && !(id && skipping(tab))) return;
  const parts = id && skipping(tab) ? await partsOf(id) : [];
  if (tab.wc.isDestroyed() || videoId(tab.wc.getURL()) !== id) return;
  if (!parts.length && !tab.skips) return;
  tab.skips = parts.length > 0;
  await pagetools.start(tab.wc, 'skips', { parts }).catch(() => {});
}

// ---------------------------------------------------------------- moments

const JUMP = (t) => `new Promise((done) => { const end = Date.now() + 9000; (function look() { const v = [...document.querySelectorAll('video')].filter((v) => v.readyState >= 1 && v.getBoundingClientRect().width > 90).sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0]; if (v) { v.currentTime = ${Number(t) || 0}; v.play().catch(() => {}); return done(true); } if (Date.now() > end) return done(false); setTimeout(look, 150); })(); })`;
async function jump(tab, t) {
  const go = () => Promise.all(tab.wc.mainFrame.framesInSubtree.map((f) => f.executeJavaScript(JUMP(t), true).catch(() => false)));
  if (tab.wc.isLoading()) await new Promise((r) => tab.wc.once('did-stop-loading', r));
  if (!tab.wc.isDestroyed()) await go();
}

async function begin(tab, frame) {
  const url = tab.wc.getURL();
  const id = videoId(url);
  const raw = id ? await frame.executeJavaScript(BOARD).catch(() => null) : null;
  return {
    moments: untraced(tab) ? [] : marks.moments(url),
    keep: !untraced(tab),
    board: raw && raw.id === id ? boardFrom(raw) : null,
    ...(await skipInfo(tab, id)),
  };
}
async function skipInfo(tab, id = videoId(tab.wc.getURL())) {
  if (!id || untraced(tab)) return { skip: null, parts: [], asked: false };
  return { skip: skipping(tab), parts: skipping(tab) ? await partsOf(id) : [], asked: !!M.store.data.sponsorsAsked };
}

// What the strip asks for, about its own tab only
const ASKS = {
  'video:begin': (tab, frame) => begin(tab, frame),
  'video:save': (tab, _f, bytes, t) => save(tab, bytes, t).catch(() => null),
  'video:grab': (tab, frame, rect, width) => (frame === tab.wc.mainFrame ? grab(tab, rect, width) : null),
  async 'video:last'(tab, _f, what) {
    const x = last.get(tab);
    if (!x) return;
    if (what === 'show') shell.showItemInFolder(x.file);
    else await clipboard.write([new ClipboardItem({ 'image/png': new Blob([x.png], { type: 'image/png' }) })]).catch(() => {});
  },
  'video:skip'(tab, _f, on) {
    if (tab.w.private) return null;
    M.store.data.sponsorsAsked = true;
    settings.set({ skipSponsors: on === true });
    return skipInfo(tab);
  },
  'video:moment': (tab, _f, m, jpeg) => !untraced(tab) && marks.putMoment(tab, m, jpeg),
  'video:unmoment': (tab, _f, id) => !tab.w.private && marks.drop(String(id), tab),
};

function init() {
  for (const [channel, fn] of Object.entries(ASKS)) ipcMain.handle(channel, (e, ...args) => { const tab = pagetools.fromPage(e); return tab ? fn(tab, e.senderFrame, ...args) : null; });
  settings.on(['skipSponsors'], () => { for (const t of M.allTabs()) if (!t.pending && !t.wc.isDestroyed()) follow(t).catch(() => {}); });
}

module.exports = { boardFrom, follow, init, joined, jump, start, videoId };
