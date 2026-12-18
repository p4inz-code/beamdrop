// BeamDrop — Custom Installer Engine (Option B)
// Licensed under GNU GPL-3.0-or-later.

let fs;
let fsp;
try {
  fs = require('original-fs');
  fsp = fs.promises;
} catch {
  fs = require('fs');
  fsp = require('fs/promises');
}
const path = require('path');
const { execFile } = require('child_process');

function execFileAsync(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true }, (err, stdout, stderr) => {
      resolve({ ok: !err, err, stdout: String(stdout || ''), stderr: String(stderr || '') });
    });
  });
}

async function collectFiles(rootDir) {
  const files = [];
  let totalBytes = 0;

  async function walk(cur) {
    const entries = await fsp.readdir(cur, { withFileTypes: true });
    for (const ent of entries) {
      const full = path.join(cur, ent.name);
      const rel = path.relative(rootDir, full);
      if (ent.isDirectory()) {
        await walk(full);
      } else if (ent.isFile()) {
        const st = await fsp.stat(full);
        files.push({ full, rel, size: st.size });
        totalBytes += st.size;
      }
    }
  }

  await walk(rootDir);
  return { files, totalBytes };
}

async function copyFileWithRetry(src, dest, retries = 4) {
  const backoffs = [250, 500, 800, 1200];
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      await fsp.copyFile(src, dest);
      return;
    } catch (err) {
      const retryable = err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES';
      if (retryable && attempt < retries) {
        if (attempt === 0 && process.platform === 'win32') {
          await execFileAsync('powershell.exe', [
            '-NoProfile',
            '-Command',
            `Get-Process -Name BeamDrop -ErrorAction SilentlyContinue | Where-Object { $_.Id -ne ${process.pid} } | Stop-Process -Force`
          ]);
        }
        await new Promise((r) => setTimeout(r, backoffs[attempt] || 1200));
        continue;
      }
      if (retryable && fs.existsSync(dest)) {
        const bakPath = `${dest}.bak.${process.pid}`;
        try {
          await fsp.rename(dest, bakPath);
          await fsp.copyFile(src, dest);
          await fsp.rm(bakPath, { force: true }).catch(() => {});
          return;
        } catch {
          // fall through and throw original error
        }
      }
      throw err;
    }
  }
}

async function pruneStaleFiles(sourceFiles, installDir) {
  const keep = new Set(sourceFiles.map((f) => f.rel.toLowerCase()));
  keep.add('uninstall.cmd');
  let removed = 0;

  async function walk(cur) {
    let entries = [];
    try {
      entries = await fsp.readdir(cur, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const full = path.join(cur, ent.name);
      const rel = path.relative(installDir, full).toLowerCase();
      if (rel === 'data' || rel.startsWith(`data${path.sep}`)) continue;
      if (ent.isDirectory()) {
        await walk(full);
        try {
          const left = await fsp.readdir(full);
          if (left.length === 0) await fsp.rmdir(full);
        } catch {}
      } else if (ent.isFile()) {
        if (rel.includes('.bak.')) {
          await fsp.rm(full, { force: true }).catch(() => {});
          continue;
        }
        if (!keep.has(rel)) {
          await fsp.rm(full, { force: true }).catch(() => {});
          removed += 1;
        }
      }
    }
  }

  await walk(installDir);
  return removed;
}

async function copyPayloadWithProgress(sourceDir, installDir, onProgress) {
  const { files, totalBytes } = await collectFiles(sourceDir);
  await fsp.mkdir(installDir, { recursive: true });

  let copiedBytes = 0;
  let lastEmitPct = -1;
  const denom = Math.max(totalBytes, 1);

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    const dest = path.join(installDir, f.rel);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await copyFileWithRetry(f.full, dest);
    copiedBytes += f.size;

    const pct = Math.min(72, Math.max(5, Math.round((copiedBytes / denom) * 70) + 2));
    if (pct !== lastEmitPct || i === files.length - 1) {
      lastEmitPct = pct;
      onProgress?.({
        pct,
        status: `Copying ${path.basename(f.rel)}...`,
        logLine: `Extract: ${dest}`
      });
    }
  }

  return { fileCount: files.length, totalBytes, files };
}

