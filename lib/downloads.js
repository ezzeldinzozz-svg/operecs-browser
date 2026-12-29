'use strict';

// Downloads: saving, the downloads list, dangerous files, notifications
// Split out of main.js; names from main.js are reached through M (lib/context.js).

const path = require('path');
const fs = require('fs');
const { app, dialog, session } = require('electron');
const { internalURL, isWeb } = require('./urls');
const guide = require('./guide');
const M = require('./context');
const badware = require('../badware');

// ---------------------------------------------------------------- downloads

const liveDownloads = new Map(); // record id -> DownloadItem
const reservedPaths = new Set();
let nextDownloadId = 1;
let downloadNotifyTimer = null;

function downloadDir() {
  const dir = M.store.data.settings.downloadDir;
  return dir && fs.existsSync(dir) ? dir : app.getPath('downloads');
}

function uniqueDownloadPath(name, dir = downloadDir()) {
  const ext = path.extname(name);
  const base = path.basename(name, ext);
  let candidate = path.join(dir, name);
  for (let i = 1; fs.existsSync(candidate) || reservedPaths.has(candidate); i++) {
    candidate = path.join(dir, `${base} (${i})${ext}`);
  }
  return candidate;
}

// Bytes per second of each running download (not saved with the download list).
const speeds = new Map(); // download id -> bytes/second

// Normal windows only see normal downloads; private windows see both. Running ones carry their
// speed and seconds left.
const visibleDownloads = (w) =>
  M.store.data.downloads
    .filter((d) => !d.private || d.burner || (w && w.private))
    .map((d) => {
      const speed = d.state === 'progressing' && !d.paused ? speeds.get(d.id) : undefined;
      if (!speed) return d;
      return { ...d, speed: Math.round(speed), secondsLeft: d.total > d.received ? Math.round((d.total - d.received) / speed) : null };
    });

function downloadSummary(w) {
  const active = visibleDownloads(w).filter((d) => d.state === 'progressing');
  const total = active.reduce((n, d) => n + d.total, 0);
  const received = active.reduce((n, d) => n + d.received, 0);
  return {
    active: active.length,
    // -1 when any size is unknown, so the UI shows an indeterminate state
    progress: active.length && active.every((d) => d.total > 0) ? received / total : -1,
  };
}

function notifyDownloads(immediate) {
  const flush = () => {
    downloadNotifyTimer = null;
    for (const w of M.windows) {
      if (!M.liveWindow(w)) continue;
      const { active, progress } = downloadSummary(w);
      w.win.setProgressBar(active ? (progress >= 0 ? progress : 2) : -1);
    }
    M.sendAll();
  };
  if (immediate) {
    clearTimeout(downloadNotifyTimer);
    flush();
  } else if (!downloadNotifyTimer) {
    downloadNotifyTimer = setTimeout(flush, 250);
  }
}

// A download is stopped for a question only when something about it is wrong. Being a program isn't:
// macOS and Windows check those themselves when they're opened (markAsDownloaded). Returns what is
// wrong, in words, or ''. Such a file waits under a temporary name until the user chooses Keep.
const PROGRAMS = 'exe msi msix appx jar dmg pkg mpkg app terminal tool sh bash zsh run bin appimage apk deb rpm';
// what mails and pages use to get something run at a double click; hardly anybody downloads one on purpose
const SCRIPTS = 'bat cmd com scr pif cpl msc hta ps1 psm1 vbs vbe js jse wsf wsh reg lnk command workflow scpt';
const RUNS = new Set(`${PROGRAMS} ${SCRIPTS}`.split(' '));
const RUNS_AT_ONCE = new Set(SCRIPTS.split(' '));
const LOOKS_HARMLESS = /\.(pdf|docx?|xlsx?|pptx?|txt|rtf|csv|jpe?g|png|gif|webp|heic|mp3|m4a|wav|mp4|mov|avi|mkv|zip|html?)[\s._-]*\.[a-z0-9]+$/i;
const REORDERS = /[\u202a-\u202e\u2066-\u2069\u200e\u200f]/; // signs that show a name backwards

