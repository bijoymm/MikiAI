import { AvatarButton } from './MikiAvatar';
import {
  Activity,
  Bot,
  CalendarClock,
  CheckSquare,
  LayoutDashboard,
  Mail,
  MessageSquare,
  Mic,
  Square,
} from 'lucide-react';
import type {
  IntelligenceLog,
  NavSection,
  SystemTelemetry,
  VoiceState,
} from '../types/miki';
import { calculateSystemHealth } from '../utils/mikiLogic';
import { RadialGauge } from './RadialGauge';

interface MobileCommandCenterProps {
  telemetry: SystemTelemetry;
  voiceState: VoiceState;
  onToggleVoice: () => void;
  logs: IntelligenceLog[];
  meetingsCount: number;
  emailsCount: number;
  tasksCount: number;
  remindersCount: number;
  activeAgentsCount: number;
  activeSection: NavSection;
  onNavigate: (section: NavSection) => void;
}

export function MobileCommandCenter({
  telemetry,
  voiceState,
  onToggleVoice,
  logs,
  meetingsCount,
  emailsCount,
  tasksCount,
  remindersCount,
  activeAgentsCount,
  activeSection,
  onNavigate,
}: MobileCommandCenterProps) {
  const health = calculateSystemHealth(telemetry);
  const isListening = voiceState !== 'idle';

  const briefing = [
    { label: 'Meetings', value: meetingsCount, icon: CalendarClock, target: 'calendar' as NavSection },
    { label: 'Emails', value: emailsCount, icon: Mail, target: 'command-center' as NavSection },
    { label: 'Tasks', value: tasksCount, icon: CheckSquare, target: 'tasks' as NavSection },
    { label: 'Reminders', value: remindersCount, icon: Activity, target: 'calendar' as NavSection },
  ];

  return (
    <div className="space-y-4 pb-24 lg:hidden">
      {/* System Health Hero + AI Core Status */}
      <section className="miki-panel rounded-2xl p-5 flex items-center justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider text-sky-300">
            <AvatarButton/> MIKI AI Core
          </div>
          <h2 className="text-lg font-semibold text-slate-50 leading-tight">
            Online & Optimal
          </h2>
          <p className="text-xs text-slate-400">
            {activeAgentsCount} agents active
            {telemetry.gpuName ? ` · ${telemetry.gpuName}` : ''}
            {telemetry.gpuTempC > 0 ? ` · ${telemetry.gpuTempC}°C` : ''}
          </p>
        </div>
        <RadialGauge
          label="Health"
          percent={health}
          size={84}
          strokeWidth={7}
          accent="emerald"
        />
      </section>

      {/* Today's Briefing 4-Metric Grid */}
      <section className="space-y-2.5">
        <h3 className="text-xs font-semibold tracking-wide text-slate-300 px-1">
          Today's Briefing
        </h3>
        <div className="grid grid-cols-2 gap-3">
          {briefing.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                onClick={() => onNavigate(item.target)}
                className="miki-panel rounded-2xl p-4 text-left flex flex-col gap-2 active:scale-[0.98] transition-transform"
              >
                <div className="flex items-center justify-between text-sky-300">
                  <Icon className="h-4 w-4" />
                  <span className="font-mono text-xl font-bold tabular-nums text-slate-100">
                    {item.value}
                  </span>
                </div>
                <span className="text-xs font-medium text-slate-300">{item.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Live Intelligence Mini-Gauges */}
      <section className="miki-panel rounded-2xl p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-xs font-semibold text-slate-200">Live Telemetry</h3>
          <span className="font-mono text-[11px] tabular-nums text-emerald-300">
            {telemetry.networkMbps} Mbps
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2 justify-items-center">
          <RadialGauge label="CPU" percent={telemetry.cpuPercent} size={70} strokeWidth={6} accent="cyan" />
          <RadialGauge label="RAM" percent={telemetry.ramPercent} size={70} strokeWidth={6} accent="emerald" />
          <RadialGauge label="Disk" percent={telemetry.diskPercent} size={70} strokeWidth={6} accent="cyan" />
        </div>
      </section>

      {/* Compact Event Feed */}
      <section className="miki-panel rounded-2xl p-4 space-y-2.5">
        <h3 className="text-xs font-semibold text-slate-200">Recent Intelligence</h3>
        {logs.slice(0, 3).map((entry) => (
          <div
            key={entry.id}
            className="rounded-xl border border-sky-400/14 bg-[#0A1324]/70 p-2.5"
          >
            <div className="flex items-center justify-between text-[11px] mb-0.5">
              <span
                className={`font-mono font-semibold ${
                  entry.severity === 'OK'
                    ? 'text-emerald-300'
                    : entry.severity === 'WARN'
                    ? 'text-amber-300'
                    : 'text-sky-300'
                }`}
              >
                {entry.severity} · {entry.source}
              </span>
              <span className="font-mono tabular-nums text-slate-400">
                {entry.timestamp}
              </span>
            </div>
            <p className="text-xs text-slate-300">{entry.message}</p>
          </div>
        ))}
      </section>

      {/* Sticky Mobile Bottom Navigation Bar */}
      <MobileBottomNav
        activeSection={activeSection}
        voiceState={voiceState}
        onNavigate={onNavigate}
        onToggleVoice={onToggleVoice}
        isListening={isListening}
      />
    </div>
  );
}

export function MobileBottomNav({
  activeSection,
  voiceState,
  onNavigate,
  onToggleVoice,
  isListening,
}: {
  activeSection: NavSection;
  voiceState: VoiceState;
  onNavigate: (section: NavSection) => void;
  onToggleVoice: () => void;
  isListening: boolean;
}) {
  return (
    <nav
      aria-label="Mobile navigation"
      className="fixed bottom-0 left-0 right-0 z-40 flex h-[62px] items-center justify-around border-t border-sky-400/25 bg-[#0A1324]/95 px-2 backdrop-blur-xl lg:hidden"
    >
      <button
        type="button"
        onClick={() => onNavigate('command-center')}
        className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[10px] font-medium ${
          activeSection === 'command-center' ? 'text-sky-300' : 'text-slate-400'
        }`}
      >
        <LayoutDashboard className="h-4.5 w-4.5" />
        <span>Core</span>
      </button>

      <button
        type="button"
        onClick={() => onNavigate('agents')}
        className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[10px] font-medium ${
          activeSection === 'agents' ? 'text-sky-300' : 'text-slate-400'
        }`}
      >
        <Bot className="h-4.5 w-4.5" />
        <span>Agents</span>
      </button>

      {/* Central Pulsing Voice Button */}
      <button
        type="button"
        onClick={onToggleVoice}
        aria-label={isListening ? 'Stop voice session' : 'Talk to Miki'}
        className={`relative -mt-6 flex h-13 w-13 items-center justify-center rounded-full border-2 transition-all ${
          voiceState === 'speaking'
            ? 'border-emerald-200 bg-emerald-400 text-[#060D1A] shadow-[0_0_24px_rgba(16,185,129,0.65)]'
            : isListening
            ? 'border-sky-100 bg-sky-300 text-[#060D1A] shadow-[0_0_26px_rgba(56,189,248,0.75)]'
            : 'border-sky-300/70 bg-sky-400 text-[#060D1A] shadow-[0_0_20px_rgba(56,189,248,0.5)]'
        }`}
      >
        {isListening ? (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 rounded-full border-2 border-sky-300 animate-miki-ping-soft"
          />
        ) : null}
        {isListening ? <Square className="h-4 w-4 fill-current" /> : <Mic className="h-5 w-5" />}
      </button>

      <button
        type="button"
        onClick={() => onNavigate('tasks')}
        className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[10px] font-medium ${
          activeSection === 'tasks' ? 'text-sky-300' : 'text-slate-400'
        }`}
      >
        <CheckSquare className="h-4.5 w-4.5" />
        <span>Tasks</span>
      </button>

      <button
        type="button"
        onClick={() => onNavigate('conversations')}
        className={`flex flex-col items-center gap-0.5 px-2 py-1 text-[10px] font-medium ${
          activeSection === 'conversations' ? 'text-sky-300' : 'text-slate-400'
        }`}
      >
        <MessageSquare className="h-4.5 w-4.5" />
        <span>Chat</span>
      </button>
    </nav>
  );
}
