import { shotTimeline, subtitleAt } from '../../services/shotTimeline';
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
  const scenesJson = JSON.stringify(spec.scenes ?? [], (key,value)=>/^(audio|video|image)Url$/.test(key)?undefined:value, 2)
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

  const activeScenes = spec.scenes ?? [];
  if (!activeScenes.length || activeScenes.some(s=>!s.videoUrl && !s.imageUrl)) throw Error('Generate the shots before exporting.');
  const durationMs = spec.durationSec*1000;
  const cuts=shotTimeline(activeScenes,Math.round(spec.durationSec*fps),fps);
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
  const drawFrame=(time:number)=>{
    const frame=Math.min(spec.durationSec*fps-1,Math.max(0,time*fps/1000));
    const i=cuts.findIndex(c=>frame<c.start+c.length);
    const cut=cuts[i];
    const pos=frame-cut.start;
    const blending=pos<cut.fade;
    const {video,previous}=audio.activate(i,blending);
    const paint=(index:number,el:HTMLVideoElement|undefined,alpha:number)=>{
      const source=el || loadedImages.get(activeScenes[index].id);
      if(!source || (el && el.readyState<2)) throw Error('Cannot decode shot '+(index+1));
      const width=el ? el.videoWidth : source.width;
      const height=el ? el.videoHeight : source.height;
      const scale=Math.max(cw/width,ch/height);
      ctx.globalAlpha=alpha;
      ctx.drawImage(source,(cw-width*scale)/2,(ch-height*scale)/2,width*scale,height*scale);
      ctx.globalAlpha=1;
    };
    if(blending) paint(i-1,previous,1);
    paint(i,video,blending ? pos/cut.fade : 1);
    if(spec.enableCaptions===true){
      const line=subtitleAt(activeScenes[i],pos/cut.length);
      ctx.save();
      ctx.font='500 '+(minDim*.045)+'px sans-serif';
      ctx.textAlign='center';
      ctx.fillStyle='#fff';
      ctx.shadowColor='black';
      ctx.shadowBlur=minDim*.008;
      ctx.shadowOffsetY=2;
      ctx.fillText(line,cw/2,ch*.91,cw*.9);
      ctx.restore();
    }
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
    return '';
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
  useEffect(()=>{
    if (spec.scenes?.some(scene=>scene.videoUrl)) setCustomTsxActive(false);
  },[spec.scenes]);

  const isBusy =
    activeJob?.status === 'preparing' || activeJob?.status === 'rendering';

  const activeScenes = useMemo(
    () => spec.scenes ?? [],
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
      if (!code.trim()) {
        setCustomTsxError('Enter TSX or choose a template to preview.');
        return;
      }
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
                    enableCaptions: spec.enableCaptions === true,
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
                <span>{spec.motionMode==='dialogue'?'Lip Sync':'Cinematic story'}</span>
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
              {(['action','dialogue'] as const).map((mode,i)=>
                <button type="button" key={mode} disabled={isBusy} aria-pressed={(spec.motionMode || 'action')===mode}
                  onClick={()=>onChangeSpec({motionMode:mode,...(mode==='dialogue'?{muteAudio:false}:{}),
                    ...(spec.visualStyle==='motion-graphics'?{visualStyle:'realistic'}:{})})}>
                  {['Cinematic story','Lip Sync'][i]}
                </button>)}
              <span>{spec.motionMode==='dialogue' && spec.recordedSpeech?'Local Wan S2V · original recording':spec.motionMode==='dialogue' && spec.voiceEngine==='local-cloned'?'Local Wan S2V · voice consent required':
                spec.motionMode && spec.motionMode!=='slides'?'Gemini Omni 720p · billed per shot · Wan fallback on PC':'Live action'}</span>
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

                      ] as const
                    ).map(([val, label]) => (
                      <button
                        key={val}
                        type="button"
                        onClick={() => onChangeSpec({ visualStyle: val })}
                        className={`rounded-lg border px-2 py-2 text-[11px] font-medium transition-colors cursor-pointer ${
                          (spec.visualStyle ?? 'realistic') === val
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
                        checked={spec.enableCaptions === true}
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
                    <option value="auto">Auto · library match or cinematic piano</option>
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
                    Shot timing
                  </span>
                  <p className="text-xs text-slate-400">Voiceover sets each shot’s length. Story shots dissolve into each other. Lip Sync keeps the spoken performance intact.</p>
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

                    {selectedScene.videoUrl && <video controls playsInline src={selectedScene.videoUrl} className="w-full rounded-lg"/>}
                    <p className="text-sm text-slate-200">{selectedScene.narration}</p>
                    <p className="text-xs text-slate-400">{selectedScene.visualPrompt}</p>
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
                      {scene.clipProvider || 'Shot'}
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

