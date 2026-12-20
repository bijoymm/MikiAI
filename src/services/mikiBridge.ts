/**
 * MIKI Integration Bridge Layer (Mock / Ready for Real Backends)
 * --------------------------------------------------------------
 * Swap each method's mock implementation with your real endpoints when ready:
 *
 * 1. Local Python WebSocket Bridge (CPU/RAM/Disk/GPU & local app control):
 *    const ws = new WebSocket(MIKI_ENDPOINTS.pythonBridgeWs);
 *    ws.onmessage = (event) => onTelemetry(JSON.parse(event.data));
 *
 * 2. Ollama 14B (Local LLM inference):
 *    fetch(`${MIKI_ENDPOINTS.ollamaBaseUrl}/api/chat`, { method: 'POST', ... });
 *
 * 3. Gemini Live API / Gemini 2.5 Flash Audio:
 *    Stream microphone PCM frames via a server-side proxy route (/api/live)
 *    or authenticated WebSocket relay so API keys stay server-side.
 *
 * 4. Supabase (Persistent memories, tasks, workflows, conversation logs):
 *    supabase.from('memories').select('*').order('updated_at', { ascending: false });
 */

import type { SystemTelemetry } from '../types/miki';
import { stepMockTelemetry } from '../utils/mikiLogic';

export const MIKI_ENDPOINTS = {
  pythonBridgeWs: 'ws://localhost:8765/telemetry',
  pythonControlHttp: 'http://localhost:8765/control',
  ollamaBaseUrl: 'http://localhost:11434',
  geminiLiveRelay: '/api/miki/voice-live',
  supabaseSchema: 'public.{memories,tasks,workflows,conversations}',
} as const;

export interface BridgeConnectionSpec {
  id: 'supabase' | 'python-ws' | 'ollama' | 'gemini-live';
  name: string;
  endpoint: string;
  status: 'Mock Mode' | 'Ready to Bind';
  purpose: string;
}

export const BRIDGE_CONNECTIONS: BridgeConnectionSpec[] = [
  {
    id: 'python-ws',
    name: 'Local Python WebSocket Bridge',
    endpoint: MIKI_ENDPOINTS.pythonBridgeWs,
    status: 'Mock Mode',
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
    status: 'Mock Mode',
    purpose: 'Cloud sync for memories, tasks, logs, and conversation history.',
  },
];

/**
 * Subscribes to system telemetry updates.
 * Currently emits smooth mock telemetry every 3 seconds; replace the interval
 * with a WebSocket connection to MIKI_ENDPOINTS.pythonBridgeWs later.
 */
export function subscribeSystemTelemetry(
  initial: SystemTelemetry,
  onUpdate: (next: SystemTelemetry) => void
): () => void {
  let tick = 1;
  let latest = initial;

  // FUTURE REAL BRIDGE:
  // const ws = new WebSocket(MIKI_ENDPOINTS.pythonBridgeWs);
  // ws.onmessage = (e) => onUpdate(JSON.parse(e.data));
  // return () => ws.close();

  const timer = window.setInterval(() => {
    tick += 1;
    latest = stepMockTelemetry(latest, tick);
    onUpdate(latest);
  }, 3000);

  return () => window.clearInterval(timer);
}
