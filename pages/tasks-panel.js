'use strict';

// The Tasks part of the notes panel (lib/todo.js), and changing between its parts. Uses $ and api from notes.js.

const NOTE_X = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8"/></svg>';
for (const id of ['close', 'close2', 'close3', 'close4']) $(id).innerHTML = NOTE_X;
$('back').innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.75 3.750 5.500 8l4.250 4.250"/></svg>';
for (const id of ['close3', 'close4']) $(id).addEventListener('click', () => api.notesClose());

async function half(name, write = false) {
  if (name !== 'notes' && !$('note-view').hidden) await back(); // saves the open note
  $('note-view').hidden = true;
  $('list-view').hidden = name !== 'notes';
  $('tasks-view').hidden = name !== 'tasks';
  $('marks-view').hidden = name !== 'marks';
  api.todoTab(name);
  if (name === 'tasks') {
    await drawTasks();
    if (write) $('task').focus();
  }
  if (name === 'marks') drawMarks(true);
}
for (const b of document.querySelectorAll('[data-half]')) b.addEventListener('click', () => half(b.dataset.half, true));

const startOf = (t) => new Date(t).setHours(0, 0, 0, 0);
function whenText(due) {
  const days = Math.round((startOf(due) - startOf(Date.now())) / 86400000);
  const time = new Date(due).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const day = days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : days === -1 ? 'Yesterday' : new Date(due).toLocaleDateString(undefined, { weekday: days > 1 && days < 7 ? 'long' : undefined, ...(days > 1 && days < 7 ? {} : { day: 'numeric', month: 'short' }) });
  return `${day}, ${time}`;
}

function taskRow(t) {
  const row = document.createElement('div');
  row.className = t.done ? 'task done' : 'task';
  row.setAttribute('role', 'listitem');
  const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: !!t.done });
  box.setAttribute('aria-label', `Done: ${t.text}`);
  box.addEventListener('change', () => api.todoUpdate(t.id, { done: box.checked }));
  const what = Object.assign(document.createElement('input'), { className: 'what', type: 'text', value: t.text, spellcheck: false, title: t.text });
  what.setAttribute('aria-label', 'Task');
  what.addEventListener('change', () => api.todoUpdate(t.id, { text: what.value }));
  what.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) what.blur();
    if (e.key === 'Escape') {
      what.value = t.text;
      what.blur();
    }
  });
  const main = document.createElement('div');
  main.className = 'main';
  main.append(what);
  const under = document.createElement('small');
  if (t.due && !t.done) under.append(Object.assign(document.createElement('span'), { textContent: whenText(t.due), className: t.due < Date.now() ? 'late' : '' }));
  if (t.url) {
    const a = Object.assign(document.createElement('a'), { href: t.url, textContent: new URL(t.url).hostname.replace(/^www\./, '') });
    a.addEventListener('click', (e) => {
      e.preventDefault();
      api.notesLink(t.url);
    });
    under.append(a);
  }
  if (under.childNodes.length) main.append(under);
  const x = Object.assign(document.createElement('button'), { className: 'x', innerHTML: NOTE_X }); // fixed markup
  x.setAttribute('aria-label', `Delete: ${t.text}`);
  x.addEventListener('click', () => api.todoRemove(t.id));
  row.append(box, main, x);
  return row;
}

async function drawTasks() {
  if ($('tasks-view').hidden) return;
  const typing = document.activeElement && document.activeElement.classList.contains('what');
  if (typing) return; // drawn again when it's finished
  const tasks = await api.todoList();
  const end = startOf(Date.now()) + 86400000;
  const groups = [
    ['Now', tasks.filter((t) => !t.done && t.due && t.due < Date.now())],
    ['Today', tasks.filter((t) => !t.done && t.due && t.due >= Date.now() && t.due < end)],
    ['Later', tasks.filter((t) => !t.done && t.due >= end)],
    ['Any time', tasks.filter((t) => !t.done && !t.due)],
    ['Finished', tasks.filter((t) => t.done).slice(0, 20)],
  ];
  const out = [];
  for (const [name, some] of groups) {
    if (!some.length) continue;
    out.push(Object.assign(document.createElement('h2'), { textContent: name }), ...some.map(taskRow));
  }
  if (!out.length) out.push(Object.assign(document.createElement('p'), { className: 'none', textContent: 'Nothing to do. Write a task the way you’d say it, with a day and time if you like.' }));
  $('tasks').replaceChildren(...out);
  $('clear-done').hidden = !tasks.some((t) => t.done);
}

let asked = 0;
$('task').addEventListener('input', async () => {
  const n = ++asked;
  const read = $('task').value.trim() ? await api.todoParse($('task').value) : { due: null };
  if (n !== asked) return;
  $('task-when').textContent = read.due ? `“${read.text}” · ${whenText(read.due)}` : '';
  $('task-when').classList.toggle('set', !!read.due);
});
$('task-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const said = $('task').value.trim();
  if (!said) return;
  asked++;
  $('task').value = '';
  $('task-when').textContent = '';
  await api.todoAdd(said);
});
$('clear-done').addEventListener('click', () => api.todoRemove('done'));
document.addEventListener('focusout', (e) => e.target.classList.contains('what') && setTimeout(drawTasks));
api.onTodoChanged(drawTasks);
api.onTodoShow((write) => half('tasks', write));
setInterval(drawTasks, 60000); // "Today" turns into "Now"
