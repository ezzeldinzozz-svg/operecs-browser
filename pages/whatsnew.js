'use strict';

// Release notes from changelog.json (bundled with the app), the running version first. What a version
// brought is shown as cards to try (features.js, `since`), the rest as a list; older ones are folded.
(async () => {
  const [log, info, state, s] = await Promise.all([browserAPI.getChangelog(), browserAPI.getAbout(), browserAPI.guideState(), browserAPI.getSettings()]);
  document.documentElement.dataset.accent = s.accentColor || 'violet';
  document.getElementById('version').textContent = `You're on version ${info.version}.`;
  const versions = Object.keys(log).filter((v) => /^\d+\.\d+\.\d+$/.test(v));
  versions.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
  const box = document.getElementById('notes');

  const release = (v, cards) => {
    const part = make('section', 'release');
    const h = make('h2', '', `Version ${v}`);
    if (v === info.version) h.append(make('small', '', 'this one'));
    part.append(h);
    let lines = log[v];
    if (cards.length) {
      const grid = make('div', 'cards');
      grid.append(...cards.map((f) => featureCard(f, state, s)));
      part.append(grid);
      lines = lines.filter((line) => !cards.some((f) => line.startsWith(f.news || f.name)));
    }
    if (lines.length) {
      const ul = make('ul');
      for (const line of lines) ul.append(make('li', '', browserAPI.keys(line)));
      part.append(ul);
    }
    return part;
  };

  // the newest ones in full, until one of them brought something to try
  let full = versions.findIndex((v) => FEATURES.filter((f) => f.since === v).length > 2) + 1;
  full = Math.min(Math.max(full, 1), 3);
  for (const v of versions.slice(0, full)) box.append(release(v, FEATURES.filter((f) => f.since === v)));
  for (const v of versions.slice(full, full + 6)) {
    const d = make('details', 'older');
    d.append(make('summary', '', `Version ${v}`));
    d.addEventListener('toggle', () => {
      if (!d.open || d.children.length > 1) return;
      const part = release(v, FEATURES.filter((f) => f.since === v));
      part.querySelector('h2').remove();
      d.append(part);
    });
    box.append(d);
  }
})();
