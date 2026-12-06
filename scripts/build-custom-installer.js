// BeamDrop — Custom Option B Setup EXE Builder
// Wraps dist/win-unpacked into a self-extracting silent NSIS launcher that opens
// BeamDrop.exe --installer-mode (our custom HTML/CSS/JS Setup Wizard).

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const version = pkg.version;
const distDir = path.join(root, 'dist');
const unpackedDir = path.join(distDir, 'win-unpacked');
const outExe = path.join(distDir, `BeamDrop Setup ${version}.exe`);

if (!fs.existsSync(unpackedDir)) {
  throw new Error(`Missing unpacked build at ${unpackedDir}. Run electron-builder first.`);
}

function findMakensis() {
  const cacheRoot = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'electron-builder', 'Cache', 'nsis');
  if (!fs.existsSync(cacheRoot)) throw new Error(`NSIS cache not found at ${cacheRoot}`);
  const dirs = fs.readdirSync(cacheRoot);
  for (const d of dirs) {
    const p1 = path.join(cacheRoot, d, 'makensis.exe');
    const p2 = path.join(cacheRoot, d, 'Bin', 'makensis.exe');
    if (fs.existsSync(p1)) return p1;
    if (fs.existsSync(p2)) return p2;
  }
  throw new Error('makensis.exe not found in electron-builder cache');
}

const makensis = findMakensis();
const iconPath = path.join(distDir, '.icon-ico', 'icon.ico');
const iconLine = fs.existsSync(iconPath) ? `Icon "${iconPath}"` : '';

const nsiContent = `
Unicode true
Name "BeamDrop ${version}"
OutFile "${outExe}"
${iconLine}
RequestExecutionLevel user
SilentInstall silent
SetCompressor /SOLID lzma
SetCompressorDictSize 32

Section "Setup"
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\\app"
  File /r "${unpackedDir}\\*.*"
  ExecWait '"$PLUGINSDIR\\app\\BeamDrop.exe" --installer-mode'
SectionEnd
`;

const nsiPath = path.join(os.tmpdir(), `beamdrop-custom-setup-${Date.now()}.nsi`);
fs.writeFileSync(nsiPath, nsiContent, 'utf8');
try {
  console.log(`Building custom Option B installer with ${makensis}...`);
  execFileSync(makensis, ['/V2', nsiPath], { stdio: 'inherit' });
} finally {
  try { fs.unlinkSync(nsiPath); } catch {}
}

// Refresh SHA256SUMS-windows-latest.txt
const targets = [
  `BeamDrop Setup ${version}.exe`,
  `BeamDrop ${version}.exe`,
  `BeamDrop-${version}-win.zip`
];
const sums = [];
for (const name of targets) {
  const full = path.join(distDir, name);
  if (fs.existsSync(full)) {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
    sums.push(`${hash}  ${name}`);
  }
}
fs.writeFileSync(path.join(distDir, 'SHA256SUMS-windows-latest.txt'), sums.join('\n') + '\n', 'ascii');
console.log(`Built ${outExe} (${fs.statSync(outExe).size} bytes)`);
