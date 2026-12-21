'use strict';

// Tasks, written the way you'd say them ("call Anna tomorrow at 3"; lib/when.js reads the time),
// with a reminder and, if made from a page, a link back to it. Shown in the notes panel
// (pages/notes.html). Names from main.js are reached through M (lib/context.js).
//
// store.data.todo: [{ id, text, due (time or null), url?, done (time or 0), told }], newest first.

const crypto = require('crypto');
const { Notification } = require('electron');
const { parse } = require('./when');
const { isWeb } = require('./urls');
const tidy = require('./tidy');
const M = require('./context');

const KEEP_DONE = 100;
const all = () => (Array.isArray(M.store.data.todo) ? M.store.data.todo : (M.store.data.todo = []));
const get = (id) => all().find((t) => t.id === id);

function changed() {
  const done = all().filter((t) => t.done).sort((a, b) => b.done - a.done).slice(KEEP_DONE);
  if (done.length) M.store.data.todo = all().filter((t) => !done.includes(t));
  M.store.save();
  for (const w of M.windows) if (w.notesView && !w.notesView.webContents.isDestroyed()) w.notesView.webContents.send('todo:changed');
}

// What's next first; without a time last; done ones after that, the latest first.
function list() {
  const order = (t) => (t.done ? 2 : t.due ? 0 : 1);
  return [...all()].sort((a, b) => order(a) - order(b) || (a.done ? b.done - a.done : a.due && b.due ? a.due - b.due : 0));
}

function add(said, { url = '', due } = {}) {
  const read = due === undefined ? parse(String(said).slice(0, 500)) : { text: String(said).slice(0, 500), due };
  if (!read.text) return null;
  const task = { id: crypto.randomUUID(), text: read.text, due: read.due, ...(isWeb(url) ? { url } : {}), done: 0, told: false };
  all().unshift(task);
  changed();
  return task;
}

function update(id, { text, done, due } = {}) {
  const t = get(id);
  if (!t) return;
  if (typeof done === 'boolean') t.done = done ? Date.now() : 0;
  if (typeof text === 'string' && text.trim() && text.trim() !== t.text) {
    const read = parse(text.slice(0, 500));
    t.text = read.text;
    if (read.due) Object.assign(t, { due: read.due, told: false });
  }
  if (due === null || Number.isFinite(due)) Object.assign(t, { due, told: false });
  changed();
}
function remove(id) {
  M.store.data.todo = all().filter((t) => (id === 'done' ? !t.done : t.id !== id));
  changed();
}

function showPanel(w = M.focusedWindow(), write = false) {
  if (!w || w.private || w.app || w.agent) w = M.browserWindow();
  if (!w || w.private) return;
  w.notesTab = 'tasks';
  if (w.notesView) w.notesView.webContents.send('todo:show', write);
  else M.toggleNotes(w);
  if (w.notesView) w.notesView.webContents.focus();
}

// Reminders: once each, also for the ones that came due while Operecs was closed.
function remind(now = Date.now()) {
  const due = all().filter((t) => t.due && t.due <= now && !t.done && !t.told);
  if (!due.length) return [];
  for (const t of due) t.told = true;
  changed();
  if (Notification.isSupported() && !process.env.OPERECS_TEST_BACKGROUND) {
    for (const t of due.slice(0, 5)) {
      const n = new Notification({ title: t.text, body: t.url ? 'Click to open the page' : 'Reminder' });
      n.on('click', () => {
        let w = M.browserWindow();
        if (!w || w.private) w = M.showBrowser();
        if (w.win.isMinimized()) w.win.restore();
        w.win.focus();
        if (t.url) M.createTab(w, t.url);
        else showPanel(w);
      });
      n.show();
    }
  }
  return due;
}

// Right-click on a page.
const menuFor = (w, tab) => (w.private || w.app || w.agent || !isWeb(tab.wc.getURL()) ? [] : [{
  label: 'Remind Me About This Page',
  submenu: tidy.snoozeTimes().map(([label, due]) => ({ label, click: () => add(tab.wc.getTitle() || tab.wc.getURL(), { url: tab.wc.getURL(), due }) })),
}]);

function init() {
  setTimeout(remind, 6000);
  setInterval(remind, 15000).unref();
}

module.exports = { add, init, list, menuFor, parse, remind, remove, showPanel, update };
