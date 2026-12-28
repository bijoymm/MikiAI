export type VideoResolutionKey = '720p' | '1080p' | '2k' | '4k';
export type VideoAspectKey = 'landscape' | 'portrait' | 'square';
export type VideoThemeKey = 'cyber' | 'emerald' | 'violet' | 'amber';
export type VideoEngineMode = 'ffmpeg' | 'remotion' | 'browser-webm';

export interface VideoResolutionSpec {
  width: number;
  height: number;
  label: string;
  fps: number;
  videoBitrateKbps: number;
  crf: number;
}

export type VideoSceneVisualKind = 'hero' | 'stats' | 'features' | 'timeline' | 'cta';
export const SCENE_MODES = {
  photo: 'Photo Motion', wan: 'AI Acting (Wan)', lipSync: 'Lip Sync', code: 'Custom Code',
} as const;
export type VideoSceneMode = keyof typeof SCENE_MODES;
export const SCENE_TRANSITIONS = { cut: 'Cut', fade: 'Crossfade' } as const;
export const SCENE_CAMERAS = { still: 'Static', push: 'Push in', pull: 'Pull back', pan: 'Pan right' } as const;
export const MAX_SCENE_SECONDS = 900;

export interface VideoScene {
  id: string;
  label: string;
  headline: string;
  body: string;
  bullets?: string[];
  accentMetric?: string;
  accentLabel?: string;
  visualKind: VideoSceneVisualKind;
  caption?: string;
  narration?: string;
  visualPrompt?: string;
  mode?: VideoSceneMode;
  durationSec?: number;
  transition?: keyof typeof SCENE_TRANSITIONS;
  camera?: keyof typeof SCENE_CAMERAS;
  visualStyle?: VideoProjectSpec['visualStyle'];
  code?: string;
  imageUrl?: string;
  videoUrl?: string;
  clipAudio?: boolean;
  clipDurationSec?: number;
  clipProvider?: 'gemini' | 'comfy';
  audioUrl?: string;
  audioDurationSec?: number;
  durationInFrames?: number;
}

export function getAuthoredSceneTimeline(scenes: VideoScene[], fps: number, durationSec: number) {
  let start = 0;
  return scenes.map((scene, index) => {
    const length = Math.max(1, Math.round(scene.durationSec == null
      ? scene.durationInFrames ?? durationSec * fps / scenes.length
      : clampNumber(scene.durationSec, 0.5, MAX_SCENE_SECONDS, 3) * fps));
    const fade = index && scene.transition === 'fade' ? Math.min(Math.round(fps * 0.35), Math.floor(length / 2)) : 0;
    const entry = { scene, start, length, fade };
    start += length;
    return entry;
  });
}

export function updateAuthoredScene(scene: VideoScene, patch: Partial<VideoScene>): VideoScene {
  const next = { ...scene, ...patch };
  const narrationChanged = next.narration !== scene.narration;
  const promptChanged = next.visualPrompt !== scene.visualPrompt || next.visualStyle !== scene.visualStyle;
  if (narrationChanged) {
    delete next.audioUrl;
    delete next.audioDurationSec;
  }
  if (promptChanged || next.mode !== scene.mode) {
    delete next.imageUrl;
  }
  if (promptChanged || next.mode !== scene.mode || next.camera !== scene.camera ||
      next.durationSec !== scene.durationSec || (narrationChanged && (next.mode === 'lipSync' || next.clipAudio))) {
    delete next.videoUrl;
    delete next.clipAudio;
    delete next.clipDurationSec;
    delete next.clipProvider;
  }
  return next;
}

export function sceneCameraTransform(camera: VideoScene['camera'], progress: number) {
  const t = Math.max(0, Math.min(progress, 1));
  switch (camera) {
    case 'push': return { scale: 1 + t * 0.18, offset: 0 };
    case 'pull': return { scale: 1.18 - t * 0.18, offset: 0 };
    case 'pan': return { scale: 1.18, offset: (0.5 - t) * 0.16 };
    default: return { scale: 1, offset: 0 };
  }
}

export interface VideoProjectSpec {
  title: string;
  subtitle: string;
  badgeText: string;
  topic?: string;
  scenes?: VideoScene[];
  authoredStoryboard?: boolean;
  outputFormat?: 'mp4' | 'webm';
  resolution: VideoResolutionKey;
  aspect: VideoAspectKey;
  durationSec: number;
  fps: number;
  theme: VideoThemeKey;
  /** Hybrid AI media controls (Owner voice requires consent) */
  voiceEngine?: 'local-cloned' | 'cloud-tts';
  motionMode?: 'slides' | 'action' | 'dialogue';
  narrationOverride?: string;
  recordedSpeech?: {url:string; name:string; seconds:number};
  visualStyle?: 'pixar-3d' | 'realistic' | 'motion-graphics';
  language?: 'bn' | 'en';
  musicMode?: 'auto' | 'selected' | 'off';
  musicLibrary?: Array<{name: string; url: string}>;
  musicVolume?: number;
  musicUrl?: string | null;
  musicBase64?: string | null;
  musicMimeType?: string | null;
  voiceoverUrl?: string | null;
  voiceoverBase64?: string | null;
  voiceoverMimeType?: string | null;
  enableCaptions?: boolean;
  /** Optional local video path chosen on Windows Desktop (.exe) for FFmpeg editing. */
  sourcePath?: string | null;
  sourceName?: string | null;
  /** FFmpeg edit controls */
  trimStartSec: number;
  trimEndSec: number | null;
  speed: number;
  muteAudio: boolean;
  volume: number;
  fadeInSec: number;
  fadeOutSec: number;
  burnOverlayText: boolean;
  outputFilename?: string;
}

