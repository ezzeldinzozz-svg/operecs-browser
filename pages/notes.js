'use strict';

// The notes panel: the list, one note (write or read), and its Satchel page.
// The files themselves are handled in lib/notes.js.

const $ = (id) => document.getElementById(id);
const api = window.browserAPI;
let notes = [];
let open = null; // { file, text: as last saved, link }
let satchel = { connected: false };
let timer = 0;
let conflict = null; // what to do with each answer, while the bar asks

const ago = (t) => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? 'Just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
};
const status = (text) => ($('status').textContent = text);

// ---- the list

async function loadList() {
  [notes, satchel] = await Promise.all([api.notesList(), api.satchelState()]);
  $('from-satchel').hidden = !satchel.connected;
  drawList();
}
function drawList() {
  const words = $('find').value.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = notes.filter((n) => words.every((w) => `${n.title} ${n.text}`.toLowerCase().includes(w)));
  $('list').replaceChildren(
    ...shown.slice(0, 300).map((n) => {
      const b = Object.assign(document.createElement('button'), { className: 'item' });
      b.setAttribute('role', 'listitem');
      const t = document.createElement('b');
      t.textContent = n.title;
      const s = document.createElement('small');
      s.textContent = [ago(n.changed), n.linked && 'Satchel', n.text.replace(/[#>*`_[\]]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80)].filter(Boolean).join(' · ');
      b.append(t, s);
      b.addEventListener('click', () => openNote(n.file));
      return b;
    }),
  );
  if (!shown.length) {
    const p = Object.assign(document.createElement('p'), { className: 'none' });
    p.textContent = words.length ? 'Nothing found.' : 'No notes yet. Select text on a page, right-click and choose Add to Note, or start a new one.';
    $('list').append(p);
  }
}
$('find').addEventListener('input', drawList);
$('new').addEventListener('click', async () => {
  await openNote(await api.notesCreate('Untitled'));
  $('title').select();
});
$('folder').addEventListener('click', () => api.notesFolder());
for (const id of ['close', 'close2']) $(id).addEventListener('click', async () => (await save(), api.notesClose()));

// ---- one note

async function openNote(file) {
  await save();
  let n;
  try {
    n = await api.notesRead(file);
  } catch (err) {
    await loadList();
    return;
  }
  open = { file: n.file, text: n.text, link: n.link };
  ask(null);
  $('title').value = n.title;
  $('text').value = n.text;
  $('list-view').hidden = $('tasks-view').hidden = $('marks-view').hidden = true;
  $('note-view').hidden = false;
  status('');
  drawSatchel();
  mode(false);
  api.notesOpened(n.file);
  if (open.link && satchel.connected) {
    status('Checking Satchel…');
    api.notesSync(n.file);
  }
}
async function back() {
  await save();
  if (conflict) return;
  open = null;
  api.notesOpened('');
  $('note-view').hidden = true;
  $('list-view').hidden = false;
  loadList();
}
$('back').addEventListener('click', back);

// Saves what's typed, when nobody else changed the file meanwhile.
let saving = Promise.resolve();
function save() {
  clearTimeout(timer);
  timer = 0;
  return (saving = saving.then(async () => {
    const note = open;
    const text = $('text').value;
    if (!note || conflict || text === note.text) return;
    try {
      const r = await api.notesWrite(note.file, text, note.text);
      if (r.conflict) return void (open === note && askAboutFile(note, r.theirs));
      note.text = text;
      if (open === note && !timer) status('Saved');
    } catch (err) {
      status(`Not saved: ${err.message.replace(/^.*Error: /, '')}`);
    }
  }));
}
$('text').addEventListener('input', () => {
  if (conflict) return;
  status('');
  clearTimeout(timer);
  timer = setTimeout(save, 500);
});
addEventListener('blur', save);
document.addEventListener('visibilitychange', () => document.hidden && save());

$('title').addEventListener('change', async () => {
  if (!open) return;
  await save();
  try {
    open.file = await api.notesRename(open.file, $('title').value);
    api.notesOpened(open.file);
  } catch (err) {
    status('This name can’t be used.');
  }
  if (open) $('title').value = open.file.replace(/\.md$/i, '');
});
$('title').addEventListener('keydown', (e) => e.key === 'Enter' && $('text').focus());
$('trash').addEventListener('click', async () => {
  const { file } = open;
  open = null; // nothing typed is written back
  ask(null);
  await api.notesTrash(file);
  back();
});

// The bar that asks which text to keep
function ask(text, theirs, mine, answer) {
  conflict = text ? answer : null;
  $('ask').hidden = !text;
  $('text').readOnly = !!text;
  if (!text) return;
  $('ask-text').textContent = text;
  $('ask-theirs').textContent = theirs;
  $('ask-mine').textContent = mine;
}
$('ask-theirs').addEventListener('click', () => conflict && conflict('theirs'));
$('ask-mine').addEventListener('click', () => conflict && conflict('mine'));
function show(text) {
  open.text = text;
  if ($('text').value !== text) {
    const at = $('text').selectionStart;
    $('text').value = text;
    $('text').setSelectionRange(Math.min(at, text.length), Math.min(at, text.length));
  }
  if (!$('shown').hidden) draw();
}
function askAboutFile(note, theirs) {
  ask('Another app changed this note while you were writing.', 'Use its version', 'Keep mine', async (which) => {
    ask(null);
    if (which === 'theirs') return show(theirs);
    note.text = theirs; // written over the version just shown, nothing newer
    save();
  });
}
api.onNotesChanged(async () => {
  if (!open) return loadList();
  const note = open;
  await saving;
  let n;
  try {
    n = await api.notesRead(note.file);
  } catch {
    return; // moved or deleted elsewhere: what's here is kept and written again with the next change
  }
  if (open !== note || conflict || n.text === note.text) return;
  if ($('text').value === note.text) show(n.text);
  else if ($('text').value === n.text) note.text = n.text;
  else askAboutFile(note, n.text);
});
api.onNotesOpen((file) => openNote(file));
api.onNotesAppend((add) => {
  if (!open) return;
  const t = $('text').value;
  $('text').value = t.trim() ? `${t.replace(/\s+$/, '')}\n\n${add}` : add;
  $('text').scrollTop = $('text').scrollHeight;
  if (!$('shown').hidden) draw();
  save();
  status('Added');
});

// ---- reading: Markdown as elements (never as HTML: notes hold text from web pages)

function inline(parent, text) {
  const rule = /(`+)(.+?)\1|\*\*(.+?)\*\*|__(.+?)__|~~(.+?)~~|\*([^*\s][^*]*)\*|\b_([^_\s][^_]*)_\b|\[\[([^\][]+)\]\]|\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>)]+[^\s<>).,;:!?])/;
  for (let rest = text; rest; ) {
    const m = rule.exec(rest);
    if (!m) return parent.append(rest);
    parent.append(rest.slice(0, m.index));
    rest = rest.slice(m.index + m[0].length);
    const put = (tag, inner, deep = true) => {
      const el = document.createElement(tag);
      if (deep) inline(el, inner);
      else el.textContent = inner;
      parent.append(el);
      return el;
    };
    if (m[2] !== undefined) put('code', m[2], false);
    else if (m[3] || m[4]) put('strong', m[3] || m[4]);
    else if (m[5]) put('del', m[5]);
    else if (m[6] || m[7]) put('em', m[6] || m[7]);
    else {
      const a = put('a', m[8] || m[9] || m[10] || m[11], false);
      a.href = '#';
      const url = m[10] || m[11];
      a.title = url || `Note: ${m[8]}`;
      a.addEventListener('click', (e) => {
        e.preventDefault();
        if (url) return api.notesLink(url);
        const n = notes.find((x) => x.title.toLowerCase() === m[8].trim().toLowerCase());
        if (n) openNote(n.file);
        else status(`No note called “${m[8]}”`);
      });
    }
  }
}
function draw() {
  const out = $('shown');
  out.replaceChildren();
  const lines = $('text').value.split('\n');
  let list = null;
  const block = (tag, text) => {
    const el = document.createElement(tag);
    inline(el, text);
    out.append(el);
    return el;
  };
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    let m;
    if ((m = /^\s*(?:([-*+])|(\d+)[.)])\s+(.*)$/.exec(l))) {
      const tag = m[1] ? 'ul' : 'ol';
      if (!list || list.localName !== tag) {
        list = document.createElement(tag);
        if (m[2]) list.start = Number(m[2]);
        out.append(list);
      }
      const li = document.createElement('li');
      const todo = /^\[([ xX])\]\s+(.*)$/.exec(m[3]);
      if (todo) {
        li.className = 'todo';
        const box = Object.assign(document.createElement('input'), { type: 'checkbox', checked: todo[1] !== ' ' });
        const at = i;
        box.addEventListener('change', () => {
          if (conflict) return;
          lines[at] = lines[at].replace(/\[[ xX]\]/, box.checked ? '[x]' : '[ ]');
          $('text').value = lines.join('\n');
          save();
        });
        li.append(box, ' ');
      }
      inline(li, todo ? todo[2] : m[3]);
      list.append(li);
      continue;
    }
    list = null;
    if (/^\s*```/.test(l)) {
      const code = [];
      while (++i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i]);
      const pre = document.createElement('pre');
      pre.append(Object.assign(document.createElement('code'), { textContent: code.join('\n') }));
      out.append(pre);
    } else if ((m = /^(#{1,4})\s+(.*)$/.exec(l))) block(`h${m[1].length}`, m[2]);
    else if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(l)) out.append(document.createElement('hr'));
    else if (/^\s*>/.test(l)) {
      const quote = [l];
      while (/^\s*>/.test(lines[i + 1] || '')) quote.push(lines[++i]);
      block('blockquote', quote.map((q) => q.replace(/^\s*>\s?/, '')).join('\n')).style.whiteSpace = 'pre-line';
    } else if (l.trim()) {
      const para = [l];
      while (lines[i + 1] && lines[i + 1].trim() && !/^\s*([-*+]\s|\d+[.)]\s|>|#{1,4}\s|```)/.test(lines[i + 1])) para.push(lines[++i]);
      block('p', para.join('\n')).style.whiteSpace = 'pre-line';
    }
  }
}
function mode(reading) {
  $('mode').textContent = reading ? 'Write' : 'Read';
  $('mode').setAttribute('aria-pressed', String(reading));
  $('text').hidden = reading;
  $('shown').hidden = !reading;
  if (reading) draw();
}
$('mode').addEventListener('click', () => mode($('shown').hidden));

// ---- Satchel

function drawSatchel() {
  const b = $('satchel');
  b.hidden = !satchel.connected;
  b.textContent = open && open.link ? `Satchel: ${open.link.project}` : 'Send to Satchel…';
  b.title = open && open.link ? 'Linked: changes go both ways. Click to unlink.' : 'Keep this note in step with a page in Satchel';
}
api.onNotesSynced((r) => {
  if (!open || r.file !== open.file) return;
  if (r.state === 'conflict') {
    return ask('This note and its Satchel page both changed.', 'Use Satchel’s', 'Keep mine', (which) => {
      ask(null);
      status('Updating…');
      api.notesSync(open.file, which);
    });
  }
  if (r.state === 'gone') {
    open.link = null;
    api.notesUnlink(open.file);
    drawSatchel();
    return status('Its Satchel page is gone; the note stays.');
  }
  status({ same: 'In step with Satchel', sent: 'Sent to Satchel', received: 'Updated from Satchel', offline: 'Satchel can’t be reached; it will follow later', error: r.error, none: '' }[r.state] || '');
});

// A small list to pick from; resolves to the choice, or null
function pick(title, load, { fresh = false, note = '' } = {}) {
  return new Promise((resolve) => {
    const done = (v) => {
      $('pick').onclose = null;
      if ($('pick').open) $('pick').close();
      resolve(v);
    };
    $('pick-title').textContent = title;
    $('pick-note').textContent = note;
    $('pick-new').hidden = !fresh;
    $('pick-name').value = '';
    $('pick-list').textContent = 'Loading…';
    $('pick').onclose = () => done(null);
    $('pick-cancel').onclick = () => done(null);
    $('pick-new').onsubmit = (e) => {
      e.preventDefault();
      if ($('pick-name').value.trim()) done($('pick-name').value.trim());
    };
    $('pick').showModal();
    load().then(
      (items) => {
        $('pick-list').replaceChildren(
          ...items.map((x) => {
            const b = Object.assign(document.createElement('button'), { className: 'item', type: 'button', textContent: x });
            b.addEventListener('click', () => done(x));
            return b;
          }),
        );
        if (!items.length) $('pick-list').textContent = 'Nothing here yet.';
      },
      (err) => ($('pick-list').textContent = err.message.replace(/^.*Error: /, '')),
    );
  });
}
$('satchel').addEventListener('click', async () => {
  const note = open;
  if (note.link) {
    await api.notesUnlink(note.file);
    note.link = null;
    drawSatchel();
    return status('Unlinked. The note and the page both stay.');
  }
  await save();
  const project = await pick('Send to which project?', api.satchelProjects, { fresh: true, note: 'AI tools connected to your Satchel can read what you send.' });
  if (!project || open !== note) return;
  status('Sending…');
  try {
    note.link = await api.notesToSatchel(note.file, project);
    status('Sent to Satchel');
  } catch (err) {
    status(err.message.replace(/^.*Error: /, ''));
  }
  drawSatchel();
});
$('from-satchel').addEventListener('click', async () => {
  const project = await pick('Open from which project?', api.satchelProjects);
  const page = project && (await pick(project, () => api.satchelPages(project)));
  if (!page) return;
  try {
    openNote(await api.satchelOpen(project, page));
  } catch (err) {
    await pick('Satchel', () => Promise.reject(err));
  }
});

addEventListener('DOMContentLoaded', async () => { // tasks-panel.js is there too by then
  // the panel's other parts (tasks-panel.js, marks-panel.js); they don't wait for the notes to be read
  const part = await api.todoTab();
  if (part !== 'notes') return void (await half(part, true), loadList());
  await loadList();
  const last = await api.notesCurrent();
  if (last) openNote(last);
});
