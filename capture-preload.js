'use strict';

// Runs in every frame of web pages (registered as a session preload). It wraps
// getUserMedia/getDisplayMedia in the page so the browser can show which tabs are using the
// camera, microphone or screen, and stop them. Electron has no capture events of its own.
//
// Best effort: a page could capture through an untracked path. The OS (macOS menu bar,
// Windows taskbar) still shows its own indicators, which pages can't affect.

const { contextBridge, ipcRenderer, webFrame } = require('electron');

// What this page needs to know before any of its own scripts run (frameStart in lib/ipc.js). The page
// waits for the answer, so everything is asked at once.
const web = /^https?:$/.test(location.protocol);
const start = (web && ipcRenderer.sendSync('frame:start')) || {};

// ---- Ad blocker scriptlets (adblock.js), before any of the page's own scripts run
if (web) {
  // Each in its own block: several declare the same helpers (class JSONPath…) at the top, and in one
  // shared scope every one after the first failed with "already declared"
  for (const code of start.scripts || []) webFrame.executeJavaScript(`{\n${code}\n}`).catch(() => {});
}

// ---- Windows: thinner scrollbars on websites (Chromium's overlay scrollbar flags do nothing
// there in Electron). A user-level style, so a site's own scrollbar style always wins.
if (process.platform === 'win32' && web) {
  webFrame.insertCSS(
    `::-webkit-scrollbar { width: 10px; height: 10px; }
     ::-webkit-scrollbar-track, ::-webkit-scrollbar-corner { background: transparent; }
     ::-webkit-scrollbar-thumb { min-height: 32px; border: 2px solid transparent; border-radius: 5px; background: rgba(128, 128, 128, .6) padding-box; }
     ::-webkit-scrollbar-thumb:hover { background-color: rgba(128, 128, 128, .85); }`,
    { cssOrigin: 'user' },
  );
}

// ---- Look like the Chrome we say we are. Pages (and bot checks such as Cloudflare's) expect a
// browser presenting as Chrome to have window.chrome.app / csi / loadTimes, which Electron
// lacks, and they flag functions whose source shows they were replaced. So: fill in those
// objects, and have every function Operecs adds to pages report itself as built-in code.
// Runs first, so the later wrappers in this file can register through it.
if (web) {
  try {
    contextBridge.executeInMainWorld({
      func: () => {
        const ours = new WeakSet();
        const toString = Function.prototype.toString;
        const patched = {
          toString() {
            return ours.has(this) ? `function ${this.name || ''}() { [native code] }` : toString.call(this);
          },
        }.toString;
        ours.add(patched);
        Object.defineProperty(Function.prototype, 'toString', { value: patched, writable: true, configurable: true });
        Object.defineProperty(window, Symbol.for('operecs.native'), {
          value: (fn, name) => {
            if (typeof fn !== 'function') return fn;
            if (name && !fn.name) Object.defineProperty(fn, 'name', { value: name }); // assigned functions have no name
            ours.add(fn);
            return fn;
          },
        });

        // Next/previous/play/pause as the site registered them for media keys, for the phone remote
        // (lib/remote.js) and call mode: handlers(action) runs one, handlers(action, true) only says if it exists.
        const actions = new Map();
        const session = window.MediaSession && MediaSession.prototype;
        if (session && session.setActionHandler) {
          const original = session.setActionHandler;
          const wrapped = {
            setActionHandler(action, handler) {
              const result = original.apply(this, arguments);
              if (typeof handler === 'function') actions.set(String(action), handler);
              else actions.delete(String(action));
              return result;
            },
          }.setActionHandler;
          ours.add(wrapped);
          session.setActionHandler = wrapped;
          Object.defineProperty(window, Symbol.for('operecs.media'), {
            value: (action, ask, more) => {
              const handler = actions.get(action);
              if (handler && !ask) handler({ ...more, action });
              return !!handler;
            },
          });
        }

        const chrome = window.chrome || {};
        const fn = (name, impl) => {
          Object.defineProperty(impl, 'name', { value: name });
          ours.add(impl);
          return impl;
        };
        if (!chrome.app) {
          chrome.app = {
            isInstalled: false,
            InstallState: { DISABLED: 'disabled', INSTALLED: 'installed', NOT_INSTALLED: 'not_installed' },
            RunningState: { CANNOT_RUN: 'cannot_run', READY_TO_RUN: 'ready_to_run', RUNNING: 'running' },
            getDetails: fn('getDetails', () => null),
            getIsInstalled: fn('getIsInstalled', () => false),
            installState: fn('installState', (cb) => cb && cb('not_installed')),
            runningState: fn('runningState', () => 'cannot_run'),
          };
        }
        const nav = () => performance.getEntriesByType('navigation')[0] || {};
        if (!chrome.csi) {
          chrome.csi = fn('csi', () => ({ startE: Math.round(performance.timeOrigin), onloadT: Math.round(performance.timeOrigin + (nav().loadEventEnd || 0)), pageT: performance.now(), tran: 15 }));
        }
        if (!chrome.loadTimes) {
          chrome.loadTimes = fn('loadTimes', () => {
            const n = nav();
            const t = (ms) => (performance.timeOrigin + (ms || 0)) / 1000;
            return {
              requestTime: t(n.requestStart), startLoadTime: t(n.startTime), commitLoadTime: t(n.responseStart),
              finishDocumentLoadTime: t(n.domContentLoadedEventEnd), finishLoadTime: t(n.loadEventEnd), firstPaintTime: t(n.domInteractive),
              firstPaintAfterLoadTime: 0, navigationType: 'Other', wasFetchedViaSpdy: n.nextHopProtocol === 'h2',
              wasNpnNegotiated: n.nextHopProtocol === 'h2', npnNegotiatedProtocol: n.nextHopProtocol || 'unknown',
              wasAlternateProtocolAvailable: false, connectionInfo: n.nextHopProtocol || 'http/1.1',
            };
          });
        }
        if (!window.chrome) Object.defineProperty(window, 'chrome', { value: chrome, writable: true, configurable: true, enumerable: true });
      },
    });
  } catch {
    // page world not available
  }
}

