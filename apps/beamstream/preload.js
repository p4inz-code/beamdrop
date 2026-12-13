// BeamStream — Copyright (C) 2026 Atharva Patil (p4inz-code) | https://github.com/p4inz-code/beamdrop
// Licensed under GNU GPL-3.0-or-later. See LICENSE and NOTICE for details.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('beamstream', {
  getState: () => ipcRenderer.invoke('stream:get-state'),
  getSources: () => ipcRenderer.invoke('stream:get-sources'),
  openLocalGame: (url) => ipcRenderer.invoke('stream:open-local-game', url),
  minimize: () => ipcRenderer.send('win:minimize'),
  maximize: () => ipcRenderer.send('win:maximize'),
  close: () => ipcRenderer.send('win:close')
});
