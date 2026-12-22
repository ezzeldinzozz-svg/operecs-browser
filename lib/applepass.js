'use strict';

// Apple Passwords (iCloud Keychain) on the Mac, without an extension: macOS gives every app an
// "AutoFill → Passwords…" command that opens Apple's own picker (Touch ID included) and types what
// was picked into the focused field, web pages too. Operecs only asks for that picker; it never
// sees the list. Apple's browser extension needs an approved browser instead (HANDOFF.md).
// The command is the one AppKit puts in the Edit menu, called by its name; if a macOS version
// drops it, nothing happens. Names from main.js are reached through M (lib/context.js).

const os = require('os');
const { Menu } = require('electron');
const M = require('./context');

const COMMAND = '_handleInsertFromPasswordsCommand:';
const HEIGHT = 50; // the list with this one row (ui/autofill.css)
const supported = process.platform === 'darwin' && Number(os.release().split('.')[0]) >= 24; // macOS 15
const MANAGERS = /bitwarden|1password|dashlane|lastpass|proton pass|keeper|nordpass|enpass|roboform|icloud passwords|better passwords/i;

// Offered under sign-in fields? Until the user decides: yes, unless a password extension does that already.
function offered() {
  if (!supported) return false;
  const choice = M.store.data.settings.applePasswords;
  if (typeof choice === 'boolean') return choice;
  return !M.extensionList().some((e) => e.enabled !== false && MANAGERS.test(e.name));
}

function fill(tab) {
  if (!supported || !tab || tab.wc.isDestroyed() || tab.w.activeId !== tab.id) return false;
  M.hideAutofill(tab.w);
  tab.wc.focus(); // the page's field is typed into, not our little list
  setTimeout(() => !tab.wc.isDestroyed() && module.exports.ask(), 80);
  return true;
}

module.exports = { HEIGHT, ask: () => Menu.sendActionToFirstResponder(COMMAND), fill, offered, supported };
