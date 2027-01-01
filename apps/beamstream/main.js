// BeamStream — Copyright (C) 2026 Atharva Patil (p4inz-code) | https://github.com/p4inz-code/beamdrop
// Licensed under GNU GPL-3.0-or-later. See LICENSE and NOTICE for details.

const { app, BrowserWindow, ipcMain, desktopCapturer, shell, globalShortcut, screen } = require('electron');
const path = require('path');
const os = require('os');
const { network, logger } = require('../../src/shared');
const { BeamStreamServer } = require('./server');
const { OsInputExecutor, detectViGEmBus } = require('./os-input');
const { classifySource } = require('./sources');
const { detectHardwareEncoders, remuxToMp4, buildSupportBundle } = require('./encoder');

let mainWindow = null;
let streamServer = null;
let osInput = null;
const streamLogger = new logger.DiagnosticsLogger(path.join(os.homedir(), '.beamstream', 'logs'));

process.on('uncaughtException', (err) => {
  streamLogger.log('ERROR', 'beamstream-main', `Uncaught: ${err?.stack || err?.message || err}`);
});
process.on('unhandledRejection', (reason) => {
  streamLogger.log('ERROR', 'beamstream-main', `UnhandledRejection: ${reason?.stack || reason}`);
});

function lockWindowNavigation(win) {
  if (!win || win.isDestroyed()) return;
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
}

function createWindow() {
  const work = screen.getPrimaryDisplay()?.workAreaSize || { width: 1440, height: 900 };
  const width = Math.min(1440, Math.max(1024, work.width - 48));
  const height = Math.min(860, Math.max(660, work.height - 48));
  mainWindow = new BrowserWindow({
    width,
    height,
    minWidth: 1024,
    minHeight: 660,
    center: true,
    backgroundColor: '#09090b',
    icon: path.join(__dirname, '..', '..', 'build', 'beamstream-icon.png'),
    frame: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false
    }
  });

  lockWindowNavigation(mainWindow);
  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('closed', () => { mainWindow = null; });
}

app.setName('BeamStream');
if (process.platform === 'win32') app.setAppUserModelId('com.p4inzcode.beamstream');

