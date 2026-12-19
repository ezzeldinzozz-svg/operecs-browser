'use strict';

// Marking up PDFs: notices when a tab shows one, hands its bytes to browser://pdf
// (pages/pdf-editor.src.js) and saves the marked copy. Names from main.js are reached through M.

const fs = require('fs');
const path = require('path');
const { fileURLToPath } = require('url');
const { dialog } = require('electron');
const { internalURL, isWeb } = require('./urls');
const M = require('./context');

const MAX = 200 * 1024 * 1024;
const docs = new Map(); // id -> { name, data, dir }; kept in memory only, the last few
let nextId = Date.now();

// After each load: is this tab a PDF? (The toolbar then shows "Mark up".)
async function check(tab) {
  const { wc } = tab;
  const url = wc.getURL();
  let pdf = false;
  if (isWeb(url) || /^file:/i.test(url)) pdf = (await wc.executeJavaScript('document.contentType').catch(() => '')) === 'application/pdf';
  if (wc.isDestroyed() || tab.wc !== wc || wc.getURL() !== url || !!tab.pdf === pdf) return;
  tab.pdf = pdf;
  M.sendTabs(tab.w);
}

function nameOf(url, disposition = '') {
  const given = /filename\*?=(?:UTF-8'')?"?([^";]+)/i.exec(disposition);
  let name = '';
  try {
    name = decodeURIComponent(given ? given[1] : new URL(url).pathname.split('/').pop());
  } catch {
    // keep the fallback
  }
  name = name.replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').trim().slice(0, 150) || 'document.pdf';
  return /\.pdf$/i.test(name) ? name : `${name}.pdf`;
}

async function open(w) {
  const tab = M.activeTab(w);
  if (!tab || !tab.pdf || tab.wc.isDestroyed()) return;
  const url = tab.wc.getURL();
  try {
    let data;
    let name;
    let dir = M.downloadDir();
    if (/^file:/i.test(url)) {
      const file = fileURLToPath(url.split('#')[0]);
      if ((await fs.promises.stat(file)).size > MAX) throw new Error('it is larger than 200 MB');
      data = await fs.promises.readFile(file);
      name = path.basename(file);
      dir = path.dirname(file);
    } else {
      // the tab's own session, so a PDF behind a sign-in opens too
      const res = await tab.wc.session.fetch(url, { credentials: 'include' });
      if (!res.ok) throw new Error(`the site answered ${res.status}`);
      if (Number(res.headers.get('content-length')) > MAX) throw new Error('it is larger than 200 MB');
      data = Buffer.from(await res.arrayBuffer());
      name = nameOf(url, res.headers.get('content-disposition') || '');
    }
    if (data.subarray(0, 1024).indexOf('%PDF') === -1) throw new Error('the site sent something else this time; download it and open the file');
    const id = String(nextId++);
    docs.set(id, { name, data, dir });
    while (docs.size > 4) docs.delete(docs.keys().next().value);
    M.createTab(w, internalURL('pdf', { id }), { after: tab });
  } catch (err) {
    dialog.showMessageBox(w.win, { type: 'warning', message: 'This PDF can’t be marked up', detail: `Operecs couldn’t read it: ${err.message}.`, buttons: ['OK'] }).catch(() => {});
  }
}

const docOf = (tab) => docs.get(new URL(tab.wc.getURL()).searchParams.get('id') || '') || null;
function load(tab) {
  const d = docOf(tab);
  return d && { name: d.name, data: d.data };
}
async function save(tab, data) {
  const d = docOf(tab);
  if (!d || !(data instanceof Uint8Array)) return null;
  const { canceled, filePath } = await dialog.showSaveDialog(tab.w.win, { defaultPath: path.join(d.dir, d.name.replace(/\.pdf$/i, ' (marked).pdf')), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (canceled || !filePath) return null;
  await fs.promises.writeFile(filePath, data);
  return path.basename(filePath);
}

module.exports = { check, docs, load, nameOf, open, save };
