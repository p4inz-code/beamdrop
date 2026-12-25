const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('beamkvm', {
  getState: () => ipcRenderer.invoke('beamkvm:get-state'),
  pickerPlaces: () => ipcRenderer.invoke('beam:picker-places'),
  pickerList: (opts) => ipcRenderer.invoke('beam:picker-list', opts),
  queuePaths: (paths) => ipcRenderer.invoke('beamkvm:queue-paths', paths),
  addPeer: (payload) => ipcRenderer.invoke('beamkvm:add-peer', payload),
  setEdge: (peerId, edge) => ipcRenderer.invoke('beamkvm:set-edge', { peerId, edge }),
  pushClipboard: (text) => ipcRenderer.invoke('beamkvm:push-clipboard', text),
  queueFiles: () => ipcRenderer.invoke('beamkvm:queue-files'),
  setHid: (enabled) => ipcRenderer.invoke('beamkvm:set-hid', enabled),
  setAudio: (enabled) => ipcRenderer.invoke('beamkvm:set-audio', enabled),
  minimize: () => ipcRenderer.send('win:minimize'),
  maximize: () => ipcRenderer.send('win:maximize'),
  close: () => ipcRenderer.send('win:close')
});
