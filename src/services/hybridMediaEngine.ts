/**
 * MIKI AI Assistant — Hybrid Media Engine (Cloud-First + Local RTX 4060 Fallback)
 * -------------------------------------------------------------------------------
 * Exact routing priority:
 *   1. Voiceover:  DEFAULT Local Cloned Owner Voice (127.0.0.1:8766 / owner_voice.wav)
 *                  -> seamless automatic fallback to Google Cloud Gemini TTS (gemini-3.8-flash-lite-tts)
 *   2. Script/Code: Primary Google Gemini (gemini-3.5-flash-lite / gemini-4-hydrogen) via Worker
 *                  -> automatic fallback to Local Ollama qwen2.5:14b (127.0.0.1:11434)
 *   3. Visuals:    Primary Google gemini-3.1-flash-lite-image (Nano Banana 2 Lite) via Worker /media
 *                  -> automatic fallback to Local ComfyUI Flux.1 Schnell FP8 (127.0.0.1:8188)
 *   4. Music:      Primary Worker /media (lyria-3-clip-preview)
 *                  -> automatic fallback to built-in royalty-free procedural ambient WAV at 15% volume
 */

import { CLOUD_FALLBACK_ENDPOINT } from './aiRouter';
import {
  buildTopicStoryboard,
  parseAiStoryboardJson,
  type VideoScene,
  type VideoThemeKey,
} from './videoStudio';

export type VoiceEnginePreference = 'local-cloned' | 'cloud-tts';
export type VisualStyleKey = 'pixar-3d' | 'realistic' | 'motion-graphics';
export type VideoLanguageKey = 'bn' | 'en';

export const MAX_VIDEO_DURATION_SEC = 900; // 15 minutes unlimited-length support
export const DEFAULT_MUSIC_VOLUME = 0.15;

export interface VoiceSynthesisResult {
  ok: boolean;
  audioBase64?: string;
  audioUrl?: string;
  mimeType: string;
  durationSec: number;
  engine: 'local-xtts-v2' | 'cloud-gemini-tts' | 'none';
  fallbackUsed: boolean;
  note: string;
}

export interface ImageGenerationResult {
  ok: boolean;
  imageBase64?: string;
  imageUrl?: string;
  mimeType: string;
  engine: 'cloud-gemini-image' | 'local-comfyui-flux' | 'none';
  fallbackUsed: boolean;
  note: string;
}

export interface MusicGenerationResult {
  ok: boolean;
  audioBase64: string;
  audioUrl: string;
  mimeType: string;
  durationSec: number;
  engine: 'cloud-lyria-3-clip' | 'builtin-ambient';
  fallbackUsed: boolean;
  note: string;
}

export interface ScriptGenerationResult {
  title: string;
  subtitle: string;
  badgeText: string;
  theme: VideoThemeKey;
  scenes: VideoScene[];
  narrationScript: string;
  engine: 'cloud-gemini' | 'local-ollama-qwen14b' | 'offline-template';
  fallbackUsed: boolean;
  note: string;
}

