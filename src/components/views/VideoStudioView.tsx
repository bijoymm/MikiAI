import { Player } from '@remotion/player';
import {
  CheckCircle2,
  Code2,
  Cpu,
  Download,
  FileJson2,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Maximize2,
  Mic,
  MonitorPlay,
  Music,
  Play,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MikiVideoComposition } from '../../remotion/MikiVideoComposition';
import {
  blobToBase64,
  computeSceneDurationsFromAudio,
  DEFAULT_MUSIC_VOLUME,
  generateBackgroundMusicHybrid,
  generateSceneVisualHybrid,
  generateStoryboardHybrid,
  MAX_VIDEO_DURATION_SEC,
  measureAudioDurationSec,
  synthesizeVoiceoverHybrid,
  type VideoLanguageKey,
  type VisualStyleKey,
  type VoiceEnginePreference,
} from '../../services/hybridMediaEngine';
import type { LocalEnginesStatus } from '../../types/mikiDesktop';
import {
  ASPECT_LABELS,
  buildSafeOutputFilename,
  DEFAULT_VIDEO_SCENES,
  getVideoDimensions,
  parseVideoCommandIntent,
  RESOLUTION_LABELS,
  THEME_PALETTES,
  type VideoAspectKey,
  type VideoEngineStatus,
  type VideoProjectSpec,
  type VideoRenderJob,
  type VideoResolutionKey,
  type VideoScene,
  type VideoThemeKey,
} from '../../services/videoStudio';

export interface VideoStudioActivityItem {
  id: string;
  time: string;
  text: string;
  kind: 'code' | 'preview' | 'render' | 'done';
}

interface VideoStudioViewProps {
  spec: VideoProjectSpec;
  onChangeSpec: (patch: Partial<VideoProjectSpec>) => void;
  engineStatus: VideoEngineStatus | null;
  activeJob: VideoRenderJob | null;
  activityLog?: VideoStudioActivityItem[];
  lastCodeUpdatedAt?: number;
  onStartRender: (mode: 'auto' | 'ffmpeg' | 'remotion' | 'browser-webm') => void;
  onCancelRender: () => void;
  onPickSourceVideo: () => void;
  onRevealOutput: (outputPath: string) => void;
  onApplyCommand: (commandText: string) => void;
  onOpenAvatarFullscreen?: () => void;
  onLogActivity?: (kind: VideoStudioActivityItem['kind'], text: string) => void;
}

const RESOLUTIONS: VideoResolutionKey[] = ['720p', '1080p', '2k', '4k'];
const ASPECTS: VideoAspectKey[] = ['landscape', 'portrait', 'square'];
const THEMES: VideoThemeKey[] = ['cyber', 'emerald', 'violet', 'amber'];

/**
 * Generates readable live Remotion TSX source mirroring the current spec
 * so the operator can watch MIKI write/edit the video code side-by-side
 * with the real-time Remotion preview.
 */
function generateLiveCompositionCode(spec: VideoProjectSpec): string {
  const dims = getVideoDimensions(spec.resolution, spec.aspect);
  const frames = Math.max(60, Math.round(spec.durationSec * spec.fps));
  const safeTitle = JSON.stringify(spec.title);
  const safeSubtitle = JSON.stringify(spec.subtitle);
  const safeBadge = JSON.stringify(spec.badgeText);
  const scenesJson = JSON.stringify(spec.scenes ?? DEFAULT_VIDEO_SCENES, null, 2)
    .split('\n')
    .map((line, i) => (i === 0 ? line : `      ${line}`))
    .join('\n');
  const ffmpegLine = spec.sourceName
    ? `\n// Local FFmpeg source: ${JSON.stringify(spec.sourceName)}\n// Trim: ${spec.trimStartSec}s -> ${spec.trimEndSec ?? 'end'} | Speed: ${spec.speed}x | Audio: ${spec.muteAudio ? 'MUTED' : `${Math.round(spec.volume * 100)}%`}`
    : '';

  return `import { Composition } from 'remotion';
import { MikiVideoComposition } from './MikiVideoComposition';${ffmpegLine}

export const TopicVideoScene = () => (
  <Composition
    id="MikiStudioComposition"
    component={MikiVideoComposition}
    width={${dims.width}}
    height={${dims.height}}
    fps={${spec.fps}}
    durationInFrames={${frames}} // ${spec.durationSec}s · ${(spec.outputFormat || 'mp4').toUpperCase()}
    defaultProps={{
      title: ${safeTitle},
      subtitle: ${safeSubtitle},
      badgeText: ${safeBadge},
      theme: "${spec.theme}",
      scenes: ${scenesJson},
    }}
  />
);`;
}

/**
 * Genuine browser Canvas + MediaRecorder WebM exporter so Web & Cloudflare
 * users can download playable videos at the selected resolution/aspect without
 * requiring server-side FFmpeg or Chromium binaries.
 */
