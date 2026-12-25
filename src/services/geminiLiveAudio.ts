/**
 * Gemini 4 Live Native Audio WebSocket Client
 * -------------------------------------------
 * Streams live 16kHz PCM mono microphone audio as `realtimeInput.audio`
 * over wss://miki-cloud-fallback.mavxon.workers.dev/live?voice=Aoede|Charon
 * and plays back incoming 24kHz PCM audio seamlessly using the Web Audio API.
 */

import { getWorkerAccessToken } from './workerClient';
import type { VoiceState } from '../types/miki';
import {
  detectDirectAppControlIntent,
  type DirectAppControlIntent,
} from './agentDispatcher';
import {
  detectVoiceLockCommand,
  type VoiceLockCommand,
} from './voiceLock';

export type MikiVoiceGender = 'female' | 'male';
export type GeminiLiveVoiceName = 'Aoede' | 'Charon';

export const VOICE_NAME_BY_GENDER: Record<MikiVoiceGender, GeminiLiveVoiceName> = {
  female: 'Aoede',
  male: 'Charon',
};

export const GEMINI_LIVE_WS_BASE =
  'wss://miki-cloud-fallback.mavxon.workers.dev/live';
export const STORAGE_KEY_VOICE_GENDER = 'miki.voiceGender';

export const INPUT_SAMPLE_RATE = 16000;
export const OUTPUT_SAMPLE_RATE = 24000;

export function buildGeminiLiveWsUrl(
  gender: MikiVoiceGender,
  baseUrl: string = GEMINI_LIVE_WS_BASE
): string {
  const voice = VOICE_NAME_BY_GENDER[gender];
  const sep = baseUrl.includes('?') ? '&' : '?';
  return `${baseUrl}${sep}voice=${encodeURIComponent(voice)}`;
}

export function loadVoiceGender(): MikiVoiceGender {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY_VOICE_GENDER);
    return saved === 'male' ? 'male' : 'female';
  } catch {
    return 'female';
  }
}

export function saveVoiceGender(gender: MikiVoiceGender): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_VOICE_GENDER, gender);
  } catch {
    // Ignore storage quota or privacy-mode errors
  }
}

export const MIC_NEAR_ZERO_RMS_THRESHOLD = 0.0015;
export const MIC_SPEECH_RMS_THRESHOLD = 0.012;
export const MIC_SILENCE_WARN_MS = 3000;
export const MIC_RMS_REPORT_INTERVAL_MS = 1000;
export const MIC_SOFT_GAIN = 1.8;
export const MIC_GAIN_BOOST_CEILING = 0.25;
export const SPEECH_LOG_THROTTLE_MS = 4000;

/**
 * Formats a compact live mic-level readout string for the voice status bar / feed.
 */
export function formatMicLevelLabel(
  rms: number,
  threshold: number = MIC_SPEECH_RMS_THRESHOLD
): string {
  const safeRms = Number.isFinite(rms) && rms >= 0 ? rms : 0;
  const status = safeRms >= threshold ? 'ACTIVE' : 'SILENT';
  return `Mic RMS: ${safeRms.toFixed(2)} (${status})`;
}

/**
 * Computes RMS amplitude of a Float32 PCM buffer, safely ignoring non-finite values.
 */
export function computeRms(input: Float32Array): number {
  if (input.length === 0) return 0;
  let sumSq = 0;
  let validCount = 0;
  for (let i = 0; i < input.length; i += 1) {
    const sample = input[i];
    if (!Number.isFinite(sample)) continue;
    sumSq += sample * sample;
    validCount += 1;
  }
  return validCount > 0 ? Math.sqrt(sumSq / validCount) : 0;
}

/**
 * Applies a gentle software gain (default 1.8x, clamped to [-1, 1]) only when
 * signal is quiet-to-moderate so normal speech reaches Gemini Live VAD cleanly
 * without clipping loud audio. Also sanitizes any NaN/Infinity samples to 0.
 */
export function applyGentleMicGain(
  input: Float32Array,
  rms: number,
  gain: number = MIC_SOFT_GAIN
): Float32Array {
  const shouldBoost =
    Number.isFinite(rms) && rms > 0.0005 && rms < MIC_GAIN_BOOST_CEILING;
  const multiplier = shouldBoost ? gain : 1;
  const output = new Float32Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    const raw = input[i];
    if (!Number.isFinite(raw)) {
      output[i] = 0;
      continue;
    }
    output[i] = Math.max(-1, Math.min(1, raw * multiplier));
  }
  return output;
}

/**
 * Downsamples Float32 PCM audio to the target sample rate using linear averaging.
 * Guards against invalid sample rates and non-finite samples so NaN buffers never occur.
 */
export function downsampleFloat32(
  input: Float32Array,
  inputSampleRate: number,
  outputSampleRate: number
): Float32Array {
  if (input.length === 0) {
    return input;
  }
  if (
    !Number.isFinite(inputSampleRate) ||
    inputSampleRate <= 0 ||
    !Number.isFinite(outputSampleRate) ||
    outputSampleRate <= 0 ||
    inputSampleRate === outputSampleRate
  ) {
    const clean = new Float32Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      clean[i] = Number.isFinite(input[i]) ? input[i] : 0;
    }
    return clean;
  }
  const ratio = inputSampleRate / outputSampleRate;
  const newLength = Math.max(1, Math.round(input.length / ratio));
  const result = new Float32Array(newLength);
  let offsetResult = 0;
  let offsetBuffer = 0;

  while (offsetResult < result.length) {
    const nextOffsetBuffer = Math.min(
      input.length,
      Math.round((offsetResult + 1) * ratio)
    );
    let accum = 0;
    let count = 0;
    for (let i = offsetBuffer; i < nextOffsetBuffer; i += 1) {
      const sample = input[i];
      if (!Number.isFinite(sample)) continue;
      accum += sample;
      count += 1;
    }
    result[offsetResult] = count > 0 ? accum / count : 0;
    offsetResult += 1;
    offsetBuffer = nextOffsetBuffer;
  }
  return result;
}

