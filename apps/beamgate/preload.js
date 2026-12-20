const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('beamgate', {
  getSnapshot: () => ipcRenderer.invoke('beamgate:get-snapshot'),
  probeNas: (payload) => ipcRenderer.invoke('beamgate:probe-nas', payload),
  updatePolicy: (patch) => ipcRenderer.invoke('beamgate:update-policy', patch),
  genWireGuard: (opts) => ipcRenderer.invoke('beamgate:gen-wg', opts),
  minimize: () => ipcRenderer.send('win:minimize'),
  maximize: () => ipcRenderer.send('win:maximize'),
  close: () => ipcRenderer.send('win:close')
});
