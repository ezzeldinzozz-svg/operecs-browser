'use strict';

// Web apps: sites installed to open in their own window, and Operecs running in the background
// for them.
//
// An app window is a normal Operecs window (createWindow({ app })) with one tab and a slim bar
// instead of tabs and address bar, so menus, find, permissions, sign-in popups, error pages and
// extensions all work as in a tab. Links that ask for a new tab open in a browser window
// (createTab in main.js). App windows aren't part of the saved session.
//
// Electron has no push service, so a site can only notify while its page is open. An app can
// therefore keep running: closing its window hides it, and Operecs can start with the computer
// (hidden) and open those apps.

const { app, dialog, Menu, nativeImage, shell, Tray } = require('electron');
const { execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { awake } = require('./tabs');
const M = require('./context');

const { isWeb, siteOf } = require('./urls');

const isMac = process.platform === 'darwin';
const isWin = process.platform === 'win32';
const MAX_ICON = 2 * 1024 * 1024;

const list = () => M.store.data.settings.installedApps || [];
const find = (id) => list().find((a) => a.id === id) || null;
const save = () => {
  M.store.save();
  M.sendAll();
};
const windowOf = (a) => M.windows.find((w) => w.app && w.app.id === a.id && !w.win.isDestroyed()) || null;

// ---------------------------------------------------------------- what the site says it is

const MAX_MANIFEST = 512 * 1024;
async function limited(res, max) {
  if (!res.ok || Number(res.headers.get('content-length')) > max) return null;
  const buf = Buffer.from(await res.arrayBuffer());
  return buf.length <= max ? buf : null;
}

const clean = (text, max) =>
  String(text || '')
    .replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, ' ') // no line breaks or text-direction tricks
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

// Name, first page, scope and icon addresses from the manifest, else from the page.
async function describe(tab) {
  const url = tab.wc.getURL();
  const origin = M.originOf(url);
  const info = { name: M.siteName(siteOf(url), tab.wc.getTitle()), url, origin, scope: `${origin}/`, icons: [] };
  const page = await tab.wc
    .executeJavaScriptInIsolatedWorld(1203, [
      {
        code: `({
          manifest: document.querySelector('link[rel~="manifest"]')?.href || '',
          name: document.querySelector('meta[name="apple-mobile-web-app-title"], meta[name="application-name"]')?.content || '',
          icons: [...document.querySelectorAll('link[rel="apple-touch-icon"], link[rel="apple-touch-icon-precomposed"], link[rel~="icon"]')].slice(0, 20)
            .map((l) => ({ src: l.href, size: parseInt(l.sizes?.value) || (/apple/.test(l.rel) ? 180 : 16) })),
        })`,
      },
    ])
    .catch(() => null);
  if (page) {
    if (page.name) info.name = clean(page.name, 60) || info.name;
    info.icons.push(...page.icons);
  }
  if (page && isWeb(page.manifest)) {
    try {
      const buf = await limited(await tab.w.ses.fetch(page.manifest, { signal: AbortSignal.timeout(8000) }), MAX_MANIFEST);
      const m = JSON.parse(buf.toString('utf8'));
      info.name = clean(m.short_name || m.name, 60) || info.name;
      const start = new URL(String(m.start_url || url), page.manifest).href;
      if (M.originOf(start) === origin) info.url = start; // a manifest can't send the app to another site
      const scope = new URL(String(m.scope || '.'), start).href;
      if (M.originOf(scope) === origin) info.scope = scope;
      for (const i of Array.isArray(m.icons) ? m.icons.slice(0, 30) : []) {
        if (i && i.src && !/monochrome/.test(i.purpose || '')) {
          info.icons.push({ src: new URL(String(i.src), page.manifest).href, size: Math.max(0, ...String(i.sizes || '').split(/\s+/).map((s) => parseInt(s) || 0)) + (/maskable/.test(i.purpose || '') ? 0 : 1) });
        }
      }
    } catch (err) {
      console.warn('Web app manifest:', err.message); // the page's own name and address will do
    }
  }
  return info;
}