/**
 * Converts normalized Float32 samples (-1..1) into 16-bit signed linear PCM.
 */
export function float32ToInt16Pcm(input: Float32Array): Int16Array {
  const output = new Int16Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    const raw = input[i];
    const s = Number.isFinite(raw) ? Math.max(-1, Math.min(1, raw)) : 0;
    output[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return output;
}

/**
 * Converts 16-bit signed linear PCM samples back into Float32 (-1..1).
 */
export function int16PcmToFloat32(input: Int16Array): Float32Array {
  const output = new Float32Array(input.length);
  for (let i = 0; i < input.length; i += 1) {
    output[i] = input[i] / 0x8000;
  }
  return output;
}

export function bytesToBase64(bytes: Uint8Array): string {
  if (typeof btoa === 'function') {
    let binary = '';
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
      const slice = bytes.subarray(i, i + chunkSize);
      binary += String.fromCharCode(...slice);
    }
    return btoa(binary);
  }
  return Buffer.from(bytes).toString('base64');
}

export function base64ToBytes(base64: string): Uint8Array {
  if (typeof atob === 'function') {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  }
  return new Uint8Array(Buffer.from(base64, 'base64'));
}

export function buildRealtimeAudioChunkMessage(base64Pcm: string) {
  return {
    realtimeInput: {
      audio: {
        mimeType: `audio/pcm;rate=${INPUT_SAMPLE_RATE}`,
        data: base64Pcm,
      },
    },
  };
}

export function buildClientTextTurnMessage(text: string) {
  return {
    clientContent: {
      turns: [
        {
          role: 'user',
          parts: [{ text }],
        },
      ],
      turnComplete: true,
    },
  };
}

export interface ParsedLiveToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface LiveToolResponseItem {
  id: string;
  name: string;
  response: Record<string, unknown>;
}

export function buildToolResponseMessage(responses: LiveToolResponseItem[]) {
  return {
    toolResponse: {
      functionResponses: responses.map((r) => ({
        id: r.id,
        name: r.name,
        response: r.response,
      })),
    },
  };
}

export interface ParsedLiveServerMessage {
  audioChunksBase64: string[];
  transcriptText: string | null;
  inputTranscript: string | null;
  outputTranscript: string | null;
  toolCalls: ParsedLiveToolCall[];
  interrupted: boolean;
  turnComplete: boolean;
  setupComplete: boolean;
  workerClose: { code?: number; reason?: string } | null;
  closeEvent: boolean;
  nonAudioEvents: string[];
  errorMessage: string | null;
}

interface RawLivePart {
  text?: unknown;
  inlineData?: {
    mimeType?: unknown;
    data?: unknown;
  };
}

interface RawLiveMessage {
  type?: unknown;
  code?: unknown;
  reason?: unknown;
  setupComplete?: unknown;
  workerClose?: unknown;
  workerStatus?: unknown;
  workerError?: unknown;
  error?: { message?: unknown } | unknown;
  toolCall?: {
    functionCalls?: unknown;
  };
  serverContent?: {
    interrupted?: unknown;
    turnComplete?: unknown;
    generationComplete?: unknown;
    inputTranscription?: { text?: unknown };
    outputTranscription?: { text?: unknown };
    modelTurn?: {
      parts?: unknown;
    };
  };
}

/**
 * Extracts 24kHz PCM audio chunks, transcripts, and lifecycle flags from a
 * Gemini Live WebSocket server JSON payload.
 */
