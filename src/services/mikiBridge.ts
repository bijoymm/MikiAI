/**
 * MIKI Integration Bridge Layer
 * -----------------------------
 * Connects to the real Local Python WebSocket Bridge (Home PC | Office PC) for
 * live CPU, RAM, Disk, and RTX 4060 GPU telemetry, with graceful offline fallback,
 * localStorage persistence, and 5-second auto-reconnect.
 */

import type { SystemTelemetry } from '../types/miki';
import {
  type AgentToolCallArgs,
  buildAgentCommandMessage,
  type ParsedAgentResultMessage,
  parseAgentResultMessage,
} from './agentDispatcher';
import {
  parseVoiceBridgeResult,
  type VoiceBridgeResult,
} from './voiceLock';

export type PcDeviceId = 'home' | 'office';

export interface PcBridgeUrls {
  home: string;
  office: string;
}

export const PC_DEVICE_LABELS: Record<PcDeviceId, string> = {
  home: 'Home PC',
  office: 'Office PC',
};

export const DEFAULT_MIKI_BRIDGE_URL = '';
export const DEFAULT_OFFICE_BRIDGE_URL = '';
export const RECONNECT_INTERVAL_MS = 5000;

export const STORAGE_KEY_ACTIVE_PC = 'miki.activePcDevice';
export const STORAGE_KEY_BRIDGE_URLS = 'miki.bridgeUrlOverrides';
export const BRIDGE_PROTOCOL_VERSION = '3.0';

/**
 * Memory-only device auth token for the Local PC WebSocket Bridge.
 * Kept strictly in JS memory (never written to localStorage/sessionStorage).
 */
const bridgeTokens = new Map<string, string>();

export function setBridgeAuthToken(endpoint: string, token: string): boolean {
  const url = normalizeWsUrl(endpoint);
  if (!url || (new URL(url).protocol !== 'wss:' && !['localhost','127.0.0.1','[::1]'].includes(new URL(url).hostname))) return false;
  if (token.trim().length < 24 || token.trim().length > 256) return false;
  bridgeTokens.set(url, token.trim());
  return true;
}

export function clearBridgeAuthTokens() {
  bridgeTokens.clear();
}

export function buildBridgeAuthHandshake(token: string): {
  type: 'auth';
  token: string;
  protocolVersion: string;
} | null {
  const clean = token.trim();
  if (!clean) return null;
  return {
    type: 'auth',
    token: clean,
    protocolVersion: BRIDGE_PROTOCOL_VERSION,
  };
}

/**
 * Checks whether a string is a syntactically valid ws:// or wss:// URL.
 */
export function isValidWsUrl(rawUrl?: string): boolean {
  const candidate = rawUrl?.trim();
  if (!candidate) return false;
  try {
    const parsed = new URL(candidate);
    return parsed.protocol === 'wss:' || parsed.protocol === 'ws:';
  } catch {
    return false;
  }
}

/**
 * Returns a trimmed ws:// or wss:// URL, or empty string if unset/invalid.
 */
export function normalizeWsUrl(rawUrl?: string): string {
  const candidate = rawUrl?.trim();
  if (!candidate || candidate === 'MY_MIKI_BRIDGE_URL') {
    return '';
  }
  return isValidWsUrl(candidate) ? candidate : '';
}

/**
 * Validates and resolves the Home PC WebSocket bridge URL with default fallback.
 */
export function resolveBridgeUrl(rawUrl?: string): string {
  return normalizeWsUrl(rawUrl) || DEFAULT_MIKI_BRIDGE_URL;
}

export function getDefaultBridgeUrls(env?: {
  VITE_MIKI_HOME_BRIDGE_URL?: string;
  VITE_MIKI_OFFICE_BRIDGE_URL?: string;
  VITE_MIKI_BRIDGE_URL?: string;
}): PcBridgeUrls {
  const homeCandidate =
    env?.VITE_MIKI_HOME_BRIDGE_URL ?? env?.VITE_MIKI_BRIDGE_URL;
  return {
    home: resolveBridgeUrl(homeCandidate),
    office: normalizeWsUrl(env?.VITE_MIKI_OFFICE_BRIDGE_URL),
  };
}

