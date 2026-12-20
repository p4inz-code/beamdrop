// Beam Launcher — Unified Studio Hub (v5.0.0)
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { spawn } = require('child_process');
const { runDoctor } = require('../../src/shared/doctor');
const { exportFleetProfile, validateFleetProfileImport } = require('../../src/shared/fleet-profile');
const { BeamMcpServer } = require('../../src/mcp/server');
const { BeamGateEngine } = require('../beamgate/engine');
const { DiagnosticsLogger } = require('../../src/logger');

let mainWindow = null;
let mcpServer = null;
let mcpToken = null;
const gateEngine = new BeamGateEngine();
const launcherLogger = new DiagnosticsLogger(path.join(os.homedir(), '.beamlauncher', 'logs'));

const APP_TARGETS = {
  beamdrop: { flag: '--beamdrop', devEntry: path.join(__dirname, '..', '..', 'src', 'main.js'), devArgs: ['--beamdrop'] },
  beamstream: { flag: '--beamstream', devEntry: path.join(__dirname, '..', '..', 'apps', 'beamstream', 'main.js'), devArgs: [] },
  beamlock: { flag: '--beamlock', devEntry: path.join(__dirname, '..', '..', 'apps', 'beamlock', 'main.js'), devArgs: [] },
  beamdailies: { flag: '--beamdailies', devEntry: path.join(__dirname, '..', '..', 'apps', 'beamdailies', 'main.js'), devArgs: [] },
  beamkvm: { flag: '--beamkvm', devEntry: path.join(__dirname, '..', '..', 'apps', 'beamkvm', 'main.js'), devArgs: [] },
  beamgate: { flag: '--beamgate', devEntry: path.join(__dirname, '..', '..', 'apps', 'beamgate', 'main.js'), devArgs: [] }
};

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 740,
    minWidth: 900,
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

app.setName('Beam Launcher');
if (process.platform === 'win32') app.setAppUserModelId('com.p4inzcode.beamlauncher');

app.whenReady().then(async () => {
  await launcherLogger.init();
  const pkg = require('../../package.json');
  mcpServer = new BeamMcpServer({ version: pkg.version, logger: launcherLogger });
  mcpToken = mcpServer.token;

  ipcMain.handle('launcher:get-info', async () => ({
    version: pkg.version,
    mcpRunning: Boolean(mcpServer?.httpServer),
    mcpPort: mcpServer?.port || 5080,
    mcpToken
  }));

  ipcMain.handle('launcher:get-network', async () => await gateEngine.getSnapshot());
  ipcMain.handle('launcher:run-doctor', async () => await runDoctor());
  ipcMain.handle('launcher:get-logs', async () => {
    try {
      const lines = await launcherLogger.getLogs({ level: 'ALL' });
      return Array.isArray(lines) ? lines.slice(-80) : [];
    } catch {
      return [];
    }
  });

  ipcMain.handle('launcher:toggle-mcp', async (_e, enable) => {
    if (enable) {
      if (!mcpServer.httpServer) await mcpServer.startHttp(5080);
      launcherLogger.info('launcher', `MCP HTTP server started on 127.0.0.1:${mcpServer.port}`);
      return { ok: true, running: true, port: mcpServer.port, token: mcpToken };
    }
    mcpServer.stop();
    launcherLogger.info('launcher', 'MCP HTTP server stopped');
    return { ok: true, running: false, port: 5080 };
  });

  ipcMain.handle('launcher:launch-app', (_e, target) => {
    const spec = APP_TARGETS[target];
    if (!spec) return { ok: false, error: 'Unknown app target' };
    const exe = process.execPath;
    const args = app.isPackaged ? [spec.flag] : [spec.devEntry, ...spec.devArgs];
    spawn(exe, args, { detached: true, stdio: 'ignore' }).unref();
    launcherLogger.info('launcher', `Launched ${target}`);
    return { ok: true, target };
  });

  ipcMain.handle('launcher:export-profile', async () => {
    const settingsPath = path.join(app.getPath('userData'), 'settings.json');
    let settings = {};
    try {
      if (fs.existsSync(settingsPath)) settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    } catch {}
    const profile = exportFleetProfile(settings, { version: pkg.version });
    const outPath = path.join(os.homedir(), 'Downloads', 'beam-studio-profile.json');
    fs.mkdirSync(path.dirname(outPath), { recursive: true });
    fs.writeFileSync(outPath, JSON.stringify(profile, null, 2), 'utf8');
    launcherLogger.info(`Exported studio profile to ${outPath}`);
    return { ok: true, outPath, profile };
  });

  ipcMain.handle('launcher:import-profile', async (_e, jsonStr) => validateFleetProfileImport(jsonStr));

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
  mcpServer?.stop();
  app.quit();
});
