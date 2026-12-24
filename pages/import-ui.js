'use strict';

// The "import from another browser" list on browser://import (the Welcome page has its own).
// Each browser found on this computer gets a row: what to bring (bookmarks, history, sign-ins)
// and an Import button. lib/importer.js does the work; nothing leaves this computer.

/* exported renderImport */
async function renderImport(box) {
  const sources = await browserAPI.importSources();
  box.textContent = '';
  if (!sources.length) {
    const p = document.createElement('p');
    p.className = 'hint';
    p.textContent = 'No other browsers were found on this computer.';
    box.append(p);
  }
  const parts = [
    ['bookmarks', 'Bookmarks'],
    ['history', 'History'],
    ['cookies', 'Sign-ins'],
  ];
  for (const s of sources) {
    const row = document.createElement('div');
    row.className = 'import-row';
    const name = document.createElement('div');
    name.className = 'import-name';
    name.textContent = s.name;
    const checks = document.createElement('div');
    checks.className = 'import-parts';
    const boxes = {};
    for (const [key, label] of parts) {
      if (!s.has[key]) continue;
      const l = document.createElement('label');
      l.className = 'check';
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.checked = true;
      boxes[key] = c;
      l.append(c, ` ${label}`);
      checks.append(l);
    }
    const button = document.createElement('button');
    button.textContent = 'Import';
    const result = document.createElement('p');
    result.className = 'hint import-result';
    if (s.spaces) checks.append(Object.assign(document.createElement('span'), { className: 'hint', textContent: 'with favorites and spaces' }));
    const note = document.createElement('p');
    note.className = 'hint import-note';
    if (s.has.cookies && s.keychain) {
      note.textContent = `For sign-ins, macOS asks once to let Operecs use “${s.keychain}”. Choose Allow.`;
    } else if (s.kind === 'safari') {
      note.textContent = 'Safari’s sign-ins can’t be imported. Reading its bookmarks and history needs Full Disk Access.';
    }
    button.addEventListener('click', async () => {
      const what = Object.fromEntries(Object.entries(boxes).map(([k, c]) => [k, c.checked]));
      if (!Object.values(what).some(Boolean)) return;
      button.disabled = true;
      result.textContent = 'Importing…';
      try {
        const r = await browserAPI.runImport(s.id, what);
        showResult(result, r);
      } catch (err) {
        result.textContent = `Import failed: ${err.message}`;
      } finally {
        button.disabled = false;
      }
    });
    const head = document.createElement('div');
    head.className = 'import-head';
    head.append(name, checks, button);
    row.append(head);
    if (note.textContent) row.append(note);
    row.append(result);
    box.append(row);
  }
  // any browser: an exported bookmarks file
  const file = document.createElement('div');
  file.className = 'import-row';
  const fileHead = document.createElement('div');
  fileHead.className = 'import-head';
  const fileName = document.createElement('div');
  fileName.className = 'import-name';
  fileName.textContent = 'A bookmarks file';
  const fileHint = document.createElement('div');
  fileHint.className = 'import-parts hint';
  fileHint.textContent = 'HTML, exported from any browser';
  const fileButton = document.createElement('button');
  fileButton.textContent = 'Choose…';
  const fileResult = document.createElement('p');
  fileResult.className = 'hint import-result';
  fileButton.addEventListener('click', async () => {
    try {
      const r = await browserAPI.importBookmarks('html');
      if (r) fileResult.textContent = r.count ? `Imported ${r.count} bookmarks from ${r.from}.` : `No bookmarks found in ${r.from}.`;
    } catch (err) {
      fileResult.textContent = `Import failed: ${err.message}`;
    }
  });
  fileHead.append(fileName, fileHint, fileButton);
  file.append(fileHead, fileResult);
  box.append(file);
}

function showResult(el, r) {
  el.textContent = '';
  const done = [];
  const failed = [];
  const plural = (n, one, many) => `${n.toLocaleString()} ${n === 1 ? one : many}`;
  if (r.bookmarks) r.bookmarks.error ? failed.push(['Bookmarks', r.bookmarks]) : done.push(plural(r.bookmarks.count, 'bookmark', 'bookmarks'));
  if (r.history) r.history.error ? failed.push(['History', r.history]) : done.push(plural(r.history.count, 'history entry', 'history entries'));
  if (r.cookies) r.cookies.error ? failed.push(['Sign-ins', r.cookies]) : done.push(plural(r.cookies.count, 'sign-in cookie', 'sign-in cookies'));
  const lines = [];
  if (done.length) lines.push(`Imported ${done.join(', ')} from ${r.from}.`);
  if (r.cookies && !r.cookies.error && r.cookies.skipped) lines.push(`${r.cookies.skipped.toLocaleString()} cookies couldn’t be read and were skipped.`);
  for (const [label, f] of failed) lines.push(`${label}: ${f.error}`);
  if (!lines.length) lines.push(`Nothing to import from ${r.from}.`);
  el.textContent = lines.join(' ');
  if (failed.some(([, f]) => f.needsAccess)) {
    const b = document.createElement('button');
    b.className = 'import-access';
    b.textContent = 'Open Full Disk Access settings';
    b.addEventListener('click', () => browserAPI.openFullDiskAccess());
    el.append(document.createElement('br'), b);
  }
}
