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
  uptimeSeconds: number;
  hostname: string;
  platform: string;
}

export interface DesktopActionResult {
  ok: boolean;
  output: string;
  data?: Record<string, unknown>;
}

export interface MikiDesktopBridge {
  isElectron: true;
  platform: string;
  getTelemetry: () => Promise<DesktopTelemetrySnapshot>;
  openAllowedApp: (appKey: string) => Promise<DesktopActionResult>;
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
    action: 'volume_up' | 'volume_down' | 'volume_mute' | 'media_play_pause' | 'media_next' | 'media_prev' | 'lock_screen' | 'minimize_all'
  ) => Promise<DesktopActionResult>;
  organizeFolder?: (folder: 'downloads' | 'documents' | 'desktop') => Promise<DesktopActionResult>;
  liveSearch?: (query: string) => Promise<DesktopActionResult>;
  liveRead?: (url: string) => Promise<DesktopActionResult>;
  listUserFiles: (folder: 'downloads' | 'documents' | 'desktop', query?: string) => Promise<DesktopActionResult>;
  readUserTextFile: (folder: 'downloads' | 'documents' | 'desktop', filename: string) => Promise<DesktopActionResult>;
  writeUserTextFile: (
    folder: 'downloads' | 'documents' | 'desktop',
    filename: string,
    content: string
  ) => Promise<DesktopActionResult>;
  findDuplicateFiles: (folder: 'downloads' | 'documents' | 'desktop') => Promise<DesktopActionResult>;
  update?: MikiDesktopUpdateBridge;
  video?: MikiDesktopVideoBridge;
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
  pickSource: () => Promise<DesktopActionResult & { canceled?: boolean }>;
  renderFfmpeg: (spec: Record<string, unknown>) => Promise<DesktopActionResult>;
  renderRemotion: (spec: Record<string, unknown>) => Promise<DesktopActionResult>;
  convertToMp4?: (payload: {
    webmBase64: string;
    title?: string;
    outputFilename?: string;
    resolution: string;
    aspect: string;
    fps?: number;
    durationSec?: number;
  }) => Promise<DesktopActionResult>;
  cancel: () => Promise<DesktopActionResult>;
  reveal: (outputPath: string) => Promise<DesktopActionResult>;
  onProgress: (callback: (payload: Record<string, unknown>) => void) => () => void;
}

declare global {
  interface Window {
    mikiDesktop?: MikiDesktopBridge;
  }
}

export {};
