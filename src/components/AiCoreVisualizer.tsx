import {
  Bot,
  Brain,
  Code2,
  Cpu,
  Film,
  Globe,
  ListChecks,
  Maximize2,
  Mic,
  MicOff,
  Minimize2,
  Search,
  Server,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import type { AgentInfo, VoiceState } from '../types/miki';
import type { VideoRenderJob } from '../services/videoStudio';

interface AiCoreVisualizerProps {
  voiceState: VoiceState;
  primaryModel?: string;
  onActivateVoice: () => void;
  isMutedByVoice?: boolean;
  voiceGender?: 'female' | 'male';
  onSelectVoiceGender?: (gender: 'female' | 'male') => void;
  /** Real Web Audio RMS amplitude (0..1) from MIKI voice playback. */
  outputLevel?: number;
  /** Real agent states displayed in the Fullscreen Agent Network. */
  agents?: AgentInfo[];
  /** Optional active Video Studio render job for live network status. */
  activeVideoJob?: VideoRenderJob | null;
  /** Optional background long-running task labels narrated by MIKI. */
  activeTaskLabels?: string[];
  /** Optional handler to jump to Video Studio from fullscreen dock. */
  onOpenVideoStudio?: () => void;
  /** Render immediately as a fullscreen network overlay (e.g. launched from Video Studio). */
  startFullscreen?: boolean;
  /** Callback invoked when closing a fullscreen overlay launched externally. */
  onExitFullscreen?: () => void;
}

const STATE_META: Record<
  VoiceState,
  { ring: string; secondary: string; coreA: string; coreB: string; aura: string }
> = {
  idle: {
    ring: '#38BDF8',
    secondary: '#8B5CF6',
    coreA: '#38BDF8',
    coreB: '#6366F1',
    aura: 'radial-gradient(circle, rgba(56,189,248,0.20) 0%, rgba(99,102,241,0.12) 48%, rgba(4,9,20,0) 74%)',
  },
  listening: {
    ring: '#38BDF8',
    secondary: '#22D3EE',
    coreA: '#7DD3FC',
    coreB: '#38BDF8',
    aura: 'radial-gradient(circle, rgba(56,189,248,0.30) 0%, rgba(34,211,238,0.15) 48%, rgba(4,9,20,0) 74%)',
  },
  thinking: {
    ring: '#A78BFA',
    secondary: '#38BDF8',
    coreA: '#C4B5FD',
    coreB: '#38BDF8',
    aura: 'radial-gradient(circle, rgba(167,139,250,0.28) 0%, rgba(56,189,248,0.16) 48%, rgba(4,9,20,0) 74%)',
  },
  speaking: {
    ring: '#10B981',
    secondary: '#38BDF8',
    coreA: '#34D399',
    coreB: '#38BDF8',
    aura: 'radial-gradient(circle, rgba(16,185,129,0.30) 0%, rgba(56,189,248,0.18) 48%, rgba(4,9,20,0) 76%)',
  },
};

const NODE_SLOTS = [
  // Left column (3 nodes)
  { x: 145, y: 145, elbowX: 280, elbowY: 145, side: 'left' as const, color: '#38BDF8' },
  { x: 120, y: 320, elbowX: 270, elbowY: 320, side: 'left' as const, color: '#A78BFA' },
  { x: 145, y: 495, elbowX: 280, elbowY: 495, side: 'left' as const, color: '#10B981' },
  // Right column (3 nodes)
  { x: 855, y: 145, elbowX: 720, elbowY: 145, side: 'right' as const, color: '#38BDF8' },
  { x: 880, y: 320, elbowX: 730, elbowY: 320, side: 'right' as const, color: '#10B981' },
  { x: 855, y: 495, elbowX: 720, elbowY: 495, side: 'right' as const, color: '#A78BFA' },
];

const BAR_WEIGHTS = [0.34, 0.56, 0.82, 0.64, 1.0, 0.74, 0.92, 0.58, 0.78, 0.48, 0.3];

function getAgentIcon(name: string) {
  const lower = name.toLowerCase();
  if (lower.includes('cod')) return Code2;
  if (lower.includes('research')) return Search;
  if (lower.includes('browser')) return Globe;
  if (lower.includes('task')) return ListChecks;
  if (lower.includes('memory')) return Brain;
  if (lower.includes('system')) return Server;
  return Bot;
}

function ProceduralMikiOrb({
  uid,
  meta,
  clampedLevel,
  isSpeaking,
  isLive,
  isMutedActive,
  sizeClass,
  onClick,
}: {
  uid: string;
  meta: (typeof STATE_META)[VoiceState];
  clampedLevel: number;
  isSpeaking: boolean;
  isLive: boolean;
  isMutedActive: boolean;
  sizeClass: string;
  onClick: () => void;
}) {
  const orbScale = 1 + clampedLevel * 0.085;
  const ringScale = 1 + clampedLevel * 0.055;
  const auraScale = 1 + clampedLevel * 0.14;
  const auraOpacity = isSpeaking
    ? 0.52 + clampedLevel * 0.4
    : isLive && !isMutedActive
      ? 0.45
      : 0.34;
  const gradId = `${uid}-orb-grad`;
  const innerId = `${uid}-inner-grad`;
  const waveId = `${uid}-wave-grad`;

  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`MIKI AI Core (${isLive ? 'live' : 'idle'}). Click to toggle voice.`}
      className={`group relative flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60 ${sizeClass}`}
    >
      {/* Calm radial aura scaled gently with real voice amplitude */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-8 rounded-full transition-[transform,opacity] duration-150 ease-out"
        style={{
          background: meta.aura,
          opacity: isMutedActive ? 0.22 : auraOpacity,
          transform: `scale(${auraScale.toFixed(3)})`,
        }}
      />

      {/* 100% Vector Procedural Orbital Wave Core — instant load on Web/Cloudflare/EXE/APK */}
      <svg
        viewBox="0 0 260 260"
        aria-hidden="true"
        className="relative z-10 h-full w-full overflow-visible transition-transform duration-150 ease-out"
        style={{
          transform: `scale(${ringScale.toFixed(3)})`,
          filter: isMutedActive ? 'saturate(0.35) brightness(0.76)' : undefined,
        }}
      >
        <defs>
          <radialGradient id={gradId} cx="50%" cy="46%" r="54%">
            <stop offset="0%" stopColor={meta.coreA} stopOpacity="0.34" />
            <stop offset="48%" stopColor={meta.coreB} stopOpacity="0.18" />
            <stop offset="82%" stopColor="#071124" stopOpacity="0.96" />
            <stop offset="100%" stopColor="#040914" stopOpacity="1" />
          </radialGradient>
          <radialGradient id={innerId} cx="50%" cy="38%" r="52%">
            <stop offset="0%" stopColor={meta.coreA} stopOpacity="0.72" />
            <stop offset="60%" stopColor={meta.secondary} stopOpacity="0.24" />
            <stop offset="100%" stopColor="#040914" stopOpacity="0" />
          </radialGradient>
          <linearGradient id={waveId} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor={meta.secondary} stopOpacity="0.15" />
            <stop offset="50%" stopColor={meta.coreA} stopOpacity="0.92" />
            <stop offset="100%" stopColor={meta.ring} stopOpacity="0.15" />
          </linearGradient>
        </defs>

        {/* Outer calibration dashed ring */}
        <circle
          cx="130"
          cy="130"
          r="122"
          fill="none"
          stroke={meta.ring}
          strokeOpacity="0.18"
          strokeWidth="1"
          strokeDasharray="3 8"
        />

        {/* Slow calm primary orbital arc */}
        <g className="animate-miki-spin" style={{ transformOrigin: '130px 130px' }}>
          <circle
            cx="130"
            cy="130"
            r="112"
            fill="none"
            stroke={meta.ring}
            strokeOpacity="0.55"
            strokeWidth="1.6"
            strokeDasharray="96 46 32 42"
            strokeLinecap="round"
          />
        </g>

        {/* Slow counter-rotating inner orbital arc */}
        <g className="animate-miki-spin-reverse" style={{ transformOrigin: '130px 130px' }}>
          <circle
            cx="130"
            cy="130"
            r="102"
            fill="none"
            stroke={meta.secondary}
            strokeOpacity="0.45"
            strokeWidth="1.2"
            strokeDasharray="24 18 58 24"
          />
        </g>

        {/* Main Sphere Body synced to real voice amplitude */}
        <g
          style={{
            transform: `scale(${orbScale.toFixed(3)})`,
            transformOrigin: '130px 130px',
            transition: 'transform 110ms ease-out',
          }}
        >
          <circle
            cx="130"
            cy="130"
            r="88"
            fill={`url(#${gradId})`}
            stroke={meta.ring}
            strokeOpacity={isSpeaking ? '0.68' : isLive ? '0.5' : '0.32'}
            strokeWidth="1.5"
          />

          {/* Soft inner geometric rings */}
          <ellipse
            cx="130"
            cy="130"
            rx="72"
            ry={34 + clampedLevel * 18}
            fill="none"
            stroke={meta.coreA}
            strokeOpacity="0.28"
            strokeWidth="1.1"
            className="animate-miki-orb-drift"
            style={{ transformOrigin: '130px 130px' }}
          />
          <ellipse
            cx="130"
            cy="130"
            rx={36 + clampedLevel * 16}
            ry="72"
            fill="none"
            stroke={meta.secondary}
            strokeOpacity="0.24"
            strokeWidth="1"
            className="animate-miki-spin-reverse"
            style={{ transformOrigin: '130px 130px' }}
          />

          {/* Central atmospheric glow */}
          <circle cx="130" cy="130" r="62" fill={`url(#${innerId})`} />

          {/* Official MIKI AI ribbon emblem subtly integrated in the core */}
          <image
            href="./brand/miki-logo-mark.png"
            x="92"
            y="104"
            width="76"
            height="52"
            preserveAspectRatio="xMidYMid meet"
            opacity={isSpeaking ? 0.42 + clampedLevel * 0.25 : isLive ? 0.34 : 0.28}
            style={{ transition: 'opacity 140ms ease-out' }}
          />

          {/* Calm horizontal acoustic wave */}
          <path
            d={`M 56 130 Q 82 ${130 - 10 - clampedLevel * 28}, 106 130 T 156 130 T 204 130`}
            fill="none"
            stroke={`url(#${waveId})`}
            strokeWidth="2"
            strokeLinecap="round"
            opacity={isSpeaking ? 0.95 : isLive ? 0.6 : 0.38}
          />
          <path
            d={`M 56 130 Q 82 ${130 + 10 + clampedLevel * 24}, 106 130 T 156 130 T 204 130`}
            fill="none"
            stroke={`url(#${waveId})`}
            strokeWidth="1.2"
            strokeLinecap="round"
            opacity={isSpeaking ? 0.65 : isLive ? 0.38 : 0.24}
          />

          {/* Voice-amplitude-synced waveform bars inside core */}
          <g>
            {BAR_WEIGHTS.map((weight, idx) => {
              const x = 90 + idx * 8;
              const baseH = isLive && !isMutedActive ? 8 : 5;
              const dynamicH = isSpeaking
                ? baseH + clampedLevel * 54 * weight
                : isLive && !isMutedActive
                  ? baseH + 10 * weight
                  : baseH + 4 * weight;
              const y = 130 - dynamicH / 2;
              return (
                <rect
                  key={idx}
                  x={x - 1.8}
                  y={y}
                  width="3.6"
                  height={dynamicH}
                  rx="1.8"
                  fill={idx % 2 === 0 ? meta.coreA : meta.ring}
                  fillOpacity={isSpeaking ? 0.92 : isLive ? 0.72 : 0.52}
                  style={{ transition: 'height 100ms ease-out, y 100ms ease-out' }}
                />
              );
            })}
          </g>

          {/* Subtle center specular rim */}
          <circle
            cx="130"
            cy="130"
            r="88"
            fill="none"
            stroke="rgba(255,255,255,0.08)"
            strokeWidth="1"
          />
        </g>
      </svg>
    </button>
  );
}

