'use strict';

// Tabs that forget (lib/burner.js), calls (lib/calls.js), what others see while the screen is shared
// (lib/sharing.js), routines (lib/routines.js) and recorded tasks (lib/replay.js).
//
//   node scripts/live-test.js            all parts, two at a time
//   node scripts/live-test.js <part>     burner | call | sharing | routines | replay | meet
//
// Needs no network, and never opens the real microphone, camera or screen: Chromium's pretend devices
// stand in for them, macOS isn't asked for permission, and the "screen" is one of the test's own tabs.

const http = require('http');
const { check, harness, same, sleep } = require('./test-harness');

const CALL = `<!doctype html><title>Design review</title><style>body{margin:0}#them{width:640px;height:360px;display:block}</style><video id="them" autoplay muted playsinline></video><canvas id="c" width="640" height="360" hidden></canvas><script>
  const g = c.getContext('2d'); setInterval(() => { g.fillStyle = 'hsl(' + (Date.now() / 20 % 360) + ' 60% 50%)'; g.fillRect(0, 0, 640, 360); }, 50); them.srcObject = c.captureStream(20);
  let s; const join = async () => (s = await navigator.mediaDevices.getUserMedia({ audio: true, video: true })).getTracks().length;
  const loud = (stream) => new Promise((r) => { const x = new AudioContext(); const a = x.createAnalyser(); x.createMediaStreamSource(stream).connect(a); const d = new Float32Array(a.fftSize); let top = 0; const n = setInterval(() => { a.getFloatTimeDomainData(d); top = Math.max(top, ...d.map(Math.abs)); }, 20); setTimeout(() => { clearInterval(n); x.close(); r(top); }, 1300); });
  let shown = null; const present = () => { navigator.mediaDevices.getDisplayMedia({ video: true }).then((d) => (shown = d), (e) => (shown = e.name)); };
</script>`;
// Works as Google Meet does: its own buttons (icons by name), a copy of the microphone that stays on, a camera
// that's given back while it's off, and a floating window of its own. ?plain: only the media keys' switches.
const MEET = `<!doctype html><title>Standup</title><style>body{margin:0}video{width:640px;height:360px;display:block}</style><video id="me" autoplay muted playsinline></video><div id="bar"></div><script>
  const plain = location.search === '?plain'; let s, spare, mic = false, cam = false, pressed = [], left = false;
  const draw = () => { bar.innerHTML = left || plain ? '' : '<div role="button" data-is-muted="' + mic + '"><i>' + (mic ? 'mic_off' : 'mic') + '</i></div><div role="button" data-is-muted="' + cam + '"><i>' + (cam ? 'videocam_off' : 'videocam') + '</i></div><button><i>call_end</i></button>';
    if (!left && !plain) { bar.children[0].onclick = () => setTimeout(flipMic, 200); bar.children[1].onclick = () => setTimeout(flipCam, 200); bar.children[2].onclick = leave; }
    navigator.mediaSession.setMicrophoneActive(!mic); navigator.mediaSession.setCameraActive(!cam); };
  const flipMic = () => { mic = !mic; pressed.push('mic'); s.getAudioTracks()[0].enabled = !mic; draw(); };
  const flipCam = async () => { cam = !cam; pressed.push('cam'); if (cam) { const v = s.getVideoTracks()[0]; v.stop(); s.removeTrack(v); } else s.addTrack((await navigator.mediaDevices.getUserMedia({ video: true })).getVideoTracks()[0]); draw(); };
  const leave = () => { left = true; for (const t of [...s.getTracks(), ...spare.getTracks()]) t.stop(); draw(); };
  const float = async () => { const p = await documentPictureInPicture.requestWindow({ width: 320, height: 200 }); p.document.body.innerHTML = '<h1 id="inside">Meet</h1>'; return p.innerWidth; };
  const join = async () => { s = await navigator.mediaDevices.getUserMedia({ audio: true, video: true }); spare = new MediaStream(s.getAudioTracks().map((t) => t.clone())); me.srcObject = s; navigator.mediaSession.setActionHandler('togglemicrophone', flipMic); navigator.mediaSession.setActionHandler('togglecamera', flipCam); if (!plain) navigator.mediaSession.setActionHandler('enterpictureinpicture', float); draw(); return 1; };
</script>`;
const site = http.createServer((q, s) => {
  const { pathname } = new URL(q.url, 'http://x');
  s.setHeader('content-type', 'text/html');
  if (pathname === '/call') return s.end(CALL);
  if (pathname === '/meet') return s.end(MEET);
  if (pathname === '/cookies') { s.setHeader('set-cookie', ['who=me; max-age=9999', 'theme=dark']); return s.end(`<!doctype html><title>Cookies</title><p id="had">${q.headers.cookie || 'none'}</p><a href="/cookies?2" target="_blank">more</a><script>localStorage.seen = 1</script>`); }
  if (pathname === '/sheet') return s.end(`<!doctype html><title>Timesheet</title><main id="m"></main><script>setTimeout(() => { m.innerHTML = ${q.url.includes('changed') ? "'<nav><a href=\"/x\">Help</a></nav><section><p>New here</p><div class=\"k2\"><a class=\"zz\" href=\"/entry\">New entry (4)</a></div></section>'" : q.url.includes('renamed') ? "'<a href=\"/entry?r\">Log your time</a>'" : "'<a href=\"/entry\">New entry (3)</a>'"}; }, 300)</script>`);
  if (pathname === '/entry') return s.end(`<!doctype html><title>Entry</title><form action="/saved"><label for="t">Work</label><input id="t" name="t"><label>Day <input name="d" type="date"></label><label>Project <select name="p"><option value="1">One</option><option value="2">Two</option></select></label><label for="s">Password</label><input id="s" type="password"><label><input type="checkbox" name="b"> Billable</label><button>Save</button></form><script>document.addEventListener('click', (e) => { window.real = (window.real === undefined || window.real) && e.isTrusted; });</script>`);
  if (pathname === '/saved') return s.end(`<!doctype html><title>Saved</title><button onclick="document.title = 'Sent'">Send report</button>`);
  s.end(`<!doctype html><title>${pathname.slice(1) || 'home'}</title><p>A page</p>`);
});
// Granted as if the user had said yes before; nothing real is opened
const devices = () => t.main(`E.systemPreferences.getMediaAccessStatus = () => 'granted'; E.systemPreferences.askForMediaAccess = async () => true;
  M.store.data.permissions['${t.at('meet').slice(0, -1)}'] = { camera: 'allow', microphone: 'allow', notifications: 'allow' }; return 1`);
