'use strict';

// The tools that work inside web pages: cutting out a live piece, highlighting, restyling, pointing at
// what looks wrong… One bundle (gen/page-tools.js, scripts/build.js) that lib/pagetools.js puts into a
// page the first time one is used there, so pages that need none of them pay nothing. It runs in the
// browser's own isolated world: the page neither sees it nor can call it.

const { ipc } = globalThis.operecsPage; // from capture-preload.js

const TOOLS = {
  marked: require('./marker').marked,
  marker: require('./marker').marker,
  onepane: require('./onepane').onepane,
  'piece-cut': require('./piece').cut,
  point: require('./point').point,
  fixing: require('./point').fixing,
  'piece-host': require('./piece').host,
  recorded: require('./replay').recorded,
  recorder: require('./replay').recorder,
  restyle: require('./restyle').panel,
  restyled: require('./restyle').start,
  skips: require('./video').skips,
  video: require('./video').video,
};

// Asked for an answer instead of being left to work (pagetools.ask)
const ASK = { ...require('./replay').ask, ...require('./peers').ask };

const running = new Map(); // name -> what stops it
globalThis.operecsTools = {
  ask: (name, options = {}) => ASK[name](options),
  // Starts a tool, or stops it when it is already at work (the same shortcut twice)
  start(name, options = {}) {
    if (running.has(name)) return this.stop(name);
    const stop = TOOLS[name](options, () => running.delete(name));
    if (stop) running.set(name, stop);
    return true;
  },
  stop(name) {
    if (name === 'fixing') require('./point').unfix();
    const stop = running.get(name);
    running.delete(name);
    if (typeof stop === 'function') stop();
    return false;
  },
};
ipc.on('tools:start', (_e, name, options) => globalThis.operecsTools.start(name, options));
ipc.on('tools:stop', (_e, name) => globalThis.operecsTools.stop(name));
