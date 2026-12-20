const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('beamlock', {
  getState: () => ipcRenderer.invoke('beamlock:get-state'),
  pickWorkspace: () => ipcRenderer.invoke('beamlock:pick-workspace'),
  scan: () => ipcRenderer.invoke('beamlock:scan'),
  lock: (payload) => ipcRenderer.invoke('beamlock:lock', payload),
  unlock: (payload) => ipcRenderer.invoke('beamlock:unlock', payload),
  checkin: (payload) => ipcRenderer.invoke('beamlock:checkin', payload),
  exportManifest: (format) => ipcRenderer.invoke('beamlock:export', format),
  minimize: () => ipcRenderer.send('win:minimize'),
  maximize: () => ipcRenderer.send('win:maximize'),
  close: () => ipcRenderer.send('win:close')
});