// The biggest icon that can be read, as a square PNG (SVG icons can't be decoded here).
async function bestIcon(info, ses, fallback) {
  for (const i of info.icons.sort((a, b) => b.size - a.size).slice(0, 8)) {
    if (!isWeb(i.src)) continue;
    try {
      const buf = await limited(await ses.fetch(i.src, { signal: AbortSignal.timeout(8000) }), MAX_ICON);
      const img = buf ? nativeImage.createFromBuffer(buf) : null;
      if (img && !img.isEmpty() && img.getSize().width >= 32) return img;
    } catch {
      // try the next one
    }
  }
  const img = fallback ? nativeImage.createFromDataURL(fallback) : null;
  return img && !img.isEmpty() ? img : null;
}

// ---------------------------------------------------------------- icon files and launchers

const iconDir = () => path.join(app.getPath('userData'), 'app-icons');
const iconPng = (a) => path.join(iconDir(), `${a.id}.png`);
const iconFile = (a) => (isWin ? path.join(iconDir(), `${a.id}.ico`) : iconPng(a));

// An .ico holding one 256px PNG, which Windows scales itself.
function ico(png) {
  const head = Buffer.alloc(22);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(1, 4);
  head.writeUInt16LE(1, 10);
  head.writeUInt16LE(32, 12);
  head.writeUInt32LE(png.length, 14);
  head.writeUInt32LE(22, 18);
  return Buffer.concat([head, png]);
}

function writeIcon(a, img) {
  fs.mkdirSync(iconDir(), { recursive: true });
  const png = img.resize({ width: 256, height: 256, quality: 'best' }).toPNG();
  fs.writeFileSync(iconPng(a), png);
  if (isWin) fs.writeFileSync(iconFile(a), ico(png));
}

