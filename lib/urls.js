'use strict';

// Addresses: internal page URLs, how hosts are shown (international domain names), search engines and what typed text means
// Split out of main.js; names from main.js are reached through M (lib/context.js).

const { domainToUnicode } = require('url');
const { getDomain } = require('tldts-experimental');
const M = require('./context');

// ---------------------------------------------------------------- urls

function internalURL(name, query) {
  const u = new URL(`${M.SCHEME}://${name}/`);
  if (query) for (const [k, v] of Object.entries(query)) u.searchParams.set(k, v);
  return u.href;
}

// An internal page that a tab may show (the toolbar UI is not one of them).
function internalName(u) {
  try {
    const url = new URL(u);
    return url.protocol === `${M.SCHEME}:` && M.INTERNAL.has(url.host) ? url.host : null;
  } catch {
    return null;
  }
}

const isInternalScheme = (u) => String(u).toLowerCase().startsWith(`${M.SCHEME}:`);
const isWeb = (u) => /^https?:\/\//i.test(u);

function displayUrl(u) {
  const name = internalName(u);
  if (name === 'newtab') return '';
  if (name === 'error' || name === 'reader') return readableHost(new URL(u).searchParams.get('url') || '');
  if (name) return `${M.SCHEME}://${name}`;
  return readableHost(u);
}

// ---------------------------------------------------------------- international domain names

// Chromium keeps hosts in their ASCII (punycode) form, e.g. "xn--bcher-kva.de". We show the real
// letters ("bücher.de") unless the name could imitate another site: letters from scripts that
// don't normally mix ("аpple" with a Cyrillic а), or a name written entirely in Cyrillic letters
// that look Latin ("аррӏе"). Those stay in punycode, like Chrome and Firefox do.
const IDN_SCRIPTS = ['Latin', 'Cyrillic', 'Greek', 'Armenian', 'Hebrew', 'Arabic', 'Devanagari', 'Bengali', 'Tamil', 'Thai', 'Georgian', 'Hangul', 'Hiragana', 'Katakana', 'Han', 'Bopomofo', 'Ethiopic', 'Khmer']
  .map((name) => [name, new RegExp(`\\p{Script=${name}}`, 'u')]);
const IDN_NEUTRAL = /[\p{Script=Common}\p{Script=Inherited}]/u;
const IDN_CJK_MIXES = [
  new Set(['Latin', 'Han', 'Hiragana', 'Katakana']),
  new Set(['Latin', 'Han', 'Hangul']),
  new Set(['Latin', 'Han', 'Bopomofo']),
];
const CYRILLIC_LOOKALIKES = new Set('аϲсԁеһіјӏорԛѕԝхуъьҽпгѵѡ'.normalize('NFC'));

function labelScripts(label) {
  const scripts = new Set();
  for (const ch of label) {
    if (IDN_NEUTRAL.test(ch)) continue;
    const hit = IDN_SCRIPTS.find(([, re]) => re.test(ch));
    scripts.add(hit ? hit[0] : `other:${ch}`);
  }
  return scripts;
}

function idnLooksSafe(unicodeHost) {
  const labels = unicodeHost.split('.');
  const tld = labels[labels.length - 1];
  for (const label of labels) {
    const scripts = labelScripts(label);
    if ([...scripts].some((sc) => sc.startsWith('other:'))) return false;
    if (scripts.size > 1 && !IDN_CJK_MIXES.some((mix) => [...scripts].every((sc) => mix.has(sc)))) return false;
    if (
      scripts.size === 1 && scripts.has('Cyrillic') && !labelScripts(tld).has('Cyrillic') &&
      [...label].every((ch) => CYRILLIC_LOOKALIKES.has(ch) || IDN_NEUTRAL.test(ch))
    ) return false;
  }
  return true;
}

function readableHost(u) {
  try {
    const parsed = new URL(u);
    if (!isWeb(parsed.href) || !parsed.hostname.includes('xn--')) return u;
    const unicode = domainToUnicode(parsed.hostname);
    if (!unicode || !idnLooksSafe(unicode)) return u;
    const at = u.indexOf(parsed.hostname, u.indexOf('://') + 3);
    return at === -1 ? u : u.slice(0, at) + unicode + u.slice(at + parsed.hostname.length);
  } catch {
    return u;
  }
}

const PROTOCOL_SAFELIST = new Set(['bitcoin', 'ftp', 'ftps', 'geo', 'im', 'irc', 'ircs', 'magnet', 'mailto', 'matrix', 'mms', 'news', 'nntp', 'openpgp4fpr', 'sftp', 'sip', 'sms', 'smsto', 'ssh', 'tel', 'urn', 'webcal', 'wtai', 'xmpp']);