async function applyWindowsRegistry(installDir, opts, skipRegistry = false) {
  const logs = [];
  const exePath = path.join(installDir, 'BeamDrop.exe');
  if (process.platform !== 'win32' || skipRegistry) {
    logs.push(skipRegistry ? 'Sandbox mode: skipped host HKCU registry writes' : 'Non-Windows: skipped registry writes');
    return logs;
  }

  if (opts.contextMenu) {
    for (const key of [
      'HKCU\\Software\\Classes\\*\\shell\\BeamDrop',
      'HKCU\\Software\\Classes\\Directory\\shell\\BeamDrop'
    ]) {
      await execFileAsync('reg.exe', ['add', key, '/ve', '/d', 'Send with BeamDrop', '/f']);
      await execFileAsync('reg.exe', ['add', `${key}\\command`, '/ve', '/d', `"${exePath}" "%1"`, '/f']);
    }
    logs.push('Registry: HKCU\\Software\\Classes\\*\\shell\\BeamDrop');
  } else {
    logs.push('Skipped Explorer context menu');
  }

  if (opts.autostart) {
    await execFileAsync('reg.exe', [
      'add',
      'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run',
      '/v',
      'BeamDrop',
      '/t',
      'REG_SZ',
      '/d',
      `"${exePath}"`,
      '/f'
    ]);
    logs.push('Registry: HKCU\\...\\Run\\BeamDrop');
  } else {
    logs.push('Skipped Windows sign-in auto-start');
  }

  const uninstCmd = path.join(installDir, 'Uninstall.cmd');
  const uninstKey = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\BeamDrop';
  await execFileAsync('reg.exe', ['add', uninstKey, '/v', 'DisplayName', '/t', 'REG_SZ', '/d', 'BeamDrop 3.0.0', '/f']);
  await execFileAsync('reg.exe', ['add', uninstKey, '/v', 'DisplayVersion', '/t', 'REG_SZ', '/d', '3.0.0', '/f']);
  await execFileAsync('reg.exe', ['add', uninstKey, '/v', 'Publisher', '/t', 'REG_SZ', '/d', 'Atharva Patil (p4inz-code)', '/f']);
  await execFileAsync('reg.exe', ['add', uninstKey, '/v', 'InstallLocation', '/t', 'REG_SZ', '/d', installDir, '/f']);
  await execFileAsync('reg.exe', ['add', uninstKey, '/v', 'DisplayIcon', '/t', 'REG_SZ', '/d', exePath, '/f']);
  await execFileAsync('reg.exe', ['add', uninstKey, '/v', 'UninstallString', '/t', 'REG_SZ', '/d', `"${uninstCmd}"`, '/f']);
  await execFileAsync('reg.exe', ['add', uninstKey, '/v', 'NoModify', '/t', 'REG_DWORD', '/d', '1', '/f']);
  await execFileAsync('reg.exe', ['add', uninstKey, '/v', 'NoRepair', '/t', 'REG_DWORD', '/d', '1', '/f']);
  logs.push(`Uninstaller registered at ${uninstKey}`);

  return logs;
}

async function writeUninstallScript(installDir) {
  const scriptPath = path.join(installDir, 'Uninstall.cmd');
  const content = [
    '@echo off',
    'setlocal',
    'taskkill /F /IM BeamDrop.exe >nul 2>&1',
    'reg delete "HKCU\\Software\\Classes\\*\\shell\\BeamDrop" /f >nul 2>&1',
    'reg delete "HKCU\\Software\\Classes\\Directory\\shell\\BeamDrop" /f >nul 2>&1',
    'reg delete "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run" /v BeamDrop /f >nul 2>&1',
    'reg delete "HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\BeamDrop" /f >nul 2>&1',
    'del /q "%USERPROFILE%\\Desktop\\BeamDrop.lnk" >nul 2>&1',
    'del /q "%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\BeamDrop.lnk" >nul 2>&1',
    `start "" /b cmd /c timeout /t 1 ^>nul ^& rmdir /s /q "${installDir}"`,
    'exit /b 0',
    ''
  ].join('\r\n');
  await fsp.writeFile(scriptPath, content, 'utf8');
  return scriptPath;
}