export interface VideoEngineStatus {
  platform: 'electron' | 'web';
  ffmpegAvailable: boolean;
  ffmpegPath: string | null;
  ffmpegSource: 'bundled' | 'system' | 'none';
  remotionAvailable: boolean;
  downloadsDir: string | null;
}

export interface VideoRenderJob {
  id: string;
  engine: VideoEngineMode;
  status: 'idle' | 'preparing' | 'rendering' | 'completed' | 'cancelled' | 'error';
  progress: number;
  stage: string;
  resolution: VideoResolutionKey;
  aspect: VideoAspectKey;
  outputPath?: string | null;
  filename?: string | null;
  error?: string | null;
  startedAt: number;
  finishedAt?: number;
}

export interface VideoCommandIntent {
  matched: boolean;
  autoRender: boolean;
  openStudio: boolean;
  resolution?: VideoResolutionKey;
  aspect?: VideoAspectKey;
  durationSec?: number;
  speed?: number;
  muteAudio?: boolean;
  trimStartSec?: number;
  trimEndSec?: number;
  title?: string;
  subtitle?: string;
  topic?: string;
  scenes?: VideoScene[];
  theme?: VideoThemeKey;
  outputFormat?: 'mp4' | 'webm';
  summary: string;
}

export const RESOLUTION_LABELS: Record<VideoResolutionKey, string> = {
  '720p': 'HD 720p',
  '1080p': 'Full HD 1080p',
  '2k': '2K QHD',
  '4k': '4K UHD',
};

export const ASPECT_LABELS: Record<VideoAspectKey, string> = {
  landscape: '16:9 Landscape',
  portrait: '9:16 Portrait',
  square: '1:1 Square',
};

export const THEME_PALETTES: Record<
  VideoThemeKey,
  { name: string; primary: string; secondary: string; bgStart: string; bgEnd: string; glow: string }
> = {
  cyber: {
    name: 'Cyber Cyan',
    primary: '#38BDF8',
    secondary: '#8B5CF6',
    bgStart: '#040914',
    bgEnd: '#0C1A33',
    glow: 'rgba(56, 189, 248, 0.35)',
  },
  emerald: {
    name: 'Emerald Pulse',
    primary: '#10B981',
    secondary: '#38BDF8',
    bgStart: '#04120F',
    bgEnd: '#0B2421',
    glow: 'rgba(16, 185, 129, 0.35)',
  },
  violet: {
    name: 'Nebula Violet',
    primary: '#A78BFA',
    secondary: '#38BDF8',
    bgStart: '#09061A',
    bgEnd: '#1B1136',
    glow: 'rgba(167, 139, 250, 0.35)',
  },
  amber: {
    name: 'Solar Gold',
    primary: '#F59E0B',
    secondary: '#FB7185',
    bgStart: '#140C04',
    bgEnd: '#261808',
    glow: 'rgba(245, 158, 11, 0.32)',
  },
};

// Blank layouts available to composition templates. New projects have no scenes.
export const DEFAULT_VIDEO_SCENES: VideoScene[] = [
  { id: 'scene-hero', label: 'INTRO', headline: '', body: '', visualKind: 'hero' },
  { id: 'scene-stats', label: 'IMPACT', headline: '', body: '', visualKind: 'stats' },
  { id: 'scene-features', label: 'HIGHLIGHTS', headline: '', body: '', visualKind: 'features' },
  { id: 'scene-cta', label: 'OUTRO', headline: '', body: '', visualKind: 'cta' },
];

export const DEFAULT_VIDEO_SPEC: VideoProjectSpec = {
  title: '',
  subtitle: '',
  badgeText: '',
  topic: '',
  scenes: [],
  outputFormat: 'mp4',
  resolution: '1080p',
  aspect: 'landscape',
  durationSec: 12,
  fps: 30,
  theme: 'cyber',
  voiceEngine: 'cloud-tts',
  visualStyle: 'realistic',
  motionMode: 'action',
  language: 'bn',
  musicVolume: 0.15,
  musicUrl: null,
  musicBase64: null,
  musicMimeType: 'audio/wav',
  voiceoverUrl: null,
  voiceoverBase64: null,
  voiceoverMimeType: 'audio/wav',
  enableCaptions: false,
  sourcePath: null,
  sourceName: null,
  trimStartSec: 0,
  trimEndSec: null,
  speed: 1,
  muteAudio: false,
  volume: 1,
  fadeInSec: 0.4,
  fadeOutSec: 0.6,
  burnOverlayText: false,
};