if (web) {
  let page = null;
  try {
    page = contextBridge.executeInMainWorld({
      func: (report, level, look, off) => {
        const none = { stop: () => {}, mute: () => {}, watch: () => {}, turn: () => {}, leave: () => {}, float: () => {} };
        if (!navigator.mediaDevices || typeof MediaStreamTrack !== 'function') return none;
        const native = window[Symbol.for('operecs.native')] || ((f) => f);
        const proto = MediaStreamTrack.prototype;
        const enabled = Object.getOwnPropertyDescriptor(proto, 'enabled');
        const cloneTrack = proto.clone;
        const live = new Set();
        let watching = false; // a call (lib/calls.js)
        const mine = new WeakSet(); // the camera's and microphone's tracks, and their copies
        const wants = new WeakMap(); // what the page set `enabled` to; what it really is also depends on call mode (lib/calls.js)
        const on = (t) => wants.get(t) !== false;
        const hold = (t) => enabled.set.call(t, on(t) && !off[t.kind]);

        // ---- the site's own switches. Muting presses the site's button, so both always say the same: the
        // one it gave to the media keys (togglemicrophone, togglecamera), or on Google Meet the button itself.
        // Until the site has followed, or where there is no such button, the track is held silent (off).
        const media = window[Symbol.for('operecs.media')] || (() => false);
        const ACTION = { audio: 'togglemicrophone', video: 'togglecamera' };
        const says = {}; // what the site told the media session: { audio: true } is muted
        const session = window.MediaSession && MediaSession.prototype;
        for (const [name, kind] of [['setMicrophoneActive', 'audio'], ['setCameraActive', 'video']]) {
          const original = session && session[name];
          if (!original) continue;
          session[name] = native({ [name](active) { const r = original.apply(this, arguments); says[kind] = !active; send(); return r; } }[name]);
        }
        const meet = /^meet\./.test(location.hostname);
        const DRAWN = { audio: /^mic(_|$)/, video: /^videocam(_|$)/, leave: /^call_end$/ }; // the names of Meet's icons, the same in every language
        const drawn = (b, what) => [...b.querySelectorAll('i')].some((i) => DRAWN[what].test(i.textContent.trim()));
        const buttonFor = (kind) => {
          if (!meet) return null;
          const all = [...document.querySelectorAll('button[data-is-muted], [role="button"][data-is-muted]')];
          return all.find((b) => drawn(b, kind)) || (all.length === 2 && !all.some((b) => drawn(b, 'audio') || drawn(b, 'video')) ? all[kind === 'audio' ? 0 : 1] : null);
        };
        const siteOff = (kind) => { // true, false, or undefined when it doesn't say
          const b = buttonFor(kind);
          if (b) return b.dataset.isMuted === 'true';
          return media(ACTION[kind], true) ? says[kind] : undefined;
        };
        const canPress = (kind) => !!buttonFor(kind) || (media(ACTION[kind], true) && says[kind] !== undefined);
        const tried = { audio: { at: 0, n: 0 }, video: { at: 0, n: 0 } };
        const press = (kind, want) => {
          tried[kind].at = Date.now();
          tried[kind].n++;
          const b = buttonFor(kind);
          if (b) b.click();
          else media(ACTION[kind], false, { isActivating: !want });
          setTimeout(send, 250);
          setTimeout(send, 1700);
        };
        // Held silent, but the site knows better by now: it follows, or is asked again (twice at most)
        const settle = () => {
          for (const kind of ['audio', 'video']) {
            if (!off[kind] || !canPress(kind)) continue;
            if (siteOff(kind)) { off = { ...off, [kind]: false }; tried[kind].n = 0; for (const t of live) if (mine.has(t)) hold(t); } else if (tried[kind].n < 2 && Date.now() - tried[kind].at > 1500) press(kind, true);
          }
        };
        const turn = (kind, want) => {
          off = { ...off, [kind]: want };
          for (const t of live) if (mine.has(t)) hold(t);
          tried[kind] = { at: 0, n: 0 };
          if (want) settle();
          else if (siteOff(kind) && canPress(kind)) press(kind, false);
          send();
        };

        // ---- windows the page fills itself: lib/pip.js
        let small = null;
        let auto = false; // opened because the tab was left, not by a click
        let videoOut = false;
        const dpip = window.top === window && window.DocumentPictureInPicture && DocumentPictureInPicture.prototype;
        if (dpip && dpip.requestWindow) {
          dpip.requestWindow = native({ async requestWindow(options = {}) {
            if (!navigator.userActivation.isActive) throw new DOMException("Failed to execute 'requestWindow' on 'DocumentPictureInPicture': Document PiP requires user activation", 'NotAllowedError');
            if (small && !small.closed) {
              small.close();
              for (let i = 0; i < 20 && !small.closed; i++) await new Promise((r) => setTimeout(r, 25));
              await new Promise((r) => setTimeout(r, 60));
            }
            const { width = 0, height = 0 } = options || {};
            const p = window.open('about:blank', 'operecs-pip', `popup,width=${Math.round(Number(width)) || 360},height=${Math.round(Number(height)) || 260}`);
            if (!p) throw new DOMException("Failed to execute 'requestWindow' on 'DocumentPictureInPicture': Internal error: no window", 'InvalidStateError');
            small = p;
            for (let i = 0; i < 50 && !p.innerWidth && !p.closed; i++) await new Promise((r) => setTimeout(r, 20)); // (it has a size once it's on screen)
            p.addEventListener('pagehide', () => { if (small === p) { small = null; auto = false; send(); } });
            this.dispatchEvent(new DocumentPictureInPictureEvent('enter', { window: p }));
            send();
            return p;
          } }.requestWindow);
          Object.defineProperty(dpip, 'window', { configurable: true, enumerable: true, get: native({ get window() { return small && !small.closed ? small : null; } }.__lookupGetter__('window')) });
        }
        document.addEventListener('enterpictureinpicture', () => { videoOut = true; send(); }, true);
        document.addEventListener('leavepictureinpicture', () => { videoOut = false; send(); }, true);

        const send = () => {
          settle();
          const state = { camera: false, microphone: false, screen: false, micOff: true, camOff: true };
          for (const t of [...live]) {
            if (t.readyState !== 'live') {
              live.delete(t);
              continue;
            }
            if (t.__screen) state.screen = true;
            else if (t.kind === 'video') { state.camera = true; if (on(t)) state.camOff = false; }
            else if (t.kind === 'audio') { state.microphone = true; if (on(t)) state.micOff = false; }
          }
          const [mic, cam] = [siteOff('audio'), siteOff('video')];
          state.micOff = mic ?? (state.microphone && state.micOff);
          state.camOff = cam ?? (state.camera && state.camOff);
          // Meet gives a camera that's off back, and sometimes the microphone: the call goes on
          state.call = state.microphone || (watching && !!buttonFor('audio'));
          state.canCam = state.camera || (watching && canPress('video'));
          state.canMic = canPress('audio');
          state.held = { audio: !!off.audio, video: !!off.video };
          state.canLeave = media('hangup', true) || (meet && !!leaveButton());
          state.floats = videoOut;
          state.canFloat = media('enterpictureinpicture', true);
          report(state);
          if (watching) meterOn();
        };
        const follow = (track, screen) => {
          if (screen) Object.defineProperty(track, '__screen', { value: true });
          else { mine.add(track); hold(track); }
          live.add(track);
          track.addEventListener('ended', send);
          const stop = track.stop.bind(track);
          Object.defineProperty(track, 'stop', { value: native(() => (stop(), send()), 'stop'), configurable: true });
        };
        const watch = (stream, screen) => {
          for (const track of stream.getTracks()) follow(track, screen);
          send();
          return stream;
        };
        const { getUserMedia, getDisplayMedia } = MediaDevices.prototype;
        Object.assign(MediaDevices.prototype, {
          getUserMedia() { return getUserMedia.apply(this, arguments).then((stream) => watch(stream, false)); },
          // (cancelled in the picker, Electron says "aborted"; sites wait for what Chrome says, and show an error otherwise)
          getDisplayMedia() {
            return getDisplayMedia.apply(this, arguments).then((stream) => watch(stream, true), (err) => {
              throw err && err.name === 'AbortError' ? new DOMException('Permission denied by user', 'NotAllowedError') : err;
            });
          },
        });
        native(MediaDevices.prototype.getUserMedia);
        native(MediaDevices.prototype.getDisplayMedia);

        // Muted by call mode, a track stays muted whatever the page does with it; the page sees what it set itself
        Object.defineProperty(proto, 'enabled', {
          ...enabled,
          get: native({ get enabled() { return mine.has(this) ? on(this) : enabled.get.call(this); } }.__lookupGetter__('enabled')),
          set: native({ set enabled(v) {
            if (!mine.has(this)) return void enabled.set.call(this, v);
            const was = on(this);
            wants.set(this, !!v);
            // you muted in the toolbar and unmute on a site that has no button for us: a real click counts
            if (v && !was && off[this.kind] && !canPress(this.kind) && navigator.userActivation.isActive) off = { ...off, [this.kind]: false };
            hold(this);
            send();
          } }.__lookupSetter__('enabled')),
        });
        const copied = (from, to) => { if (mine.has(from)) { wants.set(to, on(from)); follow(to, false); } return to; };
        proto.clone = native({ clone() { return copied(this, cloneTrack.call(this)); } }.clone);
        const cloneStream = MediaStream.prototype.clone;
        MediaStream.prototype.clone = native({ clone() {
          const to = cloneStream.call(this);
          for (const kind of ['getAudioTracks', 'getVideoTracks']) { const from = this[kind](); to[kind]().forEach((t, i) => from[i] && copied(from[i], t)); }
          return to;
        } }.clone);

        // How loud the microphone is (also while muted: "you're muted"), measured on a copy that goes nowhere
        const Context = window.AudioContext;
        let meter = null;
        function meterOff() {
          if (!meter) return;
          const { context, node, track } = meter;
          meter = null;
          node.onaudioprocess = null;
          track.stop();
          context.close().catch(() => {});
        }
        function meterOn() {
          const source = [...live].find((t) => t.kind === 'audio' && !t.__screen && t.readyState === 'live');
          if (!source) return meterOff();
          if (meter && meter.source === source) return;
          meterOff();
          try {
            const track = cloneTrack.call(source);
            enabled.set.call(track, true);
            const context = new Context();
            const node = context.createScriptProcessor(2048, 1, 1); // (timers are slow in a tab out of sight; this isn't)
            const silent = context.createGain();
            silent.gain.value = 0;
            context.createMediaStreamSource(new MediaStream([track])).connect(node);
            node.connect(silent).connect(context.destination);
            let n = 0;
            let sum = 0;
            node.onaudioprocess = (e) => {
              const d = e.inputBuffer.getChannelData(0);
              for (let i = 0; i < d.length; i += 4) sum += d[i] * d[i];
              n++;
              if (n % 2 === 0) { level(Math.sqrt(sum / (d.length / 2))); sum = 0; }
              if (n % 14 === 1) look(best());
            };
            meter = { source, track, context, node };
            context.resume().catch(() => {});
          } catch {
            meter = null;
          }
        }
        // Meet's buttons, and what the site says, are looked at again whenever they change
        let eyes = null;
        let seen = '';
        const again = () => {
          const now = JSON.stringify([siteOff('audio'), siteOff('video'), !!buttonFor('audio')]);
          if (now !== seen) { seen = now; send(); }
        };
        function eyesOn(open) {
          if (open === !!eyes || !meet) return;
          if (!open) { eyes.m.disconnect(); clearInterval(eyes.t); eyes = null; return; }
          eyes = { m: new MutationObserver(again), t: setInterval(again, 1000) };
          eyes.m.observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['data-is-muted'] });
        }
        const leaveButton = () => [...document.querySelectorAll('button')].find((b) => drawn(b, 'leave'));
        // The largest video of somebody else, as parts of the page; your own only if there is no other
        function best() {
          let top = null;
          for (const v of document.querySelectorAll('video')) {
            if (!v.videoWidth || v.ended) continue;
            const r = v.getBoundingClientRect();
            const x = Math.max(0, r.left);
            const y = Math.max(0, r.top);
            const [width, height] = [Math.min(innerWidth, r.right) - x, Math.min(innerHeight, r.bottom) - y];
            if (width < 60 || height < 45) continue;
            const s = v.srcObject;
            const own = !!s && !!s.getVideoTracks && s.getVideoTracks().some((t) => mine.has(t));
            const size = width * height * (own ? 0.001 : 1);
            if (!top || size > top.size) top = { size, x: x / innerWidth, y: y / innerHeight, width: width / innerWidth, height: height / innerHeight, ratio: width / height };
          }
          return top;
        }
        return {
          stop: (onlyScreen) => {
            for (const t of [...live]) if (!onlyScreen || t.__screen) t.stop();
            send();
          },
          mute: (next) => {
            off = next;
            for (const t of live) if (mine.has(t)) hold(t);
          },
          turn,
          leave: () => { if (!media('hangup')) leaveButton()?.click(); },
          // The site's own floating window, when the call's tab is left (Meet's), and away with it when you're back
          float: (open) => {
            if (open) { auto = true; media('enterpictureinpicture', false, { enterPictureInPictureReason: 'contentoccluded' }); } else if (auto && small) small.close();
          },
          watch: (next) => {
            if (watching === next) return;
            watching = next;
            eyesOn(next);
            if (next) send();
            if (next) meterOn();
            else meterOff();
          },
        };
      },
      args: [
        (state) => ipcRenderer.send('capture:state', state),
        (value) => ipcRenderer.send('call:level', value),
        (box) => ipcRenderer.send('call:look', box),
        start.callOff || { audio: false, video: false },
      ],
    });
  } catch {
    page = null;
  }
  ipcRenderer.on('call:mute', (_e, off) => page && page.mute(off));
  ipcRenderer.on('call:turn', (_e, kind, want) => page && page.turn(kind === 'video' ? 'video' : 'audio', !!want));
  ipcRenderer.on('call:leave', () => page && page.leave());
  ipcRenderer.on('call:float', (_e, open) => page && page.float(!!open));
  ipcRenderer.on('call:watch', (_e, on) => page && page.watch(on));
  ipcRenderer.on('capture:stop', (_e, onlyScreen) => page && page.stop(!!onlyScreen));
}

