/**
 * Global TypeScript contract for Electron preload bridge (`window.mikiDesktop`).
 * Only available when running inside the Windows Desktop (.exe) wrapper.
 */

export interface DesktopTelemetrySnapshot {
  cpuPercent: number;
  ramPercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
  diskPercent: number;
  diskUsedGb: number;
  diskTotalGb: number;
  gpuName?: string;
  gpuUtilPercent?: number;
  gpuTempC?: number;
  uptimeSeconds: number;
  hostname: string;
  platform: string;
}

export interface DesktopActionResult {
  ok: boolean;
  output: string;
  data?: Record<string, unknown>;
}

export interface DesktopWebResult {
  title: string;
  url: string;
  snippet: string;
  source: string;
  publishedAt?: string;
}

export interface DesktopModelReply {
  text: string;
  model: string;
  provider: 'gemini' | 'ollama';
}

export type DesktopApprovalCategory = 'read' | 'edit' | 'commands' | 'web' | 'mcp';

export interface DesktopAgentSettings {
  enabled: boolean;
  hasGeminiKey: boolean;
  loadError?: string;
  geminiModel: string;
  ollamaBaseUrl: string;
  ollamaModel: string;
  workspace: string;
  autoApprove: Partial<Record<DesktopApprovalCategory, boolean>>;
  mcpAutoApprove?: Partial<Record<'low' | 'medium', boolean>>;
}

export type McpTransport = 'stdio' | 'http' | 'sse' | 'webhook' | 'browserless' | 'crawl4ai';
export type McpRisk = 'low' | 'medium' | 'high' | 'critical';

export interface DesktopMcpConfig {
  id: string;
  command: string;
  args: string[];
  enabled: boolean;
  env?: Record<string, string>;
  transport?: McpTransport;
  url?: string;
  allowLocal?: boolean;
  headers?: Record<string, string>;
  timeoutMs?: number;
}

export interface DesktopMcpServer extends DesktopMcpConfig {
  envKeys?: string[];
  headerKeys?: string[];
  fallback?: 'Playwright';
  status: 'connected' | 'connecting' | 'disconnected' | 'disabled' | 'error';
  error?: string;
  tools: { name: string; description?: string; risk?: McpRisk; inputSchema: Record<string, unknown> }[];
}

export interface McpExecution {
  id: string;
  serverId: string;
  name: string;
  risk: McpRisk;
  attempt: number;
  startedAt: number;
  durationMs?: number;
  approval: 'pending' | 'approved' | 'auto' | 'denied';
  status: 'awaiting-approval' | 'running' | 'retrying' | 'succeeded' | 'failed' | 'cancelled' | 'denied';
}

export type AutomationEngine = 'n8n' | 'node-red';
export type AutomationEngineStatus = 'connected' | 'starting' | 'standby';

export interface DesktopMcpStatus<Server = DesktopMcpServer> {
  error?: string;
  servers: Server[];
}

