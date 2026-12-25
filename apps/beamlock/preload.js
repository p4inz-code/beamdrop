const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('beamlock', {
  getState: () => ipcRenderer.invoke('beamlock:get-state'),
  pickerPlaces: () => ipcRenderer.invoke('beam:picker-places'),
  pickerList: (opts) => ipcRenderer.invoke('beam:picker-list', opts),
  setWorkspace: (dir) => ipcRenderer.invoke('beamlock:set-workspace', dir),
  pickWorkspace: () => ipcRenderer.invoke('beamlock:pick-workspace'),
  scan: () => ipcRenderer.invoke('beamlock:scan'),
  lock: (payload) => ipcRenderer.invoke('beamlock:lock', payload),
  unlock: (payload) => ipcRenderer.invoke('beamlock:unlock', payload),
  checkin: (payload) => ipcRenderer.invoke('beamlock:checkin', payload),
  exportManifest: (format) => ipcRenderer.invoke('beamlock:export', format),
  toggleWatch: (enable) => ipcRenderer.invoke('beamlock:toggle-watch', enable),
  createChangelist: (name) => ipcRenderer.invoke('beamlock:create-changelist', name),
  minimize: () => ipcRenderer.send('win:minimize'),
  maximize: () => ipcRenderer.send('win:maximize'),
  close: () => ipcRenderer.send('win:close')
});