/**
 * Returns the effective WebSocket URL for the given PC, preferring a saved
 * localStorage override over the environment default.
 */
export function getEffectiveBridgeUrl(
  device: PcDeviceId,
  overrides: Partial<PcBridgeUrls>,
  defaults: PcBridgeUrls
): string {
  if (typeof overrides[device] === 'string') {
    return normalizeWsUrl(overrides[device]);
  }
  return defaults[device];
}

export function loadActivePcDevice(): PcDeviceId {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY_ACTIVE_PC);
    return saved === 'office' ? 'office' : 'home';
  } catch {
    return 'home';
  }
}

export function saveActivePcDevice(device: PcDeviceId): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_ACTIVE_PC, device);
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export function loadBridgeUrlOverrides(): Partial<PcBridgeUrls> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_BRIDGE_URLS);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Partial<Record<PcDeviceId, unknown>> | null;
    if (!parsed || typeof parsed !== 'object') return {};
    const next: Partial<PcBridgeUrls> = {};
    if (typeof parsed.home === 'string') {
      next.home = parsed.home.trim() === '' ? '' : normalizeWsUrl(parsed.home);
    }
    if (typeof parsed.office === 'string') {
      next.office = parsed.office.trim() === '' ? '' : normalizeWsUrl(parsed.office);
    }
    return next;
  } catch {
    return {};
  }
}

export function saveBridgeUrlOverrides(overrides: Partial<PcBridgeUrls>): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_BRIDGE_URLS, JSON.stringify(overrides));
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

const viteEnv =
  typeof import.meta !== 'undefined' && import.meta.env
    ? {
        VITE_MIKI_HOME_BRIDGE_URL:
          typeof import.meta.env.VITE_MIKI_HOME_BRIDGE_URL === 'string'
            ? import.meta.env.VITE_MIKI_HOME_BRIDGE_URL
            : undefined,
        VITE_MIKI_OFFICE_BRIDGE_URL:
          typeof import.meta.env.VITE_MIKI_OFFICE_BRIDGE_URL === 'string'
            ? import.meta.env.VITE_MIKI_OFFICE_BRIDGE_URL
            : undefined,
        VITE_MIKI_BRIDGE_URL:
          typeof import.meta.env.VITE_MIKI_BRIDGE_URL === 'string'
            ? import.meta.env.VITE_MIKI_BRIDGE_URL
            : undefined,
      }
    : undefined;

export const DEFAULT_BRIDGE_URLS: PcBridgeUrls = getDefaultBridgeUrls(viteEnv);

export const MIKI_ENDPOINTS = {
  pythonBridgeWs: DEFAULT_BRIDGE_URLS.home,
  pythonOfficeBridgeWs: DEFAULT_BRIDGE_URLS.office,
  pythonControlHttp: 'http://localhost:8765/control',
  ollamaBaseUrl: 'http://localhost:11434',
  geminiLiveRelay: '/api/miki/voice-live',
  supabaseSchema: 'public.{memories,tasks,workflows,conversations}',
} as const;

export interface BridgeConnectionSpec {
  id: 'supabase' | 'python-ws' | 'ollama' | 'gemini-live';
  name: string;
  endpoint: string;
  status: 'PC Online (Live)' | 'PC Offline' | 'Mock Mode' | 'Ready to Bind';
  purpose: string;
}

export const BRIDGE_CONNECTIONS: BridgeConnectionSpec[] = [
  {
    id: 'python-ws',
    name: 'Local Python WebSocket Bridge',
    endpoint: MIKI_ENDPOINTS.pythonBridgeWs,
    status: 'PC Offline',
    purpose: 'Live CPU, RAM, Disk, RTX 4060 thermals & local folder/app control.',
  },
  {
    id: 'ollama',
    name: 'Ollama 14B Local Engine',
    endpoint: MIKI_ENDPOINTS.ollamaBaseUrl,
    status: 'Ready to Bind',
    purpose: 'Offline private reasoning, summarization, and file workflows.',
  },
  {
    id: 'gemini-live',
    name: 'Gemini Live Audio API',
    endpoint: MIKI_ENDPOINTS.geminiLiveRelay,
    status: 'Ready to Bind',
    purpose: 'Low-latency bidirectional voice sessions & tool calling.',
  },
  {
    id: 'supabase',
    name: 'Supabase Persistence Layer',
    endpoint: MIKI_ENDPOINTS.supabaseSchema,
    status: 'Ready to Bind',
    purpose: 'Cloud sync for memories, tasks, logs, and conversation history.',
  },
];

