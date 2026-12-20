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
const STANDALONE_APPS = [
  { name: 'BeamStream', flag: '--beamstream', icon: path.join(root, 'build', 'beamstream-icon.ico') },
  { name: 'BeamLock', flag: '--beamlock', icon: iconPath },
  { name: 'BeamDailies', flag: '--beamdailies', icon: iconPath },
  { name: 'BeamKVM', flag: '--beamkvm', icon: iconPath },
  { name: 'BeamGate', flag: '--beamgate', icon: iconPath }
];

const generatedFiles = [
  `BeamDrop Setup ${version}.exe`,
  `BeamDrop ${version}.exe`,
  `BeamDrop-${version}-win.zip`
];

for (const appSpec of STANDALONE_APPS) {
  const appIco = fs.existsSync(appSpec.icon) ? appSpec.icon : iconPath;
  const appIcoLine = fs.existsSync(appIco) ? `Icon "${appIco}"` : '';

  const portableOut = path.join(distDir, `${appSpec.name} ${version}.exe`);
  const portableNsi = `
!include "FileFunc.nsh"
Unicode true
Name "${appSpec.name} ${version}"
OutFile "${portableOut}"
${appIcoLine}
RequestExecutionLevel user
SilentInstall silent
SetCompressor /SOLID lzma
SetCompressorDictSize 32
Section "Portable"
  \${GetParameters} $R0
  InitPluginsDir
  SetOutPath "$PLUGINSDIR\\app"
  File /r "${unpackedDir}\\*.*"
  ExecWait '"$PLUGINSDIR\\app\\BeamDrop.exe" ${appSpec.flag} $R0'
SectionEnd
`;
  const pNsiPath = path.join(os.tmpdir(), `${appSpec.name.toLowerCase()}-portable-${Date.now()}.nsi`);
  fs.writeFileSync(pNsiPath, portableNsi, 'utf8');
  try {
    console.log(`Building standalone portable ${appSpec.name} ${version}.exe...`);
    execFileSync(makensis, ['/V2', pNsiPath], { stdio: 'inherit' });
    generatedFiles.push(`${appSpec.name} ${version}.exe`);
  } finally {
    try { fs.unlinkSync(pNsiPath); } catch {}
  }

  const setupOut = path.join(distDir, `${appSpec.name} Setup ${version}.exe`);
  const setupNsi = `
!include "MUI2.nsh"
Unicode true
Name "${appSpec.name} ${version}"
OutFile "${setupOut}"
${appIcoLine}
InstallDir "$LOCALAPPDATA\\Programs\\${appSpec.name}"
RequestExecutionLevel user
SetCompressor /SOLID lzma
SetCompressorDictSize 32
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
Section "Install"
  SetOutPath "$INSTDIR"
  File /r "${unpackedDir}\\*.*"
  WriteUninstaller "$INSTDIR\\Uninstall.exe"
  CreateShortcut "$DESKTOP\\${appSpec.name}.lnk" "$INSTDIR\\BeamDrop.exe" "${appSpec.flag}" "${appIco}"
  CreateDirectory "$SMPROGRAMS\\${appSpec.name}"
  CreateShortcut "$SMPROGRAMS\\${appSpec.name}\\${appSpec.name}.lnk" "$INSTDIR\\BeamDrop.exe" "${appSpec.flag}" "${appIco}"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${appSpec.name}" "DisplayName" "${appSpec.name}"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${appSpec.name}" "DisplayVersion" "${version}"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${appSpec.name}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${appSpec.name}" "UninstallString" '"$INSTDIR\\Uninstall.exe"'
  IfSilent +2 0
    Exec '"$INSTDIR\\BeamDrop.exe" ${appSpec.flag}'
SectionEnd
Section "Uninstall"
  Delete "$DESKTOP\\${appSpec.name}.lnk"
  RMDir /r "$SMPROGRAMS\\${appSpec.name}"
  DeleteRegKey HKCU "Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\${appSpec.name}"
  RMDir /r "$INSTDIR"
SectionEnd
`;
  const sNsiPath = path.join(os.tmpdir(), `${appSpec.name.toLowerCase()}-setup-${Date.now()}.nsi`);
  fs.writeFileSync(sNsiPath, setupNsi, 'utf8');
  try {
    console.log(`Building standalone installer ${appSpec.name} Setup ${version}.exe...`);
    execFileSync(makensis, ['/V2', sNsiPath], { stdio: 'inherit' });
    generatedFiles.push(`${appSpec.name} Setup ${version}.exe`);
  } finally {
    try { fs.unlinkSync(sNsiPath); } catch {}
  }
}

const sums = [];
for (const name of generatedFiles) {
  const full = path.join(distDir, name);
  if (fs.existsSync(full)) {
    const hash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
    sums.push(`${hash}  ${name}`);
  }
}
fs.writeFileSync(path.join(distDir, 'SHA256SUMS-windows-latest.txt'), sums.join('\n') + '\n', 'ascii');
console.log(`Built ${outExe} and ${STANDALONE_APPS.length * 2} standalone app binaries.`);