function whatIsWrong(name, urls, given = name) {
  const listed = urls.map((u) => badware.check(u)).find(Boolean);
  if (listed) return 'It comes from a site known for harmful files.';
  const ext = path.extname(name).slice(1).toLowerCase();
  if (!RUNS.has(ext)) return '';
  if (REORDERS.test(given) || LOOKS_HARMLESS.test(name) || /\s{4,}\.[^.]+$/.test(name)) return `It’s a program (.${ext}) made to look like something else.`;
  if (RUNS_AT_ONCE.has(ext)) return `A .${ext} file runs commands as soon as it’s opened.`;
  if (urls.some((u) => /^http:/i.test(u) && !M.localHost(new URL(u).hostname))) return 'It’s a program that came over an unencrypted connection, so it could have been swapped on the way.';
  return '';
}

// Marks a finished download as coming from the internet, so the OS checks it before it runs
// (macOS Gatekeeper via the quarantine attribute, Windows SmartScreen via Mark of the Web).
// Electron doesn't do this on its own.
function markAsDownloaded(filePath, url) {
  try {
    if (M.isMac) {
      const stamp = Math.floor(Date.now() / 1000).toString(16);
      const value = `0081;${stamp};${app.getName()};${require('crypto').randomUUID().toUpperCase()}`;
      require('child_process').execFileSync('/usr/bin/xattr', ['-w', 'com.apple.quarantine', value, filePath]);
    } else if (process.platform === 'win32') {
      const host = isWeb(url) ? url : '';
      fs.writeFileSync(`${filePath}:Zone.Identifier`, `[ZoneTransfer]\r\nZoneId=3\r\nHostUrl=${host}\r\n`);
    }
  } catch (err) {
    console.warn('Could not mark download:', err.message);
  }
}

// A secure (https) page starting a download over plain http: anyone on the network could swap
// the file. Blocked unless the user says to download it anyway (that one URL, once).
const insecureDownloadsAllowed = new Set();
function isInsecureDownload(item, wc) {
  const page = wc && !wc.isDestroyed() ? wc.getURL() : '';
  if (!/^https:/i.test(page)) return false;
  return item.getURLChain().some((u) => {
    try {
      const parsed = new URL(u);
      return parsed.protocol === 'http:' && !M.localHost(parsed.hostname);
    } catch {
      return false;
    }
  });
}

// Downloads the user started (Save As…, Retry, an allowed prompt) skip the multiple-downloads check.
const userDownloads = new Set();
function userDownload(target, url) {
  userDownloads.add(url);
  target.downloadURL(url);
}

// Returns true when the download may go ahead now. Otherwise it's cancelled here, and restarted
// if the user allows automatic downloads for the site.
function allowAutomaticDownload(item, wc) {
  const url = item.getURL();
  if (userDownloads.delete(url)) return true;
  const tab = M.tabOfWc(wc);
  if (!tab) return true;
  tab.pageDownloads++;
  if (tab.pageDownloads <= 1) return true;
  const origin = M.originOf(wc.getURL());
  if (!origin) return true;
  const decision = M.decisionFor(tab, origin, 'automatic-downloads') || (M.permissionDefault('automatic-downloads') === 'block' ? 'block' : undefined);
  if (decision === 'allow') return true;
  item.cancel();
  if (decision === 'block') return false;
  const retry = (ok) => {
    if (ok && !wc.isDestroyed()) userDownload(wc, url);
  };
  const same = tab.prompts.find((p) => p.origin === origin && p.keys.join() === 'automatic-downloads');
  if (same) same.callbacks.push(retry);
  else {
    tab.prompts.push({ id: M.nextPromptId++, origin, keys: ['automatic-downloads'], scheme: null, callbacks: [retry] });
    if (tab.id === tab.w.activeId) {
      M.layout(tab.w);
      M.sendTabs(tab.w);
    }
  }
  return false;
}