const inTab = (id, code) => t.main(`return M.getTab(w, ${id}).wc.executeJavaScript(${JSON.stringify(code)}, true)`);

async function burner() {
  await t.open(t.at('plain', '/first'));
  const id = await t.main("M.runShortcutAction('burner-tab', w); await sleep(300); return w.activeId");
  check('a burner tab opens on a new tab page of its own', await t.until(() => t.inPage('browser://newtab/', "return document.body.classList.contains('burner')")));
  await t.shot('burner');
  const go = async (tab, p) => { await t.main(`M.getTab(w, ${tab}).wc.loadURL('${t.at('shop', p)}').catch(() => {}); return 1`); await t.until(() => t.main(`const x = M.getTab(w, ${tab}).wc; return !x.isLoading() && x.getURL().endsWith('${p}')`)); };
  await go(id, '/cookies');
  await go(id, '/cookies?again');
  check('it has cookies of its own', (await inTab(id, 'had.textContent')).includes('who=me'));
  check('the rest of the browser never sees them', await t.main("return !(await E.session.defaultSession.cookies.get({})).some((c) => c.name === 'who') && !(await tab.w.tabs[0].wc.session.cookies.get({})).some((c) => c.name === 'who')"));
  const spot = await inTab(id, "(() => { const r = document.querySelector('a').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()");
  await t.click(t.at('shop', '/cookies?again'), ...spot);
  const next = await t.main(`const b = M.getTab(w, ${id}); await sleep(900); return w.activeId === b.id ? (w.tabs.find((x) => x.burner && x.id !== b.id) || {}).id : w.activeId`);
  check('a link opened from it stays with it', !!next && (await t.main(`return M.getTab(w, ${next}).burner === M.getTab(w, ${id}).burner`)) && (await t.until(async () => (await inTab(next, 'had.textContent')).includes('theme=dark'))));
  check('its pages are not in the history', await t.main("await sleep(700); return !req('./history-db').pagesMatching('cookies', 8).length && req('./history-db').pagesMatching('first', 8).length === 1"));
  check('nor in what is saved for the next start', await t.main("M.saveSession && M.saveSession(); return !JSON.stringify(M.store.data).includes('/cookies')"));
  const ses = await t.main(`globalThis.jar = M.getTab(w, ${id}).burner; globalThis.shut = w.closed ? w.closed.length : 0; M.closeTab(w, ${next}); await sleep(200); return (await jar.ses.cookies.get({})).length`);
  check('closing one of its tabs keeps the rest', ses === 2);
  await t.until(() => t.main('return !w.overlay'));
  await t.main(`M.selectTab(w, ${id}); await sleep(300); M.closeTab(w, ${id}); return 1`);
  check('closing the last says what was forgotten', await t.until(() => t.ui("return document.getElementById('ashes').textContent.includes('2 cookies')")));
  await t.shot('burner-ashes');
  check('and forgets it', await t.until(() => t.main("return !(await jar.ses.cookies.get({})).length && !req('./lib/burner').sessions().length")));
  check('the toolbar is itself again', await t.until(() => t.main('return !w.overlay')));
  check('it can’t be opened again', await t.main("M.runShortcutAction('reopen-tab', w); await sleep(400); return !w.tabs.some((x) => x.wc.getURL().includes('/cookies'))"));
}

