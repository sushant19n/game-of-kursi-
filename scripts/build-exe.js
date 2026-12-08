/* ============================================================================
 * Builds a single self-contained Windows executable for Game of Kursi.
 *
 *   node scripts/build-exe.js
 *
 * Pipeline:
 *   1. make sure www/ is the current bundle (runs scripts/build-www.js)
 *   2. embed every www file into the launcher as a Node SEA asset
 *   3. node --experimental-sea-config  ->  produces the SEA blob
 *   4. copy the running node.exe  ->  dist/Game of Kursi.exe
 *   5. postject injects the blob into the copy
 *
 * The result is one .exe that needs nothing installed on the target machine.
 * ========================================================================== */
'use strict';

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const WWW = path.join(ROOT, 'www');
const BUILD = path.join(ROOT, '.sea-build');
const DIST = path.join(ROOT, 'dist');
const EXE_NAME = 'Game of Kursi.exe';
const FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';

function log(msg) {
  console.log(`[build-exe] ${msg}`);
}

function walk(dir, base = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(abs, rel));
    else out.push({ rel, abs });
  }
  return out;
}

function run(cmd, args, opts = {}) {
  // shell:false keeps paths containing spaces (C:\Program Files\nodejs) intact.
  return execFileSync(cmd, args, {
    cwd: ROOT,
    stdio: 'inherit',
    shell: false,
    windowsHide: true,
    ...opts,
  });
}

// ---------------------------------------------------------------- 1. bundle --
// Always regenerate www/ so the .exe can never ship a stale bundle.
log('Rebuilding the www/ bundle...');
run(process.execPath, [path.join(ROOT, 'scripts', 'build-www.js')]);

if (!fs.existsSync(path.join(WWW, 'index.html'))) {
  console.error('[build-exe] www/index.html missing after build. Aborting.');
  process.exit(1);
}

const files = walk(WWW);
if (!files.length) {
  console.error('[build-exe] No files found in www/. Aborting.');
  process.exit(1);
}
log(`Found ${files.length} web files to embed.`);

// ------------------------------------------------- 2. launcher + asset table --
fs.rmSync(BUILD, { recursive: true, force: true });
fs.mkdirSync(BUILD, { recursive: true });

const assetMap = {};
for (const f of files) {
  assetMap[`/${f.rel}`] = `www/${f.rel}`;
}
assetMap['/controller.html'] = 'www/controller.html';

const manifestSrc =
  'const ASSETS = ' +
  JSON.stringify(assetMap, null, 2) +
  ';\n';

const launcherTemplate = fs.readFileSync(path.join(__dirname, 'sea-launcher.js'), 'utf8');
if (!launcherTemplate.includes('/*__ASSET_MANIFEST__*/')) {
  console.error('[build-exe] sea-launcher.js is missing the /*__ASSET_MANIFEST__*/ marker.');
  process.exit(1);
}
const launcherPath = path.join(BUILD, 'sea-launcher.js');
fs.writeFileSync(launcherPath, launcherTemplate.replace('/*__ASSET_MANIFEST__*/', manifestSrc));
log('Launcher generated with embedded asset table.');

// ------------------------------------------------------------ 3. SEA config --
const seaConfig = {
  main: launcherPath,
  output: path.join(BUILD, 'sea-prep.blob'),
  assets: Object.fromEntries(files.map((f) => [`www/${f.rel}`, f.abs])),
  disableExperimentalSEAWarning: true,
  useSnapshot: false,
  useCodeCache: false,
};
const seaConfigPath = path.join(BUILD, 'sea-config.json');
fs.writeFileSync(seaConfigPath, JSON.stringify(seaConfig, null, 2));

log('Generating the SEA blob...');
let seaOk = false;
for (const flags of [['--experimental-sea-config'], []]) {
  try {
    run(process.execPath, [...flags, seaConfigPath]);
    seaOk = true;
    break;
  } catch (err) {
    if (flags.length === 0) throw err;
    log('Node refused --experimental-sea-config, retrying without it...');
  }
}
if (!seaOk) {
  console.error('[build-exe] Failed to generate the SEA blob.');
  process.exit(1);
}

// --------------------------------------------------------- 4. node.exe copy --
fs.mkdirSync(DIST, { recursive: true });
const exePath = path.join(DIST, EXE_NAME);
fs.copyFileSync(process.execPath, exePath);
log(`Copied node runtime -> ${EXE_NAME}`);

// ------------------------------------------------------------- 5. injection --
log('Injecting the game blob (postject)...');
run(
  process.execPath,
  [
    path.join(ROOT, 'node_modules', 'postject', 'dist', 'cli.js'),
    exePath,
    'NODE_SEA_BLOB',
    seaConfig.output,
    '--sentinel-fuse',
    FUSE,
  ],
  { shell: false }
);

const sizeMb = (fs.statSync(exePath).size / 1048576).toFixed(1);
log('');
log('============================================================');
log('  BUILD COMPLETE');
log(`  ${exePath}`);
log(`  size: ${sizeMb} MB`);
log('============================================================');
log('Double-click it to play. Keep the console window open while playing.');
