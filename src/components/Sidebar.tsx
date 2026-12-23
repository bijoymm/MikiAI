import {
  Activity,
  BookOpen,
  Bot,
  CalendarDays,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Cpu,
  Database,
  Film,
  FolderOpen,
  GitBranch,
  LayoutDashboard,
  MessageSquareText,
  Mic,
  MicOff,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { useState } from 'react';
import { QUICK_COMMANDS } from '../data/seedData';
import type { LlmProvider, MikiQuickCommand, NavSection, VoiceState } from '../types/miki';
import { getVoiceStatusText, NAV_ITEMS } from '../utils/mikiLogic';

interface SidebarProps {
  activeSection: NavSection;
  onSelectSection: (section: NavSection) => void;
  voiceState: VoiceState;
  onToggleVoice: () => void;
  focusMode: boolean;
  onToggleFocusMode: () => void;
  openTaskCount: number;
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
  isMutedByVoice?: boolean;
  providers?: LlmProvider[];
  onSelectPrimaryProvider?: (id: string) => void;
  onRunQuickCommand?: (command: MikiQuickCommand) => void;
  lastQuickCommandId?: string | null;
  localPcOnline?: boolean;
}

const SECTION_ICONS: Record<NavSection, typeof LayoutDashboard> = {
  'command-center': LayoutDashboard,
  'ai-core': Cpu,
  agents: Bot,
  tasks: CheckSquare,
  calendar: CalendarDays,
  memory: Database,
  conversations: MessageSquareText,
  'knowledge-base': BookOpen,
  'tools-skills': Wrench,
  workflows: GitBranch,
  'video-studio': Film,
};

const CMD_ICONS: Record<MikiQuickCommand['id'], typeof ShieldCheck> = {
  'security-audit': ShieldCheck,
  'sync-drive': RefreshCw,
  'open-folder': FolderOpen,
  'daily-summary': Sparkles,
};

const WAVE_HEIGHTS = [0.35, 0.72, 0.95, 0.55, 0.85, 0.45, 0.68];

export function Sidebar({
  activeSection,
  onSelectSection,
  voiceState,
  onToggleVoice,
  focusMode,
  onToggleFocusMode,
  openTaskCount,
  mobileOpen = false,
  onCloseMobile,
  isMutedByVoice = false,
  providers = [],
  onSelectPrimaryProvider,
  onRunQuickCommand,
  lastQuickCommandId = null,
  localPcOnline = false,
}: SidebarProps) {
  const isVoiceActive = voiceState !== 'idle';
  const [quickOpen, setQuickOpen] = useState(false);
  const [llmOpen, setLlmOpen] = useState(false);

  const content = (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-sky-400/20 bg-[#0A1324]/95 backdrop-blur-xl">
      {/* Brand Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-sky-400/15 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-sky-400/40 bg-sky-400/10 text-sky-300 shadow-[0_0_20px_rgba(56,189,248,0.22)]">
            <Activity className="h-4 w-4" />
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-sm tracking-wide text-slate-50 leading-tight whitespace-nowrap">
              MIKI
            </div>
            <div className="text-[10.5px] font-medium text-sky-300/80 whitespace-nowrap leading-tight">
              Command Center
            </div>
          </div>
        </div>
        {mobileOpen && onCloseMobile ? (
          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation menu"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-800/80 hover:text-slate-100 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        ) : null}
      </div>

      {/* Scrollable Navigation + Quick Commands + LLM Status */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2.5 space-y-3">
        {/* Primary Navigation */}
        <nav aria-label="Main navigation" className="space-y-0.5">
          {NAV_ITEMS.map((item) => {
            const Icon = SECTION_ICONS[item.id];
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onSelectSection(item.id);
                  onCloseMobile?.();
                }}
                aria-current={isActive ? 'page' : undefined}
                className={`group flex w-full items-center justify-between gap-2 rounded-xl px-2.5 py-1.5 text-[13px] font-medium transition-all duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60 ${
                  isActive
                    ? 'bg-sky-400/14 text-sky-200 border border-sky-400/35 shadow-[0_0_16px_rgba(56,189,248,0.12)]'
                    : 'border border-transparent text-slate-300/85 hover:bg-slate-800/50 hover:text-slate-100'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Icon
                    className={`h-3.5 w-3.5 shrink-0 ${
                      isActive ? 'text-sky-300' : 'text-slate-400 group-hover:text-sky-300'
                    }`}
                  />
                  <span className="truncate">{item.label}</span>
                </span>
                {item.id === 'tasks' && openTaskCount > 0 ? (
                  <span className="font-mono text-[10.5px] tabular-nums text-sky-300/90">
                    {openTaskCount}
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        {/* Sidebar Quick Commands */}
        {onRunQuickCommand ? (
          <div className="border-t border-sky-400/12 pt-2.5">
            <button
              type="button"
              onClick={() => setQuickOpen((v) => !v)}
              className="flex w-full items-center justify-between px-1.5 pb-1.5 text-[10.5px] font-mono font-semibold uppercase tracking-wider text-slate-400 hover:text-sky-200"
            >
              <span className="inline-flex items-center gap-1.5">
                <Zap className="h-3 w-3 text-sky-300" />
                Quick Commands
              </span>
              {quickOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            </button>
            {quickOpen ? (
              <div className="space-y-1">
                {QUICK_COMMANDS.map((cmd) => {
                  const Icon = CMD_ICONS[cmd.id];
                  const isDisabled = Boolean(cmd.requiresLocalPc && !localPcOnline);
                  const isRecent = lastQuickCommandId === cmd.id;
                  return (
                    <button
                      key={cmd.id}
                      type="button"
                      disabled={isDisabled}
                      onClick={() => onRunQuickCommand(cmd)}
                      title={isDisabled ? 'Requires Local PC bridge online' : cmd.subtitle}
                      className={`flex w-full items-center gap-2 rounded-lg border px-2 py-1.5 text-left transition-colors ${
                        isDisabled
                          ? 'cursor-not-allowed border-slate-700/50 bg-[#060D1A]/40 opacity-50'
                          : isRecent
                            ? 'border-emerald-400/45 bg-emerald-500/12 text-emerald-100'
                            : 'border-sky-400/15 bg-[#060D1A]/65 text-slate-200 hover:border-sky-400/35 hover:bg-sky-400/10'
                      }`}
                    >
                      <Icon
                        className={`h-3 w-3 shrink-0 ${
                          isDisabled ? 'text-slate-500' : isRecent ? 'text-emerald-300' : 'text-sky-300'
                        }`}
                      />
                      <span className="text-[11px] font-medium truncate flex-1">
                        {cmd.label}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Sidebar LLM Status & Control */}
        {providers.length > 0 && onSelectPrimaryProvider ? (
          <div className="border-t border-sky-400/12 pt-2.5">
            <button
              type="button"
              onClick={() => setLlmOpen((v) => !v)}
              className="flex w-full items-center justify-between px-1.5 pb-1.5 text-[10.5px] font-mono font-semibold uppercase tracking-wider text-slate-400 hover:text-sky-200"
            >
              <span className="inline-flex items-center gap-1.5">
                <Cpu className="h-3 w-3 text-emerald-300" />
                LLM Status
              </span>
              {llmOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
            </button>
            {llmOpen ? (
              <div className="space-y-1">
                {providers.map((provider) => {
                  const isOffline = provider.status === 'offline';
                  const isConnected = provider.status === 'connected';
                  const dotColor = isOffline
                    ? 'bg-slate-500'
                    : isConnected
                      ? 'bg-emerald-400'
                      : 'bg-amber-400';
                  const statusLabel = isOffline
                    ? 'Off'
                    : provider.isPrimary
                      ? 'Primary'
                      : isConnected
                        ? 'On'
                        : 'Standby';
                  const statusColor = isOffline
                    ? 'text-slate-500'
                    : provider.isPrimary
                      ? 'text-sky-200'
                      : isConnected
                        ? 'text-emerald-300'
                        : 'text-amber-300';

                  return (
                    <button
                      key={provider.id}
                      type="button"
                      onClick={() => onSelectPrimaryProvider(provider.id)}
                      title={`${provider.name} · ${provider.roleLabel ?? provider.host} — click to set primary`}
                      className={`flex w-full items-center justify-between gap-1.5 rounded-lg border px-2 py-1.5 text-left transition-colors ${
                        isOffline
                          ? 'border-slate-700/50 bg-[#060D1A]/35 opacity-70'
                          : provider.isPrimary
                            ? 'border-sky-400/50 bg-sky-400/15'
                            : 'border-sky-400/14 bg-[#060D1A]/65 hover:border-sky-400/35'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 min-w-0">
                        <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${dotColor}`} />
                        <span className="min-w-0">
                          <span className="block text-[10.5px] font-semibold leading-tight text-slate-100 truncate">
                            {provider.name}
                          </span>
                          <span className="block text-[9px] font-mono leading-tight text-slate-400 truncate">
                            {provider.roleLabel ?? provider.host}
                          </span>
                        </span>
                      </span>
                      <span className={`shrink-0 font-mono text-[9.5px] font-semibold ${statusColor}`}>
                        {statusLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Bottom-left Voice Status Widget */}
      <div className="p-2.5 border-t border-sky-400/15 shrink-0">
        <div className="rounded-2xl border border-sky-400/25 bg-[#0F1B2E]/90 p-2.5 shadow-[0_8px_24px_-12px_rgba(2,6,23,0.8)]">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onToggleVoice}
              aria-label={isVoiceActive ? 'Stop voice listening' : 'Start voice listening'}
              className={`relative flex h-9 w-9 shrink-0 items-center justify-center rounded-full border transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                isVoiceActive
                  ? 'border-sky-300 bg-sky-400/25 text-sky-100 shadow-[0_0_20px_rgba(56,189,248,0.45)]'
                  : 'border-sky-400/40 bg-sky-400/10 text-sky-300 hover:bg-sky-400/20'
              }`}
            >
              {isVoiceActive ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full border border-sky-300/70 animate-miki-ping-soft"
                />
              ) : null}
              {focusMode && !isVoiceActive ? (
                <MicOff className="h-4 w-4" />
              ) : (
                <Mic className="h-4 w-4" />
              )}
            </button>

            <div className="min-w-0 flex-1">
              <div
                className={`text-[11px] font-semibold truncate ${
                  isVoiceActive && isMutedByVoice ? 'text-amber-200' : 'text-slate-100'
                }`}
              >
                {isVoiceActive && isMutedByVoice
                  ? "MUTED ('Miki speak')"
                  : getVoiceStatusText(voiceState, focusMode)}
              </div>
              <div className="mt-1.5 flex h-4 items-end gap-0.5" aria-hidden="true">
                {WAVE_HEIGHTS.map((ratio, idx) => (
                  <span
                    key={idx}
                    className={`w-1 rounded-full transition-colors ${
                      isVoiceActive && isMutedByVoice
                        ? 'bg-amber-400/55'
                        : voiceState === 'speaking'
                          ? 'bg-emerald-400 animate-miki-wave'
                          : isVoiceActive
                            ? 'bg-sky-400 animate-miki-wave'
                            : 'bg-sky-400/35'
                    }`}
                    style={{
                      height: `${Math.round(ratio * 100)}%`,
                      animationDelay: `${idx * 0.11}s`,
                    }}
                  />
                ))}
              </div>
            </div>
          </div>

          <div className="mt-2 flex items-center justify-between pt-2 border-t border-sky-400/12">
            <span className="text-[11px] font-medium text-slate-300">Focus Mode</span>
            <button
              type="button"
              role="switch"
              aria-checked={focusMode}
              aria-label="Toggle Focus Mode"
              onClick={onToggleFocusMode}
              className={`relative inline-flex h-4.5 w-8 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                focusMode
                  ? 'border-emerald-400/60 bg-emerald-500/30'
                  : 'border-slate-600 bg-slate-800'
              }`}
            >
              <span
                className={`inline-block h-3 w-3 rounded-full bg-white transition-transform duration-200 ${
                  focusMode ? 'translate-x-3.5 bg-emerald-200' : 'translate-x-0.5 bg-slate-300'
                }`}
              />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );

  return (
    <>
      <div className="hidden lg:flex h-screen sticky top-0 shrink-0">{content}</div>

      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <button
            type="button"
            aria-label="Dismiss navigation drawer"
            className="fixed inset-0 bg-[#020617]/75 backdrop-blur-sm"
            onClick={onCloseMobile}
          />
          <div className="relative z-10 h-full">{content}</div>
        </div>
      ) : null}
    </>
  );
}