export function parseLiveServerMessage(
  raw: unknown
): ParsedLiveServerMessage | null {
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

  const msg = payload as RawLiveMessage;
  const audioChunksBase64: string[] = [];
  const textParts: string[] = [];

  const parts = msg.serverContent?.modelTurn?.parts;
  if (Array.isArray(parts)) {
    for (const part of parts as RawLivePart[]) {
      const inline = part?.inlineData;
      if (inline && typeof inline.data === 'string' && inline.data.length > 0) {
        const mime =
          typeof inline.mimeType === 'string' ? inline.mimeType.toLowerCase() : '';
        if (!mime || mime.startsWith('audio/pcm')) {
          audioChunksBase64.push(inline.data);
        }
      }
      if (typeof part?.text === 'string' && part.text.trim()) {
        textParts.push(part.text.trim());
      }
    }
  }

  const inputTranscript =
    typeof msg.serverContent?.inputTranscription?.text === 'string'
      ? msg.serverContent.inputTranscription.text.trim() || null
      : null;

  const outputTranscript =
    typeof msg.serverContent?.outputTranscription?.text === 'string'
      ? msg.serverContent.outputTranscription.text.trim() || null
      : null;

  const errorObj = msg.error as { message?: unknown } | undefined;
  const workerErrorMessage =
    typeof msg.workerError === 'string' && msg.workerError.trim()
      ? msg.workerError.trim()
      : null;
  const errorMessage =
    typeof errorObj?.message === 'string'
      ? errorObj.message
      : typeof msg.error === 'string'
        ? msg.error
        : workerErrorMessage;

  const workerStatus =
    typeof msg.workerStatus === 'string' && msg.workerStatus.trim()
      ? msg.workerStatus.trim()
      : null;

  const isWorkerClose = msg.type === 'workerClose' || Boolean(msg.workerClose);
  const workerCloseObj =
    msg.workerClose && typeof msg.workerClose === 'object'
      ? (msg.workerClose as { code?: unknown; reason?: unknown })
      : null;
  const workerClose = isWorkerClose
    ? {
        code:
          typeof workerCloseObj?.code === 'number'
            ? workerCloseObj.code
            : typeof msg.code === 'number'
              ? msg.code
              : undefined,
        reason:
          typeof workerCloseObj?.reason === 'string'
            ? workerCloseObj.reason
            : typeof msg.reason === 'string'
              ? msg.reason
              : undefined,
      }
    : null;

  const toolCalls: ParsedLiveToolCall[] = [];
  const rawCalls = msg.toolCall?.functionCalls;
  if (Array.isArray(rawCalls)) {
    for (const rawCall of rawCalls) {
      if (!rawCall || typeof rawCall !== 'object') continue;
      const callObj = rawCall as {
        id?: unknown;
        name?: unknown;
        args?: unknown;
      };
      if (typeof callObj.name === 'string' && callObj.name.trim()) {
        toolCalls.push({
          id:
            typeof callObj.id === 'string' && callObj.id.trim()
              ? callObj.id
              : `call-${toolCalls.length + 1}`,
          name: callObj.name.trim(),
          args:
            callObj.args && typeof callObj.args === 'object'
              ? (callObj.args as Record<string, unknown>)
              : {},
        });
      }
    }
  }

  const closeEvent = msg.type === 'close';
  const nonAudioEvents: string[] = [];
  if (workerStatus) nonAudioEvents.push(`workerStatus(${workerStatus})`);
  if (msg.setupComplete) nonAudioEvents.push('setupComplete');
  if (toolCalls.length > 0) {
    nonAudioEvents.push(
      `toolCall(${toolCalls.map((c) => c.name).join(',')})`
    );
  }
  if (msg.serverContent?.turnComplete) nonAudioEvents.push('serverContent.turnComplete');
  if (msg.serverContent?.generationComplete) nonAudioEvents.push('serverContent.generationComplete');
  if (msg.serverContent?.interrupted) nonAudioEvents.push('serverContent.interrupted');
  if (inputTranscript) nonAudioEvents.push(`inputTranscription("${inputTranscript}")`);
  if (outputTranscript) nonAudioEvents.push(`outputTranscription("${outputTranscript}")`);
  if (errorMessage) nonAudioEvents.push(`error(${errorMessage})`);
  if (workerClose) {
    nonAudioEvents.push(
      `workerClose(code=${workerClose.code ?? 'n/a'}, reason=${workerClose.reason ?? 'n/a'})`
    );
  }
  if (closeEvent) {
    nonAudioEvents.push(
      `close(code=${typeof msg.code === 'number' ? msg.code : 'n/a'}, reason=${typeof msg.reason === 'string' ? msg.reason : 'n/a'})`
    );
  }
  if (nonAudioEvents.length === 0 && audioChunksBase64.length === 0) {
    const keys = Object.keys(payload as Record<string, unknown>);
    if (keys.length > 0) {
      nonAudioEvents.push(`event(${keys.join(',')})`);
    }
  }

  return {
    audioChunksBase64,
    transcriptText: textParts.length > 0 ? textParts.join(' ') : null,
    inputTranscript,
    outputTranscript,
    toolCalls,
    interrupted: Boolean(msg.serverContent?.interrupted),
    turnComplete: Boolean(msg.serverContent?.turnComplete),
    setupComplete: Boolean(msg.setupComplete),
    workerClose,
    closeEvent,
    nonAudioEvents,
    errorMessage,
  };
}

export type VoiceMuteCommand = 'mute' | 'unmute';

const UNMUTE_PHRASES_BN = ['মিকি কথা বলো', 'কথা বলো', 'মিকি'] as const;
const MUTE_PHRASES_BN = ['চুপ করো', 'মিউট হও', 'মিউট'] as const;

const UNMUTE_PATTERNS_EN = [
  /\bmiki\s+speak\b/,
  /\bunmute\b/,
  /\bkotha\s+bolo\b/,
  /\bmiki\b/,
];

const MUTE_PATTERNS_EN = [
  /\bmiki\s+mute\b/,
  /\bmute\s+hou\b/,
  /\bbe\s+quiet\b/,
  /\bstop\s+talking\b/,
  /\bmute\b/,
  /\bchup\s+koro\b/,
];

/**
 * Detects hands-free mute/unmute voice commands in English, Banglish, or Bengali.
 * Checks mute phrases first so "Miki mute" always mutes while "Miki ..." wakes MIKI up.
 * Word boundaries ensure "unmute" never falsely matches "mute".
 */
