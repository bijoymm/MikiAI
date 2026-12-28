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
  engine: 'local-xtts-v2' | 'cloud-gemini-tts' | 'local-espeak' | 'none';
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
  defaultMusicUrl?: string;
  signal?: AbortSignal;
  localStages?: Set<MediaStage>;
  onFallback?: (engine:string, reason:string) => void;
  offlineNarration?: (payload:{text:string;language:VideoLanguageKey}) => Promise<{
    ok:boolean;audioBase64?:string;durationSec?:number;error?:string;
  }>;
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
    storyboardScenes?: number;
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
    offlineNarration: bridge?.offlineNarration,
    localOllamaGenerate: bridge?.localOllamaGenerate,
    localComfyImage: bridge?.localComfyImage,
    localComfyVideo: bridge?.localComfyVideo,
  };
}

type MediaStage = 'script' | 'media' | 'tts' | 'video';
export class MediaPolicyError extends Error {}

export async function requestMedia<T>(
  api: ReturnType<typeof getDefaultAdapters>, stage: MediaStage, payload: object,
  read: (body: Record<string, unknown>) => T | Promise<T>
): Promise<T> {
  api.signal?.throwIfAborted();
  if (api.localStages?.has(stage)) throw Error('Cloud unavailable earlier in this video');
  const timeout = AbortSignal.timeout(({script:45000,tts:60000,media:100000,video:420000})[stage]);
  const signal = api.signal ? AbortSignal.any([api.signal, timeout]) : timeout;
  // The auth client may be refreshing its session before fetch sees the signal.
  // Bound the entire network operation, including that wait and the response body.
  let abort!: () => void;
  const stopped = new Promise<never>((_,reject) => {
    abort = () => reject(signal.reason);
    signal.addEventListener('abort',abort,{once:true});
  });
  const load = async () => {
    const response = await api.fetchImpl(api.workerBaseUrl.replace(/\/$/, '')+'/'+stage, {
      method:'POST', headers:{'Content-Type':'application/json'}, signal, body:JSON.stringify(payload),
    });
    return {response,data:await response.json().catch(()=>null)};
  };
  const {response,data} = await Promise.race([load(),stopped])
    .finally(()=>signal.removeEventListener('abort',abort));
  signal.throwIfAborted();
  const reason = [typeof data?.error === 'string' ? data.error : data?.error?.message,
    data?.promptFeedback?.blockReason, data?.candidates?.[0]?.finishReason, data?.reason,
    data?.message].filter(value=>typeof value==='string').join(' ');
  if (/safety|policy|prohibited|content filter|blocked content|responsible ai/i.test(reason)) {
    throw new MediaPolicyError('Gemini safety policy blocked this request.');
  }
  if (!response.ok || !data || data.ok === false || data.error || data.promptFeedback?.blockReason) {
    throw Error('Gemini HTTP '+response.status+(response.ok ? ' (empty or invalid response)' : ''));
  }
  return read(data);
}

export function localFallback(api:HybridAdapters, stage:MediaStage, err:unknown, engine?:string) {
  api.signal?.throwIfAborted();
  if (err instanceof MediaPolicyError) throw err;
  const reason = err instanceof Error ? err.message.slice(0,180) : 'Cloud unavailable';
  if (engine) {
    api.localStages?.add(stage);
    api.onFallback?.(engine, reason);
  }
  return reason;
}

