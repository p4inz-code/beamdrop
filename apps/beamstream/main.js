// BeamStream — Copyright (C) 2026 Atharva Patil (p4inz-code) | https://github.com/p4inz-code/beamdrop
// Licensed under GNU GPL-3.0-or-later. See LICENSE and NOTICE for details.

const { app, BrowserWindow, ipcMain, desktopCapturer, shell } = require('electron');
const path = require('path');
const os = require('os');
const { network, logger } = require('../../src/shared');
const { BeamStreamServer } = require('./server');
const { OsInputExecutor, detectViGEmBus } = require('./os-input');
const { classifySource } = require('./sources');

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

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 900,
    minHeight: 620,
    backgroundColor: '#09090b',
    icon: path.join(__dirname, '..', '..', 'build', 'beamstream-icon.png'),
    frame: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('closed', () => { mainWindow = null; });
}

app.setName('BeamStream');
if (process.platform === 'win32') app.setAppUserModelId('com.p4inzcode.beamstream');

app.whenReady().then(async () => {
  await streamLogger.init();
  osInput = new OsInputExecutor({ enabled: process.platform === 'win32' });
  streamServer = new BeamStreamServer({
    port: 5070,
    logger: streamLogger,
    onInputExecute: (payload) => osInput.execute(payload)
  });
  await streamServer.start();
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

  ipcMain.handle('stream:rec-start', () => {
    const fs = require('fs');
    fs.mkdirSync(recDir, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const name = `BeamStream_${stamp}.webm`;
    recPath = security.resolveSafePath(recDir, security.sanitizeFilename(name));
    recStream = fs.createWriteStream(recPath);
    recStream.on('error', (err) => {
      streamLogger.log('ERROR', 'beamstream-rec', err?.message || 'Recording write error');
      recStream = null;
    });
    return { ok: true, filePath: recPath };
  });

  ipcMain.handle('stream:rec-chunk', (_e, arrayBuf) => {
    if (!recStream || !arrayBuf) return { ok: false };
    const buf = Buffer.from(arrayBuf);
    if (buf.length > 32 * 1024 * 1024) return { ok: false, error: 'Chunk exceeds 32 MB cap' };
    recStream.write(buf);
    return { ok: true };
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
    if (!Array.isArray(segments) || !segments.length || segments.length > 200) return { ok: false, error: 'Invalid replay buffer' };
    let totalBytes = 0;
    const bufs = segments.map((s) => {
      const b = Buffer.from(s);
      totalBytes += b.length;
      return b;
    });
    if (totalBytes > 128 * 1024 * 1024) return { ok: false, error: 'Replay exceeds 128 MB cap' };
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
    spawn(process.execPath, args, { detached: true, stdio: 'ignore' }).unref();
    return { ok: true, filePath: resolved };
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
  if (osInput) osInput.dispose();
  if (streamServer) await streamServer.stop();
  app.quit();
});