async function call() {
  await devices();
  const calls = (code) => t.main(`const calls = req('./lib/calls'); ${code}`);
  const first = await t.open(t.at('plain', '/first'));
  const id = await t.open(t.at('meet', '/call'));
  await inTab(id, 'join()');
  check('a page with the microphone becomes a call', await t.until(() => calls("return calls.state() && calls.state().title === 'Design review' && calls.state().camera")));
  check('the toolbar shows it', await t.until(() => t.ui("return !document.getElementById('call-part').hidden && /^0:\\d\\d$/.test(document.querySelector('#call-go span').textContent)")));
  // (tests take no keys from other apps: what would be registered is kept here instead)
  await calls("globalThis.keys = new Map(); E.globalShortcut.register = (k, f) => !!keys.set(k, f); E.globalShortcut.unregister = (k) => keys.delete(k); delete process.env.OPERECS_TEST_BACKGROUND; calls.hold(); process.env.OPERECS_TEST_BACKGROUND = '1'; keys.get('Ctrl+Alt+M')(); return 1");
  check('one key mutes from any app while it lasts', await t.until(() => calls('return calls.state().muted')));
  await sleep(100); // (a key that comes twice at once counts once)
  await calls("keys.get('Ctrl+Alt+M')(); return 1");
  await t.until(() => calls('return !calls.state().muted'));
  check('you are heard', (await inTab(id, 'loud(s)')) > 0.1);
  await t.ui("document.getElementById('call-mic').click(); return 1");
  await t.until(() => calls('return calls.state().muted'));
  check('muted, nothing gets through', (await inTab(id, 'loud(s)')) < 0.001);
  check('nor through a copy, or a new microphone', (await inTab(id, 'const copy = s.clone(); loud(copy).then((v) => { copy.getTracks().forEach((k) => k.stop()); return v; })')) < 0.001 && (await inTab(id, 'navigator.mediaDevices.getUserMedia({ audio: true }).then((x) => loud(x).then((v) => { x.getTracks().forEach((k) => k.stop()); return v; }))')) < 0.001);
  await sleep(5200); // (what the test runs counts as a click for 5 s)
  check('the site can’t switch it back on by itself', (await t.main(`return M.getTab(w, ${id}).wc.executeJavaScript('s.getAudioTracks()[0].enabled = false; s.getAudioTracks()[0].enabled = true; loud(s)')`)) < 0.001);
  check('talking while muted is said', await calls("for (let i = 0; i < 12; i++) calls.level(calls.now().page.wc, 0.4); return calls.state().talking") && (await t.until(() => t.ui("return document.getElementById('call').classList.contains('talking')"))));
  await t.shot('call-muted');
  await inTab(id, 's.getAudioTracks()[0].enabled = false; s.getAudioTracks()[0].enabled = true; 1');
  check('a click on the site’s own button does', !!(await t.until(() => calls('return !calls.state().muted'))));
  await calls('calls.mute(false); return 1');
  check('unmuted, you are heard again', (await inTab(id, 'loud(s)')) > 0.1);
  const float = "const f = E.BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('callfloat'));";
  check('in front, nothing floats', await t.main(`${float} return !f || !f.isVisible()`));
  await t.main(`M.selectTab(w, ${first}); return 1`);
  check('left for another tab, the call floats with its picture', await t.until(() => t.main(`${float} if (!f || !f.isVisible()) return false; const s = await f.webContents.executeJavaScript('floating.state'); return s.live && !!s.box && Math.abs(s.box.ratio - 16 / 9) < 0.01 && f.webContents.executeJavaScript("document.body.classList.contains('pictured')")`)));
  await t.shot('call-float', 'browser://ui/callfloat.html');
  await t.inPage('browser://ui/callfloat.html', "document.getElementById('float-cam').click(); return 1");
  check('the camera goes off from there', await t.until(() => calls('return calls.state().camOff')) && (await inTab(id, "new Promise((r) => { const v = document.createElement('video'); v.muted = true; v.srcObject = s; v.play().then(() => setTimeout(() => { const k = document.createElement('canvas').getContext('2d'); k.drawImage(v, 0, 0, 8, 8); r(Math.max(...k.getImageData(0, 0, 8, 8).data.filter((_, i) => i % 4 < 3))); }, 300)); })")) < 8);
  check('notifications wait', await inTab(id, "new Notification('Dinner at 8') instanceof Notification") && (await t.main("return req('./lib/notifications').waiting()")));
  await t.inPage('browser://ui/callfloat.html', "document.getElementById('float-go').click(); return 1");
  check('a click goes back to the call, and the window leaves', await t.until(() => t.main(`${float} return w.activeId === ${id} && !f.isVisible()`)));
  await inTab(id, 's.getTracks().forEach((k) => k.stop())');
  check('it ends with the microphone', await t.until(() => calls('return calls.state() === null')) && (await t.until(() => t.ui("return document.getElementById('call').hidden"))) && (await t.main("return !keys.size && !req('./lib/notifications').waiting()")));
  await calls("req('./lib/settings').set({ callMode: false }); return 1");
  await inTab(id, 'join()');
  await sleep(1500);
  check('turned off in Settings, there is no call', await calls('return calls.state() === null'));
}

