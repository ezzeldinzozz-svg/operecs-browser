'use strict';

// Every single setting, for the search box: read from the Settings page itself, so there's no second list
// to keep. A setting there is a .set row: <b>name</b>, <i>explanation</i>, then the control, whose id is
// also its address (browser://settings/#tint-bar).

const fs = require('fs');
const path = require('path');

const plain = (s) => s.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/\s+/g, ' ').trim();

function read(html) {
  const list = [];
  for (const panel of html.split('<section class="settings-panel"').slice(1)) {
    const page = plain(/data-title="([^"]+)"/.exec(panel)[1]);
    for (const [, tag, attrs, name, note, rest] of panel.matchAll(/<(label|div) class="set[^"]*"([^>]*)><span><b>([^<]+)<\/b>(?:<i[^>]*>([\s\S]*?)<\/i>)?<\/span>([\s\S]*?)<\/\1>/g)) {
      const id = (/\bid="([^"]+)"/.exec(tag === 'label' ? rest : `${attrs}${rest}`) || /\bid="([^"]+)"/.exec(attrs) || [])[1];
      const words = (/data-w="([^"]+)"/.exec(attrs) || ['', ''])[1];
      if (id) list.push({ id, title: plain(name), page, keywords: [plain(note || ''), ...words.split(' ')].filter(Boolean) });
    }
  }
  return list;
}

let index = null;
const all = () => (index ||= read(fs.readFileSync(path.join(__dirname, '..', 'pages', 'settings.html'), 'utf8')));

module.exports = { all, read };
