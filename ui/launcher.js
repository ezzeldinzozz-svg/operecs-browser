'use strict';

const $ = (id) => document.getElementById(id);
const api = window.browserAPI;
const GROUPS = [['task', ''], ['search', ''], ['tab', 'Open tabs'], ['note', 'Notes'], ['command', 'Commands'], ['later', 'Saved for later'], ['bookmark', 'Bookmarks'], ['history', 'History']];
const LIMIT = { tab: 5, note: 4, command: 4, later: 3, bookmark: 4, history: 6 };
let all = null;
let results = [];
let sel = 0;
let seq = 0;
let when = null; // how the text reads as a task

const found = (list, q, limit) => (list || [])
  .map((it) => ({ it, score: Math.max(palScore(it.title, q), palScore(it.sub, q) * 0.6, ...(it.keywords || []).map((k) => palScore(k, q) * 0.8)) }))
  .filter((x) => x.score > 0)
  .sort((a, b) => b.score - a.score)
  .slice(0, limit)
  .map((x) => x.it);

function row(it, i) {
  const el = document.createElement('div');
  el.className = i === sel ? 'pal-item sel' : 'pal-item';
  el.setAttribute('role', 'option');
  el.setAttribute('aria-selected', String(i === sel));
  const pi = document.createElement('span');
  pi.className = 'pi';
  if (it.icon) pi.append(Object.assign(document.createElement('img'), { src: it.icon, alt: '' }));
  else pi.innerHTML = `<svg class="ico" viewBox="0 0 16 16" aria-hidden="true">${PAL_ICONS[it.kind] || PAL_ICONS.command}</svg>`; // fixed markup
  const txt = document.createElement('div');
  txt.className = 'txt';
  txt.append(Object.assign(document.createElement('div'), { className: 't', textContent: it.title }));
  if (it.sub) txt.append(Object.assign(document.createElement('div'), { className: 's', textContent: it.sub }));
  el.append(pi, txt);
  el.addEventListener('mousemove', () => i !== sel && ((sel = i), mark()));
  el.addEventListener('click', () => run(it));
  return el;
}
function mark() {
  for (const [i, el] of [...$('list').querySelectorAll('.pal-item')].entries()) {
    el.classList.toggle('sel', i === sel);
    el.setAttribute('aria-selected', String(i === sel));
    if (i === sel) el.scrollIntoView({ block: 'nearest' });
  }
}
async function draw() {
  if (!all) return;
  const mine = ++seq;
  const text = $('q').value.trim();
  const q = text.toLowerCase();
  const past = q.length > 1 ? await api.launcherHistory(text) : [];
  when = text ? await api.launcherParse(text) : null;
  if (mine !== seq) return;
  const by = {
    tab: found(all.tabs, q, q ? LIMIT.tab : 6),
    note: found(all.notes, q, q ? LIMIT.note : 3),
    command: q ? found(all.commands, q, LIMIT.command) : [],
    later: q ? found(all.later, q, LIMIT.later) : [],
    bookmark: q ? found(all.bookmarks, q, LIMIT.bookmark) : [],
  };
  const known = new Set([...by.tab, ...by.bookmark].map((x) => x.sub));
  by.history = past.filter((x) => !known.has(x.sub)).slice(0, LIMIT.history);
  if (text) {
    by.search = [{ kind: 'search', title: text, sub: 'Search or open' }];
    const time = when.due ? new Date(when.due).toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '';
    by.task = [{ kind: 'task', title: `Add task: ${when.text}`, sub: time || 'No reminder' }];
  }
  // a sentence with a time in it is a task; otherwise what was found comes first
  const order = when && when.due ? GROUPS : [...GROUPS.slice(2), GROUPS[1], GROUPS[0]];
  results = [];
  const out = [];
  sel = 0;
  for (const [kind, label] of order) {
    const some = by[kind] || [];
    if (!some.length) continue;
    if (label) out.push(Object.assign(document.createElement('div'), { className: 'pal-sec section-label', textContent: label }));
    for (const it of some) {
      out.push(row(it, results.length));
      results.push(it);
    }
  }
  if (!out.length) out.push(Object.assign(document.createElement('div'), { className: 'pal-empty', textContent: 'Type to search, or write a task like “call Anna tomorrow at 3”.' }));
  $('list').replaceChildren(...out);
  $('list').scrollTop = 0;
}
const run = (it) => it && api.launcherRun(it.kind, it.id, $('q').value.trim());

$('q').addEventListener('input', draw);
document.addEventListener('keydown', (e) => {
  if (e.isComposing) return;
  if (e.key === 'Escape') api.launcherHide();
  else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    if (results.length) sel = (sel + (e.key === 'ArrowDown' ? 1 : results.length - 1)) % results.length;
    mark();
  } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
    if ($('q').value.trim()) api.launcherRun('task', null, $('q').value.trim());
  } else if (e.key === 'Enter') run(results[sel]);
  else return;
  e.preventDefault();
});
api.onLauncherOpen(async () => {
  $('q').value = '';
  $('q').focus();
  all = await api.launcherItems();
  draw();
});
