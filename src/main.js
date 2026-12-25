// BeamDrop — Copyright (C) 2026 Atharva Patil (p4inz-code) | https://github.com/p4inz-code/beamdrop
// Licensed under GNU GPL-3.0-or-later. See LICENSE and NOTICE for details.

const path = require('path');
if (process.argv.includes('--beamstream') && !process.argv.includes('--installer-mode')) {
  require(path.join(__dirname, '..', 'apps', 'beamstream', 'main.js'));
  return;
}
if (process.argv.includes('--beamlock') && !process.argv.includes('--installer-mode')) {
  require(path.join(__dirname, '..', 'apps', 'beamlock', 'main.js'));
  return;
}
if (process.argv.includes('--beamdailies') && !process.argv.includes('--installer-mode')) {
  require(path.join(__dirname, '..', 'apps', 'beamdailies', 'main.js'));
  return;
}
if (process.argv.includes('--beamkvm') && !process.argv.includes('--installer-mode')) {
  require(path.join(__dirname, '..', 'apps', 'beamkvm', 'main.js'));
  return;
}
if (process.argv.includes('--beamgate') && !process.argv.includes('--installer-mode')) {
  require(path.join(__dirname, '..', 'apps', 'beamgate', 'main.js'));
  return;
}
if (process.argv.includes('--launcher') && !process.argv.includes('--installer-mode')) {
  require(path.join(__dirname, '..', 'apps', 'launcher', 'main.js'));
  return;
}

const {
  app,
  BrowserWindow,
  Tray,
  Menu,
  ipcMain,
  dialog,
  shell,
  nativeImage,
  powerSaveBlocker,
  clipboard,
  Notification,
  globalShortcut
} = require('electron');
const fs = require('fs');
const { execFile, spawn } = require('child_process');
const { validateDownloadedInstaller } = require('./updater');
const { getQuickPlaces, listDirectoryPaginated, createSubfolderSafe } = require('./shared/file-picker/picker-backend');
const { hashFileFast, generateMhlXml, generateProofCsv } = require('./shared/native-core');
const { installBeamDrop, detectExistingInstall, parseInstallerFlags, waitForPidExit } = require('./installer/engine');
const { BeamDropServer } = require('./server');
const { resolveSafePath } = require('./security');
const {
  getNetworkInterfaces,
  probeLanReachability,
  MdnsAdvertiser,
  getOrCreateLocalCert,
  getLinuxFirewallCommand
} = require('./network');
const { SettingsStore } = require('./settings');
const { DiagnosticsLogger } = require('./logger');
const { AppUpdater } = require('./updater');

let mainWindow = null;
let tray = null;
let server = null;
let settingsStore = null;
let logger = null;
let mdns = null;
let updater = null;
let selectedAddress = null;
let isQuitting = false;
let powerSaveId = null;
let adapterWatchTimer = null;
let lastAdapterSig = '';
let lastReachable = true;
let probeTick = 0;
let watchFolderHandle = null;
let panicLocked = false;
const watchDebounceTimers = new Map();

function resolvePortableDataDir() {
  const baseDir = app.isPackaged ? path.dirname(process.execPath) : process.cwd();
  const hasFlag = process.argv.includes('--portable') || fs.existsSync(path.join(baseDir, 'portable.flag'));
  if (!hasFlag) return null;
  return path.join(baseDir, 'data');
}

const portableDataDir = resolvePortableDataDir();
if (process.env.BEAMDROP_USER_DATA) {
  app.setPath('userData', path.resolve(process.env.BEAMDROP_USER_DATA));
} else if (portableDataDir) {
  try {
    fs.mkdirSync(portableDataDir, { recursive: true });
    app.setPath('userData', portableDataDir);
  } catch {
    // ignore if readonly
  }
}

function isCaptureProtected() {
  if (panicLocked) return true;
  const s = settingsStore?.get();
  if (s?.allowScreenCapture) return false;
  return Boolean(s?.captureShield || s?.hideIp || s?.streamerMode);
}

function syncCaptureProtection() {
  if (server) server.captureProtected = isCaptureProtected();
  if (!mainWindow || mainWindow.isDestroyed()) return false;
  const protectedOn = isCaptureProtected();
  try {
    mainWindow.setContentProtection(protectedOn);
  } catch {
    // unsupported platform
  }
  return protectedOn;
}

