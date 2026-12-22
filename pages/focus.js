'use strict';

const $ = (id) => document.getElementById(id);
const api = window.browserAPI;
let s = null;
let week = false;

const long = (sec) => {
  const m = Math.round(sec / 60);
  return m < 1 ? 'under a minute' : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60 ? `${m % 60} min` : ''}`.trim();
};
function tick() {
  if (!s) return;
  const left = s.until - Date.now();
  if (s.until && left <= 0) return void load();
  $('on').hidden = !s.until;
  $('off').hidden = !!s.until;
  if (!s.until) return;
  const t = Math.ceil(left / 1000);
  const h = Math.floor(t / 3600);
  $('left').textContent = `${h ? `${h}:${String(Math.floor(t / 60) % 60).padStart(2, '0')}` : Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  $('till').textContent = `Until ${new Date(s.until).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}. ${s.sites.length} ${s.sites.length === 1 ? 'site is' : 'sites are'} kept away.`;
}
function draw() {
  tick();
  $('sites').replaceChildren(...s.sites.map((site) => {
    const chip = document.createElement('span');
    chip.className = 'focus-site';
    chip.append(site);
    const x = Object.assign(document.createElement('button'), { textContent: '×', title: 'Remove' });
    x.setAttribute('aria-label', `Remove ${site}`);
    x.addEventListener('click', async () => save(s.sites.filter((y) => y !== site)));
    x.hidden = !!s.until; // not while it runs: that would be the easy way out
    chip.append(x);
    return chip;
  }));
  $('count-off').hidden = s.counting;
  $('count').hidden = !s.counting;
  const list = week ? s.week : s.today;
  const sum = list.reduce((n, x) => n + x.seconds, 0);
  $('total').textContent = sum ? long(sum) : 'Nothing counted yet. Browse for a bit and come back.';
  $('bars').replaceChildren(...list.slice(0, 12).map((x) => {
    const row = document.createElement('div');
    row.className = 'focus-bar';
    const i = document.createElement('i');
    i.style.width = `${Math.max(1, (x.seconds / list[0].seconds) * 100)}%`;
    row.append(Object.assign(document.createElement('span'), { textContent: x.site }), Object.assign(document.createElement('small'), { textContent: long(x.seconds) }), i);
    return row;
  }));
  for (const [id, on] of [['today', !week], ['week', week]]) $(id).setAttribute('aria-pressed', String(on));
}
async function load() {
  s = await api.focusState();
  draw();
}
async function save(sites) {
  s = await api.focusSites(sites);
  draw();
}
$('add').addEventListener('submit', (e) => {
  e.preventDefault();
  const typed = $('site').value.split(/[\s,]+/).filter(Boolean);
  $('site').value = '';
  $('none').hidden = true;
  save([...s.sites, ...typed]);
});
$('lengths').addEventListener('click', async (e) => {
  const min = Number(e.target.dataset.min);
  if (!min) return;
  if (!s.sites.length) return void (($('none').hidden = false), $('site').focus());
  s = await api.focusStart(min);
  draw();
});
$('stop').addEventListener('click', async () => {
  if (!confirm('End focus now? Your sites open again.')) return;
  s = await api.focusEnd();
  draw();
});
$('count-on').addEventListener('click', async () => (await api.setSetting('siteTime', true), load()));
$('count-stop').addEventListener('click', async () => (await api.setSetting('siteTime', false), load()));
$('forget').addEventListener('click', async () => {
  if (!confirm('Delete the counted time of all sites?')) return;
  s = await api.focusForget();
  draw();
});
$('today').addEventListener('click', () => ((week = false), draw()));
$('week').addEventListener('click', () => ((week = true), draw()));
load();
setInterval(tick, 1000);
setInterval(() => !document.hidden && load(), 30000);
