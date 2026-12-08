const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const WWW = path.join(ROOT, 'www');

const FILES = [
  'index.html',
  'controller.html',
  'manifest.json',
  'privacy-policy.html',
  'sw.js',
];
const DIRS = ['css', 'js', 'assets'];

fs.rmSync(WWW, { recursive: true, force: true });
fs.mkdirSync(WWW, { recursive: true });

for (const file of FILES) {
  const src = path.join(ROOT, file);
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, path.join(WWW, file));
  }
}

for (const dir of DIRS) {
  const srcDir = path.join(ROOT, dir);
  const dstDir = path.join(WWW, dir);
  if (fs.existsSync(srcDir)) {
    fs.cpSync(srcDir, dstDir, { recursive: true });
  }
}

console.log('Built clean www/ bundle for Capacitor Android!');
