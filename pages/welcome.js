'use strict';

const $ = (id) => document.getElementById(id);

async function refreshDefault() {
  const { supported, isDefault } = await browserAPI.getDefaultBrowser();
  $('default-status').textContent = !supported
    ? 'Available in the installed app.'
    : isDefault
      ? 'Operecs is your default browser.'
      : 'Links you open in other apps will open here.';
  $('default-set').hidden = !supported || isDefault;
}

async function init() {
  const s = await browserAPI.getSettings();
  for (const e of s.searchEngines) $('engine').append(new Option(e.name, e.id));
  $('engine').value = s.searchEngine;
  $('adblock').checked = s.adblock;
  $('tpc').checked = s.blockThirdPartyCookies;

  renderImport(document.getElementById('import-list'));
  refreshDefault();
}

$('default-set').addEventListener('click', async () => {
  await browserAPI.setDefaultBrowser();
  setTimeout(refreshDefault, 1500);
});
window.addEventListener('focus', refreshDefault);
$('engine').addEventListener('change', () => browserAPI.setSetting('searchEngine', $('engine').value));
$('adblock').addEventListener('change', () => browserAPI.setSetting('adblock', $('adblock').checked));
$('tpc').addEventListener('change', () => browserAPI.setSetting('blockThirdPartyCookies', $('tpc').checked));
$('start').addEventListener('click', () => browserAPI.go('browser://newtab'));

init();
