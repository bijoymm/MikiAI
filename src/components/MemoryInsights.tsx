import type { MemoryGrowthPoint } from '../types/miki';
import { buildLineChartPaths } from '../utils/mikiLogic';

interface MemoryInsightsProps {
  growth: MemoryGrowthPoint[];
  totalMemories: number;
  sessionTurns: number;
  openTasks: number;
  onOpenMemory: () => void;
  compact?: boolean;
}

export function MemoryInsights({
  growth,
  totalMemories,
  sessionTurns,
  openTasks,
  onOpenMemory,
  compact = false,
}: MemoryInsightsProps) {
  const width = 320;
  const height = compact ? 38 : 54;
  const values = growth.map((g) => g.memories);
  const { linePath, areaPath, coords } = buildLineChartPaths(values, width, height, 6);

  return (
    <section className={`miki-panel rounded-2xl flex flex-col justify-between shrink-0 ${compact ? 'p-3' : 'p-3.5'}`}>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-wide text-slate-100">
          Memory Insights
        </h2>
        <button
          type="button"
          onClick={onOpenMemory}
          className="text-[11px] font-medium text-sky-300 hover:text-sky-200 transition-colors whitespace-nowrap"
        >
          Inspect
        </button>
      </div>

      {/* Compact Mini Line Chart (or clean empty state when no history exists) */}
      <div className="rounded-lg border border-sky-400/14 bg-[#060D1A]/70 px-2 py-1">
        {growth.length === 0 ? (
          <div className={`${compact ? 'h-[44px]' : 'h-[56px]'} flex items-center justify-center font-mono text-[10px] text-slate-500`}>
            No memory history yet
          </div>
        ) : (
          <>
            <svg
              viewBox={`0 0 ${width} ${height}`}
              className={`${compact ? 'h-[38px]' : 'h-[50px]'} w-full overflow-visible`}
              role="img"
              aria-label={`Memory growth chart ending at ${totalMemories} memories`}
            >
              <defs>
                <linearGradient id="mikiMemoryGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="rgba(56, 189, 248, 0.32)" />
                  <stop offset="100%" stopColor="rgba(56, 189, 248, 0.0)" />
                </linearGradient>
              </defs>
              <line x1="6" y1={height - 6} x2={width - 6} y2={height - 6} stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
              <path d={areaPath} fill="url(#mikiMemoryGrad)" />
              <path
                d={linePath}
                fill="none"
                stroke="#38BDF8"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {coords.map((pt, idx) => (
                <circle
                  key={idx}
                  cx={pt.x}
                  cy={pt.y}
                  r={idx === coords.length - 1 ? 3 : 1.8}
                  fill={idx === coords.length - 1 ? '#10B981' : '#38BDF8'}
                />
              ))}
            </svg>
            <div className="flex items-center justify-between px-0.5 font-mono text-[9px] text-slate-500 leading-none">
              {growth.map((pt) => (
                <span key={pt.label}>{pt.label}</span>
              ))}
            </div>
          </>
        )}
      </div>

      {/* Compact Single-Row Summary Stats */}
      <div className="mt-2 grid grid-cols-3 gap-1.5 pt-1.5 border-t border-sky-400/12 text-center">
        <div>
          <div className="font-mono text-sm font-semibold tabular-nums text-sky-200 leading-tight">
            {totalMemories.toLocaleString()}
          </div>
          <div className="text-[10px] text-slate-400 leading-tight">Memories</div>
        </div>
        <div>
          <div className="font-mono text-sm font-semibold tabular-nums text-emerald-300 leading-tight">
            {sessionTurns}
          </div>
          <div className="text-[10px] text-slate-400 leading-tight">Turns</div>
        </div>
        <div>
          <div className="font-mono text-sm font-semibold tabular-nums text-slate-100 leading-tight">
            {openTasks}
          </div>
          <div className="text-[10px] text-slate-400 leading-tight">Tasks</div>
        </div>
      </div>
    </section>
  );
}