function escapeWifiField(val) {
  return String(val || '').replace(/([\\;,:"])/g, '\\$1');
}

function buildWifiQrString(ssid, password) {
  const s = escapeWifiField(String(ssid || '').trim().slice(0, 64));
  const p = escapeWifiField(String(password || '').slice(0, 128));
  if (!s) return '';
  return p ? `WIFI:T:WPA;S:${s};P:${p};;` : `WIFI:T:nopass;S:${s};;`;
}

function stopWatchFolder() {
  if (watchFolderHandle) {
    try { watchFolderHandle.close(); } catch {}
    watchFolderHandle = null;
  }
  for (const t of watchDebounceTimers.values()) clearTimeout(t);
  watchDebounceTimers.clear();
}

function startWatchFolder(dirPath) {
  stopWatchFolder();
  if (!dirPath || !fs.existsSync(dirPath)) return;
  try {
    watchFolderHandle = fs.watch(dirPath, { persistent: false }, (_ev, filename) => {
      if (!filename || filename.startsWith('.') || filename.startsWith('~$')) return;
      if (/\.(part|tmp|crdownload|download)$/i.test(filename)) return;
      const fullPath = path.resolve(path.join(dirPath, filename));
      clearTimeout(watchDebounceTimers.get(fullPath));
      let prevSize = -1;
      let prevMtime = -1;
      let checks = 0;

      const scheduleCheck = () => {
        const timer = setTimeout(async () => {
          watchDebounceTimers.delete(fullPath);
          if (isQuitting || !server) return;
          if (server.saveDir && path.resolve(dirPath) === path.resolve(server.saveDir) && server.sharedByPath?.has(fullPath)) {
            return;
          }
          try {
            const st = await fs.promises.lstat(fullPath);
            if (!st.isFile() || st.isSymbolicLink()) return;
            if (prevSize === st.size && prevMtime === st.mtimeMs) {
              await server.addSharedPaths([fullPath], 'pc');
              return;
            }
            prevSize = st.size;
            prevMtime = st.mtimeMs;
            if (++checks < 10) {
              scheduleCheck();
            } else {
              await server.addSharedPaths([fullPath], 'pc');
            }
          } catch {}
        }, 450);
        watchDebounceTimers.set(fullPath, timer);
      };

      scheduleCheck();
    });
  } catch (err) {
    logger?.warn('WatchFolder', `Could not watch folder: ${err.message}`);
  }
}

function setWindowsContextMenu(enabled) {
  if (process.platform !== 'win32') return;
  const exe = process.execPath;
  const cmdArg = app.isPackaged ? `"${exe}" "%1"` : `"${exe}" "${app.getAppPath()}" "%1"`;
  const roots = [
    'HKCU\\Software\\Classes\\*\\shell\\BeamDrop',
    'HKCU\\Software\\Classes\\Directory\\shell\\BeamDrop'
  ];
  for (const key of roots) {
    if (enabled) {
      execFile('reg.exe', ['add', key, '/ve', '/d', 'Send with BeamDrop', '/f'], () => {});
      execFile('reg.exe', ['add', `${key}\\command`, '/ve', '/d', cmdArg, '/f'], () => {});
    } else {
      execFile('reg.exe', ['delete', key, '/f'], () => {});
    }
  }
}
let cachedQrUrl = '';
let cachedQrDataUrl = '';
const activeTransferIds = new Set();

function getAppIcon() {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  if (fs.existsSync(iconPath)) {
    return nativeImage.createFromPath(iconPath);
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32">
    <rect width="32" height="32" rx="7" fill="#090d14"/>
    <path d="M17 5L9 17h6l-1 10 9-12h-6l1-10z" fill="#38bdf8"/>
  </svg>`;
  return nativeImage.createFromDataURL(`data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`);
}

async function buildAppState() {
  const settings = settingsStore.get();
  const net = getNetworkInterfaces();
  const activeAddr =
    selectedAddress && net.interfaces.some((i) => i.address === selectedAddress)
      ? selectedAddress
      : net.recommended.address;
  selectedAddress = activeAddr;

  const proto = settings.useHttps ? 'https' : 'http';
  const slugPath = settings.customSlug ? `/${settings.customSlug}` : '';
  const url = `${proto}://${activeAddr}:${server.port}${slugPath}`;
  const mdnsUrl = settings.enableMdns ? `${proto}://beamdrop.local:${server.port}${slugPath}` : null;
  const qrUrl = `${url}/?q=${encodeURIComponent(server.qrSecret)}${settings.instantOpen ? '&instant=1' : ''}`;
  if (qrUrl !== cachedQrUrl) {
    cachedQrUrl = qrUrl;
    cachedQrDataUrl = await server.getQrDataUrl(qrUrl);
  }
  const lanReachable = await probeLanReachability(activeAddr, server.port, settings.useHttps);
  const wellbeing = await server.getWellbeingReport();
  const qrDataUrl = cachedQrDataUrl;

  return {
    url,
    localBaseUrl: `${proto}://127.0.0.1:${server.port}`,
    obsDockUrl: `http://127.0.0.1:${server.port}/dock`,
    localPreviewToken: server.localPreviewToken,
    mdnsUrl,
    qrUrl,
    qrDataUrl,
    pin: server.pin,
    port: server.port,
    useHttps: settings.useHttps,
    lanReachable,
    wellbeing: {
      ...wellbeing,
      lanReachable,
      mdnsEnabled: Boolean(settings.enableMdns),
      vpnDetected: net.vpnDetected
    },
    vpnDetected: net.vpnDetected,
    vpnNames: net.vpnNames,
    interfaces: net.interfaces,
    ffmpegAvailable: server.ffmpegAvailable,
    ffmpegHwEncoder: server.ffmpegHwEncoder,
    linuxFirewallCmd: getLinuxFirewallCommand(server.port),
    settings,
    platform: process.platform,
    portableMode: Boolean(portableDataDir),
    panicLocked,
    captureProtected: isCaptureProtected(),
    appVersion: app.getVersion(),
    requireApproval: server.requireApproval,
    roomMode: server.roomMode,
    readOnlyRoom: server.readOnlyRoom,
    disablePin: server.disablePin,
    oneTimeShare: server.oneTimeShare,
    peers: mdns?.getPeers() || [],
    saveDir: server.saveDir,
    interfaces: net.interfaces,
    selectedAddress: activeAddr,
    files: server.getPublicFileList(),
    sessions: server.getActiveSessions(),
    trustedDevices: server.getTrustedDevices(),
    clipboard: server.clipboard
  };
}

function sendToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

async function createWindow() {
  const wb = settingsStore.get().windowBounds || { width: 1240, height: 820 };
  mainWindow = new BrowserWindow({
    width: wb.width,
    height: wb.height,
    x: wb.x,
    y: wb.y,
    minWidth: 940,
    minHeight: 640,
    frame: false,
    icon: getAppIcon(),
    backgroundColor: '#0c0c0e',
    title: 'BeamDrop',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true
    }
  });

  let boundsTimer = null;
  const saveBounds = () => {
    clearTimeout(boundsTimer);
    boundsTimer = setTimeout(() => {
      if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isMaximized()) {
        settingsStore.update({ windowBounds: mainWindow.getBounds() }).catch(() => {});
      }
    }, 400);
  };
  mainWindow.on('resize', saveBounds);
  mainWindow.on('blur', () => {
    if (settingsStore?.get().autoMaskOnBlur) {
      sendToRenderer('event:window-blur', true);
    }
  });
  mainWindow.on('move', saveBounds);

  mainWindow.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith('file://')) e.preventDefault();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  mainWindow.on('close', (e) => {
    const minimize = settingsStore?.get().minimizeToTray !== false;
    if (!isQuitting && tray && minimize) {
      e.preventDefault();
      mainWindow.hide();
    }
  });

  await mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  syncCaptureProtection();
}

function createTray() {
  tray = new Tray(getAppIcon().resize({ width: 16, height: 16 }));
  tray.setToolTip('BeamDrop — Wireless File & Video Share');
  const menu = Menu.buildFromTemplate([
    { label: 'Open BeamDrop', click: () => mainWindow?.show() },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(menu);
  tray.on('click', () => {
    if (mainWindow) {
      if (mainWindow.isVisible()) mainWindow.focus();
      else mainWindow.show();
    }
  });
}

async function startServerFromSettings() {
  const settings = settingsStore.get();
  const net = getNetworkInterfaces();
  let tlsOptions = null;
  if (settings.useHttps) {
    const certDir = path.join(app.getPath('userData'), 'certs');
    tlsOptions = await getOrCreateLocalCert(certDir, net.interfaces.map((i) => i.address));
  }

  const trustedStorePath = path.join(app.getPath('userData'), 'trusted_devices.json');
  const port = process.env.BEAMDROP_PORT !== undefined ? Number(process.env.BEAMDROP_PORT) : settings.port;

  server = new BeamDropServer({
    port,
    saveDir: settings.saveDir,
    trustedStorePath,
    tlsOptions,
    logger,
    ffmpegRemux: settings.ffmpegRemux,
    requireApproval: settings.requireApproval,
    roomMode: settings.roomMode,
    collectMode: settings.collectMode,
    readOnlyRoom: settings.readOnlyRoom,
    disablePin: settings.disablePin,
    shareExpiryMinutes: settings.shareExpiryMinutes,
    watchDir: settings.watchDir,
    watchSyncMode: settings.watchSyncMode,
    oneTimeShare: settings.oneTimeShare,
    maxDownloads: settings.maxDownloads,
    duplicatePolicy: settings.duplicatePolicy,
    instantOpen: settings.instantOpen,
    lowMemoryMode: settings.lowMemoryMode,
    locale: settings.locale,
    transferSpeedLimit: settings.transferSpeedLimit,
    roomTitle: settings.roomTitle,
    customSlug: settings.customSlug,
    creatorLinks: settings.creatorLinks,
    captureProtected: isCaptureProtected()
  });

  server.on('files:changed', (files) => sendToRenderer('event:files', files));
  server.on('state:changed', async () => sendToRenderer('event:state', await buildAppState()));
  server.on('sessions:changed', (s) => sendToRenderer('event:sessions', s));
  server.on('clipboard:changed', (c) => sendToRenderer('event:clipboard', c));
  server.on('auth:challenge', (ch) => {
    if (mainWindow && !mainWindow.isVisible()) mainWindow.show();
    sendToRenderer('event:challenge', ch);
  });
  server.on('transfer:update', (t) => {
    if (t.status === 'active') {
      activeTransferIds.add(t.id);
      if (powerSaveId === null) {
        powerSaveId = powerSaveBlocker.start('prevent-app-suspension');
      }
    } else {
      activeTransferIds.delete(t.id);
      if (activeTransferIds.size === 0 && powerSaveId !== null) {
        powerSaveBlocker.stop(powerSaveId);
        powerSaveId = null;
      }
      if (t.status === 'completed' && t.direction === 'upload' && (t.totalSize || 0) >= 10 * 1024 * 1024) {
        if (settingsStore?.get().notifyOnComplete !== false && mainWindow && (!mainWindow.isVisible() || !mainWindow.isFocused()) && Notification.isSupported()) {
          new Notification({ title: 'BeamDrop Transfer Complete', body: `${t.filename} saved to PC.` }).show();
        }
      }
    }
    sendToRenderer('event:transfer', t);
  });

  await server.start();
  if (settings.enableMdns && !settings.airgapMode) {
    mdns.start({
      port: server.port,
      useHttps: settings.useHttps,
      deviceName: settings.deviceName || 'BeamDrop PC',
      onPeersChanged: (peers) => sendToRenderer('event:peers', peers)
    });
  } else {
    mdns.stop();
  }
}

function syncGlobalHotkey(enabled) {
  try {
    globalShortcut.unregister('CommandOrControl+Shift+B');
    if (!enabled) return;
    globalShortcut.register('CommandOrControl+Shift+B', async () => {
      if (!server) return;
      try {
        const img = clipboard.readImage();
        if (!img.isEmpty()) {
          const png = img.toPNG();
          const outName = `BeamDrop-Clip-${Date.now()}.png`;
          const outPath = resolveSafePath(server.saveDir, outName);
          await fs.promises.mkdir(server.saveDir, { recursive: true });
          await fs.promises.writeFile(outPath, png);
          await server.addSharedPaths([outPath], 'pc');
          if (Notification.isSupported()) {
            new Notification({ title: 'BeamDrop Quick Beam', body: `Shared screenshot ${outName}` }).show();
          }
          return;
        }
        const text = clipboard.readText().trim();
        if (text) {
          server.addClipboardEntry(text, 'PC Hotkey');
          if (Notification.isSupported()) {
            new Notification({ title: 'BeamDrop Quick Beam', body: 'Beamed clipboard text to connected devices' }).show();
          }
          return;
        }
        if (mainWindow) {
          if (!mainWindow.isVisible()) mainWindow.show();
          mainWindow.focus();
        }
      } catch (err) {
        logger?.warn('Hotkey', `Ctrl+Shift+B error: ${err.message}`);
      }
    });
  } catch {
    // ignore hotkey registration conflict on host OS
  }
}

function registerIpc() {
  ipcMain.handle('window:minimize', () => mainWindow?.minimize());
  ipcMain.handle('window:maximize', () => {
    if (!mainWindow) return false;
    if (mainWindow.isMaximized()) mainWindow.unmaximize();
    else mainWindow.maximize();
    return mainWindow.isMaximized();
  });
  ipcMain.handle('window:close', () => mainWindow?.close());

  ipcMain.handle('app:get-state', () => buildAppState());
  ipcMain.handle('app:get-wellbeing', async () => {
    const net = getNetworkInterfaces();
    const addr = selectedAddress || net.recommended.address;
    const settings = settingsStore.get();
    const lanReachable = await probeLanReachability(addr, server.port, settings.useHttps);
    const report = await server.getWellbeingReport();
    return {
      ...report,
      lanReachable,
      mdnsEnabled: Boolean(settings.enableMdns),
      vpnDetected: net.vpnDetected
    };
  });

  ipcMain.handle('app:select-interface', async (_e, addr) => {
    if (typeof addr === 'string' && addr.length <= 64) {
      selectedAddress = addr;
    }
    const state = await buildAppState();
    sendToRenderer('event:state', state);
    return state;
  });

  ipcMain.handle('app:regenerate-pin', async () => {
    server.regeneratePin();
    const state = await buildAppState();
    sendToRenderer('event:state', state);
    return state;
  });

  ipcMain.handle('app:set-approval', async (_e, enabled) => {
    server.setRequireApproval(enabled);
    await settingsStore.update({ requireApproval: Boolean(enabled) });
    const state = await buildAppState();
    sendToRenderer('event:state', state);
    return state;
  });

  ipcMain.handle('app:set-room-mode', async (_e, enabled) => {
    server.setRoomMode(enabled);
    await settingsStore.update({ roomMode: Boolean(enabled) });
    const state = await buildAppState();
    sendToRenderer('event:state', state);
    return state;
  });

  ipcMain.handle('app:set-read-only-room', async (_e, enabled) => {
    server.setReadOnlyRoom(enabled);
    await settingsStore.update({ readOnlyRoom: Boolean(enabled) });
    const state = await buildAppState();
    sendToRenderer('event:state', state);
    return state;
  });

  ipcMain.handle('app:set-disable-pin', async (_e, enabled) => {
    server.setDisablePin(enabled);
    await settingsStore.update({ disablePin: Boolean(enabled) });
    const state = await buildAppState();
    sendToRenderer('event:state', state);
    return state;
  });

  ipcMain.handle('app:set-one-time-share', async (_e, enabled) => {
    server.setOneTimeShare(enabled);
    await settingsStore.update({ oneTimeShare: Boolean(enabled) });
    const state = await buildAppState();
    sendToRenderer('event:state', state);
    return state;
  });

  ipcMain.handle('app:update-settings', async (_e, patch) => {
    const prev = settingsStore.get();
    const next = await settingsStore.update(patch);
    if (prev.launchAtLogin !== next.launchAtLogin && app.isPackaged) {
      app.setLoginItemSettings({ openAtLogin: next.launchAtLogin });
    }
    if (prev.saveDir !== next.saveDir) {
      await server.setSaveDir(next.saveDir);
    }
    if (prev.watchDir !== next.watchDir) {
      startWatchFolder(next.watchDir);
    }
    if (prev.contextMenu !== next.contextMenu) {
      setWindowsContextMenu(next.contextMenu);
    }
    server.ffmpegRemux = next.ffmpegRemux;
    server.duplicatePolicy = next.duplicatePolicy;
    server.instantOpen = next.instantOpen;
    server.lowMemoryMode = next.lowMemoryMode;
    server.locale = next.locale;
    server.transferSpeedLimit = next.transferSpeedLimit;
    server.roomTitle = next.roomTitle;
    server.customSlug = next.customSlug;
    server.creatorLinks = next.creatorLinks;
    server.collectMode = Boolean(next.collectMode);
    server.maxDownloads = next.maxDownloads;
    if (updater) updater.airgapMode = Boolean(next.airgapMode);
    server.setShareExpiryMinutes(next.shareExpiryMinutes);
    server.setWatchSync(next.watchDir, next.watchSyncMode);
    if (prev.globalHotkey !== next.globalHotkey) {
      syncGlobalHotkey(next.globalHotkey);
    }
    syncCaptureProtection();

    const needsRestart = prev.port !== next.port || prev.useHttps !== next.useHttps;
    if (needsRestart) {
      await server.stop();
      await startServerFromSettings();
    } else if (prev.enableMdns !== next.enableMdns || prev.airgapMode !== next.airgapMode || prev.deviceName !== next.deviceName) {
      if (next.enableMdns && !next.airgapMode) {
        mdns.start({
          port: server.port,
          useHttps: next.useHttps,
          deviceName: next.deviceName || 'BeamDrop PC',
          onPeersChanged: (peers) => sendToRenderer('event:peers', peers)
        });
      } else {
        mdns.stop();
      }
    }
    if (prev.locale !== next.locale || prev.roomTitle !== next.roomTitle || prev.customSlug !== next.customSlug || prev.collectMode !== next.collectMode || JSON.stringify(prev.creatorLinks) !== JSON.stringify(next.creatorLinks)) {
      server.broadcastState();
    }
    const state = await buildAppState();
    sendToRenderer('event:state', state);
    return state;
  });

  ipcMain.handle('app:reset-settings', async () => {
    const { DEFAULT_SETTINGS } = require('./settings');
    const next = await settingsStore.update({
      ...DEFAULT_SETTINGS,
      saveDir: settingsStore.get().saveDir
    });
    server.setRequireApproval(next.requireApproval);
    server.setRoomMode(next.roomMode);
    server.setOneTimeShare(next.oneTimeShare);
    server.ffmpegRemux = next.ffmpegRemux;
    server.duplicatePolicy = next.duplicatePolicy;
    server.instantOpen = next.instantOpen;
    server.lowMemoryMode = next.lowMemoryMode;
    server.locale = next.locale;
    server.transferSpeedLimit = next.transferSpeedLimit;
    server.roomTitle = next.roomTitle;
    server.customSlug = next.customSlug;
    server.creatorLinks = next.creatorLinks;
    server.collectMode = Boolean(next.collectMode);
    server.maxDownloads = next.maxDownloads;
    if (updater) updater.airgapMode = Boolean(next.airgapMode);
    syncGlobalHotkey(next.globalHotkey);
    syncCaptureProtection();
    stopWatchFolder();
    setWindowsContextMenu(false);
    const state = await buildAppState();
    sendToRenderer('event:state', state);
    return state;
  });

  ipcMain.handle('app:approve-challenge', (_e, { challengeId, allow, trust }) => {
    return server.approveChallenge(challengeId, allow, Boolean(trust));
  });

  ipcMain.handle('app:revoke-trusted', (_e, id) => server.revokeTrustedDevice(id));
  ipcMain.handle('app:clear-shared', () => {
    server.clearSharedItems();
    return true;
  });

  ipcMain.on('app:drag-out', (event, rawPath) => {
    if (typeof rawPath !== 'string' || !rawPath.trim() || !server) return;
    try {
      const target = path.resolve(rawPath);
      const inSaveDir = (() => {
        try {
          resolveSafePath(server.saveDir, path.relative(server.saveDir, target));
          return target !== path.resolve(server.saveDir);
        } catch {
          return false;
        }
      })();
      const isShared = server.sharedByPath?.has(target);
      if (!inSaveDir && !isShared) return;
      const st = fs.lstatSync(target);
      if (st.isSymbolicLink() || !st.isFile()) return;
      const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
      const icon = fs.existsSync(iconPath) ? nativeImage.createFromPath(iconPath).resize({ width: 32, height: 32 }) : nativeImage.createEmpty();
      event.sender.startDrag({ file: target, icon });
    } catch {
      // ignore invalid drag-out
    }
  });

  ipcMain.handle('app:pick-watch-dir', async () => {
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Choose Auto-Beam Watch Folder',
      properties: ['openDirectory']
    });
    if (res.canceled || res.filePaths.length === 0) return settingsStore.get().watchDir;
    const dir = res.filePaths[0];
    await settingsStore.update({ watchDir: dir });
    startWatchFolder(dir);
    sendToRenderer('event:state', await buildAppState());
    return dir;
  });

  ipcMain.handle('app:clear-watch-dir', async () => {
    await settingsStore.update({ watchDir: '' });
    stopWatchFolder();
    sendToRenderer('event:state', await buildAppState());
    return '';
  });

  ipcMain.handle('app:get-wifi-qr', async (_e, payload) => {
    const { ssid, password } = payload && typeof payload === 'object' ? payload : {};
    const qrText = buildWifiQrString(ssid, password);
    if (!qrText || !server) return { ok: false, dataUrl: '' };
    const dataUrl = await server.getQrDataUrl(qrText);
    return { ok: true, dataUrl };
  });

  ipcMain.handle('app:show-in-folder', (_e, filePath) => {
    if (typeof filePath !== 'string' || !filePath) return;
    const resolved = path.resolve(filePath);
    const saveBase = path.resolve(server.saveDir);
    const inSaveDir = resolved.startsWith(saveBase + path.sep);
    const isShared = Array.from(server.sharedItems.values()).some((i) => i.filePath === resolved);
    if (inSaveDir || isShared) {
      shell.showItemInFolder(resolved);
    }
  });

  ipcMain.handle('app:open-file', async (_e, filePath) => {
    if (typeof filePath !== 'string' || !filePath) return { ok: false };
    const resolved = path.resolve(filePath);
    const saveBase = path.resolve(server.saveDir);
    const inSaveDir = resolved.startsWith(saveBase + path.sep);
    const isShared = Array.from(server.sharedItems.values()).some((i) => i.filePath === resolved);
    if (!inSaveDir && !isShared) return { ok: false, error: 'Path not in shared/save scope' };
    try {
      const lst = fs.lstatSync(resolved);
      if (lst.isSymbolicLink() || !lst.isFile()) return { ok: false, error: 'Invalid file' };
      const err = await shell.openPath(resolved);
      return err ? { ok: false, error: err } : { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  });

  ipcMain.handle('app:paste-send-clipboard', () => {
    const text = clipboard.readText();
    if (!text || !text.trim()) return null;
    return server.addClipboardEntry(text, 'PC');
  });

  ipcMain.handle('app:revoke-sessions', () => {
    server.revokeAllSessions();
    return true;
  });

  ipcMain.handle('app:panic-lock', async () => {
    cachedQrUrl = '';
    panicLocked = true;
    server?.panicLock();
    syncCaptureProtection();
    const state = await buildAppState();
    sendToRenderer('event:state', state);
    return state;
  });

  ipcMain.handle('app:panic-unlock', async () => {
    panicLocked = false;
    syncCaptureProtection();
    const state = await buildAppState();
    sendToRenderer('event:state', state);
    return state;
  });

  ipcMain.handle('app:ack-update-banner', async () => {
    await settingsStore.update({ lastSeenVersion: app.getVersion() });
    const state = await buildAppState();
    sendToRenderer('event:state', state);
    return state;
  });

  ipcMain.handle('app:push-room', async (_e, payload) => {
    if (!server) return { ok: false };
    const { title, url, fileId } = payload && typeof payload === 'object' ? payload : {};
    return server.pushRoomBroadcast({ title, url, fileId });
  });

  ipcMain.handle('app:adb-turbo', async (_e, enable = true) => {
    const port = Number(server?.port || 5050);
    if (!Number.isInteger(port) || port <= 0) return { ok: false, error: 'Invalid port' };
    const args = enable ? ['reverse', `tcp:${port}`, `tcp:${port}`] : ['reverse', '--remove', `tcp:${port}`];
    return new Promise((resolve) => {
      execFile('adb', args, { windowsHide: true, timeout: 6000 }, (err, stdout, stderr) => {
        if (err) {
          const msg = err.code === 'ENOENT'
            ? 'adb not found on PATH (install Android Platform Tools)'
            : (stderr || err.message || 'No USB-debugging Android device found').trim();
          return resolve({ ok: false, error: msg });
        }
        resolve({ ok: true, active: Boolean(enable), port, message: (stdout || '').trim() || `USB Turbo active on port ${port}` });
      });
    });
  });

  ipcMain.handle('app:apply-preset', async (_e, presetId) => {
    const presets = {
      streamer: {
        hideIp: true,
        streamerMode: true,
        defaultShareLayout: 'grid',
        roomTitle: 'Stream Drops',
        customSlug: 'live',
        readOnlyRoom: false,
        roomMode: false
      },
      photographer: {
        hideIp: false,
        streamerMode: false,
        defaultShareLayout: 'grid',
        roomTitle: 'Studio Dailies',
        customSlug: 'dailies',
        readOnlyRoom: true,
        roomMode: true
      },
      speaker: {
        hideIp: false,
        streamerMode: false,
        defaultShareLayout: 'list',
        roomTitle: 'Session Files',
        customSlug: 'stage',
        readOnlyRoom: true,
        roomMode: true,
        collectMode: false
      },
      gamer: {
        hideIp: false,
        streamerMode: false,
        defaultShareLayout: 'list',
        roomTitle: 'Mod & Save Drop',
        customSlug: 'mods',
        readOnlyRoom: false,
        roomMode: true,
        collectMode: false
      },
      student: {
        hideIp: false,
        streamerMode: false,
        defaultShareLayout: 'list',
        roomTitle: 'Class Submissions',
        customSlug: 'class',
        readOnlyRoom: false,
        roomMode: true,
        collectMode: true
      },
      developer: {
        hideIp: false,
        streamerMode: false,
        defaultShareLayout: 'list',
        roomTitle: 'Build & APK Drop',
        customSlug: 'dev',
        readOnlyRoom: false,
        roomMode: true,
        collectMode: false
      }
    };
    const patch = presets[presetId];
    if (!patch) return null;
    const next = await settingsStore.update(patch);
    server.setRoomMode(next.roomMode);
    server.setReadOnlyRoom(next.readOnlyRoom);
    server.collectMode = Boolean(next.collectMode);
    server.roomTitle = next.roomTitle;
    server.customSlug = next.customSlug;
    syncCaptureProtection();
    server.broadcastState();
    const state = await buildAppState();
    sendToRenderer('event:state', state);
    return state;
  });

  ipcMain.handle('app:log-client-error', (_e, payload) => {
    const msg = payload && typeof payload === 'object' ? `${payload.message || 'Renderer error'} (${payload.source || 'ui'})` : String(payload || 'Renderer error');
    logger?.error('Renderer', msg);
    return true;
  });

  ipcMain.handle('app:get-logs', (_e, level = 'ALL') => {
    return logger ? logger.getLogs({ level }) : [];
  });

  ipcMain.handle('app:pick-obs-replays', async () => {
    const videosDir = app.getPath('videos');
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select OBS / Replay Buffer Folder',
      defaultPath: videosDir,
      properties: ['openDirectory']
    });
    if (res.canceled || res.filePaths.length === 0) return null;
    const dir = res.filePaths[0];
    await settingsStore.update({ watchDir: dir });
    startWatchFolder(dir);
    const state = await buildAppState();
    sendToRenderer('event:state', state);
    return dir;
  });

  ipcMain.handle('app:revoke-session', (_e, sessionId) => server.revokeSessionById(sessionId));

  ipcMain.handle('app:refresh-network', async () => {
    const state = await buildAppState();
    sendToRenderer('event:state', state);
    return state;
  });

  ipcMain.handle('app:fix-firewall', () => {
    if (process.platform !== 'win32') return false;
    const port = Number(server.port);
    if (!Number.isInteger(port) || port <= 0) return false;
    const cmd = `Start-Process netsh -Verb RunAs -ArgumentList 'advfirewall','firewall','add','rule','name=BeamDrop','dir=in','action=allow','protocol=TCP','localport=${port}'`;
    return new Promise((resolve) => {
      execFile('powershell.exe', ['-NoProfile', '-Command', cmd], (err) => {
        if (err) logger.warn('Firewall', `Firewall rule error: ${err.message}`);
        else logger.info('Firewall', `Requested allow rule for TCP ${port}`);
        resolve(!err);
      });
    });
  });

  ipcMain.handle('app:open-hotspot', () => {
    if (process.platform === 'win32') {
      return shell.openExternal('ms-settings:network-mobilehotspot');
    }
    return false;
  });

  ipcMain.handle('app:get-diagnostics', async () => {
    const net = getNetworkInterfaces();
    return logger.getDiagnosticsReport({
      version: app.getVersion(),
      port: server.port,
      useHttps: settingsStore.get().useHttps,
      interfaces: net.interfaces
    });
  });

  ipcMain.handle('picker:places', () => getQuickPlaces());
  ipcMain.handle('picker:list', async (_e, opts = {}) => {
    return await listDirectoryPaginated(opts.dir, opts);
  });
  ipcMain.handle('picker:mkdir', async (_e, { parentDir, name } = {}) => {
    return await createSubfolderSafe(parentDir, name);
  });
  ipcMain.handle('picker:set-save-dir', async (_e, dirPath) => {
    if (!dirPath || typeof dirPath !== 'string') return server.saveDir;
    const resolved = path.resolve(dirPath);
    await settingsStore.update({ saveDir: resolved });
    await server.setSaveDir(resolved);
    sendToRenderer('event:state', await buildAppState());
    return server.saveDir;
  });
  ipcMain.handle('picker:set-watch-dir', async (_e, dirPath) => {
    if (!dirPath || typeof dirPath !== 'string') return settingsStore.get().watchDir;
    const resolved = path.resolve(dirPath);
    await settingsStore.update({ watchDir: resolved });
    startWatchFolder(resolved);
    sendToRenderer('event:state', await buildAppState());
    return resolved;
  });
  ipcMain.handle('native:export-mhl', async (_e, filePath) => {
    const res = await hashFileFast(filePath);
    const entry = { file: path.basename(filePath), size: res.size, sha256: res.sha256, xxhash64: res.xxhash64 };
    return {
      ok: true,
      engine: res.engine,
      mhl: generateMhlXml([entry]),
      csv: generateProofCsv([entry])
    };
  });

  ipcMain.handle('app:pick-files', async () => {
    const res = await dialog.showOpenDialog(mainWindow, { properties: ['openFile', 'multiSelections'] });
    if (!res.canceled && res.filePaths.length > 0) await server.addSharedPaths(res.filePaths, 'pc');
    return server.getPublicFileList();
  });

  ipcMain.handle('app:pick-folder', async () => {
    const res = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory', 'multiSelections'] });
    if (!res.canceled && res.filePaths.length > 0) await server.addSharedPaths(res.filePaths, 'pc');
    return server.getPublicFileList();
  });

  ipcMain.handle('app:pick-save-dir', async () => {
    const res = await dialog.showOpenDialog(mainWindow, { properties: ['openDirectory', 'createDirectory'] });
    if (!res.canceled && res.filePaths[0]) {
      await settingsStore.update({ saveDir: res.filePaths[0] });
      await server.setSaveDir(res.filePaths[0]);
      const state = await buildAppState();
      sendToRenderer('event:state', state);
    }
    return server.saveDir;
  });

  ipcMain.handle('app:open-save-dir', () => shell.openPath(server.saveDir));
  ipcMain.handle('app:add-paths', async (_e, paths) => {
    if (Array.isArray(paths)) {
      const safePaths = paths.filter((p) => typeof p === 'string' && p.length > 0).slice(0, 500);
      await server.addSharedPaths(safePaths, 'pc');
    }
    return server.getPublicFileList();
  });
  ipcMain.handle('app:remove-shared', (_e, id) => server.removeSharedItem(id));
  ipcMain.handle('app:send-clipboard', (_e, payload) => {
    const sender = settingsStore?.get().deviceName || 'PC';
    const text = typeof payload === 'string' ? payload : payload?.text;
    const burn = typeof payload === 'object' && payload ? Number(payload.burnAfterSec) || 0 : 0;
    return server.addClipboardEntry(text, sender, burn);
  });

  ipcMain.handle('app:paste-image', async () => {
    if (!server) return { ok: false, reason: 'no-server' };
    const img = clipboard.readImage();
    if (!img || img.isEmpty()) return { ok: false, reason: 'empty' };
    const pngBuf = img.toPNG();
    const { fullPath } = await server.resolveUniqueDestination(`clipboard-${Date.now()}.png`);
    try {
      await fs.promises.writeFile(fullPath, pngBuf);
    } finally {
      server.reservedPaths.delete(fullPath);
    }
    const added = await server.addSharedPaths([fullPath], 'pc');
    return { ok: added.length > 0, count: added.length };
  });

  ipcMain.handle('app:open-peer', (_e, peerUrl) => {
    if (typeof peerUrl !== 'string' || !/^https?:\/\//i.test(peerUrl)) return false;
    const known = (mdns?.getPeers() || []).some((p) => {
      const expected = `${p.https ? 'https' : 'http'}://${p.address}:${p.port}`;
      return expected === peerUrl;
    });
    if (!known) return false;
    return shell.openExternal(peerUrl);
  });

  // Auto-Updater IPC
  ipcMain.handle('updater:check', () => {
    if (settingsStore?.get().airgapMode) {
      throw new Error('Blocked: Offline Airgap Mode is enabled');
    }
    return updater.checkForUpdates();
  });
  ipcMain.handle('updater:download', (_e, targetVersion = '') => {
    if (settingsStore?.get().airgapMode) {
      throw new Error('Blocked: Offline Airgap Mode is enabled');
    }
    return updater.downloadUpdate(targetVersion);
  });
  ipcMain.handle('app:open-guide', async () => {
    const localGuide = path.join(__dirname, '..', 'docs', 'index.html');
    if (fs.existsSync(localGuide)) {
      await shell.openPath(localGuide);
      return true;
    }
    return shell.openExternal('https://p4inz-code.github.io/beamdrop/');
  });
  ipcMain.handle('updater:cancel', () => {
    updater.cancelDownload();
    return true;
  });
  ipcMain.handle('updater:open-release', () => {
    const url = updater?.latestRelease?.htmlUrl || 'https://github.com/p4inz-code/beamdrop/releases/latest';
    return shell.openExternal(url);
  });
  async function launchDownloadedUpdate() {
    const check = validateDownloadedInstaller(updater?.downloadedPath, updater?.downloadDir);
    if (!check.ok) {
      logger?.error('Updater', `Update launch rejected: ${check.error}`);
      return { ok: false, error: check.error };
    }
    try {
      if (process.platform === 'win32' && check.ext === '.exe') {
        const child = spawn(
          check.filePath,
          ['--relaunch', `--wait-pid=${process.pid}`],
          { detached: true, stdio: 'ignore', shell: false }
        );
        child.unref();
      } else {
        const openErr = await shell.openPath(check.filePath);
        if (openErr) {
          logger?.error('Updater', `shell.openPath failed: ${openErr}`);
          return { ok: false, error: openErr };
        }
      }
      return { ok: true };
    } catch (err) {
      logger?.error('Updater', `Update launch failed: ${err?.message || err}`);
      return { ok: false, error: err?.message || 'Failed to launch installer' };
    }
  }

  ipcMain.handle('updater:install-now', async () => {
    const res = await launchDownloadedUpdate();
    if (!res.ok) return false;
    isQuitting = true;
    app.quit();
    return true;
  });
  ipcMain.handle('updater:install-on-quit', () => {
    if (!updater.downloadedPath) return false;
    updater.pendingInstallOnQuit = true;
    return true;
  });
}

process.on('uncaughtException', (err) => {
  logger?.error('Main', `Uncaught exception: ${err.message}`);
  console.error('[BeamDrop Main Error]', err);
});
process.on('unhandledRejection', (err) => {
  logger?.error('Main', `Unhandled rejection: ${err}`);
  console.error('[BeamDrop Unhandled Rejection]', err);
});

app.on('web-contents-created', (_e, contents) => {
  contents.on('will-attach-webview', (ev) => ev.preventDefault());
});

function extractCliFilePaths(argv = []) {
  const results = [];
  const appPath = path.resolve(app.getAppPath());
  for (const raw of argv.slice(1)) {
    if (!raw || raw.startsWith('-') || raw === '.') continue;
    const resolved = path.resolve(raw);
    if (resolved === appPath || resolved === path.resolve(process.execPath)) continue;
    if (fs.existsSync(resolved)) results.push(resolved);
  }
  return results;
}

const isInstallerMode = process.argv.includes('--installer-mode');
if (isInstallerMode) {
  // Prevent Windows D3D11/ANGLE GPU black screens when launching from transient NSIS temp directories
  app.disableHardwareAcceleration();
}
const gotSingleInstanceLock =
  (process.env.BEAMDROP_PORT !== undefined || isInstallerMode) ? true : app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', async (_event, argv) => {
    const cliPaths = extractCliFilePaths(argv);
    if (cliPaths.length > 0 && server) {
      await server.addSharedPaths(cliPaths, 'pc').catch(() => {});
    }
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });
}

