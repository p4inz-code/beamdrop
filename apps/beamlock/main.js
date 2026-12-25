// BeamLock — Offline Binary Asset Lock, Check-In & MHL/CSV Vault
const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { BeamLockEngine } = require('./engine');
const { BeamLockServer } = require('./server');
const { DiagnosticsLogger } = require('../../src/logger');
const { registerWindowControls, registerPickerHandlers } = require('../../src/shared/ipc-helpers');

let mainWindow = null;
let engine = null;
let server = null;
const logger = new DiagnosticsLogger(path.join(os.homedir(), '.beamlock', 'logs'));

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 760,
    minWidth: 880,
    minHeight: 600,
    backgroundColor: '#0b0d12',
    icon: path.join(__dirname, '..', '..', 'build', 'icon.png'),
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

app.setName('BeamLock');
if (process.platform === 'win32') app.setAppUserModelId('com.p4inzcode.beamlock');

app.whenReady().then(async () => {
  await logger.init();
  const pkg = require('../../package.json');
  engine = new BeamLockEngine({ logger });
  server = new BeamLockServer({ engine, port: 5090, logger });
  const srvInfo = await server.start();

  ipcMain.handle('beamlock:get-state', () => ({
    version: pkg.version,
    port: srvInfo.port,
    pin: srvInfo.pin,
    artist: os.userInfo().username,
    machine: os.hostname(),
    ...engine.getState()
  }));

  registerPickerHandlers(ipcMain);

  ipcMain.handle('beamlock:set-workspace', (_e, dir) => {
    try {
      engine.setWorkspace(dir);
      return { ok: true, ...engine.getState() };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('beamlock:pick-workspace', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Studio Asset Folder',
      properties: ['openDirectory']
    });
    if (res.canceled || !res.filePaths[0]) return { ok: false, canceled: true };
    engine.setWorkspace(res.filePaths[0]);
    return { ok: true, ...engine.getState() };
  });

  ipcMain.handle('beamlock:scan', () => {
    engine.scanWorkspace();
    return { ok: true, ...engine.getState() };
  });

  ipcMain.handle('beamlock:lock', async (_e, payload) => {
    try {
      const lock = await engine.acquireLock(payload);
      engine.scanWorkspace();
      return { ok: true, lock, ...engine.getState() };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('beamlock:unlock', async (_e, payload) => {
    try {
      const out = await engine.releaseLock(payload);
      engine.scanWorkspace();
      return { ok: true, ...out, ...engine.getState() };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('beamlock:checkin', async (_e, payload) => {
    try {
      const entry = await engine.checkInFile(payload);
      engine.scanWorkspace();
      return { ok: true, entry, ...engine.getState() };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('beamlock:export', async (_e, format) => {
    try {
      if (!engine.workspaceDir) return { ok: false, error: 'Select a workspace first' };
      const content = await engine.exportManifest(format);
      const ext = format === 'csv' ? 'csv' : 'mhl';
      const defaultPath = path.join(engine.workspaceDir, `beamlock-manifest.${ext}`);
      const save = await dialog.showSaveDialog(mainWindow, { defaultPath });
      if (save.canceled || !save.filePath) return { ok: false, canceled: true };
      fs.writeFileSync(save.filePath, content, 'utf8');
      return { ok: true, filePath: save.filePath };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('beamlock:toggle-watch', (_e, enable) => {
    try {
      if (enable) engine.startAutoLockWatcher({ owner: os.userInfo().username });
      else engine.stopAutoLockWatcher();
      return { ok: true, watching: Boolean(enable), ...engine.getState() };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('beamlock:create-changelist', (_e, name) => {
    try {
      const changelist = engine.createChangelist(name);
      return { ok: true, changelist, ...engine.getState() };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  registerWindowControls(ipcMain, () => mainWindow);

  createWindow();
});

app.on('window-all-closed', () => {
  server?.stop();
  app.quit();
});
