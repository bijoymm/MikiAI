import { Maximize2, Mic, MicOff, Minimize2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { VoiceState } from '../types/miki';

interface AiCoreVisualizerProps {
  voiceState: VoiceState;
  primaryModel?: string;
  onActivateVoice: () => void;
  isMutedByVoice?: boolean;
  voiceGender?: 'female' | 'male';
  onSelectVoiceGender?: (gender: 'female' | 'male') => void;
  /** Real Web Audio RMS amplitude (0..1) from MIKI voice playback. */
  outputLevel?: number;
}

const MIKI_ORB_GIF_SRC = './assets/aistudio/Gemini_Generated_Gif__1__ee98e02c.gif';

const STATE_META: Record<
  VoiceState,
  { ringColor: string; secondaryRing: string; auraColor: string }
> = {
  idle: {
    ringColor: 'rgba(56, 189, 248, 0.34)',
    secondaryRing: 'rgba(139, 92, 246, 0.28)',
    auraColor:
      'radial-gradient(circle, rgba(56,189,248,0.22) 0%, rgba(139,92,246,0.14) 46%, rgba(6,13,26,0) 74%)',
  },
  listening: {
    ringColor: 'rgba(56, 189, 248, 0.62)',
    secondaryRing: 'rgba(139, 92, 246, 0.4)',
    auraColor:
      'radial-gradient(circle, rgba(56,189,248,0.34) 0%, rgba(139,92,246,0.18) 48%, rgba(6,13,26,0) 74%)',
  },
  thinking: {
    ringColor: 'rgba(125, 211, 252, 0.6)',
    secondaryRing: 'rgba(167, 139, 250, 0.4)',
    auraColor:
      'radial-gradient(circle, rgba(125,211,252,0.32) 0%, rgba(167,139,250,0.18) 48%, rgba(6,13,26,0) 74%)',
  },
  speaking: {
    ringColor: 'rgba(56, 189, 248, 0.72)',
    secondaryRing: 'rgba(16, 185, 129, 0.5)',
    auraColor:
      'radial-gradient(circle, rgba(56,189,248,0.38) 0%, rgba(16,185,129,0.22) 48%, rgba(6,13,26,0) 76%)',
  },
};

export function AiCoreVisualizer({
  voiceState,
  onActivateVoice,
  isMutedByVoice = false,
  voiceGender = 'female',
  onSelectVoiceGender,
  outputLevel = 0,
}: AiCoreVisualizerProps) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const containerRef = useRef<HTMLElement | null>(null);

  const meta = STATE_META[voiceState];
  const isLive = voiceState !== 'idle';
  const isMutedActive = isLive && isMutedByVoice;
  const isSpeaking = voiceState === 'speaking' && !isMutedActive;

  // Clamp real audio amplitude (0..1) and map to calm, smooth motion synced to voice output
  const clampedLevel = isSpeaking ? Math.min(1, Math.max(0, outputLevel)) : 0;
  const orbScale = 1 + clampedLevel * 0.085;
  const auraOpacity = isSpeaking
    ? 0.52 + clampedLevel * 0.42
    : isLive && !isMutedActive
      ? 0.48
      : 0.36;
  const auraScale = 1 + clampedLevel * 0.14;
  const ringScale = 1 + clampedLevel * 0.055;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && isFullscreen) {
        setIsFullscreen(false);
        if (document.fullscreenElement) {
          void document.exitFullscreen?.().catch(() => {});
        }
      }
    };
    const onFsChange = () => {
      if (!document.fullscreenElement) {
        setIsFullscreen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('fullscreenchange', onFsChange);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('fullscreenchange', onFsChange);
    };
  }, [isFullscreen]);

  const toggleFullscreen = () => {
    if (isFullscreen) {
      setIsFullscreen(false);
      if (document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => {});
      }
      return;
    }
    setIsFullscreen(true);
    const el = containerRef.current;
    if (el && el.requestFullscreen) {
      void el.requestFullscreen().catch(() => {
        // Fallback fixed viewport overlay already active inside iframe
      });
    }
  };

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
          ? 'fixed inset-0 z-[80] flex flex-col items-center justify-center overflow-hidden bg-[#040914] p-6'
          : 'miki-panel relative flex flex-col items-center justify-center overflow-hidden rounded-2xl p-3 h-[260px] lg:h-[285px] xl:h-[310px] shrink-0'
      }
    >
      {isFullscreen ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 miki-grid-bg opacity-55"
        />
      ) : null}

      {/* Minimal steady LIVE indicator (no flashing pulse) */}
      {isLive ? (
        <div
          className={`absolute top-4 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-[10.5px] font-semibold uppercase tracking-[0.18em] backdrop-blur-md ${
            isMutedActive
              ? 'border-amber-400/40 bg-amber-500/12 text-amber-200'
              : isSpeaking
                ? 'border-emerald-400/45 bg-emerald-500/12 text-emerald-200'
                : 'border-sky-400/40 bg-sky-500/12 text-sky-100'
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              isMutedActive
                ? 'bg-amber-300'
                : isSpeaking
                  ? 'bg-emerald-400'
                  : 'bg-sky-300'
            }`}
          />
          {isMutedActive ? 'MIKI · MUTED' : isSpeaking ? 'MIKI · SPEAKING' : 'MIKI · LIVE'}
        </div>
      ) : null}

      {/* Fullscreen Toggle */}
      <button
        type="button"
        onClick={toggleFullscreen}
        aria-label={isFullscreen ? 'Exit fullscreen avatar' : 'Fullscreen avatar'}
        title={isFullscreen ? 'Exit fullscreen (Esc)' : 'Fullscreen avatar'}
        className={`absolute top-3.5 right-3.5 z-20 flex h-8 w-8 items-center justify-center rounded-lg border transition-colors ${
          isFullscreen
            ? 'border-sky-400/40 bg-[#0A1324]/85 text-sky-200 hover:bg-sky-500/20'
            : 'border-sky-400/20 bg-[#060D1A]/60 text-slate-400 hover:border-sky-400/45 hover:text-sky-200'
        }`}
      >
        {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
      </button>

      {/* Calm, Non-Flashing, Voice-Amplitude-Synced Wave Orb */}
      <button
        type="button"
        onClick={onActivateVoice}
        aria-label={`MIKI avatar (${isLive ? 'live' : 'idle'}). Click to toggle voice.`}
        className={`group relative flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60 ${
          isFullscreen
            ? 'h-[min(74vw,520px)] w-[min(74vw,520px)]'
            : 'h-56 w-56 lg:h-60 lg:w-60 xl:h-64 xl:w-64'
        }`}
      >
        {/* Steady soft radial aura synced gently to voice output amplitude */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -inset-8 rounded-full transition-[transform,opacity] duration-150 ease-out"
          style={{
            background: meta.auraColor,
            opacity: auraOpacity,
            transform: `scale(${auraScale.toFixed(3)})`,
          }}
        />

        {/* Slow calm orbital rings (no fast spinning or flashing) */}
        <svg
          aria-hidden="true"
          viewBox="0 0 240 240"
          className="pointer-events-none absolute inset-0 h-full w-full transition-transform duration-150 ease-out"
          style={{ transform: `scale(${ringScale.toFixed(3)})` }}
        >
          <circle
            cx="120"
            cy="120"
            r="114"
            fill="none"
            stroke="rgba(56,189,248,0.16)"
            strokeWidth="1"
            strokeDasharray="3 7"
          />
          <g
            className="animate-miki-spin"
            style={{ transformOrigin: '120px 120px' }}
          >
            <circle
              cx="120"
              cy="120"
              r="106"
              fill="none"
              stroke={meta.ringColor}
              strokeWidth="1.6"
              strokeDasharray="92 46 28 40"
              strokeLinecap="round"
            />
          </g>
          <g
            className="animate-miki-spin-reverse"
            style={{ transformOrigin: '120px 120px' }}
          >
            <circle
              cx="120"
              cy="120"
              r="98"
              fill="none"
              stroke={meta.secondaryRing}
              strokeWidth="1.2"
              strokeDasharray="20 18 52 22"
            />
          </g>
        </svg>

        {/* User's Animated Wave Sphere GIF — smooth scale synced strictly with real voice amplitude */}
        <div
          className={`relative z-10 overflow-hidden rounded-full border bg-[#000000] transition-[transform,border-color,box-shadow] duration-100 ease-out ${
            isFullscreen ? 'h-[78%] w-[78%]' : 'h-[84%] w-[84%]'
          } ${
            isSpeaking
              ? 'border-sky-300/60 shadow-[inset_0_0_24px_rgba(6,13,26,0.85),0_0_28px_rgba(56,189,248,0.22)]'
              : isLive && !isMutedActive
                ? 'border-sky-300/45 shadow-[inset_0_0_22px_rgba(6,13,26,0.85),0_0_20px_rgba(56,189,248,0.16)]'
                : 'border-sky-300/30 shadow-[inset_0_0_22px_rgba(6,13,26,0.9),0_0_16px_rgba(56,189,248,0.12)]'
          }`}
          style={{
            transform: `scale(${orbScale.toFixed(3)})`,
          }}
        >
          <img
            src={MIKI_ORB_GIF_SRC}
            alt="MIKI AI animated wave core"
            draggable={false}
            className="h-full w-full object-cover scale-[1.22] select-none"
            style={{
              filter: isMutedActive ? 'saturate(0.45) brightness(0.75)' : undefined,
            }}
          />
          {/* Subtle edge vignette to blend black background seamlessly into the sphere frame */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full"
            style={{
              boxShadow: 'inset 0 0 26px 8px rgba(4, 9, 20, 0.88)',
            }}
          />
        </div>
      </button>

      {/* Minimal Floating Bottom Controls ONLY while in Fullscreen */}
      {isFullscreen ? (
        <div className="absolute bottom-6 z-20 flex items-center gap-2.5 rounded-full border border-sky-400/25 bg-[#0A1324]/85 px-3 py-1.5 backdrop-blur-md">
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
        </div>
      ) : null}
    </section>
  );
}
