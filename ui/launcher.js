'use strict';

// The search box (box.js) in a window of its own, over any app (lib/launcher.js). The window is wider
// than the card, for the look at a tab beside it; the rest of it is see-through and lets clicks pass.

const api = window.browserAPI;
const field = document.getElementById('q');
const card = document.getElementById('card');
const inside = document.createElement('div'); // the window hides, the card doesn't

const box = searchBox({ input: field, card, shell: inside, first: 'best', tabs: false, onClose: (why) => ['escape', 'said'].includes(why) && api.launcherHide() });

let through = false;
const letThrough = (on) => on !== through && api.launcherThrough((through = on));
api.onLauncherOpen(() => {
  letThrough(false);
  box.close();
  field.value = '';
  field.focus();
  box.open();
});
document.addEventListener('keydown', (e) => e.key === 'Escape' && !e.defaultPrevented && api.launcherHide());
document.addEventListener('mousemove', (e) => letThrough(!card.contains(e.target)));
document.addEventListener('mousedown', (e) => !card.contains(e.target) && api.launcherHide());