function onWillDownload(_e, item, wc) {
  if (isInsecureDownload(item, wc) && !insecureDownloadsAllowed.delete(item.getURL())) {
    item.cancel();
    const url = item.getURL();
    const owner = M.tabOfWc(wc)?.w || M.focusedWindow();
    dialog
      .showMessageBox(owner ? owner.win : undefined, {
        type: 'warning',
        message: `"${item.getFilename() || 'This file'}" was blocked because it isn't downloaded securely`,
        detail: `${M.trimLabel(url, 120)}\n\nThe file comes over an unencrypted (http) connection, so someone on your network could replace it with something harmful.`,
        buttons: ['Don\'t Download', 'Download Anyway'],
        defaultId: 0,
        cancelId: 0,
      })
      .then(({ response }) => {
        if (response !== 1 || wc.isDestroyed()) return;
        insecureDownloadsAllowed.add(url);
        userDownload(wc, url);
      })
      .catch(() => {});
    return;
  }
  // A download we're resuming after a restart (createInterruptedDownload) continues its old entry.
  const resuming = pendingResumes.get(item.getURLChain()[0] || item.getURL());
  if (resuming && item.getState() === 'interrupted') {
    pendingResumes.delete(item.getURLChain()[0] || item.getURL());
    const { rec, w } = resuming;
    rec.state = 'progressing';
    liveDownloads.set(rec.id, item);
    watchDownload(rec, item, { savePath: rec.savePath, finalPath: rec.path, dangerous: rec.dangerous, w });
    item.resume();
    M.store.save();
    notifyDownloads(true);
    return;
  }
  if (!allowAutomaticDownload(item, wc)) return;
  let finalPath = uniqueDownloadPath(item.getFilename() || 'download');
  if (M.store.data.settings.askDownloadLocation) {
    const owner = M.tabOfWc(wc)?.w || M.focusedWindow();
    const chosen = dialog.showSaveDialogSync(owner ? owner.win : undefined, { defaultPath: finalPath });
    if (!chosen) return item.cancel();
    finalPath = chosen;
  }
  reservedPaths.add(finalPath);
  const page = wc && !wc.isDestroyed() ? wc.getURL() : '';
  const wrong = whatIsWrong(finalPath, [...item.getURLChain(), item.getURL(), page].filter(isWeb), item.getFilename());
  const dangerous = !!wrong;
  const savePath = dangerous ? `${finalPath}.unconfirmed` : finalPath;
  item.setSavePath(savePath);

  const sourceTab = M.tabOfWc(wc);
  const w = sourceTab ? sourceTab.w : M.windowOfSession(wc ? wc.session : null);
  const rec = {
    id: nextDownloadId++,
    url: item.getURL(),
    filename: path.basename(finalPath),
    path: finalPath,
    tempPath: dangerous ? savePath : null,
    dangerous,
    wrong: wrong || undefined,
    state: 'progressing',
    paused: false,
    received: 0,
    total: item.getTotalBytes(),
    time: Date.now(),
    private: !!(w && w.private) || !!(sourceTab && sourceTab.burner), // (neither is written down)
    burner: sourceTab && sourceTab.burner ? sourceTab.burner.id : undefined, // listed until it burns; the file stays
    savePath,
    // what Chromium needs to continue the download after a restart (createInterruptedDownload)
    resume: { urlChain: item.getURLChain(), mimeType: item.getMimeType(), etag: item.getETag(), lastModified: item.getLastModifiedTime(), startTime: item.getStartTime() },
  };
  const list = M.store.data.downloads;
  list.unshift(rec);
  if (list.length > M.DOWNLOADS_LIMIT) list.length = M.DOWNLOADS_LIMIT;
  liveDownloads.set(rec.id, item);
  watchDownload(rec, item, { savePath, finalPath, dangerous, w });

  M.store.save();
  notifyDownloads(true);
  if (M.liveWindow(w)) w.chromeView.webContents.send('download-started');
}

// Interrupted downloads that can continue: the live item (same run) and, after a restart,
// the entries waiting for their createInterruptedDownload to arrive in onWillDownload.
const interruptedItems = new Map(); // download id -> DownloadItem
const pendingResumes = new Map(); // first URL -> { rec, w }

