'use strict';

// Trails (browser://trails): the history as a map of how you got from page to page. history-db.js keeps
// for each visit the one it came from; pages/trails.js draws them. Pictures are Time machine's.
// Names from main.js are reached through M (lib/context.js).

const historyDb = require('../history-db');
const timeline = require('./timeline');
const { allEngines, isWeb, siteOf } = require('./urls');
const M = require('./context');

const SPAN = 14 * 86400000;

// What was searched for, when the page is a search engine's list of results
function queryOf(url, engines) {
  const u = new URL(url);
  for (const e of engines) if (e.host === u.hostname.replace(/^www\./, '') && e.path === u.pathname) return (u.searchParams.get(e.param) || '').trim();
  return '';
}

const enginesNow = () => allEngines().map((e) => {
  try {
    const u = new URL(e.url.replace('%s', 'operecs-query'));
    const param = [...u.searchParams].find(([, v]) => v === 'operecs-query');
    return param && { host: u.hostname.replace(/^www\./, ''), path: u.pathname, param: param[0] };
  } catch {
    return null;
  }
}).filter(Boolean);

// Two weeks of visits before a moment (the latest when it's left out); weeks without any are skipped.
function get(before) {
  const to = Number(before) || Date.now() + 1;
  const first = historyDb.firstTime();
  let from = to - SPAN;
  let visits = historyDb.trail(from, to);
  while (!visits.length && from > first && first) visits = historyDb.trail((from -= SPAN * 4), to);
  const icons = {};
  const engines = enginesNow();
  for (const v of visits) {
    v.site = siteOf(v.url) || '';
    const query = v.site && queryOf(v.url, engines);
    if (query) v.query = query.slice(0, 80);
    if (!(v.site in icons)) icons[v.site] = historyDb.siteIcon(v.site);
  }
  return { visits, icons, from: visits.length ? Math.min(from, visits[0].time) : from, more: !!first && first < from };
}

// [[address, time]] → the pages' pictures, where there are any
const pictures = async (pages) =>
  Promise.all((Array.isArray(pages) ? pages : []).slice(0, 40).map(async ([url, time]) => {
    const p = await timeline.imageOf(url, time);
    return p ? { url, image: p.image, ratio: p.ratio } : { url, image: '' };
  }));

// A whole trail as a group of tabs, asleep until they're looked at.
function open(tab, { urls, name }) {
  const { w } = tab;
  const pages = (Array.isArray(urls) ? urls : []).filter((p) => p && isWeb(p.url)).slice(0, 60);
  const made = pages.map((p) => M.createTab(w, p.url, { background: true, lazy: true, history: { entries: [{ url: p.url, title: String(p.title || p.url) }], index: 0, workspace: w.activeWorkspace || 'Default', seen: Date.now() } }));
  if (made.length > 1) M.createTabGroup(w, made, String(name || 'Trail').slice(0, 40));
  if (made[0]) M.selectTab(w, made[0].id);
  return made.length;
}

function forget(urls) {
  for (const url of (Array.isArray(urls) ? urls : []).slice(0, 500)) M.forgetHistory({ op: 'url', url: String(url) });
}

module.exports = { forget, get, open, pictures };