export interface MikiDesktopBridge {
  isElectron: true;
  platform: string;
  getTelemetry: () => Promise<DesktopTelemetrySnapshot>;
  openAllowedApp: (appKey: string) => Promise<DesktopActionResult>;
  openFolder?: (folderPath: string) => Promise<DesktopActionResult>;
  controlWindow?: (payload: {
    titleQuery: string;
    action: 'minimize' | 'maximize' | 'restore' | 'focus' | 'close';
  }) => Promise<DesktopActionResult>;
  browserControl?: (payload:
    | { action: 'open_url'; url: string }
    | { action: 'list_tabs' }
    | { action: 'close_tab'; tabQuery: string }
  ) => Promise<DesktopActionResult>;
  openExternal?: (url: string) => Promise<DesktopActionResult>;
  runAllowedCommand: (command: string) => Promise<DesktopActionResult>;
  captureScreenBase64: () => Promise<{ ok: boolean; mimeType?: string; base64?: string; error?: string }>;
  guiAction: (payload: {
    action: 'click' | 'right_click' | 'double_click' | 'move' | 'scroll' | 'type' | 'hotkey';
    x?: number;
    y?: number;
    delta?: number;
    text?: string;
    keys?: string;
  }) => Promise<DesktopActionResult>;
  pcControl?: (
    action:
      | 'volume_up'
      | 'volume_down'
      | 'volume_mute'
      | 'media_play_pause'
      | 'media_next'
      | 'media_prev'
      | 'lock_screen'
      | 'minimize_all'
      | 'shutdown'
      | 'restart'
      | 'cancel_shutdown'
      | 'sleep'
  ) => Promise<DesktopActionResult>;
  organizeFolder?: (folder: 'downloads' | 'documents' | 'desktop' | 'pictures' | 'videos' | 'music') => Promise<DesktopActionResult>;
  liveSearch?: (query: string) => Promise<DesktopActionResult & { data?: { results?: DesktopWebResult[] } }>;
  liveRead?: (url: string) => Promise<DesktopActionResult>;
  generateAgentText?: (prompt: string, options?: { json?: boolean; preferred?: DesktopModelReply['provider'] }) => Promise<DesktopModelReply>;
  getAgentSettings?: () => Promise<DesktopAgentSettings>;
  saveAgentSettings?: (settings: Partial<DesktopAgentSettings> & { geminiApiKey?: string }) => Promise<DesktopAgentSettings>;
  listMcp?: {
    (options: { includeConfig: true; refresh?: boolean }): Promise<DesktopMcpStatus>;
    (options?: { refresh?: boolean }): Promise<DesktopMcpStatus<Pick<DesktopMcpServer, 'id' | 'enabled' | 'status' | 'error' | 'tools' | 'fallback'>>>;
  };
  listMcpExecutions?: () => Promise<McpExecution[]>;
  cancelMcpExecution?: (id: string) => Promise<void>;
  reconnectMcp?: (id: string) => Promise<boolean>;
  getAutomationEngines?: () => Promise<Record<AutomationEngine, AutomationEngineStatus>>;
  startAutomationEngine?: (id: AutomationEngine) => Promise<DesktopActionResult>;
  saveMcpConfig?: (servers: DesktopMcpConfig[]) => Promise<DesktopMcpStatus>;
  getRedisStatus?: () => Promise<'connected' | 'standby'>;
  configureRedis?: (url: string) => Promise<void>;
  listRedisJobs?: (userId: string) => Promise<Array<{ id: string; server_id: string; tool: string;
    status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled' }>>;
  queueRedisJob?: (userId: string, serverId: string, tool: string, args: Record<string, unknown>) => Promise<string>;
  runRedisJob?: (userId: string, id: string) => Promise<'succeeded' | 'failed'>;
  callMcp?: (serverId: string, name: string, args: Record<string, unknown>) => Promise<DesktopActionResult>;
  selectWorkspace?: () => Promise<DesktopAgentSettings>;
  listWorkspace?: (path?: string) => Promise<DesktopActionResult>;
  readWorkspace?: (path: string, offset?: number, maxBytes?: number) => Promise<DesktopActionResult & { data?: { nextOffset?: number | null } }>;
  writeWorkspace?: (path: string, content: string) => Promise<DesktopActionResult>;
  runWorkspaceCommand?: (command: string, cwd?: string) => Promise<DesktopActionResult>;
  listUserFiles: (folder: 'downloads' | 'documents' | 'desktop' | 'pictures' | 'videos' | 'music', query?: string) => Promise<DesktopActionResult>;
  readUserTextFile: (folder: 'downloads' | 'documents' | 'desktop' | 'pictures' | 'videos' | 'music', filename: string) => Promise<DesktopActionResult>;
  writeUserTextFile: (
    folder: 'downloads' | 'documents' | 'desktop' | 'pictures' | 'videos' | 'music',
    filename: string,
    content: string
  ) => Promise<DesktopActionResult>;
  findDuplicateFiles: (folder: 'downloads' | 'documents' | 'desktop' | 'pictures' | 'videos' | 'music') => Promise<DesktopActionResult>;
  readPdfFile?: (folder: 'downloads' | 'documents' | 'desktop' | 'pictures' | 'videos' | 'music', filename?: string) => Promise<DesktopActionResult>;
  createFolder?: (folder: 'downloads' | 'documents' | 'desktop' | 'pictures' | 'videos' | 'music', relativeName: string) => Promise<DesktopActionResult>;
  deleteItem?: (folder: 'downloads' | 'documents' | 'desktop' | 'pictures' | 'videos' | 'music', relativeName: string) => Promise<DesktopActionResult>;
  renameItem?: (folder: string, oldName: string, newName: string) => Promise<DesktopActionResult>;
  moveItem?: (
    srcFolder: 'downloads' | 'documents' | 'desktop' | 'pictures' | 'videos' | 'music',
    srcName: string,
    destFolder: 'downloads' | 'documents' | 'desktop' | 'pictures' | 'videos' | 'music',
    destName?: string
  ) => Promise<DesktopActionResult>;
  copyItem?: (
    srcFolder: 'downloads' | 'documents' | 'desktop' | 'pictures' | 'videos' | 'music',
    srcName: string,
    destFolder: 'downloads' | 'documents' | 'desktop' | 'pictures' | 'videos' | 'music',
    destName?: string
  ) => Promise<DesktopActionResult>;
  listWindows?: () => Promise<DesktopActionResult>;
  focusWindow?: (query: string) => Promise<DesktopActionResult>;
  update?: MikiDesktopUpdateBridge;
  video?: MikiDesktopVideoBridge;
  engines?: MikiDesktopEnginesBridge;
}

export interface DesktopUpdateProgress {
  percent: number;
  transferredBytes: number;
  totalBytes: number;
  bytesPerSecond: number;
}

export interface DesktopUpdateState {
  status:
    | 'idle'
    | 'checking'
    | 'up-to-date'
    | 'available'
    | 'downloading'
    | 'verifying'
    | 'ready-to-install'
    | 'installing'
    | 'error'
    | 'cancelled'
    | 'unsupported';
  currentVersion: string;
  availableVersion: string | null;
  releaseNotes: string;
  channel: 'stable' | 'beta';
  autoCheckOnStartup: boolean;
  autoDownload?: boolean;
  checkIntervalHours: 0 | 1 | 6 | 12 | 24;
  progress: DesktopUpdateProgress | null;
  lastCheckedAt: string | null;
  error: string | null;
  isPackaged: boolean;
  updaterReady: boolean;
  provider: string;
  verifyUpdateCodeSignature?: boolean;
}

export interface DesktopUpdateEvent {
  event:
    | 'checking'
    | 'available'
    | 'not-available'
    | 'download-progress'
    | 'downloaded'
    | 'cancelled'
    | 'installing'
    | 'error';
  state: DesktopUpdateState;
}

export interface MikiDesktopUpdateBridge {
  getState: () => Promise<DesktopUpdateState | null>;
  check: () => Promise<{ ok: boolean; error?: string; state?: DesktopUpdateState }>;
  download: () => Promise<{ ok: boolean; error?: string; state?: DesktopUpdateState }>;
  cancel: () => Promise<{ ok: boolean; error?: string; state?: DesktopUpdateState }>;
  installAndRestart: () => Promise<{ ok: boolean; error?: string; state?: DesktopUpdateState }>;
  setConfig: (patch: {
    channel?: 'stable' | 'beta';
    autoCheckOnStartup?: boolean;
    autoDownload?: boolean;
    checkIntervalHours?: 0 | 1 | 6 | 12 | 24;
  }) => Promise<{ ok: boolean; error?: string; state?: DesktopUpdateState }>;
  onEvent: (callback: (payload: DesktopUpdateEvent) => void) => () => void;
}

export interface MikiDesktopVideoBridge {
  getStatus: () => Promise<{
    platform: 'electron';
    ffmpegAvailable: boolean;
    ffmpegPath: string | null;
    ffmpegSource: 'bundled' | 'system' | 'none';
    remotionAvailable: boolean;
    downloadsDir: string | null;
  } | null>;
  pickOutputFolder: () => Promise<import('../services/videoStudio').VideoEngineStatus | null>;
  saveWebm: (payload: {bytes: Uint8Array; title: string; resolution: string; aspect: string}) => Promise<DesktopActionResult>;
  pickSource: () => Promise<DesktopActionResult & { canceled?: boolean }>;
  renderFfmpeg: (spec: Record<string, unknown>) => Promise<DesktopActionResult>;
  renderRemotion: (spec: Record<string, unknown>) => Promise<DesktopActionResult>;
  convertToMp4?: (payload: {
    bytes?: Uint8Array;
    cinema?: NonNullable<Awaited<ReturnType<typeof import('../services/cinemaExport').cinemaInputs>>>;
    title?: string;
    outputFilename?: string;
    resolution: string;
    aspect: string;
    fps?: number;
    durationSec?: number;
    muteAudio?: boolean;
  }) => Promise<DesktopActionResult>;
  cancel: () => Promise<DesktopActionResult>;
  reveal: (outputPath: string) => Promise<DesktopActionResult>;
  onProgress: (callback: (payload: Record<string, unknown>) => void) => () => void;
}

export interface LocalEnginesStatus {
  ollama: {
    online: boolean;
    url: string;
    models: string[];
    hasQwen14b: boolean;
    note?: string | null;
  };
  comfyui: {
    wan?: {action:boolean; dialogue:boolean} | null;
    online: boolean;
    url: string;
    note?: string | null;
  };
  voice: {
    online: boolean;
    url: string;
    ttsBackend: string;
    hasOwnerVoice: boolean;
    samplePath: string;
    gpuAvailable: boolean;
    gpuName?: string;
    note?: string | null;
  };
  checkedAt: string;
}

export interface MikiDesktopEnginesBridge {
  getStatus: () => Promise<LocalEnginesStatus | null>;
  restartOffline: () => Promise<LocalEnginesStatus | null>;
  getVoiceSampleStatus: () => Promise<{
    ok: boolean;
    hasOwnerVoice: boolean;
    samplePath: string;
    sizeBytes: number;
  }>;
  saveVoiceSample: (payload: {
    audioBase64: string;
    mimeType?: string;
  }) => Promise<DesktopActionResult>;
  localVoiceTts: (payload: {
    text: string;
    language?: 'bn' | 'en';
    speed?: number;
  }) => Promise<{
    ok: boolean;
    audioBase64?: string;
    mimeType?: string;
    durationSec?: number;
    engine?: string;
    reason?: string;
    error?: string;
  }>;
  localVoiceLock?: (payload: {
    action: 'status' | 'enroll' | 'verify' | 'clear';
    audioBase64?: string;
    sampleRate?: number;
    threshold?: number;
    id?: string;
  }) => Promise<{
    type: 'voice_result';
    id: string;
    ok: boolean;
    action: 'status' | 'enroll' | 'verify' | 'clear';
    neuralAvailable: boolean;
    hasProfile: boolean;
    matched?: boolean;
    score?: number;
    message: string;
  }>;
  offlineNarration?: import('../services/hybridMediaEngine').HybridAdapters['offlineNarration'];
  localOllamaGenerate: (payload: {
    prompt: string;
    system?: string;
    model?: string;
    json?: boolean;
    storyboardScenes?: number;
  }) => Promise<{ ok: boolean; text?: string; model?: string; error?: string }>;
  localComfyVideo: NonNullable<import('../services/hybridMediaEngine').HybridAdapters['localComfyVideo']>;
  localComfyImage: (payload: {
    prompt: string;
    width?: number;
    height?: number;
    steps?: number;
  }) => Promise<{
    ok: boolean;
    imageBase64?: string;
    mimeType?: string;
    engine?: string;
    error?: string;
  }>;
}

declare global {
  interface Window {
    mikiDesktop?: MikiDesktopBridge;
  }
}

export {};