export async function exportBrowserWebmVideo(
  spec: VideoProjectSpec,
  onProgress: (pct: number, stage: string) => void,
  signal: AbortSignal
): Promise<{ blob: Blob; filename: string }> {
  const dims = getVideoDimensions(spec.resolution, spec.aspect);
  const palette = THEME_PALETTES[spec.theme] ?? THEME_PALETTES.cyber;

  const maxEdge = Math.max(dims.width, dims.height);
  const scale = maxEdge > 2560 ? 2560 / maxEdge : 1;
  const cw = Math.round((dims.width * scale) / 2) * 2;
  const ch = Math.round((dims.height * scale) / 2) * 2;

  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Browser canvas context unavailable.');
  }
  if (typeof canvas.captureStream !== 'function' || typeof MediaRecorder === 'undefined') {
    throw new Error('This browser does not support MediaRecorder WebM export.');
  }

  const mimeCandidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
  const mimeType = mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';
  const fps = 30;
  const stream = canvas.captureStream(fps);
  const recorder = new MediaRecorder(stream, {
    mimeType,
    videoBitsPerSecond: Math.min(18_000_000, dims.videoBitrateKbps * 1000),
  });

  const chunks: Blob[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const activeScenes: VideoScene[] =
    Array.isArray(spec.scenes) && spec.scenes.length > 0
      ? spec.scenes
      : [
          { ...DEFAULT_VIDEO_SCENES[0], headline: spec.title, body: spec.subtitle },
          ...DEFAULT_VIDEO_SCENES.slice(1),
        ];
  const sceneCount = activeScenes.length;
  const durationMs = Math.max(4000, Math.min(MAX_VIDEO_DURATION_SEC * 1000, Math.round(spec.durationSec * 1000)));
  const rawWeights = activeScenes.map((s) =>
    typeof s.durationInFrames === 'number' && s.durationInFrames > 0
      ? s.durationInFrames
      : durationMs / sceneCount
  );
  const weightSum = rawWeights.reduce((a, b) => a + b, 0) || 1;
  const sceneStartsMs: number[] = [];
  const sceneLengthsMs: number[] = [];
  let cursorMs = 0;
  for (let i = 0; i < sceneCount; i++) {
    const len = (rawWeights[i] / weightSum) * durationMs;
    sceneStartsMs.push(cursorMs);
    sceneLengthsMs.push(len);
    cursorMs += len;
  }

  // Preload AI-generated scene images so Ken Burns animations draw cleanly with zero flicker
  const loadedImages = new Map<string, HTMLImageElement>();
  await Promise.all(
    activeScenes
      .filter((s) => Boolean(s.imageUrl))
      .map(
        (s) =>
          new Promise<void>((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
              loadedImages.set(s.id, img);
              resolve();
            };
            img.onerror = () => resolve();
            img.src = s.imageUrl!;
          })
      )
  );

  const minDim = Math.min(cw, ch);
  const isPortrait = ch > cw;

  const drawWrapped = (
    text: string,
    x: number,
    y: number,
    maxWidth: number,
    lineHeight: number,
    maxLines = 3,
    align: CanvasTextAlign = 'center'
  ): number => {
    ctx.textAlign = align;
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines: string[] = [];
    let current = '';
    for (const word of words) {
      const test = current ? `${current} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && current) {
        lines.push(current);
        current = word;
        if (lines.length === maxLines - 1) break;
      } else {
        current = test;
      }
    }
    if (current) lines.push(current);
    lines.forEach((line, idx) => ctx.fillText(line, x, y + idx * lineHeight));
    return y + lines.length * lineHeight;
  };

  const drawRoundedRect = (x: number, y: number, w: number, h: number, r: number) => {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.arcTo(x + w, y, x + w, y + h, rad);
    ctx.arcTo(x + w, y + h, x, y + h, rad);
    ctx.arcTo(x, y + h, x, y, rad);
    ctx.arcTo(x, y, x + w, y, rad);
    ctx.closePath();
  };

  const drawFrame = (t: number) => {
    const progress = Math.min(1, t / durationMs);
    let sceneIdx = sceneCount - 1;
    for (let i = 0; i < sceneCount; i++) {
      if (t < sceneStartsMs[i] + sceneLengthsMs[i]) {
        sceneIdx = i;
        break;
      }
    }
    const localMs = Math.max(0, t - sceneStartsMs[sceneIdx]);
    const sceneDurMs = Math.max(1, sceneLengthsMs[sceneIdx]);
    const localRatio = Math.min(1, Math.max(0, localMs / sceneDurMs));
    const scene = activeScenes[sceneIdx];

    const fadeIn = Math.min(1, localRatio / 0.14);
    const fadeOut = localRatio > 0.86 ? (1 - localRatio) / 0.14 : 1;
    const sceneAlpha = Math.max(0, Math.min(1, fadeIn, fadeOut));
    const slideOffset = (1 - Math.min(1, localRatio / 0.22)) * (minDim * 0.045);

    // 1. Background gradient or Ken Burns AI-generated visual image
    const grad = ctx.createLinearGradient(0, 0, cw, ch);
    grad.addColorStop(0, palette.bgStart);
    grad.addColorStop(1, palette.bgEnd);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, cw, ch);

    const bgImg = loadedImages.get(scene.id);
    if (bgImg && bgImg.naturalWidth > 0) {
      const kbScale = 1.02 + localRatio * 0.1;
      const panX = (sceneIdx % 2 === 0 ? -1 : 1) * (localRatio - 0.5) * cw * 0.025;
      const imgAspect = bgImg.naturalWidth / bgImg.naturalHeight;
      const canvasAspect = cw / ch;
      const drawW = imgAspect > canvasAspect ? ch * imgAspect * kbScale : cw * kbScale;
      const drawH = imgAspect > canvasAspect ? ch * kbScale : (cw / imgAspect) * kbScale;
      ctx.save();
      ctx.globalAlpha = Math.max(0.18, sceneAlpha * 0.92);
      ctx.drawImage(bgImg, (cw - drawW) / 2 + panX, (ch - drawH) / 2, drawW, drawH);
      ctx.restore();
      const overlay = ctx.createLinearGradient(0, 0, 0, ch);
      overlay.addColorStop(0, 'rgba(4,9,20,0.52)');
      overlay.addColorStop(0.5, 'rgba(4,9,20,0.34)');
      overlay.addColorStop(1, 'rgba(4,9,20,0.86)');
      ctx.fillStyle = overlay;
      ctx.fillRect(0, 0, cw, ch);
    }

    // 2. Subtle animated grid
    const step = Math.round(minDim * 0.068);
    const driftX = Math.sin((t / 1000) * 0.45) * 14;
    const driftY = Math.cos((t / 1000) * 0.35) * 10;
    ctx.strokeStyle = `${palette.primary}15`;
    ctx.lineWidth = 1;
    for (let x = -step; x < cw + step; x += step) {
      ctx.beginPath();
      ctx.moveTo(x + driftX, 0);
      ctx.lineTo(x + driftX, ch);
      ctx.stroke();
    }
    for (let y = -step; y < ch + step; y += step) {
      ctx.beginPath();
      ctx.moveTo(0, y + driftY);
      ctx.lineTo(cw, y + driftY);
      ctx.stroke();
    }

    // 3. Dual ambient glows (shift per scene)
    const g1 = ctx.createRadialGradient(
      cw * (0.28 + sceneIdx * 0.14),
      ch * 0.25,
      0,
      cw * (0.28 + sceneIdx * 0.14),
      ch * 0.25,
      minDim * 0.65
    );
    g1.addColorStop(0, palette.glow);
    g1.addColorStop(1, 'rgba(4,9,20,0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, cw, ch);

    // 4. Subtle bokeh particles
    for (let i = 0; i < 8; i++) {
      const px = cw * ((((i * 19 + sceneIdx * 13) % 92) + 4) / 100);
      const py = ch * ((((i * 29 + (t / 40) + sceneIdx * 17) % 88) + 6) / 100);
      ctx.fillStyle = i % 2 === 0 ? `${palette.primary}3d` : `${palette.secondary}3d`;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(3, minDim * (0.004 + (i % 3) * 0.002)), 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. Top metadata badge + scene counter
    const padX = cw * 0.075;
    const badgeFont = Math.max(14, Math.round(minDim * 0.02));
    ctx.font = `700 ${badgeFont}px "JetBrains Mono", monospace`;
    const labelText = scene.label || spec.badgeText || 'STORY';
    const badgeW = ctx.measureText(labelText).width + badgeFont * 2;
    const badgeH = badgeFont * 2.1;
    ctx.fillStyle = 'rgba(6, 13, 26, 0.72)';
    ctx.strokeStyle = `${palette.primary}66`;
    ctx.lineWidth = 1.5;
    drawRoundedRect(padX, ch * 0.055, badgeW, badgeH, badgeH / 2);
    ctx.fill();
    ctx.stroke();
    ctx.fillStyle = palette.primary;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, padX + badgeFont, ch * 0.055 + badgeH / 2);

    ctx.fillStyle = '#94A3B8';
    ctx.textAlign = 'right';
    ctx.fillText(`0${sceneIdx + 1} / 0${sceneCount}`, cw - padX, ch * 0.055 + badgeH / 2);
    ctx.textBaseline = 'alphabetic';

    // 6. Active scene content (5 distinct templates, ZERO MIKI orb avatar!)
    ctx.save();
    ctx.globalAlpha = sceneAlpha;
    ctx.translate(0, slideOffset);

    if (scene.visualKind === 'stats') {
      const metric = scene.accentMetric || '10×';
      const metricLabel = scene.accentLabel || 'KEY METRIC';
      const cardW = isPortrait ? cw * 0.74 : cw * 0.34;
      const cardH = isPortrait ? ch * 0.22 : ch * 0.34;
      const cardX = isPortrait ? (cw - cardW) / 2 : padX;
      const cardY = isPortrait ? ch * 0.2 : ch * 0.32;
      ctx.fillStyle = 'rgba(6, 13, 26, 0.8)';
      ctx.strokeStyle = `${palette.primary}70`;
      ctx.lineWidth = 2;
      drawRoundedRect(cardX, cardY, cardW, cardH, minDim * 0.03);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = palette.primary;
      ctx.font = `900 ${Math.round(minDim * 0.14)}px "Plus Jakarta Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.fillText(metric, cardX + cardW / 2, cardY + cardH * 0.56);
      ctx.fillStyle = '#CBD5E1';
      ctx.font = `700 ${Math.round(badgeFont * 0.96)}px "JetBrains Mono", monospace`;
      ctx.fillText(metricLabel, cardX + cardW / 2, cardY + cardH * 0.79);

      const tx = isPortrait ? cw / 2 : cardX + cardW + cw * 0.05;
      const tMax = isPortrait ? cw * 0.82 : cw - padX - tx;
      const ty = isPortrait ? cardY + cardH + ch * 0.08 : ch * 0.39;
      const align: CanvasTextAlign = isPortrait ? 'center' : 'left';
      ctx.fillStyle = '#F8FAFC';
      ctx.font = `800 ${Math.round(minDim * (isPortrait ? 0.07 : 0.064))}px "Plus Jakarta Sans", sans-serif`;
      const afterTitle = drawWrapped(scene.headline, tx, ty, tMax, minDim * 0.078, 2, align);
      ctx.fillStyle = '#CBD5E1';
      ctx.font = `400 ${Math.round(minDim * (isPortrait ? 0.034 : 0.028))}px "Plus Jakarta Sans", sans-serif`;
      drawWrapped(scene.body, tx, afterTitle + minDim * 0.016, tMax, minDim * 0.042, 3, align);

      // Rising bar chart
      const barBaseY = isPortrait ? ch * 0.82 : ch * 0.72;
      const barStartX = isPortrait ? cw * 0.25 : tx;
      const barW = Math.round(minDim * 0.044);
      const barGap = Math.round(minDim * 0.022);
      const barGrow = Math.min(1, localRatio / 0.38);
      [0.36, 0.54, 0.74, 0.62, 0.96].forEach((h, i) => {
        const bh = minDim * 0.11 * h * barGrow;
        const bx = barStartX + i * (barW + barGap);
        const bg = ctx.createLinearGradient(0, barBaseY - bh, 0, barBaseY);
        bg.addColorStop(0, palette.primary);
        bg.addColorStop(1, palette.secondary);
        ctx.fillStyle = bg;
        drawRoundedRect(bx, barBaseY - bh, barW, Math.max(4, bh), 8);
        ctx.fill();
      });
    } else if (scene.visualKind === 'features') {
      ctx.fillStyle = '#F8FAFC';
      ctx.font = `800 ${Math.round(minDim * (isPortrait ? 0.07 : 0.066))}px "Plus Jakarta Sans", sans-serif`;
      const afterTitle = drawWrapped(scene.headline, padX, ch * 0.25, cw - padX * 2, minDim * 0.078, 2, 'left');
      ctx.fillStyle = '#CBD5E1';
      ctx.font = `400 ${Math.round(minDim * (isPortrait ? 0.034 : 0.028))}px "Plus Jakarta Sans", sans-serif`;
      const afterBody = drawWrapped(scene.body, padX, afterTitle + 8, cw - padX * 2, minDim * 0.04, 2, 'left');

      const bullets = scene.bullets && scene.bullets.length ? scene.bullets : ['Key Point 1', 'Key Point 2', 'Key Point 3'];
      const topY = afterBody + minDim * 0.038;
      const cols = isPortrait ? 1 : bullets.length;
      const gap = minDim * 0.024;
      const cardW = (cw - padX * 2 - gap * (cols - 1)) / cols;
      const cardH = isPortrait ? ch * 0.13 : ch * 0.28;
      bullets.forEach((b, idx) => {
        const col = isPortrait ? 0 : idx;
        const row = isPortrait ? idx : 0;
        const cx = padX + col * (cardW + gap);
        const cy = topY + row * (cardH + gap);
        const cardAlpha = Math.max(0, Math.min(1, (localRatio - idx * 0.07) / 0.16));
        ctx.save();
        ctx.globalAlpha = sceneAlpha * cardAlpha;
        ctx.fillStyle = 'rgba(6, 13, 26, 0.8)';
        ctx.strokeStyle = `${idx % 2 === 0 ? palette.primary : palette.secondary}55`;
        ctx.lineWidth = 1.5;
        drawRoundedRect(cx, cy, cardW, cardH, minDim * 0.022);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = idx % 2 === 0 ? palette.primary : palette.secondary;
        ctx.font = `800 ${Math.round(badgeFont * 1.25)}px "JetBrains Mono", monospace`;
        ctx.textAlign = 'left';
        ctx.fillText(`0${idx + 1}`, cx + minDim * 0.028, cy + minDim * 0.056);

        ctx.fillStyle = '#F8FAFC';
        ctx.font = `700 ${Math.round(minDim * (isPortrait ? 0.036 : 0.03))}px "Plus Jakarta Sans", sans-serif`;
        drawWrapped(b, cx + minDim * 0.028, cy + minDim * 0.105, cardW - minDim * 0.056, minDim * 0.042, 3, 'left');
        ctx.restore();
      });
    } else if (scene.visualKind === 'timeline') {
      ctx.fillStyle = '#F8FAFC';
      ctx.font = `800 ${Math.round(minDim * (isPortrait ? 0.07 : 0.066))}px "Plus Jakarta Sans", sans-serif`;
      const afterTitle = drawWrapped(scene.headline, padX, ch * 0.25, cw - padX * 2, minDim * 0.078, 2, 'left');
      ctx.fillStyle = '#CBD5E1';
      ctx.font = `400 ${Math.round(minDim * (isPortrait ? 0.034 : 0.028))}px "Plus Jakarta Sans", sans-serif`;
      const afterBody = drawWrapped(scene.body, padX, afterTitle + 8, cw - padX * 2, minDim * 0.04, 2, 'left');

      const steps = scene.bullets && scene.bullets.length ? scene.bullets : ['Step 1', 'Step 2', 'Step 3'];
      const rowH = minDim * 0.1;
      const gap = minDim * 0.024;
      steps.forEach((st, idx) => {
        const sy = afterBody + minDim * 0.036 + idx * (rowH + gap);
        const stepAlpha = Math.max(0, Math.min(1, (localRatio - idx * 0.09) / 0.18));
        ctx.save();
        ctx.globalAlpha = sceneAlpha * stepAlpha;
        ctx.fillStyle = 'rgba(6, 13, 26, 0.78)';
        ctx.strokeStyle = `${palette.primary}44`;
        ctx.lineWidth = 1.5;
        drawRoundedRect(padX, sy, cw - padX * 2, rowH, minDim * 0.02);
        ctx.fill();
        ctx.stroke();

        const cr = rowH * 0.32;
        const ccx = padX + minDim * 0.052;
        const ccy = sy + rowH / 2;
        const cg = ctx.createLinearGradient(ccx - cr, ccy - cr, ccx + cr, ccy + cr);
        cg.addColorStop(0, palette.primary);
        cg.addColorStop(1, palette.secondary);
        ctx.fillStyle = cg;
        ctx.beginPath();
        ctx.arc(ccx, ccy, cr, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#040914';
        ctx.font = `900 ${Math.round(minDim * 0.03)}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(String(idx + 1), ccx, ccy);

        ctx.fillStyle = '#F8FAFC';
        ctx.font = `700 ${Math.round(minDim * (isPortrait ? 0.036 : 0.032))}px "Plus Jakarta Sans", sans-serif`;
        ctx.textAlign = 'left';
        ctx.fillText(st, ccx + cr + minDim * 0.032, ccy, cw - padX * 2 - minDim * 0.14);
        ctx.textBaseline = 'alphabetic';
        ctx.restore();
      });
    } else if (scene.visualKind === 'cta') {
      ctx.fillStyle = '#F8FAFC';
      ctx.font = `900 ${Math.round(minDim * (isPortrait ? 0.088 : 0.082))}px "Plus Jakarta Sans", sans-serif`;
      const afterTitle = drawWrapped(scene.headline, cw / 2, ch * 0.42, cw * 0.84, minDim * 0.095, 2, 'center');
      ctx.fillStyle = '#CBD5E1';
      ctx.font = `400 ${Math.round(minDim * (isPortrait ? 0.036 : 0.03))}px "Plus Jakarta Sans", sans-serif`;
      const afterBody = drawWrapped(scene.body, cw / 2, afterTitle + minDim * 0.02, cw * 0.72, minDim * 0.044, 2, 'center');

      const pillText = (spec.badgeText || 'WATCH NOW').toUpperCase();
      ctx.font = `800 ${Math.round(minDim * 0.026)}px "Plus Jakarta Sans", sans-serif`;
      const pw = ctx.measureText(pillText).width + minDim * 0.11;
      const ph = minDim * 0.075;
      const px = (cw - pw) / 2;
      const py = Math.min(ch * 0.78, afterBody + minDim * 0.045);
      const pg = ctx.createLinearGradient(px, py, px + pw, py);
      pg.addColorStop(0, palette.primary);
      pg.addColorStop(1, palette.secondary);
      ctx.fillStyle = pg;
      drawRoundedRect(px, py, pw, ph, ph / 2);
      ctx.fill();
      ctx.fillStyle = '#040914';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(pillText, cw / 2, py + ph / 2);
      ctx.textBaseline = 'alphabetic';
    } else {
      // HERO scene: bold kinetic headline + glowing accent bar (NO MIKI orb!)
      const barW = minDim * 0.16 * Math.min(1, localRatio / 0.25);
      const bg = ctx.createLinearGradient(cw / 2 - barW / 2, 0, cw / 2 + barW / 2, 0);
      bg.addColorStop(0, palette.primary);
      bg.addColorStop(1, palette.secondary);
      ctx.fillStyle = bg;
      drawRoundedRect(cw / 2 - barW / 2, ch * 0.34, Math.max(8, barW), Math.max(5, minDim * 0.01), 99);
      ctx.fill();

      ctx.fillStyle = '#F8FAFC';
      ctx.font = `900 ${Math.round(minDim * (isPortrait ? 0.095 : 0.092))}px "Plus Jakarta Sans", sans-serif`;
      const afterTitle = drawWrapped(scene.headline, cw / 2, ch * 0.48, cw * 0.86, minDim * 0.105, 3, 'center');
      ctx.fillStyle = '#CBD5E1';
      ctx.font = `400 ${Math.round(minDim * (isPortrait ? 0.038 : 0.032))}px "Plus Jakarta Sans", sans-serif`;
      drawWrapped(scene.body, cw / 2, afterTitle + minDim * 0.022, cw * 0.76, minDim * 0.048, 3, 'center');
    }

    ctx.restore();

    // 6b. Synchronized bottom caption subtitle overlay
    if (spec.enableCaptions !== false && (scene.caption || scene.body)) {
      const captionText = String(scene.caption || scene.body).slice(0, 140);
      const capFont = Math.max(16, Math.round(minDim * (isPortrait ? 0.032 : 0.025)));
      ctx.save();
      ctx.globalAlpha = sceneAlpha;
      ctx.font = `600 ${capFont}px "Plus Jakarta Sans", sans-serif`;
      const capBoxW = Math.min(cw - padX * 2, ctx.measureText(captionText).width + capFont * 2.4);
      const capBoxH = capFont * 2.15;
      const capX = (cw - capBoxW) / 2;
      const capY = ch * 0.825;
      ctx.fillStyle = 'rgba(4, 9, 20, 0.82)';
      ctx.strokeStyle = `${palette.primary}45`;
      ctx.lineWidth = 1.2;
      drawRoundedRect(capX, capY, capBoxW, capBoxH, capFont * 0.65);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#F8FAFC';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(captionText, cw / 2, capY + capBoxH / 2, capBoxW - capFont * 1.4);
      ctx.restore();
    }

    // 7. Bottom segmented scene timeline rail
    const railY = ch * 0.92;
    const railLeft = padX;
    const railRight = cw - padX;
    const totalW = railRight - railLeft;
    const segGap = 8;
    const segW = (totalW - segGap * (sceneCount - 1)) / sceneCount;
    const railH = Math.max(4, minDim * 0.006);
    for (let i = 0; i < sceneCount; i++) {
      const sx = railLeft + i * (segW + segGap);
      const sStart = sceneStartsMs[i];
      const sLen = Math.max(1, sceneLengthsMs[i]);
      const localProgress = Math.min(1, Math.max(0, (t - sStart) / sLen));
      ctx.fillStyle = 'rgba(148,163,184,0.22)';
      drawRoundedRect(sx, railY, segW, railH, 99);
      ctx.fill();
      const fill = i < sceneIdx ? 1 : i > sceneIdx ? 0 : localProgress;
      if (fill > 0) {
        ctx.fillStyle = palette.primary;
        drawRoundedRect(sx, railY, segW * fill, railH, 99);
        ctx.fill();
      }
    }
    void progress;
  };

  return new Promise<{ blob: Blob; filename: string }>((resolve, reject) => {
    let rafId = 0;
    const start = performance.now();

    const cleanup = () => {
      cancelAnimationFrame(rafId);
      stream.getTracks().forEach((tr) => tr.stop());
    };

    recorder.onerror = () => {
      cleanup();
      reject(new Error('MediaRecorder failed while recording WebM.'));
    };

    recorder.onstop = () => {
      cleanup();
      if (signal.aborted) {
        reject(new Error('Export cancelled.'));
        return;
      }
      const blob = new Blob(chunks, { type: mimeType });
      const filename = buildSafeOutputFilename(
        spec.outputFilename || spec.title,
        spec.resolution,
        spec.aspect,
        'webm'
      );
      resolve({ blob, filename });
    };

    signal.addEventListener('abort', () => {
      if (recorder.state !== 'inactive') {
        recorder.stop();
      }
    });

    recorder.start(250);
    onProgress(1, `Recording WebM (${cw}×${ch})...`);

    const step = (now: number) => {
      if (signal.aborted) return;
      const elapsed = now - start;
      drawFrame(elapsed);
      const pct = Math.min(99, Math.round((elapsed / durationMs) * 100));
      onProgress(pct, `Exporting WebM · ${pct}% (${cw}×${ch})`);
      if (elapsed >= durationMs) {
        recorder.stop();
        return;
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
  });
}

export function VideoStudioView({
  spec,
  onChangeSpec,
  engineStatus,
  activeJob,
  activityLog = [],
  lastCodeUpdatedAt = 0,
  onStartRender,
  onCancelRender,
  onPickSourceVideo,
  onRevealOutput,
  onApplyCommand,
  onOpenAvatarFullscreen,
  onLogActivity,
}: VideoStudioViewProps) {
  const [commandInput, setCommandInput] = useState('');
  const [lastPreviewHint, setLastPreviewHint] = useState<string | null>(null);
  const [codeTab, setCodeTab] = useState<'tsx' | 'json'>('tsx');
  const [jsonDraft, setJsonDraft] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [showInspector, setShowInspector] = useState(true);
  const [justUpdatedCode, setJustUpdatedCode] = useState(false);

  // Local RTX 4060 engine health + Owner Voice Cloning state
  const [localEngines, setLocalEngines] = useState<LocalEnginesStatus | null>(null);
  const [restartingEngines, setRestartingEngines] = useState(false);
  const [recordingSample, setRecordingSample] = useState(false);
  const [sampleStatusNote, setSampleStatusNote] = useState<string | null>(null);
  const [generatingFullVideo, setGeneratingFullVideo] = useState(false);
  const [genStatusText, setGenStatusText] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const fileUploadRef = useRef<HTMLInputElement | null>(null);

  const dims = getVideoDimensions(spec.resolution, spec.aspect);
  const isElectron = engineStatus?.platform === 'electron';
  const ffmpegReady = Boolean(engineStatus?.ffmpegAvailable);
  const remotionNativeReady = Boolean(engineStatus?.remotionAvailable);
  const isBusy =
    generatingFullVideo || activeJob?.status === 'preparing' || activeJob?.status === 'rendering';

  const cmdInputRef = useRef<HTMLInputElement | null>(null);
  const liveCode = useMemo(() => generateLiveCompositionCode(spec), [spec]);

  const refreshLocalEngines = useCallback(async () => {
    const api = window.mikiDesktop?.engines;
    if (!api) return;
    const status = await api.getStatus().catch(() => null);
    if (status) setLocalEngines(status);
  }, []);

  useEffect(() => {
    void refreshLocalEngines();
    const timer = window.setInterval(() => {
      void refreshLocalEngines();
    }, 10000);
    return () => window.clearInterval(timer);
  }, [refreshLocalEngines]);

  const handleRestartOfflineEngines = async () => {
    const api = window.mikiDesktop?.engines;
    if (!api) return;
    setRestartingEngines(true);
    try {
      const next = await api.restartOffline();
      if (next) setLocalEngines(next);
      onLogActivity?.('preview', 'Local AI engine auto-start retry completed.');
    } finally {
      setRestartingEngines(false);
    }
  };

  const handleToggleRecordVoiceSample = async () => {
    if (recordingSample && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      return;
    }
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setSampleStatusNote('Mic recording unavailable in this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const mr = new MediaRecorder(stream);
      mediaRecorderRef.current = mr;
      mr.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };
      mr.onstop = async () => {
        if (recordTimerRef.current) window.clearTimeout(recordTimerRef.current);
        stream.getTracks().forEach((t) => t.stop());
        setRecordingSample(false);
        const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
        const b64 = await blobToBase64(blob);
        if (window.mikiDesktop?.engines?.saveVoiceSample) {
          const res = await window.mikiDesktop.engines.saveVoiceSample({
            audioBase64: b64,
            mimeType: blob.type,
          });
          setSampleStatusNote(res.ok ? 'owner_voice.wav saved!' : res.output);
          onLogActivity?.(res.ok ? 'done' : 'render', res.output);
          await refreshLocalEngines();
        } else {
          setSampleStatusNote('Sample captured (save works in Windows .exe).');
        }
      };
      setRecordingSample(true);
      setSampleStatusNote('Recording 10s sample... speak naturally.');
      mr.start();
      recordTimerRef.current = window.setTimeout(() => {
        if (mr.state !== 'inactive') mr.stop();
      }, 10_000);
    } catch (err) {
      setRecordingSample(false);
      setSampleStatusNote(err instanceof Error ? err.message : 'Mic access denied.');
    }
  };

  const handleUploadVoiceSample = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    ev.target.value = '';
    if (!file) return;
    try {
      const b64 = await blobToBase64(file);
      if (window.mikiDesktop?.engines?.saveVoiceSample) {
        const res = await window.mikiDesktop.engines.saveVoiceSample({
          audioBase64: b64,
          mimeType: file.type || 'audio/wav',
        });
        setSampleStatusNote(res.ok ? `Saved ${file.name} as owner_voice.wav` : res.output);
        onLogActivity?.(res.ok ? 'done' : 'render', res.output);
        await refreshLocalEngines();
      } else {
        setSampleStatusNote('Voice upload saves inside Windows .exe.');
      }
    } catch (err) {
      setSampleStatusNote(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const handleGenerateFullTopicVideo = async () => {
    if (generatingFullVideo) return;
    const topic = (spec.topic || spec.title || 'Future of Technology').trim();
    const language: VideoLanguageKey = spec.language ?? 'bn';
    const visualStyle: VisualStyleKey = spec.visualStyle ?? 'pixar-3d';
    const voicePref: VoiceEnginePreference = spec.voiceEngine ?? 'local-cloned';
    const musicVol = spec.musicVolume ?? DEFAULT_MUSIC_VOLUME;

    setGeneratingFullVideo(true);
    setGenStatusText('1/4 Generating storyboard & script (Cloud Gemini -> Ollama qwen2.5:14b)...');
    onLogActivity?.('code', `AI Script started for "${topic}" (${language.toUpperCase()})`);

    try {
      const story = await generateStoryboardHybrid(topic, {
        language,
        durationSec: spec.durationSec,
        preferredTheme: spec.theme,
      });
      onLogActivity?.('code', story.note);

      let scenes = story.scenes;

      // 2/4 Generate scene visuals (Cloud Nano Banana 2 Lite -> Local ComfyUI Flux.1 Schnell FP8)
      if (visualStyle !== 'motion-graphics') {
        const updatedScenes: VideoScene[] = [];
        for (let i = 0; i < scenes.length; i++) {
          setGenStatusText(`2/4 Generating visual ${i + 1}/${scenes.length} (${visualStyle})...`);
          const imgRes = await generateSceneVisualHybrid(scenes[i], {
            style: visualStyle,
            width: Math.min(1280, dims.width),
            height: Math.min(1280, dims.height),
          });
          updatedScenes.push(imgRes.ok && imgRes.imageUrl ? { ...scenes[i], imageUrl: imgRes.imageUrl } : scenes[i]);
          if (i === 0) onLogActivity?.('preview', imgRes.note);
        }
        scenes = updatedScenes;
      }

      // 3/4 Generate Voiceover (DEFAULT Local Cloned -> Cloud Gemini TTS fallback)
      setGenStatusText('3/4 Generating voiceover (Local Cloned -> Cloud Gemini TTS)...');
      const voiceRes = await synthesizeVoiceoverHybrid(story.narrationScript, {
        language,
        preference: voicePref,
        speed: spec.speed,
      });
      onLogActivity?.(voiceRes.ok ? 'done' : 'render', voiceRes.note);

      let measuredVoiceDur = voiceRes.durationSec || 0;
      if (voiceRes.ok && voiceRes.audioUrl && measuredVoiceDur < 0.5) {
        measuredVoiceDur = await measureAudioDurationSec(voiceRes.audioUrl);
      }

      // Calculate dynamic Remotion frames from audio duration (no 30s/60s/120s cap!)
      const finalTargetSec =
        measuredVoiceDur > 2
          ? Math.min(MAX_VIDEO_DURATION_SEC, Math.ceil(measuredVoiceDur + 1))
          : spec.durationSec;
      const calc = computeSceneDurationsFromAudio(scenes, finalTargetSec, spec.fps);
      scenes = calc.scenes;

      // 4/4 Generate Background Music (Cloud Lyria 3 Clip -> Built-in royalty-free ambient WAV @ 15%)
      setGenStatusText('4/4 Preparing background music (15% stereo mix)...');
      const musicRes = await generateBackgroundMusicHybrid(topic, {
        durationSec: Math.min(45, Math.max(12, Math.round(calc.totalDurationSec))),
        theme: story.theme,
      });
      onLogActivity?.('done', musicRes.note);

      onChangeSpec({
        title: story.title,
        subtitle: story.subtitle,
        badgeText: story.badgeText,
        topic,
        theme: story.theme,
        scenes,
        durationSec: Math.max(4, Math.round(calc.totalDurationSec)),
        voiceoverUrl: voiceRes.ok ? voiceRes.audioUrl ?? null : null,
        voiceoverBase64: voiceRes.ok ? voiceRes.audioBase64 ?? null : null,
        voiceoverMimeType: voiceRes.mimeType,
        musicUrl: musicRes.audioUrl,
        musicBase64: musicRes.audioBase64,
        musicMimeType: musicRes.mimeType,
        musicVolume: musicVol,
        outputFormat: 'mp4',
      });
      setGenStatusText('Ready! Preview live or click Render & Download MP4.');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Generation error';
      setGenStatusText(`Error: ${msg}`);
      onLogActivity?.('render', msg);
    } finally {
      setGeneratingFullVideo(false);
    }
  };

  // Sync JSON editor draft whenever spec changes externally (voice command or controls)
  useEffect(() => {
    const editable = {
      title: spec.title,
      subtitle: spec.subtitle,
      badgeText: spec.badgeText,
      resolution: spec.resolution,
      aspect: spec.aspect,
      durationSec: spec.durationSec,
      theme: spec.theme,
      speed: spec.speed,
      muteAudio: spec.muteAudio,
      trimStartSec: spec.trimStartSec,
      trimEndSec: spec.trimEndSec,
    };
    setJsonDraft(JSON.stringify(editable, null, 2));
    setJsonError(null);
  }, [spec]);

  // Brief calm highlight when agent updates video code live
  useEffect(() => {
    if (!lastCodeUpdatedAt) return;
    setJustUpdatedCode(true);
    const t = window.setTimeout(() => setJustUpdatedCode(false), 1800);
    return () => window.clearTimeout(t);
  }, [lastCodeUpdatedAt]);

  useEffect(() => {
    if (!commandInput.trim()) {
      setLastPreviewHint(null);
      return;
    }
    const intent = parseVideoCommandIntent(commandInput);
    setLastPreviewHint(intent.matched ? intent.summary : null);
  }, [commandInput]);

  const handleSubmitCommand = (e: React.FormEvent) => {
    e.preventDefault();
    const text = commandInput.trim();
    if (!text) return;
    onApplyCommand(text);
    setCommandInput('');
  };

  const handleJsonChange = (val: string) => {
    setJsonDraft(val);
    try {
      const parsed = JSON.parse(val) as Partial<VideoProjectSpec>;
      if (!parsed || typeof parsed !== 'object') {
        setJsonError('Must be a valid JSON object.');
        return;
      }
      const patch: Partial<VideoProjectSpec> = {};
      if (typeof parsed.title === 'string') patch.title = parsed.title.slice(0, 80);
      if (typeof parsed.subtitle === 'string') patch.subtitle = parsed.subtitle.slice(0, 140);
      if (typeof parsed.badgeText === 'string') patch.badgeText = parsed.badgeText.slice(0, 32);
      if (parsed.resolution && RESOLUTIONS.includes(parsed.resolution)) patch.resolution = parsed.resolution;
      if (parsed.aspect && ASPECTS.includes(parsed.aspect)) patch.aspect = parsed.aspect;
      if (parsed.theme && THEMES.includes(parsed.theme)) patch.theme = parsed.theme;
      if (typeof parsed.durationSec === 'number' && Number.isFinite(parsed.durationSec)) {
        patch.durationSec = Math.min(MAX_VIDEO_DURATION_SEC, Math.max(2, Math.round(parsed.durationSec)));
      }
      if (typeof parsed.speed === 'number' && Number.isFinite(parsed.speed)) {
        patch.speed = Math.min(4, Math.max(0.25, parsed.speed));
      }
      if (typeof parsed.muteAudio === 'boolean') patch.muteAudio = parsed.muteAudio;
      if (typeof parsed.trimStartSec === 'number' && Number.isFinite(parsed.trimStartSec)) {
        patch.trimStartSec = Math.max(0, parsed.trimStartSec);
      }
      if (parsed.trimEndSec === null || (typeof parsed.trimEndSec === 'number' && Number.isFinite(parsed.trimEndSec))) {
        patch.trimEndSec = parsed.trimEndSec;
      }
      setJsonError(null);
      onChangeSpec(patch);
    } catch {
      setJsonError('Waiting for valid JSON...');
    }
  };

  // Real live pipeline step tracker
  const pipelineSteps = [
    { key: 'intent', label: '1. Command', done: activityLog.length > 0 || justUpdatedCode || Boolean(activeJob), active: false },
    { key: 'code', label: '2. Scene Code', done: Boolean(lastCodeUpdatedAt) || Boolean(activeJob), active: justUpdatedCode },
    { key: 'preview', label: '3. Live Preview', done: true, active: !isBusy && activeJob?.status !== 'completed' },
    { key: 'render', label: '4. Render / Export', done: activeJob?.status === 'completed', active: isBusy },
    { key: 'save', label: '5. Saved', done: activeJob?.status === 'completed', active: false },
  ];

  const durationInFrames = Math.max(60, Math.round(spec.durationSec * spec.fps));
  const playerWrapperClass =
    spec.aspect === 'portrait'
      ? 'mx-auto w-full max-w-[270px]'
      : spec.aspect === 'square'
        ? 'mx-auto w-full max-w-[360px]'
        : 'mx-auto w-full max-w-[640px]';

  return (
    <div className="space-y-4">
      {/* Header + Engine Status + Parallel Work Badge */}
      <div className="miki-panel rounded-2xl p-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-2 text-sky-300">
          <Film className="h-5 w-5" />
          <h1 className="text-lg font-semibold text-slate-50">MIKI Video Studio</h1>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 ${
              ffmpegReady
                ? 'border-emerald-400/40 bg-emerald-500/12 text-emerald-200'
                : 'border-amber-400/35 bg-amber-500/10 text-amber-200'
            }`}
          >
            <MonitorPlay className="h-3.5 w-3.5" />
            {ffmpegReady
              ? `FFmpeg (${engineStatus?.ffmpegSource})`
              : isElectron
                ? 'FFmpeg not found'
                : 'Browser WebM'}
          </span>
          {isElectron ? (
            <>
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 ${
                  localEngines?.voice.online
                    ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200'
                    : 'border-slate-600/50 bg-slate-800/50 text-slate-400'
                }`}
                title={localEngines?.voice.note || 'Local Voice AI (127.0.0.1:8766)'}
              >
                <Mic className="h-3 w-3" />
                Voice:8766
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 ${
                  localEngines?.ollama.online
                    ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200'
                    : 'border-slate-600/50 bg-slate-800/50 text-slate-400'
                }`}
                title={localEngines?.ollama.note || 'Ollama qwen2.5:14b (127.0.0.1:11434)'}
              >
                <Cpu className="h-3 w-3" />
                Ollama
              </span>
              <span
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2 py-1 ${
                  localEngines?.comfyui.online
                    ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200'
                    : 'border-slate-600/50 bg-slate-800/50 text-slate-400'
                }`}
                title={localEngines?.comfyui.note || 'ComfyUI Flux.1 Schnell (127.0.0.1:8188)'}
              >
                <ImageIcon className="h-3 w-3" />
                ComfyUI
              </span>
              <button
                type="button"
                disabled={restartingEngines}
                onClick={() => void handleRestartOfflineEngines()}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-500/10 px-2 py-1 text-sky-200 hover:bg-sky-500/20 disabled:opacity-50"
                title="Retry starting offline local engines"
              >
                <RefreshCw className={`h-3 w-3 ${restartingEngines ? 'animate-spin' : ''}`} />
                Auto-Start
              </button>
            </>
          ) : null}
          {onOpenAvatarFullscreen ? (
            <button
              type="button"
              onClick={onOpenAvatarFullscreen}
              className="inline-flex items-center gap-1.5 rounded-lg border border-violet-400/35 bg-violet-500/12 px-2.5 py-1 text-violet-100 hover:bg-violet-500/22"
            >
              <Maximize2 className="h-3.5 w-3.5" />
              Avatar Fullscreen
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setShowInspector((v) => !v)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/10 px-2.5 py-1 text-sky-200 hover:bg-sky-500/20"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" />
            {showInspector ? 'Hide Settings' : 'Show Settings'}
          </button>
        </div>
      </div>

      {/* Live Pipeline Step Tracker */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
        {pipelineSteps.map((step) => (
          <div
            key={step.key}
            className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-[11px] font-mono transition-colors ${
              step.active
                ? 'border-sky-300/60 bg-sky-500/16 text-sky-100'
                : step.done
                  ? 'border-emerald-400/35 bg-emerald-500/10 text-emerald-200'
                  : 'border-sky-400/12 bg-[#060D1A]/60 text-slate-500'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full shrink-0 ${
                step.active
                  ? 'bg-sky-300'
                  : step.done
                    ? 'bg-emerald-400'
                    : 'bg-slate-600'
              }`}
            />
            <span className="truncate">{step.label}</span>
          </div>
        ))}
      </div>

      {/* Quick Voice/Text Command Bar + One-Click Hybrid AI Video Generator */}
      <form
        onSubmit={handleSubmitCommand}
        className="miki-panel rounded-2xl p-3 flex flex-col gap-2.5"
      >
        <div className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-center">
          <input
            ref={cmdInputRef}
            type="text"
            value={commandInput}
            onChange={(e) => setCommandInput(e.target.value)}
            placeholder='Say or type topic: "Future of AI 2 min 4k portrait" or "Coxs Bazar travel video"'
            className="flex-1 rounded-xl border border-sky-400/20 bg-[#060D1A]/80 px-3.5 py-2 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/50 focus:outline-none"
          />
          {lastPreviewHint ? (
            <span className="text-[11px] font-mono text-emerald-300 px-1 truncate max-w-[240px]">
              {lastPreviewHint}
            </span>
          ) : null}
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-sky-400/35 bg-sky-500/12 px-3.5 py-2 text-xs font-semibold text-sky-100 hover:bg-sky-500/22 transition-colors"
          >
            Apply Live
          </button>
          <button
            type="button"
            disabled={generatingFullVideo}
            onClick={() => void handleGenerateFullTopicVideo()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-violet-400/45 bg-violet-500/20 px-4 py-2 text-xs font-semibold text-violet-100 hover:bg-violet-500/30 disabled:opacity-50 transition-colors"
          >
            <Sparkles className={`h-3.5 w-3.5 ${generatingFullVideo ? 'animate-pulse' : ''}`} />
            {generatingFullVideo ? 'Generating AI Assets...' : 'Generate AI Voice + Visuals + Music'}
          </button>
        </div>
        {genStatusText ? (
          <div className="text-[11px] font-mono text-sky-200 px-1">{genStatusText}</div>
        ) : null}
      </form>

      {/* Main Split Workspace: [Live Code + Agent Activity] | [Live Remotion Preview] */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-4 items-stretch">
        {/* LEFT PANE: Live Remotion Code Screen + Live Activity Trace */}
        <section
          className={`miki-panel rounded-2xl p-4 flex flex-col gap-3 min-w-0 transition-colors ${
            justUpdatedCode ? 'border-emerald-400/55' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Code2 className="h-4 w-4 text-sky-300" />
              <span className="text-xs font-semibold text-slate-100">
                Agent Live Code Screen
              </span>
              {justUpdatedCode ? (
                <span className="font-mono text-[10px] text-emerald-300">
                  ● UPDATED LIVE
                </span>
              ) : null}
            </div>
            <div className="inline-flex rounded-lg border border-sky-400/20 bg-[#060D1A]/80 p-0.5 text-[10.5px] font-mono">
              <button
                type="button"
                onClick={() => setCodeTab('tsx')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 ${
                  codeTab === 'tsx' ? 'bg-sky-400/20 text-sky-100' : 'text-slate-400'
                }`}
              >
                <Code2 className="h-3 w-3" />
                Scene TSX
              </button>
              <button
                type="button"
                onClick={() => setCodeTab('json')}
                className={`inline-flex items-center gap-1 rounded-md px-2 py-1 ${
                  codeTab === 'json' ? 'bg-sky-400/20 text-sky-100' : 'text-slate-400'
                }`}
              >
                <FileJson2 className="h-3 w-3" />
                Edit JSON
              </button>
            </div>
          </div>

          {codeTab === 'tsx' ? (
            <pre className="flex-1 min-h-[260px] max-h-[340px] overflow-auto rounded-xl border border-sky-400/18 bg-[#040914] p-3.5 font-mono text-[11.5px] leading-relaxed text-sky-100/95">
              <code>{liveCode}</code>
            </pre>
          ) : (
            <div className="flex flex-1 flex-col gap-1.5">
              <textarea
                value={jsonDraft}
                onChange={(e) => handleJsonChange(e.target.value)}
                spellCheck={false}
                className="flex-1 min-h-[260px] max-h-[340px] w-full resize-none rounded-xl border border-sky-400/22 bg-[#040914] p-3.5 font-mono text-[11.5px] leading-relaxed text-emerald-100 focus:border-sky-400/55 focus:outline-none"
              />
              {jsonError ? (
                <span className="text-[11px] font-mono text-amber-300">{jsonError}</span>
              ) : (
                <span className="text-[10.5px] font-mono text-emerald-300/80">
                  Live synced — edits apply straight to the preview on the right.
                </span>
              )}
            </div>
          )}

          {/* Compact Live Activity Log */}
          <div className="rounded-xl border border-sky-400/15 bg-[#060D1A]/75 p-3 space-y-1.5 max-h-[140px] overflow-y-auto">
            <div className="flex items-center justify-between text-[10.5px] font-mono uppercase tracking-wider text-slate-400">
              <span>Live Work Log</span>
              <span>{activityLog.length} events</span>
            </div>
            {activityLog.length === 0 ? (
              <p className="text-[11px] text-slate-500">
                ভয়েস বা টেক্সটে ভিডিও এডিটের কমান্ড দিন — কোথায় কী কাজ হচ্ছে এখানে লাইভ দেখা যাবে।
              </p>
            ) : (
              activityLog.slice(0, 8).map((item) => (
                <div key={item.id} className="flex items-start gap-2 text-[11px]">
                  <span className="font-mono text-slate-500 shrink-0">{item.time}</span>
                  <span
                    className={
                      item.kind === 'done'
                        ? 'text-emerald-300'
                        : item.kind === 'render'
                          ? 'text-sky-300'
                          : item.kind === 'code'
                            ? 'text-violet-300'
                            : 'text-slate-200'
                    }
                  >
                    {item.text}
                  </span>
                </div>
              ))
            )}
          </div>
        </section>

        {/* RIGHT PANE: Real-time Remotion Video Preview + Render Progress */}
        <section className="miki-panel rounded-2xl p-4 flex flex-col justify-between gap-4 min-w-0">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Play className="h-4 w-4 text-emerald-300" />
                <span className="text-xs font-semibold text-slate-100">Live Remotion Preview</span>
                <span className="font-mono text-[11px] text-sky-300">{dims.label}</span>
              </div>
              <span className="font-mono text-[11px] text-slate-400">
                {spec.durationSec}s · {spec.fps} fps
              </span>
            </div>

            <div className={playerWrapperClass}>
              <div
                className="relative w-full overflow-hidden rounded-xl border border-sky-400/25 bg-[#040914] shadow-[0_18px_48px_-20px_rgba(2,6,23,0.9)]"
                style={{ aspectRatio: `${dims.width} / ${dims.height}` }}
              >
                <Player
                  key={`${spec.resolution}-${spec.aspect}-${spec.theme}-${durationInFrames}-${spec.title}-${spec.scenes?.length || 0}-${Boolean(spec.voiceoverUrl)}-${Boolean(spec.musicUrl)}`}
                  component={MikiVideoComposition}
                  inputProps={{
                    title: spec.title,
                    subtitle: spec.subtitle,
                    badgeText: spec.badgeText,
                    theme: spec.theme,
                    scenes: spec.scenes,
                    voiceoverUrl: spec.voiceoverUrl ?? null,
                    musicUrl: spec.musicUrl ?? null,
                    musicVolume: spec.musicVolume ?? DEFAULT_MUSIC_VOLUME,
                    enableCaptions: spec.enableCaptions !== false,
                    muteAudio: spec.muteAudio,
                  }}
                  durationInFrames={durationInFrames}
                  fps={spec.fps}
                  compositionWidth={dims.width}
                  compositionHeight={dims.height}
                  autoPlay
                  controls
                  loop
                  style={{ width: '100%', height: '100%' }}
                />
              </div>
            </div>
          </div>

          {/* Active Render Progress + Action Buttons */}
          <div className="space-y-3">
            {activeJob && activeJob.status !== 'idle' ? (
              <div className="rounded-xl border border-sky-400/25 bg-[#060D1A]/85 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-2 font-medium text-slate-100 truncate">
                    {activeJob.status === 'completed' ? (
                      <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                    ) : null}
                    {activeJob.stage}
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-sky-300 shrink-0">
                    {activeJob.progress}%
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full transition-[width] duration-200 ${
                      activeJob.status === 'error'
                        ? 'bg-rose-500'
                        : activeJob.status === 'completed'
                          ? 'bg-emerald-400'
                          : 'bg-sky-400'
                    }`}
                    style={{ width: `${Math.min(100, Math.max(0, activeJob.progress))}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-[10.5px] text-slate-400">
                    {activeJob.engine} · {activeJob.resolution.toUpperCase()} {activeJob.aspect}
                  </span>
                  <div className="flex items-center gap-2">
                    {isBusy ? (
                      <button
                        type="button"
                        onClick={onCancelRender}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-400/35 bg-rose-500/12 px-2.5 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20"
                      >
                        <Square className="h-3 w-3" />
                        Cancel
                      </button>
                    ) : null}
                    {activeJob.status === 'completed' && activeJob.outputPath && isElectron ? (
                      <button
                        type="button"
                        onClick={() => onRevealOutput(activeJob.outputPath!)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-100 hover:bg-emerald-500/25"
                      >
                        <FolderOpen className="h-3 w-3" />
                        Show in Downloads
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {isElectron && spec.sourcePath && ffmpegReady ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onStartRender('ffmpeg')}
                  className="flex items-center justify-center gap-2 rounded-xl border border-emerald-400/50 bg-emerald-500/20 px-4 py-2.5 text-xs font-semibold text-emerald-100 hover:bg-emerald-500/30 disabled:opacity-50"
                >
                  <Download className="h-4 w-4" />
                  Render {spec.resolution.toUpperCase()} MP4
                </button>
              ) : null}
              {isElectron && remotionNativeReady ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onStartRender('remotion')}
                  className="flex items-center justify-center gap-2 rounded-xl border border-violet-400/45 bg-violet-500/18 px-4 py-2.5 text-xs font-semibold text-violet-100 hover:bg-violet-500/28 disabled:opacity-50"
                >
                  <Sparkles className="h-4 w-4" />
                  Remotion MP4
                </button>
              ) : null}
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onStartRender('auto')}
                className="sm:col-span-2 flex items-center justify-center gap-2 rounded-xl border border-sky-400/45 bg-sky-500/20 px-4 py-2.5 text-xs font-semibold text-sky-100 hover:bg-sky-500/30 disabled:opacity-50"
              >
                <Download className="h-4 w-4" />
                {isBusy
                  ? `Rendering ${activeJob?.progress ?? 0}% (অন্য কাজ করতে পারেন)...`
                  : isElectron && ffmpegReady
                    ? `Render & Download ${spec.resolution.toUpperCase()} ${spec.aspect === 'portrait' ? 'Portrait ' : ''}MP4`
                    : `Download ${spec.resolution.toUpperCase()} ${spec.aspect === 'portrait' ? 'Portrait ' : ''}WebM`}
              </button>
            </div>
          </div>
        </section>
      </div>

      {/* Collapsible Full Export & Edit Controls Bar */}
      {showInspector ? (
        <section className="miki-panel rounded-2xl p-4 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="space-y-2">
            <label className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
              Resolution
            </label>
            <div className="grid grid-cols-4 gap-1.5">
              {RESOLUTIONS.map((res) => (
                <button
                  key={res}
                  type="button"
                  onClick={() => onChangeSpec({ resolution: res })}
                  className={`rounded-lg border px-2 py-1.5 font-mono text-[11px] font-semibold ${
                    spec.resolution === res
                      ? 'border-sky-300 bg-sky-400/20 text-sky-100'
                      : 'border-sky-400/15 bg-[#060D1A]/70 text-slate-400'
                  }`}
                >
                  {res.toUpperCase()}
                </button>
              ))}
            </div>
            <div className="text-[10.5px] font-mono text-slate-400">
              {RESOLUTION_LABELS[spec.resolution]} · {dims.width}×{dims.height}
            </div>
          </div>

          <div className="space-y-2">
            <label className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
              Orientation & Theme
            </label>
            <div className="grid grid-cols-3 gap-1.5">
              {ASPECTS.map((asp) => (
                <button
                  key={asp}
                  type="button"
                  onClick={() => onChangeSpec({ aspect: asp })}
                  className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium ${
                    spec.aspect === asp
                      ? 'border-sky-300 bg-sky-400/20 text-sky-100'
                      : 'border-sky-400/15 bg-[#060D1A]/70 text-slate-400'
                  }`}
                >
                  {asp === 'landscape' ? '16:9' : asp === 'portrait' ? '9:16' : '1:1'}
                </button>
              ))}
            </div>
            <div className="grid grid-cols-4 gap-1">
              {THEMES.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => onChangeSpec({ theme: t })}
                  className={`rounded-lg border px-1 py-1 text-[10px] capitalize ${
                    spec.theme === t
                      ? 'border-sky-300 bg-sky-400/20 text-slate-100'
                      : 'border-sky-400/15 bg-[#060D1A]/70 text-slate-400'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <label className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-slate-400">
              <span>Title, Subtitle & Duration</span>
              <span className="text-sky-300">Max 900s</span>
            </label>
            <input
              type="text"
              maxLength={80}
              value={spec.title}
              onChange={(e) => onChangeSpec({ title: e.target.value, topic: e.target.value })}
              placeholder="Video title / topic"
              className="w-full rounded-lg border border-sky-400/20 bg-[#060D1A]/80 px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none"
            />
            <input
              type="text"
              maxLength={140}
              value={spec.subtitle}
              onChange={(e) => onChangeSpec({ subtitle: e.target.value })}
              placeholder="Subtitle"
              className="w-full rounded-lg border border-sky-400/20 bg-[#060D1A]/80 px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400/50 focus:outline-none"
            />
            <div className="flex items-center gap-2">
              <input
                type="range"
                min={4}
                max={MAX_VIDEO_DURATION_SEC}
                step={1}
                value={Math.min(MAX_VIDEO_DURATION_SEC, spec.durationSec)}
                onChange={(e) => onChangeSpec({ durationSec: Number(e.target.value) })}
                className="flex-1 accent-sky-400"
              />
              <input
                type="number"
                min={4}
                max={MAX_VIDEO_DURATION_SEC}
                value={spec.durationSec}
                onChange={(e) =>
                  onChangeSpec({
                    durationSec: Math.min(MAX_VIDEO_DURATION_SEC, Math.max(4, Math.round(Number(e.target.value) || 12))),
                  })
                }
                className="w-16 rounded-lg border border-sky-400/20 bg-[#060D1A]/80 px-2 py-1 text-xs font-mono text-sky-200 text-center"
              />
              <span className="text-[10.5px] font-mono text-slate-400">s</span>
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-[11px] font-mono uppercase tracking-wider text-slate-400">
                FFmpeg Clip Edit
              </label>
              {isElectron ? (
                <button
                  type="button"
                  onClick={onPickSourceVideo}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[10.5px] text-sky-200"
                >
                  <Upload className="h-3 w-3" />
                  Pick
                </button>
              ) : null}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <input
                type="number"
                min={0}
                step={0.5}
                value={spec.trimStartSec}
                onChange={(e) => onChangeSpec({ trimStartSec: Math.max(0, Number(e.target.value) || 0) })}
                placeholder="Start s"
                className="rounded-lg border border-sky-400/20 bg-[#060D1A]/80 px-2 py-1 text-xs font-mono text-slate-100"
              />
              <input
                type="number"
                min={0}
                step={0.5}
                value={spec.trimEndSec ?? ''}
                onChange={(e) =>
                  onChangeSpec({
                    trimEndSec: e.target.value === '' ? null : Math.max(0.5, Number(e.target.value) || 0),
                  })
                }
                placeholder="End s"
                className="rounded-lg border border-sky-400/20 bg-[#060D1A]/80 px-2 py-1 text-xs font-mono text-slate-100 placeholder:text-slate-500"
              />
            </div>
            <div className="flex items-center gap-2">
              <select
                value={spec.speed}
                onChange={(e) => onChangeSpec({ speed: Number(e.target.value) })}
                className="rounded-lg border border-sky-400/20 bg-[#060D1A]/80 px-2 py-1 text-xs font-mono text-slate-100"
              >
                {[0.5, 0.75, 1, 1.25, 1.5, 2, 3].map((spd) => (
                  <option key={spd} value={spd}>
                    {spd}x
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => onChangeSpec({ muteAudio: !spec.muteAudio })}
                className={`inline-flex flex-1 items-center justify-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-medium ${
                  spec.muteAudio
                    ? 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                    : 'border-sky-400/20 bg-[#060D1A]/80 text-slate-300'
                }`}
              >
                {spec.muteAudio ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                {spec.muteAudio ? 'Muted' : 'Audio On'}
              </button>
            </div>
            <div className="text-[10.5px] text-slate-500 truncate">
              {spec.sourceName ? `Source: ${spec.sourceName}` : ASPECT_LABELS[spec.aspect]}
            </div>
          </div>
          {/* Hybrid Voice Cloning + Visual Style + Music Mix Row */}
          <div className="md:col-span-2 lg:col-span-4 border-t border-sky-400/12 pt-3 grid grid-cols-1 md:grid-cols-3 gap-4">
            {/* Owner Voice Cloning Sample (DEFAULT) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <Mic className="h-3.5 w-3.5 text-sky-300" />
                  Owner Voice (Default Local → Cloud)
                </span>
                <span className={localEngines?.voice.hasOwnerVoice ? 'text-emerald-300' : 'text-amber-300'}>
                  {localEngines?.voice.hasOwnerVoice ? 'Sample Ready' : 'No Sample'}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={spec.voiceEngine ?? 'local-cloned'}
                  onChange={(e) =>
                    onChangeSpec({ voiceEngine: e.target.value as VoiceEnginePreference })
                  }
                  className="flex-1 min-w-[150px] rounded-lg border border-sky-400/20 bg-[#060D1A]/80 px-2 py-1.5 text-[11px] text-slate-100"
                >
                  <option value="local-cloned">Local Cloned → Cloud TTS</option>
                  <option value="cloud-tts">Cloud Gemini TTS Only</option>
                </select>
                <button
                  type="button"
                  onClick={() => void handleToggleRecordVoiceSample()}
                  className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium ${
                    recordingSample
                      ? 'border-rose-400/60 bg-rose-500/20 text-rose-100'
                      : 'border-sky-400/35 bg-sky-500/12 text-sky-100 hover:bg-sky-500/22'
                  }`}
                >
                  <Mic className={`h-3 w-3 ${recordingSample ? 'animate-pulse' : ''}`} />
                  {recordingSample ? 'Stop (10s)' : 'Record 10s'}
                </button>
                <button
                  type="button"
                  onClick={() => fileUploadRef.current?.click()}
                  className="inline-flex items-center gap-1 rounded-lg border border-sky-400/25 bg-[#060D1A]/80 px-2.5 py-1.5 text-[11px] text-slate-200 hover:border-sky-400/45"
                >
                  <Upload className="h-3 w-3" />
                  WAV
                </button>
                <input
                  ref={fileUploadRef}
                  type="file"
                  accept="audio/*,.wav,.mp3,.webm"
                  className="hidden"
                  onChange={(e) => void handleUploadVoiceSample(e)}
                />
              </div>
              {sampleStatusNote ? (
                <div className="text-[10.5px] font-mono text-sky-300">{sampleStatusNote}</div>
              ) : null}
            </div>

            {/* Visual Style & Language */}
            <div className="space-y-2">
              <label className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-slate-400">
                <ImageIcon className="h-3.5 w-3.5 text-violet-300" />
                Visual Style & Language
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['pixar-3d', '3D Pixar'],
                    ['realistic', 'Realistic'],
                    ['motion-graphics', 'Motion'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => onChangeSpec({ visualStyle: val })}
                    className={`rounded-lg border px-2 py-1.5 text-[11px] font-medium ${
                      (spec.visualStyle ?? 'pixar-3d') === val
                        ? 'border-violet-300 bg-violet-400/20 text-violet-100'
                        : 'border-sky-400/15 bg-[#060D1A]/70 text-slate-400'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={spec.language ?? 'bn'}
                  onChange={(e) => onChangeSpec({ language: e.target.value as VideoLanguageKey })}
                  className="flex-1 rounded-lg border border-sky-400/20 bg-[#060D1A]/80 px-2 py-1 text-[11px] text-slate-100"
                >
                  <option value="bn">Bangla (বাংলা)</option>
                  <option value="en">English</option>
                </select>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={spec.enableCaptions !== false}
                    onChange={(e) => onChangeSpec({ enableCaptions: e.target.checked })}
                    className="accent-sky-400"
                  />
                  Captions
                </label>
              </div>
            </div>

            {/* Background Music Volume (default 15%) */}
            <div className="space-y-2">
              <label className="flex items-center justify-between text-[11px] font-mono uppercase tracking-wider text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <Music className="h-3.5 w-3.5 text-emerald-300" />
                  Background Music
                </span>
                <span className="text-emerald-300">
                  {Math.round((spec.musicVolume ?? DEFAULT_MUSIC_VOLUME) * 100)}%
                </span>
              </label>
              <input
                type="range"
                min={0}
                max={0.6}
                step={0.01}
                value={spec.musicVolume ?? DEFAULT_MUSIC_VOLUME}
                onChange={(e) => onChangeSpec({ musicVolume: Number(e.target.value) })}
                className="w-full accent-emerald-400"
              />
              <div className="flex flex-wrap items-center gap-2 text-[10.5px] font-mono text-slate-400">
                <span>{spec.voiceoverUrl ? 'Voice track loaded' : 'Voice: ready to generate'}</span>
                <span>·</span>
                <span>{spec.musicUrl ? 'Music track loaded' : 'Music: Lyria → Ambient'}</span>
              </div>
            </div>
          </div>
        </section>
      ) : null}
    </div>
  );
}
