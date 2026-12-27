'use strict';

// The phone remote's touchpad and keyboard for the whole computer (settings.remotePointer, off
// until the user turns it on here). A helper process does the moving: native/operecs-input.c on
// the Mac, which needs the Accessibility permission, or PowerShell with SendInput on Windows. It
// starts with the first use and ends after a few quiet minutes. Names from main.js: M.

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { app, dialog, shell, systemPreferences } = require('electron');
const settings = require('./settings');
const M = require('./context');

const MAC_KEYS = { Enter: 36, Backspace: 51, Tab: 48, Escape: 53, Space: 49, Left: 123, Right: 124, Down: 125, Up: 126 };
const WIN_KEYS = { Enter: 0x0d, Backspace: 0x08, Tab: 0x09, Escape: 0x1b, Space: 0x20, Left: 0x25, Up: 0x26, Right: 0x27, Down: 0x28 };

const WINDOWS_HELPER = `
Add-Type -TypeDefinition @'
using System; using System.Runtime.InteropServices;
public static class OperecsInput {
  [StructLayout(LayoutKind.Sequential)] public struct P { public int X, Y; }
  [StructLayout(LayoutKind.Sequential)] struct MI { public int dx, dy; public uint data, flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Sequential)] struct KI { public ushort vk, scan; public uint flags, time; public IntPtr extra; }
  [StructLayout(LayoutKind.Explicit)] struct U { [FieldOffset(0)] public MI m; [FieldOffset(0)] public KI k; }
  [StructLayout(LayoutKind.Sequential)] struct IN { public uint type; public U u; }
  [DllImport("user32.dll")] static extern uint SendInput(uint n, IN[] i, int size);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out P p);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  static void Mouse(uint flags, int data) { var i = new IN[1]; i[0].type = 0; i[0].u.m.flags = flags; i[0].u.m.data = unchecked((uint)data); SendInput(1, i, Marshal.SizeOf(typeof(IN))); }
  static void Key(ushort vk, ushort scan, uint flags) { var i = new IN[1]; i[0].type = 1; i[0].u.k.vk = vk; i[0].u.k.scan = scan; i[0].u.k.flags = flags; SendInput(1, i, Marshal.SizeOf(typeof(IN))); }
  public static void Run() {
    string line;
    while ((line = Console.In.ReadLine()) != null) {
      var a = line.Split(' ');
      try {
        if (a[0] == "m") { P p; GetCursorPos(out p); SetCursorPos(p.X + int.Parse(a[1]), p.Y + int.Parse(a[2])); }
        else if (a[0] == "c") { bool r = a[1] == "r"; Mouse(r ? 8u : 2u, 0); Mouse(r ? 16u : 4u, 0); }
        else if (a[0] == "s") { if (a[2] != "0") Mouse(0x800, int.Parse(a[2])); if (a[1] != "0") Mouse(0x1000, -int.Parse(a[1])); }
        else if (a[0] == "k") { var k = ushort.Parse(a[1]); Key(k, 0, 0); Key(k, 0, 2); }
        else if (a[0] == "t") for (int n = 0; n + 4 <= a[1].Length; n += 4) { var u = Convert.ToUInt16(a[1].Substring(n, 4), 16); Key(0, u, 4); Key(0, u, 6); }
      } catch {}
    }
  }
}
'@
[OperecsInput]::Run()
`;

const helperFile = () => (app.isPackaged ? path.join(process.resourcesPath, 'operecs-input') : path.join(__dirname, '..', 'gen', 'operecs-input'));
const supported = () => process.platform === 'win32' || (process.platform === 'darwin' && fs.existsSync(helperFile()));
const on = () => M.store.data.settings.remotePointer === true && supported();
const trusted = () => process.platform !== 'darwin' || systemPreferences.isTrustedAccessibilityClient(false);

let helper = null;
let quiet = null;
function write(line) {
  if (!helper) {
    helper =
      process.platform === 'darwin'
        ? spawn(helperFile(), [], { stdio: ['pipe', 'ignore', 'ignore'] })
        : spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(WINDOWS_HELPER, 'utf16le').toString('base64')], { stdio: ['pipe', 'ignore', 'ignore'], windowsHide: true });
    const mine = helper;
    const gone = () => helper === mine && (helper = null);
    helper.on('error', gone);
    helper.on('exit', gone);
    helper.stdin.on('error', gone);
  }
  helper.stdin.write(`${line}\n`);
  clearTimeout(quiet);
  quiet = setTimeout(stop, 3 * 60000);
  quiet.unref();
}
function stop() {
  clearTimeout(quiet);
  if (helper) helper.stdin.end();
  helper = null;
}

const whole = (v, max) => Math.round(Math.min(max, Math.max(-max, Number(v) || 0)));
// A command from the phone, as a line for the helper; '' when it isn't one.
function lineFor(c, a, platform = process.platform) {
  switch (c) {
    case 'pointer':
      return `m ${whole(a.dx, 3000)} ${whole(a.dy, 3000)}`;
    case 'click':
      return `c ${a.button === 'right' ? 'r' : 'l'}`;
    case 'scroll':
      return `s ${whole(a.dx, 3000)} ${whole(a.dy, 3000)}`;
    case 'type': {
      const t = String(a.text || '').slice(0, 500).replace(/\r?\n/g, ' ');
      return t ? `t ${[...Array(t.length)].map((_, i) => t.charCodeAt(i).toString(16).padStart(4, '0')).join('')}` : '';
    }
    case 'key': {
      const keys = platform === 'darwin' ? MAC_KEYS : WIN_KEYS;
      return Object.hasOwn(keys, a.key) ? `k ${keys[a.key]}` : '';
    }
    default:
      return '';
  }
}

// true when the command went to the whole computer
function run(c, args) {
  if (args.whole !== true || !on() || !trusted()) return false;
  const line = lineFor(c, args);
  if (line) write(line);
  return true;
}

// Turning it on: say what it means, then have macOS ask.
async function turnOn(win) {
  const { response } = await dialog.showMessageBox(win, {
    type: 'warning',
    message: 'Let your phones control the whole computer?',
    detail: 'A phone you paired could then move the pointer, click and type in any app, like someone sitting here. Only turn this on if nobody else uses those phones. You can turn it off here at any time.',
    buttons: ['Turn On', 'Cancel'],
    defaultId: 1,
    cancelId: 1,
  });
  if (response !== 0) return false;
  settings.set({ remotePointer: true });
  if (!trusted()) systemPreferences.isTrustedAccessibilityClient(true); // macOS's own question
  return true;
}
const openPermission = () => shell.openExternal('x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility');

const state = () => ({ supported: supported(), on: on(), trusted: trusted() });

module.exports = { lineFor, openPermission, run, state, stop, turnOn };