app.whenReady().then(async () => {
  await streamLogger.init();
  osInput = new OsInputExecutor({ enabled: process.platform === 'win32' });
  let bound = false;
  for (let p = 5070; p <= 5079; p++) {
    streamServer = new BeamStreamServer({
      port: p,
      logger: streamLogger,
      onInputExecute: (payload) => osInput.execute(payload)
    });
    try {
      await streamServer.start();
      bound = true;
      break;
    } catch (err) {
      if (err?.code !== 'EADDRINUSE' || p === 5079) throw err;
      await streamServer.stop().catch(() => {});
    }
  }
  if (!bound) throw new Error('No free BeamStream port in 5070..5079');
  streamLogger.log('INFO', 'beamstream-main', `Server started on port ${streamServer.port}`);
  createWindow();

  ipcMain.handle('stream:get-state', async () => {
    const netInfo = network.getNetworkInterfaces();
    const addr = netInfo.recommended?.address || '127.0.0.1';
    const url = `http://${addr}:${streamServer.port}/stream`;
    const qrDataUrl = await streamServer.getQrDataUrl(url);
    return {
      port: streamServer.port,
      pin: streamServer.pin,
      hostSecret: streamServer.hostSecret,
      url,
      qrDataUrl,
      interfaces: netInfo.interfaces,
      recommendedAddress: addr,
      streamState: streamServer.streamState,
      maxSpectators: streamServer.maxSpectators,
      airgapMode: streamServer.airgapMode,
      allowRemoteInput: streamServer.inputBridge.allowRemoteInput,
      panicLocked: streamServer.inputBridge.panicLocked,
      vigembusAvailable: detectViGEmBus()
    };
  });

  ipcMain.handle('stream:get-sources', async () => {
    const sources = await desktopCapturer.getSources({
      types: ['screen', 'window'],
      thumbnailSize: { width: 320, height: 180 },
      fetchWindowIcons: false
    });
    return sources.map(classifySource);
  });

  ipcMain.handle('stream:open-local-game', async (_e, rawUrl) => {
    try {
      const u = new URL(String(rawUrl || ''));
      if ((u.protocol === 'http:' || u.protocol === 'https:') && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) {
        await shell.openExternal(u.toString());
        return { ok: true };
      }
    } catch (_) {}
    return { ok: false, error: 'Only localhost/127.0.0.1 URLs are allowed' };
  });

  ipcMain.handle('stream:open-coop-arena', async () => {
    const arenaWin = new BrowserWindow({
      width: 920,
      height: 580,
      backgroundColor: '#09090b',
      autoHideMenuBar: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });
    lockWindowNavigation(arenaWin);
    await arenaWin.loadFile(path.join(__dirname, 'examples', 'coop-arena.html'), {
      query: { port: String(streamServer.port) }
    });
    return { ok: true };
  });

  ipcMain.handle('stream:set-capture-shield', (_e, enabled) => {
    if (mainWindow && !mainWindow.isDestroyed() && typeof mainWindow.setContentProtection === 'function') {
      mainWindow.setContentProtection(Boolean(enabled));
    }
    return { ok: true, enabled: Boolean(enabled) };
  });

  ipcMain.handle('stream:log-error', (_e, msg) => {
    streamLogger.log('ERROR', 'beamstream-renderer', String(msg || 'Renderer error'));
    return { ok: true };
  });

  const recDir = path.join(app.getPath('videos'), 'BeamStream');
  let recStream = null;
  let recPath = '';

  ipcMain.handle('stream:get-preflight', () => {
    const enc = detectHardwareEncoders();
    const vigem = detectViGEmBus();
    const netInfo = network.getNetworkInterfaces();
    return {
      ok: true,
      ...enc,
      vigemDetected: Boolean(vigem?.installed || vigem),
      interfaceCount: (Array.isArray(netInfo) ? netInfo : (netInfo?.interfaces || [])).length
    };
  });

  ipcMain.handle('stream:get-support-bundle', () => {
    const pkg = require('../../package.json');
    const enc = detectHardwareEncoders();
    const vigem = detectViGEmBus();
    const netInfo = network.getNetworkInterfaces();
    const ifaces = Array.isArray(netInfo) ? netInfo : (netInfo?.interfaces || []);
    return buildSupportBundle({
      version: pkg.version,
      encoderInfo: enc,
      vigemDetected: Boolean(vigem?.installed || vigem),
      interfaces: ifaces,
      recentLogs: typeof streamLogger.getRecentLines === 'function' ? streamLogger.getRecentLines(100) : []
    });
  });

  ipcMain.handle('stream:list-recordings', () => {
    const fs = require('fs');
    try {
      fs.mkdirSync(recDir, { recursive: true });
      const entries = fs.readdirSync(recDir, { withFileTypes: true });
      const files = [];
      for (const ent of entries) {
        if (!ent.isFile() || ent.isSymbolicLink()) continue;
        if (!/\.(mkv|webm|mp4)$/i.test(ent.name)) continue;
        const full = security.resolveSafePath(recDir, ent.name);
        const st = fs.lstatSync(full);
        if (st.isSymbolicLink() || !st.isFile()) continue;
        files.push({ name: ent.name, filePath: full, size: st.size, mtimeMs: st.mtimeMs });
      }
      files.sort((a, b) => b.mtimeMs - a.mtimeMs);
      return { ok: true, dir: recDir, files: files.slice(0, 50) };
    } catch (err) {
      return { ok: false, files: [], error: err?.message || 'Failed to list recordings' };
    }
  });

  ipcMain.handle('stream:remux-mp4', async (_e, filePath) => {
    if (!filePath || typeof filePath !== 'string') return { ok: false, error: 'Invalid filePath' };
    return await remuxToMp4(filePath, recDir);
  });

  const popoutWindows = new Map();
  ipcMain.handle('stream:popout-dock', (_e, dockName) => {
    const cleanDock = ['preview', 'stats', 'mixer'].includes(dockName) ? dockName : 'stats';
    const existing = popoutWindows.get(cleanDock);
    if (existing && !existing.isDestroyed()) {
      existing.focus();
      return { ok: true, dock: cleanDock };
    }
    const win = new BrowserWindow({
      width: cleanDock === 'preview' ? 760 : 420,
      height: cleanDock === 'preview' ? 460 : 340,
      backgroundColor: '#09090b',
      title: `BeamStream · ${cleanDock.toUpperCase()}`,
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, 'preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true
      }
    });
    lockWindowNavigation(win);
    win.loadFile(path.join(__dirname, 'renderer', 'index.html'), { query: { dock: cleanDock } });
    win.on('closed', () => popoutWindows.delete(cleanDock));
    popoutWindows.set(cleanDock, win);
    return { ok: true, dock: cleanDock };
  });

  ipcMain.handle('stream:register-hotkeys', (_e, bindings) => {
    globalShortcut.unregisterAll();
    const registered = [];
    if (bindings && typeof bindings === 'object') {
      for (const [action, acc] of Object.entries(bindings)) {
        if (typeof acc !== 'string' || !acc.trim()) continue;
        try {
          const ok = globalShortcut.register(acc.trim(), () => {
            if (mainWindow && !mainWindow.isDestroyed()) {
              mainWindow.webContents.send('stream:hotkey', action);
            }
          });
          if (ok) registered.push(action);
        } catch {}
      }
    }
    return { ok: true, registered };
  });

  ipcMain.handle('stream:rec-start', (_e, opts = {}) => {
    const fs = require('fs');
    if (recStream) {
      try { recStream.end(); } catch (_) {}
      recStream = null;
    }
    fs.mkdirSync(recDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const ext = opts?.container === 'mkv' ? 'mkv' : 'webm';
    const name = `BeamStream_${stamp}.${ext}`;
    recPath = security.resolveSafePath(recDir, security.sanitizeFilename(name));
    recStream = fs.createWriteStream(recPath);
    recStream.on('error', (err) => {
      streamLogger.log('ERROR', 'beamstream-rec', err?.message || 'Recording write error');
      recStream = null;
    });
    return { ok: true, filePath: recPath };
  });

  ipcMain.handle('stream:rec-chunk', (_e, arrayBuf) => {
    if (!recStream || (!ArrayBuffer.isView(arrayBuf) && !(arrayBuf instanceof ArrayBuffer))) {
      return { ok: false, error: 'Invalid recording chunk' };
    }
    try {
      const buf = ArrayBuffer.isView(arrayBuf)
        ? Buffer.from(arrayBuf.buffer, arrayBuf.byteOffset, arrayBuf.byteLength)
        : Buffer.from(arrayBuf);
      if (buf.length > 128 * 1024 * 1024) return { ok: false, error: 'Chunk exceeds 128 MB cap' };
      recStream.write(buf);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err?.message || 'Chunk write failed' };
    }
  });

  ipcMain.handle('stream:rec-stop', async () => {
    if (!recStream) return { ok: false };
    const donePath = recPath;
    await new Promise((resolve) => recStream.end(resolve));
    recStream = null;
    recPath = '';
    return { ok: true, filePath: donePath };
  });

  ipcMain.handle('stream:save-replay', (_e, segments) => {
    const fs = require('fs');
    if (!Array.isArray(segments) || !segments.length || segments.length > 600) return { ok: false, error: 'Invalid replay buffer' };
    let totalBytes = 0;
    const bufs = [];
    try {
      for (const s of segments) {
        if (!ArrayBuffer.isView(s) && !(s instanceof ArrayBuffer)) {
          return { ok: false, error: 'Invalid replay segment' };
        }
        const b = ArrayBuffer.isView(s)
          ? Buffer.from(s.buffer, s.byteOffset, s.byteLength)
          : Buffer.from(s);
        totalBytes += b.length;
        if (totalBytes > 512 * 1024 * 1024) return { ok: false, error: 'Replay exceeds 512 MB cap' };
        bufs.push(b);
      }
    } catch (err) {
      return { ok: false, error: err?.message || 'Replay buffer decode error' };
    }
    fs.mkdirSync(recDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const outPath = security.resolveSafePath(recDir, security.sanitizeFilename(`Replay_${stamp}.webm`));
    const fd = fs.openSync(outPath, 'w');
    try {
      for (const b of bufs) fs.writeSync(fd, b);
    } finally {
      fs.closeSync(fd);
    }
    return { ok: true, filePath: outPath };
  });

  ipcMain.handle('stream:reveal-file', (_e, filePath) => {
    if (!filePath || typeof filePath !== 'string') return { ok: false };
    const resolved = security.resolveSafePath(recDir, path.basename(filePath));
    const fs = require('fs');
    if (fs.existsSync(resolved) && !fs.lstatSync(resolved).isSymbolicLink()) {
      shell.showItemInFolder(resolved);
      return { ok: true };
    }
    return { ok: false };
  });

  ipcMain.handle('stream:beam-file', (_e, filePath) => {
    const fs = require('fs');
    const { spawn } = require('child_process');
    if (!filePath || typeof filePath !== 'string') return { ok: false, error: 'No replay saved yet' };
    const resolved = security.resolveSafePath(recDir, path.basename(filePath));
    if (!fs.existsSync(resolved) || fs.lstatSync(resolved).isSymbolicLink()) return { ok: false, error: 'Invalid file' };
    const args = app.isPackaged ? ['--beamdrop', resolved] : [path.join(__dirname, '..', '..', 'src', 'main.js'), '--beamdrop', resolved];
    try {
      const child = spawn(process.execPath, args, { detached: true, stdio: 'ignore' });
      child.on('error', (err) => streamLogger.log('ERROR', 'beamstream-beam', err?.message || 'Spawn error'));
      child.unref();
      return { ok: true, filePath: resolved };
    } catch (err) {
      return { ok: false, error: err?.message || 'Could not launch BeamDrop' };
    }
  });

  ipcMain.on('win:minimize', () => mainWindow && mainWindow.minimize());
  ipcMain.on('win:maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('win:close', () => mainWindow && mainWindow.close());
});

app.on('window-all-closed', async () => {
  globalShortcut.unregisterAll();
  if (osInput) osInput.dispose();
  if (streamServer) await streamServer.stop();
  app.quit();
});
