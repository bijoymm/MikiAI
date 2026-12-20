import type { VoiceState } from '../types/miki';

interface AiCoreVisualizerProps {
  voiceState: VoiceState;
  primaryModel: string;
  onActivateVoice: () => void;
  isMutedByVoice?: boolean;
  voiceGender?: 'female' | 'male';
}

const STATE_META: Record<
  VoiceState,
  { badge: string; hint: string; ringColor: string; coreGlow: string; animClass: string }
> = {
  idle: {
    badge: 'Ready',
    hint: 'Click avatar or press Talk to Miki to start a session',
    ringColor: 'rgba(56, 189, 248, 0.45)',
    coreGlow: 'radial-gradient(circle, rgba(56,189,248,0.42) 0%, rgba(14,165,233,0.18) 48%, rgba(6,13,26,0) 74%)',
    animClass: 'animate-miki-breathe',
  },
  listening: {
    badge: 'Listening',
    hint: 'Capturing audio stream via live mic...',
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
  voiceGender = 'female',
}: AiCoreVisualizerProps) {
  const meta = STATE_META[voiceState];
  const isMutedActive = voiceState !== 'idle' && isMutedByVoice;
  const isSpeaking = voiceState === 'speaking' && !isMutedActive;
  const isFast = voiceState !== 'idle' && !isMutedActive;
  const accentStroke = isSpeaking ? '#34D399' : '#38BDF8';
  const accentSoft = isSpeaking ? 'rgba(52,211,153,0.28)' : 'rgba(56,189,248,0.24)';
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
      className="miki-panel relative flex flex-col items-center justify-between overflow-hidden rounded-2xl p-3.5 h-full min-h-[228px]"
    >
      {/* Top Quiet Context Row */}
      <div className="relative z-10 flex w-full items-center justify-between gap-2 text-xs">
        <span className="font-medium text-slate-300 truncate">{primaryModel}</span>
        <span
          className={`font-mono text-[11px] font-semibold tracking-wider whitespace-nowrap ${
            isMutedActive
              ? 'text-amber-300'
              : isSpeaking
              ? 'text-emerald-300 uppercase'
              : 'text-sky-300 uppercase'
          }`}
        >
          {badgeText}
        </span>
      </div>

      {/* Central Animated Orbital Sphere + Talking Human Head & Shoulders Avatar */}
      <button
        type="button"
        onClick={onActivateVoice}
        aria-label={`MIKI AI Core avatar, state: ${meta.badge}. Click to toggle voice session.`}
        className="group relative my-1 flex h-40 w-40 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70"
      >
        {/* Ambient radial bloom */}
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute -inset-5 rounded-full transition-all duration-500 ${meta.animClass}`}
          style={{ background: meta.coreGlow }}
        />

        {/* SVG orbital rings */}
        <svg
          aria-hidden="true"
          viewBox="0 0 240 240"
          className="absolute inset-0 h-full w-full"
        >
          <circle
            cx="120"
            cy="120"
            r="108"
            fill="none"
            stroke="rgba(56,189,248,0.18)"
            strokeWidth="1"
            strokeDasharray="3 6"
          />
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
          <g className="animate-miki-spin-reverse" style={{ transformOrigin: '120px 120px' }}>
            <circle
              cx="120"
              cy="120"
              r="78"
              fill="none"
              stroke={isSpeaking ? 'rgba(16,185,129,0.55)' : 'rgba(56,189,248,0.42)'}
              strokeWidth="1.5"
              strokeDasharray="18 14 54 18"
            />
          </g>
          <ellipse
            cx="120"
            cy="120"
            rx="102"
            ry="38"
            fill="none"
            stroke="rgba(56,189,248,0.22)"
            strokeWidth="1.1"
            transform="rotate(-24 120 120)"
          />
          <ellipse
            cx="120"
            cy="120"
            rx="98"
            ry="34"
            fill="none"
            stroke={isSpeaking ? 'rgba(16,185,129,0.3)' : 'rgba(125,211,252,0.22)'}
            strokeWidth="1.1"
            transform="rotate(32 120 120)"
          />
        </svg>

        {/* Inner Core Disc with Animated Human Head & Shoulders */}
        <div
          className={`relative z-10 flex h-24 w-24 items-end justify-center overflow-hidden rounded-full border bg-gradient-to-b from-[#0E203C] to-[#071122] transition-all duration-300 group-hover:scale-[1.03] ${
            isSpeaking
              ? 'border-emerald-300/75 shadow-[inset_0_0_24px_rgba(16,185,129,0.32),0_0_26px_rgba(16,185,129,0.28)]'
              : isFast
              ? 'border-sky-200/75 shadow-[inset_0_0_22px_rgba(56,189,248,0.34),0_0_26px_rgba(56,189,248,0.26)]'
              : 'border-sky-300/45 shadow-[inset_0_0_20px_rgba(56,189,248,0.22),0_0_22px_rgba(56,189,248,0.18)]'
          }`}
        >
          <svg
            viewBox="0 0 120 120"
            className="h-full w-full"
            aria-hidden="true"
          >
            {/* Shoulders & Neck */}
            <path
              d="M18 122 C20 96, 36 86, 60 86 C84 86, 100 96, 102 122 Z"
              fill={accentSoft}
              stroke={accentStroke}
              strokeWidth="1.8"
            />
            <path
              d="M49 77 L49 90 C54 94, 66 94, 71 90 L71 77"
              fill="#0B1B33"
              stroke={accentStroke}
              strokeWidth="1.5"
            />

            {/* Animated Head Group (natural breathing / speaking nod) */}
            <g className={isSpeaking ? 'animate-miki-head-talk' : 'animate-miki-head-idle'}>
              {/* Hair / Silhouette tailored subtly to Male | Female */}
              {voiceGender === 'female' ? (
                <path
                  d="M35 55 C34 30, 44 18, 60 18 C76 18, 86 30, 85 55 C86 68, 82 77, 77 80 L76 62 C76 42, 70 30, 60 30 C50 30, 44 42, 44 62 L43 80 C38 77, 34 68, 35 55 Z"
                  fill={isSpeaking ? 'rgba(16,185,129,0.24)' : 'rgba(56,189,248,0.24)'}
                  stroke={accentStroke}
                  strokeWidth="1.3"
                />
              ) : (
                <path
                  d="M37 46 C37 26, 46 20, 60 20 C74 20, 83 26, 83 46 L80 41 C74 31, 46 31, 40 41 Z"
                  fill={isSpeaking ? 'rgba(16,185,129,0.26)' : 'rgba(56,189,248,0.26)'}
                  stroke={accentStroke}
                  strokeWidth="1.3"
                />
              )}

              {/* Listening ear-rim indicators */}
              {voiceState === 'listening' && !isMutedActive ? (
                <>
                  <circle cx="37" cy="54" r="3" fill="#38BDF8" opacity="0.85" />
                  <circle cx="83" cy="54" r="3" fill="#38BDF8" opacity="0.85" />
                </>
              ) : null}

              {/* Head / Face */}
              <path
                d={
                  voiceGender === 'female'
                    ? 'M41 44 C41 31, 49 26, 60 26 C71 26, 79 31, 79 44 C79 62, 71 78, 60 79 C49 78, 41 62, 41 44 Z'
                    : 'M40 43 C40 31, 48 26, 60 26 C72 26, 80 31, 80 43 C80 61, 73 76, 60 79 C47 76, 40 61, 40 43 Z'
                }
                fill="#0D1F38"
                stroke={accentStroke}
                strokeWidth="1.8"
              />

              {/* Subtle Brows */}
              <path
                d="M47 45 Q51.5 42.8 55.5 44.8"
                fill="none"
                stroke={accentStroke}
                strokeWidth="1.2"
                strokeLinecap="round"
                opacity="0.7"
              />
              <path
                d="M64.5 44.8 Q68.5 42.8 73 45"
                fill="none"
                stroke={accentStroke}
                strokeWidth="1.2"
                strokeLinecap="round"
                opacity="0.7"
              />

              {/* Eyes with natural blinking */}
              <g className="animate-miki-blink" style={{ transformOrigin: '60px 51px' }}>
                <ellipse cx="51.5" cy="51" rx="3" ry="2.6" fill={accentStroke} />
                <ellipse cx="68.5" cy="51" rx="3" ry="2.6" fill={accentStroke} />
                <circle cx="52.3" cy="50.2" r="0.9" fill="#E0F2FE" />
                <circle cx="69.3" cy="50.2" r="0.9" fill="#E0F2FE" />
              </g>

              {/* Subtle Nose line */}
              <path
                d="M60 52 L59 60 Q60 61.5 61.5 60.5"
                fill="none"
                stroke={accentStroke}
                strokeWidth="1.1"
                strokeLinecap="round"
                opacity="0.55"
              />

              {/* Mouth — natural lip-sync when speaking, calm smile when idle */}
              <g
                className={isSpeaking ? 'animate-miki-mouth-talk' : ''}
                style={{ transformOrigin: '60px 68px' }}
              >
                {isSpeaking ? (
                  <>
                    <ellipse
                      cx="60"
                      cy="68"
                      rx="7.5"
                      ry="4.2"
                      fill="#04101E"
                      stroke={accentStroke}
                      strokeWidth="1.6"
                    />
                    <path
                      d="M54.5 67 Q60 69.2 65.5 67"
                      fill="none"
                      stroke="#A7F3D0"
                      strokeWidth="1.1"
                      opacity="0.7"
                    />
                  </>
                ) : (
                  <path
                    d="M53 67.5 Q60 71 67 67.5"
                    fill="none"
                    stroke={accentStroke}
                    strokeWidth="1.7"
                    strokeLinecap="round"
                  />
                )}
              </g>
            </g>
          </svg>
        </div>
      </button>

      {/* Bottom hint line */}
      <p className="relative z-10 text-center text-xs text-slate-400">
        {hintText}
      </p>
    </section>
  );
}
