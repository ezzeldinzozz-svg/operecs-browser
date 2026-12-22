'use strict';

// Suggestions under the new tab's box, the same ones as the address bar's (ui/ui.js): pages from
// history and bookmarks, open tabs, answers, commands, and the search engine's if turned on.

(() => {
  const box = document.getElementById('q');
  const list = document.getElementById('nt-suggest');
  const svg = (d) => `<svg viewBox="0 0 16 16" aria-hidden="true">${d}</svg>`;
  const ICON = {
    search: svg('<circle cx="7" cy="7" r="4.25"/><path d="m13 13-2.9-2.9"/>'),
    go: svg('<path d="m4.5 11.5 7-7M5.75 4.5h5.75v5.75"/>'),
    tab: svg('<rect x="2" y="3" width="12" height="10" rx="2"/><path d="M2 6.25h12"/>'),
    star: svg('<path d="m8 2.25 1.75 3.6 3.950.55-2.87 2.770.7 3.93L8 11.23 4.47 13.1l.7-3.93L2.3 6.4l3.95-.55z"/>'),
    history: svg('<circle cx="8" cy="8" r="5.75"/><path d="M8 4.9V8l2.1 1.4"/>'),
    answer: svg('<path d="M3.5 6h9M3.5 10h9"/>'),
    command: svg('<path d="m3.25 4.75 3.25 3.25-3.25 3.25M8.25 11.25h4.5"/>'),
  };
  const isAddress = (t) => /^[a-z][\w+.-]*:\/\//i.test(t) || /^(localhost|(\d{1,3}\.){3}\d{1,3}|([\w-]+\.)+[a-z]{2,})(:\d+)?([/?#]\S*)?$/i.test(t);
  const plain = (u) => String(u || '').replace(/^https?:\/\//i, '').replace(/^www\./i, '').replace(/\/$/, '').toLowerCase();
  let rows = [];
  let at = 0;
  let typed = '';
  let seq = 0;
  let engine = '';

  function close() {
    seq++;
    rows = [];
    list.hidden = true;
    box.setAttribute('aria-expanded', 'false');
    box.removeAttribute('aria-activedescendant');
  }
  function draw() {
    list.replaceChildren(...rows.map((r, i) => {
      const el = document.createElement('div');
      el.className = i === at ? 'nts sel' : 'nts';
      el.id = `nts-${i}`;
      el.setAttribute('role', 'option');
      el.setAttribute('aria-selected', String(i === at));
      const icon = r.kind === 'typed' ? (isAddress(r.text.trim()) ? 'go' : 'search') : r.kind === 'page' ? (r.bookmarked ? 'star' : 'history') : r.kind;
      el.innerHTML = ICON[icon] || ICON.search; // fixed markup
      const side = { typed: isAddress(typed.trim()) ? '' : `Search ${engine}`, search: '', answer: 'Copy', command: 'Operecs', tab: 'Switch to tab', page: r.display }[r.kind];
      el.append(
        Object.assign(document.createElement('span'), { className: 'tt', textContent: r.label || r.title || r.text }),
        Object.assign(document.createElement('span'), { className: 'uu', textContent: side || '' }),
      );
      el.addEventListener('mousedown', (e) => {
        e.preventDefault();
        pick(r);
      });
      el.addEventListener('mousemove', () => {
        if (at === i) return;
        at = i;
        mark();
      });
      return el;
    }));
    list.hidden = !rows.length;
    box.setAttribute('aria-expanded', String(!list.hidden));
    mark();
  }
  function mark() {
    [...list.children].forEach((el, i) => {
      el.classList.toggle('sel', i === at);
      el.setAttribute('aria-selected', String(i === at));
    });
    if (rows.length) box.setAttribute('aria-activedescendant', `nts-${at}`);
  }
  async function look(inline) {
    const mine = ++seq;
    const text = typed;
    if (!text.trim()) return close();
    const res = await browserAPI.ntSuggest(text);
    if (mine !== seq || document.activeElement !== box) return;
    engine = res.engine;
    if (inline && res.inline && res.inline.toLowerCase().startsWith(text.toLowerCase())) {
      box.value = text + res.inline.slice(text.length);
      box.setSelectionRange(text.length, box.value.length);
    }
    rows = [
      { kind: 'typed', text: box.value },
      ...(res.answer ? [res.answer] : []),
      ...(res.command ? [{ kind: 'command', id: res.command.id, label: res.command.label }] : []),
      ...(res.tabs || []).map((t) => ({ kind: 'tab', ...t })),
      ...res.items.map((p) => ({ kind: 'page', ...p })),
    ].filter((r, i) => !i || !r.url || plain(r.url) !== plain(box.value));
    at = 0;
    draw();
    if (isAddress(text.trim())) return;
    const extra = await browserAPI.ntSuggestSearch(text);
    if (mine !== seq || document.activeElement !== box || !extra.length) return;
    const have = new Set(rows.map((r) => (r.text || '').toLowerCase()));
    const more = extra.filter((q) => !have.has(q.toLowerCase())).map((q) => ({ kind: 'search', text: q }));
    rows.splice(1, 0, ...more);
    if (at > 0) at += more.length;
    draw();
  }
  function pick(r) {
    if (r.kind === 'answer') {
      navigator.clipboard.writeText(r.text).catch(() => {});
      box.value = typed = r.text;
      return close();
    }
    const value = { tab: r.tabId, command: r.id, page: r.url }[r.kind] ?? r.text;
    close();
    if (r.kind === 'tab' || r.kind === 'command') box.value = typed = '';
    browserAPI.ntPick(r.kind, value);
  }

  box.addEventListener('input', (e) => {
    typed = box.value;
    look(e.inputType === 'insertText' && box.selectionStart === box.value.length); // completes only while typing on
  });
  box.addEventListener('keydown', (e) => {
    if (e.isComposing) return;
    const open = !list.hidden && rows.length;
    if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && open) {
      at = (at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length;
      const r = rows[at];
      box.value = at ? { page: r.url, tab: r.display, command: r.label, answer: r.title }[r.kind] || r.text : r.text;
      mark();
    } else if (e.key === 'Escape' && open) {
      box.value = typed;
      close();
    } else if (e.key === 'Enter') {
      if (!box.value.trim()) return;
      pick(open && at ? rows[at] : { kind: 'typed', text: box.value });
    } else if (e.key === 'Delete' && e.shiftKey && open && rows[at].kind === 'page' && !rows[at].bookmarked) {
      browserAPI.ntForget(rows[at].url);
      box.value = typed;
      look(false);
    } else if ((e.key === 'Backspace' || e.key === 'Delete') && box.value !== typed && box.selectionEnd === box.value.length && box.selectionStart < box.selectionEnd) {
      box.value = typed; // the first one only takes the completion away
      look(false);
    } else return;
    e.preventDefault();
  });
  box.addEventListener('blur', close);
})();