// A site with buttons and a floating window of its own
async function meet() {
  await devices();
  await t.main(`M.store.data.permissions['${t.at('keys').slice(0, -1)}'] = { camera: 'allow', microphone: 'allow' }; return 1`);
  const calls = (code) => t.main(`const calls = req('./lib/calls'); ${code}`);
  const state = () => calls('return calls.state()');
  const first = await t.open(t.at('plain', '/first'));
  for (const url of [t.at('meet', '/meet'), t.at('keys', '/meet?plain')]) {
    const kind = url.includes('plain') ? 'media keys' : 'its buttons';
    const id = await t.open(url);
    const site = () => inTab(id, '({ mic, cam, pressed: pressed.length, on: s.getAudioTracks()[0].enabled })');
    await inTab(id, 'join()');
    check(`${kind}: a call`, !!(await t.until(async () => (await state())?.canMic)));
    await t.ui("document.getElementById('call-mic').click(); return 1");
    check('muted in the toolbar, the site shows it too, pressed once', !!(await t.until(async () => (await site()).mic && (await state()).siteMuted)) && (await sleep(2000), (await site()).pressed === 1), JSON.stringify([await site(), await state()]));
    check('…and nothing of ours is left holding it', !(await state()).muted);
    await inTab(id, 'flipMic()');
    check('unmuted on the site, the toolbar follows, and you are heard', !!(await t.until(async () => { const x = await state(); return !x.muted && !x.siteMuted; })) && (await t.until(() => t.ui("return !document.getElementById('call-mic').classList.contains('off')"))) && (await site()).on);
    await inTab(id, 'flipMic()');
    check('muted on the site, the toolbar shows it', !!(await t.until(() => t.ui("return document.getElementById('call-mic').classList.contains('off')"))));
    await t.ui("document.getElementById('call-mic').click(); return 1");
    check('…and unmutes it from there', !!(await t.until(async () => { const x = await site(); return !x.mic && x.on && !(await state()).siteMuted; })));
    await t.ui("document.getElementById('call-cam').click(); return 1");
    check('the camera goes off on both, and its button stays', !!(await t.until(async () => (await site()).cam && (await state()).siteCamOff && (await state()).camera)) && (await t.ui("return !document.getElementById('call-cam').hidden")), JSON.stringify(await state()));
    await t.ui("document.getElementById('call-cam').click(); return 1");
    check('…and on again', !!(await t.until(async () => !(await site()).cam && !(await state()).siteCamOff)) && (await inTab(id, 's.getVideoTracks()[0].readyState')) === 'live');
    if (kind === 'media keys') { await inTab(id, 'leave()'); check('it ends', !!(await t.until(async () => !(await state())))); break; }

    const windows = () => t.main("const p = req('./lib/pip').of(M.getTab(w, " + id + ").wc); const f = E.BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes('callfloat')); return { own: !!p && p.isVisible() && p.isAlwaysOnTop() && [p.getContentSize(), p.getTitle(), await p.webContents.executeJavaScript('document.body.textContent')], ours: !!f && f.isVisible() }");
    const width = await inTab(id, 'float()');
    let is = await t.until(async () => { const x = await windows(); return x.own && x; });
    check('the site’s own floating window opens', width > 100 && is && same(is.own[0], [320, 200]) && is.own[1].includes('meet') && is.own[2] === 'Meet', JSON.stringify([width, is]));
    await t.main(`M.selectTab(w, ${first}); return 1`);
    await sleep(1600);
    check('…and ours stays away', (await windows()).own && !(await windows()).ours);
    await inTab(id, 'documentPictureInPicture.window.close()');
    await sleep(1800);
    check('closed, nothing comes in its place', same(await windows(), { own: false, ours: false }), JSON.stringify(await windows()));
    await t.main(`M.selectTab(w, ${id}); await sleep(600); M.selectTab(w, ${first}); return 1`);
    check('leaving the tab opens the site’s own, not ours', !!(await t.until(async () => { const x = await windows(); return x.own && !x.ours; })) && (await sleep(1200), !(await windows()).ours), JSON.stringify(await windows()));
    await t.main(`M.selectTab(w, ${id}); return 1`);
    check('…and coming back closes it', !!(await t.until(async () => !(await windows()).own)));
    await calls("calls.act('leave'); return 1");
    check('leaving presses its red button; the tab stays', !!(await t.until(async () => !(await state()))) && (await inTab(id, 'left')) && (await t.main(`return !!M.getTab(w, ${id})`)));
  }
}

