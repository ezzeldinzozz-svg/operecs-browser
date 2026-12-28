'use strict';

// The new tab's box: the one search box (ui/box.js), the same as the address bar. A click shows what it
// has before you type; so does ⌘K, which then does what fits best on Enter, as it does anywhere else.

(() => {
  const form = document.getElementById('f');
  const field = document.getElementById('q');
  const box = searchBox({
    input: field,
    card: document.getElementById('nt-box'),
    onOpen: () => (form.classList.add('open'), livingBlocks.box(true)),
    onClose: () => (form.classList.remove('open'), livingBlocks.box(false)),
    onDone: (row) => !['go', 'page', 'search', 'later'].includes(row.kind) && (field.value = ''), // (this page stays)
  });
  field.addEventListener('click', () => !box.on && box.open({ text: field.value }));
  field.addEventListener('blur', () => box.close());
  browserAPI.onBoxOpen(() => {
    if (box.on) return box.close();
    field.focus();
    box.open({ first: 'best', text: field.value });
  });
})();