export interface HybridAdapters {
  workerBaseUrl?: string;
  fetchImpl?: typeof fetch;
  localVoiceTts?: (payload: {
    text: string;
    language?: VideoLanguageKey;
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
  localOllamaGenerate?: (payload: {
    prompt: string;
    system?: string;
    model?: string;
    json?: boolean;
  }) => Promise<{ ok: boolean; text?: string; model?: string; error?: string }>;
  localComfyImage?: (payload: {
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

function getDefaultAdapters(): Required<Pick<HybridAdapters, 'workerBaseUrl' | 'fetchImpl'>> &
  Omit<HybridAdapters, 'workerBaseUrl' | 'fetchImpl'> {
  const bridge = typeof window !== 'undefined' ? window.mikiDesktop?.engines : undefined;
  return {
    workerBaseUrl: CLOUD_FALLBACK_ENDPOINT,
    fetchImpl: (...args) => fetch(...args),
    localVoiceTts: bridge?.localVoiceTts,
    localOllamaGenerate: bridge?.localOllamaGenerate,
    localComfyImage: bridge?.localComfyImage,
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Generates a real, warm, royalty-free stereo PCM WAV ambient chord pad
 * so background music works offline at 15% volume with zero external URLs.
 */
export function generateAmbientMusicWavBytes(
  durationSec = 24,
  mood: VideoThemeKey = 'cyber'
): Uint8Array {
  const safeDur = Math.min(120, Math.max(4, Number.isFinite(durationSec) ? durationSec : 24));
  const sampleRate = 22050;
  const numChannels = 2;
  const bitsPerSample = 16;
  const numSamples = Math.floor(safeDur * sampleRate);
  const dataSize = numSamples * numChannels * (bitsPerSample / 8);
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * (bitsPerSample / 8), true);
  view.setUint16(32, numChannels * (bitsPerSample / 8), true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  // Soft cinematic chords tuned by visual mood
  const chordSets: Record<VideoThemeKey, number[][]> = {
    cyber: [
      [130.81, 196.0, 246.94, 293.66], // Cmaj9
      [110.0, 164.81, 196.0, 246.94],  // Am9
      [146.83, 220.0, 261.63, 329.63], // Dm9
      [98.0, 146.83, 196.0, 246.94],   // G6
    ],
    emerald: [
      [146.83, 220.0, 261.63, 329.63],
      [123.47, 185.0, 246.94, 293.66],
      [130.81, 196.0, 246.94, 329.63],
      [110.0, 164.81, 220.0, 261.63],
    ],
    violet: [
      [110.0, 164.81, 220.0, 261.63],
      [87.31, 130.81, 174.61, 220.0],
      [130.81, 196.0, 261.63, 329.63],
      [98.0, 146.83, 196.0, 246.94],
    ],
    amber: [
      [130.81, 164.81, 196.0, 246.94],
      [146.83, 174.61, 220.0, 261.63],
      [110.0, 130.81, 164.81, 196.0],
      [98.0, 123.47, 146.83, 196.0],
    ],
  };
  const chords = chordSets[mood] ?? chordSets.cyber;
  const chordLenSec = 4;

  let offset = 44;
  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.floor(t / chordLenSec) % chords.length;
    const chordLocal = (t % chordLenSec) / chordLenSec;
    const chordEnv = Math.sin(Math.PI * chordLocal);
    const fadeIn = Math.min(1, t / 1.5);
    const fadeOut = Math.min(1, Math.max(0, (safeDur - t) / 1.8));
    const masterEnv = fadeIn * fadeOut * (0.55 + 0.45 * chordEnv);

    const freqs = chords[chordIdx];
    let left = 0;
    let right = 0;
    for (let f = 0; f < freqs.length; f++) {
      const freq = freqs[f];
      const lfo = 1 + 0.002 * Math.sin(2 * Math.PI * (0.25 + f * 0.07) * t);
      const tone = Math.sin(2 * Math.PI * freq * lfo * t) / freqs.length;
      const pan = (f / Math.max(1, freqs.length - 1)) * 0.5 + 0.25;
      left += tone * (1 - pan * 0.45);
      right += tone * (0.55 + pan * 0.45);
    }

    const sL = Math.max(-1, Math.min(1, left * masterEnv * 0.58));
    const sR = Math.max(-1, Math.min(1, right * masterEnv * 0.58));
    view.setInt16(offset, Math.round(sL * 32767), true);
    view.setInt16(offset + 2, Math.round(sR * 32767), true);
    offset += 4;
  }

  return new Uint8Array(buffer);
}

export function generateAmbientMusicWavDataUrl(
  durationSec = 24,
  mood: VideoThemeKey = 'cyber'
): { base64: string; dataUrl: string; mimeType: string; durationSec: number } {
  const safeDur = Math.min(120, Math.max(4, Math.round(durationSec)));
  const bytes = generateAmbientMusicWavBytes(safeDur, mood);
  const base64 = bytesToBase64(bytes);
  return {
    base64,
    dataUrl: `data:audio/wav;base64,${base64}`,
    mimeType: 'audio/wav',
    durationSec: safeDur,
  };
}

/** Builds a rich visual prompt tailored to 3D Pixar Cartoon vs Realistic style. */
export function selectVisualStylePrompt(scene: VideoScene, style: VisualStyleKey): string {
  const core = `${scene.headline}. ${scene.body}`.slice(0, 220);
  if (style === 'pixar-3d') {
    return `Pixar 3D animated movie frame, expressive stylized characters, cinematic warm volumetric lighting, rich textures, clean composition, no text, no watermark: ${core}`;
  }
  return `Ultra-realistic 4K cinematic photography, dramatic lighting, shallow depth of field, sharp natural textures, editorial film grade, no text, no watermark: ${core}`;
}

/** Dynamically computes Remotion durationInFrames per scene from real audio durations (up to 900s). */
export function computeSceneDurationsFromAudio(
  scenes: VideoScene[],
  targetTotalSec: number,
  fps = 30
): { scenes: VideoScene[]; totalDurationSec: number; totalFrames: number } {
  if (!scenes.length) {
    const safeSec = Math.min(MAX_VIDEO_DURATION_SEC, Math.max(4, targetTotalSec));
    return {
      scenes: [],
      totalDurationSec: safeSec,
      totalFrames: Math.round(safeSec * fps),
    };
  }

  const anyMeasured = scenes.some(
    (s) => typeof s.audioDurationSec === 'number' && s.audioDurationSec > 0.5
  );
  if (anyMeasured) {
    const updated = scenes.map((s) => {
      const durSec =
        typeof s.audioDurationSec === 'number' && s.audioDurationSec > 0.5
          ? Math.max(2, s.audioDurationSec + 0.4)
          : Math.max(3, targetTotalSec / scenes.length);
      return {
        ...s,
        durationInFrames: Math.max(30, Math.round(durSec * fps)),
      };
    });
    const rawFrames = updated.reduce((sum, s) => sum + (s.durationInFrames ?? 90), 0);
    const maxFrames = MAX_VIDEO_DURATION_SEC * fps;
    const totalFrames = Math.min(maxFrames, Math.max(60, rawFrames));
    return {
      scenes: updated,
      totalDurationSec: Math.round((totalFrames / fps) * 10) / 10,
      totalFrames,
    };
  }

  const safeSec = Math.min(MAX_VIDEO_DURATION_SEC, Math.max(4, targetTotalSec));
  const totalFrames = Math.round(safeSec * fps);
  const baseFrames = Math.floor(totalFrames / scenes.length);
  const updated = scenes.map((s, idx) => ({
    ...s,
    durationInFrames:
      idx === scenes.length - 1 ? totalFrames - baseFrames * (scenes.length - 1) : baseFrames,
  }));
  return {
    scenes: updated,
    totalDurationSec: Math.round((totalFrames / fps) * 10) / 10,
    totalFrames,
  };
}

/**
 * Synthesizes voiceover with Local Cloned Owner Voice as DEFAULT,
 * automatically falling back to Google Cloud Gemini TTS (gemini-3.8-flash-lite-tts).
 */
export async function synthesizeVoiceoverHybrid(
  text: string,
  options: {
    language: VideoLanguageKey;
    preference?: VoiceEnginePreference;
    speed?: number;
  },
  customAdapters?: HybridAdapters
): Promise<VoiceSynthesisResult> {
  const cleanText = String(text || '').trim();
  if (!cleanText) {
    return { ok: false, mimeType: 'audio/wav', durationSec: 0, engine: 'none', fallbackUsed: false, note: 'Empty narration text.' };
  }

  const adapters = { ...getDefaultAdapters(), ...customAdapters };
  const preference = options.preference ?? 'local-cloned';
  let localFailureNote = '';

  // 1. Local-First (DEFAULT): RTX 4060 owner_voice.wav via 127.0.0.1:8766
  if (preference === 'local-cloned') {
    try {
      let localRes:
        | {
            ok: boolean;
            audioBase64?: string;
            mimeType?: string;
            durationSec?: number;
            engine?: string;
            reason?: string;
            error?: string;
          }
        | undefined;

      if (adapters.localVoiceTts) {
        localRes = await adapters.localVoiceTts({
          text: cleanText,
          language: options.language,
          speed: options.speed ?? 1,
        });
      } else {
        const resp = await adapters.fetchImpl('http://127.0.0.1:8766/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            text: cleanText,
            language: options.language,
            speed: options.speed ?? 1,
          }),
        });
        const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
        if (resp.ok && data.ok && data.audioBase64) {
          localRes = {
            ok: true,
            audioBase64: String(data.audioBase64),
            mimeType: String(data.mimeType || 'audio/wav'),
            durationSec: Number(data.durationSec || 0),
          };
        } else {
          localRes = {
            ok: false,
            error: String(data.error || `HTTP ${resp.status}`),
            reason: String(data.reason || ''),
          };
        }
      }

      if (localRes?.ok && localRes.audioBase64) {
        const mimeType = localRes.mimeType || 'audio/wav';
        return {
          ok: true,
          audioBase64: localRes.audioBase64,
          audioUrl: `data:${mimeType};base64,${localRes.audioBase64}`,
          mimeType,
          durationSec: localRes.durationSec || 0,
          engine: 'local-xtts-v2',
          fallbackUsed: false,
          note: 'Local cloned owner voice generated (127.0.0.1:8766).',
        };
      }
      localFailureNote = localRes?.error || 'Local voice engine unavailable';
    } catch (err) {
      localFailureNote = err instanceof Error ? err.message : 'Local voice engine offline';
    }
  }

  // 2. Seamless Automatic Fallback -> Google Cloud Gemini TTS (gemini-3.8-flash-lite-tts)
  try {
    const resp = await adapters.fetchImpl(`${adapters.workerBaseUrl.replace(/\/$/, '')}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text: cleanText,
        language: options.language,
        model: 'gemini-3.8-flash-lite-tts',
      }),
    });
    if (resp.ok) {
      const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      const audioBase64 = typeof data.audioBase64 === 'string' ? data.audioBase64 : '';
      const mimeType = typeof data.mimeType === 'string' ? data.mimeType : 'audio/wav';
      if (audioBase64) {
        return {
          ok: true,
          audioBase64,
          audioUrl: `data:${mimeType};base64,${audioBase64}`,
          mimeType,
          durationSec: Number(data.durationSec || 0),
          engine: 'cloud-gemini-tts',
          fallbackUsed: preference === 'local-cloned',
          note:
            preference === 'local-cloned'
              ? `Cloud Gemini TTS fallback used (${localFailureNote || 'local offline'}).`
              : 'Cloud Gemini TTS generated.',
        };
      }
    }
  } catch (err) {
    const cloudErr = err instanceof Error ? err.message : 'Cloud TTS unreachable';
    return {
      ok: false,
      mimeType: 'audio/wav',
      durationSec: 0,
      engine: 'none',
      fallbackUsed: true,
      note: `Voice unavailable (local: ${localFailureNote || 'skipped'}; cloud: ${cloudErr}).`,
    };
  }

  return {
    ok: false,
    mimeType: 'audio/wav',
    durationSec: 0,
    engine: 'none',
    fallbackUsed: true,
    note: `Voice unavailable (local: ${localFailureNote || 'skipped'}; cloud Worker /tts returned no audio).`,
  };
}

/**
 * Generates scene visual image:
 * Primary = Google gemini-3.1-flash-lite-image (Nano Banana 2 Lite) via Worker /media
 * Fallback = Local ComfyUI Flux.1 Schnell FP8 (127.0.0.1:8188)
 */
export async function generateSceneVisualHybrid(
  scene: VideoScene,
  options: { style: VisualStyleKey; width?: number; height?: number },
  customAdapters?: HybridAdapters
): Promise<ImageGenerationResult> {
  if (options.style === 'motion-graphics') {
    return {
      ok: false,
      mimeType: 'image/png',
      engine: 'none',
      fallbackUsed: false,
      note: 'Motion graphics style selected — skipping raster image generation.',
    };
  }

  const adapters = { ...getDefaultAdapters(), ...customAdapters };
  const prompt = selectVisualStylePrompt(scene, options.style);
  let cloudErr = '';

  // 1. Cloud-First: Worker /media -> gemini-3.1-flash-lite-image
  try {
    const resp = await adapters.fetchImpl(`${adapters.workerBaseUrl.replace(/\/$/, '')}/media`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'image',
        model: 'gemini-3.1-flash-lite-image',
        prompt,
        width: options.width ?? 1280,
        height: options.height ?? 720,
      }),
    });
    if (resp.ok) {
      const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      const imageBase64 = typeof data.imageBase64 === 'string' ? data.imageBase64 : '';
      const mimeType = typeof data.mimeType === 'string' ? data.mimeType : 'image/png';
      if (imageBase64) {
        return {
          ok: true,
          imageBase64,
          imageUrl: `data:${mimeType};base64,${imageBase64}`,
          mimeType,
          engine: 'cloud-gemini-image',
          fallbackUsed: false,
          note: 'Generated with Gemini Nano Banana 2 Lite.',
        };
      }
      cloudErr = String(data.error || 'Worker /media returned empty image.');
    } else {
      cloudErr = `HTTP ${resp.status}`;
    }
  } catch (err) {
    cloudErr = err instanceof Error ? err.message : 'Cloud /media unreachable';
  }

  // 2. Local RTX 4060 Fallback: ComfyUI Flux.1 Schnell FP8
  if (adapters.localComfyImage) {
    try {
      const localImg = await adapters.localComfyImage({
        prompt,
        width: Math.min(1280, options.width ?? 1024),
        height: Math.min(1280, options.height ?? 576),
        steps: 4,
      });
      if (localImg.ok && localImg.imageBase64) {
        const mimeType = localImg.mimeType || 'image/png';
        return {
          ok: true,
          imageBase64: localImg.imageBase64,
          imageUrl: `data:${mimeType};base64,${localImg.imageBase64}`,
          mimeType,
          engine: 'local-comfyui-flux',
          fallbackUsed: true,
          note: `ComfyUI Flux.1 Schnell fallback used (${cloudErr || 'cloud limit'}).`,
        };
      }
    } catch {
      // Fall through cleanly
    }
  }

  return {
    ok: false,
    mimeType: 'image/png',
    engine: 'none',
    fallbackUsed: true,
    note: `Visual image unavailable (${cloudErr || 'no provider'}) — keeping animated motion template.`,
  };
}

/**
 * Generates background music:
 * Primary = Worker /media (lyria-3-clip-preview)
 * Fallback = built-in royalty-free procedural ambient WAV (15% volume default)
 */
export async function generateBackgroundMusicHybrid(
  topic: string,
  options: { durationSec?: number; theme?: VideoThemeKey },
  customAdapters?: HybridAdapters
): Promise<MusicGenerationResult> {
  const adapters = { ...getDefaultAdapters(), ...customAdapters };
  const theme = options.theme ?? 'cyber';
  const durationSec = Math.min(60, Math.max(12, Math.round(options.durationSec ?? 24)));
  let cloudReason = '';

  try {
    const resp = await adapters.fetchImpl(`${adapters.workerBaseUrl.replace(/\/$/, '')}/media`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        kind: 'music',
        model: 'lyria-3-clip-preview',
        prompt: `Subtle cinematic background instrumental music for a video about ${topic}. Calm, modern, uplifting, no vocals.`,
        durationSec,
      }),
    });
    if (resp.ok) {
      const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      const audioBase64 = typeof data.audioBase64 === 'string' ? data.audioBase64 : '';
      const mimeType = typeof data.mimeType === 'string' ? data.mimeType : 'audio/wav';
      if (audioBase64) {
        return {
          ok: true,
          audioBase64,
          audioUrl: `data:${mimeType};base64,${audioBase64}`,
          mimeType,
          durationSec: Number(data.durationSec || durationSec),
          engine: 'cloud-lyria-3-clip',
          fallbackUsed: false,
          note: 'Background music generated via Lyria 3 Clip.',
        };
      }
      cloudReason = String(data.error || 'empty audio');
    } else {
      cloudReason = `HTTP ${resp.status}`;
    }
  } catch (err) {
    cloudReason = err instanceof Error ? err.message : 'offline';
  }

  const ambient = generateAmbientMusicWavDataUrl(durationSec, theme);
  return {
    ok: true,
    audioBase64: ambient.base64,
    audioUrl: ambient.dataUrl,
    mimeType: ambient.mimeType,
    durationSec: ambient.durationSec,
    engine: 'builtin-ambient',
    fallbackUsed: true,
    note: `Built-in ambient music used at 15% volume (${cloudReason || 'fallback'}).`,
  };
}

/**
 * Generates topic video storyboard + narration script:
 * Primary = Google Gemini (gemini-3.5-flash-lite / gemini-4-hydrogen) via Worker
 * Fallback = Local Ollama qwen2.5:14b (127.0.0.1:11434) on 429/quota/timeout/offline
 */
export async function generateStoryboardHybrid(
  topic: string,
  options: {
    language: VideoLanguageKey;
    durationSec: number;
    codingMode?: boolean;
    preferredTheme?: VideoThemeKey;
  },
  customAdapters?: HybridAdapters
): Promise<ScriptGenerationResult> {
  const adapters = { ...getDefaultAdapters(), ...customAdapters };
  const langLabel = options.language === 'bn' ? 'Bengali' : 'English';
  const sceneCount = Math.min(8, Math.max(4, Math.round(options.durationSec / 8)));
  const model = options.codingMode ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite';

  const systemPrompt =
    'You are a video storyboard director. Return ONLY valid JSON with keys: title, badgeText, theme (cyber|emerald|violet|amber), scenes (array of objects with label, headline, body, narration, caption, visualKind [hero|stats|features|timeline|cta], optional bullets[], optional accentMetric, optional accentLabel).';
  const userPrompt = `Create a ${sceneCount}-scene ${langLabel} video storyboard about "${topic}" (~${options.durationSec}s total). Write narration and caption naturally in ${langLabel}.`;

  let cloudError = '';

  // 1. Cloud-First: Worker Gemini
  try {
    const resp = await adapters.fetchImpl(`${adapters.workerBaseUrl.replace(/\/$/, '')}/script`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        system: systemPrompt,
        prompt: userPrompt,
        json: true,
      }),
    });
    if (resp.ok) {
      const data = (await resp.json().catch(() => ({}))) as Record<string, unknown>;
      const text = String(data.text || data.reply || data.output_text || '');
      const parsed = parseAiStoryboardJson(text);
      if (parsed && parsed.scenes.length >= 2) {
        const scenes = attachNarrationAndCaptions(parsed.scenes, options.language);
        return {
          title: parsed.title || topic,
          subtitle: scenes[0].body,
          badgeText: parsed.badgeText || topic.toUpperCase().slice(0, 20),
          theme: options.preferredTheme ?? parsed.theme ?? 'cyber',
          scenes,
          narrationScript: scenes.map((s) => s.caption || s.body).join(' '),
          engine: 'cloud-gemini',
          fallbackUsed: false,
          note: `Storyboard generated via Cloud ${model}.`,
        };
      }
      cloudError = 'Cloud JSON storyboard malformed';
    } else {
      cloudError = `HTTP ${resp.status}`;
    }
  } catch (err) {
    cloudError = err instanceof Error ? err.message : 'offline';
  }

  // 2. Automatic Fallback -> Local Ollama qwen2.5:14b
  if (adapters.localOllamaGenerate) {
    try {
      const ollama = await adapters.localOllamaGenerate({
        model: 'qwen2.5:14b',
        system: systemPrompt,
        prompt: userPrompt,
        json: true,
      });
      if (ollama.ok && ollama.text) {
        const parsed = parseAiStoryboardJson(ollama.text);
        if (parsed && parsed.scenes.length >= 2) {
          const scenes = attachNarrationAndCaptions(parsed.scenes, options.language);
          return {
            title: parsed.title || topic,
            subtitle: scenes[0].body,
            badgeText: parsed.badgeText || topic.toUpperCase().slice(0, 20),
            theme: options.preferredTheme ?? parsed.theme ?? 'cyber',
            scenes,
            narrationScript: scenes.map((s) => s.caption || s.body).join(' '),
            engine: 'local-ollama-qwen14b',
            fallbackUsed: true,
            note: `Local Ollama qwen2.5:14b fallback used (${cloudError}).`,
          };
        }
      }
    } catch {
      // Fall through cleanly to offline template
    }
  }

  // 3. Always-working structured topic template
  const fallback = buildTopicStoryboard(topic, options.preferredTheme);
  const scenes = attachNarrationAndCaptions(fallback.scenes, options.language);
  return {
    ...fallback,
    scenes,
    narrationScript: scenes.map((s) => s.caption || s.body).join(' '),
    engine: 'offline-template',
    fallbackUsed: true,
    note: `Built-in topic storyboard used (cloud: ${cloudError || 'unavailable'}).`,
  };
}

function attachNarrationAndCaptions(scenes: VideoScene[], language: VideoLanguageKey): VideoScene[] {
  return scenes.map((s) => {
    const caption = s.caption || (language === 'bn' ? s.body || s.headline : `${s.headline}. ${s.body}`.trim());
    return {
      ...s,
      caption: caption.slice(0, 220),
    };
  });
}

/** Measures real audio duration in seconds in browser environments. */
export function measureAudioDurationSec(dataUrl: string): Promise<number> {
  if (typeof Audio === 'undefined' || !dataUrl) return Promise.resolve(0);
  return new Promise((resolve) => {
    const audio = new Audio();
    const done = (val: number) => {
      audio.src = '';
      resolve(Number.isFinite(val) && val > 0 ? val : 0);
    };
    const timer = window.setTimeout(() => done(0), 5000);
    audio.onloadedmetadata = () => {
      window.clearTimeout(timer);
      done(audio.duration);
    };
    audio.onerror = () => {
      window.clearTimeout(timer);
      done(0);
    };
    audio.src = dataUrl;
  });
}

/** Converts a browser Blob (e.g., MediaRecorder webm) to base64 string for Electron IPC. */
export async function blobToBase64(blob: Blob): Promise<string> {
  const buf = await blob.arrayBuffer();
  return bytesToBase64(new Uint8Array(buf));
}
