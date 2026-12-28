'use strict';

// The routine that is on (lib/routines.js) as a small button in the toolbar: its name, and a row of
// blocks that fills until it is over. A task being recorded or repeated (lib/replay.js) shows here too.

const routineNow = (() => {
  const BLOCKS = 8;
  const b = document.getElementById('routine');
  const row = el('span', 'rt-blocks');
  for (let i = 0; i < BLOCKS; i++) row.append(el('i'));
  const name = el('span', 'rt-name');
  const till = el('span', 'rt-till');
  b.append(row, name, till);
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', () => (task ? api.stopReplay() : api.routineMenu()));
  b.addEventListener('contextmenu', (e) => { e.preventDefault(); if (!task) api.routineMenu(); });
  let on = null;
  let task = null;
  let ticking = null;
  const time = (t) => new Date(t).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

  function fill() {
    if (!on || task) return;
    const part = on.until ? Math.min(1, (Date.now() - on.since) / (on.until - on.since)) : 1;
    const full = part * BLOCKS;
    [...row.children].forEach((x, i) => {
      x.className = i < Math.floor(full) ? 'full' : i === Math.floor(full) ? 'part' : '';
    });
  }
  function show(routine, replay) {
    const was = b.hidden ? null : task || (on && on.id);
    on = routine || null;
    task = replay ? (replay.recording ? 'recording' : 'playing') : null;
    b.hidden = !on && !task;
    clearInterval(ticking);
    if (b.hidden) return;
    b.className = task || '';
    name.textContent = task === 'recording' ? 'Recording a task' : task === 'playing' ? 'Repeating a task' : on.name;
    till.textContent = task ? 'Stop' : on.until ? time(on.until) : 'Started';
    b.title = task ? (task === 'recording' ? 'Finish the recording' : 'Stop here') : `${on.says}${on.until ? `, until ${time(on.until)}` : ''}${on.more ? ` (and ${on.more} more)` : ''}`;
    b.ariaLabel = task ? `${name.textContent}. Stop` : `Routine: ${on.name}. ${b.title}`;
    for (const x of task ? row.children : []) x.className = '';
    fill();
    ticking = setInterval(fill, 20000);
    if (was !== (task || (on && on.id)) && !calm.matches) {
      b.animate([{ opacity: 0, transform: 'scale(0.86)' }, { opacity: 1, transform: 'none' }], { duration: 420, easing: SPRING });
      if (!task) [...row.children].forEach((x, i) => x.animate([{ transform: 'scale(0)', background: 'var(--violet)' }, { transform: 'scale(1)', background: 'var(--violet)', offset: 0.6 }, {}], { duration: 520, delay: 60 + i * 45, easing: 'ease-out', fill: 'backwards' }));
    }
  }
  return { show };
})();