// ---- Global Privacy Control: navigator.globalPrivacyControl matches the Sec-GPC header

if (web) {
  if (start.gpc) {
    try {
      contextBridge.executeInMainWorld({
        func: () => Object.defineProperty(Navigator.prototype, 'globalPrivacyControl', { get: () => true, configurable: true }),
      });
    } catch {
      // page world not available
    }
  }
}

// ---- Notifications: name the site (like Chrome's attribution line) and bring its tab forward
// when the user clicks one. Electron shows them as native notifications but knows nothing of tabs.
// Notifications sent from service workers (registration.showNotification) aren't covered.

// Until the user has decided for the site, Chromium reports "denied" (Electron's permission
// check is yes/no); pages then hide their "turn on notifications" button. Report "default" /
// "prompt" instead while the site hasn't been asked.
let hushed = !!start.hushed;
ipcRenderer.on('notification:hush', (_e, on) => { hushed = on; });
if (web && typeof window.Notification === 'function') {
  try {
    contextBridge.executeInMainWorld({
      func: (report, shown, badge, host, undecided, waiting) => {
        const native = window[Symbol.for('operecs.native')] || ((f) => f);
        const tell = (title, o) => shown({ title: String(title), body: String((o && o.body) || ''), tag: String((o && o.tag) || '') });
        const Native = window.Notification;
        class Notification extends Native {
          constructor(title, options) {
            // During a call or while the screen is shared nothing pops up: the page gets one that looks
            // the same, and it's in the list behind the bell (lib/notifications.js)
            if (Native.permission === 'granted' && waiting()) {
              const held = Object.setPrototypeOf(new EventTarget(), Notification.prototype);
              const o = options || {};
              const values = { title: String(title), body: String(o.body || ''), tag: String(o.tag || ''), icon: String(o.icon || ''), data: o.data ?? null, silent: true, onclick: null, onshow: null, onclose: null, onerror: null, close: () => {} };
              for (const [k, value] of Object.entries(values)) Object.defineProperty(held, k, { value, writable: true, configurable: true });
              tell(title, options);
              return held;
            }
            const opts = { ...(options || {}) };
            opts.body = opts.body ? `${opts.body}\n${host}` : host;
            super(title, opts);
            this.addEventListener('click', () => report());
            if (Native.permission === 'granted') tell(title, options);
          }
          static get permission() {
            const real = Native.permission;
            return real === 'denied' && undecided ? 'default' : real;
          }
          static requestPermission(cb) {
            return Native.requestPermission().then((result) => {
              undecided = false;
              if (typeof cb === 'function') cb(result);
              return result;
            });
          }
        }
        window.Notification = Notification;
        native(Notification);
        native(Object.getOwnPropertyDescriptor(Notification, 'permission').get);
        native(Notification.requestPermission);
        // shown by the page through its service worker's registration (ones the worker sends by itself can't be seen here)
        if (window.ServiceWorkerRegistration && ServiceWorkerRegistration.prototype.showNotification) {
          const show = ServiceWorkerRegistration.prototype.showNotification;
          ServiceWorkerRegistration.prototype.showNotification = function (title, options) {
            if (Native.permission === 'granted' && waiting()) { tell(title, options); return Promise.resolve(); }
            return show.apply(this, arguments).then((r) => {
              tell(title, options);
              return r;
            });
          };
          native(ServiceWorkerRegistration.prototype.showNotification, 'showNotification');
        }
        // the unread count an installed app sets on its icon
        if (window.Navigator && Navigator.prototype.setAppBadge) {
          const p = Navigator.prototype;
          p.setAppBadge = { setAppBadge(count) { badge(count === undefined ? 1 : Number(count)); return Promise.resolve(); } }.setAppBadge;
          p.clearAppBadge = { clearAppBadge() { badge(0); return Promise.resolve(); } }.clearAppBadge;
          native(p.setAppBadge, 'setAppBadge');
          native(p.clearAppBadge, 'clearAppBadge');
        }
      },
      args: [
        () => ipcRenderer.send('notification:click'),
        (data) => ipcRenderer.send('notification:shown', data),
        (count) => ipcRenderer.send('app:badge', count),
        location.hostname.replace(/^www\./, ''),
        !!start.askNotifications,
        () => hushed,
      ],
    });
  } catch {
    // page world not available
  }
}

// ---- Camera, microphone, location, notifications…: "denied" is what Chromium reports until the user decides;
// tell the page "prompt", so it asks.
if (web) {
  try {
    contextBridge.executeInMainWorld({
      func: (undecided) => {
        const native = window[Symbol.for('operecs.native')] || ((f) => f);
        const query = Permissions.prototype.query;
        Permissions.prototype.query = { query(desc) {
          return query.call(this, desc).then(async (status) => {
            if (status.state !== 'denied' || !(await undecided(String(desc.name)))) return status;
            return new Proxy(status, {
              get: (t, k) => { if (k === 'state') return 'prompt'; const v = Reflect.get(t, k, t); return typeof v === 'function' ? v.bind(t) : v; },
              set: (t, k, v) => Reflect.set(t, k, v, t),
            });
          });
        } }.query;
        native(Permissions.prototype.query, 'query');
      },
      args: [(name) => ipcRenderer.invoke('permission:undecided', name)],
    });
  } catch {
    // page world not available
  }
}

// ---- Unsaved changes: Electron can only run a page's beforeunload by actually closing it, so
// on quit / window close the browser asks this instead: would the page's beforeunload handlers
// warn? (Same idea as Chrome's check; only after the user has interacted with the page.)

