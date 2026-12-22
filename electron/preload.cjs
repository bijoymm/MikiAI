/**
 * MIKI AI Command Center — Electron Preload Bridge (Hardened)
 * -----------------------------------------------------------
 * Exposes a minimal, strictly typed IPC surface via contextBridge.
 * Node integration stays disabled in the renderer.
 */
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('mikiDesktop', {
  isElectron: true,
  platform: process.platform,
  getTelemetry: () => ipcRenderer.invoke('miki:get-telemetry'),
  openAllowedApp: (appKey) => ipcRenderer.invoke('miki:open-app', appKey),
  runAllowedCommand: (command) => ipcRenderer.invoke('miki:run-allowed-command', command),
  captureScreenBase64: () => ipcRenderer.invoke('miki:capture-screen'),
  guiAction: (payload) => ipcRenderer.invoke('miki:gui-action', payload),
  listUserFiles: (folder, query) => ipcRenderer.invoke('miki:list-files', folder, query),
  readUserTextFile: (folder, filename) => ipcRenderer.invoke('miki:read-file', folder, filename),
  writeUserTextFile: (folder, filename, content) =>
    ipcRenderer.invoke('miki:write-file', folder, filename, content),
  findDuplicateFiles: (folder) => ipcRenderer.invoke('miki:find-duplicates', folder),
});
