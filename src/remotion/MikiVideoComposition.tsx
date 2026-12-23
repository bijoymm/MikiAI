import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { THEME_PALETTES, type VideoThemeKey } from '../services/videoStudio';

export interface MikiVideoCompositionProps {
  title?: string;
  subtitle?: string;
  badgeText?: string;
  theme?: VideoThemeKey;
  [key: string]: unknown;
}

export function MikiVideoComposition({
  title = 'MIKI AI Studio',
  subtitle = 'Voice-controlled motion rendering across Web & Desktop',
  badgeText = 'MIKI · STUDIO',
  theme = 'cyber',
}: MikiVideoCompositionProps) {
  const frame = useCurrentFrame();
  const { fps, width, height, durationInFrames } = useVideoConfig();
  const palette = THEME_PALETTES[theme] ?? THEME_PALETTES.cyber;

  const isPortrait = height > width;
  const minDim = Math.min(width, height);

  const intro = spring({
    frame,
    fps,
    config: { damping: 18, stiffness: 90, mass: 0.9 },
  });
  const fadeOut = interpolate(
    frame,
    [Math.max(0, durationInFrames - Math.round(fps * 0.6)), durationInFrames],
    [1, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );
  const subtitleProgress = interpolate(frame, [Math.round(fps * 0.35), Math.round(fps * 1.1)], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const orbitDeg = (frame / Math.max(1, fps)) * 18;
  const waveShift = (frame / Math.max(1, fps)) * 45;
  const progressPct = Math.min(100, (frame / Math.max(1, durationInFrames - 1)) * 100);

  const titleSize = Math.round(minDim * (isPortrait ? 0.088 : 0.082));
  const subtitleSize = Math.round(minDim * (isPortrait ? 0.036 : 0.03));
  const badgeSize = Math.max(14, Math.round(minDim * 0.02));
  const orbSize = Math.round(minDim * (isPortrait ? 0.34 : 0.28));

  return (
    <AbsoluteFill
      style={{
        background: `linear-gradient(145deg, ${palette.bgStart} 0%, ${palette.bgEnd} 100%)`,
        color: '#F8FAFC',
        fontFamily: '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif',
        overflow: 'hidden',
        opacity: fadeOut,
      }}
    >
      {/* Subtle tactical grid overlay */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          backgroundImage: `linear-gradient(to right, ${palette.primary}12 1px, transparent 1px), linear-gradient(to bottom, ${palette.primary}12 1px, transparent 1px)`,
          backgroundSize: `${Math.round(minDim * 0.065)}px ${Math.round(minDim * 0.065)}px`,
        }}
      />

      {/* Ambient radial glow */}
      <div
        style={{
          position: 'absolute',
          inset: '-15%',
          background: `radial-gradient(circle at 50% ${isPortrait ? '36%' : '42%'}, ${palette.glow} 0%, rgba(4,9,20,0) 58%)`,
        }}
      />

      {/* Centered content layout adapting smoothly to 16:9, 9:16, and 1:1 */}
      <div
        style={{
          position: 'relative',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          height: '100%',
          width: '100%',
          padding: `${Math.round(minDim * 0.08)}px`,
          textAlign: 'center',
          gap: `${Math.round(minDim * 0.036)}px`,
        }}
      >
        {/* Top pill badge */}
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: Math.round(badgeSize * 0.5),
            padding: `${Math.round(badgeSize * 0.45)}px ${Math.round(badgeSize * 1.1)}px`,
            borderRadius: 999,
            border: `1.5px solid ${palette.primary}66`,
            backgroundColor: 'rgba(10, 19, 36, 0.72)',
            fontFamily: '"JetBrains Mono", ui-monospace, monospace',
            fontSize: badgeSize,
            fontWeight: 700,
            letterSpacing: '0.18em',
            color: palette.primary,
            transform: `translateY(${interpolate(intro, [0, 1], [-18, 0])}px)`,
            opacity: intro,
          }}
        >
          <span
            style={{
              width: Math.round(badgeSize * 0.48),
              height: Math.round(badgeSize * 0.48),
              borderRadius: '50%',
              backgroundColor: palette.primary,
            }}
          />
          {badgeText}
        </div>

        {/* Procedural Vector Wave Core inside video */}
        <div
          style={{
            width: orbSize,
            height: orbSize,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            transform: `scale(${interpolate(intro, [0, 1], [0.84, 1])})`,
          }}
        >
          <svg viewBox="0 0 220 220" width="100%" height="100%">
            <circle
              cx="110"
              cy="110"
              r="102"
              fill="none"
              stroke={palette.primary}
              strokeOpacity="0.22"
              strokeWidth="1.5"
              strokeDasharray="4 10"
            />
            <g transform={`rotate(${orbitDeg} 110 110)`}>
              <circle
                cx="110"
                cy="110"
                r="92"
                fill="none"
                stroke={palette.primary}
                strokeOpacity="0.65"
                strokeWidth="2.4"
                strokeDasharray="96 42 28 36"
                strokeLinecap="round"
              />
            </g>
            <g transform={`rotate(${-orbitDeg * 0.7} 110 110)`}>
              <circle
                cx="110"
                cy="110"
                r="78"
                fill="none"
                stroke={palette.secondary}
                strokeOpacity="0.55"
                strokeWidth="1.8"
                strokeDasharray="24 22 52 24"
              />
            </g>
            <circle
              cx="110"
              cy="110"
              r="62"
              fill="rgba(6, 13, 26, 0.72)"
              stroke={palette.primary}
              strokeOpacity="0.48"
              strokeWidth="1.5"
            />
            {[0, 1, 2, 3, 4, 5, 6].map((idx) => {
              const barH = 18 + Math.abs(Math.sin((frame / fps) * 3.1 + idx * 0.85)) * 42;
              return (
                <rect
                  key={idx}
                  x={76 + idx * 11 - 2.6}
                  y={110 - barH / 2}
                  width="5.2"
                  height={barH}
                  rx="2.6"
                  fill={idx % 2 === 0 ? palette.primary : palette.secondary}
                  fillOpacity="0.92"
                />
              );
            })}
          </svg>
        </div>

        {/* Title */}
        <h1
          style={{
            margin: 0,
            maxWidth: '88%',
            fontSize: titleSize,
            fontWeight: 800,
            lineHeight: 1.08,
            letterSpacing: '-0.025em',
            color: '#F8FAFC',
            transform: `translateY(${interpolate(intro, [0, 1], [22, 0])}px)`,
            opacity: intro,
          }}
        >
          {title}
        </h1>

        {/* Subtitle */}
        {subtitle ? (
          <p
            style={{
              margin: 0,
              maxWidth: '78%',
              fontSize: subtitleSize,
              fontWeight: 400,
              lineHeight: 1.45,
              color: '#CBD5E1',
              opacity: subtitleProgress,
              transform: `translateY(${interpolate(subtitleProgress, [0, 1], [14, 0])}px)`,
            }}
          >
            {subtitle}
          </p>
        ) : null}

        {/* Subtle animated wave accent */}
        <svg
          viewBox="0 0 600 40"
          style={{
            width: isPortrait ? '74%' : '46%',
            height: Math.round(minDim * 0.045),
            marginTop: Math.round(minDim * 0.01),
            opacity: 0.72,
          }}
        >
          <path
            d={`M 0 20 Q ${150 + Math.sin(waveShift * 0.04) * 30} ${4 + Math.cos(waveShift * 0.05) * 10}, 300 20 T 600 20`}
            fill="none"
            stroke={palette.primary}
            strokeWidth="2.5"
            strokeLinecap="round"
          />
        </svg>
      </div>

      {/* Bottom slim progress rail */}
      <div
        style={{
          position: 'absolute',
          left: Math.round(width * 0.08),
          right: Math.round(width * 0.08),
          bottom: Math.round(height * 0.045),
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: Math.round(minDim * 0.02),
          fontFamily: '"JetBrains Mono", ui-monospace, monospace',
          fontSize: Math.max(12, Math.round(minDim * 0.016)),
          color: '#94A3B8',
        }}
      >
        <span>{`${width}×${height} · ${fps}fps`}</span>
        <div
          style={{
            flex: 1,
            height: Math.max(3, Math.round(minDim * 0.005)),
            borderRadius: 999,
            backgroundColor: 'rgba(148,163,184,0.2)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: `${progressPct.toFixed(1)}%`,
              height: '100%',
              backgroundColor: palette.primary,
            }}
          />
        </div>
        <span>{`${Math.round(progressPct)}%`}</span>
      </div>
    </AbsoluteFill>
  );
}