function watchDownload(rec, item, { savePath, finalPath, dangerous, w }) {
  let last = { bytes: item.getReceivedBytes(), at: Date.now() };
  item.on('updated', (_ev, state) => {
    // speed: bytes per second, smoothed so the number doesn't jump around (kept in memory only)
    const now = Date.now();
    const bytes = item.getReceivedBytes();
    if (item.isPaused() || state === 'interrupted') speeds.delete(rec.id);
    else if (now - last.at >= 400) {
      const instant = ((bytes - last.bytes) * 1000) / (now - last.at);
      const before = speeds.get(rec.id);
      speeds.set(rec.id, before === undefined ? instant : before * 0.7 + instant * 0.3);
      last = { bytes, at: now };
    }
    rec.received = item.getReceivedBytes();
    rec.total = item.getTotalBytes();
    rec.paused = item.isPaused();
    rec.state = state === 'interrupted' ? 'interrupted' : 'progressing';
    notifyDownloads();
  });
  item.on('done', (_ev, state) => {
    speeds.delete(rec.id);
    rec.received = item.getReceivedBytes();
    rec.paused = false;
    liveDownloads.delete(rec.id);
    if (state === 'interrupted' && item.canResume()) interruptedItems.set(rec.id, item);
    else interruptedItems.delete(rec.id);
    if (state === 'completed') markAsDownloaded(savePath, rec.url); // survives the Keep rename
    if (state === 'completed' && dangerous) {
      rec.state = 'dangerous'; // waiting for Keep / Discard; finalPath stays reserved
      warnAboutDownload(w || M.focusedWindow(), rec);
    } else {
      rec.state = state; // 'completed' | 'cancelled' | 'interrupted'
      if (state !== 'interrupted') reservedPaths.delete(finalPath);
    }
    M.store.save();
    notifyDownloads(true);
  });
}

// Chromium deletes unfinished downloads when the app quits. Keep what was downloaded so far
// under a hard link (instant, no copy) so Retry can continue after the restart.
function keepPartialDownloads() {
  for (const [id, item] of liveDownloads) {
    const rec = M.store.data.downloads.find((d) => d.id === id);
    if (!rec || !rec.savePath || item.getState() !== 'progressing') continue;
    try {
      item.pause();
      const part = `${rec.savePath}.operecs-part`;
      fs.rmSync(part, { force: true });
      fs.linkSync(rec.savePath, part);
      rec.partPath = part;
      rec.received = item.getReceivedBytes();
      rec.state = 'interrupted';
    } catch {
      // nothing on disk yet, or another volume: Retry starts over
    }
  }
}

// An unfinished download leaves the list: delete what it had downloaded so far.
function dropPartialDownload(d) {
  if (d.state !== 'interrupted' && d.state !== 'cancelled') return;
  interruptedItems.delete(d.id);
  for (const file of [d.partPath, d.state === 'interrupted' ? d.savePath : null]) {
    if (file) fs.promises.rm(file, { force: true }).catch(() => {});
  }
}

// Retry: continue where it stopped when possible, otherwise download again from the start.
function retryDownload(w, d) {
  const ses = w.private ? w.ses : session.defaultSession;
  const live = interruptedItems.get(d.id);
  if (live && live.canResume()) {
    interruptedItems.delete(d.id);
    liveDownloads.set(d.id, live);
    d.state = 'progressing';
    live.resume();
    return notifyDownloads(true);
  }
  const r = d.resume;
  let size = 0;
  try {
    if (d.partPath && fs.existsSync(d.partPath)) {
      fs.renameSync(d.partPath, d.savePath); // the part kept at quit goes back in place
      d.partPath = null;
    }
    size = d.savePath ? fs.statSync(d.savePath).size : 0;
  } catch {
    size = 0;
  }
  if (r && size > 0 && (r.etag || r.lastModified) && r.urlChain && r.urlChain.length) {
    pendingResumes.set(r.urlChain[0], { rec: d, w });
    ses.createInterruptedDownload({
      path: d.savePath,
      urlChain: r.urlChain,
      mimeType: r.mimeType,
      offset: size,
      length: d.total || 0,
      lastModified: r.lastModified,
      eTag: r.etag,
      startTime: r.startTime,
    });
    return;
  }
  userDownload(ses, d.url);
}

