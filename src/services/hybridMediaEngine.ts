// Voice cloning is opt-in and only available through the desktop consent dialog.
import { CLOUD_FALLBACK_ENDPOINT, fetchWithWorkerAuth } from './workerClient';
import {
  buildTopicStoryboard,
  parseAiStoryboardJson,
  type VideoScene,
  type VideoThemeKey,
} from './videoStudio';

export type VoiceEnginePreference = 'local-cloned' | 'cloud-tts';
export type VisualStyleKey = 'pixar-3d' | 'realistic' | 'motion-graphics';
export type VideoLanguageKey = 'bn' | 'en';

export const MAX_VIDEO_DURATION_SEC = 900; // Maximum length of a single export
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
  localComfyVideo?: (payload: {
    imageBase64: string; mimeType: string; prompt: string; seconds: number; portrait: boolean; audioBase64?: string;
  }) => Promise<{ok:boolean; videoBase64?:string; error?:string}>;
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

export function getDefaultAdapters(): Required<Pick<HybridAdapters, 'workerBaseUrl' | 'fetchImpl'>> &
  Omit<HybridAdapters, 'workerBaseUrl' | 'fetchImpl'> {
  const bridge = typeof window !== 'undefined' ? window.mikiDesktop?.engines : undefined;
  return {
    workerBaseUrl: CLOUD_FALLBACK_ENDPOINT,
    fetchImpl: fetchWithWorkerAuth,
    localVoiceTts: bridge?.localVoiceTts,
    localOllamaGenerate: bridge?.localOllamaGenerate,
    localComfyImage: bridge?.localComfyImage,
    localComfyVideo: bridge?.localComfyVideo,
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

export function selectVisualStylePrompt(scene: VideoScene, style: VisualStyleKey): string {
  const core = scene.visualPrompt || `${scene.headline}. ${scene.body}`.slice(0, 220);
  if (style === 'pixar-3d') {
    return `Original 3D cartoon movie frame, expressive stylized characters, cinematic warm volumetric lighting, rich textures, clean composition, no text, no watermark: ${core}`;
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
  const preference = options.preference ?? 'cloud-tts';
  let localFailureNote = '';

  // The desktop process checks permission for this script.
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
    return { ok: false, mimeType: 'audio/wav', durationSec: 0, engine: 'none',
      fallbackUsed: false, note: localFailureNote };
  }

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
          fallbackUsed: false,
          note: 'Cloud Gemini TTS generated.',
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

  // 2. Local ComfyUI with the installed checkpoint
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
          note: `ComfyUI fallback used (${cloudErr || 'cloud limit'}).`,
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
    note: `Visual image unavailable (${cloudErr || 'no provider'}).`,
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
    direction?: string;
  },
  customAdapters?: HybridAdapters
): Promise<ScriptGenerationResult> {
  const adapters = { ...getDefaultAdapters(), ...customAdapters };
  const langLabel = options.language === 'bn' ? 'Bengali' : 'English';
  const sceneCount = Math.min(8, Math.max(2, Math.round(options.durationSec / 7)));
  const model = options.codingMode ? 'gemini-4-hydrogen' : 'gemini-3.5-flash-lite';

  const systemPrompt =
    'You are a video storyboard director. Return ONLY valid JSON with keys: title, badgeText, theme (cyber|emerald|violet|amber), scenes (array of objects with label, headline, body, narration, caption, visualPrompt (detailed original composition, consistent character descriptions and setting across frames), visualKind [hero|stats|features|timeline|cta], optional bullets[], optional accentMetric, optional accentLabel).';
  const userPrompt = `Create a ${sceneCount}-scene ${langLabel} video storyboard about "${topic}" (~${options.durationSec}s total). Tell a coherent original story with a beginning, a change and a resolution. Total narration at most ${Math.floor(options.durationSec * 1.8)} words. Write narration and a short caption naturally in ${langLabel}. ${options.direction || ""}`;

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
          narrationScript: scenes.map((s) => s.narration || s.caption || s.body).join(' '),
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
            narrationScript: scenes.map((s) => s.narration || s.caption || s.body).join(' '),
            engine: 'local-ollama-qwen14b',
            fallbackUsed: true,
            note: `Local Ollama ${ollama.model || "Qwen 14B"} fallback used (${cloudError}).`,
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
    narrationScript: scenes.map((s) => s.narration || s.caption || s.body).join(' '),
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
