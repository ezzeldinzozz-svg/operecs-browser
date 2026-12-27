'use strict';

// Record a tab, or part of it, with the tab's sound and (if wanted) your voice. The recording is
// made in the toolbar's page (ui/record.js), which outlives the pages; it asks for the tab through
// getDisplayMedia, and this answers for it. The film is written to disk as it's made, so a long
// one doesn't fill the memory, and ends up in Downloads.
// Names from main.js are reached through M (lib/context.js).

const fs = require('fs');
const path = require('path');
const { ipcMain, powerSaveBlocker, shell } = require('electron');
const { addReceived, uniqueDownloadPath } = require('./downloads');
const { awake } = require('./tabs');
const M = require('./context');

const chromeOf = (wc) => M.windows.find((w) => M.liveWindow(w) && w.chromeView.webContents === wc) || null;
const fromToolbar = (e) => (e.senderFrame && e.senderFrame === e.sender.mainFrame ? chromeOf(e.sender) : null);

// `rect`: the part to record, in the page's own points; without it, the whole tab.
async function start(w, rect = null) {
  const tab = M.activeTab(w);
  if (w.recording || !awake(tab)) return false;
  const voice = !!M.store.data.settings.recordVoice;
  const { width, height } = tab.view.getBounds();
  const rec = (w.recording = { tab, voice, fd: null, temp: '', file: '', bytes: 0, awake: powerSaveBlocker.start('prevent-display-sleep') });
  tab.wc.once('destroyed', () => stop(w));
  w.win.once('closed', () => w.recording === rec && finish(w, true, rec.type)); // what was filmed until then is kept
  try {
    if (voice && !(await M.microphoneAllowed())) rec.voice = false; // (without the voice, then: said in the toolbar)
    if (w.recording !== rec) return false;
    const said = await w.chromeView.webContents.executeJavaScript(`operecsRecorder.start(${JSON.stringify({ voice: rec.voice, noVoice: voice && !rec.voice, rect, width, height })}).then((type) => ({ type }), (e) => ({ error: e.name + ': ' + e.message }))`, true); // true: getDisplayMedia needs a click
    if (!said || !said.type) throw new Error((said && said.error) || 'There was nothing to record.');
    rec.type = said.type;
    return true;
  } catch (err) {
    console.warn('Recording:', err.message);
    finish(w, false);
    if (process.env.OPERECS_TEST_BACKGROUND) return false;
    M.dialog.showMessageBox(w.win, { type: 'warning', message: 'The recording couldn’t start', detail: err.message, buttons: ['OK'] }).catch(() => {});
    return false;
  }
}

function stop(w) {
  if (!w.recording || !M.liveWindow(w)) return;
  w.chromeView.webContents.send('record:stop');
}

function write(w, chunk) {
  const rec = w.recording;
  if (!rec || !(chunk instanceof Uint8Array)) return;
  if (rec.fd === null) {
    rec.temp = `${uniqueDownloadPath(`Recording-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}`)}.part`;
    rec.fd = fs.openSync(rec.temp, 'wx');
  }
  fs.writeSync(rec.fd, chunk);
  rec.bytes += chunk.length;
}

function finish(w, keep, type = '') {
  const rec = w.recording;
  if (!rec) return '';
  w.recording = null;
  powerSaveBlocker.stop(rec.awake);
  if (rec.fd === null) return '';
  fs.closeSync(rec.fd);
  if (!keep || !rec.bytes) {
    fs.rmSync(rec.temp, { force: true });
    return '';
  }
  const file = uniqueDownloadPath(`${path.basename(rec.temp, '.part')}.${type.startsWith('video/mp4') ? 'mp4' : 'webm'}`);
  fs.renameSync(rec.temp, file);
  if (!w.private) addReceived(file, rec.bytes, '');
  if (!process.env.OPERECS_TEST_BACKGROUND) shell.showItemInFolder(file);
  return file;
}

// The toolbar asking for the tab it was told to record, or for the microphone: nothing else.
function displayRequest(wc, callback) {
  const w = chromeOf(wc);
  if (!w) return false;
  const rec = w.recording;
  if (!rec || rec.tab.wc.isDestroyed()) callback(null);
  else callback({ video: rec.tab.wc.mainFrame, audio: rec.tab.wc.mainFrame, enableLocalEcho: true }); // you still hear it
  return true;
}
function mayUse(wc, permission) {
  const w = wc && chromeOf(wc);
  return !!w && !!w.recording && (permission === 'display-capture' || permission === 'media'); // (Electron asks for "media" for a tab's picture too)
}

const menu = (w) => (w.recording
  ? [{ label: 'Stop Recording', click: () => stop(w) }]
  : [
    { label: 'Record This Tab', click: () => start(w) },
    { label: 'Record an Area…', enabled: M.isWeb(M.activeTab(w).wc.getURL()), click: () => pickArea(w) },
    { label: 'With My Voice', type: 'checkbox', checked: !!M.store.data.settings.recordVoice, click: () => { M.store.data.settings.recordVoice = !M.store.data.settings.recordVoice; M.store.save(); } },
  ]);

// The same frame a screenshot's area is dragged with; `screenshot:rect` in lib/ipc.js comes here.
function pickArea(w) {
  const tab = M.activeTab(w);
  if (w.recording || !tab || !M.isWeb(tab.wc.getURL())) return;
  tab.recordArea = Date.now();
  tab.wc.mainFrame.send('screenshot:select-start');
}
function areaPicked(tab, rect) {
  const asked = tab.recordArea;
  tab.recordArea = 0;
  if (!asked || Date.now() - asked > 120000) return false;
  start(tab.w, rect);
  return true;
}

function init() {
  ipcMain.on('record:chunk', (e, chunk) => {
    const w = fromToolbar(e);
    if (!w || !w.recording) return;
    try {
      write(w, chunk);
    } catch (err) {
      console.warn('Recording:', err.message); // the disk is full: keep what there is
      stop(w);
    }
  });
  ipcMain.handle('record:done', (e, type) => {
    const w = fromToolbar(e);
    return w ? path.basename(finish(w, true, String(type))) : '';
  });
}

module.exports = { areaPicked, displayRequest, finish, init, mayUse, menu, pickArea, start, stop };
