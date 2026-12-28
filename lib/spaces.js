'use strict';

// Spaces (workspaces) and how each looks: a color and a texture, or a picture of your own, over the
// whole window and its new tab page. pages/space-look.js has the colors and the painting; the toolbar
// (ui/spaces.js) and the new tab page (pages/newtab-space.js) each paint their part of one picture.
//
// store.data.spaces: { [name]: { color, texture, strength, image } | null }  (null: none, on purpose)

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { app, dialog, nativeImage, nativeTheme } = require('electron');
const spaceLook = require('../pages/space-look');
const linkrules = require('./linkrules');
const { internalName } = require('./urls');
const guide = require('./guide');
const M = require('./context');

const HOME = 'Default'; // the space every window has
const LONGEST = 40;
const OWN = { Work: 'Tide', Personal: 'Ember', Research: 'Lagoon', School: 'Honey', Shopping: 'Rose' }; // what new spaces start with
const all = () => (M.store.data.spaces ||= {});

function lookOf(name) {
  if (name in all()) return all()[name];
  if (name === HOME) return null;
  const { PRESETS } = spaceLook;
  const at = [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 9973, 7) % PRESETS.length;
  const { color, texture, strength } = PRESETS.find((p) => p.name === OWN[name]) || PRESETS[at];
  return { color, texture, strength };
}
const nameIn = (w) => w.activeWorkspace || HOME;
const lookIn = (w) => (w.private || w.app ? null : lookOf(nameIn(w)));

// The one color behind the toolbar and around the page (the painted picture lies on top of it)
function canvasIn(w) {
  const look = lookIn(w);
  return look && spaceLook.tones(look, nativeTheme.shouldUseDarkColors).canvas;
}

