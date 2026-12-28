'use strict';

// Bundles preload.js (and what it imports, e.g. the extension toolbar element) into
// gen/preload.js. Sandboxed preloads can only require('electron'), so npm packages used
// there have to be bundled in.

const path = require('path');
const esbuild = require('esbuild');

esbuild.buildSync({
  entryPoints: [path.join(__dirname, '..', 'preload.js')],
  outfile: path.join(__dirname, '..', 'gen', 'preload.js'),
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'chrome140',
  external: ['electron'],
  logLevel: 'warning',
});
console.log('built gen/preload.js');

// The tools that work inside web pages (page-tools/), brought by lib/pagetools.js when one is used
esbuild.buildSync({
  entryPoints: [path.join(__dirname, '..', 'page-tools', 'index.js')],
  outfile: path.join(__dirname, '..', 'gen', 'page-tools.js'),
  bundle: true,
  minify: true,
  platform: 'browser',
  format: 'iife',
  target: 'chrome140',
  loader: { '.woff2': 'binary' },
  logLevel: 'warning',
});
console.log('built gen/page-tools.js');

// pages/vendor: the PDF editor (pages/pdf-editor.src.js with pdf.js and pdf-lib in it), pdf.js's
// worker, and the fonts and decoders pdf.js reads
{
  const fs = require('fs');
  const root = path.join(__dirname, '..');
  const vendor = path.join(root, 'pages', 'vendor');
  const pdfjs = path.join(root, 'node_modules', 'pdfjs-dist');
  fs.mkdirSync(vendor, { recursive: true });
  esbuild.buildSync({
    entryPoints: { 'pdf-editor': path.join(root, 'pages', 'pdf-editor.src.js'), 'pdf.worker': path.join(pdfjs, 'build', 'pdf.worker.mjs') },
    outdir: vendor,
    bundle: true,
    minify: true,
    platform: 'browser',
    format: 'esm',
    target: 'chrome140',
    logLevel: 'error',
  });
  for (const dir of ['cmaps', 'standard_fonts', 'wasm']) fs.cpSync(path.join(pdfjs, dir), path.join(vendor, dir), { recursive: true });
  console.log('built pages/vendor (PDF tools)');
  // the phone remote's pointer helper, for both kinds of Mac (lib/pointer.js)
  if (process.platform === 'darwin') {
    require('child_process').execFileSync('/usr/bin/xcrun', ['clang', '-O2', '-arch', 'arm64', '-arch', 'x86_64', '-mmacosx-version-min=12.0', '-framework', 'ApplicationServices', '-o', path.join(root, 'gen', 'operecs-input'), path.join(root, 'native', 'operecs-input.c')], { stdio: 'inherit' });
    console.log('built gen/operecs-input');
  }
}

// gen/licenses.json: name, version, license and license text of every production dependency,
// shown at browser://licenses (required for redistribution, e.g. GPL and MIT notices).
const fs = require('fs');
const { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const tree = JSON.parse(
  execFileSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['ls', '--omit=dev', '--all', '--json'], {
    cwd: root,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    maxBuffer: 64 * 1024 * 1024,
  }),
);
const seen = new Map();
const visit = (deps) => {
  for (const [name, info] of Object.entries(deps || {})) {
    const key = `${name}@${info.version}`;
    if (seen.has(key) || !info.version) continue;
    const dir = path.join(root, 'node_modules', name);
    let pkg = {};
    try {
      pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
    } catch {
      // not installed at the top level
    }
    let text = '';
    try {
      const file = fs.readdirSync(dir).find((f) => /^(licen[cs]e|copying)(\.|-|$)/i.test(f));
      if (file) text = fs.readFileSync(path.join(dir, file), 'utf8').slice(0, 40000);
    } catch {
      // no license file
    }
    seen.set(key, { name, version: info.version, license: typeof pkg.license === 'string' ? pkg.license : 'see text', text });
    visit(info.dependencies);
  }
};
visit(tree.dependencies);
// bundled into pages/vendor, so they ship without being production dependencies
for (const name of ['pdfjs-dist', 'pdf-lib']) visit({ [name]: { version: JSON.parse(fs.readFileSync(path.join(root, 'node_modules', name, 'package.json'), 'utf8')).version } });
// lib/applehelper.js follows its protocol code
seen.set('open-passwords', { name: 'open-passwords', version: '0.51.0', license: 'Apache-2.0', text: fs.readFileSync(path.join(root, 'licenses', 'open-passwords.txt'), 'utf8') });
const list = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
fs.writeFileSync(path.join(root, 'gen', 'licenses.json'), JSON.stringify(list));
console.log(`built gen/licenses.json (${list.length} packages)`);
