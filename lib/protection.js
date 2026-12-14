'use strict';

// The protection slider (Settings → Privacy): Off, Standard or Strict sets the switches below it
// together, and the two things only Strict does: shortened referrers and no WebRTC address leaks.
// Names from main.js are reached through M (lib/context.js).

const { siteOf } = require('./urls');
const M = require('./context');

const SWITCHES = ['adblock', 'rejectCookies', 'fingerprintingProtection', 'blockThirdPartyCookies', 'gpc', 'stripTracking'];
const STRICT_ONLY = ['trimReferrer', 'hideLocalAddress'];
const all = (keys, value) => Object.fromEntries(keys.map((k) => [k, value]));
// Off leaves HTTPS-Only and the dangerous-site warnings as they are: they're about safety, not tracking.
const LEVELS = {
  off: { ...all(SWITCHES, false), ...all(STRICT_ONLY, false) },
  standard: { ...all(SWITCHES, true), ...all(STRICT_ONLY, false) },
  strict: { ...all(SWITCHES, true), ...all(STRICT_ONLY, true), httpsOnly: true },
};

// 'off' | 'standard' | 'strict', or 'custom' when the switches don't match any of them
function level() {
  const s = M.store.data.settings;
  const match = (l) => Object.entries(LEVELS[l]).every(([k, v]) => !!s[k] === v);
  return ['strict', 'standard', 'off'].find(match) || 'custom';
}

function setLevel(name) {
  if (!Object.hasOwn(LEVELS, name)) return;
  for (const [key, value] of Object.entries(LEVELS[name])) {
    if (M.store.data.settings[key] === value) continue;
    M.store.data.settings[key] = value;
    M.applySettingEffects(key, value);
  }
  M.store.save();
}

// Another site is told at most which site you came from, never which page, whatever the page asks
// for (Chromium already does this unless a site turns it off).
function trimReferrer(details) {
  if (!M.store.data.settings.trimReferrer) return;
  const headers = details.requestHeaders;
  const key = Object.keys(headers).find((k) => k.toLowerCase() === 'referer');
  if (!key) return;
  try {
    const from = new URL(headers[key]);
    if (siteOf(details.url) !== siteOf(headers[key])) headers[key] = `${from.origin}/`;
  } catch {
    // not an address; leave it
  }
}

// WebRTC (calls in the browser) can show a site the computer's addresses, past a VPN or proxy.
// Strict only lets it use the address all other traffic uses; with a proxy, only the proxy.
function applyWebRtc(wc) {
  if (wc.isDestroyed()) return;
  const s = M.store.data.settings;
  const proxied = s.proxyMode === 'manual' || s.proxyMode === 'pac';
  wc.setWebRTCIPHandlingPolicy(!s.hideLocalAddress ? 'default' : proxied ? 'disable_non_proxied_udp' : 'default_public_interface_only');
}

module.exports = { LEVELS, applyWebRtc, level, setLevel, trimReferrer };