function clean(look) {
  if (look === null) return null;
  if (!look || !/^#[0-9a-f]{6}$/i.test(look.color) || !spaceLook.TEXTURES.includes(look.texture) || !(look.strength >= 0 && look.strength <= 100)) return undefined;
  return { color: look.color.toLowerCase(), texture: look.texture, strength: Math.round(look.strength), ...(typeof look.image === 'string' && /^[0-9a-f]{16}\.jpg$/.test(look.image) ? { image: look.image } : {}) };
}

// ---- new tab pages: where they lie in the window, and what they show

const newtabs = (w) => w.tabs.filter((t) => !t.pending && !t.wc.isDestroyed() && internalName(t.wc.getURL()) === 'newtab');
function forPage(tab) {
  const { w } = tab;
  if (w.private || w.app || !M.liveWindow(w)) return null;
  const [W, H] = w.win.getContentSize();
  const move = w.spaceMove && Date.now() - w.spaceMove.at < 900 ? w.spaceMove : null;
  return { name: nameIn(w), fixed: nameIn(w) === HOME, look: lookIn(w), move, frame: { ...tab.view.getBounds(), W, H } };
}
function tell(w) {
  for (const t of newtabs(w)) t.wc.send('space:look', forPage(t));
}
// Toolbar and pages again, in every window that shows this space
function show(name) {
  for (const w of M.windows) {
    if (w.private || w.app || (name && !(w.workspaces || []).includes(name))) continue;
    M.sendTabs(w);
    tell(w);
  }
}

function setLook(name, look) {
  const next = clean(look);
  if (next === undefined) return;
  const old = all()[name];
  all()[name] = next;
  if (next) guide.used(null, 'space-look');
  const { settings } = M.store.data;
  if (!next && settings.newtab.background !== 'none') settings.newtab = { ...settings.newtab, background: 'none' }; // (the background new tabs had before spaces had looks)
  M.store.save();
  if (old && old.image && (!next || next.image !== old.image)) fs.promises.rm(path.join(folder(), old.image), { force: true }).catch(() => {});
  show(name);
  shared().looked(name);
}
const shared = () => require('./shared'); // (which needs this file first)
// What the others of a shared space get of a look: not a picture of yours
function shareable(name) {
  const look = lookOf(name);
  return look && { color: look.color, texture: look.texture, strength: look.strength };
}

// While two fingers move the next space in, the new tab page follows (ui/spaces.js sends each step)
function blend(w, step) {
  const t = M.activeTab(w);
  if (!t || t.pending || internalName(t.wc.getURL()) !== 'newtab') return;
  const next = step && w.workspaces[w.workspaces.indexOf(nameIn(w)) + (step.way === 1 ? 1 : -1)];
  t.wc.send('space:blend', next ? { look: lookOf(next), way: step.way, move: Math.max(0, Math.min(1, Number(step.move) || 0)) } : null);
}

// ---- names

function rename(old, name) {
  name = String(name || '').replace(/\s+/g, ' ').trim().slice(0, LONGEST);
  if (!name || old === HOME || name === old) return name === old;
  if (M.windows.some((w) => (w.workspaces || []).includes(name))) return false; // two of one name would become one
  const look = lookOf(old);
  delete all()[old];
  all()[name] = look;
  for (const w of M.windows) {
    if (!w.workspaces) continue;
    w.workspaces = w.workspaces.map((x) => (x === old ? name : x));
    if (w.activeWorkspace === old) w.activeWorkspace = name;
    for (const t of w.tabs) if (t.workspace === old) t.workspace = name;
    if (w.lastInWorkspace && w.lastInWorkspace.has(old)) w.lastInWorkspace.set(name, w.lastInWorkspace.get(old));
  }
  linkrules.spaceRenamed(old, name);
  shared().renamed(old, name);
  M.store.save();
  M.saveSession();
  show(name);
  return true;
}

// ---- a picture of your own: for one space, or (from before spaces had looks) for all without a look

const folder = () => path.join(app.getPath('userData'), 'spaces');
const FOR_ALL = () => path.join(app.getPath('userData'), 'newtab-background.jpg');
const read = (file) => fs.promises.readFile(file).then((b) => `data:image/jpeg;base64,${b.toString('base64')}`, () => '');

async function chooseImage(w) {
  const { canceled, filePaths } = await dialog.showOpenDialog(w.win, {
    title: 'Choose a picture for this space',
    properties: ['openFile'],
    filters: [{ name: 'Images', extensions: ['jpg', 'jpeg', 'png', 'webp', 'heic', 'gif'] }],
  });
  return !canceled && !!filePaths[0] && useImage(nameIn(w), filePaths[0]);
}
async function useImage(name, file) {
  let img = nativeImage.createFromPath(file);
  if (img.isEmpty()) return false;
  if (img.getSize().width > 2560) img = img.resize({ width: 2560, quality: 'good' });
  const image = `${crypto.randomBytes(8).toString('hex')}.jpg`;
  await fs.promises.mkdir(folder(), { recursive: true });
  await fs.promises.writeFile(path.join(folder(), image), img.toJPEG(85));
  // the window takes the picture's own color
  const [b, g, r] = img.resize({ width: 1, height: 1, quality: 'best' }).toBitmap();
  setLook(name, { color: `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`, texture: 'clear', strength: 80, image });
  return true;
}
function imageFor(tab) {
  const look = lookIn(tab.w);
  if (look) return look.image ? read(path.join(folder(), look.image)) : '';
  return M.store.data.settings.newtab.background === 'image' ? read(FOR_ALL()) : '';
}

// From an export (lib/backup.js): for the spaces whose look nobody chose here. A picture of your own stays behind.
function restored(looks) {
  const good = Object.entries(looks).filter(([name, look]) => name !== '__proto__' && name && name.length <= LONGEST && !Object.hasOwn(all(), name) && clean(look) !== undefined);
  for (const [name, look] of good) {
    const { image, ...rest } = clean(look) || {};
    all()[name] = look && rest;
  }
  if (good.length) show();
  return good.length;
}

module.exports = { blend, canvasIn, chooseImage, clean, forPage, imageFor, lookOf, nameIn, rename, restored, setLook, shareable, show, tell, useImage };