if (web) {
  try {
    contextBridge.executeInMainWorld({
      func: () => {
        const native = window[Symbol.for('operecs.native')] || ((f) => f);
        const handlers = new Set();
        const add = EventTarget.prototype.addEventListener;
        const remove = EventTarget.prototype.removeEventListener;
        EventTarget.prototype.addEventListener = function (type, fn, options) {
          if (this === window && type === 'beforeunload' && fn) handlers.add(fn);
          return add.call(this, type, fn, options);
        };
        native(EventTarget.prototype.addEventListener, 'addEventListener');
        EventTarget.prototype.removeEventListener = function (type, fn, options) {
          if (this === window && type === 'beforeunload') handlers.delete(fn);
          return remove.call(this, type, fn, options);
        };
        native(EventTarget.prototype.removeEventListener, 'removeEventListener');
        Object.defineProperty(window, Symbol.for('operecs.wouldWarnOnUnload'), {
          value: () => {
            if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return false;
            let warn = false;
            const event = {
              type: 'beforeunload',
              target: window,
              currentTarget: window,
              preventDefault() {
                warn = true;
              },
              stopPropagation() {},
              stopImmediatePropagation() {},
              get returnValue() {
                return '';
              },
              set returnValue(value) {
                if (value !== undefined && value !== null && value !== false) warn = true;
              },
            };
            for (const fn of handlers) {
              try {
                const result = typeof fn === 'function' ? fn.call(window, event) : fn.handleEvent(event);
                if (typeof result === 'string') warn = true;
              } catch {
                // a broken handler doesn't block quitting
              }
            }
            if (typeof window.onbeforeunload === 'function') {
              try {
                const result = window.onbeforeunload(event);
                if (result !== undefined && result !== null && result !== false) warn = true;
              } catch {
                // as above
              }
            }
            return warn;
          },
        });
      },
    });
  } catch {
    // page world not available
  }
}

// ---- Address & contact autofill. Runs in this isolated world: the page never sees saved
// addresses until the user picks one. Focusing an address field asks the browser to show its
// list under the field (drawn by the browser, outside the page); picking one fills the visible
// address fields of that form. Submitting a form with an address offers to save it.

