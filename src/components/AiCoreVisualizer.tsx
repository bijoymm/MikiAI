import type { VoiceState } from '../types/miki';

interface AiCoreVisualizerProps {
  voiceState: VoiceState;
  primaryModel: string;
  onActivateVoice: () => void;
  isMutedByVoice?: boolean;
}

const STATE_META: Record<
  VoiceState,
  { badge: string; hint: string; ringColor: string; coreGlow: string; animClass: string }
> = {
  idle: {
    badge: 'Ready',
    hint: 'Click sphere or press Talk to Miki to start a session',
    ringColor: 'rgba(56, 189, 248, 0.45)',
    coreGlow: 'radial-gradient(circle, rgba(56,189,248,0.42) 0%, rgba(14,165,233,0.18) 48%, rgba(6,13,26,0) 74%)',
    animClass: 'animate-miki-breathe',
  },
  listening: {
    badge: 'Listening',
    hint: 'Capturing audio stream via wake-word bridge...',
    ringColor: 'rgba(56, 189, 248, 0.85)',
    coreGlow: 'radial-gradient(circle, rgba(56,189,248,0.68) 0%, rgba(14,165,233,0.28) 50%, rgba(6,13,26,0) 76%)',
    animClass: 'animate-miki-listen',
  },
  thinking: {
    badge: 'Thinking',
    hint: 'Routing context across active agents & memory...',
    ringColor: 'rgba(125, 211, 252, 0.85)',
    coreGlow: 'radial-gradient(circle, rgba(125,211,252,0.62) 0%, rgba(56,189,248,0.24) 50%, rgba(6,13,26,0) 76%)',
    animClass: 'animate-miki-listen',
  },
  speaking: {
    badge: 'Speaking',
    hint: 'Streaming synthesized voice response...',
    ringColor: 'rgba(16, 185, 129, 0.85)',
    coreGlow: 'radial-gradient(circle, rgba(16,185,129,0.58) 0%, rgba(56,189,248,0.22) 52%, rgba(6,13,26,0) 76%)',
    animClass: 'animate-miki-listen',
  },
};

export function AiCoreVisualizer({
  voiceState,
  primaryModel,
  onActivateVoice,
  isMutedByVoice = false,
}: AiCoreVisualizerProps) {
  const meta = STATE_META[voiceState];
  const isMutedActive = voiceState !== 'idle' && isMutedByVoice;
  const isFast = voiceState !== 'idle' && !isMutedActive;
  const badgeText = isMutedActive
    ? "MUTED (Say 'Miki speak')"
    : voiceState === 'listening'
    ? 'LISTENING'
    : meta.badge;
  const hintText = isMutedActive
    ? "Audio output muted — microphone stays open. Say 'Miki speak' to resume."
    : meta.hint;

  return (
    <section
      data-testid="ai-core-visualizer"
      data-voice-state={isMutedActive ? 'muted' : voiceState}
      className="miki-panel relative flex flex-col items-center justify-between overflow-hidden rounded-2xl p-4 h-full min-h-[244px]"
    >
      {/* Top Quiet Context Row */}
      <div className="relative z-10 flex w-full items-center justify-between gap-2 text-xs">
        <span className="font-medium text-slate-300 truncate">{primaryModel}</span>
        <span
          className={`font-mono text-[11px] font-semibold tracking-wider whitespace-nowrap ${
            isMutedActive
              ? 'text-amber-300'
              : voiceState === 'speaking'
              ? 'text-emerald-300 uppercase'
              : 'text-sky-300 uppercase'
          }`}
        >
          {badgeText}
        </span>
      </div>

      {/* Central Animated Orbital Sphere */}
      <button
        type="button"
        onClick={onActivateVoice}
        aria-label={`MIKI AI Core v1.0, state: ${meta.badge}. Click to cycle voice interaction.`}
        className="group relative my-1 flex h-44 w-44 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70"
      >
        {/* Ambient radial bloom */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -inset-6 rounded-full transition-all duration-500 ${meta.animClass}`}
          style={{ background: meta.coreGlow }}
        />

        {/* SVG orbital rings */}
        <svg
          aria-hidden="true"
          viewBox="0 0 240 240"
          className="absolute inset-0 h-full w-full"
        >
          {/* Outer subtle calibrated ring */}
          <circle
            cx="120"
            cy="120"
            r="108"
            fill="none"
            stroke="rgba(56,189,248,0.18)"
            strokeWidth="1"
            strokeDasharray="3 6"
          />
          {/* Rotating arc 1 */}
          <g className={isFast ? 'animate-miki-spin-fast' : 'animate-miki-spin'} style={{ transformOrigin: '120px 120px' }}>
            <circle
              cx="120"
              cy="120"
              r="96"
              fill="none"
              stroke={meta.ringColor}
              strokeWidth="2"
              strokeDasharray="96 42 28 38"
              strokeLinecap="round"
            />
          </g>
          {/* Counter-rotating inner telemetry ring */}
          <g className="animate-miki-spin-reverse" style={{ transformOrigin: '120px 120px' }}>
            <circle
              cx="120"
              cy="120"
              r="78"
              fill="none"
              stroke={voiceState === 'speaking' ? 'rgba(16,185,129,0.55)' : 'rgba(56,189,248,0.42)'}
              strokeWidth="1.5"
              strokeDasharray="18 14 54 18"
            />
          </g>
          {/* Tilted elliptical orbital accents for 3D gyroscope feel */}
          <ellipse
            cx="120"
            cy="120"
            rx="102"
            ry="38"
            fill="none"
            stroke="rgba(56,189,248,0.28)"
            strokeWidth="1.2"
            transform="rotate(-24 120 120)"
          />
          <ellipse
            cx="120"
            cy="120"
            rx="98"
            ry="34"
            fill="none"
            stroke={voiceState === 'speaking' ? 'rgba(16,185,129,0.34)' : 'rgba(125,211,252,0.26)'}
            strokeWidth="1.2"
            transform="rotate(32 120 120)"
          />
        </svg>

        {/* Inner Core Disc */}
        <div
          className={`relative z-10 flex h-24 w-24 flex-col items-center justify-center rounded-full border border-sky-300/45 bg-[#0A162B]/92 shadow-[inset_0_0_22px_rgba(56,189,248,0.28),0_0_26px_rgba(56,189,248,0.22)] transition-transform duration-200 group-hover:scale-[1.03] ${
            isFast ? 'border-sky-200/75' : ''
          }`}
        >
          <span className="font-mono text-sm font-bold tracking-[0.18em] text-sky-100">
            MIKI
          </span>
          <span className="mt-0.5 font-mono text-[9px] font-medium tracking-[0.1em] text-sky-300/90">
            AI CORE v1.0
          </span>
        </div>
      </button>

      {/* Bottom hint line */}
      <p className="relative z-10 text-center text-xs text-slate-400">
        {hintText}
      </p>
    </section>
  );
}
