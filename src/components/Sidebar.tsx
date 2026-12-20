import {
  Activity,
  BookOpen,
  Bot,
  CalendarDays,
  CheckSquare,
  Cpu,
  Database,
  GitBranch,
  LayoutDashboard,
  MessageSquareText,
  Mic,
  MicOff,
  Wrench,
  X,
} from 'lucide-react';
import type { NavSection, VoiceState } from '../types/miki';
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
}: SidebarProps) {
  const isVoiceActive = voiceState !== 'idle';

  const content = (
    <aside className="flex h-full w-64 shrink-0 flex-col border-r border-sky-400/20 bg-[#0A1324]/95 backdrop-blur-xl">
      {/* Brand Header */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-sky-400/15">
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-sky-400/40 bg-sky-400/10 text-sky-300 shadow-[0_0_20px_rgba(56,189,248,0.22)]">
            <Activity className="h-4.5 w-4.5" />
          </div>
          <div className="min-w-0">
            <div className="font-semibold text-base tracking-wide text-slate-50 leading-tight whitespace-nowrap">
              MIKI
            </div>
            <div className="text-[11px] font-medium text-sky-300/80 whitespace-nowrap leading-tight">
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

      {/* Primary Navigation */}
      <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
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
              className={`group flex w-full items-center justify-between gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition-all duration-150 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60 ${
                isActive
                  ? 'bg-sky-400/14 text-sky-200 border border-sky-400/35 shadow-[0_0_18px_rgba(56,189,248,0.12)]'
                  : 'border border-transparent text-slate-300/85 hover:bg-slate-800/50 hover:text-slate-100'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`h-4 w-4 shrink-0 ${
                    isActive ? 'text-sky-300' : 'text-slate-400 group-hover:text-sky-300'
                  }`}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'tasks' && openTaskCount > 0 ? (
                <span className="font-mono text-[11px] tabular-nums text-sky-300/90">
                  {openTaskCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* Bottom-left Voice Status Widget */}
      <div className="p-3.5 border-t border-sky-400/15">
        <div className="rounded-2xl border border-sky-400/25 bg-[#0F1B2E]/90 p-3.5 shadow-[0_8px_24px_-12px_rgba(2,6,23,0.8)]">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onToggleVoice}
              aria-label={isVoiceActive ? 'Stop voice listening' : 'Start voice listening'}
              className={`relative flex h-11 w-11 shrink-0 items-center justify-center rounded-full border transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                isVoiceActive
                  ? 'border-sky-300 bg-sky-400/25 text-sky-100 shadow-[0_0_22px_rgba(56,189,248,0.48)]'
                  : 'border-sky-400/40 bg-sky-400/10 text-sky-300 hover:bg-sky-400/20 hover:shadow-[0_0_16px_rgba(56,189,248,0.28)]'
              }`}
            >
              {isVoiceActive ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 rounded-full border border-sky-300/70 animate-miki-ping-soft"
                />
              ) : null}
              {focusMode && !isVoiceActive ? (
                <MicOff className="h-4.5 w-4.5" />
              ) : (
                <Mic className="h-4.5 w-4.5" />
              )}
            </button>

            <div className="min-w-0 flex-1">
              <div
                className={`text-xs font-semibold truncate ${
                  isVoiceActive && isMutedByVoice ? 'text-amber-200' : 'text-slate-100'
                }`}
              >
                {isVoiceActive && isMutedByVoice
                  ? "MUTED (Say 'Miki speak')"
                  : getVoiceStatusText(voiceState, focusMode)}
              </div>
              {/* Live Audio Waveform Visualizer */}
              <div
                className="mt-2 flex h-5 items-end gap-1"
                aria-hidden="true"
              >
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

          {/* Focus Mode Toggle */}
          <div className="mt-3 flex items-center justify-between pt-2.5 border-t border-sky-400/12">
            <span className="text-xs font-medium text-slate-300">Focus Mode</span>
            <button
              type="button"
              role="switch"
              aria-checked={focusMode}
              aria-label="Toggle Focus Mode"
              onClick={onToggleFocusMode}
              className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-400 ${
                focusMode
                  ? 'border-emerald-400/60 bg-emerald-500/30'
                  : 'border-slate-600 bg-slate-800'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform duration-200 ${
                  focusMode ? 'translate-x-4 bg-emerald-200' : 'translate-x-0.5 bg-slate-300'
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
      {/* Desktop persistent sidebar */}
      <div className="hidden lg:flex h-screen sticky top-0 shrink-0">{content}</div>

      {/* Mobile slide-over drawer */}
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