// A name that is safe as a file name on every system.
const fileName = (a) => a.title.replace(/[\\/:*?"<>|]/g, ' ').replace(/^[. ]+|[. ]+$/g, '').replace(/\s+/g, ' ') || a.id;

const launcherDir = () =>
  process.env.OPERECS_APPS_DIR || // tests
  (isMac ? path.join(app.getPath('home'), 'Applications', 'Operecs Apps') : path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Operecs Apps'));

const launchArgs = (a) => [...(app.isPackaged ? [] : [app.getAppPath()]), ...(M.currentProfile === 'main' ? [] : [`--profile=${M.currentProfile}`]), `--app=${a.id}`];
const run = (cmd, args) => new Promise((resolve, reject) => execFile(cmd, args, (err) => (err ? reject(err) : resolve())));
const xml = (s) => s.replace(/[<>&'"]/g, (c) => `&#${c.charCodeAt(0)};`);
const sh = (s) => `'${s.replace(/'/g, `'\\''`)}'`;

// "Name.app", or "Name 2.app" when something else already has that name: never overwrites.
function freePath(a, ext) {
  for (let n = 1; ; n++) {
    const file = path.join(launcherDir(), `${fileName(a)}${n > 1 ? ` ${n}` : ''}${ext}`);
    if (!fs.existsSync(file)) return file;
  }
}

// Mac: a small .app in ~/Applications/Operecs Apps (Launchpad, Spotlight, and it can be kept in
// the Dock). It only asks Operecs to open the app.
async function macLauncher(a, img) {
  const dir = freePath(a, '.app');
  const contents = path.join(dir, 'Contents');
  fs.mkdirSync(path.join(contents, 'MacOS'), { recursive: true });
  fs.mkdirSync(path.join(contents, 'Resources'), { recursive: true });
  const bundle = path.resolve(process.execPath, '..', '..', '..');
  fs.writeFileSync(path.join(contents, 'MacOS', 'launch'), `#!/bin/sh\nexec /usr/bin/open -n -a ${sh(bundle)} --args ${launchArgs(a).map(sh).join(' ')}\n`, { mode: 0o755 });
  fs.writeFileSync(
    path.join(contents, 'Info.plist'),
    `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>${xml(a.title)}</string>
<key>CFBundleDisplayName</key><string>${xml(a.title)}</string>
<key>CFBundleIdentifier</key><string>com.operecs.webapp.${xml(a.id)}</string>
<key>CFBundleExecutable</key><string>launch</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>CFBundleVersion</key><string>1</string>
${img ? '<key>CFBundleIconFile</key><string>icon</string>' : ''}
<key>LSUIElement</key><true/>
</dict></plist>
`,
  );
  if (img) {
    // icns needs one of the fixed sizes
    const png = path.join(contents, 'Resources', 'icon.png');
    fs.writeFileSync(png, img.resize({ width: 512, height: 512, quality: 'best' }).toPNG());
    await run('/usr/bin/sips', ['-z', '512', '512', '-s', 'format', 'icns', png, '--out', path.join(contents, 'Resources', 'icon.icns')]).catch(() => {});
    fs.rmSync(png, { force: true });
  }
  return dir;
}

const appUserModelId = (a) => `com.operecs.webapp.${a.id}`;

function windowsLauncher(a) {
  fs.mkdirSync(launcherDir(), { recursive: true });
  const file = freePath(a, '.lnk');
  const ok = shell.writeShortcutLink(file, 'create', {
    target: process.execPath,
    args: launchArgs(a).map((x) => `"${x}"`).join(' '),
    description: a.title,
    appUserModelId: appUserModelId(a),
    ...(fs.existsSync(iconFile(a)) ? { icon: iconFile(a), iconIndex: 0 } : {}),
  });
  return ok ? file : '';
}

async function createLauncher(a, img) {
  try {
    if (isMac) return await macLauncher(a, img);
    if (isWin) return windowsLauncher(a);
  } catch (err) {
    console.warn('Web app launcher:', err.message);
  }
  return '';
}

// Only ever removes what createLauncher made: a .app or .lnk directly inside its own folder.
function removeLauncher(a) {
  if (!a.launcher || path.dirname(a.launcher) !== launcherDir() || !/\.(app|lnk)$/.test(a.launcher)) return;
  fs.rmSync(a.launcher, { recursive: true, force: true });
}

// ---------------------------------------------------------------- install, open, uninstall

async function install(w) {
  const tab = M.activeTab(w);
  if (!tab || w.private || w.app || !awake(tab) || !isWeb(tab.wc.getURL())) return null; // an app is saved and uses the normal session
  const info = await describe(tab);
  const had = list().find((a) => a.origin === info.origin && (a.url === info.url || a.scope === info.scope));
  if (had) {
    open(had.id);
    return had;
  }
  const { response, checkboxChecked } = await dialog.showMessageBox(w.win, {
    type: 'question',
    message: `Install “${info.name}” as an app?`,
    detail: `${siteOf(info.url)} opens in its own window${isMac ? ', and gets an icon in Launchpad and Spotlight' : isWin ? ', and gets an icon in the Start menu' : ''}.`,
    buttons: ['Install', 'Cancel'],
    defaultId: 0,
    cancelId: 1,
    checkboxLabel: 'Keep it running in the background, so it can notify me',
  });
  if (response !== 0 || tab.wc.isDestroyed()) return null;
  const a = { id: `app-${crypto.randomBytes(6).toString('hex')}`, title: info.name, url: info.url, origin: info.origin, scope: info.scope, icon: '', background: !!checkboxChecked, launcher: '' };
  const img = await bestIcon(info, tab.w.ses, M.tabIcon(tab));
  if (img) {
    a.icon = img.resize({ width: 64, height: 64, quality: 'best' }).toDataURL();
    writeIcon(a, img);
  }
  a.launcher = await createLauncher(a, img);
  M.store.data.settings.installedApps = [...list(), a];
  save();
  applyBackground();
  open(a.id);
  return a;
}

// hidden: opened in the background when the computer starts
function open(id, { hidden = false } = {}) {
  const a = find(id);
  if (!a || !isWeb(a.url)) return null;
  const had = windowOf(a);
  if (had) {
    if (!hidden) show(had);
    return had;
  }
  const w = M.createWindow({ app: a, hidden });
  if (!hidden) show(w);
  return w;
}

function show(w) {
  if (w.win.isMinimized()) w.win.restore();
  w.win.show();
  w.win.focus();
  if (isMac) app.focus({ steal: true });
}

function uninstall(id) {
  const a = find(id);
  if (!a) return;
  M.store.data.settings.installedApps = list().filter((x) => x.id !== id);
  const w = windowOf(a);
  if (w) {
    w.closeConfirmed = true;
    w.win.close();
  }
  removeLauncher(a);
  fs.rmSync(iconPng(a), { force: true });
  fs.rmSync(iconFile(a), { force: true });
  save();
  applyBackground();
}

function setBackground(id, on) {
  const a = find(id);
  if (!a) return;
  a.background = !!on;
  save();
  applyBackground();
}

function rememberBounds(w) {
  const a = find(w.app.id);
  if (!a || w.win.isDestroyed()) return;
  a.bounds = w.win.getNormalBounds();
  M.store.save();
}

// Windows: the app's own icon and name in the taskbar.
function brand(w) {
  if (!w.app) return;
  const file = iconFile(w.app);
  if (isWin) {
    w.win.setAppDetails({
      appId: appUserModelId(w.app),
      ...(fs.existsSync(file) ? { appIconPath: file, appIconIndex: 0 } : {}),
      relaunchCommand: [process.execPath, ...launchArgs(w.app)].map((x) => `"${x}"`).join(' '),
      relaunchDisplayName: w.app.title,
    });
  }
  if (!isMac && fs.existsSync(file)) w.win.setIcon(nativeImage.createFromPath(file));
}

// The "More" button of an app window.
function menu(w) {
  const a = find(w.app.id) || w.app;
  const tab = M.activeTab(w);
  const url = tab ? tab.wc.getURL() : a.url;
  Menu.buildFromTemplate([
    { label: 'Open in a Browser Tab', enabled: isWeb(url), click: () => M.openFromOutside(url) },
    { label: 'Copy Link', enabled: isWeb(url), click: () => require('electron').clipboard.writeText(url) },
    { type: 'separator' },
    { label: 'Find in Page…', click: () => M.runShortcutAction('find', w) },
    { label: 'Print…', click: () => M.runShortcutAction('print', w) },
    { label: 'Zoom In', click: () => M.zoom(w, 1) },
    { label: 'Zoom Out', click: () => M.zoom(w, -1) },
    { label: 'Downloads', click: () => M.openInternalPage(w, 'downloads') },
    { type: 'separator' },
    { label: 'Keep Running in the Background', type: 'checkbox', checked: !!a.background, click: () => setBackground(a.id, !a.background) },
    {
      label: `Uninstall ${a.title}…`,
      click: async () => {
        const { response } = await dialog.showMessageBox(w.win, {
          type: 'question',
          message: `Uninstall “${a.title}”?`,
          detail: 'Its window and icon go away. You stay signed in on the website.',
          buttons: ['Uninstall', 'Cancel'],
          defaultId: 0,
          cancelId: 1,
        });
        if (response === 0) uninstall(a.id);
      },
    },
  ]).popup({ window: w.win });
}

// ---------------------------------------------------------------- running in the background

const backgroundApps = () => list().filter((a) => a.background);
// Windows: stay when the last window closes (a Mac app always does)
const staysOpen = () => !!M.store.data.settings.runInBackground || backgroundApps().length > 0;
const startedHidden = () => process.argv.includes('--background') || (isMac && app.getLoginItemSettings().wasOpenedAtLogin);

let tray = null;
function applyTray() {
  if (isMac) return; // the Dock icon stays there
  if (!staysOpen()) {
    if (tray) tray.destroy();
    tray = null;
    return;
  }
  if (!tray) {
    tray = new Tray(nativeImage.createFromPath(path.join(__dirname, '..', 'ui', 'tray.png')));
    tray.setToolTip('Operecs');
    tray.on('click', () => M.showBrowser());
  }
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Open Operecs', click: () => M.showBrowser() },
      ...list().map((a) => ({ label: a.title, click: () => open(a.id) })),
      { type: 'separator' },
      { label: 'Quit Operecs', click: () => M.userQuit() },
    ]),
  );
}

// Start with the computer, hidden. Only the installed app's main profile; a development copy
// must not register itself.
function applyLogin() {
  if (!app.isPackaged || M.currentProfile !== 'main' || process.platform === 'linux') return;
  const openAtLogin = !!M.store.data.settings.startAtLogin;
  const options = isWin ? { args: ['--background'] } : {};
  if (app.getLoginItemSettings(options).openAtLogin !== openAtLogin) app.setLoginItemSettings({ ...options, openAtLogin });
}

function applyBackground() {
  applyTray();
  applyLogin();
}

const openBackgroundApps = () => backgroundApps().forEach((a) => open(a.id, { hidden: true }));

module.exports = { rememberBounds, install, open, uninstall, setBackground, find, list, brand, menu, show, staysOpen, startedHidden, applyBackground, openBackgroundApps };
