import { Maximize2, Mic, MicOff, Minimize2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import femaleAvatarImg from '../assets/images/miki_avatar_female_1797830553279.jpg';
import maleAvatarImg from '../assets/images/miki_avatar_male_1797830553948.jpg';
import type { VoiceState } from '../types/miki';

interface AiCoreVisualizerProps {
  voiceState: VoiceState;
  primaryModel?: string;
  onActivateVoice: () => void;
  isMutedByVoice?: boolean;
  voiceGender?: 'female' | 'male';
  onSelectVoiceGender?: (gender: 'female' | 'male') => void;
}

const STATE_RING: Record<
  VoiceState,
  { ringColor: string; coreGlow: string; animClass: string }
> = {
  idle: {
    ringColor: 'rgba(56, 189, 248, 0.45)',
    coreGlow:
      'radial-gradient(circle, rgba(56,189,248,0.42) 0%, rgba(14,165,233,0.18) 48%, rgba(6,13,26,0) 74%)',
    animClass: 'animate-miki-breathe',
  },
  listening: {
    ringColor: 'rgba(56, 189, 248, 0.9)',
    coreGlow:
      'radial-gradient(circle, rgba(56,189,248,0.7) 0%, rgba(14,165,233,0.28) 50%, rgba(6,13,26,0) 76%)',
    animClass: 'animate-miki-listen',
  },
  thinking: {
    ringColor: 'rgba(125, 211, 252, 0.9)',
    coreGlow:
      'radial-gradient(circle, rgba(125,211,252,0.65) 0%, rgba(56,189,248,0.26) 50%, rgba(6,13,26,0) 76%)',
    animClass: 'animate-miki-listen',
  },
  speaking: {
    ringColor: 'rgba(16, 185, 129, 0.92)',
    coreGlow:
      'radial-gradient(circle, rgba(16,185,129,0.6) 0%, rgba(56,189,248,0.28) 52%, rgba(6,13,26,0) 76%)',
    animClass: 'animate-miki-listen',
  },
};

const AVATAR_CONFIG = {
  male: {
    src: maleAvatarImg,
    alt: 'MIKI Male holographic wireframe avatar',
    leftEye: { left: '40%', top: '37.2%' },
    rightEye: { left: '59.8%', top: '37.2%' },
    mouth: { left: '50%', top: '58.6%', width: '21%' },
    objectPosition: 'center 28%',
  },
  female: {
    src: femaleAvatarImg,
    alt: 'MIKI Female holographic wireframe avatar',
    leftEye: { left: '40.6%', top: '38.4%' },
    rightEye: { left: '59.2%', top: '38.4%' },
    mouth: { left: '50%', top: '54.2%', width: '18%' },
    objectPosition: 'center 22%',
  },
} as const;

export function AiCoreVisualizer({
  voiceState,
  onActivateVoice,
  isMutedByVoice = false,
  voiceGender = 'female',
  onSelectVoiceGender,
}: AiCoreVisualizerProps) {
  const [isFullscreen, setIsFullscreen] = useState(false);
  const containerRef = useRef<HTMLElement | null>(null);

  const meta = STATE_RING[voiceState];
  const isLive = voiceState !== 'idle';
  const isMutedActive = isLive && isMutedByVoice;
  const isSpeaking = voiceState === 'speaking' && !isMutedActive;
  const isListening = voiceState === 'listening' && !isMutedActive;
  const isFast = isLive && !isMutedActive;
  const avatar = AVATAR_CONFIG[voiceGender];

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
      className={
        isFullscreen
          ? 'fixed inset-0 z-[80] flex flex-col items-center justify-center overflow-hidden bg-[#040914] p-6'
          : 'miki-panel relative flex flex-col items-center justify-center overflow-hidden rounded-2xl p-3 h-[260px] lg:h-[285px] xl:h-[310px] shrink-0'
      }
    >
      {/* Subtle Fullscreen Ambient Grid when expanded */}
      {isFullscreen ? (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 miki-grid-bg opacity-65"
        />
      ) : null}

      {/* Minimal LIVE indicator — ONLY shown when MIKI is live (zero text when idle!) */}
      {isLive ? (
        <div
          className={`absolute top-4 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-2 rounded-full border px-3 py-1 font-mono text-[10.5px] font-semibold uppercase tracking-[0.18em] backdrop-blur-md ${
            isMutedActive
              ? 'border-amber-400/45 bg-amber-500/15 text-amber-200'
              : isSpeaking
                ? 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200 shadow-[0_0_20px_rgba(16,185,129,0.28)]'
                : 'border-sky-400/50 bg-sky-500/15 text-sky-100 shadow-[0_0_20px_rgba(56,189,248,0.28)]'
          }`}
        >
          <span
            className={`h-2 w-2 rounded-full ${
              isMutedActive
                ? 'bg-amber-300'
                : isSpeaking
                  ? 'bg-emerald-400 animate-pulse'
                  : 'bg-sky-300 animate-pulse'
            }`}
          />
          {isMutedActive ? 'MIKI · MUTED' : 'MIKI · LIVE'}
        </div>
      ) : null}

      {/* Subtle Fullscreen Toggle Icon (top-right corner only) */}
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

      {/* Pure Centered Holographic Orbital Sphere + 3D Wireframe Avatar (NO extra text!) */}
      <button
        type="button"
        onClick={onActivateVoice}
        aria-label={`MIKI avatar (${isLive ? 'live' : 'idle'}). Click to toggle voice.`}
        className={`group relative flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70 ${
          isFullscreen ? 'h-[min(74vw,520px)] w-[min(74vw,520px)]' : 'h-56 w-56 lg:h-60 lg:w-60 xl:h-64 xl:w-64'
        }`}
      >
        {/* Ambient radial bloom */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -inset-8 rounded-full transition-all duration-500 ${meta.animClass}`}
          style={{ background: meta.coreGlow }}
        />

        {/* SVG orbital rings */}
        <svg
          aria-hidden="true"
          viewBox="0 0 240 240"
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <circle
            cx="120"
            cy="120"
            r="114"
            fill="none"
            stroke="rgba(56,189,248,0.2)"
            strokeWidth="1"
            strokeDasharray="3 6"
          />
          <g
            className={isFast ? 'animate-miki-spin-fast' : 'animate-miki-spin'}
            style={{ transformOrigin: '120px 120px' }}
          >
            <circle
              cx="120"
              cy="120"
              r="105"
              fill="none"
              stroke={meta.ringColor}
              strokeWidth="2"
              strokeDasharray="106 38 30 34"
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
              r="95"
              fill="none"
              stroke={isSpeaking ? 'rgba(16,185,129,0.58)' : 'rgba(56,189,248,0.44)'}
              strokeWidth="1.4"
              strokeDasharray="18 14 54 18"
            />
          </g>
          <ellipse
            cx="120"
            cy="120"
            rx="111"
            ry="34"
            fill="none"
            stroke="rgba(56,189,248,0.24)"
            strokeWidth="1"
            transform="rotate(-22 120 120)"
          />
          <ellipse
            cx="120"
            cy="120"
            rx="108"
            ry="32"
            fill="none"
            stroke={isSpeaking ? 'rgba(16,185,129,0.34)' : 'rgba(125,211,252,0.24)'}
            strokeWidth="1"
            transform="rotate(28 120 120)"
          />
        </svg>

        {/* Inner Holographic Portrait Disc */}
        <div
          className={`relative z-10 overflow-hidden rounded-full border-2 bg-[#060D1A] transition-all duration-300 group-hover:scale-[1.02] ${
            isFullscreen ? 'h-[76%] w-[76%]' : 'h-56 w-56'
          } ${
            isSpeaking
              ? 'border-emerald-300/85 shadow-[inset_0_0_28px_rgba(16,185,129,0.35),0_0_44px_rgba(16,185,129,0.38)]'
              : isFast
                ? 'border-sky-200/85 shadow-[inset_0_0_28px_rgba(56,189,248,0.38),0_0_38px_rgba(56,189,248,0.36)]'
                : 'border-sky-300/55 shadow-[inset_0_0_24px_rgba(56,189,248,0.25),0_0_28px_rgba(56,189,248,0.22)]'
          }`}
        >
          {/* Head & Portrait Motion Layer */}
          <div
            className={`relative h-full w-full ${
              isSpeaking ? 'animate-miki-head-talk' : 'animate-miki-head-idle'
            }`}
          >
            {/* Cross-fading Male & Female 3D Wireframe Portraits */}
            <img
              src={AVATAR_CONFIG.male.src}
              alt={AVATAR_CONFIG.male.alt}
              draggable={false}
              className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ${
                voiceGender === 'male' ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
              style={{ objectPosition: AVATAR_CONFIG.male.objectPosition }}
            />
            <img
              src={AVATAR_CONFIG.female.src}
              alt={AVATAR_CONFIG.female.alt}
              draggable={false}
              className={`absolute inset-0 h-full w-full object-cover transition-opacity duration-500 ${
                voiceGender === 'female' ? 'opacity-100' : 'opacity-0 pointer-events-none'
              }`}
              style={{ objectPosition: AVATAR_CONFIG.female.objectPosition }}
            />

            {/* Luminous Eye Bloom Overlays */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute h-4 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full blur-[5px] animate-miki-eye-glow"
              style={{
                left: avatar.leftEye.left,
                top: avatar.leftEye.top,
                background: isSpeaking
                  ? 'radial-gradient(circle, rgba(209,250,229,0.95) 0%, rgba(16,185,129,0.45) 60%, transparent 100%)'
                  : 'radial-gradient(circle, rgba(224,242,254,0.95) 0%, rgba(56,189,248,0.45) 60%, transparent 100%)',
              }}
            />
            <span
              aria-hidden="true"
              className="pointer-events-none absolute h-4 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full blur-[5px] animate-miki-eye-glow"
              style={{
                left: avatar.rightEye.left,
                top: avatar.rightEye.top,
                background: isSpeaking
                  ? 'radial-gradient(circle, rgba(209,250,229,0.95) 0%, rgba(16,185,129,0.45) 60%, transparent 100%)'
                  : 'radial-gradient(circle, rgba(224,242,254,0.95) 0%, rgba(56,189,248,0.45) 60%, transparent 100%)',
              }}
            />

            {/* Animated Lip-Sync Energy Aperture Over Mouth When Speaking */}
            {isSpeaking ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute flex items-center justify-center gap-[2px] animate-miki-lip-glow"
                style={{
                  left: avatar.mouth.left,
                  top: avatar.mouth.top,
                  width: avatar.mouth.width,
                  height: '12px',
                  mixBlendMode: 'screen',
                }}
              >
                <span className="h-full w-full rounded-full bg-gradient-to-r from-cyan-300/20 via-emerald-200/95 to-cyan-300/20 blur-[2px]" />
                <div className="absolute inset-0 flex items-center justify-center gap-[2px] px-1">
                  {[0.55, 0.9, 1, 0.85, 0.55].map((scale, idx) => (
                    <span
                      key={idx}
                      className="w-[2px] rounded-full bg-white/95 shadow-[0_0_6px_#34D399]"
                      style={{ height: `${Math.round(scale * 9)}px` }}
                    />
                  ))}
                </div>
              </div>
            ) : null}

            {/* Subtle Listening Rim Glow */}
            {isListening ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-inset ring-sky-300/55 animate-pulse"
              />
            ) : null}

            {/* Holographic Scanline Sweep */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-full"
            >
              <div className="h-1/2 w-full bg-gradient-to-b from-transparent via-cyan-300/18 to-transparent animate-miki-scan" />
            </div>

            {/* Inner Edge Vignette */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 rounded-full"
              style={{
                boxShadow:
                  'inset 0 0 18px 4px rgba(6, 13, 26, 0.72), inset 0 -10px 16px rgba(6, 13, 26, 0.55)',
              }}
            />
          </div>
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
