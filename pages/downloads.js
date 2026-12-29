'use strict';

const list = document.getElementById('list');
let last = '';

function size(bytes) {
  if (!bytes) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  return `${(bytes / 1024 ** i).toFixed(i ? 1 : 0)} ${units[i]}`;
}

// "2.4 MB/s · 3 min left"
function speedText(d) {
  if (!d.speed) return '';
  const rate = d.speed >= 1048576 ? `${(d.speed / 1048576).toFixed(1)} MB/s` : `${Math.max(1, Math.round(d.speed / 1024))} KB/s`;
  const s = d.secondsLeft;
  const left = s == null ? '' : s < 60 ? `${Math.max(1, s)} s left` : s < 3600 ? `${Math.round(s / 60)} min left` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min left`;
  return [rate, left].filter(Boolean).join(' · ');
}

function status(d) {
  switch (d.state) {
    case 'progressing': {
      const of = d.total ? ` of ${size(d.total)}` : '';
      const pct = d.total ? ` · ${Math.floor((d.received / d.total) * 100)}%` : '';
      return [`${d.paused ? 'Paused · ' : ''}${size(d.received)}${of}${pct}`, speedText(d)].filter(Boolean).join(' · ');
    }
    case 'completed':
      return `Completed · ${size(d.received)}`;
    case 'dangerous':
      return `Not kept yet. ${d.wrong || 'This type of file can run commands.'}`;
    case 'cancelled':
      return d.discarded ? 'Discarded' : 'Cancelled';
    default:
      return 'Failed';
  }
}

function button(label, onClick) {
  const b = document.createElement('button');
  b.textContent = label;
  b.addEventListener('click', onClick);
  return b;
}

const q = document.getElementById('q');
q.addEventListener('input', () => refresh());

function problem(text) {
  document.getElementById('problem').hidden = !text;
  document.getElementById('problem').textContent = text;
}

async function refresh() {
  const all = await browserAPI.getDownloads();
  const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
  const items = all.filter((d) => words.every((w) => `${d.filename} ${d.url}`.toLowerCase().includes(w)));
  document.getElementById('bar').hidden = !all.length;
  // only progress changed: update the text in place, so buttons keep their place and focus
  const snapshot = JSON.stringify([words, items.map(({ received, total, speed, secondsLeft, ...d }) => ({ ...d, url: d.url }))]);
  if (snapshot === last) {
    for (const d of items) {
      const u = list.querySelector(`[data-id="${CSS.escape(String(d.id))}"] .u`);
      const text = `${status(d)} · ${d.url}`;
      if (u && u.textContent !== text) u.textContent = text;
    }
    return;
  }
  last = snapshot;

  list.textContent = '';
  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty';
    empty.textContent = words.length ? 'No matches.' : 'No downloads yet.';
    list.append(empty);
    return;
  }
  for (const d of items) {
    const row = document.createElement('div');
    row.className = 'row';
    row.dataset.id = d.id;

    const main = document.createElement('div');
    main.className = 'main';
    const t = document.createElement('div');
    t.className = 't';
    t.textContent = d.filename;
    if (d.state !== 'completed') t.classList.add('muted');
    const u = document.createElement('div');
    u.className = 'u';
    u.textContent = `${status(d)} · ${d.url}`;
    u.title = d.url;
    main.append(t, u);
    row.append(main);

    if (d.state === 'progressing') {
      row.append(
        button(d.paused ? 'Resume' : 'Pause', () => browserAPI.pauseDownload(d.id)),
        button('Cancel', () => browserAPI.cancelDownload(d.id)),
      );
    } else if (d.state === 'dangerous') {
      row.append(
        button('Keep', () => browserAPI.decideDownload(d.id, 'keep')),
        button('Discard', () => browserAPI.decideDownload(d.id, 'discard')),
      );
    } else if (d.state === 'completed') {
      row.append(
        button('Open', async () => {
          const error = await browserAPI.openDownload(d.id);
          problem(error ? `“${d.filename}” couldn’t be opened. It may have been moved or deleted.` : '');
        }),
        button('Show in folder', () => browserAPI.showDownload(d.id)),
      );
    } else if (!d.discarded) {
      row.append(button('Retry', () => browserAPI.retryDownload(d.id)));
    }
    if (d.state !== 'progressing' && d.state !== 'dangerous') {
      const x = button('\u00D7', () => browserAPI.removeDownloadEntry(d.id).then(refresh));
      x.title = 'Remove from the list';
      x.setAttribute('aria-label', `Remove ${d.filename} from the list`);
      row.append(x);
    }
    list.append(row);
  }
}

document.getElementById('clear').addEventListener('click', async () => {
  await browserAPI.clearDownloads();
  refresh();
});
refresh();
setInterval(refresh, 500);