async function queryWindowsUninstallMeta() {
  if (process.platform !== 'win32') return { installLocation: '', displayVersion: null };
  const res = await execFileAsync('reg', ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\BeamDrop']);
  if (!res.ok) return { installLocation: '', displayVersion: null };
  const locMatch = /InstallLocation\s+REG_SZ\s+(.+)/i.exec(res.stdout);
  const verMatch = /DisplayVersion\s+REG_SZ\s+([^\r\n]+)/i.exec(res.stdout);
  return {
    installLocation: locMatch ? locMatch[1].trim() : '',
    displayVersion: verMatch ? verMatch[1].trim() : null
  };
}

async function readExeProductVersion(exePath) {
  if (process.platform !== 'win32' || !fs.existsSync(exePath)) return null;
  const safePath = exePath.replace(/'/g, "''");
  const res = await execFileAsync('powershell.exe', [
    '-NoProfile',
    '-Command',
    `(Get-Item -LiteralPath '${safePath}').VersionInfo.ProductVersion`
  ]);
  const v = res.ok ? res.stdout.trim() : '';
  return /^\d+\.\d+\.\d+/.test(v) ? v.split(/[\s+]/)[0] : null;
}

async function stopInstalledBeamDropProcesses(destDir) {
  if (process.platform !== 'win32' || !destDir) return;
  const targetExe = path.join(path.resolve(destDir), 'BeamDrop.exe').replace(/'/g, "''");
  const psScript = [
    `$target = '${targetExe}'.ToLowerInvariant();`,
    `Get-CimInstance Win32_Process -Filter "Name='BeamDrop.exe'" -ErrorAction SilentlyContinue |`,
    `Where-Object { $_.ExecutablePath -and $_.ExecutablePath.ToLowerInvariant() -eq $target -and $_.ProcessId -ne ${process.pid} } |`,
    `ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }`
  ].join(' ');
  await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript]).catch(() => {});
}

async function detectExistingInstall(installDir, opts = {}) {
  const skipRegistry = Boolean(opts.skipRegistry);
  let resolved = installDir ? path.resolve(installDir) : '';
  let regMeta = { installLocation: '', displayVersion: null };

  if (!skipRegistry && process.platform === 'win32') {
    regMeta = await queryWindowsUninstallMeta();
    if ((!resolved || !fs.existsSync(path.join(resolved, 'BeamDrop.exe'))) && regMeta.installLocation) {
      const regResolved = path.resolve(regMeta.installLocation);
      if (fs.existsSync(path.join(regResolved, 'BeamDrop.exe'))) {
        resolved = regResolved;
      }
    }
  }

  if (!resolved) return { found: false, installDir: '', version: null };
  const exePath = path.join(resolved, 'BeamDrop.exe');
  if (!fs.existsSync(exePath)) {
    return { found: false, installDir: resolved, version: null };
  }

  let version = null;
  try {
    const pkgPath = path.join(resolved, 'resources', 'app', 'package.json');
    if (fs.existsSync(pkgPath)) {
      const pkg = JSON.parse(await fsp.readFile(pkgPath, 'utf8'));
      version = pkg?.version || null;
    }
  } catch {
    // ignore missing unpacked pkg
  }
  if (!version && regMeta.displayVersion) {
    version = regMeta.displayVersion;
  }
  if (!version && !opts.skipExeVersion) {
    version = await readExeProductVersion(exePath);
  }
  return { found: true, installDir: resolved, version };
}

async function installBeamDrop(opts, hooks = {}) {
  const {
    sourceDir,
    installDir,
    installBeamDrop: wantDropOpt = true,
    installBeamStream: wantStreamOpt = true,
    contextMenu = true,
    shortcuts = true,
    autostart = false,
    firewall = false,
    skipRegistry = false
  } = opts;
  const wantStream = !!wantStreamOpt;
  const wantDrop = !!wantDropOpt || !wantStream;
  const { onProgress, createShortcuts } = hooks;

  const resolvedSrc = path.resolve(sourceDir);
  const resolvedDest = path.resolve(installDir);
  if (!installDir || !String(installDir).trim()) {
    throw new Error('Install folder cannot be empty.');
  }
  const tail = process.platform === 'win32' ? resolvedDest.replace(/^[A-Za-z]:/, '') : resolvedDest;
  if (/[<>"|?*]/.test(tail)) {
    throw new Error('Install folder contains invalid path characters.');
  }
  if (resolvedSrc.toLowerCase() === resolvedDest.toLowerCase()) {
    throw new Error('Install folder cannot be the temporary setup folder.');
  }

  const existing = await detectExistingInstall(resolvedDest, { skipRegistry });
  if (existing.found) {
    onProgress?.({
      pct: 1,
      status: 'Existing install detected — repairing & updating...',
      logLine: `Auto-Repair: Existing BeamDrop${existing.version ? ` v${existing.version}` : ''} found in ${resolvedDest}`
    });
    if (process.platform === 'win32' && !skipRegistry) {
      await stopInstalledBeamDropProcesses(resolvedDest);
      await new Promise((r) => setTimeout(r, 450));
    }
  }

  onProgress?.({ pct: 2, status: existing.found ? 'Repairing & updating files...' : 'Preparing installation...', logLine: `Target directory: ${resolvedDest}` });

  const { fileCount, totalBytes, files } = await copyPayloadWithProgress(resolvedSrc, resolvedDest, onProgress);
  let staleRemoved = 0;
  if (existing.found) {
    staleRemoved = await pruneStaleFiles(files, resolvedDest);
    if (staleRemoved > 0) {
      onProgress?.({ pct: 74, status: 'Cleaning stale files...', logLine: `Auto-Repair: Removed ${staleRemoved} stale file(s)` });
    }
  }

  onProgress?.({ pct: 76, status: 'Creating uninstaller...', logLine: `Copied ${fileCount} files (${totalBytes} bytes)` });
  await fsp.writeFile(
    path.join(resolvedDest, 'suite.json'),
    JSON.stringify({ beamdrop: wantDrop, beamstream: wantStream, updatedAt: new Date().toISOString() }, null, 2),
    'utf8'
  );
  await writeUninstallScript(resolvedDest);

  if (shortcuts && typeof createShortcuts === 'function' && !skipRegistry) {
    onProgress?.({ pct: 82, status: 'Creating Desktop & Start Menu shortcuts...', logLine: 'Shortcuts: Desktop & Start Menu' });
    await createShortcuts(resolvedDest, { installBeamDrop: wantDrop, installBeamStream: wantStream });
  } else {
    onProgress?.({ pct: 82, status: 'Skipping shortcuts...', logLine: skipRegistry ? 'Sandbox mode: skipped host shortcuts' : 'Skipped Desktop & Start Menu shortcuts' });
  }

  onProgress?.({ pct: 90, status: 'Applying Windows integrations...', logLine: 'Updating HKCU configuration...' });
  const regLogs = await applyWindowsRegistry(resolvedDest, { contextMenu, autostart }, skipRegistry);
  for (const line of regLogs) {
    onProgress?.({ pct: 94, status: 'Applying Windows integrations...', logLine: line });
  }

  if (firewall && process.platform === 'win32' && !skipRegistry) {
    onProgress?.({ pct: 96, status: 'Configuring Windows Firewall rule...', logLine: 'Netsh: requesting rule for TCP 5050' });
    const fwRes = await execFileAsync('netsh', [
      'advfirewall',
      'firewall',
      'add',
      'rule',
      'name=BeamDrop Local Share',
      'dir=in',
      'action=allow',
      'protocol=TCP',
      'localport=5050',
      'profile=private'
    ]);
    onProgress?.({
      pct: 98,
      status: 'Finalizing installation...',
      logLine: fwRes.ok ? 'Netsh: Inbound TCP 5050 allowed (Private)' : 'Firewall rule skipped (admin needed; in-app Fix Firewall available)'
    });
  }

  onProgress?.({ pct: 100, status: 'Finalizing installation...', logLine: existing.found ? 'BeamDrop auto-repair & update complete.' : 'BeamDrop installation complete.' });
  return {
    ok: true,
    installDir: resolvedDest,
    fileCount,
    totalBytes,
    repaired: existing.found,
    previousVersion: existing.version || null,
    staleRemoved,
    apps: { beamdrop: wantDrop, beamstream: wantStream }
  };
}

function parseInstallerFlags(argv = []) {
  const list = Array.isArray(argv) ? argv.map(String) : [];
  let waitPid = 0;
  for (let i = 0; i < list.length; i++) {
    const arg = list[i];
    if (arg.startsWith('--wait-pid=')) {
      const n = Number(arg.slice('--wait-pid='.length));
      if (Number.isInteger(n) && n > 0) waitPid = n;
    } else if (arg === '--wait-pid' && list[i + 1]) {
      const n = Number(list[i + 1]);
      if (Number.isInteger(n) && n > 0) waitPid = n;
    }
  }
  return {
    autoUpdate: list.includes('--auto-update'),
    relaunch: list.includes('--relaunch'),
    waitPid
  };
}

async function waitForPidExit(pid, timeoutMs = 10000) {
  const target = Number(pid);
  if (!Number.isInteger(target) || target <= 0 || target === process.pid) return true;
  const deadline = Date.now() + Math.max(100, Number(timeoutMs) || 10000);
  while (Date.now() < deadline) {
    try {
      process.kill(target, 0);
    } catch {
      return true;
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  return false;
}

module.exports = {
  collectFiles,
  copyPayloadWithProgress,
  writeUninstallScript,
  detectExistingInstall,
  installBeamDrop,
  parseInstallerFlags,
  waitForPidExit
};
