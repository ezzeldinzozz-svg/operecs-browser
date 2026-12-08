'use strict';

// Dangerous-site warnings without Google Safe Browsing (whose commercial API, Web Risk, is paid):
// free community block lists from malware-filter (https://gitlab.com/malware-filter):
//  - phishing-filter (OpenPhish, PhishTank, IPThreat): phishing domains, plus exact phishing
//    pages on shared hosts (a page on a site builder, not the whole builder)
//  - urlhaus-filter (abuse.ch URLhaus): hosts currently serving malware
// Lists are CC BY-SA 4.0, refreshed every 12 hours (as the lists themselves expire) and cached in
// the profile. Matching is local: the address you open is never sent anywhere.

const fs = require('fs');
const { net } = require('electron');

const LISTS = [
  { kind: 'phishing', url: 'https://malware-filter.gitlab.io/malware-filter/phishing-filter.txt' },
  { kind: 'malware', url: 'https://malware-filter.gitlab.io/malware-filter/urlhaus-filter-domains-online.txt' },
];
const REFRESH_EVERY_MS = 12 * 60 * 60 * 1000;

let cacheFile = '';
let hosts = new Map(); // host -> 'phishing' | 'malware'
let pages = new Map(); // host -> [{ prefix, kind }] (host + path + query, lower-case)
let updated = 0;
let enabled = () => true;
let refreshing = null;
let lastTry = 0;

// One list's text into hosts/pages. Lines are a bare host ("evil.example") or an ABP rule for a
// host or page ("||host/path^$all"); "!" and "#" lines are comments.
function parse(text, kind, intoHosts, intoPages) {
  for (let line of text.split(/\r?\n/)) {
    line = line.trim();
    if (!line || line[0] === '!' || line[0] === '#') continue;
    if (line.startsWith('||')) line = line.slice(2);
    line = line.replace(/\$[^/]*$/, '').replace(/\^$/, '').replace(/&amp;/g, '&').toLowerCase();
    if (!line) continue;
    const slash = line.indexOf('/');
    if (slash === -1) {
      if (!intoHosts.has(line)) intoHosts.set(line, kind);
    } else {
      const host = line.slice(0, slash);
      if (!intoPages.has(host)) intoPages.set(host, []);
      intoPages.get(host).push({ prefix: line, kind });
    }
  }
}

function build(texts) {
  const h = new Map();
  const p = new Map();
  for (const { kind, text } of texts) parse(text, kind, h, p);
  return { h, p };
}

function refresh() {
  if (!enabled()) return Promise.resolve();
  if (!refreshing) lastTry = Date.now();
  return (refreshing ||= download().finally(() => (refreshing = null)));
}

async function download() {
  try {
    const texts = [];
    for (const list of LISTS) {
      const res = await net.fetch(list.url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`${list.url}: HTTP ${res.status}`);
      texts.push({ kind: list.kind, text: await res.text() });
    }
    const { h, p } = build(texts);
    if (h.size < 1000) throw new Error('lists look empty'); // never swap in a broken download
    hosts = h;
    pages = p;
    updated = Date.now();
    await fs.promises.writeFile(cacheFile, JSON.stringify({ updated, texts }));
  } catch (err) {
    console.warn('Dangerous-site lists: could not update:', err.message);
  }
}

async function load() {
  let age = Infinity;
  try {
    const cached = JSON.parse(await fs.promises.readFile(cacheFile, 'utf8'));
    const { h, p } = build(cached.texts);
    hosts = h;
    pages = p;
    updated = cached.updated || 0;
    age = Date.now() - updated;
  } catch {
    // no cache yet
  }
  if (age > REFRESH_EVERY_MS) refresh();
  setInterval(refresh, REFRESH_EVERY_MS).unref();
}

// 'phishing' | 'malware' | null for an address. The host and each parent domain are checked
// (a listed domain covers its subdomains), then listed pages on that host.
function check(address) {
  if (!updated && !refreshing && Date.now() - lastTry > 10 * 60 * 1000) refresh(); // turned on later, or the last try failed
  let url;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  const labels = host.split('.');
  for (let i = 0; i < labels.length - 1; i++) {
    const kind = hosts.get(labels.slice(i).join('.'));
    if (kind) return kind;
  }
  const listed = pages.get(host);
  if (listed) {
    const full = (host + url.pathname + url.search).toLowerCase();
    const hit = listed.find((x) => full.startsWith(x.prefix));
    if (hit) return hit.kind;
  }
  return null;
}

function init(options) {
  cacheFile = options.cacheFile;
  if (options.enabled) enabled = options.enabled;
  return load();
}

module.exports = { init, check, refresh, stats: () => ({ hosts: hosts.size, pages: [...pages.values()].reduce((n, l) => n + l.length, 0), updated }), _build: build };
