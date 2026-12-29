'use strict';

// Windows' minimize, maximize and close (drawn by ui/index.html), pressed the way a person does it: the
// window decides first whether a press drags it (-webkit-app-region), and only then does the page get it.
// A click made in the page skips that, so it can't tell. On Windows the window itself is asked what lies
// there; on the Mac real mouse events go to the same page, made to look like Windows.
//   node scripts/buttons-test.js   (after `npm run build`)

const { execFileSync } = require('child_process');
const http = require('http');
const { check, harness, realMouse, same, sleep } = require('./test-harness');

const site = http.createServer((q, s) => s.end('<title>x</title>'));
const isWin = process.platform === 'win32';
const LAYOUTS = {
  normal: { verticalTabs: false, compactMode: false, verticalTabsCollapsed: false },
  compact: { verticalTabs: false, compactMode: true, verticalTabsCollapsed: false },
  vertical: { verticalTabs: true, compactMode: false, verticalTabsCollapsed: false },
  'vertical, collapsed': { verticalTabs: true, compactMode: false, verticalTabsCollapsed: true },
};

// What Windows takes each point for: 1 the page's, 2 the title bar (a press drags the window)
function hits(handle, points) {
  const script = `Add-Type 'using System; using System.Runtime.InteropServices; public class U { [DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, IntPtr l); }'
${points.map(([x, y]) => `[U]::SendMessage([IntPtr]${handle}, 0x84, [IntPtr]0, [IntPtr]${((y & 0xffff) << 16) | (x & 0xffff)}).ToInt64()`).join('\n')}`;
  return execFileSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).trim().split(/\s+/).map(Number);
}

async function buttons() {
  const mouse = !isWin && realMouse();
  await t.main("w.win.setIgnoreMouseEvents(false); globalThis.did = []; w.win.minimize = () => did.push('min'); w.win.maximize = () => did.push('max'); w.win.close = () => did.push('close'); return 1");
  if (!isWin) await t.ui("document.body.classList.remove('mac'); document.body.classList.add('win'); return 1");
  for (const [name, set] of Object.entries(LAYOUTS)) {
    await t.main(`req('./lib/settings').set(${JSON.stringify(set)}); did.length = 0; return 1`);
    await sleep(700);
    const at = await t.ui("return ['win-min', 'win-max', 'win-close'].map((id) => { const r = document.getElementById(id).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })");
    if (isWin) {
      const [handle, ...points] = await t.main(`const b = w.win.getContentBounds(); return [String(w.win.getNativeWindowHandle().readBigUInt64LE()), ...${JSON.stringify(at)}.map(([x, y]) => { const p = E.screen.dipToScreenPoint({ x: Math.round(b.x + x), y: Math.round(b.y + y) }); return [p.x, p.y]; })]`);
      const got = hits(handle, points);
      check(`${name}: a press on the buttons is the page’s, not a drag`, same(got, [1, 1, 1]), got.join());
      continue;
    }
    const was = await t.main('return w.win.getPosition()');
    for (const [x, y] of at) {
      await t.main(`const { tap } = req(${JSON.stringify(mouse)}); const h = w.win.getNativeWindowHandle(); tap(h, 0, ${x}, ${y}); await sleep(90); tap(h, 1, ${x}, ${y}); await sleep(150); return 1`);
    }
    const did = await t.main('return did');
    check(`${name}: minimize, maximize and close answer a real press`, same(did, ['min', 'max', 'close']) && same(was, await t.main('return w.win.getPosition()')), did.join() || 'nothing');
  }
}

const t = harness({ file: __filename, ports: 9640, site, parts: { buttons } });
t.start();
