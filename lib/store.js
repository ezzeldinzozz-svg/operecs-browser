'use strict';

// The profile's own file (browser-data.json): settings, permissions, downloads, the saved session and
// the rest that isn't in a file of its own. Written half a second after the last change, never in place.

const fs = require('fs');
const settings = require('./settings');

class Store {
  constructor(file) {
    this.file = file;
    this.isNew = !fs.existsSync(file); // first launch of this profile
    this.data = {
      history: [],
      permissions: {},
      downloads: [],
      session: null,
      settings: {},
      adblockAllowlist: [],
      addresses: [], // [{ id, name, organization, street, street2, city, region, postal, country, email, phone }]
      zoom: {}, // site -> zoom level (0 = 100%)
    };
    this.timer = null;
    // The previous good version is kept as .bak. If the main file is damaged, it's set aside
    // (never overwritten) and the backup is used instead of silently starting empty.
    this.recoveredFrom = null;
    for (const candidate of [file, `${file}.bak`]) {
      if (!fs.existsSync(candidate)) continue;
      try {
        Object.assign(this.data, JSON.parse(fs.readFileSync(candidate, 'utf8')));
        if (candidate !== file) this.recoveredFrom = candidate;
        break;
      } catch (err) {
        if (candidate === file) {
          const aside = `${file}.damaged-${Date.now()}`;
          fs.renameSync(file, aside);
          console.error(`Profile data was unreadable (${err.message}); kept it as ${aside}`);
          this.isNew = false;
        }
      }
    }
    // 30 minutes was the default until v0.26, saved in every profile
    if (this.data.settings.memorySaverMinutes === 30 && !this.data.sleepsSooner) this.data.settings.memorySaverMinutes = 15;
    this.data.sleepsSooner = true;
    this.data.settings = { ...settings.defaults(), ...this.data.settings };
  }
  save() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 500);
  }
  flush() {
    clearTimeout(this.timer);
    // Private-window downloads live in memory only.
    const data = { ...this.data, downloads: this.data.downloads.filter((d) => !d.private) };
    try {
      fs.writeFileSync(this.file + '.tmp', JSON.stringify(data));
      if (fs.existsSync(this.file)) fs.copyFileSync(this.file, `${this.file}.bak`);
      fs.renameSync(this.file + '.tmp', this.file);
    } catch (err) {
      console.error('Failed to save store:', err);
    }
  }
}

module.exports = { Store };
