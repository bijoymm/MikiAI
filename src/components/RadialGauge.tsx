import { computeGaugeGeometry } from '../utils/mikiLogic';

interface RadialGaugeProps {
  label: string;
  sublabel?: string;
  percent: number;
  size?: number;
  strokeWidth?: number;
  accent?: 'cyan' | 'emerald' | 'amber';
}

const ACCENT_MAP = {
  cyan: { stroke: '#38BDF8', glow: 'rgba(56,189,248,0.38)', text: 'text-sky-300' },
  emerald: { stroke: '#10B981', glow: 'rgba(16,185,129,0.38)', text: 'text-emerald-300' },
  amber: { stroke: '#F59E0B', glow: 'rgba(245,158,11,0.38)', text: 'text-amber-300' },
} as const;

export function RadialGauge({
  label,
  sublabel,
  percent,
  size = 96,
  strokeWidth = 7,
  accent = 'cyan',
}: RadialGaugeProps) {
  const radius = (size - strokeWidth * 2) / 2;
  const center = size / 2;
  const { circumference, dashOffset, safePercent } = computeGaugeGeometry(radius, percent);
  const colors = ACCENT_MAP[accent];

  return (
    <div className="flex flex-col items-center gap-1.5 min-w-0">
      <div className="relative" style={{ width: size, height: size }}>
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          role="img"
          aria-label={`${label}: ${safePercent}%`}
        >
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke="rgba(148, 163, 184, 0.14)"
            strokeWidth={strokeWidth}
          />
          <circle
            cx={center}
            cy={center}
            r={radius}
            fill="none"
            stroke={colors.stroke}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            style={{
              transition: 'stroke-dashoffset 550ms cubic-bezier(0.16, 1, 0.3, 1)',
              filter: `drop-shadow(0 0 6px ${colors.glow})`,
            }}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center">
          <span className={`font-mono font-semibold tabular-nums leading-none ${size < 80 ? 'text-sm' : 'text-lg'} text-slate-100`}>
            {safePercent}%
          </span>
        </div>
      </div>
      <div className="text-center leading-tight">
        <div className="text-xs font-medium text-slate-200 whitespace-nowrap">{label}</div>
        {sublabel ? (
          <div className="text-[11px] font-mono tabular-nums text-slate-400 whitespace-nowrap">
            {sublabel}
          </div>
        ) : null}
      </div>
    </div>
  );
}