function warnAboutDownload(w, rec) {
  if (!M.liveWindow(w)) return; // still decidable from the downloads page
  w.downloadWarnings.push(rec.id);
  M.layout(w);
  M.sendTabs(w);
}

// decision: 'keep' moves the file to its real name; 'discard' deletes it.
function resolveDangerousDownload(id, decision) {
  const rec = M.store.data.downloads.find((d) => d.id === id);
  if (rec && rec.state === 'dangerous') {
    try {
      if (decision === 'keep') {
        reservedPaths.delete(rec.path);
        if (fs.existsSync(rec.path)) rec.path = uniqueDownloadPath(rec.filename);
        fs.renameSync(rec.tempPath, rec.path);
        rec.filename = path.basename(rec.path);
        rec.state = 'completed';
      } else {
        fs.rmSync(rec.tempPath, { force: true });
        reservedPaths.delete(rec.path);
        rec.state = 'cancelled';
        rec.discarded = true;
      }
    } catch (err) {
      console.error('Download decision failed:', err);
      rec.state = 'interrupted';
    }
    rec.tempPath = null;
    M.store.save();
  }
  for (const w of M.windows) {
    const before = w.downloadWarnings.length;
    w.downloadWarnings = w.downloadWarnings.filter((x) => x !== id);
    if (w.downloadWarnings.length !== before) M.layout(w);
  }
  notifyDownloads(true);
}

function openInternalPage(w, name, hash = '') {
  guide.used(w, name);
  if (name === 'shortcuts') {
    const url = internalURL('settings') + '#shortcuts';
    const existing = w.tabs.find((t) => t.wc.getURL().startsWith(internalURL('settings')));
    if (existing) {
      M.selectTab(w, existing.id);
      existing.wc.loadURL(url).catch(() => {});
    } else {
      M.createTab(w, url);
    }
    return;
  }
  const url = internalURL(name);
  const existing = w.tabs.find((t) => !t.wc.isDestroyed() && t.wc.getURL().replace(/#.*$/, '') === url);
  if (existing) {
    M.selectTab(w, existing.id);
    if (hash) existing.wc.loadURL(url + hash).catch(() => {});
  } else M.createTab(w, url + hash);
}

function openSettingsSection(w, section) {
  const url = `${internalURL('settings')}#${section}`;
  const existing = w.tabs.find((t) => !t.wc.isDestroyed() && t.wc.getURL().startsWith(internalURL('settings')));
  if (existing) {
    M.selectTab(w, existing.id);
    existing.wc.loadURL(url).catch(() => {});
  } else M.createTab(w, url);
}

// A file that came some other way (from the phone) joins the list as a finished download.
function addReceived(file, size, url) {
  const list = M.store.data.downloads;
  list.unshift({ id: nextDownloadId++, url, filename: path.basename(file), path: file, tempPath: null, dangerous: false, state: 'completed', paused: false, received: size, total: size, time: Date.now(), private: false, savePath: file });
  if (list.length > M.DOWNLOADS_LIMIT) list.length = M.DOWNLOADS_LIMIT;
  M.store.save();
  notifyDownloads(true);
}

module.exports = { whatIsWrong, addReceived, downloadDir, downloadSummary, dropPartialDownload, keepPartialDownloads, liveDownloads, markAsDownloaded, notifyDownloads, onWillDownload, openInternalPage, openSettingsSection, resolveDangerousDownload, retryDownload, uniqueDownloadPath, userDownload, visibleDownloads };
Object.defineProperty(module.exports, 'nextDownloadId', { get: () => nextDownloadId, set: (v) => (nextDownloadId = v), enumerable: true });
