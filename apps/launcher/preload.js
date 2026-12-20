const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('beamlauncher', {
  getInfo: () => ipcRenderer.invoke('launcher:get-info'),
  getNetwork: () => ipcRenderer.invoke('launcher:get-network'),
  getLogs: () => ipcRenderer.invoke('launcher:get-logs'),
  runDoctor: () => ipcRenderer.invoke('launcher:run-doctor'),
  toggleMcp: (enable) => ipcRenderer.invoke('launcher:toggle-mcp', enable),
  launchApp: (target) => ipcRenderer.invoke('launcher:launch-app', target),
  exportProfile: () => ipcRenderer.invoke('launcher:export-profile'),
  importProfile: (jsonStr) => ipcRenderer.invoke('launcher:import-profile', jsonStr),
  minimize: () => ipcRenderer.send('win:minimize'),
  maximize: () => ipcRenderer.send('win:maximize'),
  close: () => ipcRenderer.send('win:close')
});
