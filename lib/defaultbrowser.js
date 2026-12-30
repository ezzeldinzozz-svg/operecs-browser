'use strict';

// Is Operecs the default browser? On Windows Electron's own check (isDefaultProtocolClient) reads
// Software\Classes, but what somebody picks in Windows' Settings is kept somewhere else and only the
// system itself resolves it. So there we ask the system which app opens web links, and compare.

const fs = require('fs');

const PROTOCOLS = ['http', 'https'];

// The same file, however it is written: upper or lower case, short names, quotes
function samePath(a, b) {
  const plain = (p) => {
    const path = String(p || '').replace(/^"|"$/g, '');
    try {
      return fs.realpathSync.native(path).toLowerCase();
    } catch {
      return path.toLowerCase();
    }
  };
  return !!a && !!b && plain(a) === plain(b);
}

async function isDefault(app, { platform = process.platform, exe = process.execPath, protocols = PROTOCOLS } = {}) {
  if (platform !== 'win32') return protocols.every((p) => app.isDefaultProtocolClient(p));
  const mine = await Promise.all(protocols.map((p) =>
    app.getApplicationInfoForProtocol(`${p}://`).then((info) => samePath(info.path, exe), () => app.isDefaultProtocolClient(p)),
  ));
  return mine.every(Boolean);
}

module.exports = { isDefault, samePath };
