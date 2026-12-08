'use strict';

// The main process is split over main.js and the files in lib/. Names a lib/ file needs from
// main.js (or from another lib/ file) are reached through this object, as M.<name>: main.js
// defines a getter for each (the generated <lib-context> block near its top), so a lib/ file can
// require this one without a circular require and always sees the current value.
module.exports = {};
