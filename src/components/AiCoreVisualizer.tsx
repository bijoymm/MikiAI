import maleAvatarImg from '../assets/images/miki_avatar_male_1797830553948.jpg';
import femaleAvatarImg from '../assets/images/miki_avatar_female_1797830553279.jpg';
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
    coreGlow:
      'radial-gradient(circle, rgba(56,189,248,0.42) 0%, rgba(14,165,233,0.18) 48%, rgba(6,13,26,0) 74%)',
    animClass: 'animate-miki-breathe',
  },
  listening: {
    badge: 'Listening',
    hint: 'Capturing audio stream via live mic...',
    ringColor: 'rgba(56, 189, 248, 0.88)',
    coreGlow:
      'radial-gradient(circle, rgba(56,189,248,0.68) 0%, rgba(14,165,233,0.28) 50%, rgba(6,13,26,0) 76%)',
    animClass: 'animate-miki-listen',
  },
  thinking: {
    badge: 'Thinking',
    hint: 'Routing context across active agents & memory...',
    ringColor: 'rgba(125, 211, 252, 0.88)',
    coreGlow:
      'radial-gradient(circle, rgba(125,211,252,0.62) 0%, rgba(56,189,248,0.24) 50%, rgba(6,13,26,0) 76%)',
    animClass: 'animate-miki-listen',
  },
  speaking: {
    badge: 'Speaking',
    hint: 'Streaming synthesized voice response...',
    ringColor: 'rgba(16, 185, 129, 0.9)',
    coreGlow:
      'radial-gradient(circle, rgba(16,185,129,0.58) 0%, rgba(56,189,248,0.26) 52%, rgba(6,13,26,0) 76%)',
    animClass: 'animate-miki-listen',
  },
};

const AVATAR_CONFIG = {
  male: {
    src: maleAvatarImg,
    alt: 'MIKI Male holographic wireframe avatar',
    label: 'Male · Charon',
    leftEye: { left: '40%', top: '37.2%' },
    rightEye: { left: '59.8%', top: '37.2%' },
    mouth: { left: '50%', top: '58.6%', width: '21%' },
    objectPosition: 'center 28%',
  },
  female: {
    src: femaleAvatarImg,
    alt: 'MIKI Female holographic wireframe avatar',
    label: 'Female · Aoede',
    leftEye: { left: '40.6%', top: '38.4%' },
    rightEye: { left: '59.2%', top: '38.4%' },
    mouth: { left: '50%', top: '54.2%', width: '18%' },
    objectPosition: 'center 22%',
  },
} as const;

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
  const isListening = voiceState === 'listening' && !isMutedActive;
  const isFast = voiceState !== 'idle' && !isMutedActive;
  const avatar = AVATAR_CONFIG[voiceGender];

  const badgeText = isMutedActive
    ? "MUTED (Say 'Miki speak')"
    : isListening
      ? 'LISTENING'
      : meta.badge;
  const hintText = isMutedActive
    ? "Audio output muted — microphone stays open. Say 'Miki speak' to resume."
    : meta.hint;

  return (
    <section
      data-testid="ai-core-visualizer"
      data-voice-state={isMutedActive ? 'muted' : voiceState}
      data-voice-gender={voiceGender}
      className="miki-panel relative flex flex-col items-center justify-between overflow-hidden rounded-2xl p-4 min-h-[344px] shrink-0"
    >
      {/* Top Quiet Context Row */}
      <div className="relative z-10 flex w-full items-center justify-between gap-2 text-xs">
        <span className="font-medium text-slate-300 truncate">
          {primaryModel}{' '}
          <span className="font-mono text-[10.5px] text-slate-500">· {avatar.label}</span>
        </span>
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

      {/* Central Animated Orbital Sphere + 3D Wireframe Human Avatar (Enlarged Hero) */}
      <button
        type="button"
        onClick={onActivateVoice}
        aria-label={`MIKI AI Core ${voiceGender} wireframe avatar, state: ${meta.badge}. Click to toggle voice session.`}
        className="group relative my-1.5 flex h-64 w-64 items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/70"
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
          className="pointer-events-none absolute inset-0 h-full w-full"
        >
          <circle
            cx="120"
            cy="120"
            r="114"
            fill="none"
            stroke="rgba(56,189,248,0.18)"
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
              stroke={isSpeaking ? 'rgba(16,185,129,0.58)' : 'rgba(56,189,248,0.42)'}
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
            stroke="rgba(56,189,248,0.22)"
            strokeWidth="1"
            transform="rotate(-22 120 120)"
          />
          <ellipse
            cx="120"
            cy="120"
            rx="108"
            ry="32"
            fill="none"
            stroke={isSpeaking ? 'rgba(16,185,129,0.3)' : 'rgba(125,211,252,0.22)'}
            strokeWidth="1"
            transform="rotate(28 120 120)"
          />
        </svg>

        {/* Inner Holographic Portrait Disc */}
        <div
          className={`relative z-10 h-48 w-48 overflow-hidden rounded-full border-2 bg-[#060D1A] transition-all duration-300 group-hover:scale-[1.03] ${
            isSpeaking
              ? 'border-emerald-300/80 shadow-[inset_0_0_28px_rgba(16,185,129,0.35),0_0_36px_rgba(16,185,129,0.36)]'
              : isFast
                ? 'border-sky-200/80 shadow-[inset_0_0_28px_rgba(56,189,248,0.38),0_0_32px_rgba(56,189,248,0.34)]'
                : 'border-sky-300/55 shadow-[inset_0_0_24px_rgba(56,189,248,0.25),0_0_26px_rgba(56,189,248,0.22)]'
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
                className="pointer-events-none absolute inset-0 rounded-full ring-2 ring-inset ring-sky-300/50 animate-pulse"
              />
            ) : null}

            {/* Holographic Scanline Sweep */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 overflow-hidden rounded-full"
            >
              <div className="h-1/2 w-full bg-gradient-to-b from-transparent via-cyan-300/18 to-transparent animate-miki-scan" />
            </div>

            {/* Inner Edge Vignette to Blend Seamlessly into Orb */}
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

      {/* Bottom hint line */}
      <p className="relative z-10 text-center text-xs text-slate-400">
        {hintText}
      </p>
    </section>
  );
}