export interface RawTelemetryMessage {
  type?: unknown;
  bridgeVersion?: unknown;
  pcOnline?: unknown;
  cpu?: unknown;
  ramPercent?: unknown;
  ramUsedGB?: unknown;
  ramTotalGB?: unknown;
  diskPercent?: unknown;
  diskUsedGB?: unknown;
  diskTotalGB?: unknown;
  gpuUtil?: unknown;
  gpuTemp?: unknown;
  networkMbps?: unknown;
}

export interface ParsedTelemetryUpdate {
  pcOnline: boolean;
  bridgeVersion?: string;
  telemetry: SystemTelemetry;
}

function finiteNumber(value: unknown, fallback: number, min: number, max?: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  const clampedLow = Math.max(min, num);
  return max !== undefined ? Math.min(max, clampedLow) : clampedLow;
}

/**
 * Safely parses and validates an incoming JSON telemetry frame from the Python bridge.
 * Returns null if the message is not a valid `{ type: "telemetry", ... }` payload.
 */
export function parseTelemetryPayload(
  raw: unknown,
  previous: SystemTelemetry
): ParsedTelemetryUpdate | null {
  let payload: unknown = raw;
  if (typeof raw === 'string') {
    try {
      payload = JSON.parse(raw);
    } catch {
      return null;
    }
  }

  if (!payload || typeof payload !== 'object') {
    return null;
  }

  const msg = payload as RawTelemetryMessage;
  if (msg.type !== 'telemetry') {
    return null;
  }

  const pcOnline = typeof msg.pcOnline === 'boolean' ? msg.pcOnline : true;
  const bridgeVersion =
    typeof msg.bridgeVersion === 'string' && msg.bridgeVersion.trim()
      ? msg.bridgeVersion.trim()
      : undefined;

  const telemetry: SystemTelemetry = {
    ...previous,
    cpuPercent: Math.round(finiteNumber(msg.cpu, previous.cpuPercent, 0, 100)),
    ramPercent: Math.round(finiteNumber(msg.ramPercent, previous.ramPercent, 0, 100)),
    ramUsedGb: Math.round(finiteNumber(msg.ramUsedGB, previous.ramUsedGb, 0) * 10) / 10,
    ramTotalGb: Math.round(finiteNumber(msg.ramTotalGB, previous.ramTotalGb, 0) * 10) / 10,
    diskPercent: Math.round(finiteNumber(msg.diskPercent, previous.diskPercent, 0, 100)),
    diskUsedGb: Math.round(finiteNumber(msg.diskUsedGB, previous.diskUsedGb, 0) * 10) / 10,
    diskTotalGb: Math.round(finiteNumber(msg.diskTotalGB, previous.diskTotalGb, 0) * 10) / 10,
    gpuUtilPercent: Math.round(finiteNumber(msg.gpuUtil, previous.gpuUtilPercent, 0, 100)),
    gpuTempC: Math.round(finiteNumber(msg.gpuTemp, previous.gpuTempC, 0, 150)),
    networkMbps: Math.round(finiteNumber(msg.networkMbps, previous.networkMbps, 0)),
  };

  return { pcOnline, bridgeVersion, telemetry };
}

export interface BridgeAgentHandle {
  sendAgentCommand: (
    args: AgentToolCallArgs,
    timeoutMs?: number
  ) => Promise<ParsedAgentResultMessage>;
  sendVoiceCommand: (
    action: 'status' | 'enroll' | 'verify' | 'clear',
    audioPcm16Base64?: string,
    timeoutMs?: number
  ) => Promise<VoiceBridgeResult>;
}

