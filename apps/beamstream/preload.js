// BeamStream — Copyright (C) 2026 Atharva Patil (p4inz-code) | https://github.com/p4inz-code/beamdrop
// Licensed under GNU GPL-3.0-or-later. See LICENSE and NOTICE for details.

const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('beamstream', {
  getState: () => ipcRenderer.invoke('stream:get-state'),
  getSources: () => ipcRenderer.invoke('stream:get-sources'),
  openLocalGame: (url) => ipcRenderer.invoke('stream:open-local-game', url),
  openCoopArena: () => ipcRenderer.invoke('stream:open-coop-arena'),
  setCaptureShield: (enabled) => ipcRenderer.invoke('stream:set-capture-shield', enabled),
  logError: (msg) => ipcRenderer.invoke('stream:log-error', msg),
  recStart: () => ipcRenderer.invoke('stream:rec-start'),
  recChunk: (buf) => ipcRenderer.invoke('stream:rec-chunk', buf),
  recStop: () => ipcRenderer.invoke('stream:rec-stop'),
  saveReplay: (segments) => ipcRenderer.invoke('stream:save-replay', segments),
  revealFile: (filePath) => ipcRenderer.invoke('stream:reveal-file', filePath),
  beamFile: (filePath) => ipcRenderer.invoke('stream:beam-file', filePath),
  minimize: () => ipcRenderer.send('win:minimize'),
  maximize: () => ipcRenderer.send('win:maximize'),
  close: () => ipcRenderer.send('win:close')
});
