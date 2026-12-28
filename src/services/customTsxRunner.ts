import { transform } from 'sucrase';
import { DEFAULT_VIDEO_SCENES, THEME_PALETTES } from './videoStudio';

export interface CustomTsxTemplate {
  id: string;
  label: string;
  description: string;
  code: string;
}

export interface CustomTsxCompileResult<TComponent = unknown> {
  ok: boolean;
  Component?: TComponent;
  exportName?: string;
  error?: string;
}

export interface PreparedCustomTsx {
  body: string;
  exportName: string;
}

export const CUSTOM_TSX_TEMPLATES: CustomTsxTemplate[] = [
  {
    id: 'kinetic-title',
    label: 'Kinetic Title',
    description: 'Animated hero headline with glowing orb backdrop and smooth spring entrance.',
    code: `import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

export default function KineticTitle({
  title = '',
  subtitle = '',
  badgeText = '',
}: {
  title?: string;
  subtitle?: string;
  badgeText?: string;
}) {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();

  const enter = spring({ frame, fps, config: { damping: 14, stiffness: 120 } });
  const subOpacity = interpolate(frame, [12, 32], [0, 1], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });
  const glowShift = Math.sin(frame / 18) * 36;
  const scale = interpolate(enter, [0, 1], [0.88, 1]);

  return (
    <AbsoluteFill
      style={{
        background: 'radial-gradient(circle at 50% 35%, #0c274d 0%, #030712 72%)',
        color: '#f8fafc',
        fontFamily: 'Inter, system-ui, sans-serif',
        justifyContent: 'center',
        alignItems: 'center',
        padding: Math.round(width * 0.08),
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          position: 'absolute',
          width: Math.round(height * 0.55),
          height: Math.round(height * 0.55),
          borderRadius: '9999px',
          background: 'radial-gradient(circle, rgba(56,189,248,0.28), rgba(139,92,246,0.12) 48%, transparent 72%)',
          transform: \`translate(\${glowShift}px, \${-glowShift * 0.4}px)\`,
          filter: 'blur(24px)',
        }}
      />

      <div
        style={{
          position: 'relative',
          textAlign: 'center',
          transform: \`scale(\${scale})\`,
          opacity: enter,
          maxWidth: Math.round(width * 0.8),
        }}
      >
        <div
          style={{
            display: 'inline-block',
            fontSize: Math.max(14, Math.round(width * 0.015)),
            letterSpacing: '0.24em',
            textTransform: 'uppercase',
            color: '#7dd3fc',
            marginBottom: 20,
            fontWeight: 700,
          }}
        >
          {badgeText}
        </div>
        <h1
          style={{
            fontSize: Math.max(36, Math.round(width * 0.062)),
            lineHeight: 1.08,
            fontWeight: 800,
            margin: 0,
            letterSpacing: '-0.03em',
          }}
        >
          {title}
        </h1>
        <p
          style={{
            marginTop: 22,
            fontSize: Math.max(18, Math.round(width * 0.022)),
            lineHeight: 1.5,
            color: '#cbd5e1',
            opacity: subOpacity,
          }}
        >
          {subtitle}
        </p>
      </div>
    </AbsoluteFill>
  );
}`,
  },
  {
    id: 'neon-stats',
    label: 'Stats Card',
    description: 'Animated metric counters and progress bar layout for explainer videos.',
    code: `import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';

export default function NeonStatsScene({
  title = 'Metrics',
  metrics = [],
}: {
  title?: string;
  metrics?: Array<{ label: string; value: number; color?: string }>;
}) {
  const frame = useCurrentFrame();
  const { fps, width } = useVideoConfig();

  return (
    <AbsoluteFill
      style={{
        background: 'linear-gradient(135deg, #020617 0%, #0a1628 100%)',
        color: '#f8fafc',
        fontFamily: 'Inter, system-ui, sans-serif',
        justifyContent: 'center',
        padding: Math.round(width * 0.09),
      }}
    >
      <div style={{ fontSize: Math.round(width * 0.015), letterSpacing: '0.2em', color: '#38bdf8', fontWeight: 700, marginBottom: 12 }}>
        METRICS
      </div>
      <h2 style={{ fontSize: Math.round(width * 0.048), fontWeight: 800, margin: '0 0 42px 0' }}>
        {title}
      </h2>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
      {metrics.length === 0 && <p>Add metrics to preview this card.</p>}
      {metrics.map((m, idx) => {
          const p = spring({ frame: Math.max(0, frame - idx * 8), fps, config: { damping: 16 } });
          const pct = Math.round(interpolate(p, [0, 1], [0, Math.max(0, Math.min(100, m.value))]));
          return (
            <div key={m.label}>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 10, fontSize: Math.round(width * 0.022), fontWeight: 600 }}>
                <span>{m.label}</span>
                <span style={{ color: m.color }}>{pct}%</span>
              </div>
              <div style={{ height: 18, borderRadius: 999, background: 'rgba(148,163,184,0.16)', overflow: 'hidden' }}>
                <div style={{ height: '100%', width: \`\${pct}%\`, borderRadius: 999, background: m.color }} />
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
}`,
  },
  {
    id: 'story-slides',
    label: 'Story Slides',
    description: 'Uses your current Video Studio scenes array with smooth Sequence transitions.',
    code: `import { AbsoluteFill, Sequence, interpolate, useCurrentFrame, useVideoConfig } from 'remotion';

export default function StorySlides({ scenes = [] }: { scenes?: Array<{ label: string; headline: string; body: string }> }) {
  const { durationInFrames, width } = useVideoConfig();
  const slideLen = Math.max(15, Math.floor(durationInFrames / Math.max(1, scenes.length)));

  return (
    <AbsoluteFill style={{ background: '#050b16', fontFamily: 'Inter, system-ui, sans-serif' }}>
      {scenes.length === 0 && <p style={{ margin: 'auto', color: '#cbd5e1' }}>Add a scene to preview slides.</p>}
      {scenes.map((scene, idx) => (
        <Sequence key={idx} from={idx * slideLen} durationInFrames={slideLen}>
          <SlideCard scene={scene} index={idx} total={scenes.length} width={width} slideLen={slideLen} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
}

function SlideCard({
  scene,
  index,
  total,
  width,
  slideLen,
}: {
  scene: { label: string; headline: string; body: string };
  index: number;
  total: number;
  width: number;
  slideLen: number;
}) {
  const frame = useCurrentFrame();
  const opacity = interpolate(frame, [0, 10, slideLen - 10, slideLen], [0, 1, 1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  });
  const y = interpolate(frame, [0, 14], [28, 0], { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' });

  return (
    <AbsoluteFill
      style={{
        justifyContent: 'center',
        padding: Math.round(width * 0.1),
        color: '#f8fafc',
        opacity,
        background: index % 2 === 0
          ? 'linear-gradient(145deg, #061224 0%, #0f172a 100%)'
          : 'linear-gradient(145deg, #130b2e 0%, #050b16 100%)',
      }}
    >
      <div style={{ transform: \`translateY(\${y}px)\` }}>
        <div style={{ fontSize: Math.round(width * 0.015), letterSpacing: '0.2em', color: '#38bdf8', fontWeight: 700, marginBottom: 14 }}>
          {String(index + 1).padStart(2, '0')} / {total} · {scene.label}
        </div>
        <h2 style={{ fontSize: Math.round(width * 0.056), lineHeight: 1.1, fontWeight: 800, margin: '0 0 18px 0' }}>
          {scene.headline}
        </h2>
        <p style={{ fontSize: Math.round(width * 0.023), lineHeight: 1.5, color: '#cbd5e1', maxWidth: '82%' }}>
          {scene.body}
        </p>
      </div>
    </AbsoluteFill>
  );
}`,
  },
];

