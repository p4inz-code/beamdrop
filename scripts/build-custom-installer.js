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
  const candidates = [
    'C:\\Program Files (x86)\\NSIS\\makensis.exe',
    'C:\\Program Files\\NSIS\\makensis.exe'
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }

  try {
    const out = execFileSync('where.exe', ['makensis.exe'], { encoding: 'utf8' }).trim().split(/\r?\n/)[0];
    if (out && fs.existsSync(out)) return out;
  } catch {}

  const cacheRoots = [
    process.env.ELECTRON_BUILDER_CACHE,
    path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'electron-builder', 'Cache')
  ].filter(Boolean);

  function walkForMakensis(dir, depth = 0) {
    if (depth > 4 || !fs.existsSync(dir)) return null;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isFile() && ent.name.toLowerCase() === 'makensis.exe') return full;
      if (ent.isDirectory()) {
        const hit = walkForMakensis(full, depth + 1);
        if (hit) return hit;
      }
    }
    return null;
  }

  for (const rootDir of cacheRoots) {
    const hit = walkForMakensis(rootDir);
    if (hit) return hit;
  }
  throw new Error('makensis.exe not found in Program Files, PATH, or electron-builder cache');
}

const makensis = findMakensis();
const suiteIcon = path.join(root, 'build', 'installer-suite-icon.ico');
const iconPath = fs.existsSync(suiteIcon) ? suiteIcon : path.join(distDir, '.icon-ico', 'icon.ico');
const iconLine = fs.existsSync(iconPath) ? `Icon "${iconPath}"` : '';

const nsiContent = `
!include "FileFunc.nsh"
Unicode true
Name "BeamDrop ${version}"
OutFile "${outExe}"
${iconLine}
RequestExecutionLevel user
SilentInstall silent
SetCompressor /SOLID lzma
SetCompressorDictSize 32

Section "Setup"
  \${GetParameters} $R0
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\\app"
  File /r "${unpackedDir}\\*.*"
  ExecWait '"$PLUGINSDIR\\app\\BeamDrop.exe" --installer-mode $R0'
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
