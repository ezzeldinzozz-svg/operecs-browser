'use strict';

// The search box (box.js) in the toolbar, in its two places: the address bar, which opens into a card
// where it stands, and ⌘K, for which the box comes out of the address bar into the middle of the window.

// ---------------------------------------------------------------- the address bar

const bar = searchBox({
  input: address,
  card: $('suggest'),
  engine: true,
  below: () => $('toolbar').getBoundingClientRect().bottom + 10,
  onOpen() {
    $('omnibox').classList.add('open');
    setOverlay();
  },
  onClose(why, text) {
    $('omnibox').classList.remove('open');
    setOverlay();
    if (why === 'escape' && !text.trim()) address.blur(); // nothing typed: one Esc is enough
  },
  onDone: () => address.blur(),
});
const closeSuggest = () => bar.close();

function leaveAddressBar() {
  getSelection().removeAllRanges();
  bar.close();
  address.value = shownUrl;
}
address.addEventListener('focus', () => address.select());
address.addEventListener('blur', leaveAddressBar);
address.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || e.defaultPrevented || bar.on) return;
  address.value = shownUrl;
  address.blur();
});
// (a click, or ⌘L; a new tab that only puts the keyboard here opens nothing)
address.addEventListener('click', () => !bar.on && address.value === shownUrl && bar.open());
api.onFocusAddress((open) => {
  closePalette();
  address.focus();
  address.select();
  if (open && !bar.on) bar.open();
});
address.addEventListener('focus', () => setBarePeek(true));
address.addEventListener('blur', () => setTimeout(() => !bareBusy() && setBarePeek(false), 150));
// While the card is open the toolbar covers the page, so a click "on the page" lands here.
document.addEventListener('mousedown', (e) => {
  if (!bar.on || $('omnibox').contains(e.target)) return;
  leaveAddressBar();
  address.blur();
});
window.addEventListener('blur', () => bar.on && leaveAddressBar());

// ---------------------------------------------------------------- ⌘K

const FIND_ANYTHING = $('pal-input').placeholder;
const pal = searchBox({
  input: $('pal-input'),
  card: $('pal-box'),
  shell: $('palette'),
  first: 'best',
  onOpen: () => setOverlay(),
  onClose() {
    fly(false);
    setOverlay();
  },
});

// Out of the address bar and back into it. The field in the toolbar is empty meanwhile: it's the same box.
function fly(out) {
  document.body.classList.toggle('box-out', out);
  if (calm.matches || document.body.classList.contains('app')) return;
  const box = $('pal-box');
  const to = box.getBoundingClientRect();
  const hidden = document.body.classList.contains('bare') && !document.body.classList.contains('bare-peek');
  const from = hidden ? { left: innerWidth / 2 - 240, top: -48, width: 480, height: 30 } : $('omnibox').getBoundingClientRect();
  const there = { translate: `${from.left + from.width / 2 - to.left - to.width / 2}px ${from.top - to.top}px`, width: `${from.width}px`, borderRadius: '8px' };
  const here = { translate: '0 0', width: `${to.width}px`, borderRadius: '18px' };
  const move = { duration: out ? 460 : 120, easing: out ? SPRING : 'ease-in' };
  box.animate(out ? [there, here] : [here, { ...there, opacity: 0.3 }], move);
  const field = box.querySelector('.bx-field');
  const tall = `${field.offsetHeight}px`;
  if (out) field.animate([{ height: `${from.height}px` }, { height: tall }], move);
}

function openPalette(only = '') {
  if (pal.on) return $('pal-input').focus();
  const text = bar.on ? bar.typed : ''; // what you were typing in the address bar comes along
  leaveAddressBar();
  address.blur();
  $('pal-input').value = text;
  $('pal-input').placeholder = only ? 'Search open tabs' : FIND_ANYTHING;
  const ready = pal.open({ text, only });
  fly(true);
  $('pal-input').focus();
  return ready;
}
const closePalette = () => pal.close();

$('pal-input').addEventListener('blur', () => setTimeout(() => pal.on && !$('palette').contains(document.activeElement) && closePalette(), 120));
$('palette').addEventListener('mousedown', (e) => e.target === $('palette') && closePalette());
api.onPaletteShow((only) => (pal.on ? closePalette() : openPalette(only)));
