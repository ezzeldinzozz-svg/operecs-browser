'use strict';

// Settings: what a new profile starts with, which values each can have, and what else happens when one
// changes. Change them with set() or toggle(), not by writing to the store: a switch then does the same
// from a menu, a shortcut or the Settings page. A feature with something to do when a setting changes
// says so with on() (the list is in main.js).
// Names from main.js are reached through M (lib/context.js).

const focus = require('./focus');
const hide = require('./hide');
const linkrules = require('./linkrules');
const today = require('./today');
const { allEngines } = require('./urls');
const M = require('./context');

const values = () => M.store.data.settings;

const ACCENT_COLORS = ['violet', 'blue', 'emerald', 'amber', 'rose', 'cyan'];
// The toolbar's buttons, and whether they're there until you choose.
const TOOLBAR_BUTTONS = [
  { id: 'home', label: 'Home Button', on: false },
  { id: 'shield', label: 'Ad & Tracker Shield', on: true },
  { id: 'extensions', label: 'Extensions', on: true },
  { id: 'reader', label: 'Reader Mode', on: false },
  { id: 'media', label: 'Media Controls', on: true },
  { id: 'notifications', label: 'Notifications', on: true },
  { id: 'star', label: 'Bookmark Star', on: true },
  { id: 'later', label: 'Save for Later', on: true },
  { id: 'notes', label: 'Notes', on: true },
  { id: 'apps', label: 'Apps in the Side Panel', on: true },
  { id: 'split', label: 'Split View', on: false },
  { id: 'screenshot', label: 'Take Screenshot', on: false },
  { id: 'device', label: 'Device Mode', on: false },
  { id: 'translate', label: 'Translate Page', on: false },
  { id: 'readAloud', label: 'Read Aloud', on: false },
  { id: 'bookmarks', label: 'Bookmarks', on: false },
  { id: 'history', label: 'History', on: false },
  { id: 'downloads', label: 'Downloads', on: true },
  { id: 'profile', label: 'Profile Switcher', on: true },
  { id: 'settings', label: 'Settings', on: true },
];
const isButton = (id) => TOOLBAR_BUTTONS.some((b) => b.id === id);

