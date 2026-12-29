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
  openFolder: (folderPath) => ipcRenderer.invoke('miki:open-folder', folderPath),
  controlWindow: (payload) => ipcRenderer.invoke('miki:control-window', payload),
  browserControl: (payload) => ipcRenderer.invoke('miki:browser-control', payload),
  openExternal: (url) => ipcRenderer.invoke('miki:open-external', url),
  runAllowedCommand: (command) => ipcRenderer.invoke('miki:run-allowed-command', command),
  captureScreenBase64: () => ipcRenderer.invoke('miki:capture-screen'),
  guiAction: (payload) => ipcRenderer.invoke('miki:gui-action', payload),
  pcControl: (action) => ipcRenderer.invoke('miki:pc-control', action),
  organizeFolder: (folder) => ipcRenderer.invoke('miki:organize-folder', folder),
  liveSearch: (query) => ipcRenderer.invoke('miki:live-search', query),
  liveRead: (url) => ipcRenderer.invoke('miki:live-read', url),
  generateAgentText: (prompt, options) => ipcRenderer.invoke('miki:agent-generate', prompt, options),
  getAgentSettings: () => ipcRenderer.invoke('miki:agent-settings'),
  saveAgentSettings: (settings) => ipcRenderer.invoke('miki:agent-save-settings', settings),
  listMcp: (options) => ipcRenderer.invoke('miki:mcp-list', options),
  saveMcpConfig: (servers) => ipcRenderer.invoke('miki:mcp-save-config', servers),
  listMcpExecutions: () => ipcRenderer.invoke('miki:mcp-executions'),
  cancelMcpExecution: (id) => ipcRenderer.invoke('miki:mcp-cancel', id),
  reconnectMcp: (id) => ipcRenderer.invoke('miki:mcp-reconnect', id),
  getAutomationEngines: () => ipcRenderer.invoke('miki:automation-engines'),
  startAutomationEngine: (id) => ipcRenderer.invoke('miki:automation-start', id),
  getRedisStatus: () => ipcRenderer.invoke('miki:redis-status'),
  configureRedis: (url) => ipcRenderer.invoke('miki:redis-configure', url),
  listRedisJobs: (userId) => ipcRenderer.invoke('miki:redis-jobs', userId),
  queueRedisJob: (userId, serverId, tool, args) => ipcRenderer.invoke('miki:redis-queue', userId, serverId, tool, args),
  runRedisJob: (userId, id) => ipcRenderer.invoke('miki:redis-run', userId, id),
  callMcp: (serverId, name, args) => ipcRenderer.invoke('miki:mcp-call', serverId, name, args),
  selectWorkspace: () => ipcRenderer.invoke('miki:workspace-select'),
  listWorkspace: (path) => ipcRenderer.invoke('miki:workspace-list', path),
  readWorkspace: (path, offset, maxBytes) => ipcRenderer.invoke('miki:workspace-read', path, offset, maxBytes),
  writeWorkspace: (path, content) => ipcRenderer.invoke('miki:workspace-write', path, content),
  runWorkspaceCommand: (command, cwd) => ipcRenderer.invoke('miki:workspace-command', command, cwd),
  listUserFiles: (folder, query) => ipcRenderer.invoke('miki:list-files', folder, query),
  readUserTextFile: (folder, filename) => ipcRenderer.invoke('miki:read-file', folder, filename),
  writeUserTextFile: (folder, filename, content) =>
    ipcRenderer.invoke('miki:write-file', folder, filename, content),
  findDuplicateFiles: (folder) => ipcRenderer.invoke('miki:find-duplicates', folder),
  readPdfFile: (folder, filename) => ipcRenderer.invoke('miki:read-pdf', folder, filename),
  createFolder: (folder, relativeName) => ipcRenderer.invoke('miki:create-folder', folder, relativeName),
  deleteItem: (folder, relativeName) => ipcRenderer.invoke('miki:delete-item', folder, relativeName),
  renameItem: (folder, oldName, newName) => ipcRenderer.invoke('miki:rename-item', folder, oldName, newName),
  moveItem: (srcFolder, srcName, destFolder, destName) =>
    ipcRenderer.invoke('miki:move-item', srcFolder, srcName, destFolder, destName),
  copyItem: (srcFolder, srcName, destFolder, destName) =>
    ipcRenderer.invoke('miki:copy-item', srcFolder, srcName, destFolder, destName),
  listWindows: () => ipcRenderer.invoke('miki:list-windows'),
  focusWindow: (query) => ipcRenderer.invoke('miki:focus-window', query),
  update: {
    getState: () => ipcRenderer.invoke('miki:update-get-state'),
    check: () => ipcRenderer.invoke('miki:update-check'),
    download: () => ipcRenderer.invoke('miki:update-download'),
    cancel: () => ipcRenderer.invoke('miki:update-cancel'),
    installAndRestart: () => ipcRenderer.invoke('miki:update-install'),
    setConfig: (patch) => ipcRenderer.invoke('miki:update-set-config', patch),
    onEvent: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on('miki:update-event', listener);
      return () => ipcRenderer.removeListener('miki:update-event', listener);
    },
  },
  video: {
    getStatus: () => ipcRenderer.invoke('miki:video-status'),
    pickOutputFolder: () => ipcRenderer.invoke('miki:video-folder'),
    saveWebm: (payload) => ipcRenderer.invoke('miki:video-save-webm', payload),
    pickSource: () => ipcRenderer.invoke('miki:video-pick-source'),
    renderFfmpeg: (spec) => ipcRenderer.invoke('miki:video-render-ffmpeg', spec),
    renderRemotion: (spec) => ipcRenderer.invoke('miki:video-render-remotion', spec),
    convertToMp4: (payload) => ipcRenderer.invoke('miki:video-convert-mp4', payload),
    cancel: () => ipcRenderer.invoke('miki:video-cancel'),
    reveal: (outputPath) => ipcRenderer.invoke('miki:video-reveal', outputPath),
    onProgress: (callback) => {
      if (typeof callback !== 'function') return () => {};
      const listener = (_event, payload) => callback(payload);
      ipcRenderer.on('miki:video-progress', listener);
      return () => ipcRenderer.removeListener('miki:video-progress', listener);
    },
  },
  engines: {
    getStatus: () => ipcRenderer.invoke('miki:engines-status'),
    restartOffline: () => ipcRenderer.invoke('miki:engines-restart'),
    getVoiceSampleStatus: () => ipcRenderer.invoke('miki:voice-sample-status'),
    saveVoiceSample: (payload) => ipcRenderer.invoke('miki:voice-save-sample', payload),
    localVoiceTts: (payload) => ipcRenderer.invoke('miki:local-voice-tts', payload),
    offlineNarration: (payload) => ipcRenderer.invoke('miki:offline-narration', payload),
    localVoiceLock: (payload) => ipcRenderer.invoke('miki:local-voice-lock', payload),
    localOllamaGenerate: (payload) => ipcRenderer.invoke('miki:local-ollama-generate', payload),
    localComfyVideo: (payload) => ipcRenderer.invoke('miki:local-comfy-video', payload),
    localComfyImage: (payload) => ipcRenderer.invoke('miki:local-comfy-image', payload),
  },
});