export interface TelemetrySubscriptionCallbacks {
  onUpdate: (next: SystemTelemetry, pcOnline: boolean, bridgeVersion?: string) => void;
  onStatusChange?: (pcOnline: boolean) => void;
  onBridgeReady?: (handle: BridgeAgentHandle | null) => void;
  onError?: (reason: string) => void;
}

/**
 * Connects to the selected PC's WebSocket telemetry bridge and automatically
 * attempts to reconnect every 5 seconds when disconnected or unreachable.
 * Also supports sending `{ type: "agent_command" }` requests and awaiting
 * `{ type: "agent_result" }` replies on the same open socket.
 */
export function subscribeSystemTelemetry(
  initial: SystemTelemetry,
  callbacks: TelemetrySubscriptionCallbacks,
  endpointUrl: string = MIKI_ENDPOINTS.pythonBridgeWs,
  reconnectDelayMs: number = RECONNECT_INTERVAL_MS
): () => void {
  const validUrl = normalizeWsUrl(endpointUrl);
  const handshake = buildBridgeAuthHandshake(bridgeTokens.get(validUrl) ?? '');
  if (!validUrl || !handshake) {
    callbacks.onBridgeReady?.(null);
    callbacks.onStatusChange?.(false);
    return () => {
      // Nothing to tear down when endpoint is not configured
    };
  }

  let disposed = false;
  let latest = initial;
  let socket: WebSocket | null = null;
  let reconnectTimer: number | null = null;
  let lastReportedOnline: boolean | null = null;
  let cmdSeq = 0;

  const pendingCommands = new Map<
    string,
    {
      resolve: (res: ParsedAgentResultMessage) => void;
      reject: (err: Error) => void;
      timer: number;
    }
  >();

  const pendingVoiceCommands = new Map<
    string,
    {
      resolve: (res: VoiceBridgeResult) => void;
      reject: (err: Error) => void;
      timer: number;
    }
  >();

  const rejectAllPending = (reason: string) => {
    for (const [, entry] of pendingCommands) {
      window.clearTimeout(entry.timer);
      entry.reject(new Error(reason));
    }
    pendingCommands.clear();
    for (const [, entry] of pendingVoiceCommands) {
      window.clearTimeout(entry.timer);
      entry.reject(new Error(reason));
    }
    pendingVoiceCommands.clear();
  };

  const agentHandle: BridgeAgentHandle = {
    sendAgentCommand: (args: AgentToolCallArgs, timeoutMs: number = 15000) =>
      new Promise<ParsedAgentResultMessage>((resolve, reject) => {
        if (disposed || !socket || socket.readyState !== WebSocket.OPEN) {
          reject(new Error('PC WebSocket bridge is not connected.'));
          return;
        }
        cmdSeq += 1;
        const id = `miki-cmd-${Date.now()}-${cmdSeq}`;
        const wireMsg = buildAgentCommandMessage(id, args);
        const timer = window.setTimeout(() => {
          pendingCommands.delete(id);
          reject(new Error(`PC bridge timed out after ${Math.round(timeoutMs / 1000)}s.`));
        }, timeoutMs);
        pendingCommands.set(id, { resolve, reject, timer });
        try {
          socket.send(JSON.stringify(wireMsg));
        } catch (err) {
          window.clearTimeout(timer);
          pendingCommands.delete(id);
          reject(err instanceof Error ? err : new Error('Failed to send command to PC bridge.'));
        }
      }),
    sendVoiceCommand: (
      action: 'status' | 'enroll' | 'verify' | 'clear',
      audioPcm16Base64?: string,
      timeoutMs: number = 12000
    ) =>
      new Promise<VoiceBridgeResult>((resolve, reject) => {
        if (disposed || !socket || socket.readyState !== WebSocket.OPEN) {
          reject(new Error('PC WebSocket bridge is not connected.'));
          return;
        }
        cmdSeq += 1;
        const id = `miki-voice-${Date.now()}-${cmdSeq}`;
        const wireMsg = {
          type: `voice_${action}`,
          id,
          ...(audioPcm16Base64 ? { audioPcm16Base64 } : {}),
        };
        const timer = window.setTimeout(() => {
          pendingVoiceCommands.delete(id);
          reject(new Error(`PC voice engine timed out after ${Math.round(timeoutMs / 1000)}s.`));
        }, timeoutMs);
        pendingVoiceCommands.set(id, { resolve, reject, timer });
        try {
          socket.send(JSON.stringify(wireMsg));
        } catch (err) {
          window.clearTimeout(timer);
          pendingVoiceCommands.delete(id);
          reject(err instanceof Error ? err : new Error('Failed to send voice command to PC bridge.'));
        }
      }),
  };

  const emitStatus = (online: boolean) => {
    if (lastReportedOnline === online) return;
    lastReportedOnline = online;
    callbacks.onStatusChange?.(online);
  };

  const clearReconnect = () => {
    if (reconnectTimer !== null) {
      window.clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  };

  const scheduleReconnect = () => {
    if (disposed) return;
    clearReconnect();
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, reconnectDelayMs);
  };

  const connect = () => {
    if (disposed) return;
    clearReconnect();

    let ws: WebSocket;
    try {
      ws = new WebSocket(validUrl);
    } catch {
      emitStatus(false);
      scheduleReconnect();
      return;
    }

    socket = ws;

    let authenticated = false;
    ws.onopen = () => {
      if (disposed || socket !== ws) return;
      try {
        ws.send(JSON.stringify(handshake));
      } catch {
        ws.close();
      }
    };

    ws.onmessage = (event: MessageEvent) => {
      if (disposed || socket !== ws) return;
      if (!authenticated) {
        try {
          const auth = JSON.parse(event.data);
          if (auth.type !== 'auth_result' || auth.ok !== true) throw new Error();
          authenticated = true;
          callbacks.onBridgeReady?.(agentHandle);
          emitStatus(true);
        } catch {
          callbacks.onError?.('PC authentication failed. Verify the device token.');
          ws.close(1000, 'Authentication failed');
        }
        return;
      }
      const voiceResult = parseVoiceBridgeResult(event.data);
      if (voiceResult) {
        const pending = pendingVoiceCommands.get(voiceResult.id);
        if (pending) {
          window.clearTimeout(pending.timer);
          pendingVoiceCommands.delete(voiceResult.id);
          pending.resolve(voiceResult);
        }
        return;
      }
      const agentResult = parseAgentResultMessage(event.data);
      if (agentResult) {
        const pending = pendingCommands.get(agentResult.id);
        if (pending) {
          window.clearTimeout(pending.timer);
          pendingCommands.delete(agentResult.id);
          pending.resolve(agentResult);
        }
        return;
      }
      const parsed = parseTelemetryPayload(event.data, latest);
      if (!parsed) return;
      latest = parsed.telemetry;
      emitStatus(parsed.pcOnline);
      callbacks.onUpdate(parsed.telemetry, parsed.pcOnline, parsed.bridgeVersion);
    };

    ws.onerror = () => {
      if (disposed || socket !== ws) return;
      try {
        ws.close();
      } catch {
        // Ignore close errors while transitioning to reconnect
      }
    };

    ws.onclose = (event: CloseEvent) => {
      if (socket === ws) {
        socket = null;
      }
      rejectAllPending('PC WebSocket bridge disconnected.');
      callbacks.onBridgeReady?.(null);
      if (disposed) return;
      const code = event?.code ?? 1006;
      const reason =
        event?.reason?.trim() ||
        (code === 1006
          ? 'Tunnel unreachable or local bridge on 127.0.0.1:8765 is offline (code 1006).'
          : `WebSocket closed (code ${code}).`);
      callbacks.onError?.(reason);
      emitStatus(false);
      scheduleReconnect();
    };
  };

  connect();

  return () => {
    disposed = true;
    clearReconnect();
    rejectAllPending('PC WebSocket bridge disposed.');
    callbacks.onBridgeReady?.(null);
    if (socket) {
      const active = socket;
      socket = null;
      active.onopen = null;
      active.onmessage = null;
      active.onerror = null;
      active.onclose = null;
      try {
        active.close();
      } catch {
        // Ignore close errors on unmount
      }
    }
  };
}
