'use strict';

const $ = (id) => document.getElementById(id);
window.browserAPI.onPeek(({ host, title }) => {
  $('host').textContent = host;
  $('title').textContent = title;
});
$('keep').addEventListener('click', () => window.browserAPI.peekDo('keep'));
$('close').addEventListener('click', () => window.browserAPI.peekDo('close'));
