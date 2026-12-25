// BeamDailies — Idle-Aware Proxy Queue & Offline Frame Review
const { app, BrowserWindow, ipcMain, dialog, powerMonitor } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { BeamDailiesEngine } = require('./engine');
const { BeamDailiesServer } = require('./server');
const { DiagnosticsLogger } = require('../../src/logger');
const { registerWindowControls, registerPickerHandlers } = require('../../src/shared/ipc-helpers');

let mainWindow = null;
let engine = null;
let server = null;
let queueTimer = null;
const logger = new DiagnosticsLogger(path.join(os.homedir(), '.beamdailies', 'logs'));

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

app.setName('BeamDailies');
if (process.platform === 'win32') app.setAppUserModelId('com.p4inzcode.beamdailies');

app.whenReady().then(async () => {
  await logger.init();
  const pkg = require('../../package.json');
  engine = new BeamDailiesEngine({ logger });
  server = new BeamDailiesServer({ engine, port: 5065, logger });
  const srvInfo = await server.start();

  queueTimer = setInterval(() => {
    const idleSec = powerMonitor.getSystemIdleTime ? powerMonitor.getSystemIdleTime() : 999;
    engine.tickQueue(idleSec);
  }, 1500);

  ipcMain.handle('beamdailies:get-state', () => ({
    version: pkg.version,
    port: srvInfo.port,
    pin: srvInfo.pin,
    ...engine.getState()
  }));

  registerPickerHandlers(ipcMain);

  ipcMain.handle('beamdailies:add-videos', (_e, { paths, mode } = {}) => {
    for (const fp of (Array.isArray(paths) ? paths : [])) {
      try {
        if (mode === 'review') engine.addReviewClip({ filePath: fp });
        else engine.addJob({ sourcePath: fp, preset: '1080p' });
      } catch {}
    }
    return { ok: true, ...engine.getState() };
  });

  ipcMain.handle('beamdailies:pick-video', async (_e, mode) => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: mode === 'review' ? 'Add Video to Review Room' : 'Queue Video for Proxy Render',
      properties: ['openFile', 'multiSelections'],
      filters: [{ name: 'Media', extensions: ['mp4', 'mov', 'mkv', 'webm', 'avi'] }]
    });
    if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };
    for (const fp of res.filePaths) {
      if (mode === 'review') engine.addReviewClip({ filePath: fp });
      else engine.addJob({ sourcePath: fp, preset: '1080p' });
    }
    return { ok: true, ...engine.getState() };
  });

  ipcMain.handle('beamdailies:set-idle-aware', (_e, enabled) => {
    engine.idleAware = Boolean(enabled);
    return { ok: true, ...engine.getState() };
  });

  ipcMain.handle('beamdailies:toggle-pause', () => {
    engine.pausedByUser = !engine.pausedByUser;
    return { ok: true, ...engine.getState() };
  });

  ipcMain.handle('beamdailies:add-note', (_e, payload) => {
    try {
      const note = engine.addNote(payload);
      return { ok: true, note, ...engine.getState() };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('beamdailies:export-notes', async (_e, clipId) => {
    const csv = engine.exportNotesCsv(clipId);
    const save = await dialog.showSaveDialog(mainWindow, {
      defaultPath: path.join(engine.outputDir, `dailies-notes-${clipId}.csv`)
    });
    if (save.canceled || !save.filePath) return { ok: false, canceled: true };
    fs.mkdirSync(path.dirname(save.filePath), { recursive: true });
    fs.writeFileSync(save.filePath, csv, 'utf8');
    return { ok: true, filePath: save.filePath };
  });

  registerWindowControls(ipcMain, () => mainWindow);

  createWindow();
});

app.on('window-all-closed', () => {
  if (queueTimer) clearInterval(queueTimer);
  server?.stop();
  app.quit();
});