export function AiCoreVisualizer({
  voiceState,
  primaryModel,
  onActivateVoice,
  isMutedByVoice = false,
  voiceGender = 'female',
  onSelectVoiceGender,
  outputLevel = 0,
  agents = [],
  activeVideoJob = null,
  activeTaskLabels = [],
  onOpenVideoStudio,
  startFullscreen = false,
  onExitFullscreen,
}: AiCoreVisualizerProps) {
  const [isFullscreen, setIsFullscreen] = useState(startFullscreen);
  const containerRef = useRef<HTMLElement | null>(null);
  const enteredNativeFsRef = useRef(false);
  const rawUid = useId();
  const uid = rawUid.replace(/[^a-zA-Z0-9_-]/g, '');

  const meta = STATE_META[voiceState];
  const isLive = voiceState !== 'idle';
  const isMutedActive = isLive && isMutedByVoice;
  const isSpeaking = voiceState === 'speaking' && !isMutedActive;

  // Clamp real audio amplitude (0..1) and map to calm, smooth motion synced to voice output
  const clampedLevel = isSpeaking ? Math.min(1, Math.max(0, outputLevel)) : 0;
  const activeAgentCount = agents.filter((a) => a.status === 'active').length;

  useEffect(() => {
    const closeFullscreen = () => {
      setIsFullscreen(false);
      if (enteredNativeFsRef.current && document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => {});
      }
      enteredNativeFsRef.current = false;
      onExitFullscreen?.();
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        closeFullscreen();
      }
    };
    const onFsChange = () => {
      if (enteredNativeFsRef.current && !document.fullscreenElement) {
        enteredNativeFsRef.current = false;
        setIsFullscreen(false);
        onExitFullscreen?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, [isFullscreen, onExitFullscreen]);

  const toggleFullscreen = () => {
    if (isFullscreen) {
      setIsFullscreen(false);
      if (enteredNativeFsRef.current && document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => {});
      }
      enteredNativeFsRef.current = false;
      onExitFullscreen?.();
      return;
    }
    setIsFullscreen(true);
    const el = containerRef.current;
    if (el && el.requestFullscreen) {
      void el
        .requestFullscreen()
        .then(() => {
          enteredNativeFsRef.current = true;
        })
        .catch(() => {
          // Fixed viewport overlay remains active inside iframe / Electron
          enteredNativeFsRef.current = false;
        });
    }
  };

  // Up to 6 real agents plotted around the central MIKI processor hub
  const networkNodes = agents.slice(0, 6).map((agent, idx) => ({
    agent,
    slot: NODE_SLOTS[idx],
    Icon: getAgentIcon(agent.name),
  }));

  const isVideoBusy =
    activeVideoJob &&
    (activeVideoJob.status === 'preparing' || activeVideoJob.status === 'rendering');

  return (
    <section
      ref={containerRef}
      data-testid="ai-core-visualizer"
      data-voice-state={isMutedActive ? 'muted' : voiceState}
      data-voice-gender={voiceGender}
      data-fullscreen={isFullscreen ? 'true' : 'false'}
      data-voice-level={clampedLevel.toFixed(2)}
      className={
        isFullscreen
          ? 'fixed inset-0 z-[80] flex flex-col items-center justify-center overflow-hidden bg-[#040914] p-4 sm:p-6'
          : 'miki-panel relative flex flex-col items-center justify-center overflow-hidden rounded-2xl p-3 h-[260px] lg:h-[285px] xl:h-[310px] shrink-0'
      }
    >
      {/* Pure SVG/CSS atmospheric background for Fullscreen Agent Network — zero raster images */}
      {isFullscreen ? (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
          <div className="absolute inset-0 miki-grid-bg opacity-70" />
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 50% 50%, rgba(56,189,248,0.12) 0%, rgba(99,102,241,0.06) 36%, rgba(4,9,20,0.92) 78%)',
            }}
          />
          <svg
            viewBox="0 0 1200 720"
            preserveAspectRatio="xMidYMid slice"
            className="absolute inset-0 h-full w-full opacity-35"
          >
            <g stroke="#38BDF8" strokeOpacity="0.14" strokeWidth="1" fill="none">
              <circle cx="600" cy="360" r="190" strokeDasharray="4 10" />
              <circle cx="600" cy="360" r="300" strokeDasharray="2 12" />
              <path d="M 60 120 L 220 210 L 320 140 M 1140 120 L 980 210 L 880 140" />
              <path d="M 80 610 L 260 540 L 360 600 M 1120 610 L 940 540 L 840 600" />
            </g>
            {[
              [95, 110],
              [220, 210],
              [105, 595],
              [260, 540],
              [980, 210],
              [1110, 125],
              [940, 540],
              [1095, 600],
              [470, 90],
              [730, 90],
              [480, 640],
              [720, 640],
            ].map(([cx, cy], i) => (
              <circle key={i} cx={cx} cy={cy} r="2.2" fill={i % 2 === 0 ? '#38BDF8' : '#8B5CF6'} fillOpacity="0.65" />
            ))}
          </svg>
        </div>
      ) : null}

      {/* Top Status Indicator (steady, calm, no flashing pulse) */}
      {isLive || isFullscreen ? (
        <div className="absolute top-4 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center gap-2 max-w-[90vw]">
          <div
            className={`inline-flex items-center gap-2 rounded-full border px-3.5 py-1 font-mono text-[10.5px] font-semibold uppercase tracking-[0.18em] backdrop-blur-md ${
              isMutedActive
                ? 'border-amber-400/40 bg-amber-500/12 text-amber-200'
                : isSpeaking
                  ? 'border-emerald-400/45 bg-emerald-500/12 text-emerald-200'
                  : isLive
                    ? 'border-sky-400/40 bg-sky-500/12 text-sky-100'
                    : 'border-sky-400/25 bg-[#0A1324]/80 text-slate-300'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                isMutedActive
                  ? 'bg-amber-300'
                  : isSpeaking
                    ? 'bg-emerald-400'
                    : isLive
                      ? 'bg-sky-300'
                      : 'bg-slate-400'
              }`}
            />
            {isMutedActive
              ? 'MIKI · MUTED'
              : isSpeaking
                ? 'MIKI · SPEAKING'
                : isLive
                  ? 'MIKI · LIVE'
                  : `MIKI NETWORK · ${activeAgentCount}/${agents.length} ACTIVE`}
            {isFullscreen && primaryModel ? (
              <span className="hidden sm:inline text-slate-400">· {primaryModel}</span>
            ) : null}
          </div>

          {isFullscreen && activeTaskLabels.length > 0 ? (
            <div className="inline-flex items-center gap-2 rounded-full border border-violet-400/30 bg-violet-500/10 px-3 py-0.5 text-[11px] text-violet-100 backdrop-blur-md">
              <Cpu className="h-3 w-3 text-violet-300 shrink-0" />
              <span className="truncate max-w-[320px]">
                {activeTaskLabels.length === 1
                  ? activeTaskLabels[0]
                  : `${activeTaskLabels.length} tasks running: ${activeTaskLabels[0]}`}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Fullscreen Toggle */}
      <button
        type="button"
        onClick={toggleFullscreen}
        aria-label={isFullscreen ? 'Exit fullscreen agent network' : 'Open fullscreen agent network'}
        title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen Agent Network'}
        className={`absolute top-3.5 right-3.5 z-30 flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
          isFullscreen
            ? 'border-sky-400/40 bg-[#0A1324]/85 text-sky-200 hover:bg-sky-500/20'
            : 'border-sky-400/20 bg-[#060D1A]/60 text-slate-400 hover:border-sky-400/45 hover:text-sky-200'
        }`}
      >
        {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
      </button>

      {/* Main Content: Normal Vector Orb OR Custom-Built Fullscreen Neural Agent Network */}
      {!isFullscreen ? (
        <ProceduralMikiOrb
          uid={uid}
          meta={meta}
          clampedLevel={clampedLevel}
          isSpeaking={isSpeaking}
          isLive={isLive}
          isMutedActive={isMutedActive}
          sizeClass="h-56 w-56 lg:h-60 lg:w-60 xl:h-64 xl:w-64"
          onClick={onActivateVoice}
        />
      ) : (
        <div className="relative z-10 flex h-full w-full max-w-[1280px] flex-col items-center justify-center pt-12 pb-20">
          {/* Desktop / Tablet Interactive Neural Circuit Canvas */}
          <div className="relative hidden md:flex h-full w-full max-h-[660px] items-center justify-center">
            {/* Pure SVG PCB / Neural Circuit Traces radiating from center core to each agent */}
            <svg
              viewBox="0 0 1000 640"
              preserveAspectRatio="xMidYMid meet"
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              {networkNodes.map(({ agent, slot }) => {
                const isActive = agent.status === 'active';
                const pathD =
                  slot.side === 'left'
                    ? `M 500 320 L 385 320 L ${slot.elbowX} ${slot.elbowY} L ${slot.x + 70} ${slot.y}`
                    : `M 500 320 L 615 320 L ${slot.elbowX} ${slot.elbowY} L ${slot.x - 70} ${slot.y}`;
                return (
                  <g key={agent.id}>
                    {/* Base subtle trace */}
                    <path
                      d={pathD}
                      fill="none"
                      stroke={isActive ? slot.color : '#334155'}
                      strokeOpacity={isActive ? 0.34 : 0.45}
                      strokeWidth={isActive ? 2.6 : 1.3}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                    {/* Calm moving data stream ONLY when agent is actively working */}
                    {isActive ? (
                      <path
                        d={pathD}
                        fill="none"
                        stroke={slot.color}
                        strokeOpacity="0.9"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        strokeDasharray="16 48"
                        className="animate-miki-circuit-flow"
                      />
                    ) : null}
                    <circle
                      cx={slot.elbowX}
                      cy={slot.elbowY}
                      r={isActive ? 4 : 2.8}
                      fill={isActive ? slot.color : '#475569'}
                    />
                  </g>
                );
              })}

              {/* Central processor hex frame */}
              <polygon
                points="500,192 612,256 612,384 500,448 388,384 388,256"
                fill="rgba(7,17,36,0.55)"
                stroke={meta.ring}
                strokeOpacity={isSpeaking ? 0.52 : 0.28}
                strokeWidth="1.4"
              />
            </svg>

            {/* Center MIKI AI Processor Core */}
            <div className="relative z-20 flex flex-col items-center">
              <ProceduralMikiOrb
                uid={uid}
                meta={meta}
                clampedLevel={clampedLevel}
                isSpeaking={isSpeaking}
                isLive={isLive}
                isMutedActive={isMutedActive}
                sizeClass="h-56 w-56 lg:h-64 lg:w-64"
                onClick={onActivateVoice}
              />
              <span className="mt-1 font-mono text-[10px] uppercase tracking-[0.22em] text-sky-300/80">
                MIKI Neural Hub
              </span>
            </div>

            {/* Surrounding Real Agent Node Cards */}
            {networkNodes.map(({ agent, slot, Icon }) => {
              const isActive = agent.status === 'active';
              const leftPct = (slot.x / 1000) * 100;
              const topPct = (slot.y / 640) * 100;
              return (
                <div
                  key={agent.id}
                  style={{
                    left: `${leftPct}%`,
                    top: `${topPct}%`,
                    transform: 'translate(-50%, -50%)',
                    borderColor: isActive ? `${slot.color}70` : 'rgba(56,189,248,0.18)',
                    boxShadow: isActive ? `0 0 24px -8px ${slot.color}55` : undefined,
                  }}
                  className="absolute z-20 w-[210px] lg:w-[232px] rounded-xl border bg-[#0A1324]/88 p-3 backdrop-blur-md transition-all duration-300"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                        style={{
                          borderColor: isActive ? `${slot.color}66` : 'rgba(71,85,105,0.55)',
                          backgroundColor: isActive ? `${slot.color}1A` : 'rgba(15,23,42,0.7)',
                          color: isActive ? slot.color : '#94A3B8',
                        }}
                      >
                        <Icon className="h-3.5 w-3.5" />
                      </span>
                      <span className="truncate text-xs font-semibold text-slate-100">
                        {agent.name}
                      </span>
                    </div>
                    <span
                      className={`shrink-0 font-mono text-[9.5px] font-semibold uppercase ${
                        isActive ? 'text-emerald-300' : 'text-slate-500'
                      }`}
                    >
                      {isActive ? 'WORKING' : 'STANDBY'}
                    </span>
                  </div>
                  <p className="mt-2 truncate text-[11px] text-slate-300/90" title={agent.currentTask}>
                    {agent.currentTask || agent.role}
                  </p>
                  <div className="mt-2 flex items-center justify-between font-mono text-[10px] text-slate-400">
                    <span>{agent.latencyMs} ms</span>
                    <span>{agent.tasksCompleted} done</span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Mobile Fullscreen Stack */}
          <div className="flex md:hidden h-full w-full flex-col items-center justify-between gap-4 overflow-y-auto px-1">
            <ProceduralMikiOrb
              uid={`${uid}-m`}
              meta={meta}
              clampedLevel={clampedLevel}
              isSpeaking={isSpeaking}
              isLive={isLive}
              isMutedActive={isMutedActive}
              sizeClass="h-44 w-44 shrink-0"
              onClick={onActivateVoice}
            />
            <div className="grid w-full grid-cols-1 sm:grid-cols-2 gap-2.5 pb-4">
              {networkNodes.map(({ agent, slot, Icon }) => {
                const isActive = agent.status === 'active';
                return (
                  <div
                    key={agent.id}
                    className="rounded-xl border border-sky-400/20 bg-[#0A1324]/88 p-3"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-100">
                        <Icon className="h-3.5 w-3.5" style={{ color: isActive ? slot.color : '#64748B' }} />
                        {agent.name}
                      </span>
                      <span
                        className={`font-mono text-[9.5px] font-semibold uppercase ${
                          isActive ? 'text-emerald-300' : 'text-slate-500'
                        }`}
                      >
                        {isActive ? 'WORKING' : 'STANDBY'}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-[11px] text-slate-300">{agent.currentTask || agent.role}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Live Video Studio node card inside fullscreen (always visible) */}
          <button
            type="button"
            onClick={() => {
              setIsFullscreen(false);
              if (enteredNativeFsRef.current && document.fullscreenElement) {
                void document.exitFullscreen?.().catch(() => {});
              }
              enteredNativeFsRef.current = false;
              onExitFullscreen?.();
              onOpenVideoStudio?.();
            }}
            className="mt-2 inline-flex items-center gap-3 rounded-xl border border-sky-400/35 bg-[#0A1324]/90 px-3.5 py-2 text-xs text-sky-100 hover:bg-sky-500/15 backdrop-blur-md transition-colors"
          >
            <Film className="h-4 w-4 text-sky-300 shrink-0" />
            <span className="truncate max-w-[280px]">
              {isVideoBusy && activeVideoJob
                ? activeVideoJob.stage
                : 'Video Studio · Remotion + FFmpeg (720p / 1080p / 2K / 4K)'}
            </span>
            {isVideoBusy && activeVideoJob ? (
              <>
                <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className="h-full bg-sky-400 transition-[width] duration-300"
                    style={{ width: `${Math.min(100, Math.max(0, activeVideoJob.progress))}%` }}
                  />
                </div>
                <span className="font-mono text-[10.5px] tabular-nums">{activeVideoJob.progress}%</span>
              </>
            ) : (
              <span className="font-mono text-[10px] text-emerald-300 uppercase">READY</span>
            )}
          </button>
        </div>
      )}

      {/* Minimal Floating Bottom Controls ONLY while in Fullscreen */}
      {isFullscreen ? (
        <div className="absolute bottom-5 z-30 flex items-center gap-2.5 rounded-full border border-sky-400/25 bg-[#0A1324]/90 px-3 py-1.5 backdrop-blur-md">
          <button
            type="button"
            onClick={onActivateVoice}
            aria-label={isLive ? 'Stop voice session' : 'Start voice session'}
            className={`flex h-9 w-9 items-center justify-center rounded-full border transition-colors ${
              isLive
                ? 'border-emerald-400/60 bg-emerald-500/25 text-emerald-100'
                : 'border-sky-400/40 bg-sky-500/15 text-sky-200 hover:bg-sky-500/25'
            }`}
          >
            {isMutedActive ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
          </button>
          {onSelectVoiceGender ? (
            <div className="inline-flex items-center rounded-full border border-sky-400/20 bg-[#060D1A]/80 p-0.5">
              {(['female', 'male'] as const).map((g) => (
                <button
                  key={g}
                  type="button"
                  onClick={() => onSelectVoiceGender(g)}
                  className={`rounded-full px-2.5 py-1 font-mono text-[10px] font-semibold uppercase transition-colors ${
                    voiceGender === g
                      ? 'bg-sky-400/25 text-sky-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {g === 'female' ? 'F' : 'M'}
                </button>
              ))}
            </div>
          ) : null}
          {onOpenVideoStudio ? (
            <button
              type="button"
              onClick={() => {
                setIsFullscreen(false);
                if (document.fullscreenElement) {
                  void document.exitFullscreen?.().catch(() => {});
                }
                onOpenVideoStudio();
              }}
              className="inline-flex items-center gap-1.5 rounded-full border border-sky-400/25 bg-sky-500/10 px-3 py-1.5 text-[11px] font-medium text-sky-200 hover:bg-sky-500/20 transition-colors"
            >
              <Film className="h-3.5 w-3.5" />
              Video Studio
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
