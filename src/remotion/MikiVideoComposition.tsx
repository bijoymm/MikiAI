import { AbsoluteFill, Audio, Img, Video, Sequence, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import {
  DEFAULT_VIDEO_SCENES,
  THEME_PALETTES,
  type VideoScene,
  type VideoThemeKey,
} from '../services/videoStudio';

export interface MikiVideoCompositionProps {
  title?: string;
  subtitle?: string;
  badgeText?: string;
  theme?: VideoThemeKey;
  scenes?: VideoScene[];
  voiceoverUrl?: string | null;
  musicUrl?: string | null;
  musicVolume?: number;
  enableCaptions?: boolean;
  muteAudio?: boolean;
  [key: string]: unknown;
}

export function MikiVideoComposition({
  title = 'Future of Smart Automation',
  subtitle = 'Turn any idea or topic into a crisp multi-scene MP4 motion video.',
  badgeText = 'TOPIC · STORY',
  theme = 'cyber',
  scenes,
  voiceoverUrl,
  musicUrl,
  musicVolume = 0.15,
  enableCaptions = true,
  muteAudio = false,
}: MikiVideoCompositionProps) {
  const frame = useCurrentFrame();
  const { fps, width, height, durationInFrames } = useVideoConfig();
  const palette = THEME_PALETTES[theme] ?? THEME_PALETTES.cyber;

  const activeScenes: VideoScene[] =
    Array.isArray(scenes) && scenes.length > 0
      ? scenes
      : [
          { ...DEFAULT_VIDEO_SCENES[0], headline: title, body: subtitle },
          ...DEFAULT_VIDEO_SCENES.slice(1),
        ];

  const sceneCount = activeScenes.length;
  // Dynamically slice total frames based on per-scene audio-driven durationInFrames when available
  const rawWeights = activeScenes.map((s) =>
    typeof s.durationInFrames === 'number' && s.durationInFrames > 0
      ? s.durationInFrames
      : Math.max(1, durationInFrames / sceneCount)
  );
  const weightSum = rawWeights.reduce((a, b) => a + b, 0) || 1;
  const sceneStarts: number[] = [];
  const sceneLengths: number[] = [];
  let cursor = 0;
  for (let i = 0; i < sceneCount; i++) {
    const len = Math.max(1, (rawWeights[i] / weightSum) * durationInFrames);
    sceneStarts.push(cursor);
    sceneLengths.push(len);
    cursor += len;
  }
  let sceneIdx = sceneCount - 1;
  for (let i = 0; i < sceneCount; i++) {
    if (frame < sceneStarts[i] + sceneLengths[i]) {
      sceneIdx = i;
      break;
    }
  }
  const framesPerScene = sceneLengths[sceneIdx];
  const localFrame = Math.max(0, frame - sceneStarts[sceneIdx]);
  const scene = activeScenes[sceneIdx];

  const isPortrait = height > width;
  const minDim = Math.min(width, height);
  const progressPct = Math.min(100, (frame / Math.max(1, durationInFrames - 1)) * 100);

  const enter = spring({
    frame: localFrame,
    fps,
    config: { damping: 16, stiffness: 100, mass: 0.85 },
  });
  const fadeIn = interpolate(localFrame, [0, Math.min(12, framesPerScene * 0.2)], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const fadeOut = interpolate(
    localFrame,
    [Math.max(0, framesPerScene - Math.min(12, framesPerScene * 0.2)), framesPerScene],
    [1, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );
  const sceneOpacity = Math.min(fadeIn, fadeOut);
  const kenBurns = interpolate(localFrame, [0, framesPerScene], [1.02, 1.12], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const kenPanX = interpolate(
    localFrame,
    [0, framesPerScene],
    sceneIdx % 2 === 0 ? [-14, 14] : [14, -14],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );

  const driftX = Math.sin((frame / Math.max(1, fps)) * 0.45) * 40;
  const driftY = Math.cos((frame / Math.max(1, fps)) * 0.35) * 26;

  const badgeSize = Math.max(14, Math.round(minDim * 0.02));
  const titleSize = Math.round(minDim * (isPortrait ? 0.088 : 0.082));
  const bodySize = Math.round(minDim * (isPortrait ? 0.036 : 0.03));
  const cardPad = Math.round(minDim * 0.032);

  if (scene.videoUrl) return (
    <AbsoluteFill style={{background:'#000'}}>
      <Sequence from={Math.round(sceneStarts[sceneIdx])} durationInFrames={Math.max(1,Math.round(framesPerScene))}>
        <Video src={scene.videoUrl} muted={!!muteAudio || !scene.clipAudio} style={{width:'100%',height:'100%',objectFit:'cover'}}/>
      </Sequence>
      {enableCaptions !== false && scene.caption && <div style={{position:'absolute',bottom:'7%',left:'7%',width:'86%',color:'white',
        textAlign:'center',fontSize:Math.min(width,height)*.039,background:'#000a',padding:'1.4%'}}>{scene.caption}</div>}
      {!muteAudio && voiceoverUrl && <Audio src={voiceoverUrl}/>}
      {!muteAudio && musicUrl && <Audio src={musicUrl} volume={musicVolume} loop/>}
    </AbsoluteFill>
  );
  return (
    <AbsoluteFill
      style={{
        background: `linear-gradient(145deg, ${palette.bgStart} 0%, ${palette.bgEnd} 100%)`,
        color: '#F8FAFC',
        fontFamily: '"Plus Jakarta Sans", system-ui, -apple-system, sans-serif',
        overflow: 'hidden',
      }}
    >
      {/* AI-generated visual frame (3D Pixar / Realistic) with smooth Ken Burns zoom & pan */}
      {scene.imageUrl ? (
        <AbsoluteFill style={{ opacity: sceneOpacity }}>
          <Img
            src={scene.imageUrl}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              transform: `scale(${kenBurns}) translateX(${kenPanX}px)`,
            }}
          />
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'linear-gradient(180deg, rgba(4,9,20,0.42) 0%, rgba(4,9,20,0.28) 45%, rgba(4,9,20,0.82) 100%)',
            }}
          />
        </AbsoluteFill>
      ) : (
        <div
          style={{
            position: 'absolute',
            inset: '-8%',
            backgroundImage: `linear-gradient(to right, ${palette.primary}14 1px, transparent 1px), linear-gradient(to bottom, ${palette.primary}14 1px, transparent 1px)`,
            backgroundSize: `${Math.round(minDim * 0.068)}px ${Math.round(minDim * 0.068)}px`,
            transform: `translate(${driftX * 0.25}px, ${driftY * 0.25}px) scale(${kenBurns})`,
          }}
        />
      )}

      {/* Dynamic dual ambient glows */}
      <div
        style={{
          position: 'absolute',
          width: width * 0.72,
          height: width * 0.72,
          borderRadius: '50%',
          left: `${18 + sceneIdx * 16}%`,
          top: `${-18 + driftY * 0.2}%`,
          background: `radial-gradient(circle, ${palette.glow} 0%, rgba(4,9,20,0) 64%)`,
        }}
      />
      <div
        style={{
          position: 'absolute',
          width: width * 0.56,
          height: width * 0.56,
          borderRadius: '50%',
          right: `${-8 + (sceneCount - sceneIdx) * 8}%`,
          bottom: '-22%',
          background: `radial-gradient(circle, ${palette.secondary}36 0%, rgba(4,9,20,0) 64%)`,
        }}
      />

      {/* Subtle floating bokeh particles */}
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
        const px = ((i * 19 + sceneIdx * 13) % 92) + 4;
        const py = ((i * 29 + frame * 0.14 + sceneIdx * 17) % 88) + 6;
        const size = Math.max(6, Math.round(minDim * (0.008 + (i % 3) * 0.004)));
        return (
          <div
            key={i}
            style={{
              position: 'absolute',
              left: `${px}%`,
              top: `${py}%`,
              width: size,
              height: size,
              borderRadius: '50%',
              backgroundColor: i % 2 === 0 ? palette.primary : palette.secondary,
              opacity: 0.24,
            }}
          />
        );
      })}

      {/* Top metadata bar */}
      <div
        style={{
          position: 'absolute',
          top: Math.round(height * 0.055),
          left: Math.round(width * 0.075),
          right: Math.round(width * 0.075),
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          fontFamily: '"JetBrains Mono", ui-monospace, monospace',
          fontSize: badgeSize,
          color: palette.primary,
          letterSpacing: '0.16em',
        }}
      >
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
            padding: `${Math.round(badgeSize * 0.38)}px ${Math.round(badgeSize * 0.9)}px`,
            borderRadius: 999,
            border: `1.5px solid ${palette.primary}66`,
            backgroundColor: 'rgba(6, 13, 26, 0.72)',
            fontWeight: 700,
          }}
        >
          {scene.label || badgeText}
        </span>
        <span style={{ color: '#94A3B8', fontWeight: 600 }}>
          {`0${sceneIdx + 1} / 0${sceneCount}`}
        </span>
      </div>

      {/* Active scene stage */}
      <div
        style={{
          position: 'relative',
          height: '100%',
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          alignItems: scene.visualKind === 'features' || scene.visualKind === 'timeline' ? 'stretch' : 'center',
          justifyContent: 'center',
          padding: `${Math.round(height * 0.14)}px ${Math.round(width * 0.09)}px`,
          opacity: sceneOpacity,
          transform: `translateY(${interpolate(enter, [0, 1], [28, 0])}px)`,
          textAlign: scene.visualKind === 'features' || scene.visualKind === 'timeline' ? 'left' : 'center',
          gap: Math.round(minDim * 0.032),
        }}
      >
        {scene.visualKind === 'stats' ? (
          <div
            style={{
              display: 'flex',
              flexDirection: isPortrait ? 'column' : 'row',
              alignItems: 'center',
              justifyContent: 'center',
              gap: Math.round(minDim * 0.06),
              width: '100%',
            }}
          >
            <div
              style={{
                padding: `${Math.round(minDim * 0.045)}px ${Math.round(minDim * 0.06)}px`,
                borderRadius: Math.round(minDim * 0.032),
                border: `2px solid ${palette.primary}66`,
                backgroundColor: 'rgba(6, 13, 26, 0.78)',
                boxShadow: `0 24px 64px -20px ${palette.glow}`,
                minWidth: Math.round(minDim * 0.38),
              }}
            >
              <div
                style={{
                  fontSize: Math.round(minDim * 0.16),
                  fontWeight: 900,
                  lineHeight: 1,
                  color: palette.primary,
                }}
              >
                {scene.accentMetric || '10×'}
              </div>
              <div
                style={{
                  marginTop: Math.round(minDim * 0.014),
                  fontFamily: '"JetBrains Mono", monospace',
                  fontSize: badgeSize,
                  fontWeight: 700,
                  letterSpacing: '0.16em',
                  color: '#CBD5E1',
                }}
              >
                {scene.accentLabel || 'KEY METRIC'}
              </div>
            </div>
            <div style={{ maxWidth: isPortrait ? '92%' : '52%', textAlign: isPortrait ? 'center' : 'left' }}>
              <h1 style={{ margin: 0, fontSize: Math.round(titleSize * 0.84), fontWeight: 800, lineHeight: 1.08 }}>
                {scene.headline}
              </h1>
              <p style={{ margin: `${Math.round(minDim * 0.02)}px 0 0`, fontSize: bodySize, color: '#CBD5E1', lineHeight: 1.45 }}>
                {scene.body}
              </p>
              {/* Animated rising data bars */}
              <div
                style={{
                  marginTop: Math.round(minDim * 0.03),
                  display: 'flex',
                  alignItems: 'flex-end',
                  justifyContent: isPortrait ? 'center' : 'flex-start',
                  gap: Math.round(minDim * 0.018),
                  height: Math.round(minDim * 0.1),
                }}
              >
                {[0.38, 0.56, 0.74, 0.62, 0.96].map((h, i) => (
                  <div
                    key={i}
                    style={{
                      width: Math.round(minDim * 0.042),
                      height: `${Math.round(h * 100 * enter)}%`,
                      borderRadius: 8,
                      background: `linear-gradient(180deg, ${palette.primary}, ${palette.secondary})`,
                    }}
                  />
                ))}
              </div>
            </div>
          </div>
        ) : scene.visualKind === 'features' ? (
          <>
            <div style={{ maxWidth: '90%' }}>
              <h1 style={{ margin: 0, fontSize: Math.round(titleSize * 0.86), fontWeight: 800, lineHeight: 1.08 }}>
                {scene.headline}
              </h1>
              <p style={{ margin: `${Math.round(minDim * 0.016)}px 0 0`, fontSize: bodySize, color: '#CBD5E1' }}>
                {scene.body}
              </p>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isPortrait ? '1fr' : 'repeat(3, 1fr)',
                gap: Math.round(minDim * 0.024),
                marginTop: Math.round(minDim * 0.018),
              }}
            >
              {(scene.bullets && scene.bullets.length > 0
                ? scene.bullets
                : ['Clear Concept', 'Focused Execution', 'Real Impact']
              ).map((bullet, idx) => {
                const cardEnter = spring({
                  frame: Math.max(0, localFrame - idx * 6),
                  fps,
                  config: { damping: 16, stiffness: 105 },
                });
                return (
                  <div
                    key={idx}
                    style={{
                      padding: cardPad,
                      borderRadius: Math.round(minDim * 0.024),
                      border: `1.5px solid ${palette.primary}44`,
                      backgroundColor: 'rgba(6, 13, 26, 0.78)',
                      transform: `translateY(${interpolate(cardEnter, [0, 1], [32, 0])}px)`,
                      opacity: cardEnter,
                    }}
                  >
                    <div
                      style={{
                        fontFamily: '"JetBrains Mono", monospace',
                        fontSize: Math.round(badgeSize * 1.15),
                        fontWeight: 800,
                        color: idx % 2 === 0 ? palette.primary : palette.secondary,
                      }}
                    >
                      {`0${idx + 1}`}
                    </div>
                    <div
                      style={{
                        marginTop: Math.round(minDim * 0.014),
                        fontSize: Math.round(bodySize * 1.06),
                        fontWeight: 700,
                        lineHeight: 1.32,
                        color: '#F8FAFC',
                      }}
                    >
                      {bullet}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : scene.visualKind === 'timeline' ? (
          <>
            <div>
              <h1 style={{ margin: 0, fontSize: Math.round(titleSize * 0.84), fontWeight: 800, lineHeight: 1.08 }}>
                {scene.headline}
              </h1>
              <p style={{ margin: `${Math.round(minDim * 0.014)}px 0 0`, fontSize: bodySize, color: '#CBD5E1' }}>
                {scene.body}
              </p>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: Math.round(minDim * 0.022), marginTop: Math.round(minDim * 0.014) }}>
              {(scene.bullets && scene.bullets.length > 0
                ? scene.bullets
                : ['Step 1: Start', 'Step 2: Build', 'Step 3: Launch']
              ).map((step, idx) => {
                const stepEnter = spring({
                  frame: Math.max(0, localFrame - idx * 8),
                  fps,
                  config: { damping: 16, stiffness: 105 },
                });
                return (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: Math.round(minDim * 0.024),
                      padding: `${Math.round(minDim * 0.02)}px ${Math.round(minDim * 0.028)}px`,
                      borderRadius: Math.round(minDim * 0.02),
                      border: `1.5px solid ${palette.primary}38`,
                      backgroundColor: 'rgba(6, 13, 26, 0.72)',
                      opacity: stepEnter,
                      transform: `translateX(${interpolate(stepEnter, [0, 1], [-36, 0])}px)`,
                    }}
                  >
                    <div
                      style={{
                        width: Math.round(minDim * 0.056),
                        height: Math.round(minDim * 0.056),
                        borderRadius: '50%',
                        background: `linear-gradient(135deg, ${palette.primary}, ${palette.secondary})`,
                        color: '#040914',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        fontWeight: 900,
                        fontSize: Math.round(bodySize * 0.96),
                        flexShrink: 0,
                      }}
                    >
                      {idx + 1}
                    </div>
                    <div style={{ fontSize: Math.round(bodySize * 1.1), fontWeight: 700, color: '#F8FAFC' }}>
                      {step}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        ) : scene.visualKind === 'cta' ? (
          <>
            <h1 style={{ margin: 0, maxWidth: '88%', fontSize: titleSize, fontWeight: 900, lineHeight: 1.06 }}>
              {scene.headline}
            </h1>
            <p style={{ margin: 0, maxWidth: '72%', fontSize: bodySize, color: '#CBD5E1', lineHeight: 1.45 }}>
              {scene.body}
            </p>
            <div
              style={{
                marginTop: Math.round(minDim * 0.02),
                padding: `${Math.round(minDim * 0.022)}px ${Math.round(minDim * 0.055)}px`,
                borderRadius: 999,
                background: `linear-gradient(90deg, ${palette.primary}, ${palette.secondary})`,
                color: '#040914',
                fontWeight: 800,
                fontSize: Math.round(bodySize * 0.96),
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                transform: `scale(${0.96 + Math.sin(localFrame * 0.14) * 0.025})`,
              }}
            >
              {badgeText}
            </div>
          </>
        ) : (
          /* HERO scene: kinetic topic typography with sleek horizontal accent bars */
          <>
            <div
              style={{
                width: Math.round(minDim * 0.16 * enter),
                height: Math.max(4, Math.round(minDim * 0.009)),
                borderRadius: 999,
                background: `linear-gradient(90deg, ${palette.primary}, ${palette.secondary})`,
              }}
            />
            <h1
              style={{
                margin: 0,
                maxWidth: '90%',
                fontSize: Math.round(titleSize * 1.12),
                fontWeight: 900,
                lineHeight: 1.06,
                letterSpacing: '-0.03em',
                color: '#F8FAFC',
              }}
            >
              {scene.headline}
            </h1>
            <p
              style={{
                margin: 0,
                maxWidth: '76%',
                fontSize: Math.round(bodySize * 1.08),
                fontWeight: 400,
                lineHeight: 1.45,
                color: '#CBD5E1',
              }}
            >
              {scene.body}
            </p>
          </>
        )}
      </div>

      {/* Synchronized bottom caption subtitle overlay */}
      {enableCaptions && (scene.caption || scene.body) ? (
        <div
          style={{
            position: 'absolute',
            left: Math.round(width * 0.09),
            right: Math.round(width * 0.09),
            bottom: Math.round(height * 0.1),
            display: 'flex',
            justifyContent: 'center',
            opacity: sceneOpacity,
          }}
        >
          <div
            style={{
              maxWidth: '92%',
              padding: `${Math.round(minDim * 0.012)}px ${Math.round(minDim * 0.026)}px`,
              borderRadius: Math.round(minDim * 0.016),
              backgroundColor: 'rgba(4, 9, 20, 0.78)',
              border: `1px solid ${palette.primary}38`,
              color: '#F8FAFC',
              fontSize: Math.max(16, Math.round(minDim * (isPortrait ? 0.032 : 0.026))),
              fontWeight: 600,
              lineHeight: 1.38,
              textAlign: 'center',
            }}
          >
            {scene.caption || scene.body}
          </div>
        </div>
      ) : null}

      {/* Stereo Audio Tracks: Voiceover (100%) + Background Music (15% default) */}
      {!muteAudio && voiceoverUrl ? <Audio src={voiceoverUrl} volume={1} /> : null}
      {!muteAudio && musicUrl ? (
        <Audio src={musicUrl} volume={Math.min(1, Math.max(0, musicVolume))} loop />
      ) : null}

      {/* Bottom slim scene-segmented timeline rail */}
      <div
        style={{
          position: 'absolute',
          left: Math.round(width * 0.075),
          right: Math.round(width * 0.075),
          bottom: Math.round(height * 0.05),
          display: 'flex',
          alignItems: 'center',
          gap: Math.round(minDim * 0.015),
          fontFamily: '"JetBrains Mono", ui-monospace, monospace',
          fontSize: Math.max(12, Math.round(minDim * 0.015)),
          color: '#94A3B8',
        }}
      >
        <span>{`${width}×${height} · ${fps}fps`}</span>
        <div style={{ flex: 1, display: 'flex', gap: 6 }}>
          {activeScenes.map((s, idx) => {
            const fill =
              idx < sceneIdx
                ? 100
                : idx > sceneIdx
                  ? 0
                  : Math.min(100, (localFrame / framesPerScene) * 100);
            return (
              <div
                key={s.id}
                style={{
                  flex: 1,
                  height: Math.max(4, Math.round(minDim * 0.006)),
                  borderRadius: 999,
                  backgroundColor: 'rgba(148,163,184,0.22)',
                  overflow: 'hidden',
                }}
              >
                <div style={{ width: `${fill.toFixed(1)}%`, height: '100%', backgroundColor: palette.primary }} />
              </div>
            );
          })}
        </div>
        <span>{`${Math.round(progressPct)}%`}</span>
      </div>
    </AbsoluteFill>
  );
}
