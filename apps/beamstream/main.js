// BeamStream — Copyright (C) 2026 Atharva Patil (p4inz-code) | https://github.com/p4inz-code/beamdrop
// Licensed under GNU GPL-3.0-or-later. See LICENSE and NOTICE for details.

const { app, BrowserWindow, ipcMain, desktopCapturer, shell } = require('electron');
const path = require('path');
const { network } = require('../../src/shared');
const { BeamStreamServer } = require('./server');
const { OsInputExecutor, detectViGEmBus } = require('./os-input');

let mainWindow = null;
let streamServer = null;
let osInput = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 900,
    minHeight: 620,
    backgroundColor: '#09090b',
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

app.whenReady().then(async () => {
  osInput = new OsInputExecutor({ enabled: process.platform === 'win32' });
  streamServer = new BeamStreamServer({
    port: 5070,
    onInputExecute: (payload) => osInput.execute(payload)
  });
  await streamServer.start();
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
    return sources.map((s) => ({
      id: s.id,
      name: s.name,
      kind: s.id.startsWith('screen:') ? 'screen' : 'window',
      thumbnail: s.thumbnail ? s.thumbnail.toDataURL() : ''
    }));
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
