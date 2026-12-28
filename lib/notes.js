'use strict';

// Notes beside the page: each note is a plain Markdown file in a folder the user owns
// (settings.notesFolder, "Operecs Notes" in the home folder by default). Changes made by other
// apps show up, and are never overwritten without asking. The panel is pages/notes.* in a view on
// the window's right side (main.js: layout, toggleNotes). Names from main.js are reached through M.

const fs = require('fs');
const path = require('path');
const { app, shell } = require('electron');
const satchel = require('./satchel');
const { isWeb } = require('./urls');
const M = require('./context');

const MAX = 500000; // characters; also Satchel's limit for a page

function folder() {
  // a throwaway profile (tests) never touches the user's notes
  return M.store.data.settings.notesFolder || (process.env.BROWSER_PROFILE_DIR ? path.join(app.getPath('userData'), 'Notes') : path.join(app.getPath('home'), 'Operecs Notes'));
}

// A title that works as a file name everywhere, and as a Satchel page title
const cleanTitle = (t) =>
  String(t || '')
    .replace(/[\\/:*?"<>|#[\]\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[.\s]+|[.\s]+$/g, '')
    .slice(0, 120)
    .trim() || 'Untitled';
const titleOf = (file) => file.replace(/\.md$/i, '');
// The path of a note by its file name; only files directly in the folder
function pathOf(file) {
  const f = String(file || '');
  if (!/^[^./\\][^/\\]*\.md$/i.test(f) || path.basename(f) !== f) throw new Error('Not a note');
  return path.join(folder(), f);
}

async function list() {
  let names = [];
  try {
    names = (await fs.promises.readdir(folder(), { withFileTypes: true })).filter((e) => e.isFile() && /^[^.].*\.md$/i.test(e.name)).map((e) => e.name);
  } catch {
    // no folder yet: no notes
  }
  const notes = await Promise.all(
    names.slice(0, 2000).map(async (file) => {
      try {
        const full = pathOf(file);
        const stat = await fs.promises.stat(full);
        const text = stat.size <= MAX * 4 ? await fs.promises.readFile(full, 'utf8') : '';
        return { file, title: titleOf(file), changed: stat.mtimeMs, text: text.slice(0, 20000), linked: !!satchel.linkOf(file) };
      } catch {
        return null;
      }
    }),
  );
  return notes.filter(Boolean).sort((a, b) => b.changed - a.changed);
}

async function read(file) {
  const full = pathOf(file);
  if ((await fs.promises.stat(full)).size > MAX * 4) throw new Error('This note is too big to open here');
  return { file, title: titleOf(file), text: await fs.promises.readFile(full, 'utf8'), link: satchel.linkOf(file) };
}

async function put(full, text) {
  const tmp = path.join(path.dirname(full), `.${path.basename(full)}.${process.pid}.tmp`);
  await fs.promises.writeFile(tmp, text);
  await fs.promises.rename(tmp, full);
}

// `before`: the text this edit started from. When the file holds something else by now, another
// app (or window) changed it: nothing is written and the panel asks.
async function write(file, text, before) {
  if (typeof text !== 'string' || text.length > MAX) throw new Error('This note is too long');
  const full = pathOf(file);
  let now = null;
  try {
    now = await fs.promises.readFile(full, 'utf8');
  } catch {
    // gone: it's written again
  }
  if (now !== null && now !== text && before !== undefined && now !== before) return { conflict: true, theirs: now };
  if (now !== text) {
    await fs.promises.mkdir(folder(), { recursive: true });
    await put(full, text);
    syncSoon(file);
  }
  return { ok: true };
}

async function freeName(title) {
  const base = cleanTitle(title);
  const taken = new Set((await fs.promises.readdir(folder()).catch(() => [])).map((n) => n.normalize().toLowerCase()));
  for (let n = 1; ; n++) {
    const file = `${base}${n > 1 ? ` ${n}` : ''}.md`;
    if (!taken.has(file.normalize().toLowerCase())) return file;
  }
}
async function create(title, text = '') {
  await fs.promises.mkdir(folder(), { recursive: true });
  watch();
  const file = await freeName(title);
  await fs.promises.writeFile(pathOf(file), String(text).slice(0, MAX), { flag: 'wx' });
  return file;
}
async function rename(file, title) {
  const base = cleanTitle(title);
  if (`${base}.md` === file) return file;
  const only = `${base}.md`.toLowerCase() === file.toLowerCase(); // just capital letters
  const to = only ? `${base}.md` : await freeName(base);
  await fs.promises.rename(pathOf(file), pathOf(to));
  satchel.renamed(file, to);
  return to;
}
async function trash(file) {
  await shell.trashItem(pathOf(file));
  satchel.unlink(file); // the page in Satchel stays
}

// ---- from a page: the selected text (or just the page) with its link

const panels = () => M.windows.filter((w) => w.notesView && !w.notesView.webContents.isDestroyed()).map((w) => w.notesView.webContents);
// …and Notes open in a tab: everybody who shows them
const places = () => [...panels(), ...M.allTabs().filter((t) => !t.pending && !t.wc.isDestroyed() && t.wc.getURL().startsWith('browser://notes')).map((t) => t.wc)];
function clipText({ text, title, url }) {
  const from = isWeb(url) ? `[${String(title || url).replace(/[[\]\r\n]+/g, ' ').trim().slice(0, 200)}](${M.cleanUrl(url).replace(/[()\s]/g, encodeURIComponent)})` : '';
  const quote = String(text || '').trim().slice(0, 50000).split(/\r?\n/).map((l) => `> ${l}`.trimEnd()).join('\n');
  return text ? `${quote}\n${from ? `\n${from}\n` : ''}` : `- ${from}\n`;
}
async function addFrom(w, clip) {
  const add = clipText(clip);
  w.notesTab = 'notes'; // not the panel's Tasks half
  if (!w.notesView) M.toggleNotes(w);
  const open = w.notesFile;
  if (open) {
    // the panel adds it to what's being written, so nothing typed is lost
    const wc = w.notesView && w.notesView.webContents;
    if (wc && !wc.isDestroyed() && !wc.isLoading()) return wc.send('notes:append', add);
    const { text } = await read(open);
    await write(open, joined(text, add), text);
  } else {
    w.notesFile = await create(clip.title || 'From the web', add);
    if (w.notesView) w.notesView.webContents.send('notes:open', w.notesFile);
  }
}
const joined = (text, add) => (text.trim() ? `${text.replace(/\s+$/, '')}\n\n${add}` : add);

// ---- other apps' changes

let watcher = null;
let watched = '';
let tell = null;
function watch() {
  const dir = folder();
  if (watcher && watched === dir) return;
  if (watcher) watcher.close();
  watcher = null;
  try {
    watcher = fs.watch(dir, { persistent: false }, (_e, name) => {
      if (name && !/^[^.].*\.md$/i.test(name)) return;
      clearTimeout(tell);
      tell = setTimeout(() => panels().forEach((wc) => wc.send('notes:changed')), 250);
    });
    watched = dir;
    watcher.on('error', () => ((watcher = null), (watched = '')));
  } catch {
    // the folder is made with the first note
  }
}

// ---- Satchel: a linked note follows its page

const timers = new Map();
function syncSoon(file) {
  if (!satchel.linkOf(file) || !satchel.state().connected) return;
  clearTimeout(timers.get(file));
  timers.set(file, setTimeout(() => {
    timers.delete(file);
    syncNote(file).catch(() => {});
  }, 4000));
}
const running = new Map();
async function syncNote(file, choose) {
  // one at a time for each note
  const before = running.get(file) || Promise.resolve();
  const work = before.catch(() => {}).then(async () => {
    let r;
    try {
      const { text } = await read(file);
      r = await satchel.sync(
        file,
        text,
        async (theirs) => {
          if ((await fs.promises.readFile(pathOf(file), 'utf8')) !== text) return false;
          await put(pathOf(file), theirs);
          return true;
        },
        choose,
      );
    } catch (err) {
      r = { state: err.offline ? 'offline' : 'error', error: err.message };
    }
    panels().forEach((wc) => wc.send('notes:synced', { file, ...r }));
    return r;
  });
  running.set(file, work);
  const r = await work;
  if (running.get(file) === work) running.delete(file);
  return r;
}
async function link(file, project) {
  const { text, title } = await read(file);
  await satchel.create(file, cleanTitle(project), title, text);
}
// a Satchel page as a note: the one already linked to it, or a new one
async function openPage(project, title) {
  const page = await satchel.readPage(project, title);
  const links = M.store.data.satchelLinks || {};
  const known = Object.keys(links).find((f) => links[f].project === page.project && links[f].title === page.title && fs.existsSync(pathOf(f)));
  if (known) return known;
  const file = await create(page.title, page.body);
  satchel.remember(file, page.project, page.title, page.version, page.body);
  return file;
}

module.exports = { addFrom, cleanTitle, clipText, create, folder, link, list, openPage, pathOf, places, read, rename, syncNote, trash, watch, write };