async function sharing() {
  await devices();
  await t.main("const b = req('./bookmarks'); b.add({ title: 'Payroll', url: 'https://pay.example/' }); req('./lib/settings').set({ showBookmarksBar: true }); return 1");
  await t.open(t.at('plain', '/secret-plan'));
  const nt = await t.open('browser://newtab/');
  const id = await t.open(t.at('meet', '/call'));
  await t.main("const wc = w.tabs.find((x) => x.wc.getURL().includes('secret')).wc; const thumbnail = await wc.capturePage(); E.desktopCapturer.getSources = async () => [{ id: 'screen:1:0', name: 'Test display', thumbnail, isTab: true, wc }]; return 1");
  const pick = async () => { await inTab(id, 'shown = null; present(); 1'); await t.until(() => t.ui("return !document.getElementById('screenpicker').hidden")); };
  const choose = (n = 0) => t.ui(`document.querySelectorAll('.sp-item')[${n}].click(); document.getElementById('sp-share').click(); return 1`);
  const names = () => t.ui("return [...document.querySelectorAll('.tab .title, #bmbar .bm')].map((x) => x.textContent).join('|')");
  await pick();
  await t.ui("document.getElementById('sp-cancel').click(); return 1");
  check('cancelled, the page is told so', await t.until(async () => (await inTab(id, 'shown')) === 'NotAllowedError'), await inTab(id, 'String(shown)'));
  check('before, the names are there', (await names()).includes('secret-plan') && (await names()).includes('Payroll'));
  await pick();
  await t.shot('sharing-pick');
  await choose();
  const gave = await t.until(() => inTab(id, 'shown && shown.getVideoTracks ? shown.getVideoTracks()[0].readyState : null'));
  check('the page gets the screen', gave === 'live');
  check('by then the other names are gone', !/secret|Payroll/.test(await names()) && (await names()).includes('Design review'));
  check('from the whole toolbar', !/secret-plan|Payroll|pay\.example/.test(await t.ui("const all = document.documentElement.cloneNode(true); all.querySelector('#room').remove(); return all.outerHTML")));
  await t.shot('sharing-on');
  check('the search box keeps them too', !/secret-|Payroll|pay\.example/.test(JSON.stringify(await t.ui("return Promise.all([['secret', 'words'], ['pay', 'words'], ['secret', 'best'], ['', 'best']].map(([text, first]) => api.boxFind(text, { first, complete: true })))"))));
  check('the new tab page is only a search box', await t.until(() => t.inPage('browser://newtab/', "return document.body.classList.contains('veiled') && getComputedStyle(document.getElementById('f')).visibility === 'visible' && [...document.querySelectorAll('main.newtab > *')].filter((x) => getComputedStyle(x).visibility === 'visible').length <= 2")));
  await t.main("M.runShortcutAction('step-back', w); return 1");
  check('step back shows only this page', await t.until(() => t.ui("return room.state.up && !/secret-plan/.test([...document.querySelectorAll('.room-card')].filter((c) => c.offsetWidth).map((c) => c.getAttribute('aria-label')).join())")));
  await t.shot('sharing-room');
  await t.ui('room.back(); return 1');
  await t.until(() => t.main('return !w.overlay'));
  check('notifications wait', await t.main("return req('./lib/notifications').waiting()"));
  await t.ui("document.getElementById('share-eye').click(); return 1");
  check('a click on the eye shows them', await t.until(async () => (await names()).includes('secret-plan')));
  await t.ui("document.getElementById('share-eye').click(); return 1");
  await t.until(async () => !(await names()).includes('secret-plan'));
  await t.ui("document.getElementById('share-stop').click(); return 1");
  check('stopped, all is back', await t.until(async () => (await names()).includes('secret-plan') && (await names()).includes('Payroll') && (await inTab(id, "shown.getVideoTracks()[0].readyState")) === 'ended'));
  check('and notifications come again', await t.until(() => t.main("return !req('./lib/notifications').waiting() && req('./lib/sharing').state(w) === null")));
  await pick();
  await choose((await t.ui("return [...document.querySelectorAll('.sp-item')].findIndex((x) => x.textContent.includes('secret-plan'))")));
  check('a tab on its own hides nothing', await t.until(() => t.main("const s = req('./lib/sharing').state(w); return !!s && s.kind === 'tab' && !s.veiled")) && (await names()).includes('secret-plan'));
  await t.until(() => inTab(id, '!!shown && !!shown.getTracks'));
  await inTab(id, 'shown.getTracks().forEach((k) => k.stop())');
  check('the page can stop as well', await t.until(() => t.main("return req('./lib/sharing').state(w) === null")));
  await t.main("req('./lib/settings').set({ safeSharing: false }); return 1");
  await pick();
  await choose();
  check('turned off in Settings, nothing is hidden', await t.until(() => t.main("const s = req('./lib/sharing').state(w); return !!s && !s.veiled")) && (await names()).includes('Payroll'));
  void nt;
}

