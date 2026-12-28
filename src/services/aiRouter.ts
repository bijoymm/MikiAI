/**
 * MIKI Auto-Fallback AI Router
 * ---------------------------
 * General Command Routing Order:
 *   1. Ollama 14B (Local)              — 2.5s health check / timeout
 *   2. Gemma 4 26B (Cloud Fallback)    — fast primary cloud fallback
 *   3. Gemini 3.1 Flash Lite           — secondary cloud fallback if Gemma fails/overloads
 *
 * Voice Session Routing Order:
 *   1. Gemini 4 Live                   — primary bidirectional voice model
 *   2. Gemini 2.5 Flash Native Audio   — backup voice model
 */

import { generateMikiReply } from '../utils/mikiLogic';
import { redactSecrets } from './security';
import type { DesktopModelReply } from '../types/mikiDesktop';

import { CLOUD_FALLBACK_ENDPOINT, fetchWithWorkerAuth } from './workerClient';
export { CLOUD_FALLBACK_ENDPOINT };
export const OLLAMA_HEALTH_TIMEOUT_MS = 2500;
export const CLOUD_FALLBACK_TIMEOUT_MS = 15000;

export const AI_ROUTER_CONFIG = {
  ollamaBaseUrl: 'http://localhost:11434',
  ollamaModel: 'qwen2.5:14b',
  gemmaCloudEndpoint: CLOUD_FALLBACK_ENDPOINT,
  geminiFlashLiteEndpoint: '/api/miki/gemini-3-1-flash-lite',
  geminiLiveVoiceEndpoint: '/api/miki/voice-live',
  geminiFlashAudioBackupEndpoint: '/api/miki/voice-flash-backup',
} as const;

export type RoutedProviderId =
  | 'ollama-14b'
  | 'gemma-4-26b'
  | 'gemini-3-1-flash-lite'
  | 'gemini-4-live'
  | 'gemini-2-5-flash-native-audio';

export interface RouteAttempt {
  providerId: RoutedProviderId;
  providerLabel: string;
  ok: boolean;
  reason?: string;
}

export interface RouteResult {
  reply: string;
  completed?: boolean;
  providerId: RoutedProviderId;
  providerUsed: string;
  usedFallback: boolean;
  localPcOnline: boolean;
  attempts: RouteAttempt[];
}

export interface RouterContextSummary {
  activeAgents: number;
  openTasks: number;
  primaryModel?: string;
}

export interface RouterOptions {
  /** Current known local PC / Ollama bridge availability (mock mode). */
  localPcOnline: boolean;
  /** Set true to simulate Gemma 4 26B overload and verify secondary fallback. */
  simulateGemmaOverload?: boolean;
  /** Set true to simulate Gemini 4 Live outage and verify backup voice routing. */
  simulateVoicePrimaryFailure?: boolean;
  /** Optional custom adapters for unit tests or live backend wiring. */
  adapters?: {
    checkOllamaHealth?: (timeoutMs: number) => Promise<boolean>;
    callOllama?: (prompt: string, context: RouterContextSummary) => Promise<string>;
    callGemma26b?: (prompt: string, context: RouterContextSummary) => Promise<string | CloudFallbackResponse>;
    callGeminiFlashLite?: (prompt: string, context: RouterContextSummary) => Promise<string>;
    callGeminiLiveVoice?: (prompt: string, context: RouterContextSummary) => Promise<string>;
    callGeminiFlashAudioBackup?: (prompt: string, context: RouterContextSummary) => Promise<string>;
  };
  /** Set true only when running against a real local PC + cloud proxy backend. */
  useLiveEndpoints?: boolean;
  runDesktopAgent?: (prompt: string) => Promise<RouteResult | undefined>;
}

export type DesktopAgentDecision =
  | { type: 'tool'; name: string; args: Record<string, unknown> }
  | { type: 'final'; answer: string };