/**
 * Returns guaranteed even-pixel dimensions for H.264/libx264 compatibility
 * across all resolution & aspect combinations.
 */
export function getVideoDimensions(
  resolution: VideoResolutionKey,
  aspect: VideoAspectKey
): VideoResolutionSpec {
  const table: Record<VideoResolutionKey, { short: number; long: number; bitrate: number; crf: number; label: string }> = {
    '720p': { short: 720, long: 1280, bitrate: 4500, crf: 23, label: '720p' },
    '1080p': { short: 1080, long: 1920, bitrate: 8500, crf: 20, label: '1080p' },
    '2k': { short: 1440, long: 2560, bitrate: 16000, crf: 18, label: '2K' },
    '4k': { short: 2160, long: 3840, bitrate: 32000, crf: 17, label: '4K' },
  };
  const cfg = table[resolution] ?? table['1080p'];
  let width = cfg.long;
  let height = cfg.short;
  if (aspect === 'portrait') {
    width = cfg.short;
    height = cfg.long;
  } else if (aspect === 'square') {
    width = cfg.short;
    height = cfg.short;
  }
  // Enforce even dimensions for yuv420p codecs
  width = width % 2 === 0 ? width : width + 1;
  height = height % 2 === 0 ? height : height + 1;
  return {
    width,
    height,
    label: `${cfg.label} (${width}×${height})`,
    fps: 30,
    videoBitrateKbps: cfg.bitrate,
    crf: cfg.crf,
  };
}

