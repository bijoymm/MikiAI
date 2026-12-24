/**
 * MIKI Multi-Model Health Probing & Real Usage Tracking (Phase 4)
 * ---------------------------------------------------------------
 * Probes real endpoints (Local Ollama, Cloud Fallback Worker) with strict
 * timeouts and records real latency & outcome stats. Never fabricates green
 * dots or synthetic latencies for unconfigured providers like Groq/OpenRouter.
 */

import type { LlmProvider, ModelUsageEntry } from '../types/miki';
import { AI_ROUTER_CONFIG, CLOUD_FALLBACK_ENDPOINT } from './aiRouter';
import { sanitizeExternalUrl } from './security';

export const MAX_USAGE_ENTRIES = 100;
export const STORAGE_KEY_MODEL_USAGE = 'miki.modelUsage.v1';

export interface ProviderProbeResult {
  providerId: string;
  status: LlmProvider['status'];
  latencyMs: number;
  detail: string;
  probedAt: string;
}

export interface ExtendedProviderSpec {
  id: string;
  name: string;
  host: LlmProvider['host'];
  contextWindow: string;
  roleLabel: string;
  requiresServerProxy: boolean;
  configuredHint: string;
}

export const MULTI_MODEL_SPECS: ExtendedProviderSpec[] = [
  {
    id: 'ollama',
    name: 'Ollama 14B',
    host: 'Local',
    contextWindow: '32K',
    roleLabel: 'Local Primary',
    requiresServerProxy: false,
    configuredHint: AI_ROUTER_CONFIG.ollamaBaseUrl,
  },
  {
    id: 'gemma-26b',
    name: 'Gemma 4 26B',
    host: 'Cloud',
    contextWindow: '128K',
    roleLabel: 'Worker Fallback',
    requiresServerProxy: true,
    configuredHint: CLOUD_FALLBACK_ENDPOINT,
  },
  {
    id: 'gemini-flash-lite',
    name: 'Gemini 3.1 Flash Lite',
    host: 'Cloud',
    contextWindow: '1M',
    roleLabel: 'Fast Backup',
    requiresServerProxy: true,
    configuredHint: 'Cloud Worker / Server Proxy',
  },
  {
    id: 'groq-llama',
    name: 'Groq (Llama 3.3)',
    host: 'Cloud',
    contextWindow: '128K',
    roleLabel: 'Speed Proxy',
    requiresServerProxy: true,
    configuredHint: 'GROQ_API_KEY (server/worker only)',
  },
  {
    id: 'openrouter',
    name: 'OpenRouter Multi',
    host: 'Cloud',
    contextWindow: '200K',
    roleLabel: 'Optional Proxy',
    requiresServerProxy: true,
    configuredHint: 'OPENROUTER_API_KEY (server/worker only)',
  },
];

