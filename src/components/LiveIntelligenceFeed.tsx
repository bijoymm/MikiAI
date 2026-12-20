import { useState } from 'react';
import type { IntelligenceLog, LogSeverity } from '../types/miki';
import { filterLogs } from '../utils/mikiLogic';

interface LiveIntelligenceFeedProps {
  logs: IntelligenceLog[];
  onClearRead?: () => void;
}

const SEVERITY_STYLE: Record<LogSeverity, string> = {
  OK: 'text-emerald-300 bg-emerald-500/14 border-emerald-400/30',
  INFO: 'text-sky-300 bg-sky-500/14 border-sky-400/30',
  WARN: 'text-amber-300 bg-amber-500/14 border-amber-400/30',
};

const FILTERS: Array<'ALL' | LogSeverity> = ['ALL', 'OK', 'INFO', 'WARN'];

export function LiveIntelligenceFeed({ logs }: LiveIntelligenceFeedProps) {
  const [severityFilter, setSeverityFilter] = useState<'ALL' | LogSeverity>('ALL');
  const visibleLogs = filterLogs(logs, severityFilter);

  return (
    <section className="miki-panel rounded-2xl p-4 flex flex-col h-full max-h-[252px]">
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-wide text-slate-100 whitespace-nowrap">
          Intelligence Feed
        </h2>
        <div className="flex items-center gap-0.5 rounded-lg bg-[#060D1A]/80 p-0.5 border border-sky-400/15 shrink-0">
          {FILTERS.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setSeverityFilter(key)}
              className={`rounded-md px-1.5 py-0.5 font-mono text-[10px] font-semibold transition-colors whitespace-nowrap ${
                severityFilter === key
                  ? 'bg-sky-400/20 text-sky-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {key}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto space-y-1.5 pr-1">
        {visibleLogs.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-400">
            No events matching {severityFilter}.
          </div>
        ) : (
          visibleLogs.map((entry) => (
            <article
              key={entry.id}
              className="rounded-xl border border-sky-400/12 bg-[#0A1324]/70 px-2.5 py-2 transition-colors hover:border-sky-400/28"
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold leading-none ${SEVERITY_STYLE[entry.severity]}`}
                  >
                    {entry.severity}
                  </span>
                  <span className="text-xs font-medium text-slate-200 truncate">
                    {entry.source}
                  </span>
                </div>
                <span className="font-mono text-[11px] tabular-nums text-slate-400 shrink-0">
                  {entry.timestamp}
                </span>
              </div>
              <p className="text-xs leading-relaxed text-slate-300/90">
                {entry.message}
              </p>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
