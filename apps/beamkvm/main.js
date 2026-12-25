// BeamKVM — Cross-OS Clipboard, Screen Topology & Drag-to-Beam
const { app, BrowserWindow, ipcMain, clipboard, dialog } = require('electron');
const path = require('path');
const os = require('os');
const { BeamKvmEngine } = require('./engine');
const { BeamKvmServer } = require('./server');
const { DiagnosticsLogger } = require('../../src/logger');
const { registerWindowControls, registerPickerHandlers } = require('../../src/shared/ipc-helpers');

let mainWindow = null;
let engine = null;
let server = null;
const logger = new DiagnosticsLogger(path.join(os.homedir(), '.beamkvm', 'logs'));

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1080,
    height: 740,
    minWidth: 860,
    minHeight: 580,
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

app.setName('BeamKVM');
if (process.platform === 'win32') app.setAppUserModelId('com.p4inzcode.beamkvm');

app.whenReady().then(async () => {
  await logger.init();
  const pkg = require('../../package.json');
  engine = new BeamKvmEngine({ logger });
  server = new BeamKvmServer({ engine, port: 5075, logger });
  const srvInfo = await server.start();

  ipcMain.handle('beamkvm:get-state', () => ({
    version: pkg.version,
    port: srvInfo.port,
    pin: srvInfo.pin,
    ...engine.getState()
  }));

  ipcMain.handle('beamkvm:add-peer', (_e, payload) => {
    try {
      const peer = engine.addPeer(payload);
      return { ok: true, peer, ...engine.getState() };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('beamkvm:set-edge', (_e, { peerId, edge }) => {
    try {
      engine.setPeerEdge(peerId, edge);
      return { ok: true, ...engine.getState() };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('beamkvm:push-clipboard', (_e, text) => {
    try {
      const val = text || clipboard.readText();
      const entry = engine.pushClipboard({ text: val });
      return { ok: true, entry, ...engine.getState() };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  registerPickerHandlers(ipcMain);

  ipcMain.handle('beamkvm:queue-paths', (_e, paths) => {
    for (const fp of (Array.isArray(paths) ? paths : [])) {
      try { engine.queueDragFile({ filePath: fp }); } catch {}
    }
    return { ok: true, ...engine.getState() };
  });

  ipcMain.handle('beamkvm:queue-files', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Files to Drag-to-Beam',
      properties: ['openFile', 'multiSelections']
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };
    for (const fp of res.filePaths) {
      try { engine.queueDragFile({ filePath: fp }); } catch {}
    }
    return { ok: true, ...engine.getState() };
  });

  ipcMain.handle('beamkvm:set-hid', (_e, allowRemoteHid) => {
    engine.setHidPolicy({ allowRemoteHid: Boolean(allowRemoteHid) });
    return { ok: true, ...engine.getState() };
  });

  ipcMain.handle('beamkvm:set-audio', (_e, enabled) => {
    engine.setAudioStream({ enabled: Boolean(enabled), jitterMs: 12 });
    return { ok: true, ...engine.getState() };
  });

  registerWindowControls(ipcMain, () => mainWindow);

  createWindow();
});

app.on('window-all-closed', () => {
  server?.stop();
  app.quit();
});