function nowTimeLabel(): string {
  return new Date().toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

/**
 * Probes a single endpoint URL with GET/HEAD and measures real round-trip latency.
 * Returns status: 'offline' when unreachable/timeout — never fakes success.
 */
export async function probeHttpEndpoint(
  providerId: string,
  url: string,
  timeoutMs: number = 3000,
  fetchImpl: typeof fetch = fetch
): Promise<ProviderProbeResult> {
  const safeUrl = sanitizeExternalUrl(url);
  if (!safeUrl) {
    return {
      providerId,
      status: 'offline',
      latencyMs: 0,
      detail: 'Invalid endpoint URL scheme',
      probedAt: nowTimeLabel(),
    };
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const res = await fetchImpl(safeUrl, {
      method: 'GET',
      signal: controller.signal,
    });
    const latencyMs = Math.max(1, Date.now() - started);
    if (res.ok || res.status === 405) {
      return {
        providerId,
        status: latencyMs > 1800 ? 'latency' : 'connected',
        latencyMs,
        detail: res.status === 405 ? 'Reachable (POST endpoint)' : `HTTP ${res.status}`,
        probedAt: nowTimeLabel(),
      };
    }
    return {
      providerId,
      status: 'offline',
      latencyMs,
      detail: `HTTP ${res.status}`,
      probedAt: nowTimeLabel(),
    };
  } catch (err) {
    return {
      providerId,
      status: 'offline',
      latencyMs: 0,
      detail: err instanceof Error && err.name === 'AbortError' ? 'Timeout' : 'Unreachable / CORS',
      probedAt: nowTimeLabel(),
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function probeAllConfiguredProviders(
  providers: LlmProvider[],
  options?: {
    fetchImpl?: typeof fetch;
    ollamaUrl?: string;
    cloudWorkerUrl?: string;
  }
): Promise<ProviderProbeResult[]> {
  const fetchImpl = options?.fetchImpl ?? fetch;
  const ollamaUrl = `${options?.ollamaUrl ?? AI_ROUTER_CONFIG.ollamaBaseUrl}/api/tags`;
  const workerUrl = options?.cloudWorkerUrl ?? CLOUD_FALLBACK_ENDPOINT + '/health';

  const jobs = providers.map(async (provider): Promise<ProviderProbeResult> => {
    const id = provider.id.toLowerCase();
    if (id.includes('ollama')) {
      return probeHttpEndpoint(provider.id, ollamaUrl, 2500, fetchImpl);
    }
    if (id.includes('gemma') || id.includes('worker') || id.includes('cloud')) {
      return probeHttpEndpoint(provider.id, workerUrl, 4500, fetchImpl);
    }
    return {
      providerId: provider.id,
      status: 'standby',
      latencyMs: 0,
      detail: 'Routed via Cloud Worker / Gemini Live',
      probedAt: nowTimeLabel(),
    };
  });

  return Promise.all(jobs);
}

export function applyProbeResultsToProviders(
  providers: LlmProvider[],
  results: ProviderProbeResult[]
): LlmProvider[] {
  const map = new Map(results.map((r) => [r.providerId, r]));
  return providers.map((p) => {
    const probe = map.get(p.id);
    if (!probe) return p;
    return {
      ...p,
      status: probe.status,
      latencyMs: probe.latencyMs,
    };
  });
}

export function recordModelUsageEntry(input: {
  providerId: string;
  providerLabel: string;
  promptChars: number;
  latencyMs: number;
  ok: boolean;
  error?: string;
}): ModelUsageEntry {
  return {
    id: `use-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    providerId: input.providerId,
    providerLabel: input.providerLabel,
    promptChars: Math.max(0, Math.round(input.promptChars)),
    latencyMs: Math.max(0, Math.round(input.latencyMs)),
    ok: input.ok,
    error: input.error,
    timestamp: nowTimeLabel(),
  };
}

export function summarizeModelUsage(entries: ModelUsageEntry[]): {
  totalCalls: number;
  successRate: number;
  avgLatencyMs: number;
} {
  if (entries.length === 0) {
    return { totalCalls: 0, successRate: 0, avgLatencyMs: 0 };
  }
  const okCalls = entries.filter((e) => e.ok);
  const successRate = Math.round((okCalls.length / entries.length) * 100);
  const latencyEntries = okCalls.filter((e) => e.latencyMs > 0);
  const avgLatencyMs =
    latencyEntries.length > 0
      ? Math.round(
          latencyEntries.reduce((sum, e) => sum + e.latencyMs, 0) / latencyEntries.length
        )
      : 0;
  return { totalCalls: entries.length, successRate, avgLatencyMs };
}

export function loadLocalModelUsage(): ModelUsageEntry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_MODEL_USAGE);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as ModelUsageEntry[]).slice(0, MAX_USAGE_ENTRIES) : [];
  } catch {
    return [];
  }
}

export function saveLocalModelUsage(entries: ModelUsageEntry[]): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY_MODEL_USAGE,
      JSON.stringify(entries.slice(0, MAX_USAGE_ENTRIES))
    );
  } catch {
    // Ignore storage quota errors
  }
}
