'use strict';

// The paper's corner on the new tab page: folded, with today's headline, until it has been opened.
(async () => {
  const box = document.getElementById('paper-tile');
  async function look() {
    const p = await browserAPI.paperWaiting().catch(() => null);
    box.hidden = !p || p.seen;
    if (box.hidden) return;
    const h = new Date().getHours();
    const name = `${h >= 4 && h < 12 ? 'Morning' : h >= 12 && h < 17 ? 'Afternoon' : 'Evening'} Paper`;
    box.querySelector('.fold-name').textContent = name;
    box.querySelector('.fold-title').textContent = p.title;
    box.querySelector('.fold-words').textContent = p.words;
    box.querySelector('small').textContent = `${p.count} ${p.count === 1 ? 'story' : 'stories'} \u00b7 ${p.minutes < 60 ? `${p.minutes} min` : `${Math.floor(p.minutes / 60)} h ${p.minutes % 60} min`}`;
    box.setAttribute('aria-label', `${name}: ${p.title}`);
    const img = box.querySelector('img');
    if (p.lead && !img.src) {
      const bytes = await browserAPI.paperPicture(p.id, p.lead.n);
      if (bytes) img.src = URL.createObjectURL(new Blob([bytes]));
    }
    img.hidden = !img.src;
  }
  browserAPI.onPaper(look);
  look();
})();
