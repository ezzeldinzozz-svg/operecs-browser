'use strict';

// Where the tests get the phone remote's page: its repository next to this one (operecs-remote, folder
// "Operecs Remote"), or else what is live, which is what GitHub's machines use. PHONE_PAGE=<folder> for another, PHONE_PAGE=live for the live one.

const fs = require('fs');
const os = require('os');
const path = require('path');

const LIVE = 'https://remote.operecs.com';

module.exports = async () => {
  const near = process.env.PHONE_PAGE || path.join(__dirname, '..', '..', 'Operecs Remote', 'page');
  if (near !== 'live' && (process.env.PHONE_PAGE || fs.existsSync(path.join(near, 'index.html')))) return near;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'operecs-phone-page-'));
  process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));
  const take = async (file) => {
    const res = await fetch(`${LIVE}/${file === 'index.html' ? '' : file}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(`${LIVE}: ${file} answered ${res.status}`);
    const body = Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(path.join(dir, file), body);
    return String(body);
  };
  // the page, and every script and style it names
  const page = await take('index.html');
  for (const [, file] of page.matchAll(/(?:src|href)="\/?([\w-]+\.(?:js|css))[^"]*"/g)) await take(file);
  return dir;
};
