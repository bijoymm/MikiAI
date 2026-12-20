import type { MemoryGrowthPoint } from '../types/miki';
import { buildLineChartPaths } from '../utils/mikiLogic';

interface MemoryInsightsProps {
  growth: MemoryGrowthPoint[];
  totalMemories: number;
  sessionTurns: number;
  openTasks: number;
  onOpenMemory: () => void;
}

export function MemoryInsights({
  growth,
  totalMemories,
  sessionTurns,
  openTasks,
  onOpenMemory,
}: MemoryInsightsProps) {
  const width = 320;
  const height = 66;
  const values = growth.map((g) => g.memories);
  const { linePath, areaPath, coords } = buildLineChartPaths(values, width, height, 8);

  return (
    <section className="miki-panel rounded-2xl p-4 flex flex-col justify-between h-full">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-wide text-slate-100">
          Memory Insights
        </h2>
        <button
          type="button"
          onClick={onOpenMemory}
          className="text-xs font-medium text-sky-300 hover:text-sky-200 transition-colors whitespace-nowrap"
        >
          Inspect
        </button>
      </div>

      {/* Mini Line Chart */}
      <div className="rounded-xl border border-sky-400/14 bg-[#060D1A]/70 p-2">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="h-[66px] w-full overflow-visible"
          role="img"
          aria-label={`Memory growth chart ending at ${totalMemories} memories`}
        >
          <defs>
            <linearGradient id="mikiMemoryGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(56, 189, 248, 0.32)" />
              <stop offset="100%" stopColor="rgba(56, 189, 248, 0.0)" />
            </linearGradient>
          </defs>
          <line x1="8" y1={height - 8} x2={width - 8} y2={height - 8} stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
          <path d={areaPath} fill="url(#mikiMemoryGrad)" />
          <path
            d={linePath}
            fill="none"
            stroke="#38BDF8"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          {coords.map((pt, idx) => (
            <circle
              key={idx}
              cx={pt.x}
              cy={pt.y}
              r={idx === coords.length - 1 ? 3.5 : 2}
              fill={idx === coords.length - 1 ? '#10B981' : '#38BDF8'}
            />
          ))}
        </svg>
        <div className="mt-1 flex items-center justify-between px-1 font-mono text-[10px] text-slate-400">
          {growth.map((pt) => (
            <span key={pt.label}>{pt.label}</span>
          ))}
        </div>
      </div>

      {/* Summary Stats */}
      <div className="mt-2.5 grid grid-cols-3 gap-2 pt-2 border-t border-sky-400/12 text-center">
        <div>
          <div className="font-mono text-base font-semibold tabular-nums text-sky-200">
            {totalMemories.toLocaleString()}
          </div>
          <div className="text-[11px] text-slate-400">Total Memories</div>
        </div>
        <div>
          <div className="font-mono text-base font-semibold tabular-nums text-emerald-300">
            {sessionTurns}
          </div>
          <div className="text-[11px] text-slate-400">Session Turns</div>
        </div>
        <div>
          <div className="font-mono text-base font-semibold tabular-nums text-slate-100">
            {openTasks}
          </div>
          <div className="text-[11px] text-slate-400">Tasks</div>
        </div>
      </div>
    </section>
  );
}