function defaults() {
  return {
    restoreSession: true,
    blockThirdPartyCookies: true,
    crashReports: false, // opt-in: send crash reports to Sentry (read at startup)
    agentAccess: false, // AI agents (Claude Code, Codex…) may control an Agent window over MCP (agent.js)
    remoteControl: false, // phones added in Settings → Phone remote may control media and tabs (lib/remote.js)
    runInBackground: false, // Windows: stay (in the tray) when the last window closes
    startAtLogin: false, // start with the computer, hidden
    remotePointer: false, // …and move the pointer and type in any app (lib/pointer.js)
    remotePower: false, // …and turn this computer off (lib/power.js)
    agentReadTabs: false, // …and read (not change) the user's own open tabs
    startup: null, // 'continue' | 'newtab' | 'pages' (null: derived from restoreSession)
    startupPages: [],
    showHomeButton: false,
    homePage: '', // '' = the New Tab page
    permissionDefaults: {}, // type -> 'block' (absent = ask)
    adblock: true,
    searchEngine: 'duckduckgo',
    showBookmarksBar: true,
    confirmClose: true, // "Close 5 tabs?" / "Quit with 8 tabs open?"
    gpc: true, // Global Privacy Control: Sec-GPC header + navigator.globalPrivacyControl
    autoplay: 'block-audible', // 'block-audible' (until the user interacts) | 'allow'
    httpsOnly: true, // try https:// for http:// sites; warn before using http
    dangerWarnings: true, // warn before opening known phishing and malware sites (badware.js)
    forceDarkPages: false, // Chromium's automatic dark mode for light websites (after a restart)
    memorySaver: true, // put background tabs to sleep
    memorySaverMinutes: 15,
    languages: [], // preferred website languages (Accept-Language); empty = the system's
    spellcheck: true,
    defaultZoom: 100, // percent, for sites without their own zoom
    hiddenTiles: [], // sites removed from the new tab page's most-visited tiles
    dns: 'automatic', // 'automatic' | 'off' | 'cloudflare' | 'quad9' | 'custom'
    dnsCustom: '',
    askDownloadLocation: false,
    notesFolder: null, // null = "Operecs Notes" in the home folder (lib/notes.js)
    downloadDir: null, // null = the OS Downloads folder
    searchSuggestions: false, // send what's typed in the address bar to the search engine (opt-in)
    customEngines: [], // [{ name, keyword, url with %s }]
    disabledExtensions: [], // [{ id, name, version, description, path }] installed but turned off
    pinnedActions: [], // extension ids with a button in the toolbar; the others are under the Extensions button
    proxyMode: 'system', // 'system' | 'direct' | 'manual' | 'pac'
    proxyServer: '', // e.g. "proxy.example.com:8080" or "socks5://127.0.0.1:1080"
    proxyBypass: '', // e.g. "<local>;*.example.com"
    proxyPac: '', // PAC script address
    uiLanguage: 'auto', // 'auto' (the system's) | 'en' | 'ar'
    historyKeepDays: 0, // 0 = forever; else visits older than this are deleted
    timeMachine: true, // Step back can go back in time (lib/timeline.js)
    timeMachineDays: 30, // …this many days
    clearOnQuit: { history: false, cookies: false, cache: false, downloads: false },
    newtab: { background: 'none', color: '#2a1f4d', showTiles: true, showBookmarks: true, showToday: true }, // background: none | color | image
    weatherPlace: null, // { name, lat, lon } for the weather on the new tab; nothing is asked without it
    pinnedTiles: [], // [{ url, title }] shown first on the new tab page
    mutedSites: [], // sites muted in every tab ("Mute Site")
    putAwayDays: 0, // tabs not looked at for this many days go to Tab → Put Away (0: never by itself)
    awakeSites: [], // sites whose tabs never sleep ("Keep This Site Awake")
    energySaver: true, // on battery: idle tabs sleep sooner
    privacyStats: true, // show ads and trackers blocked on the new tab page
    trimReferrer: false, // Strict protection: other sites see which site you came from, not which page
    hideLocalAddress: false, // Strict protection: WebRTC can't show sites this computer's addresses
    hiddenElements: {}, // site -> [{ s: selector, p: path }] hidden by the user (lib/hide.js)
    tabPreview: true, // pointing at a tab shows a picture of it
    tabPreviewMemory: true, // …and how much memory it uses
    skipSponsors: false, // skip what viewers marked as sponsored in YouTube videos (asks SponsorBlock, lib/video.js)
    youtubeAds: false, // also remove YouTube's in-video ads (YouTube then holds videos back)
    recordVoice: false, // recordings of a tab include the microphone
    newtabTyping: 'page', // where typing goes in a new tab: 'page' (the box in the middle) or 'address'
    launcher: true, // ⌘⇧Space in any app opens the launcher
    focusSites: [], // kept away while Focus runs
    siteTime: false, // count the time spent on each site (lib/focus.js, on this computer)
    applePasswords: null, // offer Apple Passwords in sign-in fields (null: unless a password extension is there; lib/applepass.js)
    drawOnShots: true, // a screenshot opens to draw on before it's copied or saved
    oneSound: true, // a tab that starts playing sound pauses the others
    callMode: true, // one mute key from any app while a page has the microphone (lib/calls.js)
    callFloat: true, // the call floats when its tab isn't in front
    callQuiet: true, // notifications wait until the call is over
    safeSharing: true, // other tabs, bookmarks and notifications hide while the screen is shared (lib/sharing.js)
    hints: true, // a feature is mentioned once, when it would help (lib/hints.js)
    shelfOnDrag: true, // the shelf comes out while something is being dragged (lib/shelf.js)
    floatVideo: true, // leaving a tab with a playing video floats it above other windows
    stripTracking: true, // remove utm_ / fbclid / gclid… from addresses you open
    theme: 'system', // 'system' | 'light' | 'dark' (browser UI, internal pages, and sites that follow it)
    rejectCookies: true, // auto-reject common cookie consent banners
    fingerprintingProtection: true, // canvas/WebGL/audio noise + hardwareConcurrency clamping
    accentColor: 'violet', // 'violet' | 'blue' | 'emerald' | 'amber' | 'rose' | 'cyan'
    compactMode: false, // compact toolbar & tab strip
    tintBar: true, // the window's frame takes a little of the page's own colour
    compactToolbar: false, // compact toolbar only (slim buttons and address bar)
    bookmarksBarHover: false, // show bookmarks bar only on hover
    verticalTabs: false, // show tabs in a left sidebar
    verticalTabsCollapsed: false, // collapse vertical sidebar to icons only
    verticalTabsExpandOnHover: true, // expand collapsed vertical sidebar on hover (Brave style)
    verticalNewTabUnderTabs: true, // place the + New Tab button directly under the latest tab
    toolbarButtons: Object.fromEntries(TOOLBAR_BUTTONS.map(({ id, on }) => [id, on])),
    toolbarOrder: [], // toolbar button ids in the order chosen in Settings (the rest keep their place after them)
    protocolHandlers: {}, // scheme -> { url, host }
    linkRules: [], // [{ site, space, account }] sites that always open in a space or account (lib/linkrules.js)
    installedApps: [], // [{ id, title, url, origin, scope, icon, background, launcher, bounds }] (lib/webapps.js)
    shortcuts: {}, // actionId -> accelerator override
  };
}

