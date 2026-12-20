import type { NavSection, VoiceState } from '../types/miki';

interface AiCoreOverviewProps {
  memoryCount: number;
  activeAgentsCount: number;
  totalAgentsCount: number;
  connectedLlmsCount: number;
  voiceState: VoiceState;
  systemHealth: number;
  onNavigate: (section: NavSection) => void;
}

export function AiCoreOverview({
  memoryCount,
  activeAgentsCount,
  totalAgentsCount,
  connectedLlmsCount,
  voiceState,
  systemHealth,
  onNavigate,
}: AiCoreOverviewProps) {
  const rows: Array<{
    label: string;
    value: string;
    tone: 'emerald' | 'cyan' | 'slate';
    target: NavSection;
  }> = [
    { label: 'AI Core', value: 'Online', tone: 'emerald', target: 'ai-core' },
    { label: 'Memory', value: `${memoryCount.toLocaleString()} items`, tone: 'cyan', target: 'memory' },
    {
      label: 'Voice',
      value: voiceState === 'idle' ? 'Online' : voiceState.charAt(0).toUpperCase() + voiceState.slice(1),
      tone: voiceState === 'idle' ? 'emerald' : 'cyan',
      target: 'conversations',
    },
    {
      label: 'Agents',
      value: `${activeAgentsCount}/${totalAgentsCount} Running`,
      tone: 'cyan',
      target: 'agents',
    },
    { label: 'LLMs', value: `${connectedLlmsCount} Connected`, tone: 'emerald', target: 'ai-core' },
    {
      label: 'System',
      value: systemHealth >= 75 ? 'Optimal' : 'Elevated',
      tone: systemHealth >= 75 ? 'emerald' : 'cyan',
      target: 'command-center',
    },
  ];

  return (
    <section className="miki-panel rounded-2xl p-4 flex flex-col justify-between h-full">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-wide text-slate-100">
          AI Core Overview
        </h2>
        <span className="font-mono text-[11px] tabular-nums text-sky-300/85">
          {systemHealth}% health
        </span>
      </div>

      <div className="divide-y divide-sky-400/12 flex-1 flex flex-col justify-between">
        {rows.map((row) => (
          <button
            key={row.label}
            type="button"
            onClick={() => onNavigate(row.target)}
            className="flex w-full items-center justify-between gap-3 py-1.5 text-left transition-colors hover:text-sky-200 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/50 rounded-md"
          >
            <span className="text-xs font-medium text-slate-400">{row.label}</span>
            <span
              className={`font-mono text-xs font-medium tabular-nums ${
                row.tone === 'emerald' ? 'text-emerald-300' : 'text-sky-300'
              }`}
            >
              {row.value}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