export function detectVoiceMuteCommand(
  transcript: string
): VoiceMuteCommand | null {
  const normalized = transcript
    .toLowerCase()
    .replace(/[.,!?;:"'`()[\]{}]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!normalized) return null;

  for (const phrase of MUTE_PHRASES_BN) {
    if (normalized.includes(phrase)) return 'mute';
  }
  for (const pattern of MUTE_PATTERNS_EN) {
    if (pattern.test(normalized)) return 'mute';
  }

  for (const phrase of UNMUTE_PHRASES_BN) {
    if (normalized.includes(phrase)) return 'unmute';
  }
  for (const pattern of UNMUTE_PATTERNS_EN) {
    if (pattern.test(normalized)) return 'unmute';
  }

  return null;
}

function getAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as Window & { webkitAudioContext?: typeof AudioContext };
  return window.AudioContext ?? w.webkitAudioContext ?? null;
}

interface MikiDebugWindow extends Window {
  __mikiSendText?: (text: string) => boolean;
}

export interface GeminiLiveSessionCallbacks {
  voiceGender: MikiVoiceGender;
  onStateChange: (state: VoiceState) => void;
  onMuteChange?: (muted: boolean) => void;
  onBeforeMute?: () => Promise<void>;
  onMicLevel?: (label: string, rms: number, active: boolean) => void;
  onOutputLevel?: (level: number) => void;
  onTranscript?: (text: string, role: 'operator' | 'miki') => void;
  onTurnComplete?: () => void;
  onToolCall?: (call: ParsedLiveToolCall) => Promise<Record<string, unknown>>;
  shouldForwardMicFrame?: (samples16k: Float32Array, rms: number, nowMs: number) => boolean;
  onVoiceLockCommand?: (command: VoiceLockCommand) => void;
  onDirectVoiceCommand?: (intent: Exclude<DirectAppControlIntent, null>) => void;
  getInitialContext?: () => string;
  onStatusLog?: (severity: 'INFO' | 'OK' | 'WARN', message: string) => void;
  onError?: (message: string) => void;
  onClose?: () => void;
}

/**
 * Manages a continuous hands-free Gemini 4 Live native audio WebSocket session.
 */
export class GeminiLiveAudioClient {
  private readonly callbacks: GeminiLiveSessionCallbacks;
  private ws: WebSocket | null = null;
  private micStream: MediaStream | null = null;
  private inputCtx: AudioContext | null = null;
  private outputCtx: AudioContext | null = null;
  private micSource: MediaStreamAudioSourceNode | null = null;
  private processor: ScriptProcessorNode | null = null;
  private silentGain: GainNode | null = null;
  private activeSources = new Set<AudioBufferSourceNode>();
  private outputAnalyser: AnalyserNode | null = null;
  private outputMeterData: Uint8Array<ArrayBuffer> | null = null;
  private outputMeterRaf: number | null = null;
  private currentOutputLevel = 0;
  private nextPlayTime = 0;
  private stopped = false;
  private ready = false;
  private attempts = 0;
  private connectedAt = 0;
  private retryTimer?: ReturnType<typeof setTimeout>;
  private setupTimer?: ReturnType<typeof setTimeout>;
  private isMutedByVoice = false;
  private currentState: VoiceState = 'idle';
  private nearZeroSinceMs: number | null = null;
  private warnedNearZeroMic = false;
  private lastSpeechLogMs = 0;
  private lastRmsReportMs = 0;
  private peakRmsWindow = 0;
  private outgoingChunksSent = 0;
  private debugSenderFn: ((text: string) => boolean) | null = null;
  private lastDirectCmdAt = 0;
  private lastDirectCmdKey = '';
  private recentInputWindow = '';
  private recentInputResetAt = 0;
  private mutePending = false;
  private interruptedUntilMs = 0;

  constructor(callbacks: GeminiLiveSessionCallbacks, private readonly accessToken = getWorkerAccessToken) {
    this.callbacks = callbacks;
  }

  /**
   * Sends a user text turn over the open live WebSocket (useful for testing
   * multi-turn Gemini replies via window.__mikiSendText("hello")).
   */
  public sendTextTurn(text: string): boolean {
    const trimmed = typeof text === 'string' ? text.trim() : '';
    if (!trimmed || this.stopped || !this.ready || !this.ws || this.ws.readyState !== WebSocket.OPEN) {
      console.warn('[MIKI Live] Cannot send text turn — socket not open or empty text.');
      return false;
    }
    const payload = buildClientTextTurnMessage(trimmed);
    try {
      this.ws.send(JSON.stringify(payload));
      console.info('[MIKI Live] Sent text turn:', trimmed);
      this.callbacks.onStatusLog?.('INFO', `Test text turn sent: "${trimmed}"`);
      return true;
    } catch {
      return false;
    }
  }

  public getMutedByVoice(): boolean {
    return this.isMutedByVoice;
  }

  public getOutputLevel(): number {
    return this.currentOutputLevel;
  }

  /**
   * Immediately stops MIKI's currently playing speech (mid-sentence barge-in)
   * while keeping the mic & live session connected.
   */
  public stopSpeaking(): void {
    this.interruptedUntilMs = Date.now() + 900;
    this.stopQueuedPlayback();
    this.callbacks.onTurnComplete?.();
    if (!this.stopped) {
      this.setState('listening');
      this.callbacks.onStatusLog?.('INFO', 'MIKI speech interrupted — listening.');
    }
  }

  /**
   * Public mute setter so text commands ("mute" / "চুপ হও") behave identically
   * to voice mute commands.
   */
  public async requestMute(muted: boolean): Promise<void> {
    if (!muted) {
      this.mutePending = false;
      this.setMutedByVoice(false);
      return;
    }
    if (this.isMutedByVoice || this.mutePending) return;
    this.mutePending = true;
    this.stopQueuedPlayback();
    if (this.callbacks.onBeforeMute) {
      try {
        await this.callbacks.onBeforeMute();
      } catch {
        // Proceed with mute even if announcement fails
      }
    }
    this.mutePending = false;
    if (!this.stopped) {
      this.setMutedByVoice(true);
    }
  }

  private ensureOutputAnalyser(): AnalyserNode | null {
    if (!this.outputCtx) return null;
    if (!this.outputAnalyser) {
      const analyser = this.outputCtx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.78;
      analyser.connect(this.outputCtx.destination);
      this.outputAnalyser = analyser;
      this.outputMeterData = new Uint8Array(new ArrayBuffer(analyser.fftSize));
    }
    return this.outputAnalyser;
  }

  private startOutputMeter() {
    if (this.outputMeterRaf !== null || typeof requestAnimationFrame !== 'function') return;
    const tick = () => {
      if (this.stopped || this.activeSources.size === 0 || !this.outputAnalyser || !this.outputMeterData) {
        this.outputMeterRaf = null;
        if (this.currentOutputLevel !== 0) {
          this.currentOutputLevel = 0;
          this.callbacks.onOutputLevel?.(0);
        }
        return;
      }
      this.outputAnalyser.getByteTimeDomainData(this.outputMeterData);
      let sumSq = 0;
      for (let i = 0; i < this.outputMeterData.length; i += 1) {
        const centered = (this.outputMeterData[i] - 128) / 128;
        sumSq += centered * centered;
      }
      const rms = Math.sqrt(sumSq / this.outputMeterData.length);
      const normalized = Math.min(1, Math.max(0, (rms - 0.01) * 4.5));
      // Smooth attack/release to prevent jittery motion
      this.currentOutputLevel = this.currentOutputLevel * 0.65 + normalized * 0.35;
      this.callbacks.onOutputLevel?.(this.currentOutputLevel);
      this.outputMeterRaf = requestAnimationFrame(tick);
    };
    this.outputMeterRaf = requestAnimationFrame(tick);
  }

  private stopOutputMeter() {
    if (this.outputMeterRaf !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.outputMeterRaf);
      this.outputMeterRaf = null;
    }
    if (this.currentOutputLevel !== 0) {
      this.currentOutputLevel = 0;
      this.callbacks.onOutputLevel?.(0);
    }
  }

  private setMutedByVoice(muted: boolean) {
    if (this.isMutedByVoice === muted) return;
    this.isMutedByVoice = muted;
    if (muted) {
      // Immediately clear/stop any playing audio output while keeping mic & WS open
      this.stopQueuedPlayback();
      this.setState('listening');
      this.callbacks.onStatusLog?.(
        'INFO',
        "MUTED (Say 'Miki speak') — microphone stays open for wake commands."
      );
    } else {
      this.setState('listening');
      this.callbacks.onStatusLog?.(
        'OK',
        'LISTENING — voice unmuted, Gemini Live audio output resumed.'
      );
    }
    this.callbacks.onMuteChange?.(muted);
  }

  private setState(next: VoiceState) {
    if (this.currentState === next) return;
    this.currentState = next;
    this.callbacks.onStateChange(next);
  }

  async start(): Promise<void> {
    if (this.stopped) return;

    const token = await this.accessToken().catch(() => '');
    if (this.stopped) return;
    if (!token) {
      this.callbacks.onError?.('Sign in to use Gemini Live voice.');
      this.stop();
      return;
    }
    const AudioCtx = getAudioContextCtor();
    if (!AudioCtx) {
      const msg = 'Web Audio API is not supported in this browser.';
      this.callbacks.onError?.(msg);
      this.stop();
      return;
    }

    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      typeof navigator.mediaDevices.getUserMedia !== 'function'
    ) {
      const msg = 'Microphone access is unavailable in this browser context.';
      this.callbacks.onError?.(msg);
      this.stop();
      return;
    }

    this.setState('thinking');

    // 1. Request live microphone permission
    try {
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });
    } catch {
      try {
        this.micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
        const msg =
          'Microphone permission denied. Allow mic access in your browser settings to talk to MIKI.';
        this.callbacks.onError?.(msg);
        this.stop();
        return;
      }
    }

    if (this.stopped) {
      this.micStream.getTracks().forEach(track => track.stop());
      this.micStream = null;
      return;
    }

    // 2. Prepare input & output AudioContexts inside the user-gesture flow
    try {
      this.outputCtx = new AudioCtx({ sampleRate: OUTPUT_SAMPLE_RATE });
    } catch {
      this.outputCtx = new AudioCtx();
    }
    if (this.outputCtx.state === 'suspended') {
      void this.outputCtx.resume().catch(() => {
        // Ignore resume rejection if restricted
      });
    }

    try {
      this.inputCtx = new AudioCtx({ sampleRate: INPUT_SAMPLE_RATE });
    } catch {
      this.inputCtx = new AudioCtx();
    }
    if (this.inputCtx.state === 'suspended') {
      void this.inputCtx.resume().catch(() => {
        // Ignore resume rejection if restricted
      });
    }

    this.connect(token);
  }

  // Keep the same microphone, playback queue and mute state through a short outage.
  // Do not replay audio or tool calls when a new connection is established.
  private reconnect(code: number) {
    clearTimeout(this.setupTimer);
    this.ws = null;
    if (this.ready && Date.now()-this.connectedAt >= 30000) this.attempts = 0;
    this.ready = false;
    this.recentInputWindow = '';
    if (this.stopped) return;
    if (![1000,1001,1005,1006,1011,1012,1013].includes(code) || this.attempts>=4) {
      this.callbacks.onError?.(code===1008 ? 'Live session denied. Check operator sign-in.' : 'Live session ended. Please reconnect.');
      this.stop();
      return;
    }
    this.setState('thinking');
    const delay=750 * 2**this.attempts++;
    this.callbacks.onStatusLog?.('INFO', 'Restoring live voice ('+this.attempts+'/4)…');
    this.retryTimer=setTimeout(async()=>{
      if (this.stopped) return;
      const token=await this.accessToken().catch(()=>'');
      if (this.stopped) return;
      if (!token) return this.reconnect(1008);
      this.connect(token);
    },delay);
  }

  private connect(token: string) {
    const wsUrl = buildGeminiLiveWsUrl(this.callbacks.voiceGender);
    const voiceLabel = VOICE_NAME_BY_GENDER[this.callbacks.voiceGender];

    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl);
    } catch {
      this.reconnect(1011);
      return;
    }

    if (this.stopped) { ws.close(); return; }
    this.ws = ws;
    this.setupTimer = setTimeout(()=>{
      if (this.stopped || this.ready || this.ws!==ws) return;
      ws.close(4000, 'Setup timed out');
      this.reconnect(1011);
    },25000);

    ws.onopen = () => {
      if (!this.stopped && this.ws === ws) ws.send(JSON.stringify({ type: 'auth', token }));
    };
    const startSession = () => {
      if (this.stopped || this.ws !== ws) return;
      const trackLabel = this.micStream?.getAudioTracks?.()[0]?.label || 'Default Mic';
      const actualRate = this.inputCtx?.sampleRate ?? INPUT_SAMPLE_RATE;
      console.info(
        `[MIKI Live] Connected (${voiceLabel}), mic="${trackLabel}", inputCtx.sampleRate=${actualRate}Hz`
      );
      this.callbacks.onStatusLog?.(
        'OK',
        `Live connected (${voiceLabel} · ${trackLabel} · ${actualRate}Hz→16kHz).`
      );
      if (typeof window !== 'undefined') {
        const sender = (text: string) => this.sendTextTurn(text);
        this.debugSenderFn = sender;
        (window as MikiDebugWindow).__mikiSendText = sender;
      }
      // Seed saved operator memories & today's date silently into the live session context
      const initialContext = this.callbacks.getInitialContext?.()?.trim();
      if (initialContext) {
        try {
          ws.send(
            JSON.stringify({
              clientContent: {
                turns: [
                  {
                    role: 'user',
                    parts: [{ text: initialContext }],
                  },
                ],
                turnComplete: false,
              },
            })
          );
        } catch {
          // Ignore context seeding failure
        }
      }
      if (!this.processor) this.startMicStreaming();
      this.setState('listening');
    };

    ws.onmessage = (event: MessageEvent) => {
      if (this.stopped || this.ws !== ws) return;
      if (!this.ready && typeof event.data === 'string') {
        try {
          if (JSON.parse(event.data)?.setupComplete) {
            clearTimeout(this.setupTimer);
            this.ready = true;
            this.connectedAt = Date.now();
            startSession();
          }
        } catch { /* Ignore non-JSON status frames. */ }
      }
      void this.handleIncomingFrame(event.data);
    };

    ws.onerror = () => {
      if (this.stopped || this.ws !== ws) return;
      console.error('[MIKI Live] WebSocket error');
      this.callbacks.onError?.(
        'Gemini Live Audio connection error. Please check network and try again.'
      );
    };

    ws.onclose = (event: CloseEvent) => {
      if (this.stopped || this.ws !== ws) return;
      const summary = `close (code=${event.code}, reason=${event.reason || 'none'}, wasClean=${event.wasClean})`;
      console.warn(`[MIKI Live] ${summary}`);
      this.callbacks.onStatusLog?.('WARN', `Live socket ${summary}`);
      this.reconnect(event.code);
    };
  }

  private startMicStreaming() {
    if (!this.inputCtx || !this.micStream) return;

    if (this.inputCtx.state === 'suspended') {
      void this.inputCtx.resume().catch(() => {
        // Ignore resume failure
      });
    }

    this.micSource = this.inputCtx.createMediaStreamSource(this.micStream);
    this.processor = this.inputCtx.createScriptProcessor(4096, 1, 1);

    // Mute processor output to avoid local mic feedback through speakers
    this.silentGain = this.inputCtx.createGain();
    this.silentGain.gain.value = 0;

    this.processor.onaudioprocess = (event: AudioProcessingEvent) => {
      // Never block outgoing audio on turnComplete or isMutedByVoice
      const ws = this.ws;
      if (this.stopped || !this.ready || !ws || ws.readyState !== WebSocket.OPEN) return;

      if (this.inputCtx && this.inputCtx.state === 'suspended') {
        void this.inputCtx.resume().catch(() => {
          // Ignore resume failure
        });
      }

      const inputBuf = event.inputBuffer;
      const sourceRate = inputBuf.sampleRate || this.inputCtx?.sampleRate || INPUT_SAMPLE_RATE;
      const channelData = inputBuf.getChannelData(0);
      const resampled = downsampleFloat32(
        channelData,
        sourceRate,
        INPUT_SAMPLE_RATE
      );
      const rawRms = computeRms(resampled);
      const now = Date.now();

      // Detect dead / muted hardware mic or wrong input device (>3s near zero)
      if (rawRms < MIC_NEAR_ZERO_RMS_THRESHOLD) {
        if (this.nearZeroSinceMs === null) {
          this.nearZeroSinceMs = now;
        } else if (
          now - this.nearZeroSinceMs >= MIC_SILENCE_WARN_MS &&
          !this.warnedNearZeroMic
        ) {
          this.warnedNearZeroMic = true;
          console.warn('Mic signal near zero');
          this.callbacks.onStatusLog?.(
            'WARN',
            'Mic signal near zero (>3s). Check active microphone device or input volume.'
          );
        }
      } else {
        this.nearZeroSinceMs = null;
        this.warnedNearZeroMic = false;
      }

      const gained = applyGentleMicGain(resampled, rawRms);
      const boostedRms = computeRms(gained);
      if (boostedRms > this.peakRmsWindow) {
        this.peakRmsWindow = boostedRms;
      }

      // Optional Owner Voice Lock gate: drop unverified speakers BEFORE sending to Gemini Live
      if (this.callbacks.shouldForwardMicFrame) {
        const allowFrame = this.callbacks.shouldForwardMicFrame(gained, boostedRms, now);
        if (!allowFrame) {
          return;
        }
      }

      const pcm16 = float32ToInt16Pcm(gained);
      const pcmBytes = new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength);
      const base64 = bytesToBase64(pcmBytes);
      const payload = buildRealtimeAudioChunkMessage(base64);
      try {
        ws.send(JSON.stringify(payload));
        this.outgoingChunksSent += 1;
      } catch {
        // Ignore send errors during socket teardown
        return;
      }

      // Report live RMS level roughly every 1s to voice status bar (without flooding cards)
      if (now - this.lastRmsReportMs >= MIC_RMS_REPORT_INTERVAL_MS) {
        const reportedRms = this.peakRmsWindow;
        const active = reportedRms >= MIC_SPEECH_RMS_THRESHOLD;
        const label = formatMicLevelLabel(reportedRms);
        this.lastRmsReportMs = now;
        this.peakRmsWindow = 0;
        this.callbacks.onMicLevel?.(label, reportedRms, active);
        if (active && now - this.lastSpeechLogMs >= SPEECH_LOG_THROTTLE_MS) {
          this.lastSpeechLogMs = now;
          console.info(`[MIKI Live] ${label} · chunk #${this.outgoingChunksSent} (${sourceRate}Hz→16kHz)`);
          this.callbacks.onStatusLog?.(
            'INFO',
            `${label} — chunk #${this.outgoingChunksSent} sent (${sourceRate}Hz→16kHz).`
          );
        }
      }
    };

    this.micSource.connect(this.processor);
    this.processor.connect(this.silentGain);
    this.silentGain.connect(this.inputCtx.destination);
  }

  private async handleIncomingFrame(raw: unknown) {
    const socket = this.ws;
    let textPayload: unknown = raw;
    if (typeof Blob !== 'undefined' && raw instanceof Blob) {
      try {
        textPayload = await raw.text();
      } catch {
        return;
      }
    } else if (raw instanceof ArrayBuffer) {
      textPayload = new TextDecoder().decode(new Uint8Array(raw));
    }

    if (this.stopped || this.ws !== socket) return;
    const parsed = parseLiveServerMessage(textPayload);
    if (!parsed) return;

    // Log non-audio lifecycle events to Console AND Intelligence Feed
    // (skip noisy per-chunk input/outputTranscription strings — those coalesce cleanly into one turn card)
    const feedEvents = parsed.nonAudioEvents.filter(
      (ev) => !ev.startsWith('inputTranscription(') && !ev.startsWith('outputTranscription(')
    );
    if (parsed.nonAudioEvents.length > 0 && feedEvents.length === 0) {
      console.debug(`[MIKI Live] Chunk: ${parsed.nonAudioEvents.join(', ')}`);
    } else if (feedEvents.length > 0) {
      const eventLine = feedEvents.join(', ');
      const severity: 'INFO' | 'OK' | 'WARN' =
        parsed.errorMessage || parsed.workerClose || parsed.closeEvent
          ? 'WARN'
          : parsed.setupComplete
            ? 'OK'
            : 'INFO';
      if (severity === 'WARN') {
        console.warn(`[MIKI Live] Server event: ${eventLine}`);
      } else {
        console.info(`[MIKI Live] Server event: ${eventLine}`);
      }
      this.callbacks.onStatusLog?.(severity, `Live event: ${eventLine}`);
    }

    if (parsed.errorMessage) {
      this.callbacks.onError?.(parsed.errorMessage);
    }

    if (parsed.toolCalls.length > 0 && this.callbacks.onToolCall) {
      void this.handleToolCalls(parsed.toolCalls);
    }

    if (parsed.inputTranscript) {
      this.callbacks.onTranscript?.(parsed.inputTranscript, 'operator');
      const nowMs = Date.now();
      if (nowMs > this.recentInputResetAt) {
        this.recentInputWindow = parsed.inputTranscript;
      } else {
        this.recentInputWindow = `${this.recentInputWindow} ${parsed.inputTranscript}`.slice(-180);
      }
      this.recentInputResetAt = nowMs + 4500;

      const lockCmd =
        detectVoiceLockCommand(parsed.inputTranscript) ??
        detectVoiceLockCommand(this.recentInputWindow);
      if (lockCmd && this.callbacks.onVoiceLockCommand) {
        this.callbacks.onVoiceLockCommand(lockCmd);
        this.recentInputWindow = '';
      }

      const directCmd =
        detectDirectAppControlIntent(parsed.inputTranscript) ??
        detectDirectAppControlIntent(this.recentInputWindow);
      if (directCmd && this.callbacks.onDirectVoiceCommand) {
        const cmdKey =
          directCmd.type === 'voice_gender'
            ? `voice:${directCmd.gender}`
            : directCmd.type;
        if (cmdKey !== this.lastDirectCmdKey || nowMs - this.lastDirectCmdAt > 2500) {
          this.lastDirectCmdKey = cmdKey;
          this.lastDirectCmdAt = nowMs;
          this.recentInputWindow = '';
          this.callbacks.onDirectVoiceCommand(directCmd);
        }
      }

      const command = detectVoiceMuteCommand(parsed.inputTranscript);
      if (command === 'mute') {
        void this.requestMute(true);
        return;
      }
      if (command === 'unmute') {
        void this.requestMute(false);
      } else if (!this.isMutedByVoice && this.activeSources.size === 0) {
        this.setState('thinking');
      }
    }

    if (parsed.interrupted) {
      this.stopQueuedPlayback();
      this.callbacks.onTurnComplete?.();
      if (!this.stopped) {
        this.setState('listening');
      }
    }

    if (parsed.outputTranscript) {
      if (!this.isMutedByVoice) {
        this.callbacks.onTranscript?.(parsed.outputTranscript, 'miki');
      }
    } else if (parsed.transcriptText) {
      if (!this.isMutedByVoice) {
        this.callbacks.onTranscript?.(parsed.transcriptText, 'miki');
      }
    }

    // Audio Output Gate: silently drop incoming PCM chunks while muted by voice
    // or right after a manual stopSpeaking() barge-in.
    if (!this.isMutedByVoice && !this.mutePending && Date.now() > this.interruptedUntilMs) {
      for (const base64Audio of parsed.audioChunksBase64) {
        this.enqueuePcm24kAudio(base64Audio);
      }
    }

    if (parsed.turnComplete && !this.stopped) {
      this.callbacks.onTurnComplete?.();
      if (this.activeSources.size === 0) {
        this.nextPlayTime = 0;
        this.setState('listening');
      }
    }
  }

  private async handleToolCalls(calls: ParsedLiveToolCall[]) {
    if (!this.callbacks.onToolCall || this.stopped) return;
    const socket = this.ws;
    const responses: LiveToolResponseItem[] = [];

    for (const call of calls) {
      if (this.stopped || this.ws !== socket) return;
      try {
        const response = await this.callbacks.onToolCall(call);
        responses.push({
          id: call.id,
          name: call.name,
          response,
        });
      } catch (err) {
        responses.push({
          id: call.id,
          name: call.name,
          response: {
            ok: false,
            error: err instanceof Error ? err.message : 'Agent execution failed.',
          },
        });
      }
    }

    if (
      this.stopped || !this.ready || this.ws !== socket ||
      !this.ws ||
      this.ws.readyState !== WebSocket.OPEN ||
      responses.length === 0
    ) {
      return;
    }

    try {
      this.ws.send(JSON.stringify(buildToolResponseMessage(responses)));
      console.info(
        `[MIKI Live] Sent toolResponse for: ${responses.map((r) => r.name).join(', ')}`
      );
    } catch {
      // Ignore send errors during teardown
    }
  }

  private enqueuePcm24kAudio(base64Pcm: string) {
    if (!this.outputCtx || this.stopped || this.isMutedByVoice) return;

    if (this.outputCtx.state === 'suspended') {
      void this.outputCtx.resume().catch(() => {
        // Ignore resume failure
      });
    }

    let bytes: Uint8Array;
    try {
      bytes = base64ToBytes(base64Pcm);
    } catch {
      return;
    }

    const sampleCount = Math.floor(bytes.byteLength / 2);
    if (sampleCount <= 0) return;

    const pcm16 = new Int16Array(
      bytes.buffer,
      bytes.byteOffset,
      sampleCount
    );
    const float32 = int16PcmToFloat32(pcm16);

    const buffer = this.outputCtx.createBuffer(
      1,
      float32.length,
      OUTPUT_SAMPLE_RATE
    );
    buffer.getChannelData(0).set(float32);

    const source = this.outputCtx.createBufferSource();
    source.buffer = buffer;
    const analyser = this.ensureOutputAnalyser();
    if (analyser) {
      source.connect(analyser);
    } else {
      source.connect(this.outputCtx.destination);
    }

    const now = this.outputCtx.currentTime;
    // Start cleanly from `now` at the beginning of each new turn
    const startAt =
      this.activeSources.size === 0 ? now : Math.max(now, this.nextPlayTime);
    this.nextPlayTime = startAt + buffer.duration;

    this.activeSources.add(source);
    this.setState('speaking');
    this.startOutputMeter();

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0 && !this.stopped) {
        this.nextPlayTime = 0;
        this.stopOutputMeter();
        this.setState('listening');
      }
    };

    try {
      source.start(startAt);
    } catch {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.nextPlayTime = 0;
        this.stopOutputMeter();
      }
    }
  }

  private stopQueuedPlayback() {
    for (const src of this.activeSources) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        // Ignore already-stopped nodes
      }
    }
    this.activeSources.clear();
    this.nextPlayTime = 0;
    this.stopOutputMeter();
  }

  private cleanup() {
    this.stopped = true;
    this.ready = false;
    clearTimeout(this.retryTimer);
    clearTimeout(this.setupTimer);
    this.stopQueuedPlayback();

    if (this.processor) {
      this.processor.onaudioprocess = null;
      try {
        this.processor.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.processor = null;
    }

    if (this.micSource) {
      try {
        this.micSource.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.micSource = null;
    }

    if (this.silentGain) {
      try {
        this.silentGain.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.silentGain = null;
    }

    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        try {
          track.stop();
        } catch {
          // Ignore track stop errors
        }
      }
      this.micStream = null;
    }

    if (this.inputCtx) {
      const ctx = this.inputCtx;
      this.inputCtx = null;
      void ctx.close().catch(() => {});
    }

    if (this.outputAnalyser) {
      try {
        this.outputAnalyser.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      this.outputAnalyser = null;
      this.outputMeterData = null;
    }

    if (this.outputCtx) {
      const ctx = this.outputCtx;
      this.outputCtx = null;
      void ctx.close().catch(() => {});
    }

    if (this.ws) {
      const socket = this.ws;
      this.ws = null;
      socket.onopen = null;
      socket.onmessage = null;
      socket.onerror = null;
      socket.onclose = null;
      try {
        socket.close(1000, 'Operator stopped session');
      } catch {
        // Ignore close errors
      }
    }

    if (typeof window !== 'undefined' && this.debugSenderFn) {
      const w = window as MikiDebugWindow;
      if (w.__mikiSendText === this.debugSenderFn) {
        delete w.__mikiSendText;
      }
      this.debugSenderFn = null;
    }

    this.nearZeroSinceMs = null;
    this.warnedNearZeroMic = false;
    this.lastSpeechLogMs = 0;
    this.lastRmsReportMs = 0;
    this.peakRmsWindow = 0;
    this.outgoingChunksSent = 0;
    if (this.isMutedByVoice) {
      this.isMutedByVoice = false;
      this.callbacks.onMuteChange?.(false);
    }
    this.setState('idle');
  }

  stop(): void {
    if (this.stopped) return;
    this.cleanup();
    this.callbacks.onClose?.();
  }
}
