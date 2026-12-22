'use strict';

// "Today" on the new tab: tasks for today, the last notes, and the weather if a place was chosen.
// Weather comes from Open-Meteo (free, no key, no account): it gets a point rounded to about
// 10 km and nothing else, no cookies, and only once a place is set (settings.weatherPlace).
// Names from main.js are reached through M (lib/context.js).

const { app, session } = require('electron');
const notes = require('./notes');
const todo = require('./todo');
const M = require('./context');

const FRESH = 30 * 60000;
const API = 'https://api.open-meteo.com/v1/forecast';
const PLACES = 'https://geocoding-api.open-meteo.com/v1/search';
let cached = null; // { at, key, weather }

const validPlace = (p) => p === null || (!!p && typeof p === 'object' && typeof p.name === 'string' && p.name.length <= 120 && Math.abs(p.lat) <= 90 && Math.abs(p.lon) <= 180);
const ask = async (url) => {
  const res = await session.fromPartition('operecs-weather').fetch(url, { credentials: 'omit', signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`weather: ${res.status}`);
  return res.json();
};

async function places(text) {
  const q = String(text || '').trim().slice(0, 80);
  if (q.length < 2) return [];
  const { results = [] } = await ask(`${PLACES}?count=5&language=en&name=${encodeURIComponent(q)}`);
  return results.map((r) => ({ name: [r.name, r.admin1 !== r.name && r.admin1, r.country].filter(Boolean).join(', ').slice(0, 120), lat: Math.round(r.latitude * 10) / 10, lon: Math.round(r.longitude * 10) / 10 }));
}

async function weather() {
  const place = M.store.data.settings.weatherPlace;
  if (!place) return null;
  const fahrenheit = app.getLocaleCountryCode() === 'US';
  const key = `${place.lat},${place.lon},${fahrenheit}`;
  if (cached && cached.key === key && Date.now() - cached.at < FRESH) return cached.weather;
  try {
    const d = await ask(`${API}?latitude=${place.lat}&longitude=${place.lon}&current=temperature_2m,weather_code,is_day&daily=temperature_2m_max,temperature_2m_min&forecast_days=1&timezone=auto${fahrenheit ? '&temperature_unit=fahrenheit' : ''}`);
    const now = { name: place.name.split(',')[0], now: Math.round(d.current.temperature_2m), code: Number(d.current.weather_code), day: !!d.current.is_day, high: Math.round(d.daily.temperature_2m_max[0]), low: Math.round(d.daily.temperature_2m_min[0]) };
    cached = { at: Date.now(), key, weather: now };
    return now;
  } catch {
    return cached && cached.key === key ? cached.weather : null; // offline: the last one, or none
  }
}

async function get(w) {
  if (w.private || w.agent || M.store.data.settings.newtab.showToday === false) return null;
  const end = new Date().setHours(24, 0, 0, 0);
  const open = todo.list().filter((t) => !t.done);
  const due = open.filter((t) => t.due && t.due < end);
  return {
    tasks: [...due, ...open.filter((t) => !t.due)].slice(0, 5).map(({ id, text, due: at, url }) => ({ id, text, due: at, url: url || '' })),
    more: Math.max(0, open.length - 5),
    notes: (await notes.list()).slice(0, 3).map(({ file, title, changed }) => ({ file, title, changed })),
    place: !!M.store.data.settings.weatherPlace,
  };
}

function openNote(w, file) {
  w.notesTab = 'notes';
  w.notesFile = String(file);
  if (w.notesView) w.notesView.webContents.send('notes:open', w.notesFile);
  else M.toggleNotes(w); // it opens the window's last note
}

module.exports = { get, openNote, places, validPlace, weather };
