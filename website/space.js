'use strict';

// The part behind the # is the key to the space. Browsers never send it to a server; it is only handed
// on to the app here.
const key = /^#[\w-]{43}$/.test(location.hash) ? location.hash : '';
if (key) document.getElementById('open').href = `operecs://space${key}`;
else {
  document.getElementById('open').remove();
  document.getElementById('lede').textContent = 'This link isn\u2019t whole: its last part is missing. Ask for it again, or copy all of it.';
}