export function parseDesktopAgentDecision(raw: string): DesktopAgentDecision {
  const parsed: unknown = JSON.parse(raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, '$1'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid agent response.');
  if ('type' in parsed && parsed.type === 'final' && 'answer' in parsed && typeof parsed.answer === 'string' && parsed.answer.trim()) {
    return { type: 'final', answer: parsed.answer.trim() };
  }
  if ('type' in parsed && parsed.type === 'tool' && 'name' in parsed && typeof parsed.name === 'string' &&
      'args' in parsed && parsed.args && typeof parsed.args === 'object' && !Array.isArray(parsed.args)) {
    return { type: 'tool', name: parsed.name, args: parsed.args as Record<string, unknown> };
  }
  throw new Error('Invalid agent decision.');
}

export async function routeDesktopAgentTurn(
  generate: (prompt: string, options: { json: boolean; preferred: DesktopModelReply['provider'] }) => Promise<DesktopModelReply>,
  prompt: string,
  preferred: DesktopModelReply['provider'],
): Promise<{ decision: DesktopAgentDecision; model: DesktopModelReply }> {
  const safePrompt = redactSecrets(prompt).redacted;
  const model = await generate(safePrompt, { json: true, preferred });
  try {
    return { decision: parseDesktopAgentDecision(model.text), model };
  } catch {
    const retry = await generate(safePrompt + '\nReturn exactly one valid JSON object in the required format.', {
      json: true,
      preferred: model.provider === 'gemini' ? 'ollama' : 'gemini',
    });
    return { decision: parseDesktopAgentDecision(retry.text), model: retry };
  }
}

/**
 * Checks whether local Ollama 14B is reachable within the given timeout (default 2500ms).
 * Uses AbortController so an offline PC never stalls user commands.
 */
export async function checkLocalOllamaHealth(
  timeoutMs: number = OLLAMA_HEALTH_TIMEOUT_MS,
  baseUrl: string = AI_ROUTER_CONFIG.ollamaBaseUrl
): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl}/api/tags`, {
      method: 'GET',
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export interface CloudFallbackResponse {
  reply: string;
  providerUsed: string;
}

export interface CloudFallbackOptions {
  useSearch?: boolean;
  useUrlContext?: boolean;
  preferredModel?: string;
  preferredProvider?: string;
  taskRole?: string;
}

/**
 * Calls the cloud fallback Worker endpoint with POST { prompt: userCommand }
 * (plus optional useSearch: true for live Google Search grounding,
 * useUrlContext: true for full-page reading, preferredModel, preferredProvider,
 * and taskRole so a configured backend/Worker can dispatch to Gemini, OpenAI,
 * Anthropic, DeepSeek, Groq, or OpenRouter using server-side secrets)
 * and reads { reply, providerUsed } from the JSON response.
 */
export async function callCloudFallback(
  userCommand: string,
  timeoutMs: number = CLOUD_FALLBACK_TIMEOUT_MS,
  endpoint: string = CLOUD_FALLBACK_ENDPOINT,
  options?: CloudFallbackOptions
): Promise<CloudFallbackResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const safePrompt = redactSecrets(userCommand).redacted;
  const bodyPayload: Record<string, unknown> = { prompt: safePrompt };
  if (options?.useSearch) {
    bodyPayload.useSearch = true;
  }
  if (options?.useUrlContext) {
    bodyPayload.useUrlContext = true;
  }
  if (options?.preferredModel) {
    bodyPayload.preferredModel = options.preferredModel;
  }
  if (options?.preferredProvider) {
    bodyPayload.preferredProvider = options.preferredProvider;
  }
  if (options?.taskRole) {
    bodyPayload.taskRole = options.taskRole;
  }
  try {
    const res = await fetchWithWorkerAuth(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(bodyPayload),
      signal: controller.signal,
    });
    if (!res.ok) {
      if (res.status === 401 || res.status === 403) throw new Error('Sign in with the authorized operator account.');
      throw new Error(`Cloud fallback HTTP ${res.status}`);
    }
    const data = (await res.json()) as (Partial<CloudFallbackResponse> & { model?: string; text?: string }) | null;
    if (data && !data.reply && typeof data.text === 'string') data.reply = data.text;
    if (!data || typeof data.reply !== 'string' || !data.reply.trim()) {
      throw new Error('Cloud fallback returned an empty or invalid reply');
    }
    const providerUsed =
      typeof data.providerUsed === 'string' && data.providerUsed.trim()
        ? data.providerUsed.trim()
        : typeof data.model === 'string' && data.model.trim() ? data.model.trim() : 'Cloud Worker';
    return {
      reply: data.reply,
      providerUsed,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Routes a general text command through:
 *   Ollama 14B (Local) -> Gemma 4 26B (Cloud Fallback) -> Gemini 3.1 Flash Lite (Cloud Fallback)
 */
export async function routeGeneralCommand(
  prompt: string,
  context: RouterContextSummary,
  options: RouterOptions
): Promise<RouteResult> {
  const desktop = await options.runDesktopAgent?.(prompt);
  if (desktop) return desktop;
  const attempts: RouteAttempt[] = [];
  let localReachable = options.localPcOnline;

  const healthCheck =
    options.adapters?.checkOllamaHealth ??
    (options.useLiveEndpoints
      ? (ms: number) => checkLocalOllamaHealth(ms)
      : async () => options.localPcOnline);

  const callOllama =
    options.adapters?.callOllama ??
    (async (text: string, ctx: RouterContextSummary) =>
      generateMikiReply(text, {
        activeAgents: ctx.activeAgents,
        openTasks: ctx.openTasks,
        primaryModel: 'Ollama 14B (Local)',
      }));

  const callGemma26b =
    options.adapters?.callGemma26b
      ? async (text: string, ctx: RouterContextSummary): Promise<CloudFallbackResponse> => {
          const result = await options.adapters!.callGemma26b!(text, ctx);
          return typeof result === 'string' ? { reply: result, providerUsed: 'Gemma 4 26B (Cloud Fallback)' } : result;
        }
      : async (text: string): Promise<CloudFallbackResponse> => {
          if (options.simulateGemmaOverload) {
            throw new Error('Gemma 4 26B temporarily overloaded');
          }
          return callCloudFallback(text);
        };

  const callGeminiFlashLite =
    options.adapters?.callGeminiFlashLite ??
    (async (text: string, ctx: RouterContextSummary) =>
      generateMikiReply(text, {
        activeAgents: ctx.activeAgents,
        openTasks: ctx.openTasks,
        primaryModel: 'Gemini 3.1 Flash Lite (Cloud Fallback)',
      }));

  // 1. Try local Ollama 14B with a short 2.5s health check / timeout
  try {
    localReachable = await healthCheck(OLLAMA_HEALTH_TIMEOUT_MS);
    if (!localReachable) {
      throw new Error('Local PC / Ollama 14B unreachable');
    }
    if (options.useLiveEndpoints && !options.adapters?.callOllama) throw new Error('No local model adapter.');
    const reply = await callOllama(prompt, context);
    if (!reply.trim()) throw new Error('Empty local model response.');
    attempts.push({
      providerId: 'ollama-14b',
      providerLabel: 'Ollama 14B (Local)',
      ok: true,
    });
    return {
      reply,
      providerId: 'ollama-14b',
      providerUsed: 'Ollama 14B (Local)',
      usedFallback: false,
      localPcOnline: true,
      attempts,
    };
  } catch (err) {
    localReachable = false;
    attempts.push({
      providerId: 'ollama-14b',
      providerLabel: 'Ollama 14B (Local)',
      ok: false,
      reason: err instanceof Error ? err.message : 'Local bridge timeout',
    });
  }

  // 2. Fallback to cloud Worker endpoint (Gemma 4 26B / Gemini fallback handled server-side)
  try {
    const cloudResult = await callGemma26b(prompt, context);
    const lowerProvider = cloudResult.providerUsed.toLowerCase();
    const providerId: RoutedProviderId =
      lowerProvider.includes('flash lite') || lowerProvider.includes('gemini')
        ? 'gemini-3-1-flash-lite'
        : 'gemma-4-26b';
    attempts.push({
      providerId,
      providerLabel: cloudResult.providerUsed,
      ok: true,
    });
    return {
      reply: cloudResult.reply,
      providerId,
      providerUsed: cloudResult.providerUsed,
      usedFallback: true,
      localPcOnline: localReachable,
      attempts,
    };
  } catch (err) {
    attempts.push({
      providerId: 'gemma-4-26b',
      providerLabel: 'Gemma 4 26B (Cloud Fallback)',
      ok: false,
      reason: err instanceof Error ? err.message : 'Cloud fallback unavailable',
    });
  }

  // 3. Secondary cloud fallback to Gemini 3.1 Flash Lite
  if (options.useLiveEndpoints && !options.adapters?.callGeminiFlashLite) {
    throw new Error(attempts.at(-1)?.reason || 'Cloud Worker unavailable.');
  }
  const reply = await callGeminiFlashLite(prompt, context);
  attempts.push({
    providerId: 'gemini-3-1-flash-lite',
    providerLabel: 'Gemini 3.1 Flash Lite (Cloud Fallback)',
    ok: true,
  });
  return {
    reply,
    providerId: 'gemini-3-1-flash-lite',
    providerUsed: 'Gemini 3.1 Flash Lite (Cloud Fallback)',
    usedFallback: true,
    localPcOnline: localReachable,
    attempts,
  };
}

/**
 * Routes voice sessions through:
 *   Gemini 4 Live (Primary) -> Gemini 2.5 Flash Native Audio (Backup)
 */
export async function routeVoiceCommand(
  prompt: string,
  context: RouterContextSummary,
  options: RouterOptions
): Promise<RouteResult> {
  const attempts: RouteAttempt[] = [];

  const callPrimary =
    options.adapters?.callGeminiLiveVoice ??
    (async (text: string, ctx: RouterContextSummary) => {
      if (options.simulateVoicePrimaryFailure) {
        throw new Error('Gemini 4 Live temporarily unavailable');
      }
      return generateMikiReply(text, {
        activeAgents: ctx.activeAgents,
        openTasks: ctx.openTasks,
        primaryModel: 'Gemini 4 Live',
      });
    });

  const callBackup =
    options.adapters?.callGeminiFlashAudioBackup ??
    (async (text: string, ctx: RouterContextSummary) =>
      generateMikiReply(text, {
        activeAgents: ctx.activeAgents,
        openTasks: ctx.openTasks,
        primaryModel: 'Gemini 2.5 Flash Native Audio (Backup)',
      }));

  try {
    const reply = await callPrimary(prompt, context);
    attempts.push({
      providerId: 'gemini-4-live',
      providerLabel: 'Gemini 4 Live',
      ok: true,
    });
    return {
      reply,
      providerId: 'gemini-4-live',
      providerUsed: 'Gemini 4 Live',
      usedFallback: false,
      localPcOnline: options.localPcOnline,
      attempts,
    };
  } catch (err) {
    attempts.push({
      providerId: 'gemini-4-live',
      providerLabel: 'Gemini 4 Live',
      ok: false,
      reason: err instanceof Error ? err.message : 'Primary voice unavailable',
    });
  }

  const reply = await callBackup(prompt, context);
  attempts.push({
    providerId: 'gemini-2-5-flash-native-audio',
    providerLabel: 'Gemini 2.5 Flash Native Audio (Backup)',
    ok: true,
  });
  return {
    reply,
    providerId: 'gemini-2-5-flash-native-audio',
    providerUsed: 'Gemini 2.5 Flash Native Audio (Backup)',
    usedFallback: true,
    localPcOnline: options.localPcOnline,
    attempts,
  };
}
