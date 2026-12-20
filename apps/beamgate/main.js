// BeamGate — Private Network, CGNAT Mesh, NAS Probe & Studio Policy Control Plane
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const os = require('os');
const { BeamGateEngine } = require('./engine');
const { DiagnosticsLogger } = require('../../src/logger');

let mainWindow = null;
let engine = null;
const logger = new DiagnosticsLogger(path.join(os.homedir(), '.beamgate', 'logs'));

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

app.setName('BeamGate');
if (process.platform === 'win32') app.setAppUserModelId('com.p4inzcode.beamgate');

app.whenReady().then(async () => {
  await logger.init();
  const pkg = require('../../package.json');
  engine = new BeamGateEngine({ logger });

  ipcMain.handle('beamgate:get-snapshot', async () => ({
    version: pkg.version,
    ...(await engine.getSnapshot())
  }));

  ipcMain.handle('beamgate:probe-nas', async (_e, payload) => {
    try {
      const target = await engine.probeNas(payload);
      return { ok: true, target, ...(await engine.getSnapshot()) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });

  ipcMain.handle('beamgate:update-policy', async (_e, patch) => {
    const profile = engine.updatePolicy(patch);
    return { ok: true, profile, ...(await engine.getSnapshot()) };
  });

  ipcMain.handle('beamgate:gen-wg', async (_e, opts) => {
    return { ok: true, ...engine.generateWireGuardPair(opts) };
  });

  ipcMain.on('win:minimize', () => mainWindow && mainWindow.minimize());
  ipcMain.on('win:maximize', () => {
    if (!mainWindow) return;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
  });
  ipcMain.on('win:close', () => mainWindow && mainWindow.close());

  createWindow();
});

app.on('window-all-closed', () => {
  app.quit();
});