const BLOCKED_PATTERN = /\b(import\s*\(|require\s*\(|eval\b|mikiDesktop\b|new\s+Function\b|__proto__|prototype\s*\.|constructor\s*\()/;

/** Compile an ordinary module, preserving import aliases, types and named helpers. */
export function transpileIsolatedVideoCode(rawCode: string) {
  if (!rawCode.trim()) throw Error('Enter a React or Remotion component.');
  if (rawCode.length > 256 * 1024) throw Error('Scene code exceeds 256 KB.');
  const source = /\bexport\s/.test(rawCode)
    ? rawCode
    : `${rawCode}\nexport default ${prepareCustomTsxSource(rawCode).exportName || 'VideoCode'};`;
  return transform(source, { transforms: ['typescript', 'jsx', 'imports'], jsxRuntime: 'classic', production: true }).code;
}

/**
 * Strips static ES import statements and normalizes an exported React/Remotion
 * component so sucrase can transpile it cleanly inside a sandboxed factory.
 */
export function prepareCustomTsxSource(rawCode: string): PreparedCustomTsx {
  let code = String(rawCode || '').trim();
  // Remove multi-line and single-line ES imports
  code = code.replace(/^\s*import\s+[\s\S]*?\s+from\s+['"][^'"]+['"];?\s*$/gm, '');
  code = code.replace(/^\s*import\s+['"][^'"]+['"];?\s*$/gm, '');

  // Case 1: export default function Name(...)
  const defaultFnMatch = code.match(/\bexport\s+default\s+function\s+([A-Za-z_][A-Za-z0-9_]*)\b/);
  if (defaultFnMatch) {
    const name = defaultFnMatch[1];
    code = code.replace(/\bexport\s+default\s+function\b/, 'function');
    return { body: `${code}\nreturn ${name};`, exportName: name };
  }

  // Case 2: export default class Name
  const defaultClassMatch = code.match(/\bexport\s+default\s+class\s+([A-Za-z_][A-Za-z0-9_]*)\b/);
  if (defaultClassMatch) {
    const name = defaultClassMatch[1];
    code = code.replace(/\bexport\s+default\s+class\b/, 'class');
    return { body: `${code}\nreturn ${name};`, exportName: name };
  }

  // Case 3: export default <expr>
  if (/\bexport\s+default\s+/.test(code)) {
    code = code.replace(/\bexport\s+default\s+/, 'const __MikiCustomScene = ');
    return { body: `${code}\nreturn __MikiCustomScene;`, exportName: '__MikiCustomScene' };
  }

  // Case 4: named export (export const Foo = ... / export function Foo)
  const namedExportMatch = code.match(/\bexport\s+(?:const|let|var|function|class)\s+([A-Z][A-Za-z0-9_]*)\b/);
  code = code.replace(/^\s*export\s+(?=(?:const|let|var|function|class)\b)/gm, '');
  if (namedExportMatch) {
    const name = namedExportMatch[1];
    return { body: `${code}\nreturn ${name};`, exportName: name };
  }

  // Case 5: bare capitalized component declaration
  const bareMatch = code.match(/^\s*(?:function|const)\s+([A-Z][A-Za-z0-9_]*)\b/m);
  if (bareMatch) {
    const name = bareMatch[1];
    return { body: `${code}\nreturn ${name};`, exportName: name };
  }

  return { body: code, exportName: '' };
}

/**
 * Pure transpilation step (unit-testable in Node without React/DOM).
 */
export function transpileCustomTsx(rawCode: string): {
  ok: boolean;
  jsCode?: string;
  exportName?: string;
  error?: string;
} {
  const trimmed = String(rawCode || '').trim();
  if (!trimmed) {
    return { ok: false, error: 'Custom TSX code is empty.' };
  }
  if (trimmed.length > 65_536) {
    return { ok: false, error: 'Custom TSX exceeds 64 KB limit.' };
  }
  if (BLOCKED_PATTERN.test(trimmed)) {
    return {
      ok: false,
      error: 'Unsafe dynamic import/eval/require calls are blocked in the live sandbox.',
    };
  }

  const prepared = prepareCustomTsxSource(trimmed);
  if (!prepared.exportName) {
    return {
      ok: false,
      error: 'Export a React component (e.g. `export default function MyScene() { ... }`).',
    };
  }

  try {
    const out = transform(prepared.body, {
      transforms: ['typescript', 'jsx'],
      jsxRuntime: 'classic',
      production: true,
    });
    return { ok: true, jsCode: out.code, exportName: prepared.exportName };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'TSX syntax error.',
    };
  }
}

/**
 * Compiles user-provided Remotion TSX into a live React component inside a
 * limited scope. This is not a security sandbox for untrusted code.
 */
export function compileCustomRemotionTsx<TComponent = unknown>(
  rawCode: string,
  runtimeScope: Record<string, unknown>,
): CustomTsxCompileResult<TComponent> {
  const transpiled = transpileCustomTsx(rawCode);
  if (!transpiled.ok || !transpiled.jsCode) {
    return { ok: false, error: transpiled.error || 'Compilation failed.' };
  }

  const mergedScope: Record<string, unknown> = {
    THEME_PALETTES,
    DEFAULT_VIDEO_SCENES,
    ...runtimeScope,
  };

  // Best effort only. Run trusted code only. Strict mode forbids an 'eval' parameter.
  const shadowedNames = [
    'window',
    'document',
    'fetch',
    'XMLHttpRequest',
    'WebSocket',
    'localStorage',
    'sessionStorage',
    'indexedDB',
    'globalThis',
    'process',
    'require',
    'module',
    'exports',
    'mikiDesktop',
    'Function',
  ];

  const paramNames = [...Object.keys(mergedScope), ...shadowedNames];
  const paramValues = [
    ...Object.values(mergedScope),
    ...shadowedNames.map(() => undefined),
  ];

  try {
    const factory = new Function(...paramNames, `"use strict";\n${transpiled.jsCode}`);
    const result = factory(...paramValues);
    if (typeof result !== 'function') {
      return {
        ok: false,
        error: `Expected "${transpiled.exportName}" to be a React component function.`,
      };
    }
    return {
      ok: true,
      Component: result as TComponent,
      exportName: transpiled.exportName,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Runtime error while initializing component.',
    };
  }
}
