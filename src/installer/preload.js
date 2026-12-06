// BeamDrop — Custom Installer Preload
// Licensed under GNU GPL-3.0-or-later.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('installerApi', {
  getDefaults: () => ipcRenderer.invoke('installer:get-defaults'),
  browseDir: (currentDir) => ipcRenderer.invoke('installer:browse-dir', currentDir),
  startInstall: (opts) => ipcRenderer.invoke('installer:start', opts),
  finish: (opts) => ipcRenderer.invoke('installer:finish', opts),
  cancel: () => ipcRenderer.invoke('installer:cancel'),
  minimize: () => ipcRenderer.invoke('installer:minimize'),
  onProgress: (cb) => {
    const handler = (_e, data) => cb(data);
    ipcRenderer.on('installer:progress', handler);
    return () => ipcRenderer.removeListener('installer:progress', handler);
  }
});
