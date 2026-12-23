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

export interface VideoProjectSpec {
  title: string;
  subtitle: string;
  badgeText: string;
  resolution: VideoResolutionKey;
  aspect: VideoAspectKey;
  durationSec: number;
  fps: number;
  theme: VideoThemeKey;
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
  theme?: VideoThemeKey;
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

export const DEFAULT_VIDEO_SPEC: VideoProjectSpec = {
  title: 'MIKI AI Studio',
  subtitle: 'Voice-controlled motion rendering across Web & Desktop',
  badgeText: 'MIKI · STUDIO',
  resolution: '1080p',
  aspect: 'landscape',
  durationSec: 8,
  fps: 30,
  theme: 'cyber',
  sourcePath: null,
  sourceName: null,
  trimStartSec: 0,
  trimEndSec: null,
  speed: 1,
  muteAudio: false,
  volume: 1,
  fadeInSec: 0.4,
  fadeOutSec: 0.6,
  burnOverlayText: true,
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

  if (spec.burnOverlayText && spec.title) {
    const safeTitle = sanitizeOverlayText(spec.title, 64);
    if (safeTitle.length > 0) {
      const fontSize = Math.max(24, Math.round(dims.height * 0.045));
      vf.push(
        `drawtext=text='${safeTitle}':fontcolor=white:fontsize=${fontSize}:x=(w-text_w)/2:y=h-text_h-${Math.round(dims.height * 0.08)}:box=1:boxcolor=black@0.45:boxborderw=14`
      );
    }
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
 * Natural-language video editing & rendering command parser.
 * Supports English, Banglish, and Bengali phrases.
 */
export function parseVideoCommandIntent(rawInput: string): VideoCommandIntent {
  const text = String(rawInput ?? '').trim();
  const lower = text.toLowerCase();

  const videoKeyword =
    /\b(video|vid|reel|reels|short|shorts|tiktok|remotion|ffmpeg|render|export|edit\s+video|make\s+video|video\s+studio)\b|ভিডিও|রিল|শর্টস|এডিট|রেন্ডার/i.test(
      text
    );
  const resKeyword = /\b(4k|2160p|2k|1440p|1080p|full\s*hd|720p)\b/i.test(text);
  const downloadKeyword =
    /\b(download|save\s+to\s+downloads|downloads\s+folder)\b|ডাউনলোড/i.test(text);

  if (!videoKeyword && !(resKeyword && downloadKeyword)) {
    return { matched: false, autoRender: false, openStudio: false, summary: '' };
  }

  let resolution: VideoResolutionKey | undefined;
  if (/\b(4k|2160p|uhd)\b|৪কে/i.test(text)) resolution = '4k';
  else if (/\b(2k|1440p|qhd)\b|২কে/i.test(text)) resolution = '2k';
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
  const durMatch = text.match(/(\d+(?:\.\d+)?)\s*(?:sec|secs|second|seconds|s|সেকেন্ড)\b/i);
  if (durMatch) {
    durationSec = Math.round(clampNumber(Number(durMatch[1]), 2, 120, 8));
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

  let title: string | undefined;
  const quotedTitle = text.match(/(?:title|text|caption|headline|নাম|টাইটেল)\s*(?:is|as|:|=)?\s*["'“”]([^"'“”]{2,64})["'“”]/i);
  if (quotedTitle) {
    title = quotedTitle[1].trim();
  }

  const autoRender =
    /\b(render|export|download|save|save\s+to\s+downloads|make\s+and\s+download|rakho|dao)\b|ডাউনলোড|সেভ|রেন্ডার|এক্সপোর্ট|বানাও|করে\s*দাও/i.test(
      text
    );

  const parts: string[] = [];
  if (resolution) parts.push(RESOLUTION_LABELS[resolution]);
  if (aspect) parts.push(ASPECT_LABELS[aspect]);
  if (durationSec) parts.push(`${durationSec}s`);
  if (speed && speed !== 1) parts.push(`${speed}x`);
  if (muteAudio) parts.push('Muted');
  if (trimStartSec !== undefined && trimEndSec !== undefined) {
    parts.push(`Trim ${trimStartSec}s–${trimEndSec}s`);
  }
  if (title) parts.push(`Title "${title}"`);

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
    theme,
    summary: parts.length > 0 ? parts.join(' · ') : 'Open Video Studio',
  };
}
