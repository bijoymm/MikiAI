import type { LlmProvider } from '../types/miki';

interface LlmStatusPanelProps {
  providers: LlmProvider[];
  onSelectPrimary: (id: string) => void;
}

export function LlmStatusPanel({
  providers,
  onSelectPrimary,
}: LlmStatusPanelProps) {
  return (
    <section className="miki-panel rounded-2xl p-4 flex flex-col justify-between h-full">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-wide text-slate-100">
          LLM Status
        </h2>
        <span className="text-[11px] text-slate-400">Click to set primary</span>
      </div>

      <div className="grid grid-cols-1 gap-1 flex-1 content-between">
        {providers.map((provider) => {
          const isOffline = provider.status === 'offline';
          const isConnected = provider.status === 'connected';
          const statusText = isOffline
            ? 'Offline'
            : provider.isPrimary
            ? 'Primary'
            : isConnected
            ? 'Online'
            : 'Standby';
          const dotColor = isOffline
            ? 'bg-slate-500'
            : isConnected
            ? 'bg-emerald-400'
            : 'bg-amber-400';
          const statusColor = isOffline
            ? 'text-slate-400'
            : provider.isPrimary
            ? 'text-sky-200'
            : isConnected
            ? 'text-emerald-300'
            : 'text-amber-300';

          return (
            <button
              key={provider.id}
              type="button"
              onClick={() => onSelectPrimary(provider.id)}
              className={`miki-panel-hover flex items-center justify-between gap-2.5 rounded-xl border px-2.5 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60 ${
                isOffline
                  ? 'border-slate-700/60 bg-[#0A1324]/40 opacity-75'
                  : provider.isPrimary
                  ? 'border-sky-400/55 bg-sky-400/14 shadow-[0_0_16px_rgba(56,189,248,0.14)]'
                  : 'border-sky-400/18 bg-[#0A1324]/75'
              }`}
            >
              <div className="flex items-center gap-2 min-w-0">
                <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} />
                <div className="min-w-0">
                  <div className="text-[11.5px] font-semibold leading-tight text-slate-100 whitespace-nowrap truncate">
                    {provider.name}
                  </div>
                  <div className="text-[10px] font-mono leading-tight text-slate-400 whitespace-nowrap truncate">
                    {provider.roleLabel ? `${provider.roleLabel} · ` : `${provider.host} · `}
                    {provider.contextWindow} ·{' '}
                    {isOffline
                      ? 'Unreachable'
                      : provider.latencyMs > 0
                        ? `${provider.latencyMs}ms`
                        : 'Not probed'}
                  </div>
                </div>
              </div>
              <span
                className={`shrink-0 font-mono text-[10px] font-semibold whitespace-nowrap ${statusColor}`}
              >
                {statusText}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