async function validateMedia(base64:unknown, mime:string, kind:'audio'|'image') {
  if (typeof base64 !== 'string' || !base64.trim()) throw Error('No '+kind+' data received');
  // Decode before committing to an asset, while its local fallback is still available.
  if (typeof window !== 'undefined') {
    const url = 'data:'+mime+';base64,'+base64;
    if (kind === 'image') {
      const image = new Image();
      image.src = url;
      await image.decode();
    } else {
      const decoder = new OfflineAudioContext(1,1,24000);
      const bytes = Uint8Array.from(atob(base64), c=>c.charCodeAt(0));
      const decoded = await decoder.decodeAudioData(bytes.buffer);
      if (!decoded.length) throw Error('No playable audio');
    }
  }
  return base64;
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
  return `Live-action film still, realistic human proportions, natural skin, motivated light, cinematic depth of field. No titles, letters, charts, UI, captions or watermark: ${core}`;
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
    const {audioBase64,mimeType,durationSec} = await requestMedia(adapters,'tts',{
      text:cleanText,language:options.language,model:'gemini-3.8-flash-lite-tts',
    },async data=>{
      const mimeType = typeof data.mimeType === 'string' ? data.mimeType : 'audio/wav';
      const audioBase64 = await validateMedia(data.audioBase64,mimeType,'audio');
      return {audioBase64,mimeType,durationSec:Number(data.durationSec || 0)};
    });
    return {ok:true,audioBase64,mimeType,durationSec,audioUrl:'data:'+mimeType+';base64,'+audioBase64,
      engine:'cloud-gemini-tts',fallbackUsed:false,note:'Cloud Gemini TTS generated.'};
  } catch (err) {
    const reason = localFallback(adapters,'tts',err,adapters.offlineNarration && 'Offline voice');
    try {
      const voice = await adapters.offlineNarration?.({text:cleanText,language:options.language});
      adapters.signal?.throwIfAborted();
      if (!voice?.ok || !voice.audioBase64) throw Error(voice?.error || 'Open MIKI on Windows for offline narration.');
      return {ok:true,audioBase64:voice.audioBase64,mimeType:'audio/wav',durationSec:voice.durationSec || 0,
        audioUrl:'data:audio/wav;base64,'+voice.audioBase64,engine:'local-espeak',fallbackUsed:true,note:reason};
    } catch (error) {
      adapters.signal?.throwIfAborted();
      return {ok:false,mimeType:'audio/wav',durationSec:0,engine:'none',fallbackUsed:true,
        note:reason+' · '+(error instanceof Error ? error.message : 'Offline voice unavailable')};
    }
  }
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

  try {
    const {imageBase64,mimeType} = await requestMedia(adapters,'media',{
      kind:'image', model:'gemini-3.1-flash-lite-image',prompt,width:options.width ?? 1280,height:options.height ?? 720,
    },async data=>{
      const mimeType = typeof data.mimeType === 'string' ? data.mimeType : 'image/png';
      const imageBase64 = await validateMedia(data.imageBase64,mimeType,'image');
      return {imageBase64,mimeType};
    });
    return {ok:true,imageBase64,mimeType,imageUrl:'data:'+mimeType+';base64,'+imageBase64,
      engine:'cloud-gemini-image',fallbackUsed:false,note:'Gemini image generated.'};
  } catch (err) {
    cloudErr = localFallback(adapters,'media',err,adapters.localComfyImage && 'ComfyUI');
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
      cloudErr += ' · ' + (localImg.error || 'No ComfyUI image returned.');
    } catch (err) {
      adapters.signal?.throwIfAborted();
      cloudErr += ' · ' + (err instanceof Error ? err.message : 'ComfyUI unavailable');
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

  const systemPrompt = [
    'Direct a cinematic live-action short film. Return only JSON with title (file metadata) and scenes. Each scene contains only narration and visualPrompt.',
    'Write intimate, emotional spoken '+langLabel+' narration. Use concrete sensory details, natural pauses and short connected sentences. Never read shot directions aloud.',
    options.language==='bn' ? 'সহজ কথ্য বাংলায় গল্প বলুন। একজন মানুষের মনের কথায় গল্প এগিয়ে নিন। প্রতিটি বাক্য আগেরটির সঙ্গে মিলিয়ে পড়ুন। ছবিতে যা দেখা যাচ্ছে তার বিবরণ না দিয়ে চরিত্রটি কেন এমন করছে তা অনুভব করান।' : '',
    'Each visualPrompt is an English film shot. Describe a believable fictional adult, consistent face and wardrobe, physical action, environment, light source, lens, camera angle and camera movement. Vary framing across shots and maintain continuity.',
    'One uninterrupted take per prompt, one observable action. Begin with the subject, wardrobe, action and location, repeating identifying details verbatim in every shot. Keep the face and main action unobstructed. Use subtle camera motion. No internal cuts, new subplots or unrelated characters.',
    'No visible writing, typography, graphics, interface, logos or watermarks. Do not request slides, charts, statistics or chapter headings.',
  ].join(' ');
  const userPrompt = `Film a ${sceneCount}-scene story about ${JSON.stringify(topic)} lasting ${options.durationSec}s. Establish a character and a desire, show a turning point, then resolve it through action. At most ${Math.floor(options.durationSec * 1.8)} spoken words total. ${options.direction || ''}`;

  const parse = (text:string) => {
    const parsed = parseAiStoryboardJson(text);
    if (!parsed || parsed.scenes.some(scene=>!(scene.narration || scene.caption || scene.body.trim()))) {
      throw Error('Invalid or incomplete storyboard');
    }
    const scenes = attachNarrationAndCaptions(parsed.scenes, options.language);
    return {
      title:parsed.title || topic,subtitle:scenes[0].body,
      badgeText:parsed.badgeText || topic.toUpperCase().slice(0,20),
      theme:options.preferredTheme ?? parsed.theme ?? 'cyber',scenes,
      narrationScript:scenes.map(s=>s.narration || s.caption || s.body).join(' '),
    };
  };
  let cloudError:string;
  try {
    const board = await requestMedia(adapters,'script',{model,system:systemPrompt,prompt:userPrompt,json:true}, data=>{
      const body = data.text || data.reply || data.output_text || data;
      return parse(typeof body === 'string' ? body : JSON.stringify(body));
    });
    return {...board,engine:'cloud-gemini',fallbackUsed:false,note:'Storyboard generated via '+model};
  } catch (err) {
    cloudError = localFallback(adapters,'script',err,adapters.localOllamaGenerate && 'Ollama');
  }

  let localError = 'Local Ollama requires the Windows app.';
  if (adapters.localOllamaGenerate) {
    // Short, constrained JSON avoids the long repeated caption/metadata fields on 14B.
    const count = Math.min(4,sceneCount);
    for (const constrained of [true,false]) {
      adapters.signal?.throwIfAborted();
      try {
        const result = await adapters.localOllamaGenerate({
          model:'qwen2.5:14b',json:true,storyboardScenes:constrained ? count : undefined,
          system:systemPrompt,
          prompt:userPrompt.replace(sceneCount+'-scene',count+'-scene')+
            ' Use at most '+Math.max(3,Math.floor(options.durationSec*1.7/count))+' words per line. '+
            'Return {"title":"...","scenes":[{"narration":"...","visualPrompt":"..."}]} with '+count+' scenes.',
        });
        adapters.signal?.throwIfAborted();
        if (!result.ok || !result.text) {
          localError = result.error || 'No Ollama response';
          if (constrained && /format|schema|token limit|HTTP 400/i.test(localError)) continue;
          break;
        }
        return {...parse(result.text),engine:'local-ollama-qwen14b',fallbackUsed:true,
          note:'Local Ollama '+(result.model || 'Qwen 14B')+' · '+cloudError};
      } catch (err) {
        adapters.signal?.throwIfAborted();
        localError = err instanceof Error ? err.message : 'Ollama unavailable';
        if (!localError.includes('storyboard')) break;
      }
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
    note: 'Cloud · '+cloudError+' | Local · '+localError.slice(0,220),
  };
}

function attachNarrationAndCaptions(scenes: VideoScene[], language: VideoLanguageKey): VideoScene[] {
  return scenes.map((s) => {
    const caption = s.caption || (language === 'bn' ? s.body || s.headline : `${s.headline}. ${s.body}`.trim());
    return {
      ...s,
      headline:s.headline === 'Highlight' && s.narration ? s.narration.slice(0,80) : s.headline,
      body:s.body || (s.narration || '').slice(0,140),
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
