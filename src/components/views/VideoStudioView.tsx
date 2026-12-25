import { MikiAvatar } from '../MikiAvatar';
import {Capacitor} from '@capacitor/core';
import { Player } from '@remotion/player';
import {
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Code2,
  Download,
  FileJson2,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Layers,
  Maximize2,
  Mic,
  Music,
  Play,
  RefreshCw,
  Settings2,
  Sparkles,
  Square,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AbsoluteFill,
  Audio,
  Easing,
  Img,
  interpolate,
  random,
  Sequence,
  spring,
  useCurrentFrame,
  useVideoConfig,
  Video,
} from 'remotion';
import { MikiVideoComposition } from '../../remotion/MikiVideoComposition';
import { CustomTsxErrorBoundary } from '../CustomTsxErrorBoundary';
import {
  compileCustomRemotionTsx,
  CUSTOM_TSX_TEMPLATES,
} from '../../services/customTsxRunner';
import {
  blobToBase64,

  DEFAULT_MUSIC_VOLUME,
  MAX_VIDEO_DURATION_SEC,
  type VideoLanguageKey,
  type VisualStyleKey,
  type VoiceEnginePreference,
} from '../../services/hybridMediaEngine';
import { prepareVideoAudio } from '../../services/videoAudio';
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
  type VideoSceneVisualKind,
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
  onGenerate: (topic: string) => void;
  pcDestination?: {enabled:boolean; label:string; onChange:(enabled:boolean)=>void};
  onChooseFolder: () => void;
  question: string;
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
  const scenesJson = JSON.stringify(spec.scenes ?? DEFAULT_VIDEO_SCENES, (key,value)=>/^(audio|video|image)Url$/.test(key)?undefined:value, 2)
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

  const {width: cw, height: ch} = dims;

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

  const wantsNativeMp4 = spec.outputFormat === 'mp4' && !window.mikiDesktop?.video;
  const withAudio = !spec.muteAudio && !!(spec.musicUrl || spec.voiceoverUrl || spec.scenes?.some(s=>s.clipAudio));
  const mimeCandidates = wantsNativeMp4
    ? [withAudio ? 'video/mp4;codecs=avc1.42001f,mp4a.40.2' : 'video/mp4;codecs=avc1.42001f', 'video/mp4']
    : ['video/webm;codecs=vp9' + (withAudio ? ',opus' : ''), 'video/webm;codecs=vp8' + (withAudio ? ',opus' : ''), 'video/webm'];
  const mimeType = mimeCandidates.find(m => MediaRecorder.isTypeSupported(m));
  const format = wantsNativeMp4 ? 'mp4' : 'webm';
  if (!mimeType) throw Error('This browser cannot export ' + format + '. Choose WebM or the desktop app.');
  const fps = Math.max(15, Math.min(60, spec.fps || 30));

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
          new Promise<void>((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => {
              loadedImages.set(s.id, img);
              resolve();
            };
            img.onerror = () => reject(Error('Could not decode the scene image.'));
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
    const video = audio.activate(sceneIdx);
    if (video) {
      if (video.readyState < 2) return;
      const scale = Math.max(cw/video.videoWidth,ch/video.videoHeight);
      const w = scale*video.videoWidth, h = scale*video.videoHeight;
      ctx.drawImage(video,(cw-w)/2,(ch-h)/2,w,h);
      if (spec.enableCaptions!==false && scene.caption) {
        ctx.save();
        ctx.fillStyle='rgba(0,0,0,0.66)';
        ctx.fillRect(cw*.06,ch*.78,cw*.88,minDim*.16);
        ctx.fillStyle='white';
        ctx.font='600 '+(minDim*.039)+'px sans-serif';
        drawWrapped(scene.caption,cw/2,ch*.78+minDim*.053,cw*.83,minDim*.053,2,'center');
        ctx.restore();
      }
      return;
    }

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

  signal.throwIfAborted();
  const stream = canvas.captureStream(fps);
  const audio = await prepareVideoAudio(spec, stream, signal).catch(error => {
    stream.getTracks().forEach(track => track.stop());
    throw error;
  });
  const chunks: Blob[] = [];
  return new Promise<{ blob: Blob; filename: string }>((resolve, reject) => {
    let rafId = 0;
    let start = 0;
    let recorder: MediaRecorder;

    const cleanup = () => {
      cancelAnimationFrame(rafId);
      signal.removeEventListener('abort', cancel);
      audio.dispose();
      stream.getTracks().forEach((tr) => tr.stop());
    };

    const cancel = () => {
      if (recorder?.state === 'recording') recorder.stop();
      cleanup();
      reject(Error('Export cancelled.'));
    };
    try {
      signal.throwIfAborted();
      recorder = new MediaRecorder(stream, {
        mimeType, videoBitsPerSecond: Math.min(18_000_000, dims.videoBitrateKbps * 1000),
      });
    } catch (error) { cleanup(); reject(error); return; }
    recorder.ondataavailable = ev => { if (ev.data.size) chunks.push(ev.data); };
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
        format
      );
      if (!blob.size) return reject(Error('Empty recording'));
      resolve({ blob, filename });
    };

    signal.addEventListener('abort', cancel, {once: true});

    const step = (now: number) => {
      if (signal.aborted) return;
      const elapsed = now - start;
      try { drawFrame(elapsed); } catch (err) { cleanup(); reject(err); return; }
      const pct = Math.min(99, Math.round((elapsed / durationMs) * 100));
      onProgress(pct, `Exporting ${format.toUpperCase()} · ${pct}% (${cw}×${ch})`);
      if (elapsed >= durationMs) {
        recorder.stop();
        return;
      }
      rafId = requestAnimationFrame(step);
    };

    void audio.start().then(() => {
      signal.throwIfAborted();
      drawFrame(0);
      recorder.start(250);
      start = performance.now();
      rafId = requestAnimationFrame(step);
    }).catch(error => { cleanup(); reject(error); });
  });
}

const VISUAL_KINDS: VideoSceneVisualKind[] = ['hero', 'stats', 'features', 'timeline', 'cta'];

function formatDurationLabel(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return '0s';
  if (sec < 60) return `${Math.round(sec)}s`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return s > 0 ? `${m}m ${s}s` : `${m}m`;
}