// Which toolbar buttons are shown: { id: true | false }.
function toolbarButtons() {
  const saved = (M.store && values().toolbarButtons) || {};
  const state = { ...defaults().toolbarButtons, ...saved };
  if (M.store && !Object.hasOwn(saved, 'home')) state.home = !!values().showHomeButton; // (it was a setting of its own once)
  return state;
}

// ---- the values the Settings page may give a setting (and an export, lib/backup.js)

const flag = (v) => typeof v === 'boolean';
const oneOf = (...list) => (v) => list.includes(v);
const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (max, pattern) => (v) => typeof v === 'string' && v.length <= max && pattern.test(v);
const listOf = (max, test) => (v) => Array.isArray(v) && v.length <= max && v.every(test);
const page = (v) => typeof v === 'string' && /^(https?|file):\/\//i.test(v);

const FLAGS = [
  'restoreSession', 'adblock', 'askDownloadLocation', 'blockThirdPartyCookies', 'crashReports', 'forceDarkPages',
  'agentAccess', 'agentReadTabs', 'remoteControl', 'remotePower', 'runInBackground', 'startAtLogin', 'showHomeButton',
  'showBookmarksBar', 'bookmarksBarHover', 'confirmClose', 'gpc', 'httpsOnly', 'dangerWarnings', 'memorySaver', 'energySaver',
  'spellcheck', 'searchSuggestions', 'stripTracking', 'trimReferrer', 'hideLocalAddress', 'rejectCookies',
  'fingerprintingProtection', 'privacyStats', 'siteTime', 'floatVideo', 'oneSound', 'shelfOnDrag', 'callMode', 'callFloat', 'callQuiet', 'safeSharing', 'youtubeAds', 'skipSponsors', 'tabPreview',
  'tabPreviewMemory', 'compactMode', 'compactToolbar', 'tintBar', 'verticalTabs', 'verticalTabsCollapsed',
  'verticalTabsExpandOnHover', 'verticalNewTabUnderTabs', 'drawOnShots', 'applePasswords', 'launcher', 'hints',
];
const RULES = {
  ...Object.fromEntries(FLAGS.map((key) => [key, flag])),
  accentColor: oneOf(...ACCENT_COLORS),
  toolbarOrder: (v) => Array.isArray(v) && new Set(v).size === v.length && v.every(isButton),
  toolbarButtons: (v) => isObject(v) && Object.entries(v).every(([id, on]) => isButton(id) && flag(on)),
  shortcuts: (v) => isObject(v) && Object.values(v).every((keys) => typeof keys === 'string' && keys.length <= 50),
  startup: oneOf('continue', 'newtab', 'pages'),
  startupPages: (v) => Array.isArray(v) && v.every(page),
  homePage: (v) => v === '' || page(v),
  hiddenElements: hide.validHidden,
  autoplay: oneOf('block-audible', 'allow'),
  theme: oneOf('system', 'light', 'dark'),
  newtab: (v) =>
    isObject(v)
    && ['none', 'color', 'image'].includes(v.background)
    && /^#[0-9a-f]{6}$/i.test(v.color)
    && flag(v.showTiles)
    && flag(v.showBookmarks)
    && ['boolean', 'undefined'].includes(typeof v.showToday)
    && ['boolean', 'undefined'].includes(typeof v.blocks),
  newtabTyping: oneOf('page', 'address'),
  focusSites: focus.validSites,
  weatherPlace: today.validPlace,
  pinnedTiles: listOf(8, (p) => !!p && /^https?:\/\//i.test(p.url) && typeof p.title === 'string' && p.title.length <= 80),
  historyKeepDays: oneOf(0, 7, 30, 90, 365),
  timeMachineDays: oneOf(7, 30, 90),
  clearOnQuit: (v) => isObject(v) && ['history', 'cookies', 'cache', 'downloads'].every((k) => flag(v[k])),
  uiLanguage: (v) => v === 'auto' || Object.hasOwn(M.UI_LANGUAGES, v),
  proxyMode: oneOf('system', 'direct', 'manual', 'pac'),
  proxyServer: text(300, /^[\w.:\-[\]=;/ ]*$/),
  proxyBypass: text(500, /^[^\r\n]*$/),
  proxyPac: (v) => v === '' || (typeof v === 'string' && /^(https?|file):\/\/\S+$/i.test(v)),
  putAwayDays: oneOf(0, 3, 7, 14, 30),
  memorySaverMinutes: oneOf(5, 15, 30, 60, 120, 240),
  languages: listOf(10, (l) => /^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/.test(l)),
  defaultZoom: oneOf(50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200),
  dns: (v) => ['automatic', 'off', 'custom', ...Object.keys(M.DNS_PROVIDERS)].includes(v),
  dnsCustom: (v) => v === '' || (typeof v === 'string' && /^https:\/\/\S+$/i.test(v)),
  linkRules: linkrules.valid,
  searchEngine: (v) => allEngines().some((e) => e.id === v),
};
const valid = (key, value) => Object.hasOwn(RULES, key) && !!RULES[key](value);

// ---- changing them

const listeners = []; // { keys, fn }
const on = (keys, fn) => void listeners.push({ keys: [keys].flat(), fn });

// Does what these settings need done, once each, and shows every window's bars anew.
function apply(...keys) {
  for (const l of listeners) if (l.keys.some((k) => keys.includes(k))) l.fn(values());
  M.sendAll();
}

function set(changes) {
  const s = values();
  const buttons = { ...toolbarButtons(), ...changes.toolbarButtons }; // (only the ones that change may be given)
  if ('showHomeButton' in changes) buttons.home = changes.showHomeButton; // one of the toolbar's, and a switch of its own
  Object.assign(s, changes, { toolbarButtons: buttons, showHomeButton: buttons.home });
  M.store.save();
  apply(...Object.keys(changes));
}
const toggle = (key) => set({ [key]: !values()[key] });
const showButton = (id, shown) => set({ toolbarButtons: { [id]: shown } });

// Back to how a new profile starts. Not what you installed or where your notes are: those aren't choices
// about how the browser works, and without them apps, extensions and notes would seem gone.
const KEPT = ['installedApps', 'disabledExtensions', 'notesFolder'];
function reset() {
  const before = values();
  const fresh = defaults();
  for (const key of KEPT) fresh[key] = before[key];
  M.store.data.settings = fresh;
  M.store.save();
  apply(...Object.keys(fresh).filter((k) => JSON.stringify(fresh[k]) !== JSON.stringify(before[k])));
}

module.exports = { ACCENT_COLORS, TOOLBAR_BUTTONS, apply, defaults, on, reset, set, showButton, toggle, toolbarButtons, valid };
