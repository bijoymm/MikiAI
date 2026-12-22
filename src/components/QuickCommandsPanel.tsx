import { FolderOpen, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { QUICK_COMMANDS } from '../data/seedData';
import type { MikiQuickCommand } from '../types/miki';

interface QuickCommandsPanelProps {
  onRunCommand: (command: MikiQuickCommand) => void;
  lastRunId: string | null;
  localPcOnline?: boolean;
}

const CMD_ICONS: Record<MikiQuickCommand['id'], typeof ShieldCheck> = {
  'security-audit': ShieldCheck,
  'sync-drive': RefreshCw,
  'open-folder': FolderOpen,
  'daily-summary': Sparkles,
};

export function QuickCommandsPanel({
  onRunCommand,
  lastRunId,
  localPcOnline = true,
}: QuickCommandsPanelProps) {
  return (
    <section className="miki-panel rounded-2xl p-4 flex flex-col h-full">
      <div className="mb-2.5 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-wide text-slate-100">
          Quick Commands
        </h2>
        <span className="text-[11px] text-slate-400">One-click</span>
      </div>

      <div className="grid grid-cols-1 gap-1.5 flex-1 content-between">
        {QUICK_COMMANDS.map((cmd) => {
          const Icon = CMD_ICONS[cmd.id];
          const isRecent = lastRunId === cmd.id;
          const isDisabled = Boolean(cmd.requiresLocalPc && !localPcOnline);
          return (
            <button
              key={cmd.id}
              type="button"
              disabled={isDisabled}
              aria-disabled={isDisabled}
              onClick={() => onRunCommand(cmd)}
              className={`flex w-full items-center gap-2.5 rounded-xl border px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60 ${
                isDisabled
                  ? 'cursor-not-allowed border-slate-700/60 bg-[#0A1324]/40 opacity-55'
                  : isRecent
                  ? 'miki-panel-hover border-emerald-400/45 bg-emerald-500/10'
                  : 'miki-panel-hover border-sky-400/22 bg-[#0A1324]/80 hover:bg-sky-400/10'
              }`}
            >
              <div
                className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border ${
                  isDisabled
                    ? 'border-slate-700 bg-slate-800/70 text-slate-500'
                    : isRecent
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                    : 'border-sky-400/25 bg-sky-400/10 text-sky-300'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold leading-tight text-slate-100">
                  {cmd.label}
                </div>
                <div className="text-[10.5px] leading-tight text-slate-400 mt-0.5">
                  {isDisabled
                    ? 'Requires Local PC'
                    : isRecent
                    ? cmd.id === 'security-audit' || cmd.id === 'sync-drive'
                      ? 'Not connected — logged in feed'
                      : 'Dispatched to live feed'
                    : cmd.subtitle}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </section>
  );
}
