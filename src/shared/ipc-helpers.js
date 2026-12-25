// Shared Electron IPC helpers for frameless window controls & custom P4inz file picker
const { getQuickPlaces, listDirectoryPaginated } = require('./file-picker/picker-backend');

/**
 * Registers minimize, maximize/unmaximize, and close IPC listeners for a BrowserWindow.
 * @param {Electron.IpcMain} ipcMain
 * @param {() => Electron.BrowserWindow | null} getWindow
 */
function registerWindowControls(ipcMain, getWindow) {
  ipcMain.on('win:minimize', () => {
    const win = getWindow();
    if (win) win.minimize();
  });
  ipcMain.on('win:maximize', () => {
    const win = getWindow();
    if (!win) return;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
  });
  ipcMain.on('win:close', () => {
    const win = getWindow();
    if (win) win.close();
  });
}

/**
 * Registers custom P4inz studio file browser IPC handlers (`beam:picker-places`, `beam:picker-list`).
 * @param {Electron.IpcMain} ipcMain
 */
function registerPickerHandlers(ipcMain) {
  ipcMain.handle('beam:picker-places', () => getQuickPlaces());
  ipcMain.handle('beam:picker-list', async (_e, opts) => {
    try {
      return { ok: true, ...(await listDirectoryPaginated(opts?.dir, opts)) };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  });
}

module.exports = { registerWindowControls, registerPickerHandlers };