if (web && window === window.top) {
  const AUTOCOMPLETE = {
    name: 'name', 'given-name': 'given-name', 'family-name': 'family-name', organization: 'organization',
    'street-address': 'address-line1', 'address-line1': 'address-line1', 'address-line2': 'address-line2',
    'address-level2': 'city', 'address-level1': 'region', 'postal-code': 'postal', country: 'country',
    'country-name': 'country', email: 'email', tel: 'tel', 'tel-national': 'tel',
  };
  const PATTERNS = [
    ['email', /e-?mail/i],
    ['tel', /phone|\btel\b|mobile|cell/i],
    ['given-name', /first.?name|given.?name|\bfname\b|forename/i],
    ['family-name', /last.?name|family.?name|surname|\blname\b/i],
    ['organization', /company|organi[sz]ation|business.?name/i],
    ['address-line2', /address.?(line)?.?2|\bapt\b|apartment|suite|\bunit\b|\bflat\b/i],
    ['address-line1', /address|street|\baddr\b|line.?1/i],
    ['city', /\bcity\b|\btown\b|locality/i],
    ['region', /\bstate\b|province|region|county/i],
    ['postal', /\bzip\b|postal|postcode|post.?code/i],
    ['country', /country/i],
    ['name', /full.?name|your.?name|^\s*name\s*$/i],
  ];
  const SKIP = /password|card|\bcvv\b|\bcvc\b|security.?code|captcha|coupon|promo|search|username|login|otp|verification/i;

  function fieldType(el) {
    const isInput = el instanceof HTMLInputElement;
    if (!isInput && !(el instanceof HTMLSelectElement) && !(el instanceof HTMLTextAreaElement)) return null;
    if (isInput && !['text', 'email', 'tel', ''].includes(el.type)) return null;
    if (el.disabled || el.readOnly) return null;
    const tokens = (el.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/);
    if (tokens.some((t) => t.startsWith('cc-') || t.endsWith('password') || t === 'one-time-code' || t === 'username')) return null;
    for (const t of tokens) if (AUTOCOMPLETE[t]) return AUTOCOMPLETE[t];
    const labels = el.labels ? [...el.labels].map((l) => l.textContent).join(' ') : '';
    const text = [el.name, el.id, el.placeholder, el.getAttribute('aria-label'), labels].filter(Boolean).join(' ');
    if (!text || SKIP.test(text)) return null;
    for (const [type, re] of PATTERNS) if (re.test(text)) return type;
    if (el.type === 'email') return 'email';
    if (el.type === 'tel') return 'tel';
    return null;
  }

  const visible = (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden';
  const fieldsIn = (scope) => [...scope.querySelectorAll('input, select, textarea')].map((el) => [el, fieldType(el)]).filter(([el, t]) => t && visible(el));

  function valueFor(type, a) {
    const parts = (a.name || '').trim().split(/\s+/);
    switch (type) {
      case 'name': return a.name;
      case 'given-name': return parts.length > 1 ? parts.slice(0, -1).join(' ') : parts[0];
      case 'family-name': return parts.length > 1 ? parts[parts.length - 1] : '';
      case 'organization': return a.organization;
      case 'address-line1': return a.street;
      case 'address-line2': return a.street2;
      case 'city': return a.city;
      case 'region': return a.region;
      case 'postal': return a.postal;
      case 'country': return a.country;
      case 'email': return a.email;
      case 'tel': return a.phone;
      default: return '';
    }
  }

  function setValue(el, value) {
    if (el instanceof HTMLSelectElement) {
      const want = value.toLowerCase();
      const option = [...el.options].find((o) => o.value.toLowerCase() === want || o.text.trim().toLowerCase() === want) ||
        [...el.options].find((o) => o.text.trim().toLowerCase().startsWith(want));
      if (!option) return;
      el.value = option.value;
    } else {
      // the prototype's setter, so frameworks (React, Vue…) notice the change
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value').set;
      setter.call(el, value);
    }
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  let current = null;
  let available = !!start.addresses;
  ipcRenderer.on('autofill:available', (_e, value) => (available = value === true));

  // Sign-in fields, for "Fill from Apple Passwords": a password that isn't a new one, or the name beside it.
  const isPassword = (el) => el instanceof HTMLInputElement && el.type === 'password' && !/new-password|cc-/.test(el.autocomplete);
  function signInField(el) {
    if (!(el instanceof HTMLInputElement) || el.disabled || el.readOnly) return false;
    if (isPassword(el)) return true;
    if (!['text', 'email', 'tel'].includes(el.type)) return false;
    if (/\busername\b/.test(el.autocomplete)) return true;
    const near = [...(el.form || document).querySelectorAll('input[type=password]')];
    if (near.length !== 1 || !isPassword(near[0])) return false; // two passwords: a sign-up or a change
    return !!(el.form || near[0].form === null) && !!(el.compareDocumentPosition(near[0]) & Node.DOCUMENT_POSITION_FOLLOWING);
  }

  // The name and the password this field belongs to; one of them may not be there (yet).
  function signInFields(el) {
    const inputs = [...(el.form || document).querySelectorAll('input')].filter((i) => i === el || (visible(i) && !i.disabled && !i.readOnly));
    const password = isPassword(el) ? el : inputs.find((i) => isPassword(i) && (el.compareDocumentPosition(i) & Node.DOCUMENT_POSITION_FOLLOWING)) || null;
    if (el !== password) return { name: el, password };
    const before = inputs.slice(0, inputs.indexOf(el)).filter((i) => ['text', 'email', 'tel'].includes(i.type));
    return { name: before.reverse().find((i) => /\busername\b/.test(i.autocomplete)) || before[0] || null, password };
  }

  const show = (el, type) => {
    const r = el.getBoundingClientRect();
    const password = type === 'sign-in' && !!signInFields(el).password; // (a page that asks for the name first needs none)
    ipcRenderer.send('autofill:show', { type, password, rect: { x: r.left, y: r.top, width: r.width, height: r.height } });
  };
  document.addEventListener('focusin', (e) => {
    const type = start.passwords && signInField(e.target) ? 'sign-in' : available && fieldType(e.target);
    if (!type) return;
    current = e.target;
    if (!e.target.value) show(e.target, type);
  }, true);
  document.addEventListener('focusout', () => ipcRenderer.send('autofill:hide'), true);
  document.addEventListener('input', (e) => {
    if (e.target === current && e.isTrusted) ipcRenderer.send('autofill:hide'); // typing: get out of the way
  }, true);
  window.addEventListener('scroll', () => current && ipcRenderer.send('autofill:hide'), { passive: true, capture: true });

  ipcRenderer.on('autofill:fill', (_e, address) => {
    if (!current || !address) return;
    const scope = current.closest('form') || document;
    for (const [el, type] of fieldsIn(scope)) {
      const value = valueFor(type, address);
      if (value) setValue(el, value);
    }
  });

  ipcRenderer.on('autofill:login', (_e, login) => {
    if (!login || login.host !== location.hostname || !current || !current.isConnected || !signInField(current)) return;
    const { name, password } = signInFields(current);
    if (name && login.username) setValue(name, login.username);
    if (password && login.password) setValue(password, login.password);
  });

  // Offer to save what was typed into an address form.
  document.addEventListener('submit', (e) => {
    if (!(e.target instanceof HTMLFormElement)) return;
    const a = {};
    for (const [el, type] of fieldsIn(e.target)) {
      const v = ((el instanceof HTMLSelectElement ? el.selectedOptions[0]?.text : el.value) || '').trim();
      if (!v) continue;
      const key = { 'address-line1': 'street', 'address-line2': 'street2', tel: 'phone' }[type] || type;
      if (key === 'given-name') a.name = `${v} ${a.name || ''}`.trim();
      else if (key === 'family-name') a.name = `${a.name || ''} ${v}`.trim();
      else a[key] = v;
    }
    if (a.name && (a.street || a.email || a.phone)) ipcRenderer.send('autofill:offer', a);
  }, true);
}

// ---- Privacy & site features: fingerprinting protection, per-site autoplay, cookie-banner
// auto-reject, registerProtocolHandler, two-finger swipe back/forward, selection screenshot,
// and read aloud.

if (web) {
  // 1. Fingerprinting protection (canvas, WebGL, AudioContext, hardware concurrency) +
  //    per-site autoplay blocking + navigator.registerProtocolHandler
  if (start.site) {
    try {
      contextBridge.executeInMainWorld({
        func: (seed, blockAutoplay, reportProtocol, appleChip) => {
          const native = window[Symbol.for('operecs.native')] || ((f) => f);
          if (seed !== null) {
            // What a site reads back differs a little from what was drawn or played, in the same way for
            // as long as Operecs runs and differently on each site: too little to see or hear, enough
            // that two sites can't tell it's the same computer. Small reads (a colour picker) stay exact.
            const nudge = (pixels) => {
              for (let i = 0; i < 16; i++) {
                if (!((seed >>> i) & 1)) continue;
                if (pixels[i * 4 + 3]) pixels[i * 4 + 2] ^= 1; // a shade of blue
                else pixels[i * 4 + 3] = 1; // an empty pixel has no colour
              }
            };
            const canvas2d = CanvasRenderingContext2D.prototype;
            const { getImageData } = canvas2d;
            canvas2d.getImageData = { getImageData(sx, sy, sw, sh) {
              const image = getImageData.apply(this, arguments);
              if (image.data instanceof Uint8ClampedArray && image.data.length >= 1024) nudge(image.data);
              return image;
            } }.getImageData;
            native(canvas2d.getImageData);
            const { toDataURL } = HTMLCanvasElement.prototype;
            HTMLCanvasElement.prototype.toDataURL = { toDataURL() {
              if (this.width >= 16 && this.width * this.height >= 256) {
                try {
                  const copy = document.createElement('canvas'); // the page's own stays as it drew it
                  copy.width = this.width;
                  copy.height = this.height;
                  const ctx = copy.getContext('2d');
                  ctx.drawImage(this, 0, 0);
                  const corner = getImageData.call(ctx, 0, 0, 16, 1);
                  nudge(corner.data);
                  ctx.putImageData(corner, 0, 0);
                  return toDataURL.apply(copy, arguments);
                } catch {
                  // it may not be read (a picture from another site): the page gets the error it expects
                }
              }
              return toDataURL.apply(this, arguments);
            } }.toDataURL;
            native(HTMLCanvasElement.prototype.toDataURL);
            // the graphics chip, as Chrome names it, without saying which. Only where it can be true: a PC that
            // says it has Apple's looks like a fake browser, and there is no one name that fits all PCs
            const CHIP = !appleChip ? {} : { 0x9245: 'Google Inc. (Apple)', 0x9246: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)' };
            for (const gl of [window.WebGLRenderingContext?.prototype, window.WebGL2RenderingContext?.prototype]) {
              if (!gl) continue;
              const { getParameter } = gl;
              gl.getParameter = { getParameter(name) {
                const value = getParameter.apply(this, arguments);
                return (value && CHIP[name]) || value;
              } }.getParameter;
              native(gl.getParameter);
            }
            if (window.AudioBuffer) {
              const { getChannelData } = AudioBuffer.prototype;
              const changed = new WeakSet();
              AudioBuffer.prototype.getChannelData = { getChannelData() {
                const samples = getChannelData.apply(this, arguments);
                if (!changed.has(samples)) {
                  changed.add(samples);
                  const by = ((seed & 0xff) + 1) * 1e-9;
                  for (let i = 0, step = Math.max(1, samples.length >> 4); i < samples.length; i += step) if (samples[i]) samples[i] += by;
                }
                return samples;
              } }.getChannelData;
              native(AudioBuffer.prototype.getChannelData);
            }
            for (const [name, value] of [['hardwareConcurrency', 8], ['deviceMemory', 8]]) {
              const own = Object.getOwnPropertyDescriptor(Navigator.prototype, name);
              if (!own) continue;
              const get = Object.getOwnPropertyDescriptor({ get [name]() { return value; } }, name).get;
              Object.defineProperty(Navigator.prototype, name, { ...own, get: native(get) });
            }
          }

          if (blockAutoplay) {
            const origPlay = HTMLMediaElement.prototype.play;
            HTMLMediaElement.prototype.play = function (...args) {
              const active = navigator.userActivation ? navigator.userActivation.hasBeenActive : true;
              if (!active && !this.muted && this.volume > 0) {
                return Promise.reject(new DOMException('Autoplay is blocked for this site.', 'NotAllowedError'));
              }
              return origPlay.apply(this, args);
            };
            native(HTMLMediaElement.prototype.play, 'play');
          }

          const SAFE_SCHEMES = new Set(['bitcoin', 'geo', 'im', 'irc', 'ircs', 'magnet', 'mailto', 'matrix', 'mms', 'news', 'nntp', 'openpgp4fpr', 'sftp', 'sip', 'sms', 'smsto', 'ssh', 'tel', 'urn', 'webcal', 'wtai', 'xmpp']);
          Navigator.prototype.registerProtocolHandler = function (scheme, url) {
            const s = String(scheme || '').trim().toLowerCase();
            if (!SAFE_SCHEMES.has(s) && !/^web\+[a-z]+$/.test(s)) {
              throw new DOMException(`Scheme "${s}" is not allowed.`, 'SecurityError');
            }
            const resolved = new URL(String(url || ''), location.href);
            if (resolved.origin !== location.origin || !resolved.href.includes('%s')) {
              throw new DOMException('Handler URL must be on the same site and include "%s".', 'SyntaxError');
            }
            reportProtocol(s, resolved.href);
          };
          native(Navigator.prototype.registerProtocolHandler, 'registerProtocolHandler');
        },
        args: [
          start.site.fingerprintSeed,
          start.site.blockAutoplay,
          (scheme, url) => ipcRenderer.send('protocol:register', { scheme, url }),
          process.platform === 'darwin' && process.arch === 'arm64',
        ],
      });
    } catch {
      // page world not available
    }
  }

  // 2. Cookie banner auto-reject (top frame)
  if (start.site && start.site.rejectCookies && window === window.top) {
    const REJECT_SELECTORS = [
      '#onetrust-reject-all-handler',
      '#CybotCookiebotDialogBodyButtonDecline',
      '#didomi-notice-disagree-button',
      '.qc-cmp2-summary-buttons button[mode="secondary"]',
      '#truste-consent-required',
      '.cmplz-deny',
      '.cm-btn-decline',
      '.osano-cm-deny',
      '.osano-cm-button--type_deny',
      '[data-cookie-refuse]',
      'button[data-testid="uc-deny-all-button"]',
      'button[id*="reject-all" i]',
      'button[class*="reject-all" i]',
    ];
    const REJECT_TEXT = /^(reject all|decline all|deny all|refuse all|only necessary|necessary only|essential only|use necessary cookies only|reject optional cookies|do not accept|continue without accepting)$/i;

    const tryRejectCookieBanner = () => {
      for (const sel of REJECT_SELECTORS) {
        const btn = document.querySelector(sel);
        if (btn && btn instanceof HTMLElement && btn.getClientRects().length > 0) {
          btn.click();
          return true;
        }
      }
      const containers = document.querySelectorAll('[id*="cookie" i], [class*="cookie" i], [id*="consent" i], [class*="consent" i], [id*="gdpr" i], [class*="gdpr" i], [aria-label*="cookie" i], [aria-label*="consent" i]');
      for (const box of containers) {
        for (const btn of box.querySelectorAll('button, a[role="button"], input[type="button"]')) {
          const label = (btn.textContent || btn.getAttribute('aria-label') || btn.value || '').trim();
          if (REJECT_TEXT.test(label) && btn.getClientRects().length > 0) {
            btn.click();
            return true;
          }
        }
      }
      return false;
    };

    const startCookieWatcher = () => {
      if (tryRejectCookieBanner()) return;
      const obs = new MutationObserver(() => {
        if (tryRejectCookieBanner()) obs.disconnect();
      });
      if (document.documentElement) obs.observe(document.documentElement, { childList: true, subtree: true });
      setTimeout(() => obs.disconnect(), 8000);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', startCookieWatcher, { once: true });
    else startCookieWatcher();
  }
}

// ---- Two-finger horizontal swipe back/forward with an arrow indicator (top frame)
if ((web || /^browser:$/.test(location.protocol)) && window === window.top && location.href !== 'browser://ui/') {
  let swipeX = 0;
  let swipeTimer = null;
  let arrowHost = null;
  let arrowEl = null;

  function canScrollH(target, dx) {
    for (let el = target instanceof Element ? target : document.scrollingElement; el && el !== document; el = el.parentElement) {
      const st = getComputedStyle(el);
      const ox = st.overflowX;
      if ((ox === 'auto' || ox === 'scroll' || el === document.scrollingElement || el === document.documentElement) && el.scrollWidth > el.clientWidth + 2) {
        if (dx < 0 && el.scrollLeft > 0) return true;
        if (dx > 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 1) return true;
      }
    }
    return false;
  }

  function ensureArrow() {
    if (arrowHost && document.documentElement?.contains(arrowHost)) return arrowEl;
    arrowHost = document.createElement('div');
    const root = arrowHost.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      .arrow {
        position: fixed; top: 50%; z-index: 2147483647; width: 42px; height: 42px; margin-top: -21px;
        border-radius: 50%; background: rgba(20, 17, 28, 0.92); color: #f3f1f7;
        border: 1px solid rgba(155, 108, 255, 0.45); box-shadow: 0 10px 28px rgba(0,0,0,0.45);
        display: flex; align-items: center; justify-content: center; pointer-events: none;
        font: 600 18px/1 -apple-system, sans-serif; opacity: 0; transition: opacity 0.12s;
      }
      .arrow.ready { background: linear-gradient(135deg, #9b6cff 0%, #6e3ce0 100%); color: #fff; }
    `;
    arrowEl = document.createElement('div');
    arrowEl.className = 'arrow';
    root.append(style, arrowEl);
    document.documentElement?.append(arrowHost);
    return arrowEl;
  }

  window.addEventListener('wheel', (e) => {
    if (!e.isTrusted) return;
    if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.3 || Math.abs(e.deltaX) < 1.5) return;
    if (canScrollH(e.target, e.deltaX)) {
      swipeX = 0;
      return;
    }
    swipeX += -e.deltaX;
    const dir = swipeX > 0 ? 'back' : 'forward';
    const dist = Math.min(Math.abs(swipeX), 140);
    if (dist > 18) {
      const el = ensureArrow();
      el.textContent = dir === 'back' ? '←' : '→';
      el.style.opacity = String(Math.min(1, (dist - 18) / 60));
      const offset = Math.round(Math.min(24, (dist - 18) * 0.45));
      el.style.left = dir === 'back' ? `${offset - 12}px` : 'auto';
      el.style.right = dir === 'forward' ? `${offset - 12}px` : 'auto';
      el.classList.toggle('ready', dist >= 100);
    }
    clearTimeout(swipeTimer);
    swipeTimer = setTimeout(() => {
      const trigger = Math.abs(swipeX) >= 100 ? (swipeX > 0 ? 'back' : 'forward') : null;
      swipeX = 0;
      if (arrowEl) {
        arrowEl.style.opacity = '0';
        arrowEl.classList.remove('ready');
      }
      if (trigger) ipcRenderer.send('swipe:navigate', trigger);
    }, 130);
  }, { passive: true });
}

// ---- Selection screenshot & Read aloud (top frame)
if (window === window.top && location.href !== 'browser://ui/') {
  ipcRenderer.on('screenshot:select-start', () => {
    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      .ov { position: fixed; inset: 0; z-index: 2147483647; cursor: crosshair; background: rgba(12, 10, 17, 0.28); user-select: none; }
      .box { position: fixed; border: 2px solid #9b6cff; background: rgba(155, 108, 255, 0.12); box-shadow: 0 0 0 9999px rgba(12, 10, 17, 0.42); pointer-events: none; display: none; border-radius: 4px; }
      .hint { position: fixed; top: 16px; left: 50%; transform: translateX(-50%); background: rgba(20, 17, 28, 0.92); color: #f3f1f7; padding: 6px 14px; border-radius: 999px; font: 500 12.5px/1.3 -apple-system, sans-serif; border: 1px solid rgba(155, 108, 255, 0.35); pointer-events: none; }
    `;
    const ov = document.createElement('div');
    ov.className = 'ov';
    const box = document.createElement('div');
    box.className = 'box';
    const hint = document.createElement('div');
    hint.className = 'hint';
    hint.textContent = 'Drag to capture an area · Esc to cancel';
    ov.append(box, hint);
    root.append(style, ov);
    document.documentElement.append(host);

    let startX = 0, startY = 0, dragging = false;
    const cleanup = () => {
      window.removeEventListener('keydown', onKey, true);
      host.remove();
    };
    const onKey = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        cleanup();
      }
    };
    window.addEventListener('keydown', onKey, true);
    ov.addEventListener('mousedown', (e) => {
      if (!e.isTrusted) return; // only the user's own mouse, never events the page makes up
      dragging = true;
      startX = e.clientX;
      startY = e.clientY;
      box.style.display = 'block';
      hint.style.display = 'none';
    });
    ov.addEventListener('mousemove', (e) => {
      if (!dragging) return;
      const x = Math.min(startX, e.clientX);
      const y = Math.min(startY, e.clientY);
      const w = Math.abs(e.clientX - startX);
      const h = Math.abs(e.clientY - startY);
      box.style.left = `${x}px`;
      box.style.top = `${y}px`;
      box.style.width = `${w}px`;
      box.style.height = `${h}px`;
    });
    ov.addEventListener('mouseup', (e) => {
      if (!dragging || !e.isTrusted) return;
      dragging = false;
      const x = Math.round(Math.min(startX, e.clientX));
      const y = Math.round(Math.min(startY, e.clientY));
      const width = Math.round(Math.abs(e.clientX - startX));
      const height = Math.round(Math.abs(e.clientY - startY));
      cleanup();
      if (width > 8 && height > 8) {
        requestAnimationFrame(() => {
          setTimeout(() => ipcRenderer.send('screenshot:rect', { x, y, width, height }), 40);
        });
      }
    });
  });

  // Read aloud controller
  let speechHost = null;
  let speechRate = 1;
  ipcRenderer.on('speech:toggle', () => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    if (speechHost && document.documentElement.contains(speechHost)) {
      synth.cancel();
      speechHost.remove();
      speechHost = null;
      return;
    }
    const sel = String(window.getSelection() || '').trim();
    const rootEl = document.querySelector('article, main, [role="main"]') || document.body;
    const text = (sel || rootEl?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 18000);
    if (!text) return;

    speechHost = document.createElement('div');
    const root = speechHost.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      .bar { position: fixed; bottom: 18px; right: 18px; z-index: 2147483647; display: flex; align-items: center; gap: 6px; padding: 6px 10px; border-radius: 999px; background: rgba(20, 17, 28, 0.94); color: #f3f1f7; border: 1px solid rgba(155, 108, 255, 0.4); box-shadow: 0 12px 32px rgba(0,0,0,0.5); font: 500 12.5px/1 -apple-system, sans-serif; }
      button { border: 0; background: rgba(255,255,255,0.08); color: #f3f1f7; padding: 5px 10px; border-radius: 999px; cursor: pointer; font: inherit; }
      button:hover { background: rgba(155, 108, 255, 0.28); }
      .lbl { padding: 0 4px; color: #c3a6ff; }
    `;
    const bar = document.createElement('div');
    bar.className = 'bar';
    const lbl = document.createElement('span');
    lbl.className = 'lbl';
    lbl.textContent = 'Reading aloud';
    const pauseBtn = document.createElement('button');
    pauseBtn.textContent = 'Pause';
    const rateBtn = document.createElement('button');
    rateBtn.textContent = '1×';
    const stopBtn = document.createElement('button');
    stopBtn.textContent = 'Stop';
    bar.append(lbl, pauseBtn, rateBtn, stopBtn);
    root.append(style, bar);
    document.documentElement.append(speechHost);

    const speakFrom = () => {
      synth.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.rate = speechRate;
      u.onend = () => {
        speechHost?.remove();
        speechHost = null;
      };
      synth.speak(u);
    };
    pauseBtn.addEventListener('click', () => {
      if (synth.paused) {
        synth.resume();
        pauseBtn.textContent = 'Pause';
      } else {
        synth.pause();
        pauseBtn.textContent = 'Resume';
      }
    });
    rateBtn.addEventListener('click', () => {
      speechRate = speechRate === 1 ? 1.25 : speechRate === 1.25 ? 1.5 : 1;
      rateBtn.textContent = `${speechRate}×`;
      speakFrom();
    });
    stopBtn.addEventListener('click', () => {
      synth.cancel();
      speechHost?.remove();
      speechHost = null;
    });
    speakFrom();
  });

  // In-page translation controller
  let translateHost = null;
  const originalNodes = new Map();
  ipcRenderer.on('translate:toggle', async (_e, targetLang = 'en') => {
    if (translateHost && document.documentElement.contains(translateHost)) {
      for (const [node, orig] of originalNodes) node.nodeValue = orig;
      originalNodes.clear();
      translateHost.remove();
      translateHost = null;
      return;
    }
    const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        const p = n.parentElement;
        if (!p || /^(SCRIPT|STYLE|NOSCRIPT|CODE|PRE|TEXTAREA|INPUT|SVG)$/i.test(p.tagName) || p.isContentEditable) return NodeFilter.FILTER_REJECT;
        const t = n.nodeValue.trim();
        return t.length >= 3 && /\p{L}/u.test(t) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      },
    });
    const nodes = [];
    while (walker.nextNode() && nodes.length < 180) nodes.push(walker.currentNode);
    if (!nodes.length) return;

    translateHost = document.createElement('div');
    const root = translateHost.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      .bar { position: fixed; bottom: 18px; left: 18px; z-index: 2147483647; display: flex; align-items: center; gap: 8px; padding: 6px 12px; border-radius: 999px; background: rgba(20, 17, 28, 0.94); color: #f3f1f7; border: 1px solid rgba(155, 108, 255, 0.4); box-shadow: 0 12px 32px rgba(0,0,0,0.5); font: 500 12.5px/1 -apple-system, sans-serif; }
      button { border: 0; background: rgba(255,255,255,0.08); color: #f3f1f7; padding: 5px 10px; border-radius: 999px; cursor: pointer; font: inherit; }
      button:hover { background: rgba(155, 108, 255, 0.28); }
      .lbl { color: #c3a6ff; }
    `;
    const bar = document.createElement('div');
    bar.className = 'bar';
    const lbl = document.createElement('span');
    lbl.className = 'lbl';
    lbl.textContent = 'Translating page…';
    const revertBtn = document.createElement('button');
    revertBtn.textContent = 'Show Original';
    bar.append(lbl, revertBtn);
    root.append(style, bar);
    document.documentElement.append(translateHost);

    revertBtn.addEventListener('click', () => {
      for (const [node, orig] of originalNodes) node.nodeValue = orig;
      originalNodes.clear();
      translateHost?.remove();
      translateHost = null;
    });

    try {
      for (let i = 0; i < nodes.length; i += 30) {
        if (!translateHost) break;
        const batch = nodes.slice(i, i + 30);
        const texts = batch.map((n) => n.nodeValue.trim());
        const out = await ipcRenderer.invoke('translate:batch', texts, targetLang);
        if (Array.isArray(out)) {
          batch.forEach((n, idx) => {
            if (out[idx] && typeof out[idx] === 'string') {
              if (!originalNodes.has(n)) originalNodes.set(n, n.nodeValue);
              n.nodeValue = n.nodeValue.replace(n.nodeValue.trim(), out[idx]);
            }
          });
        }
      }
      if (lbl) lbl.textContent = `Translated to ${targetLang.toUpperCase()}`;
    } catch {
      if (lbl) lbl.textContent = 'Translation unavailable';
    }
  });
}

// ---- Memory saver: is something typed here and not sent yet? (lib/memory.js keeps such tabs awake)
if (web) {
  const typed = new Set();
  document.addEventListener('input', (e) => {
    const el = e.composedPath()[0];
    if (e.isTrusted && el instanceof Element && !(el instanceof HTMLInputElement && /^(search|checkbox|radio|range|color)$/.test(el.type))) typed.add(el);
  }, true);
  document.addEventListener('submit', (e) => {
    for (const el of typed) if (e.target instanceof Element && e.target.contains(el)) typed.delete(el);
  }, true);
  ipcRenderer.on('typed:ask', (_e, id) => {
    const text = (el) => ('value' in el ? el.value : el.textContent) || '';
    ipcRenderer.send('typed:answer', id, [...typed].some((el) => el.isConnected && text(el).trim()));
  });
}

// ---- Hide any element for good: what's hidden on this site, and the picker (lib/hide.js)
if (web && window === window.top) {
  let cssKey = null;
  const setCss = (css) => {
    if (cssKey) webFrame.removeInsertedCSS(cssKey);
    cssKey = css ? webFrame.insertCSS(css, { cssOrigin: 'user' }) : null;
  };
  setCss((start.site && start.site.hideCss) || '');
  ipcRenderer.on('hide:css', (_e, css) => setCss(String(css || '')));

  // A restyled site (lib/restyle.js) starts on its own ground, and shows itself once it's dressed
  if (start.site && start.site.restyle) {
    const { bg } = start.site.restyle;
    const ground = webFrame.insertCSS(`${/^#[0-9a-f]{6}$/i.test(bg || '') ? `html { background: ${bg} !important; }` : ''} body { visibility: hidden !important; }`, { cssOrigin: 'user' });
    const show = () => webFrame.removeInsertedCSS(ground);
    const late = setTimeout(show, 900);
    globalThis.operecsDressed = () => { clearTimeout(late); show(); };
  }

  // A selector for the element that should still fit after a reload: its id, else its classes and
  // where it sits. Names that look generated (hashes, long numbers) are skipped.
  const steady = (name) => /^[A-Za-z_][\w-]*$/.test(name) && name.length <= 40 && !/\d{3}|^(css|sc|jsx|svelte)-|__[\w-]{5,}$|^[a-z]{1,3}[A-Z0-9][\w]{3,6}$/.test(name);
  const one = (selector) => {
    try {
      return document.querySelectorAll(selector).length === 1;
    } catch {
      return false;
    }
  };
  function selectorFor(target) {
    const parts = [];
    let byPlace = false;
    for (let el = target; el && el !== document.documentElement; el = el.parentElement) {
      if (el.id && steady(el.id) && one(`#${CSS.escape(el.id)}`)) {
        parts.unshift(`#${CSS.escape(el.id)}`);
        break;
      }
      if (el === document.body) {
        parts.unshift('body');
        break;
      }
      let part = CSS.escape(el.localName) + [...el.classList].filter(steady).slice(0, 3).map((c) => `.${CSS.escape(c)}`).join('');
      const twins = [...el.parentElement.children].filter((x) => x.matches(part));
      if (twins.length > 1) {
        part = `${CSS.escape(el.localName)}:nth-of-type(${[...el.parentElement.children].filter((x) => x.localName === el.localName).indexOf(el) + 1})`;
        byPlace = true;
      }
      parts.unshift(part);
      if (part.includes('.') && one(parts.join(' > '))) break;
    }
    const selector = parts.join(' > ');
    // Nothing in it names the element, only its place: right for this page, a guess on others.
    const named = /[#.]/.test(selector) && !byPlace;
    return one(selector) ? { s: selector, ...(named ? {} : { p: location.pathname }) } : null;
  }
  globalThis.operecsPage = { ipc: ipcRenderer, selectorFor, webFrame }; // for the tools lib/pagetools.js brings (this world only, not the page's)

  let stopPicking = null;
  ipcRenderer.on('hide:pick', () => {
    if (stopPicking) return stopPicking();
    const host = document.createElement('div');
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      :host { all: initial !important; }
      .ov { position: fixed; inset: 0; z-index: 2147483647; cursor: crosshair; }
      .box { position: fixed; display: none; pointer-events: none; box-sizing: border-box; border: 2px solid #9b6cff; border-radius: 6px; background: rgba(155, 108, 255, .2); box-shadow: 0 0 0 1px rgba(255, 255, 255, .5); }
      .bar { position: fixed; bottom: 20px; left: 50%; transform: translateX(-50%); display: flex; align-items: center; gap: 8px; padding: 7px 8px 7px 16px; border-radius: 999px; background: rgba(20, 17, 28, .95); color: #f3f1f7; border: 1px solid rgba(155, 108, 255, .4); box-shadow: 0 12px 32px rgba(0, 0, 0, .5); font: 500 13px/1.2 -apple-system, "Segoe UI", sans-serif; white-space: nowrap; cursor: default; }
      button { border: 0; background: rgba(255, 255, 255, .1); color: #f3f1f7; padding: 7px 13px; border-radius: 999px; cursor: pointer; font: inherit; }
      button:hover { background: rgba(155, 108, 255, .35); }
      button:focus-visible { outline: 2px solid #c3a6ff; outline-offset: 2px; }
      button[hidden] { display: none; }
      .keys { color: #a9a2b8; margin-right: 4px; }
    `;
    const make = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls, textContent: text });
    const ov = make('div', 'ov', '');
    const box = make('div', 'box', '');
    const bar = make('div', 'bar', '');
    const label = make('span', '', 'Click what you want to hide');
    const keys = make('span', 'keys', '↑ more · ↓ less');
    const undo = make('button', '', 'Undo');
    const done = make('button', '', 'Done');
    undo.hidden = true;
    bar.setAttribute('role', 'status');
    bar.append(label, keys, undo, done);
    root.append(style, ov, box, bar);
    document.documentElement.append(host);

    let chain = []; // the element under the pointer, then its parents
    let depth = 0;
    const hidden = [];
    const current = () => chain[depth];
    const outline = () => {
      const r = current() && current().getBoundingClientRect();
      box.style.display = r ? 'block' : 'none';
      if (r) Object.assign(box.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    };
    const aim = (e) => {
      const under = document.elementsFromPoint(e.clientX, e.clientY).find((el) => el !== host);
      if (under === chain[0]) return;
      chain = [];
      for (let el = under; el && el !== document.body && el !== document.documentElement; el = el.parentElement) chain.push(el);
      depth = 0;
      outline();
    };
    const onKey = (e) => {
      if (!['Escape', 'ArrowUp', 'ArrowDown', 'Enter'].includes(e.key) || (e.key === 'Enter' && root.activeElement)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape') return stopPicking();
      if (e.key === 'Enter') return e.isTrusted && pick();
      depth = Math.min(Math.max(0, depth + (e.key === 'ArrowUp' ? 1 : -1)), Math.max(0, chain.length - 1));
      outline();
    };
    const say = () => {
      label.textContent = hidden.length ? `Hidden: ${hidden.length}. It stays hidden on this site` : 'Click what you want to hide';
      undo.hidden = !hidden.length;
      keys.hidden = !!hidden.length;
    };
    function pick() {
      const rule = current() && selectorFor(current());
      if (!rule) return void (label.textContent = 'This one can’t be hidden. Try ↑ for the part around it');
      hidden.push(rule.s);
      ipcRenderer.send('hide:add', rule);
      chain = [];
      outline();
      say();
    }
    ov.addEventListener('mousemove', aim);
    ov.addEventListener('wheel', () => setTimeout(() => ((chain = []), outline()), 50), { passive: true });
    ov.addEventListener('click', (e) => {
      if (!e.isTrusted) return; // only the user's own clicks, never ones the page makes up
      aim(e);
      pick();
    });
    undo.addEventListener('click', (e) => {
      if (!e.isTrusted || !hidden.length) return;
      ipcRenderer.send('hide:undo', hidden.pop());
      say();
    });
    done.addEventListener('click', () => stopPicking());
    window.addEventListener('keydown', onKey, true);
    stopPicking = () => {
      window.removeEventListener('keydown', onKey, true);
      host.remove();
      stopPicking = null;
    };
  });
}

// ---- Phone remote touchpad: where the phone's pointer is on this page (lib/remote-input.js)
if (window === window.top) {
  let dot = null;
  let hideTimer = null;
  ipcRenderer.on('remote:pointer', (_e, p) => {
    if (!dot || !document.documentElement.contains(dot.host)) {
      const host = document.createElement('div');
      const root = host.attachShadow({ mode: 'closed' });
      const el = document.createElement('div');
      el.style.cssText = 'position:fixed;z-index:2147483647;left:0;top:0;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;pointer-events:none;background:rgba(155,108,255,.85);box-shadow:0 0 0 2px #fff,0 2px 10px rgba(0,0,0,.45);transition:opacity .3s';
      root.append(el);
      document.documentElement.append(host);
      dot = { host, el };
    }
    dot.el.style.transform = `translate(${Number(p.x) || 0}px, ${Number(p.y) || 0}px)`;
    dot.el.style.opacity = '1';
    clearTimeout(hideTimer);
    hideTimer = setTimeout(() => dot && (dot.el.style.opacity = '0'), 2500);
  });
}

// ---- Link rules (lib/linkrules.js): which link the user clicked. Only a link to another site, only
// in the page itself, and only a real click: what a page does by itself is never sent elsewhere.
if (window === window.top && web) {
  window.addEventListener('click', (e) => {
    if (!e.isTrusted || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = e.composedPath().find((n) => n instanceof HTMLAnchorElement && n.href);
    if (link && /^https?:/.test(link.protocol) && link.host !== location.host) ipcRenderer.send('link:clicked', link.href);
  }, true);
}

// ---- The shelf (lib/shelf.js) comes out while a picture, a link, some text or a file is being dragged:
// one that starts here, or a file coming in from outside. Only that it does is told, not what it is.
if (web || location.protocol === 'browser:') {
  let on = false;
  const tell = (now) => { if (on !== now) ipcRenderer.send('page:drag', (on = now)); };
  window.addEventListener('dragstart', (e) => {
    if (!e.isTrusted || e.defaultPrevented) return;
    const types = [...e.dataTransfer.types];
    const picked = types.includes('text/uri-list') || types.includes('Files') || (types.includes('text/plain') && e.target.nodeType === Node.TEXT_NODE);
    if (picked) setTimeout(() => tell(true), 150); // (views must not move during dragstart: that ends the drag)
  });
  window.addEventListener('dragenter', (e) => { if (e.isTrusted && !e.relatedTarget && e.dataTransfer.types.includes('Files')) tell(true); }, true);
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget && e.dataTransfer.types.includes('Files')) tell(false); }, true);
  window.addEventListener('drop', () => tell(false), true);
  window.addEventListener('dragend', () => setTimeout(() => tell(false), 160), true);
}

// ---- Step back (lib/stepback.js): two fingers pinching together on the trackpad, which arrives as a
// wheel with Ctrl that nobody holds. Pages that zoom by themselves (maps, drawing apps) keep it.
if (location.href !== 'browser://ui/') {
  let held = false;
  window.addEventListener('keydown', (e) => (held = held || e.key === 'Control'), true);
  window.addEventListener('keyup', (e) => (held = held && e.key !== 'Control'), true);
  window.addEventListener('blur', () => (held = false));
  window.addEventListener('wheel', (e) => {
    if (!e.ctrlKey || held || !e.isTrusted || !e.deltaY) return;
    setTimeout(() => e.defaultPrevented || ipcRenderer.send('page:pinch', e.deltaY)); // once the page has had its say
  }, { passive: true });
}

// ---- What the page paints behind everything, for the view under it (main.js): its rounded corners are
// drawn soft, and white from below would show there as a thin line around a dark page.
if (web && process.isMainFrame) {
  const hex = (el) => {
    const m = el && /^rgb\((\d+), (\d+), (\d+)\)$/.exec(getComputedStyle(el).backgroundColor); // (see-through ones are rgba)
    return m ? `#${m.slice(1).map((v) => Number(v).toString(16).padStart(2, '0')).join('')}` : '';
  };
  let told = '#ffffff';
  let timer = null;
  const tell = () => {
    timer = null;
    const color = hex(document.documentElement) || hex(document.body) || '#ffffff';
    if (color !== told) ipcRenderer.send('page:backing', color);
    told = color;
  };
  const soon = () => { timer ||= setTimeout(tell, 60); };
  window.addEventListener('DOMContentLoaded', () => {
    tell();
    const eyes = new MutationObserver(soon);
    for (const el of [document.documentElement, document.body]) if (el) eyes.observe(el, { attributes: true });
    if (document.head) eyes.observe(document.head, { childList: true });
    document.addEventListener('transitionend', (e) => (e.target === document.body || e.target === document.documentElement) && soon());
  });
  window.addEventListener('load', soon);
  window.addEventListener('pageshow', (e) => { if (e.persisted) { told = ''; tell(); } }); // (back to a page that was kept)
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', soon);
}

// ---- For lib/gate.js: a real click or key press happened, on which link, or on nothing at all
if (web && process.isMainFrame) {
  const THING = 'a[href], button, input, select, textarea, label, summary, canvas, area, object, embed, [onclick], [tabindex], [contenteditable], [role="button"], [role="link"], [role="menuitem"], [role="option"], [role="tab"], [role="checkbox"], [role="switch"]';
  let keyAt = 0;
  const say = (e, same) => {
    if (!e.isTrusted) return;
    if (e.type === 'keydown') {
      if (/^(Shift|Control|Alt|Meta|Escape)/.test(e.key)) return;
      if (e.key !== 'Enter' && e.key !== ' ' && e.timeStamp - keyAt < 400) return;
      keyAt = e.timeStamp;
    }
    const path = e.composedPath().filter((n) => n instanceof Element);
    const link = path.find((n) => (n instanceof HTMLAnchorElement || n instanceof HTMLAreaElement) && n.href);
    let plain = false;
    if (e.type !== 'keydown' && !link) {
      const at = path[0];
      const thing = path.find((n) => n.matches(THING)) || (at && getComputedStyle(at).cursor === 'pointer' ? at : null);
      const r = thing && thing.getBoundingClientRect();
      // (a see-through layer over the whole page is no button, whatever it says)
      plain = !thing || (!/^(CANVAS|OBJECT|EMBED|TEXTAREA)$/.test(thing.tagName) && r.width > innerWidth * 0.8 && r.height > innerHeight * 0.8);
    }
    ipcRenderer.send('page:touched', { link: link ? link.href : '', plain, same });
  };
  for (const type of ['pointerdown', 'keydown']) window.addEventListener(type, (e) => say(e, false), true);
  for (const type of ['click', 'auxclick']) window.addEventListener(type, (e) => say(e, true), true);
}