/** Strips control chars and FFmpeg filtergraph metacharacters from drawtext input. */
export function sanitizeOverlayText(input: string, maxLen = 80): string {
  return String(input ?? '')
    .replace(/[\x00-\x1F\x7F]/g, ' ')
    .replace(/[\\':;,%[\]{}|<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/** Generates a safe, path-traversal-proof output filename. */
export function buildSafeOutputFilename(
  rawBase: string,
  resolution: VideoResolutionKey,
  aspect: VideoAspectKey,
  ext: 'mp4' | 'webm'
): string {
  const safeBase =
    String(rawBase ?? 'miki-video')
      .replace(/[/\\]+/g, '-')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/-+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'miki-video';
  const suffix = `${resolution}-${aspect}`;
  return `${safeBase.toLowerCase()}-${suffix}.${ext}`;
}

export function clampNumber(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

/**
 * Pure, shell-safe FFmpeg argument array builder.
 * Never returns a shell string — always pass directly to `spawn(bin, args, { shell: false })`.
 */
export function buildFfmpegArgs(spec: {
  inputPath: string;
  outputPath: string;
  resolution: VideoResolutionKey;
  aspect: VideoAspectKey;
  durationSec?: number;
  trimStartSec?: number;
  trimEndSec?: number | null;
  speed?: number;
  muteAudio?: boolean;
  volume?: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  title?: string;
  burnOverlayText?: boolean;
  fps?: number;
}): string[] {
  const dims = getVideoDimensions(spec.resolution, spec.aspect);
  const fps = clampNumber(spec.fps ?? dims.fps, 15, 60, 30);
  const trimStart = clampNumber(spec.trimStartSec ?? 0, 0, 86400, 0);
  const trimEnd =
    spec.trimEndSec !== null && spec.trimEndSec !== undefined
      ? clampNumber(spec.trimEndSec, trimStart + 0.5, 86400, trimStart + 5)
      : null;
  const speed = clampNumber(spec.speed ?? 1, 0.25, 4, 1);
  const volume = clampNumber(spec.volume ?? 1, 0, 2, 1);
  const fadeIn = clampNumber(spec.fadeInSec ?? 0, 0, 5, 0);
  const fadeOut = clampNumber(spec.fadeOutSec ?? 0, 0, 5, 0);

  const args: string[] = ['-y', '-hide_banner', '-loglevel', 'info'];

  if (trimStart > 0) {
    args.push('-ss', trimStart.toFixed(2));
  }
  if (trimEnd !== null) {
    args.push('-to', trimEnd.toFixed(2));
  }

  args.push('-i', spec.inputPath);

  const vf: string[] = [
    `scale=${dims.width}:${dims.height}:force_original_aspect_ratio=decrease`,
    `pad=${dims.width}:${dims.height}:(ow-iw)/2:(oh-ih)/2:color=#040914`,
    'setsar=1',
    `fps=${Math.round(fps)}`,
  ];

  if (Math.abs(speed - 1) > 0.01) {
    vf.push(`setpts=${(1 / speed).toFixed(4)}*PTS`);
  }
  if (fadeIn > 0.05) {
    vf.push(`fade=t=in:st=0:d=${fadeIn.toFixed(2)}`);
  }
  if (fadeOut > 0.05 && trimEnd !== null) {
    const outDuration = Math.max(0.5, (trimEnd - trimStart) / speed);
    const fadeStart = Math.max(0, outDuration - fadeOut);
    vf.push(`fade=t=out:st=${fadeStart.toFixed(2)}:d=${fadeOut.toFixed(2)}`);
  }

  args.push('-vf', vf.join(','));

  if (spec.muteAudio) {
    args.push('-an');
  } else {
    const af: string[] = [];
    if (Math.abs(speed - 1) > 0.01) {
      // FFmpeg atempo supports 0.5..2.0 per filter; chain if outside range
      let remaining = speed;
      while (remaining > 2.0) {
        af.push('atempo=2.0');
        remaining /= 2.0;
      }
      while (remaining < 0.5) {
        af.push('atempo=0.5');
        remaining /= 0.5;
      }
      af.push(`atempo=${remaining.toFixed(4)}`);
    }
    if (Math.abs(volume - 1) > 0.01) {
      af.push(`volume=${volume.toFixed(2)}`);
    }
    if (af.length > 0) {
      args.push('-af', af.join(','));
    }
    args.push('-c:a', 'aac', '-b:a', '192k');
  }

  args.push(
    '-c:v',
    'libx264',
    '-preset',
    'medium',
    '-crf',
    String(dims.crf),
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    spec.outputPath
  );

  return args;
}

/** Parses `time=HH:MM:SS.xx` from FFmpeg stderr into seconds. */
export function parseFfmpegTimeSeconds(stderrLine: string): number | null {
  const match = stderrLine.match(/time=(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  const s = Number(match[3]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(s)) return null;
  return h * 3600 + m * 60 + s;
}

/** Parses `Duration: HH:MM:SS.xx` from FFmpeg stderr into seconds. */
export function parseFfmpegDurationSeconds(stderrLine: string): number | null {
  const match = stderrLine.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2}(?:\.\d+)?)/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  const s = Number(match[3]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || !Number.isFinite(s)) return null;
  return h * 3600 + m * 60 + s;
}

/**
 * Extracts a clean topic phrase from natural-language EN/Banglish/BN video prompts.
 * Example: "AI future niye ekta 4k video banao" -> "AI future"
 */
export function extractVideoTopic(rawInput: string): string {
  const original = String(rawInput ?? '').trim();
  const quoted = original.match(/(?:about|on|topic|title|text|caption|niye|নিয়ে|বিষয়ে)\s*(?:is|as|:|=)?\s*["'“”]([^"'“”]{2,80})["'“”]/i);
  if (quoted) return quoted[1].trim();

  // Pattern: "<topic> niye/নিয়ে ..."
  const bnAbout = original.match(/^(.{2,72}?)\s+(?:niye|diye|somporke|bishoye|নিয়ে|দিয়ে|সম্পর্কে|বিষয়ে|নিয়ে|বিষয়ে)(?=\s|$)/i);
  if (bnAbout) {
    const cleaned = cleanTopicTokens(bnAbout[1]);
    if (cleaned.length >= 2) return cleaned;
  }

  // Pattern: "... about/on/for <topic>"
  const enAbout = original.match(/\b(?:about|on|regarding|for|showing|promo\s+for)\s+(.+)$/i);
  if (enAbout) {
    const cleaned = cleanTopicTokens(enAbout[1]);
    if (cleaned.length >= 2) return cleaned;
  }

  const fallback = cleanTopicTokens(original);
  return fallback.length >= 3 ? fallback : '';
}

function cleanTopicTokens(raw: string): string {
  return String(raw ?? '')
    .replace(/\b(4k|2160p?|2k|1440p?|1080p?|720p?|full\s*hd|uhd|qhd|fhd|hd)\b/gi, ' ')
    .replace(/\b(landscape|portrait|vertical|horizontal|square|reel|reels|short|shorts|tiktok|youtube|16\s*[:x]\s*9|9\s*[:x]\s*16|1\s*[:x]\s*1)\b/gi, ' ')
    .replace(/\b(mp4|webm|format|render|export|download|downlod|save|to|downloads?|folder|preview|proview|code)\b/gi, ' ')
    .replace(/\b(make|create|generate|edit|build|please|give|me|a|an|the|this|ekta|ekti|amake|kore|dao|daw|koro|banao|banano|baniye|banaw|banate|video|vid|vdo|in|with|and|from|niye|diye)\b/gi, ' ')
    .replace(/ভিডিও|রিল|শর্টস|বানাও|বানাতে|বানিয়ে|করে|দাও|একটা|একটি|ডাউনলোড|রেন্ডার|প্রিভিউ|কোড|পোর্ট্রেট|ল্যান্ডস্কেপ|৪কে|২কে|এমপি৪|সেভ|করো|ফোল্ডারে/g, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*(?:sec|secs|second|seconds|s|x)\b/gi, ' ')
    .replace(/[.,!?;:"'“”()[\]{}|]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 64);
}

/**
 * Generates a real 4-scene, topic-tailored storyboard with NO MIKI avatar orb.
 * Works instantaneously offline inside Windows .exe and on Web.
 */
export function buildTopicStoryboard(
  rawTopic: string,
  preferredTheme?: VideoThemeKey
): {
  title: string;
  subtitle: string;
  badgeText: string;
  theme: VideoThemeKey;
  scenes: VideoScene[];
} {
  const topic = (rawTopic || 'Modern Story').trim();
  const displayTopic = topic.charAt(0).toUpperCase() + topic.slice(1);
  const low = topic.toLowerCase();

  let theme: VideoThemeKey = preferredTheme ?? 'cyber';
  let badgeText = displayTopic.toUpperCase().slice(0, 22);
  let scenes: VideoScene[];

  if (/\b(travel|tour|bangladesh|nature|beach|coxs|cox|sylhet|mountain|trip|vlog|river|sea)\b|ভ্রমণ|বাংলাদেশ|প্রকৃতি|সমুদ্র|পাহাড়/i.test(low)) {
    theme = preferredTheme ?? 'emerald';
    badgeText = 'TRAVEL · GUIDE';
    scenes = [
      {
        id: 'sc-1',
        label: 'DESTINATION',
        headline: displayTopic,
        body: 'Breathtaking landscapes, vibrant culture, and unforgettable moments.',
        visualKind: 'hero',
      },
      {
        id: 'sc-2',
        label: 'TOP SPOTS',
        headline: 'Must-Visit Highlights',
        body: `Discover the signature views and experiences of ${displayTopic}.`,
        bullets: ['Golden-Hour Scenic Views', 'Local Food & Street Culture', 'Hidden Gems & Photo Trails'],
        visualKind: 'features',
      },
      {
        id: 'sc-3',
        label: 'JOURNEY',
        headline: 'Plan Your Perfect Route',
        body: 'Smooth day-by-day itinerary crafted for effortless exploration.',
        bullets: ['Morning Exploration', 'Local Cuisine Break', 'Sunset Viewpoint Finale'],
        visualKind: 'timeline',
      },
      {
        id: 'sc-4',
        label: 'EXPLORE',
        headline: `Experience ${displayTopic}`,
        body: 'Save this guide and share your next adventure.',
        visualKind: 'cta',
      },
    ];
  } else if (/\b(coffee|food|restaurant|cafe|burger|pizza|recipe|cook|tea|bakery|biryani|kitchen)\b|খাবার|কফি|রেস্টুরেন্ট|রেসিপি|বিরিয়ানি/i.test(low)) {
    theme = preferredTheme ?? 'amber';
    badgeText = 'TASTE · SPECIAL';
    scenes = [
      {
        id: 'sc-1',
        label: 'FEATURED',
        headline: displayTopic,
        body: 'Introduce the dish and describe its flavors.',
        visualKind: 'hero',
      },
      {
        id: 'sc-2',
        label: 'SIGNATURE',
        headline: 'Ingredients and Preparation',
        body: 'Show the ingredients and preparation behind the dish.',
        visualKind: 'features',
      },
      {
        id: 'sc-3',
        label: 'POPULARITY',
        headline: 'Customer Feedback',
        body: 'Include a verified rating or customer review if available.',
        visualKind: 'stats',
      },
      {
        id: 'sc-4',
        label: 'ORDER NOW',
        headline: 'Taste It Today',
        body: `Don't miss out on ${displayTopic} — visit or order now.`,
        visualKind: 'cta',
      },
    ];
  } else if (/\b(business|marketing|sales|startup|brand|promo|product|launch|shop|store|agency|ecommerce|offer|discount)\b|ব্যবসা|মার্কেটিং|প্রোমো|অফার|শপ/i.test(low)) {
    theme = preferredTheme ?? 'amber';
    badgeText = 'PROMO · LAUNCH';
    scenes = [
      {
        id: 'sc-1',
        label: 'SPOTLIGHT',
        headline: displayTopic,
        body: 'Built to capture attention and convert viewers into customers.',
        visualKind: 'hero',
      },
      {
        id: 'sc-2',
        label: 'RESULTS',
        headline: 'Measure the Results',
        body: 'Include verified results if available.',
        visualKind: 'stats',
      },
      {
        id: 'sc-3',
        label: 'KEY BENEFITS',
        headline: 'Everything Your Audience Needs',
        body: 'Clear value delivered in seconds.',
        bullets: ['Standout Visual Identity', 'Trusted Quality & Support', 'Instant Call to Action'],
        visualKind: 'features',
      },
      {
        id: 'sc-4',
        label: 'TAKE ACTION',
        headline: `Launch ${displayTopic}`,
        body: 'Connect today and unlock your next milestone.',
        visualKind: 'cta',
      },
    ];
  } else if (/\b(learn|course|tutorial|tips|guide|how\s+to|study|exam|education|lesson|english|math|career|skill)\b|শিক্ষা|টিপস|কোর্স|টিউটোরিয়াল|পড়াশোনা/i.test(low)) {
    theme = preferredTheme ?? 'violet';
    badgeText = 'LEARN · GUIDE';
    scenes = [
      {
        id: 'sc-1',
        label: 'LESSON',
        headline: displayTopic,
        body: 'Simple, structured steps you can apply immediately.',
        visualKind: 'hero',
      },
      {
        id: 'sc-2',
        label: 'ROADMAP',
        headline: 'Step-by-Step Path',
        body: `Master ${displayTopic} with clarity and zero overwhelm.`,
        bullets: ['Step 1: Core Foundations', 'Step 2: Real Practice', 'Step 3: Build & Review'],
        visualKind: 'timeline',
      },
      {
        id: 'sc-3',
        label: 'KEY TIPS',
        headline: 'What Makes the Difference',
        body: 'Focus on consistent daily execution.',
        bullets: ['Keep Notes Concise', 'Practice Active Recall', 'Track Weekly Progress'],
        visualKind: 'features',
      },
      {
        id: 'sc-4',
        label: 'NEXT STEP',
        headline: 'Start Learning Today',
        body: `Bookmark this guide on ${displayTopic} and keep growing.`,
        visualKind: 'cta',
      },
    ];
  } else if (/\b(ai|tech|coding|code|software|app|robot|future|cyber|cloud|web|data|crypto|space|science)\b|এআই|টেক|ভবিষ্যৎ|কোডিং|সফটওয়্যার|বিজ্ঞান/i.test(low)) {
    theme = preferredTheme ?? 'cyber';
    badgeText = 'TECH · INSIGHT';
    scenes = [
      {
        id: 'sc-1',
        label: 'FUTURE FOCUS',
        headline: displayTopic,
        body: 'How modern innovation is reshaping work, speed, and creativity.',
        visualKind: 'hero',
      },
      {
        id: 'sc-2',
        label: 'MOMENTUM',
        headline: 'Adoption and Impact',
        body: 'Describe adoption and include measured impact if available.',
        visualKind: 'stats',
      },
      {
        id: 'sc-3',
        label: 'BREAKTHROUGHS',
        headline: 'Three Shifts to Watch',
        body: 'What leaders and builders are focusing on right now.',
        bullets: ['Smarter Autonomous Workflows', 'Real-Time Insights & Speed', 'Human-Centered Design'],
        visualKind: 'features',
      },
      {
        id: 'sc-4',
        label: 'STAY AHEAD',
        headline: `Ready for ${displayTopic}?`,
        body: 'Follow for more breakdowns and practical builds.',
        visualKind: 'cta',
      },
    ];
  } else {
    theme = preferredTheme ?? 'cyber';
    badgeText = 'FEATURE · STORY';
    scenes = [
      {
        id: 'sc-1',
        label: 'INTRO',
        headline: displayTopic,
        body: `A crisp visual breakdown exploring what makes ${displayTopic} stand out.`,
        visualKind: 'hero',
      },
      {
        id: 'sc-2',
        label: 'HIGHLIGHTS',
        headline: `Inside ${displayTopic}`,
        body: 'Three essential points presented cleanly.',
        bullets: [
          `Core Idea of ${displayTopic}`,
          'Why It Matters Right Now',
          'Practical Takeaways Ahead',
        ],
        visualKind: 'features',
      },
      {
        id: 'sc-3',
        label: 'TIMELINE',
        headline: 'How It Comes Together',
        body: 'From spark to final result.',
        bullets: ['01 · Discover the Vision', '02 · Focus on Key Value', '03 · Take the Next Step'],
        visualKind: 'timeline',
      },
      {
        id: 'sc-4',
        label: 'WRAP UP',
        headline: displayTopic,
        body: 'Thanks for watching — explore more stories anytime.',
        visualKind: 'cta',
      },
    ];
  }

  return {
    title: displayTopic,
    subtitle: scenes[0].body,
    badgeText,
    theme,
    scenes,
  };
}

/**
 * Safely parses an AI-generated JSON storyboard reply into validated VideoScenes.
 * Returns null if the AI reply does not contain a valid scenes array.
 */
export function parseAiStoryboardJson(
  rawText: string
): { title?: string; badgeText?: string; theme?: VideoThemeKey; scenes: VideoScene[] } | null {
  const txt = String(rawText ?? '');
  const jsonMatch = txt.match(/```(?:json)?\s*([\s\S]*?)```/i) || txt.match(/(\{[\s\S]*"scenes"[\s\S]*\})/);
  if (!jsonMatch) return null;
  try {
    const parsed = JSON.parse(jsonMatch[1]) as {
      title?: unknown;
      badgeText?: unknown;
      theme?: unknown;
      scenes?: unknown;
    };
    const rawScenes = parsed.scenes;
    if (!Array.isArray(rawScenes) || rawScenes.length < 2) return null;
    const allowedKinds: VideoSceneVisualKind[] = ['hero', 'stats', 'features', 'timeline', 'cta'];
    const allowedThemes: VideoThemeKey[] = ['cyber', 'emerald', 'violet', 'amber'];
    const scenes: VideoScene[] = rawScenes.slice(0, 12).map((item, idx) => {
      const s = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const rawKind = String(s.visualKind || 'hero') as VideoSceneVisualKind;
      const visualKind: VideoSceneVisualKind = allowedKinds.includes(rawKind)
        ? rawKind
        : idx === 0
          ? 'hero'
          : idx === rawScenes.length - 1
            ? 'cta'
            : 'features';
      const narration = typeof s.narration === 'string' ? s.narration.trim() : '';
      const caption = typeof s.caption === 'string' ? s.caption.trim() : narration;
      return {
        id: `ai-sc-${idx + 1}`,
        label: String(s.label || `SCENE ${idx + 1}`).slice(0, 24).toUpperCase(),
        headline: String(s.headline || 'Highlight').slice(0, 80),
        body: String(s.body || '').slice(0, 140),
        narration: narration || undefined,
        visualPrompt: typeof s.visualPrompt === 'string' ? s.visualPrompt.trim().slice(0, 800) : undefined,
        caption: caption ? caption.slice(0, 220) : undefined,
        bullets: Array.isArray(s.bullets)
          ? s.bullets.slice(0, 4).map((b) => String(b).slice(0, 64))
          : undefined,
        accentMetric: typeof s.accentMetric === 'string' ? s.accentMetric.slice(0, 16) : undefined,
        accentLabel: typeof s.accentLabel === 'string' ? s.accentLabel.slice(0, 28) : undefined,
        visualKind,
      };
    });
    const theme = allowedThemes.includes(String(parsed.theme) as VideoThemeKey)
      ? (String(parsed.theme) as VideoThemeKey)
      : undefined;
    return {
      title: typeof parsed.title === 'string' ? parsed.title.slice(0, 80) : undefined,
      badgeText: typeof parsed.badgeText === 'string' ? parsed.badgeText.slice(0, 28) : undefined,
      theme,
      scenes,
    };
  } catch {
    return null;
  }
}

/**
 * Natural-language video editing & rendering command parser.
 * Supports English, Banglish, and Bengali phrases.
 */
export function parseVideoCommandIntent(rawInput: string): VideoCommandIntent {
  const text = String(rawInput ?? '').trim().replace(/[০-৯]/g, d => String(d.charCodeAt(0)-0x9e6));
  const lower = text.toLowerCase();

  const videoKeyword =
    /\b(video|vid|vdo|reel|reels|short|shorts|tiktok|remotion|ffmpeg|render|export|edit\s+video|make\s+video|video\s+studio)\b|ভিডিও|রিল|শর্টস|রেন্ডার/i.test(
      text
    );
  const resKeyword = /\b(4k|2160p?|2k|1440p?|1080p?|full\s*hd|720p?)\b|[4৪]কে|[2২]কে/i.test(text);
  const previewOrCodeKeyword =
    /\b(preview|proview|play|code|scene|template)\b|প্রিভিউ|প্লে|কোড/i.test(text);
  const downloadKeyword =
    /\b(download|downlod|save\s+to\s+downloads|downloads?\s+folder|export|render)\b|ডাউনলোড|এক্সপোর্ট|রেন্ডার/i.test(
      text
    );

  if (!videoKeyword && !(resKeyword && (downloadKeyword || previewOrCodeKeyword))) {
    return { matched: false, autoRender: false, openStudio: false, summary: '' };
  }

  let resolution: VideoResolutionKey | undefined;
  if (/\b(4k|2160p?|uhd)\b|[4৪]কে/i.test(text)) resolution = '4k';
  else if (/\b(2k|1440p?|qhd)\b|[2২]কে/i.test(text)) resolution = '2k';
  else if (/\b(1080p?|full\s*hd|fhd)\b/i.test(text)) resolution = '1080p';
  else if (/\b(720p?|hd)\b/i.test(text)) resolution = '720p';

  let aspect: VideoAspectKey | undefined;
  if (/\b(portrait|vertical|9\s*[:x]\s*16|reel|reels|short|shorts|tiktok|mobile)\b|পোর্ট্রেট|ভার্টিক্যাল/i.test(text)) {
    aspect = 'portrait';
  } else if (/\b(square|1\s*[:x]\s*1|instagram\s+post)\b|স্কয়ার/i.test(text)) {
    aspect = 'square';
  } else if (/\b(landscape|horizontal|16\s*[:x]\s*9|youtube|wide)\b|ল্যান্ডস্কেপ/i.test(text)) {
    aspect = 'landscape';
  }

  let durationSec: number | undefined;
  const minMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:min|mins|minute|minutes|মিনিট)(?=\s|$|[.,!?]|ের)/i);
  const durMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:sec|secs|second|seconds|s|সেকেন্ড)(?=\s|$|[.,!?]|ের)/i);
  if (minMatch) {
    durationSec = Math.round(clampNumber(Number(minMatch[1]) * 60, 4, 900, 60));
  } else if (durMatch) {
    durationSec = Math.round(clampNumber(Number(durMatch[1]), 4, 900, 12));
  }

  let speed: number | undefined;
  const speedMatch = text.match(/(\d+(?:\.\d+)?)\s*x\s*(?:speed|fast|slow)?/i);
  if (speedMatch) {
    speed = clampNumber(Number(speedMatch[1]), 0.25, 4, 1);
  } else if (/\bslow\s*(?:mo|motion)\b|স্লো/i.test(text)) {
    speed = 0.5;
  } else if (/\bfast\s*(?:forward|motion)\b|স্পিড/i.test(text)) {
    speed = 1.5;
  }

  let muteAudio: boolean | undefined;
  if (/\b(mute|no\s+audio|remove\s+audio|silent|without\s+sound)\b|মিউট|সাউন্ড\s*বাদ/i.test(text)) {
    muteAudio = true;
  } else if (/\b(unmute|with\s+audio|keep\s+audio)\b/i.test(text)) {
    muteAudio = false;
  }

  let trimStartSec: number | undefined;
  let trimEndSec: number | undefined;
  const rangeMatch = text.match(/(?:trim|cut|from|কেটে)\s*(\d+(?:\.\d+)?)\s*(?:s|sec|সেকেন্ড)?\s*(?:to|from|-|থেকে)\s*(\d+(?:\.\d+)?)/i);
  if (rangeMatch) {
    const start = Number(rangeMatch[1]);
    const end = Number(rangeMatch[2]);
    if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
      trimStartSec = Math.max(0, start);
      trimEndSec = end;
    }
  }

  let theme: VideoThemeKey | undefined;
  if (/\b(green|emerald)\b/i.test(lower)) theme = 'emerald';
  else if (/\b(purple|violet|nebula)\b/i.test(lower)) theme = 'violet';
  else if (/\b(gold|amber|orange)\b/i.test(lower)) theme = 'amber';
  else if (/\b(blue|cyan|cyber)\b/i.test(lower)) theme = 'cyber';

  let outputFormat: 'mp4' | 'webm' | undefined;
  if (/\bwebm\b/i.test(lower)) outputFormat = 'webm';
  else if (/\bmp4\b|এমপি৪/i.test(text)) outputFormat = 'mp4';

  let title: string | undefined;
  let subtitle: string | undefined;
  let badgeTextTopic: string | undefined;
  let scenes: VideoScene[] | undefined;

  const quotedTitle = text.match(/(?:title|text|caption|headline|নাম|টাইটেল)\s*(?:is|as|:|=)?\s*["'“”]([^"'“”]{2,64})["'“”]/i);
  if (quotedTitle) {
    title = quotedTitle[1].trim();
  }

  const extractedTopic = extractVideoTopic(text);
  const topic = title || extractedTopic;
  if (topic) {
    const board = buildTopicStoryboard(topic, theme);
    title = title || board.title;
    subtitle = board.subtitle;
    theme = theme || board.theme;
    scenes = board.scenes;
    badgeTextTopic = board.badgeText;
    void badgeTextTopic;
  }

  const wantsPreviewOnly =
    previewOrCodeKeyword &&
    !/\b(render|export|download|downlod|save|save\s+to\s+downloads)\b|ডাউনলোড|সেভ|রেন্ডার|এক্সপোর্ট/i.test(
      text
    );
  const autoRender =
    !wantsPreviewOnly &&
    /\b(render|export|download|downlod|save|save\s+to\s+downloads|make\s+and\s+download|rakho|dao|banao|baniye|banaw|banate)\b|ডাউনলোড|সেভ|রেন্ডার|এক্সপোর্ট|বানাও|বানাতে|বানিয়ে|করে\s*দাও/i.test(
      text
    );

  const parts: string[] = [];
  if (topic) parts.push(`Topic "${topic}"`);
  if (resolution) parts.push(RESOLUTION_LABELS[resolution]);
  if (aspect) parts.push(ASPECT_LABELS[aspect]);
  if (outputFormat) parts.push(outputFormat.toUpperCase());
  if (durationSec) parts.push(`${durationSec}s`);
  if (speed && speed !== 1) parts.push(`${speed}x`);
  if (muteAudio) parts.push('Muted');
  if (trimStartSec !== undefined && trimEndSec !== undefined) {
    parts.push(`Trim ${trimStartSec}s–${trimEndSec}s`);
  }

  return {
    matched: true,
    autoRender,
    openStudio: true,
    resolution,
    aspect,
    durationSec,
    speed,
    muteAudio,
    trimStartSec,
    trimEndSec,
    title,
    subtitle,
    topic: topic || undefined,
    scenes,
    theme,
    outputFormat,
    summary: parts.length > 0 ? parts.join(' · ') : 'Open Video Studio',
  };
}
