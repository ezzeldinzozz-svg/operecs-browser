'use strict';

// Where the mouse is over the window, for what appears when you point at it: the bookmarks bar
// "only when pointed at" and the bars of "Hide everything". The toolbar can't tell by itself:
// its empty parts drag the window, and macOS sends no mouse events for those. So while one of
// them is on, the window in front asks for the pointer a dozen times a second and tells the
// toolbar's page when it moved near the top (or away). Names from main.js are reached through M.

const { screen } = require('electron');
const M = require('./context');

const EVERY = 80;
const NEAR = 260; // below this the bars don't care, except to know it left
let timer = null;
let last = null; // { w, x, y }

const needed = () => M.store.data.settings.bookmarksBarHover === true || M.windows.some((w) => w.bare);
const tell = (w, x, y) => M.liveWindow(w) && !w.chromeView.webContents.isDestroyed() && w.chromeView.webContents.send('pointer:at', { x, y });

function look() {
  const w = M.windows.find((x) => M.liveWindow(x) && !x.app && x.win.isFocused() && !x.win.isMinimized());
  if (last && last.w !== w) {
    tell(last.w, -1, -1);
    last = null;
  }
  if (!w) return;
  const p = screen.getCursorScreenPoint();
  const b = w.win.getContentBounds();
  let [x, y] = [p.x - b.x, p.y - b.y];
  const side = M.store.data.settings.verticalTabs && x < NEAR;
  if (x < 0 || y < 0 || x >= b.width || y >= b.height || (y > NEAR && !side)) [x, y] = [-1, -1];
  if (last && last.x === x && last.y === y) return;
  last = { w, x, y };
  tell(w, x, y);
}

// Called with every layout: runs only while something needs it.
function update() {
  const on = !!M.store && needed();
  if (on === !!timer) return;
  if (on) timer = setInterval(look, EVERY);
  else {
    clearInterval(timer);
    timer = null;
    if (last) tell(last.w, -1, -1);
    last = null;
  }
}

module.exports = { update };
