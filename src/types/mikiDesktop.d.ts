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
  runAllowedCommand: (command: string) => Promise<DesktopActionResult>;
  captureScreenBase64: () => Promise<{ ok: boolean; mimeType?: string; base64?: string; error?: string }>;
  guiAction: (payload: {
    action: 'click' | 'move' | 'type' | 'hotkey';
    x?: number;
    y?: number;
    text?: string;
    keys?: string;
  }) => Promise<DesktopActionResult>;
  listUserFiles: (folder: 'downloads' | 'documents' | 'desktop', query?: string) => Promise<DesktopActionResult>;
  readUserTextFile: (folder: 'downloads' | 'documents' | 'desktop', filename: string) => Promise<DesktopActionResult>;
  writeUserTextFile: (
    folder: 'downloads' | 'documents' | 'desktop',
    filename: string,
    content: string
  ) => Promise<DesktopActionResult>;
  findDuplicateFiles: (folder: 'downloads' | 'documents' | 'desktop') => Promise<DesktopActionResult>;
}

declare global {
  interface Window {
    mikiDesktop?: MikiDesktopBridge;
  }
}

export {};