export function VideoStudioView({
  spec,
  onChangeSpec,
  engineStatus,
  activeJob,
  activityLog = [],
  lastCodeUpdatedAt = 0,
  onStartRender, onGenerate, pcDestination, onChooseFolder, question,
  onCancelRender,
  onPickSourceVideo,
  onRevealOutput,
  onApplyCommand,
  onOpenAvatarFullscreen,
  onLogActivity,
}: VideoStudioViewProps) {
  const [commandInput, setCommandInput] = useState('');
  const [lastPreviewHint, setLastPreviewHint] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'ai' | 'export' | 'scenes' | 'code'>('ai');
  const [codeTab, setCodeTab] = useState<'tsx' | 'custom' | 'json'>('tsx');
  const [selectedSceneIdx, setSelectedSceneIdx] = useState(0);
  const [jsonDraft, setJsonDraft] = useState('');
  const [jsonError, setJsonError] = useState<string | null>(null);
  const [justUpdatedCode, setJustUpdatedCode] = useState(false);
  const [customTsxDraft, setCustomTsxDraft] = useState<string>(() => {
    try {
      const saved = window.localStorage.getItem('miki.customTsxDraft.v1');
      if (saved && saved.trim().length > 20) return saved;
    } catch {
      // Ignore storage errors
    }
    return CUSTOM_TSX_TEMPLATES[0].code;
  });
  const [customTsxActive, setCustomTsxActive] = useState(false);
  const [customTsxVersion, setCustomTsxVersion] = useState(0);
  const [customTsxError, setCustomTsxError] = useState<string | null>(null);
  const [customTsxExportName, setCustomTsxExportName] = useState<string | null>(null);
  const [compiledCustomComp, setCompiledCustomComp] = useState<React.ComponentType<
    Record<string, unknown>
  > | null>(null);
  const [codeModalOpen, setCodeModalOpen] = useState(false);

  // Local RTX 4060 engine health + Owner Voice Cloning state
  const [localEngines, setLocalEngines] = useState<LocalEnginesStatus | null>(null);
  const [restartingEngines, setRestartingEngines] = useState(false);
  const [recordingSample, setRecordingSample] = useState(false);
  const [sampleStatusNote, setSampleStatusNote] = useState<string | null>(null);
  const [genStatusText, setGenStatusText] = useState<string | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const fileUploadRef = useRef<HTMLInputElement | null>(null);
  const cmdInputRef = useRef<HTMLInputElement | null>(null);

  const dims = getVideoDimensions(spec.resolution, spec.aspect);
  const isElectron = engineStatus?.platform === 'electron';
  const ffmpegReady = Boolean(engineStatus?.ffmpegAvailable);
  const remotionNativeReady = Boolean(engineStatus?.remotionAvailable);
  const isBusy =
    activeJob?.status === 'preparing' || activeJob?.status === 'rendering';

  const activeScenes = useMemo(
    () => (spec.scenes && spec.scenes.length > 0 ? spec.scenes : DEFAULT_VIDEO_SCENES),
    [spec.scenes],
  );
  const safeSceneIdx = Math.min(Math.max(0, selectedSceneIdx), Math.max(0, activeScenes.length - 1));
  const selectedScene = activeScenes[safeSceneIdx] ?? activeScenes[0];
  const liveCode = useMemo(() => generateLiveCompositionCode(spec), [spec]);
  const palette = THEME_PALETTES[spec.theme] ?? THEME_PALETTES.cyber;

  useEffect(() => {
    if (selectedSceneIdx >= activeScenes.length) {
      setSelectedSceneIdx(Math.max(0, activeScenes.length - 1));
    }
  }, [activeScenes.length, selectedSceneIdx]);

  const updateSceneAt = (idx: number, patch: Partial<VideoScene>) => {
    const next = activeScenes.map((scene, i) => (i === idx ? { ...scene, ...patch } : scene));
    onChangeSpec({ scenes: next });
  };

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

  useEffect(() => () => {
    const recorder = mediaRecorderRef.current;
    if (recordTimerRef.current) window.clearTimeout(recordTimerRef.current);
    if (!recorder) return;
    recorder.onstop = null;
    if (recorder.state !== 'inactive') recorder.stop();
    recorder.stream.getTracks().forEach(t => t.stop());
  }, []);

  const handleToggleRecordVoiceSample = async () => {
    if (recordingSample && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      return;
    }
    if (!window.mikiDesktop?.engines?.saveVoiceSample) {
      setSampleStatusNote('Open the Windows app to save a voice sample.');
      return;
    }
    if (!window.confirm('আপনার নিজের কণ্ঠ ক্লোন করার জন্য ১০ সেকেন্ড রেকর্ড করতে সম্মতি দিচ্ছেন?')) return;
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
    if (!file || !window.confirm('এটি আপনার নিজের কণ্ঠ এবং ক্লোন করার জন্য ব্যবহারে সম্মতি দিচ্ছেন?')) return;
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

  const importMusic = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files || []);
    event.target.value = '';
    if (!files.length) return;
    if (files.some(f => !f.type.startsWith('audio/')) || files.reduce((n, f) => n + f.size, 0) > 40 * 1024 * 1024) {
      setGenStatusText('Choose audio files totaling up to 40 MB.');
      return;
    }
    try {
      const musicLibrary = await Promise.all(files.map(async f => ({
        name: f.name, url: 'data:' + f.type + ';base64,' + await blobToBase64(f),
      })));
      onChangeSpec({ musicLibrary, musicUrl: musicLibrary[0].url, musicMode: files.length === 1 ? 'selected' : 'auto' });
      setGenStatusText(null);
    } catch { setGenStatusText('Cannot read background audio.'); }
  };

  const chooseSpeech = async (file?:File)=>{
    if (!file) return;
    if (file.size>120*1024*1024) {setSampleStatusNote('Choose a recording under 120 MB.');return;}
    const url=URL.createObjectURL(file);
    const audio=document.createElement("audio");
    audio.preload='metadata';
    audio.onloadedmetadata=()=>{
      const seconds=Math.ceil(audio.duration);
      if (!Number.isFinite(seconds) || audio.duration<4 || seconds>900) {
        URL.revokeObjectURL(url);
        setSampleStatusNote('Select a 4–900 second WAV or MP3 recording.');
        return;
      }
      onChangeSpec({recordedSpeech:{url,name:file.name,seconds},durationSec:seconds,voiceEngine:'cloud-tts',muteAudio:false});
      setSampleStatusNote(null);
    };
    audio.onerror=()=>{ URL.revokeObjectURL(url); setSampleStatusNote('Cannot decode recording. Use WAV or MP3.'); };
    audio.src=url;
  };

  // Persist custom TSX draft locally so user never loses edits
  useEffect(() => {
    try {
      window.localStorage.setItem('miki.customTsxDraft.v1', customTsxDraft);
    } catch {
      // Ignore storage quota errors
    }
  }, [customTsxDraft]);

  const handleRunCustomTsx = useCallback(
    (sourceOverride?: string) => {
      const code = sourceOverride ?? customTsxDraft;
      if (!CUSTOM_TSX_TEMPLATES.some(template => template.code === code) &&
          !window.confirm('Only run TSX you trust. This code runs inside your signed-in app and could access your data. Continue?')) return;
      const runtimeScope: Record<string, unknown> = {
        React,
        useState,
        useEffect,
        useMemo,
        useRef,
        useCallback,
        AbsoluteFill,
        Audio,
        Easing,
        Img,
        Video,
        Sequence,
        interpolate,
        spring,
        random,
        useCurrentFrame,
        useVideoConfig,
      };
      const compiled = compileCustomRemotionTsx<React.ComponentType<Record<string, unknown>>>(
        code,
        runtimeScope,
      );
      if (!compiled.ok || !compiled.Component) {
        setCustomTsxError(compiled.error || 'Compilation failed.');
        onLogActivity?.('render', `Custom TSX error: ${compiled.error || 'Failed'}`);
        return;
      }
      const UserComp = compiled.Component;
      const WrappedComp: React.ComponentType<Record<string, unknown>> = (props) => (
        <CustomTsxErrorBoundary
          resetKey={String(props.__mikiResetKey ?? '')}
          onError={(msg) => setCustomTsxError(msg)}
        >
          <UserComp {...props} />
        </CustomTsxErrorBoundary>
      );
      setCompiledCustomComp(() => WrappedComp);
      setCustomTsxExportName(compiled.exportName || 'CustomScene');
      setCustomTsxError(null);
      setCustomTsxActive(true);
      setCustomTsxVersion((v) => v + 1);
      setJustUpdatedCode(true);
      onLogActivity?.('code', `Custom TSX running live: <${compiled.exportName || 'CustomScene'} />`);
    },
    [customTsxDraft, onLogActivity],
  );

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
      scenes: activeScenes.map(({imageUrl,videoUrl,audioUrl,...rest})=>rest),
    };
    setJsonDraft(JSON.stringify(editable, null, 2));
    setJsonError(null);
  }, [spec, activeScenes]);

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
      if (Array.isArray(parsed.scenes) && parsed.scenes.length > 0) {
        const sanitized = parsed.scenes
          .filter((item): item is VideoScene => Boolean(item && typeof item === 'object'))
          .map((item, idx) => ({
            ...activeScenes.find(s=>s.id===item.id),
            ...(typeof item.narration === "string" ? {narration:item.narration} : {}),
            id: typeof item.id === 'string' && item.id.trim() ? item.id : `scene-${idx + 1}`,
            label: typeof item.label === 'string' ? item.label.slice(0, 32) : `SCENE ${idx + 1}`,
            headline: typeof item.headline === 'string' ? item.headline.slice(0, 120) : `Scene ${idx + 1}`,
            body: typeof item.body === 'string' ? item.body.slice(0, 320) : '',
            visualKind: VISUAL_KINDS.includes(item.visualKind) ? item.visualKind : 'hero',
            ...(typeof item.caption === 'string' ? { caption: item.caption } : {}),

            ...(Array.isArray(item.bullets) ? { bullets: item.bullets.filter((b) => typeof b === 'string').slice(0, 5) } : {}),
            ...(typeof item.accentMetric === 'string' ? { accentMetric: item.accentMetric } : {}),
            ...(typeof item.accentLabel === 'string' ? { accentLabel: item.accentLabel } : {}),
            ...(typeof item.durationInFrames === 'number' && item.durationInFrames > 0
              ? { durationInFrames: Math.round(item.durationInFrames) }
              : {}),
          }));
        if (sanitized.length > 0) patch.scenes = sanitized;
      }
      setJsonError(null);
      onChangeSpec(patch);
    } catch {
      setJsonError('Waiting for valid JSON...');
    }
  };

  const durationInFrames = Math.max(60, Math.round(spec.durationSec * spec.fps));
  const playerWrapperClass =
    spec.aspect === 'portrait'
      ? 'mx-auto w-full max-w-[290px]'
      : spec.aspect === 'square'
        ? 'mx-auto w-full max-w-[420px]'
        : 'mx-auto w-full max-w-[780px]';

  const safeExportName = buildSafeOutputFilename(
    spec.outputFilename || spec.title,
    spec.resolution,
    spec.aspect,
    spec.outputFormat || 'mp4',
  );

  // Per-scene estimated duration for storyboard strip display
  const totalEstimatedFrames = activeScenes.reduce(
    (sum, s) => sum + (s.durationInFrames && s.durationInFrames > 0 ? s.durationInFrames : 0),
    0,
  );
  const sceneDurationsSec = activeScenes.map((s) => {
    if (s.durationInFrames && s.durationInFrames > 0 && totalEstimatedFrames > 0) {
      return Math.max(1, (s.durationInFrames / spec.fps));
    }
    return spec.durationSec / Math.max(1, activeScenes.length);
  });

  return (
    <div className="space-y-3.5">
      {/* Compact Pro Studio Header */}
      <header className="miki-panel rounded-2xl px-4 py-3 flex flex-col gap-2.5 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 min-w-0">
          <div className="flex items-center gap-2.5">
            <Film className="h-4 w-4 text-sky-400 shrink-0" />
            <h1 className="text-sm sm:text-[15px] font-semibold tracking-tight text-slate-50 truncate">
              Video Studio
            </h1>
          </div>

          <span className="hidden sm:inline text-slate-700">|</span>

          {/* Quiet inline engine status dots — zero pill clutter */}
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px] font-mono text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  ffmpegReady ? 'bg-emerald-400' : isElectron ? 'bg-amber-400' : 'bg-sky-400'
                }`}
              />
              <span className={ffmpegReady ? 'text-slate-200' : ''}>
                {ffmpegReady ? 'FFmpeg MP4' : isElectron ? 'FFmpeg missing' : 'Browser recorder'}
              </span>
            </span>

            {isElectron ? (
              <>
                <span
                  className="inline-flex items-center gap-1.5"
                  title={localEngines?.voice.note || 'Local Voice AI (127.0.0.1:8766)'}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      localEngines?.voice.online ? 'bg-emerald-400' : 'bg-slate-600'
                    }`}
                  />
                  <span className={localEngines?.voice.online ? 'text-slate-200' : ''}>Voice</span>
                </span>
                <span
                  className="inline-flex items-center gap-1.5"
                  title={localEngines?.ollama.note || 'Ollama Qwen 2.5 / Coder 14B (127.0.0.1:11434)'}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      localEngines?.ollama.online ? 'bg-emerald-400' : 'bg-slate-600'
                    }`}
                  />
                  <span className={localEngines?.ollama.online ? 'text-slate-200' : ''}>Ollama</span>
                </span>
                <span
                  className="inline-flex items-center gap-1.5"
                  title={localEngines?.comfyui.note || 'ComfyUI · Juggernaut XL / Wan (127.0.0.1:8188)'}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      localEngines?.comfyui.online ? 'bg-emerald-400' : 'bg-slate-600'
                    }`}
                  />
                  <span className={localEngines?.comfyui.online ? 'text-slate-200' : ''}>ComfyUI</span>
                </span>
              </>
            ) : null}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isElectron ? (
            <button
              type="button"
              disabled={restartingEngines}
              onClick={() => void handleRestartOfflineEngines()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/70 bg-slate-900/60 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:border-slate-500 hover:text-slate-100 disabled:opacity-50 transition-colors cursor-pointer"
              title="Retry starting offline local AI engines"
            >
              <RefreshCw className={`h-3 w-3 ${restartingEngines ? 'animate-spin' : ''}`} />
              Auto-Start
            </button>
          ) : null}
          {onOpenAvatarFullscreen ? (
            <button
              type="button"
              onClick={onOpenAvatarFullscreen}
              aria-label="Open studio avatar fullscreen"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/70 bg-slate-900/60 px-2.5 py-1.5 text-[11px] font-medium text-slate-300 hover:border-violet-400/50 hover:text-violet-100 transition-colors cursor-pointer"
            >
              <MikiAvatar small/>
              Avatar
            </button>
          ) : null}
        </div>
      </header>

      {/* Main Split NLE Workspace: Cinema Monitor + Right 4-Tab Pro Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_390px] gap-4 items-stretch">
        {/* LEFT: Cinema Reference Monitor + Unified Command & Render Bar */}
        <section className="miki-panel rounded-2xl p-3.5 sm:p-4 flex flex-col justify-between gap-3.5 min-w-0">
          {/* Dark Reference Monitor Stage */}
          <div className="flex-1 flex flex-col justify-center rounded-xl border border-slate-800/80 bg-[#02060F] px-3 py-4 sm:px-5 sm:py-5 min-h-[280px] sm:min-h-[380px]">
            <div className={playerWrapperClass}>
              <div
                className="relative w-full overflow-hidden rounded-lg border border-white/10 bg-black shadow-[0_24px_64px_-20px_rgba(0,0,0,0.95)]"
                style={{ aspectRatio: `${dims.width} / ${dims.height}` }}
              >
                <Player
                  key={`${customTsxActive ? `custom-${customTsxVersion}` : 'default'}-${spec.resolution}-${spec.aspect}-${spec.theme}-${durationInFrames}-${spec.title}-${spec.scenes?.length || 0}-${Boolean(spec.voiceoverUrl)}-${Boolean(spec.musicUrl)}`}
                  component={
                    customTsxActive && compiledCustomComp
                      ? compiledCustomComp
                      : MikiVideoComposition
                  }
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
                    __mikiResetKey: customTsxVersion,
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

            {/* Quiet unboxed monitor telemetry line */}
            <div className="mt-3.5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-1 text-[11px] font-mono text-slate-500">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                <span className="text-slate-300 tabular-nums">
                  {dims.width}×{dims.height}
                </span>
                <span>·</span>
                <span className="tabular-nums">{spec.fps} fps</span>
                <span>·</span>
                <span className="tabular-nums">{formatDurationLabel(spec.durationSec)}</span>
                <span>·</span>
                <span className="uppercase">{spec.outputFormat || 'mp4'}</span>
                <span>·</span>
                <span className="capitalize">{spec.theme}</span>
                {customTsxActive ? (
                  <>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => setCustomTsxActive(false)}
                      className="text-violet-300 hover:text-violet-200 underline underline-offset-2 cursor-pointer"
                      title="Click to switch back to default storyboard composition"
                    >
                      Custom TSX ({customTsxExportName || 'Live'})
                    </button>
                  </>
                ) : null}
              </div>
              <span className="truncate max-w-[260px] text-slate-500" title={safeExportName}>
                {safeExportName}
              </span>
            </div>
          </div>

          {/* Unified Prompt / AI Generate / Render Action Deck */}
          <div className="space-y-2.5">
            <div className="miki-motion" role="group" aria-label="Motion mode">
              {(['slides','action','dialogue'] as const).map((mode,i)=>
                <button type="button" key={mode} disabled={isBusy} aria-pressed={(spec.motionMode || 'slides')===mode}
                  onClick={()=>onChangeSpec({motionMode:mode,...(mode==='dialogue'?{muteAudio:false}:{}),
                    ...(mode!=='slides' && spec.visualStyle==='motion-graphics'?{visualStyle:'realistic'}:{})})}>
                  {['Photo motion','AI acting','Lip Sync'][i]}
                </button>)}
              <span>{spec.motionMode==='dialogue' && spec.recordedSpeech?'Local Wan S2V · original recording':spec.motionMode==='dialogue' && spec.voiceEngine==='local-cloned'?'Local Wan S2V · voice consent required':
                spec.motionMode && spec.motionMode!=='slides'?'Gemini Omni 720p · billed per shot · Wan fallback on PC':'Still images with camera motion'}</span>
              {isElectron && spec.motionMode && spec.motionMode!=='slides' &&
                <span>{!localEngines?.comfyui.online?'ComfyUI offline':
                  localEngines.comfyui.wan?.[spec.motionMode]?'Local models detected':'Waiting for Wan models'}</span>}
            </div>
            {pcDestination && <label className="flex items-center gap-2 text-xs text-slate-200">
              <input type="checkbox" checked={pcDestination.enabled} disabled={isBusy}
                onChange={event=>pcDestination.onChange(event.currentTarget.checked)}/>
              <span>Create &amp; save on {pcDestination.label} · Approve on PC before starting. Local AI takes over if Gemini fails.</span>
            </label>}
            {isElectron && <p className="text-xs text-slate-400">Gemini first · Automatic local fallback with Ollama, offline speech, ComfyUI and Wan</p>}
            <form onSubmit={handleSubmitCommand} className="flex flex-col sm:flex-row gap-2">
              <input
                ref={cmdInputRef}
                type="text"
                value={commandInput}
                onChange={(e) => setCommandInput(e.target.value)}
                placeholder='Topic or command: "Future of AI 2 min 4k portrait" or "Coxs Bazar travel video"'
                className="flex-1 min-w-0 rounded-xl border border-slate-700/70 bg-[#040A16] px-3.5 py-2.5 text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/60 focus:outline-none transition-colors"
              />
              <button
                type="submit"
                className="inline-flex items-center justify-center rounded-xl border border-slate-700/70 bg-slate-900/75 px-3.5 py-2.5 text-xs font-medium text-slate-200 hover:border-sky-400/50 hover:text-white transition-colors shrink-0 cursor-pointer"
              >
                Apply
              </button>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => { onGenerate(commandInput.trim()); setCommandInput(''); }}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-violet-400/40 bg-violet-500/20 px-4 py-2.5 text-xs font-semibold text-violet-100 hover:bg-violet-500/30 disabled:opacity-50 transition-colors shrink-0 cursor-pointer"
              >
                <Sparkles className={`h-3.5 w-3.5 ${isBusy ? 'animate-pulse' : ''}`} />
                {isBusy ? 'Generating...' : pcDestination?.enabled ? 'Send to PC' : 'Generate & Save'}
              </button>
            </form>

            {lastPreviewHint ? (
              <div className="px-1 text-[11px] font-mono text-emerald-300/90 truncate">
                {lastPreviewHint}
              </div>
            ) : null}

            {question && <p role="status" className="text-sm text-sky-200">{question}</p>}
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <select aria-label="File format" className="rounded-lg bg-slate-900 p-2"
                value={spec.outputFormat || 'mp4'}
                onChange={e => onChangeSpec({outputFormat: e.target.value as 'webm' | 'mp4'})}>
                <option value="mp4">MP4</option><option value="webm">WebM</option>
              </select>
              {isElectron ? <>
                <button type="button" disabled={isBusy} onClick={onChooseFolder} className="rounded-lg border border-sky-400/40 p-2">Choose save folder</button>
                <span className="break-all text-slate-400">{engineStatus?.downloadsDir}</span>
              </> : <span>{Capacitor.getPlatform()==='android'?'Android Downloads · MIKI':'Uses browser download settings'}</span>}
            </div>
            {genStatusText ? (
              <div className="rounded-lg border border-violet-400/20 bg-violet-500/8 px-3 py-1.5 text-[11px] font-mono text-violet-200">
                {genStatusText}
              </div>
            ) : null}

            {/* Active Render Progress Bar */}
            {activeJob && activeJob.status !== 'idle' ? (
              <div className="rounded-xl border border-slate-700/60 bg-[#040A16]/90 px-3.5 py-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-2 font-medium text-slate-100 truncate">
                    {activeJob.status === 'completed' ? (
                      <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                    ) : null}
                    <span className="truncate">{activeJob.stage}</span>
                  </span>
                  <span className="font-mono text-[11px] tabular-nums text-sky-300 shrink-0">
                    {activeJob.progress}%
                  </span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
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
                  <span className="font-mono text-[10.5px] text-slate-500">
                    {activeJob.engine} · {activeJob.resolution.toUpperCase()} {activeJob.aspect}
                  </span>
                  <div className="flex items-center gap-2">
                    {isBusy ? (
                      <button
                        type="button"
                        onClick={onCancelRender}
                        className="inline-flex items-center gap-1 rounded-lg border border-rose-400/35 bg-rose-500/12 px-2.5 py-1 text-[11px] font-medium text-rose-200 hover:bg-rose-500/20 cursor-pointer"
                      >
                        <Square className="h-3 w-3" />
                        Cancel
                      </button>
                    ) : null}
                    {activeJob.status === 'completed' && activeJob.outputPath && isElectron ? (
                      <button
                        type="button"
                        onClick={() => onRevealOutput(activeJob.outputPath!)}
                        className="inline-flex items-center gap-1 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-medium text-emerald-100 hover:bg-emerald-500/25 cursor-pointer"
                      >
                        <FolderOpen className="h-3 w-3" />
                        Show in folder
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : null}

            {/* Primary Export Action Row */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isBusy}
                onClick={() => onStartRender('auto')}
                className="flex-1 min-w-[200px] inline-flex items-center justify-center gap-2 rounded-xl bg-sky-500 hover:bg-sky-400 text-slate-950 px-4 py-2.5 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
              >
                <Download className="h-4 w-4" />
                {isBusy
                  ? `Rendering ${activeJob?.progress ?? 0}%...`
                  : spec.outputFormat !== 'webm'
                    ? `Render & Download ${spec.resolution.toUpperCase()} MP4`
                    : `Download ${spec.resolution.toUpperCase()} WebM`}
              </button>

              {isElectron && spec.sourcePath && ffmpegReady ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onStartRender('ffmpeg')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-400/40 bg-emerald-500/12 px-3.5 py-2.5 text-xs font-medium text-emerald-100 hover:bg-emerald-500/22 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  FFmpeg Clip
                </button>
              ) : null}

              {isElectron && remotionNativeReady ? (
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => onStartRender('remotion')}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700/80 bg-slate-900/70 px-3.5 py-2.5 text-xs font-medium text-slate-200 hover:border-violet-400/45 hover:text-violet-100 disabled:opacity-50 transition-colors cursor-pointer"
                >
                  Remotion MP4
                </button>
              ) : null}
            </div>
          </div>
        </section>

        {/* RIGHT: 4-Tab Pro Studio Inspector */}
        <aside className="miki-panel rounded-2xl flex flex-col min-w-0 overflow-hidden">
          {/* Underline Tab Bar */}
          <nav className="grid grid-cols-4 border-b border-slate-800/80 px-2 pt-1.5">
            {(
              [
                { id: 'ai', label: 'AI Studio', icon: Wand2 },
                { id: 'export', label: 'Export', icon: Settings2 },
                { id: 'scenes', label: 'Scenes', icon: Layers },
                { id: 'code', label: 'Code', icon: Code2 },
              ] as const
            ).map(({ id, label, icon: Icon }) => {
              const active = inspectorTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setInspectorTab(id)}
                  className={`relative flex items-center justify-center gap-1.5 px-2 py-2.5 text-[11px] font-medium transition-colors cursor-pointer ${
                    active ? 'text-sky-200' : 'text-slate-500 hover:text-slate-300'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{label}</span>
                  {id === 'code' && justUpdatedCode ? (
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  ) : null}
                  {active ? (
                    <span className="absolute inset-x-2 bottom-0 h-[2px] rounded-full bg-sky-400" />
                  ) : null}
                </button>
              );
            })}
          </nav>

          {/* Scrollable Inspector Content */}
          <div className="flex-1 overflow-y-auto p-4 space-y-5 max-h-[540px] xl:max-h-none">
            {inspectorTab === 'ai' ? (
              <>
                <label className="block space-y-2 text-xs">
                  <span className="font-semibold">{spec.motionMode==='dialogue'?'Spoken lines':'Narration'} · {spec.narrationOverride?.trim().length || 'Auto'}</span>
                  <textarea rows={4} value={spec.narrationOverride || ''} placeholder="Leave blank for AI writing, or paste your full script here."
                    className="block w-full rounded-xl border border-slate-700 bg-slate-950 p-3 leading-5 text-slate-100"
                    onChange={e=>onChangeSpec({narrationOverride:e.target.value})}/>
                  <span className="block text-slate-400">Long scripts are split automatically. Choose enough time for every line.</span>
                </label>
                {isElectron && spec.motionMode==='dialogue' && <div className="space-y-2 rounded-xl border border-slate-700 p-3 text-xs">
                  <strong>Use a recorded performance</strong>
                  <p className="leading-5 text-slate-300">Choose your own spoken WAV or MP3. Wan uses it locally instead of generating a voice. Paste a matching transcript above for captions.</p>
                  {spec.recordedSpeech ? <>
                    <div className="break-all">{spec.recordedSpeech.name} · {spec.recordedSpeech.seconds}s</div>
                    <button type="button" disabled={isBusy} className="text-sky-300" onClick={()=>onChangeSpec({recordedSpeech:undefined})}>Remove recording</button>
                  </> : <input className="w-full cursor-pointer" aria-label="Upload spoken dialogue" type="file" accept=".mp3,.wav"
                    disabled={isBusy} onChange={e=>{void chooseSpeech(e.target.files?.[0]); e.target.value='';}}/>}
                </div>}
                {/* Owner Voice Cloning */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <Mic className="h-3.5 w-3.5 text-sky-400" />
                      Owner Voice Cloning
                    </span>
                    <span
                      className={`text-[10.5px] font-mono ${
                        localEngines?.voice.hasOwnerVoice ? 'text-emerald-300' : 'text-amber-300/90'
                      }`}
                    >
                      {localEngines?.voice.hasOwnerVoice ? 'Sample Ready' : 'No Sample'}
                    </span>
                  </div>

                  <select
                    disabled={spec.motionMode==='dialogue' && !!spec.recordedSpeech}
                    value={spec.voiceEngine ?? 'cloud-tts'}
                    onChange={(e) =>
                      onChangeSpec({ voiceEngine: e.target.value as VoiceEnginePreference })
                    }
                    className="w-full rounded-lg border border-slate-700/70 bg-[#040A16] px-3 py-2 text-xs text-slate-100 focus:border-sky-400/60 focus:outline-none"
                  >
                    <option value="local-cloned">My voice · approval required</option>
                    <option value="cloud-tts">{spec.motionMode==='dialogue'?(spec.recordedSpeech?'Use recorded speech':'Gemini native dialogue'):'Gemini voiceover'}</option>
                  </select>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => void handleToggleRecordVoiceSample()}
                      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border px-3 py-2 text-[11px] font-medium transition-colors cursor-pointer ${
                        recordingSample
                          ? 'border-rose-400/60 bg-rose-500/20 text-rose-100'
                          : 'border-slate-700/70 bg-slate-900/70 text-slate-200 hover:border-sky-400/50'
                      }`}
                    >
                      <Mic className={`h-3.5 w-3.5 ${recordingSample ? 'animate-pulse' : ''}`} />
                      {recordingSample ? 'Stop (10s)' : 'Record 10s'}
                    </button>
                    <button
                      type="button"
                      onClick={() => fileUploadRef.current?.click()}
                      className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-700/70 bg-slate-900/70 px-3 py-2 text-[11px] font-medium text-slate-200 hover:border-sky-400/50 transition-colors cursor-pointer"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      Upload WAV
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
                    <p className="text-[11px] font-mono text-sky-300">{sampleStatusNote}</p>
                  ) : null}
                </div>

                <div className="border-t border-slate-800/80" />

                {/* Visual Style & Language */}
                <div className="space-y-2.5">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <ImageIcon className="h-3.5 w-3.5 text-violet-400" />
                    Visual Style
                  </span>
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
                        className={`rounded-lg border px-2 py-2 text-[11px] font-medium transition-colors cursor-pointer ${
                          (spec.visualStyle ?? 'pixar-3d') === val
                            ? 'border-violet-400/60 bg-violet-500/20 text-violet-100'
                            : 'border-slate-800 bg-[#040A16] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-1">
                    <select
                      value={spec.language ?? 'bn'}
                      onChange={(e) =>
                        onChangeSpec({ language: e.target.value as VideoLanguageKey })
                      }
                      className="flex-1 rounded-lg border border-slate-700/70 bg-[#040A16] px-3 py-2 text-xs text-slate-100 focus:border-sky-400/60 focus:outline-none"
                    >
                      <option value="bn">Bangla (বাংলা)</option>
                      <option value="en">English</option>
                    </select>
                    <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer shrink-0">
                      <input
                        type="checkbox"
                        checked={spec.enableCaptions !== false}
                        onChange={(e) => onChangeSpec({ enableCaptions: e.target.checked })}
                        className="accent-sky-400 h-3.5 w-3.5"
                      />
                      Captions
                    </label>
                  </div>
                </div>

                <div className="border-t border-slate-800/80" />

                {/* Background Music Mix */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      <Music className="h-3.5 w-3.5 text-emerald-400" />
                      Background Music
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-emerald-300">
                      {Math.round((spec.musicVolume ?? DEFAULT_MUSIC_VOLUME) * 100)}%
                    </span>
                  </div>
                  <label className="block text-xs text-slate-300">
                    Choose your own audio files · 40 MB total
                    <input type="file" multiple accept="audio/*" onChange={importMusic} className="mt-2 block w-full text-xs" />
                  </label>
                  <select aria-label="Background music" className="w-full rounded-lg bg-slate-900 p-2 text-xs"
                    value={spec.musicMode === 'selected' ? String(spec.musicLibrary?.findIndex(t => t.url === spec.musicUrl) ?? -1) : spec.musicMode || 'auto'}
                    onChange={e => {
                      const mode = e.target.value;
                      const track = spec.musicLibrary?.[Number(mode)];
                      onChangeSpec({musicMode: track ? 'selected' : mode === 'off' ? 'off' : 'auto',
                        musicUrl: mode === 'off' ? null : track?.url || spec.musicLibrary?.[0]?.url || null});
                    }}>
                    <option value="auto">Auto · match local track name to topic</option>
                    <option value="off">No music</option>
                    {spec.musicLibrary?.map((track, i) => <option key={i} value={i}>{track.name}</option>)}
                  </select>
                  <input
                    type="range"
                    min={0}
                    max={0.6}
                    step={0.01}
                    value={spec.musicVolume ?? DEFAULT_MUSIC_VOLUME}
                    onChange={(e) => onChangeSpec({ musicVolume: Number(e.target.value) })}
                    className="w-full accent-emerald-400"
                  />
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono text-slate-500">
                    <span className={spec.voiceoverUrl ? 'text-emerald-300/90' : ''}>
                      {spec.voiceoverUrl ? 'Voice ready' : 'Voice: standby'}
                    </span>
                    <span>·</span>
                    <span className={spec.musicUrl ? 'text-emerald-300/90' : ''}>
                      {spec.musicUrl ? 'Music ready' : 'No track selected'}
                    </span>
                  </div>
                </div>
              </>
            ) : null}

            {inspectorTab === 'export' ? (
              <>
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Resolution
                    </span>
                    <span className="text-[10.5px] font-mono text-slate-500">
                      {RESOLUTION_LABELS[spec.resolution]}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {RESOLUTIONS.map((res) => (
                      <button
                        key={res}
                        type="button"
                        onClick={() => onChangeSpec({ resolution: res })}
                        className={`rounded-lg border px-2 py-2 font-mono text-[11px] font-semibold transition-colors cursor-pointer ${
                          spec.resolution === res
                            ? 'border-sky-400/70 bg-sky-500/20 text-sky-100'
                            : 'border-slate-800 bg-[#040A16] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {res.toUpperCase()}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Aspect Ratio
                    </span>
                    <span className="text-[10.5px] font-mono text-slate-500">
                      {ASPECT_LABELS[spec.aspect]}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    {ASPECTS.map((asp) => (
                      <button
                        key={asp}
                        type="button"
                        onClick={() => onChangeSpec({ aspect: asp })}
                        className={`rounded-lg border px-2 py-2 text-[11px] font-medium transition-colors cursor-pointer ${
                          spec.aspect === asp
                            ? 'border-sky-400/70 bg-sky-500/20 text-sky-100'
                            : 'border-slate-800 bg-[#040A16] text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {asp === 'landscape' ? '16:9' : asp === 'portrait' ? '9:16' : '1:1'}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Color Theme
                  </span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {THEMES.map((t) => {
                      const pal = THEME_PALETTES[t];
                      const active = spec.theme === t;
                      return (
                        <button
                          key={t}
                          type="button"
                          onClick={() => onChangeSpec({ theme: t })}
                          className={`flex flex-col items-center gap-1.5 rounded-lg border p-2 text-[10.5px] capitalize transition-colors cursor-pointer ${
                            active
                              ? 'border-sky-400/70 bg-slate-900/90 text-slate-100'
                              : 'border-slate-800 bg-[#040A16] text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          <span
                            className="h-3.5 w-full rounded-sm"
                            style={{
                              background: `linear-gradient(90deg, ${pal.primary}, ${pal.secondary})`,
                            }}
                          />
                          {t}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      Duration
                    </span>
                    <span className="text-[10.5px] font-mono text-sky-300">
                      Up to {formatDurationLabel(MAX_VIDEO_DURATION_SEC)}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5">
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
                          durationSec: Math.min(
                            MAX_VIDEO_DURATION_SEC,
                            Math.max(4, Math.round(Number(e.target.value) || 12)),
                          ),
                        })
                      }
                      className="w-16 rounded-lg border border-slate-700/70 bg-[#040A16] px-2 py-1.5 text-xs font-mono text-sky-200 text-center focus:border-sky-400/60 focus:outline-none"
                    />
                    <span className="text-[11px] font-mono text-slate-500">s</span>
                  </div>
                </div>

                <div className="border-t border-slate-800/80" />

                {/* FFmpeg Source Clip Controls */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                      FFmpeg Clip Edit
                    </span>
                    {isElectron ? (
                      <button
                        type="button"
                        onClick={onPickSourceVideo}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-700/70 bg-slate-900/70 px-2.5 py-1 text-[11px] text-sky-200 hover:border-sky-400/50 cursor-pointer"
                      >
                        <Upload className="h-3 w-3" />
                        Pick Video
                      </button>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1 text-[10.5px] font-mono text-slate-500">
                      <span>Trim Start (s)</span>
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        value={spec.trimStartSec}
                        onChange={(e) =>
                          onChangeSpec({ trimStartSec: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="w-full rounded-lg border border-slate-700/70 bg-[#040A16] px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:border-sky-400/60 focus:outline-none"
                      />
                    </label>
                    <label className="space-y-1 text-[10.5px] font-mono text-slate-500">
                      <span>Trim End (s)</span>
                      <input
                        type="number"
                        min={0}
                        step={0.5}
                        value={spec.trimEndSec ?? ''}
                        onChange={(e) =>
                          onChangeSpec({
                            trimEndSec:
                              e.target.value === ''
                                ? null
                                : Math.max(0.5, Number(e.target.value) || 0),
                          })
                        }
                        placeholder="Auto"
                        className="w-full rounded-lg border border-slate-700/70 bg-[#040A16] px-2.5 py-1.5 text-xs font-mono text-slate-100 placeholder:text-slate-600 focus:border-sky-400/60 focus:outline-none"
                      />
                    </label>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={spec.speed}
                      onChange={(e) => onChangeSpec({ speed: Number(e.target.value) })}
                      className="rounded-lg border border-slate-700/70 bg-[#040A16] px-2.5 py-1.5 text-xs font-mono text-slate-100 focus:border-sky-400/60 focus:outline-none"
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
                      className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-[11px] font-medium transition-colors cursor-pointer ${
                        spec.muteAudio
                          ? 'border-amber-400/45 bg-amber-500/12 text-amber-200'
                          : 'border-slate-700/70 bg-slate-900/70 text-slate-300'
                      }`}
                    >
                      {spec.muteAudio ? (
                        <VolumeX className="h-3.5 w-3.5" />
                      ) : (
                        <Volume2 className="h-3.5 w-3.5" />
                      )}
                      {spec.muteAudio ? 'Audio Muted' : 'Audio On'}
                    </button>
                  </div>
                  {spec.sourceName ? (
                    <p className="text-[11px] font-mono text-emerald-300/90 truncate">
                      Source: {spec.sourceName}
                    </p>
                  ) : null}
                </div>
              </>
            ) : null}

            {inspectorTab === 'scenes' ? (
              <>
                {/* Global Title / Subtitle / Badge */}
                <div className="space-y-2.5">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Project Info
                  </span>
                  <input
                    type="text"
                    maxLength={80}
                    value={spec.title}
                    onChange={(e) => onChangeSpec({ title: e.target.value, topic: e.target.value })}
                    placeholder="Video title / topic"
                    className="w-full rounded-lg border border-slate-700/70 bg-[#040A16] px-3 py-2 text-xs text-slate-100 focus:border-sky-400/60 focus:outline-none"
                  />
                  <input
                    type="text"
                    maxLength={140}
                    value={spec.subtitle}
                    onChange={(e) => onChangeSpec({ subtitle: e.target.value })}
                    placeholder="Subtitle"
                    className="w-full rounded-lg border border-slate-700/70 bg-[#040A16] px-3 py-2 text-xs text-slate-100 focus:border-sky-400/60 focus:outline-none"
                  />
                  <input
                    type="text"
                    maxLength={32}
                    value={spec.badgeText}
                    onChange={(e) => onChangeSpec({ badgeText: e.target.value })}
                    placeholder="Badge text"
                    className="w-full rounded-lg border border-slate-700/70 bg-[#040A16] px-3 py-1.5 text-xs font-mono text-sky-200 focus:border-sky-400/60 focus:outline-none"
                  />
                </div>

                <div className="border-t border-slate-800/80" />

                {/* Selected Scene Inspector */}
                {selectedScene ? (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wider text-sky-300">
                        Scene {String(safeSceneIdx + 1).padStart(2, '0')} / {activeScenes.length}
                      </span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={safeSceneIdx === 0}
                          onClick={() => setSelectedSceneIdx((i) => Math.max(0, i - 1))}
                          className="rounded-md border border-slate-700/70 bg-slate-900/70 p-1 text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
                          aria-label="Previous scene"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={safeSceneIdx >= activeScenes.length - 1}
                          onClick={() =>
                            setSelectedSceneIdx((i) => Math.min(activeScenes.length - 1, i + 1))
                          }
                          className="rounded-md border border-slate-700/70 bg-slate-900/70 p-1 text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
                          aria-label="Next scene"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {selectedScene.imageUrl ? (
                      <div className="overflow-hidden rounded-lg border border-slate-800 bg-black aspect-video">
                        <img
                          src={selectedScene.imageUrl}
                          alt={selectedScene.headline}
                          className="h-full w-full object-cover"
                        />
                      </div>
                    ) : null}

                    <div className="grid grid-cols-2 gap-2">
                      <label className="space-y-1 text-[10.5px] font-mono text-slate-500">
                        <span>Label</span>
                        <input
                          type="text"
                          value={selectedScene.label}
                          onChange={(e) => updateSceneAt(safeSceneIdx, { label: e.target.value })}
                          className="w-full rounded-lg border border-slate-700/70 bg-[#040A16] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400/60 focus:outline-none"
                        />
                      </label>
                      <label className="space-y-1 text-[10.5px] font-mono text-slate-500">
                        <span>Layout</span>
                        <select
                          value={selectedScene.visualKind}
                          onChange={(e) =>
                            updateSceneAt(safeSceneIdx, {
                              visualKind: e.target.value as VideoSceneVisualKind,
                            })
                          }
                          className="w-full rounded-lg border border-slate-700/70 bg-[#040A16] px-2.5 py-1.5 text-xs text-slate-100 capitalize focus:border-sky-400/60 focus:outline-none"
                        >
                          {VISUAL_KINDS.map((kind) => (
                            <option key={kind} value={kind}>
                              {kind}
                            </option>
                          ))}
                        </select>
                      </label>
                    </div>

                    <label className="block space-y-1 text-[10.5px] font-mono text-slate-500">
                      <span>Headline</span>
                      <input
                        type="text"
                        value={selectedScene.headline}
                        onChange={(e) => updateSceneAt(safeSceneIdx, { headline: e.target.value })}
                        className="w-full rounded-lg border border-slate-700/70 bg-[#040A16] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400/60 focus:outline-none"
                      />
                    </label>

                    <label className="block space-y-1 text-[10.5px] font-mono text-slate-500">
                      <span>Body</span>
                      <textarea
                        rows={2}
                        value={selectedScene.body}
                        onChange={(e) => updateSceneAt(safeSceneIdx, { body: e.target.value })}
                        className="w-full resize-none rounded-lg border border-slate-700/70 bg-[#040A16] px-2.5 py-1.5 text-xs text-slate-100 focus:border-sky-400/60 focus:outline-none"
                      />
                    </label>

                    <label className="block space-y-1 text-[10.5px] font-mono text-slate-500">
                      <span>Caption</span>
                      <input
                        type="text"
                        value={selectedScene.caption ?? ''}
                        onChange={(e) => updateSceneAt(safeSceneIdx, { caption: e.target.value })}
                        placeholder="Optional subtitle caption"
                        className="w-full rounded-lg border border-slate-700/70 bg-[#040A16] px-2.5 py-1.5 text-xs text-slate-100 placeholder:text-slate-600 focus:border-sky-400/60 focus:outline-none"
                      />
                    </label>
                  </div>
                ) : null}
              </>
            ) : null}

            {inspectorTab === 'code' ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="inline-flex rounded-lg border border-slate-800 bg-[#040A16] p-0.5 text-[10.5px] font-mono">
                    <button
                      type="button"
                      onClick={() => setCodeTab('tsx')}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 cursor-pointer ${
                        codeTab === 'tsx' ? 'bg-sky-500/20 text-sky-100' : 'text-slate-500'
                      }`}
                    >
                      TSX
                    </button>
                    <button
                      type="button"
                      onClick={() => setCodeTab('custom')}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 cursor-pointer ${
                        codeTab === 'custom' ? 'bg-violet-500/25 text-violet-100' : 'text-slate-500'
                      }`}
                    >
                      Custom TSX
                    </button>
                    <button
                      type="button"
                      onClick={() => setCodeTab('json')}
                      className={`inline-flex items-center gap-1 rounded-md px-2 py-1 cursor-pointer ${
                        codeTab === 'json' ? 'bg-emerald-500/20 text-emerald-100' : 'text-slate-500'
                      }`}
                    >
                      <FileJson2 className="h-3 w-3" />
                      JSON
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCodeModalOpen(true)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-700/70 bg-slate-900/70 px-2 py-1 text-[10.5px] text-slate-300 hover:text-white cursor-pointer"
                    title="Open large code editor"
                  >
                    <Maximize2 className="h-3 w-3" />
                  </button>
                </div>

                {codeTab === 'tsx' ? (
                  <pre className="min-h-[220px] max-h-[280px] overflow-auto rounded-xl border border-slate-800 bg-[#02060F] p-3 font-mono text-[10.5px] leading-relaxed text-sky-100/90">
                    <code>{liveCode}</code>
                  </pre>
                ) : codeTab === 'custom' ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {CUSTOM_TSX_TEMPLATES.map((tpl) => (
                        <button
                          key={tpl.id}
                          type="button"
                          onClick={() => {
                            setCustomTsxDraft(tpl.code);
                            handleRunCustomTsx(tpl.code);
                          }}
                          className="rounded-md border border-slate-800 bg-slate-900/70 px-2 py-1 text-[10px] font-mono text-slate-300 hover:border-violet-400/50 hover:text-violet-100 cursor-pointer"
                          title={tpl.description}
                        >
                          {tpl.label}
                        </button>
                      ))}
                    </div>

                    <textarea
                      value={customTsxDraft}
                      onChange={(e) => setCustomTsxDraft(e.target.value)}
                      spellCheck={false}
                      placeholder="Paste custom Remotion TSX component (export default function MyScene() { ... })"
                      className="min-h-[210px] max-h-[280px] w-full resize-y rounded-xl border border-violet-500/25 bg-[#02060F] p-3 font-mono text-[10.5px] leading-relaxed text-violet-100 focus:border-violet-400/60 focus:outline-none"
                    />

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleRunCustomTsx()}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-lg bg-violet-500 hover:bg-violet-400 text-slate-950 px-3 py-1.5 text-[11px] font-semibold cursor-pointer transition-colors"
                      >
                        <Play className="h-3 w-3" />
                        Run Live
                      </button>
                      {customTsxActive ? (
                        <button
                          type="button"
                          onClick={() => setCustomTsxActive(false)}
                          className="rounded-lg border border-slate-700/70 bg-slate-900/70 px-2.5 py-1.5 text-[11px] text-slate-300 hover:text-white cursor-pointer"
                        >
                          Use Default
                        </button>
                      ) : null}
                    </div>

                    {customTsxError ? (
                      <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1.5 text-[10.5px] font-mono text-rose-200 break-words">
                        {customTsxError}
                      </p>
                    ) : customTsxActive ? (
                      <p className="text-[10.5px] font-mono text-emerald-300/90">
                        Running &lt;{customTsxExportName || 'CustomScene'} /&gt; in Live Preview. (MP4 CLI export uses default scenes JSON.)
                      </p>
                    ) : (
                      <p className="text-[10.5px] font-mono text-slate-500">
                        Safe sandbox: React + Remotion hooks ready. Click Run Live to preview.
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <textarea
                      value={jsonDraft}
                      onChange={(e) => handleJsonChange(e.target.value)}
                      spellCheck={false}
                      className="min-h-[220px] max-h-[280px] w-full resize-none rounded-xl border border-slate-800 bg-[#02060F] p-3 font-mono text-[10.5px] leading-relaxed text-emerald-100 focus:border-sky-400/55 focus:outline-none"
                    />
                    {jsonError ? (
                      <p className="text-[10.5px] font-mono text-amber-300">{jsonError}</p>
                    ) : (
                      <p className="text-[10.5px] font-mono text-emerald-300/80">
                        Live synced — edits apply to preview, timeline &amp; MP4 export.
                      </p>
                    )}
                  </div>
                )}

                <div className="rounded-xl border border-slate-800/80 bg-[#040A16] p-3 space-y-1.5 max-h-[160px] overflow-y-auto">
                  <div className="flex items-center justify-between text-[10px] font-mono uppercase tracking-wider text-slate-500">
                    <span>Activity Log</span>
                    <span>{activityLog.length}</span>
                  </div>
                  {activityLog.length === 0 ? (
                    <p className="text-[11px] text-slate-500">
                      Generate a video or apply a command to see live progress here.
                    </p>
                  ) : (
                    activityLog.slice(0, 8).map((item) => (
                      <div key={item.id} className="flex items-start gap-2 text-[10.5px]">
                        <span className="font-mono text-slate-600 shrink-0">{item.time}</span>
                        <span
                          className={
                            item.kind === 'done'
                              ? 'text-emerald-300'
                              : item.kind === 'render'
                                ? 'text-sky-300'
                                : item.kind === 'code'
                                  ? 'text-violet-300'
                                  : 'text-slate-300'
                          }
                        >
                          {item.text}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : null}
          </div>
        </aside>
      </div>

      {/* Bottom Visual Storyboard Timeline Strip */}
      <section className="miki-panel rounded-2xl p-3.5 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
          <div className="flex items-center gap-3 text-[11px]">
            <span className="inline-flex items-center gap-1.5 font-semibold uppercase tracking-wider text-slate-300">
              <Layers className="h-3.5 w-3.5 text-sky-400" />
              Storyboard Timeline
            </span>
            <span className="font-mono text-slate-500">
              {activeScenes.length} scenes · {formatDurationLabel(spec.durationSec)}
            </span>
          </div>
          <div className="flex items-center gap-3 text-[10.5px] font-mono text-slate-500">
            <span className={spec.voiceoverUrl ? 'text-emerald-300/90' : ''}>
              {spec.voiceoverUrl ? '● Voice Track' : '○ No Voice'}
            </span>
            <span className={spec.musicUrl ? 'text-emerald-300/90' : ''}>
              {spec.musicUrl
                ? `● Music ${Math.round((spec.musicVolume ?? DEFAULT_MUSIC_VOLUME) * 100)}%`
                : '○ Music Standby'}
            </span>
          </div>
        </div>

        <div className="flex gap-2.5 overflow-x-auto pb-1">
          {activeScenes.map((scene, idx) => {
            const active = idx === safeSceneIdx;
            const durSec = sceneDurationsSec[idx] ?? 3;
            const sharePct = Math.max(8, Math.round((durSec / Math.max(1, spec.durationSec)) * 100));
            return (
              <button
                key={scene.id || idx}
                type="button"
                onClick={() => {
                  setSelectedSceneIdx(idx);
                  setInspectorTab('scenes');
                }}
                className={`group relative w-[198px] shrink-0 overflow-hidden rounded-xl border text-left transition-all cursor-pointer ${
                  active
                    ? 'border-sky-400/80 ring-1 ring-sky-400/35 shadow-[0_8px_24px_-12px_rgba(56,189,248,0.5)]'
                    : 'border-slate-800 hover:border-slate-600'
                }`}
              >
                {/* Visual thumbnail canvas */}
                <div
                  className="relative h-[92px] w-full p-2.5 flex flex-col justify-between overflow-hidden"
                  style={
                    scene.imageUrl
                      ? undefined
                      : {
                          background: `linear-gradient(135deg, ${palette.bgStart} 0%, ${palette.bgEnd} 100%)`,
                        }
                  }
                >
                  {scene.imageUrl ? (
                    <>
                      <img
                        src={scene.imageUrl}
                        alt={scene.headline}
                        className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/45 to-slate-950/25" />
                    </>
                  ) : null}

                  <div className="relative flex items-center justify-between text-[10px] font-mono">
                    <span className="font-semibold text-white/95">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <span className="text-slate-300/90 tabular-nums">
                      {durSec.toFixed(1)}s
                    </span>
                  </div>

                  <div className="relative space-y-0.5">
                    <div className="text-[9.5px] font-mono uppercase tracking-wider text-sky-300/90 truncate">
                      {scene.visualKind}
                    </div>
                    <div className="text-[11.5px] font-semibold leading-snug text-white line-clamp-2">
                      {scene.headline}
                    </div>
                  </div>
                </div>

                {/* Proportional timeline duration bar */}
                <div className="h-[3px] w-full bg-slate-900">
                  <div
                    className={`h-full ${active ? 'bg-sky-400' : 'bg-slate-600 group-hover:bg-slate-400'}`}
                    style={{ width: `${Math.min(100, sharePct * 2)}%` }}
                  />
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Expandable Large Custom TSX / Scene JSON Editor Modal */}
      {codeModalOpen ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#02060F]/85 backdrop-blur-sm p-4">
          <div className="w-full max-w-4xl rounded-2xl border border-slate-700/80 bg-[#071020] shadow-[0_32px_96px_-20px_rgba(0,0,0,0.95)] flex flex-col max-h-[88vh] overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 px-4 py-3">
              <div className="flex items-center gap-3">
                <Code2 className="h-4 w-4 text-violet-300" />
                <span className="text-sm font-semibold text-slate-100">
                  {codeTab === 'json' ? 'Full Scene JSON Editor' : 'Custom Remotion TSX Editor'}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {codeTab !== 'json' ? (
                  <button
                    type="button"
                    onClick={() => {
                      handleRunCustomTsx();
                      setCodeModalOpen(false);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-violet-500 hover:bg-violet-400 text-slate-950 px-3 py-1.5 text-xs font-semibold cursor-pointer"
                  >
                    <Play className="h-3.5 w-3.5" />
                    Run &amp; Close
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setCodeModalOpen(false)}
                  className="rounded-lg border border-slate-700/70 bg-slate-900/70 p-1.5 text-slate-400 hover:text-white cursor-pointer"
                  aria-label="Close editor"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex-1 p-4 flex flex-col gap-2 min-h-0">
              {codeTab !== 'json' ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {CUSTOM_TSX_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl.id}
                      type="button"
                      onClick={() => setCustomTsxDraft(tpl.code)}
                      className="rounded-md border border-slate-800 bg-slate-900/70 px-2.5 py-1 text-[11px] font-mono text-slate-300 hover:border-violet-400/50 hover:text-violet-100 cursor-pointer"
                    >
                      Load {tpl.label}
                    </button>
                  ))}
                </div>
              ) : null}
              <textarea
                value={codeTab === 'json' ? jsonDraft : customTsxDraft}
                onChange={(e) =>
                  codeTab === 'json'
                    ? handleJsonChange(e.target.value)
                    : setCustomTsxDraft(e.target.value)
                }
                spellCheck={false}
                className="flex-1 min-h-[380px] w-full resize-none rounded-xl border border-slate-800 bg-[#02060F] p-4 font-mono text-xs leading-relaxed text-slate-100 focus:border-violet-400/60 focus:outline-none"
              />
              {(codeTab === 'json' ? jsonError : customTsxError) ? (
                <p className="text-xs font-mono text-rose-300">
                  {codeTab === 'json' ? jsonError : customTsxError}
                </p>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