async function routines() {
  // the sentences
  const { read, whenIn, doesIn, nameFor } = require('../pages/routine-words');
  const of = (text, more) => { const r = read(text, more); return JSON.stringify([r.days, r.at, r.till, r.pages, r.block, [r.quiet, r.look, r.space, r.replay, r.these, r.tidy].filter(Boolean)]); };
  const SAID = [
    ['weekdays at 9, open linear.app and gmail, and close social media until 5', [[1, 2, 3, 4, 5], '09:00', '17:00', ['https://linear.app/', 'https://mail.google.com/'], ['@social'], []]],
    ['Mon to Thu from 9 to 17:30 block youtube and x.com, no notifications', [[1, 2, 3, 4], '09:00', '17:30', [], ['youtube.com', 'x.com'], [true]]],
    ['every day at 9 pm go dark for 2 hours', [[0, 1, 2, 3, 4, 5, 6], '21:00', '23:00', [], [], ['dark']]],
    ['when I open the browser show https://Example.com/A?b=C', [null, 'start', null, ['https://Example.com/A?b=C'], [], []]],
    ['saturdays at 10 run Monday report', [[6], '10:00', null, [], [], ['p1']], { replays: [{ id: 'p1', name: 'Monday report' }] }],
    ['tuesday at 5 open these tabs, close them after', [[2], '17:00', null, [], [], [true, true]]],
    ['hello there', [null, null, null, [], [], []]],
  ];
  for (const [text, want, more] of SAID) check(`“${text}”`, of(text, more) === JSON.stringify(want), of(text, more) === JSON.stringify(want) ? '' : of(text, more));
  const r = read(SAID[0][0]);
  check('and back into words', whenIn(r) === 'Weekdays at 9:00' && doesIn(r).map((d) => d.text).join('; ') === 'opens linear.app and mail.google.com; keeps social media closed until 17:00' && nameFor(r) === 'Work');

  // the page
  const P = 'browser://routines/';
  await t.open(P);
  const say = (text) => t.inPage(P, `const f = document.getElementById('words'); f.value = ${JSON.stringify(text)}; f.dispatchEvent(new Event('input')); return [document.querySelectorAll('#echo mark').length, document.getElementById('add').disabled]`);
  check('it needs to know when and what', (await say('open the paper'))[1] === true && (await say('at 9'))[1] === true);
  const [marks, off] = await say(`weekdays at 9, open ${t.at('one', '/a')} and ${t.at('two', '/b')} and block blocked.localhost until 5, no notifications`);
  check('what is understood lights up', marks === 7 && !off, `${marks}`);
  await t.shot('routine-said', P);
  await t.inPage(P, "document.getElementById('add').click(); return 1");
  const id = await t.until(() => t.main('return (M.store.data.routines || []).length === 1 && M.store.data.routines[0].id'));
  check('added, it stands in the week on its days', await t.until(() => t.inPage(P, "return document.querySelectorAll('.bk').length === 5 && document.querySelectorAll('.rt').length === 1")));
  await t.shot('routine-week', P);
  // a drag of the block, in the page itself
  await t.main("const { x, y, width, height } = await M.activeTab(w).wc.executeJavaScript(\"(() => { document.getElementById('week').scrollIntoView({ block: 'center' }); const r = document.querySelector('.bk').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height, all: document.getElementById('days').getBoundingClientRect().width }; })()\"); const wc = M.activeTab(w).wc; const at = [Math.round(x + 30), Math.round(y + height / 2)]; wc.sendInputEvent({ type: 'mouseDown', x: at[0], y: at[1], button: 'left', clickCount: 1 }); for (let i = 1; i <= 6; i++) { wc.sendInputEvent({ type: 'mouseMove', x: at[0] + i * 12, y: at[1], button: 'left', modifiers: ['leftButtonDown'] }); await sleep(30); } wc.sendInputEvent({ type: 'mouseUp', x: at[0] + 72, y: at[1], button: 'left', clickCount: 1 }); return 1");
  check('dragged, it moves on all its days', await t.until(() => t.main("const r = M.store.data.routines[0]; const min = (x) => Number(x.slice(0, 2)) * 60 + Number(x.slice(3)); return min(r.at) > 560 && min(r.till) - min(r.at) === 480 && r.days.length === 5")));

  // its time comes
  const R = (code) => t.main(`const R = req('./lib/routines'); const r = R.list()[0]; ${code}`);
  await R("E.powerMonitor.getSystemIdleTime = () => 0; R.save({ ...r, at: '09:00', till: '17:00' }); R.list()[0].last = null; return 1");
  const due = (when) => R(`return R.due(r, new Date('${when}'))`);
  check('due at its time on its days, and if the browser opens later', !(await due('2027-01-04T08:59:00')) && (await due('2027-01-04T09:00:00')) && (await due('2027-01-04T15:00:00')) && !(await due('2027-01-04T17:00:00')) && !(await due('2027-01-03T10:00:00')));
  check('once a day', await R("r.last = '2027-01-04'; const no = R.due(r, new Date('2027-01-04T10:00:00')); r.last = null; return !no && R.due(r, new Date('2027-01-05T10:00:00'))"));
  const blocked = await t.open(t.at('blocked', '/feed'));
  await t.inPage(P, "[...document.querySelectorAll('.rt .head > button')].at(-1).click(); return 1");
  check('started: its pages open, together in a group', await t.until(() => t.main("const mine = w.tabs.filter((x) => /\\/(a|b)$/.test(x.wc.getURL())); return mine.length === 2 && !!mine[0].groupId && mine[0].groupId === mine[1].groupId && w.groups.find((g) => g.id === mine[0].groupId).name === 'Work'")));
  check('the site is closed, and says by what', await t.until(() => t.main(`const x = M.getTab(w, ${blocked}); return x.wc.getURL().startsWith('browser://error') && (await x.wc.executeJavaScript("document.getElementById('detail').textContent")).includes('“Work”')`)));
  check('notifications wait', await t.main("return req('./lib/notifications').waiting()"));
  check('the toolbar shows it', await t.until(() => t.ui("return !document.getElementById('routine').hidden && document.querySelector('.rt-name').textContent === 'Work'")));
  await t.shot('routine-on');
  await R('await R.end(r.id); return 1');
  check('over, all of it is taken back', await t.until(() => t.main(`return M.getTab(w, ${blocked}).wc.getURL().endsWith('/feed') && !req('./lib/notifications').waiting() && !Object.keys(M.store.data.routineLive).length`)) && (await t.until(() => t.ui("return document.getElementById('routine').hidden"))));
  await R("M.store.data.settings.theme = 'system'; R.save({ ...r, tidy: true, look: 'dark', pages: [...r.pages, { url: 'http://three.localhost:" + t.PORT + "/c' }] }); for (const x of w.tabs.filter((y) => /\\/(a|b)$/.test(y.wc.getURL()))) M.closeTab(w, x.id); await sleep(300); await R.run(r.id, { byHand: true }); return 1");
  check('three pages are one group too', await t.until(() => t.main("const mine = w.tabs.filter((x) => /\\/(a|b|c)$/.test(x.wc.getURL())); return mine.length === 3 && !!mine[0].groupId && mine.every((x) => x.groupId === mine[0].groupId)")));
  check('the look changes for as long as it lasts', (await t.main('return M.store.data.settings.theme')) === 'dark');
  await t.main(`M.selectTab(w, ${blocked}); return 1`);
  await R("M.store.data.routineLive[r.id].until = Date.now() - 1; R.look(); return 1");
  check('at its end its tabs go away, if asked to', await t.until(() => t.main("return M.store.data.settings.theme === 'system' && !w.tabs.some((x) => /\\/(a|b|c)$/.test(x.wc.getURL()))")));
  check('nonsense isn’t kept', await R("return R.clean({ at: '25:00', pages: [{ url: 'https://a.example/' }] }) === null && R.clean({ at: '09:00' }) === null && R.clean({ at: '09:00', pages: [{ url: 'file:///etc/passwd' }, { url: 'javascript:1' }] }) === null"));
  void id;
}

