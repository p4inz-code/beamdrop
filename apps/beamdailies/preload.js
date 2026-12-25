const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('beamdailies', {
  getState: () => ipcRenderer.invoke('beamdailies:get-state'),
  pickerPlaces: () => ipcRenderer.invoke('beam:picker-places'),
  pickerList: (opts) => ipcRenderer.invoke('beam:picker-list', opts),
  addVideos: (payload) => ipcRenderer.invoke('beamdailies:add-videos', payload),
  pickVideo: (mode) => ipcRenderer.invoke('beamdailies:pick-video', mode),
  setIdleAware: (enabled) => ipcRenderer.invoke('beamdailies:set-idle-aware', enabled),
  togglePause: () => ipcRenderer.invoke('beamdailies:toggle-pause'),
  addNote: (payload) => ipcRenderer.invoke('beamdailies:add-note', payload),
  exportNotes: (clipId) => ipcRenderer.invoke('beamdailies:export-notes', clipId),
  minimize: () => ipcRenderer.send('win:minimize'),
  maximize: () => ipcRenderer.send('win:maximize'),
  close: () => ipcRenderer.send('win:close')
});