async function runInstallerWindow() {
  const win = new BrowserWindow({
    width: 780,
    height: 528,
    show: false,
    resizable: false,
    frame: false,
    backgroundColor: '#101012',
    icon: path.join(__dirname, '..', 'build', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'installer', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });
  let shown = false;
  const revealInstaller = () => {
    if (!shown && !win.isDestroyed()) {
      shown = true;
      win.show();
      win.focus();
    }
  };
  win.once('ready-to-show', revealInstaller);
  setTimeout(revealInstaller, 1200).unref();
  win.webContents.on('did-fail-load', () => {
    setTimeout(() => {
      if (!win.isDestroyed()) win.loadFile(path.join(__dirname, 'installer', 'index.html')).catch(() => {});
    }, 250);
  });
  win.webContents.on('render-process-gone', () => {
    setTimeout(() => {
      if (!win.isDestroyed()) win.loadFile(path.join(__dirname, 'installer', 'index.html')).catch(() => {});
    }, 250);
  });

  const localAppData = process.env.LOCALAPPDATA || path.join(app.getPath('home'), 'AppData', 'Local');
  const defaultInstallDir = process.env.BEAMDROP_INSTALL_DIR || path.join(localAppData, 'Programs', 'BeamDrop');
  const sourceDir = process.env.BEAMDROP_INSTALL_SOURCE || (app.isPackaged ? path.dirname(process.execPath) : path.join(__dirname, '..', 'dist', 'win-unpacked'));
  const skipRegistry = process.env.BEAMDROP_INSTALL_SANDBOX === '1';
  const cliFlags = parseInstallerFlags(process.argv);

  const createShortcutsForDir = async (destDir, { installBeamDrop = true, installBeamStream = false } = {}) => {
    const target = path.join(destDir, 'BeamDrop.exe');
    const startDir = path.join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs');
    fs.mkdirSync(startDir, { recursive: true });
    if (installBeamDrop) {
      const lnkOpts = { target, workingDirectory: destDir, description: 'BeamDrop — Local Wi-Fi & USB Transfer' };
      shell.writeShortcutLink(path.join(app.getPath('desktop'), 'BeamDrop.lnk'), 'create', lnkOpts);
      shell.writeShortcutLink(path.join(startDir, 'BeamDrop.lnk'), 'create', lnkOpts);
    }
    if (installBeamStream) {
      const streamIco = path.join(destDir, 'resources', 'beamstream-icon.ico');
      const streamOpts = {
        target,
        args: '--beamstream',
        workingDirectory: destDir,
        description: 'BeamStream — Live Local Game, Emulator & Screen Streaming',
        ...(fs.existsSync(streamIco) ? { icon: streamIco, iconIndex: 0 } : {})
      };
      shell.writeShortcutLink(path.join(app.getPath('desktop'), 'BeamStream.lnk'), 'create', streamOpts);
      shell.writeShortcutLink(path.join(startDir, 'BeamStream.lnk'), 'create', streamOpts);
    }
    if (installBeamDrop && installBeamStream) {
      const launcherOpts = {
        target,
        args: '--launcher',
        workingDirectory: destDir,
        description: 'Beam Launcher — Unified P4inz Studio Hub'
      };
      shell.writeShortcutLink(path.join(app.getPath('desktop'), 'Beam Launcher.lnk'), 'create', launcherOpts);
      shell.writeShortcutLink(path.join(startDir, 'Beam Launcher.lnk'), 'create', launcherOpts);
    }
  };

  ipcMain.handle('installer:get-defaults', async () => ({
    defaultInstallDir,
    appVersion: app.getVersion(),
    existingInstall: await detectExistingInstall(defaultInstallDir, { skipRegistry })
  }));
  ipcMain.handle('installer:browse-dir', async (_e, currentDir) => {
    const res = await dialog.showOpenDialog(win, {
      title: 'Choose BeamDrop Install Folder',
      defaultPath: currentDir || defaultInstallDir,
      properties: ['openDirectory', 'createDirectory']
    });
    return res.canceled || res.filePaths.length === 0 ? '' : res.filePaths[0];
  });
  ipcMain.handle('installer:start', async (_e, opts = {}) => {
    try {
      if (cliFlags.waitPid > 0) await waitForPidExit(cliFlags.waitPid, 10000);
      const targetDir = String(opts.installDir || defaultInstallDir).trim() || defaultInstallDir;
      return await installBeamDrop(
        {
          sourceDir,
          installDir: targetDir,
          contextMenu: Boolean(opts.contextMenu),
          shortcuts: Boolean(opts.shortcuts),
          autostart: Boolean(opts.autostart),
          firewall: Boolean(opts.firewall),
          skipRegistry
        },
        {
          onProgress: (p) => {
            if (!win.isDestroyed()) win.webContents.send('installer:progress', p);
          },
          createShortcuts: createShortcutsForDir
        }
      );
    } catch (err) {
      return { ok: false, error: err?.message || 'Installation failed' };
    }
  });
  ipcMain.handle('installer:finish', (_e, { installDir, launchNow, launchBeamDrop, launchBeamStream } = {}) => {
    if ((launchNow || cliFlags.relaunch) && installDir && !skipRegistry) {
      const exe = path.join(installDir, 'BeamDrop.exe');
      if (fs.existsSync(exe)) {
        const wantDrop = launchBeamDrop !== undefined ? Boolean(launchBeamDrop) : true;
        const wantStream = Boolean(launchBeamStream);
        if (wantDrop) {
          spawn(exe, [], { detached: true, stdio: 'ignore' }).unref();
        }
        if (wantStream) {
          spawn(exe, ['--beamstream'], { detached: true, stdio: 'ignore' }).unref();
        }
      }
    }
    app.quit();
  });
  ipcMain.handle('installer:cancel', () => app.quit());
  ipcMain.handle('installer:minimize', () => win.minimize());

  await win.loadFile(path.join(__dirname, 'installer', 'index.html'));

  if (cliFlags.autoUpdate) {
    if (cliFlags.waitPid > 0) await waitForPidExit(cliFlags.waitPid, 10000);
    const existing = await detectExistingInstall(defaultInstallDir, { skipRegistry });
    const targetDir = existing.installDir || defaultInstallDir;
    try {
      const res = await installBeamDrop(
        {
          sourceDir,
          installDir: targetDir,
          contextMenu: true,
          shortcuts: true,
          autostart: false,
          firewall: true,
          skipRegistry
        },
        {
          onProgress: (p) => {
            if (!win.isDestroyed()) win.webContents.send('installer:progress', p);
          },
          createShortcuts: createShortcutsForDir
        }
      );
      if (res?.ok) {
        if (cliFlags.relaunch && !skipRegistry) {
          const exe = path.join(targetDir, 'BeamDrop.exe');
          if (fs.existsSync(exe)) {
            spawn(exe, [], { detached: true, stdio: 'ignore' }).unref();
          }
        }
        app.quit();
      }
    } catch (err) {
      logger?.error('Installer', `Auto-update failed: ${err?.message || err}`);
    }
  }
}

app.on('certificate-error', (event, _webContents, url, _error, _certificate, callback) => {
  if (/^https:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//i.test(String(url || ''))) {
    event.preventDefault();
    callback(true);
    return;
  }
  callback(false);
});

app.whenReady().then(async () => {
  if (!gotSingleInstanceLock) return;
  if (isInstallerMode) {
    await runInstallerWindow();
    return;
  }
  const userData = app.getPath('userData');
  logger = new DiagnosticsLogger(path.join(userData, 'logs'));
  await logger.init();

  settingsStore = new SettingsStore(path.join(userData, 'settings.json'));
  await settingsStore.load();
  mdns = new MdnsAdvertiser();
  updater = new AppUpdater({
    repo: 'p4inz-code/beamdrop',
    currentVersion: app.getVersion(),
    downloadDir: path.join(app.getPath('temp'), 'BeamDropUpdates'),
    airgapMode: settingsStore.get().airgapMode
  });
  updater.on('status', (st) => sendToRenderer('event:updater-status', st));
  updater.on('progress', (pr) => sendToRenderer('event:updater-progress', pr));

  await startServerFromSettings();
  startWatchFolder(settingsStore.get().watchDir);
  const initialPaths = extractCliFilePaths(process.argv);
  if (initialPaths.length > 0) {
    await server.addSharedPaths(initialPaths, 'pc').catch(() => {});
  }
  registerIpc();
  syncGlobalHotkey(settingsStore.get().globalHotkey);
  createTray();
  await createWindow();

  if (settingsStore.get().checkUpdatesOnStartup && !settingsStore.get().airgapMode) {
    setTimeout(() => {
      updater.checkForUpdates().catch(() => {});
    }, 3500);
  }

  // 5-second shared-file & adapter sync (only pushes IPC when state actually changes)
  lastAdapterSig = getNetworkInterfaces().interfaces.map((i) => `${i.name}:${i.address}`).join('|');
  adapterWatchTimer = setInterval(async () => {
    probeTick += 1;
    const pruned = await server.pruneMissingSharedItems();
    const sig = getNetworkInterfaces().interfaces.map((i) => `${i.name}:${i.address}`).join('|');
    const adapterChanged = sig !== lastAdapterSig;
    if (adapterChanged) {
      lastAdapterSig = sig;
      logger.info('Network', 'Adapter configuration changed');
    }
    if (adapterChanged || probeTick % 6 === 0) {
      const addr = selectedAddress || getNetworkInterfaces().recommended.address;
      const reachable = await probeLanReachability(addr, server.port, settingsStore.get().useHttps);
      const reachChanged = reachable !== lastReachable;
      lastReachable = reachable;
      if (adapterChanged || reachChanged || pruned) {
        sendToRenderer('event:state', await buildAppState());
      }
    }
  }, 5000);
  adapterWatchTimer.unref();
});

app.on('before-quit', async () => {
  isQuitting = true;
  try { globalShortcut.unregisterAll(); } catch {}
  stopWatchFolder();
  if (adapterWatchTimer) clearInterval(adapterWatchTimer);
  mdns?.stop();
  if (settingsStore?.get().clearOnQuit && server) {
    server.clearSharedItems();
  }
  if (server) await server.stop();
  if (updater?.pendingInstallOnQuit && updater.downloadedPath) {
    const check = validateDownloadedInstaller(updater.downloadedPath, updater.downloadDir);
    if (check.ok) {
      if (process.platform === 'win32' && check.ext === '.exe') {
        try {
          spawn(check.filePath, ['--relaunch', `--wait-pid=${process.pid}`], {
            detached: true,
            stdio: 'ignore',
            shell: false
          }).unref();
        } catch (err) {
          logger?.error('Updater', `Install-on-quit failed: ${err?.message || err}`);
        }
      } else {
        await shell.openPath(check.filePath).catch(() => {});
      }
    }
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin' && isQuitting) {
    app.quit();
  }
});