async function replay() {
  const id = await t.open(t.at('work', '/sheet'));
  const js = (code) => t.main(`return M.activeTab(w).wc.executeJavaScript(${JSON.stringify(code)}, true)`);
  const title = (want, ms) => t.until(() => t.main(`return M.activeTab(w).wc.getTitle() === '${want}'`), ms);
  const click = async (sel) => {
    await t.until(() => js(`!!document.querySelector('${sel}')`));
    await t.main(`const wc = M.activeTab(w).wc; const [x, y] = await wc.executeJavaScript("(() => { const r = document.querySelector('${sel}').getBoundingClientRect(); return [Math.round(r.x + r.width / 2), Math.round(r.y + r.height / 2)]; })()"); for (const type of ['mouseDown', 'mouseUp']) wc.sendInputEvent({ type, x, y, button: 'left', clickCount: 1 }); await sleep(160); return 1`);
  };
  const type = (text) => t.main(`await M.activeTab(w).wc.insertText('${text}'); await sleep(120); return 1`);
  const steps = () => t.main("return M.store.data.replays[0].steps.map((s) => [s.do, s.name, s.value, s.ask, s.stop].filter((x) => x !== undefined).join(' '))");
  const R = (code) => t.main(`const R = req('./lib/replay'); const r = R.list()[0]; ${code}`);
  await t.main("M.runShortcutAction('record-task', w); await sleep(400); return 1");
  check('recording shows in the toolbar', await t.until(() => t.ui("return document.getElementById('routine').className === 'recording'")));
  await click('main a');
  await title('Entry');
  await t.main('await sleep(400); return 1');
  await click('#t');
  await type('Lamp drawings');
  await click('#s');
  await type('hunter2');
  await click('[name=b]');
  await click('form button');
  await title('Saved');
  await t.main('await sleep(400); return 1');
  await click('button');
  await t.main("M.runShortcutAction('record-task', w); await sleep(300); return 1");
  const got = await steps();
  check('each thing done is a step', JSON.stringify(got) === JSON.stringify(['click New entry (3)', 'type Work Lamp drawings', 'type Password  secret', 'click Billable', 'click Save', 'click Send report true']), got.join(' / '));
  check('a password is never written down', !(await t.main("return JSON.stringify(M.store.data).includes('hunter2')")));
  check('it has a key', await R('return r.key === 1'));

  // again: the page looks a little different by now, and is in another tab
  await R("R.update(r.id, { name: 'Report', steps: r.steps.filter((s) => s.ask !== 'secret') }); r.url = r.url + '?changed'; M.selectTab(w, w.tabs[0].id); return 1");
  await t.main("M.runShortcutAction('replay-1', w); return 1");
  check('one key does it again, though the page has changed', await title('Saved', 15000));
  check('it stops in front of what can’t be taken back', await t.until(() => t.main("await sleep(1200); return req('./lib/replay').state(w)?.playing === M.activeTab(w).id && M.activeTab(w).wc.getTitle() === 'Saved'")));
  await t.shot('replay-asks', t.at('work', '/saved'));
  await t.main("const wc = M.activeTab(w).wc; wc.focus(); wc.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' }); return 1");
  check('Escape ends it', await t.until(() => R('return R.state(w) === null')) && (await js('document.title')) === 'Saved');
  check('what was typed got there', (await js('location.search')).includes('t=Lamp+drawings') && (await js('location.search')).includes('b=on'));

  // values that change
  const today = await t.main("const d = new Date(); return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')");
  check('today’s date, as it was written then', await R("const made = new Date(2026, 11, 28).getTime(); const now = new Date(2027, 0, 5); return JSON.stringify(['2026-12-28', '28/12/2026', '12/28/2026', 'Dec 28, 2026', 'whatever'].map((v) => R.today(v, made, now))) === JSON.stringify(['2027-01-05', '05/01/2027', '01/05/2027', 'Jan 5, 2027', '2027-01-05'])"));
  await R(`R.update(r.id, { steps: [r.steps[0], r.steps[1], { do: 'type', kind: 'date', name: 'Day', value: '', ask: 'date', find: { css: '[name=d]', tag: 'input', kind: 'date', role: 'field', name: 'Day' } }, { do: 'choose', name: 'Project', value: '2', label: 'Two', find: { css: '[name=p]', tag: 'select', role: 'list', name: 'Project One Two' } }, r.steps[3]] }); r.url = r.url.replace('?changed', '?renamed'); R.play(r.id, { w }); return 1`);
  await title('Timesheet');
  await t.main('await sleep(9500); return 1'); // (it looks for eight seconds)
  await t.shot('replay-lost', t.at('work', '/sheet'));
  await click('main a');
  check('what it can’t find you show it once', await title('Saved', 12000), await js('location.search'));
  check('and it is learned', await R("return r.steps[0].find.name === 'Log your time'"));
  check('dates and lists are filled in', (await js('location.search')).includes(`d=${today}&p=2`), await js('location.search'));
  await t.until(() => R('return R.state(w) === null'));
  await t.main("M.runShortcutAction('replay-1', w); return 1");
  check('the next time it finds it itself', await title('Saved', 9000));
  await t.until(() => R('return R.state(w) === null'));
  const P = 'browser://routines/';
  await t.open(P);
  check('it is on the page of routines, step by step', await t.until(() => t.inPage(P, "const row = document.querySelector('.tape'); if (!row) return false; row.querySelector('.what').click(); return row.querySelectorAll('.step').length === 5")));
  await t.shot('replay-steps', P);
  await R('const p = M.createWindow({ private: true, hidden: true }); await sleep(300); R.record(p); const none = R.state(p) === null; p.win.destroy(); return none').then((ok) => check('private windows record nothing', ok));
  void id;
}

const t = harness({ file: __filename, parts: { burner, call, sharing, routines, replay, meet }, ports: 9020, site, args: ['--use-fake-device-for-media-stream', '--disable-audio-output'] });
t.start();
