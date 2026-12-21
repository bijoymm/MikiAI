import { Bot } from 'lucide-react';
import type { AgentInfo } from '../types/miki';

interface ActiveAgentsGridProps {
  agents: AgentInfo[];
  onToggleAgent: (id: string) => void;
  onViewAll: () => void;
  compact?: boolean;
}

const MINI_BARS = [0.4, 0.85, 0.55, 1, 0.65];

export function ActiveAgentsGrid({
  agents,
  onToggleAgent,
  onViewAll,
  compact = false,
}: ActiveAgentsGridProps) {
  return (
    <section className={`miki-panel rounded-2xl flex flex-col h-full ${compact ? 'p-3' : 'p-4'}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-wide text-slate-100">
          Active Agents
        </h2>
        <button
          type="button"
          onClick={onViewAll}
          className="text-xs font-medium text-sky-300 hover:text-sky-200 transition-colors whitespace-nowrap"
        >
          Manage all
        </button>
      </div>

      <div
        className={`grid gap-1.5 flex-1 ${
          compact ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 2xl:grid-cols-3 gap-2'
        }`}
      >
        {agents.map((agent) => {
          const isActive = agent.status === 'active';
          const shortName = compact ? agent.name.replace(/\s+Agent$/i, '') : agent.name;
          return (
            <button
              key={agent.id}
              type="button"
              onClick={() => onToggleAgent(agent.id)}
              aria-label={`${agent.name} — ${isActive ? 'Working' : 'Inactive'}. Click to toggle.`}
              className={`miki-panel-hover group flex flex-col justify-between rounded-xl border text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60 ${
                compact ? 'px-2.5 py-2' : 'px-3 py-2.5'
              } ${
                isActive
                  ? 'border-emerald-400/50 bg-[#0D1E35] shadow-[0_0_16px_rgba(52,211,153,0.12)]'
                  : 'border-slate-700/55 bg-[#0A1324]/35 opacity-65 hover:opacity-95'
              }`}
            >
              <div className="flex items-center justify-between gap-1 mb-1">
                <div className="flex items-center gap-1 min-w-0">
                  <Bot
                    className={`h-3 w-3 shrink-0 ${
                      isActive ? 'text-emerald-300' : 'text-slate-500'
                    }`}
                  />
                  <span className="text-[11px] font-semibold text-slate-100 truncate">
                    {shortName}
                  </span>
                </div>
                <span
                  className={`shrink-0 rounded-full border px-1.5 py-0.5 font-mono text-[8.5px] font-semibold leading-none ${
                    isActive
                      ? 'border-emerald-400/45 bg-emerald-500/20 text-emerald-300'
                      : 'border-slate-600/60 bg-slate-800/70 text-slate-500'
                  }`}
                >
                  {isActive ? 'Live' : 'Idle'}
                </span>
              </div>

              <div className="flex items-end justify-between gap-1.5">
                <span className="text-[10px] leading-tight text-slate-400 truncate">
                  {isActive ? agent.currentTask : agent.role}
                </span>
                <div className="flex h-3 items-end gap-0.5 shrink-0" aria-hidden="true">
                  {MINI_BARS.map((ratio, idx) => (
                    <span
                      key={idx}
                      className={`w-0.5 rounded-full ${
                        isActive ? 'bg-sky-400 animate-miki-wave' : 'bg-slate-600'
                      }`}
                      style={{
                        height: `${Math.round(ratio * 100)}%`,
                        animationDelay: `${((agent.waveSeed + idx) % 6) * 0.14}s`,
                      }}
                    />
                  ))}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