function resolveProtocolUrl(targetUrl) {
  if (!M.store || !targetUrl) return null;
  const m = String(targetUrl).trim().match(/^([a-z][a-z0-9+.-]*):/i);
  if (!m) return null;
  const scheme = m[1].toLowerCase();
  if (['http', 'https', 'file', 'browser', 'javascript', 'data', 'blob', 'about', 'view-source', 'chrome-extension'].includes(scheme)) return null;
  const h = (M.store.data.settings.protocolHandlers || {})[scheme];
  if (!h || !h.url || !h.url.includes('%s')) return null;
  return h.url.replace('%s', encodeURIComponent(String(targetUrl).trim()));
}

function resolveInput(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  const internal = text.match(/^browser:\/\/(\w+)\/?$/i);
  if (internal) return M.INTERNAL.has(internal[1].toLowerCase()) ? internalURL(internal[1].toLowerCase()) : null;
  if (/^(https?|file):\/\//i.test(text)) return text;
  const proto = resolveProtocolUrl(text);
  if (proto) return proto;
  const keyword = keywordSearch(text);
  if (keyword) return keyword.engine.url.replace('%s', encodeURIComponent(keyword.query));
  if (!/\s/.test(text)) {
    if (/^(localhost|(\d{1,3}\.){3}\d{1,3})(:\d+)?([/?#].*)?$/i.test(text)) return 'http://' + text;
    if (/^([\w-]+\.)+[a-z]{2,}(:\d+)?([/?#].*)?$/i.test(text)) return 'https://' + text;
  }
  return searchUrl(text);
}

// Typing "<keyword> <words>" in the address bar searches that engine. Built-in engines use their
// domain as the keyword (like Chrome); the user's own engines have short keywords ("w", "yt").
const BUILTIN_KEYWORDS = {
  duckduckgo: 'duckduckgo.com',
  google: 'google.com',
  bing: 'bing.com',
  brave: 'search.brave.com',
  ecosia: 'ecosia.org',
  kagi: 'kagi.com',
  startpage: 'startpage.com',
};

function allEngines() {
  return [
    ...Object.entries(M.SEARCH_ENGINES).map(([id, e]) => ({ id, ...e, keyword: BUILTIN_KEYWORDS[id] })),
    ...(M.store.data.settings.customEngines || []).map((c) => ({ id: `custom:${c.keyword}`, name: c.name, url: c.url, keyword: c.keyword, custom: true })),
  ];
}

function searchEngine() {
  return allEngines().find((e) => e.id === M.store.data.settings.searchEngine) || M.SEARCH_ENGINES.duckduckgo;
}

function keywordSearch(text) {
  const m = String(text).trim().match(/^(\S+)\s+(\S.*)$/);
  if (!m) return null;
  const keyword = m[1].toLowerCase();
  const engine = allEngines().find((e) => e.keyword && e.keyword.toLowerCase() === keyword);
  return engine ? { engine, query: m[2] } : null;
}

const ENGINE_KEYWORD = /^[^\s:/]{1,30}$/;
function validCustomEngine(name, keyword, url) {
  return (
    typeof name === 'string' && name.trim().length > 0 && name.length <= 60 &&
    typeof keyword === 'string' && ENGINE_KEYWORD.test(keyword) &&
    typeof url === 'string' && url.length <= 2000 && /^https?:\/\/[^\s]+$/i.test(url) && url.includes('%s')
  );
}

function searchUrl(query) {
  return searchEngine().url.replace('%s', encodeURIComponent(query));
}

// "www.example.com" and "example.com" are the same site for site-level switches.
function siteOf(url) {
  try {
    const u = new URL(url);
    return isWeb(u.href) ? u.hostname.replace(/^www\./, '') : null;
  } catch {
    return null;
  }
}

// The site a host belongs to, for its cookies, permissions and data: mail.google.com -> google.com,
// www.bbc.co.uk -> bbc.co.uk, user.github.io stays. From the public suffix list; addresses and names
// on the local network are their own site.
function siteKey(host) {
  const name = String(host).replace(/^\./, '').replace(/\.$/, '').toLowerCase();
  return getDomain(name, { allowPrivateDomains: true }) || name;
}

module.exports = { PROTOCOL_SAFELIST, allEngines, displayUrl, internalName, internalURL, isInternalScheme, isWeb, keywordSearch, resolveInput, resolveProtocolUrl, searchEngine, searchUrl, siteKey, siteOf, validCustomEngine };
