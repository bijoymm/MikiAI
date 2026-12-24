import {
  Cpu,
  LayoutGrid,
  Mic,
  Orbit,
  PanelRight,
  Send,
} from 'lucide-react';
import { useState } from 'react';
import type { TrendCategory } from '../services/liveTrends';
import type { PcBridgeUrls, PcDeviceId } from '../services/mikiBridge';
import type { PcSelectionMode } from '../services/pcRegistry';
import type { VideoRenderJob } from '../services/videoStudio';
import type {
  AgentInfo,
  GeneratedFile,
  IntelligenceLog,
  MemoryGrowthPoint,
  MissionItem,
  NavSection,
  SystemTelemetry,
  VoiceState,
} from '../types/miki';
import { ActiveAgentsGrid } from './ActiveAgentsGrid';
import { AiCoreOverview } from './AiCoreOverview';
import { AiCoreVisualizer } from './AiCoreVisualizer';
import { LiveIntelligenceFeed } from './LiveIntelligenceFeed';
import { LivePreviewPanel, type PreviewItem } from './LivePreviewPanel';
import { MemoryInsights } from './MemoryInsights';
import { MissionTimeline } from './MissionTimeline';
import { SavedDownloadsMiniCard } from './SavedDownloadsMiniCard';
import { SystemMonitor } from './SystemMonitor';

export type CommandCenterLayoutId = 'cinema' | 'bento' | 'mission';

const LAYOUT_OPTIONS: Array<{
  id: CommandCenterLayoutId;
  label: string;
  icon: typeof Orbit;
}> = [
  { id: 'cinema', label: 'Cinema', icon: Orbit },
  { id: 'bento', label: 'Bento', icon: LayoutGrid },
  { id: 'mission', label: 'Mission', icon: PanelRight },
];

interface CommandCenterViewProps {
  layout: CommandCenterLayoutId;
  onSelectLayout: (layout: CommandCenterLayoutId) => void;
  totalMemories: number;
  memoryGrowth: MemoryGrowthPoint[];
  sessionTurns: number;
  openTaskCount: number;
  agents: AgentInfo[];
  activeAgentsCount: number;
  connectedLlmsCount: number;
  voiceState: VoiceState;
  systemHealth: number;
  localPcOnline: boolean;
  telemetry: SystemTelemetry;
  primaryModel?: string;
  isMutedByVoice: boolean;
  voiceGender: 'female' | 'male';
  voiceOutputLevel: number;
  activeVideoJob: VideoRenderJob | null;
  activeTaskLabels: string[];
  latestPreviewItem: PreviewItem | null;
  previewHistory: PreviewItem[];
  generatedFiles: GeneratedFile[];
  logs: IntelligenceLog[];
  missions: MissionItem[];
  activePc: PcDeviceId;
  pcMode: PcSelectionMode;
  bridgeUrls: PcBridgeUrls;
  bridgeVersion?: string;
  onNavigate: (section: NavSection) => void;
  onToggleVoice: () => void;
  onStopSpeaking?: () => void;
  onSelectVoiceGender: (gender: 'female' | 'male') => void;
  onSendMessage: (text: string) => void;
  onSelectHistoryItem: (item: PreviewItem) => void;
  onQuickFetchNews: () => void;
  onQuickFetchSocial: () => void;
  onQuickFetchCategory: (cat: TrendCategory) => void;
  onRefreshCurrent: () => void;
  onClearPreview: () => void;
  onSavePreviewToFiles: (item: PreviewItem, format: 'csv' | 'md' | 'txt' | 'html' | 'json') => void;
  onOpenDownloads: () => void;
  onDownloadFile: (file: GeneratedFile) => void;
  onToggleAgent: (id: string) => void;
  onToggleMission: (id: string) => void;
  onRetryBridge: () => void;
  onSelectPc: (device: PcDeviceId) => void;
  onSelectPcMode: (mode: PcSelectionMode) => void;
  onSaveBridgeUrls: (next: Partial<PcBridgeUrls>) => void;
  onResetBridgeUrls: () => void;
  onSyncRemoteUrls: () => void;
}

function formatCompactGpu(raw: string | undefined, online: boolean): string {
  const cleaned = String(raw || '').trim();
  if (cleaned && cleaned.toLowerCase() !== 'not connected') {
    return cleaned.replace(/^NVIDIA\s+GeForce\s+/i, '').trim() || cleaned;
  }
  return online ? 'iGPU' : 'Cloud';
}

function QuickCommandDock({
  voiceState,
  onToggleVoice,
  onSendMessage,
  placeholder = 'Ask MIKI or give a PC / Video command...',
}: {
  voiceState: VoiceState;
  onToggleVoice: () => void;
  onSendMessage: (text: string) => void;
  placeholder?: string;
}) {
  const [draft, setDraft] = useState('');
  const listening = voiceState === 'listening';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    onSendMessage(text);
    setDraft('');
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="flex items-center gap-2 rounded-xl border border-slate-700/60 bg-[#050C1A]/95 p-1.5 backdrop-blur-md"
    >
      <button
        type="button"
        onClick={onToggleVoice}
        aria-label={listening ? 'Stop voice listening' : 'Start voice listening'}
        className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors cursor-pointer ${
          listening
            ? 'bg-sky-400 text-slate-950 shadow-[0_0_16px_rgba(56,189,248,0.6)]'
            : 'bg-sky-500/15 text-sky-300 hover:bg-sky-500/25'
        }`}
      >
        <Mic className={`h-4 w-4 ${listening ? 'animate-pulse' : ''}`} />
      </button>
      <input
        type="text"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder={placeholder}
        className="flex-1 min-w-0 bg-transparent px-2 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
      />
      <button
        type="submit"
        disabled={!draft.trim()}
        aria-label="Send command"
        className="inline-flex h-8 items-center justify-center gap-1.5 rounded-lg bg-sky-500/90 hover:bg-sky-400 px-3 text-xs font-semibold text-slate-950 disabled:opacity-35 transition-colors cursor-pointer shrink-0"
      >
        <Send className="h-3.5 w-3.5" />
      </button>
    </form>
  );
}

/**
 * Unified desktop Command Center hosting 3 live switchable layouts:
 * Cinema (voice-first stage), Bento (balanced studio grid), and Mission (workstation).
 */
export function CommandCenterView(props: CommandCenterViewProps) {
  const {
    layout,
    onSelectLayout,
    totalMemories,
    memoryGrowth,
    sessionTurns,
    openTaskCount,
    agents,
    activeAgentsCount,
    connectedLlmsCount,
    voiceState,
    systemHealth,
    localPcOnline,
    telemetry,
    primaryModel,
    isMutedByVoice,
    voiceGender,
    voiceOutputLevel,
    activeVideoJob,
    activeTaskLabels,
    latestPreviewItem,
    previewHistory,
    generatedFiles,
    logs,
    missions,
    activePc,
    pcMode,
    bridgeUrls,
    bridgeVersion,
    onNavigate,
    onToggleVoice,
    onStopSpeaking,
    onSelectVoiceGender,
    onSendMessage,
    onSelectHistoryItem,
    onQuickFetchNews,
    onQuickFetchSocial,
    onQuickFetchCategory,
    onRefreshCurrent,
    onClearPreview,
    onSavePreviewToFiles,
    onOpenDownloads,
    onDownloadFile,
    onToggleAgent,
    onToggleMission,
    onRetryBridge,
    onSelectPc,
    onSelectPcMode,
    onSaveBridgeUrls,
    onResetBridgeUrls,
    onSyncRemoteUrls,
  } = props;

  const gpuShort = formatCompactGpu(telemetry.gpuName, localPcOnline);

  return (
    <div className="hidden lg:flex flex-col gap-3 flex-1 min-h-0 overflow-hidden">
      {/* Compact Command Center Mode Switcher Bar */}
      <div className="flex items-center justify-between gap-3 px-1 shrink-0">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                localPcOnline ? 'bg-emerald-400' : 'bg-slate-500'
              }`}
            />
            <span className="text-slate-200">{localPcOnline ? 'Live' : 'Cloud'}</span>
          </span>
          <span className="text-slate-700">·</span>
          <span className="tabular-nums">CPU {localPcOnline ? `${telemetry.cpuPercent}%` : '—'}</span>
          <span className="text-slate-700">·</span>
          <span className="tabular-nums">RAM {localPcOnline ? `${telemetry.ramPercent}%` : '—'}</span>
          <span className="text-slate-700">·</span>
          <span className="inline-flex items-center gap-1 text-sky-300/90">
            <Cpu className="h-3 w-3" />
            {gpuShort}
            {localPcOnline && telemetry.gpuTempC > 0 ? ` ${telemetry.gpuTempC}°C` : ''}
          </span>
          <span className="text-slate-700">·</span>
          <button
            type="button"
            onClick={() => onNavigate('agents')}
            className="text-slate-300 hover:text-sky-200 transition-colors cursor-pointer"
          >
            {activeAgentsCount}/{agents.length} Agents
          </button>
        </div>

        {/* Seamless 3-Layout Switcher: Cinema | Bento | Mission */}
        <div
          role="tablist"
          aria-label="Command Center layout"
          className="inline-flex items-center rounded-xl border border-slate-800/90 bg-[#050C1A]/90 p-0.5 shrink-0"
        >
          {LAYOUT_OPTIONS.map(({ id, label, icon: Icon }) => {
            const active = layout === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onSelectLayout(id)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                  active
                    ? 'bg-sky-500/20 text-sky-100'
                    : 'text-slate-500 hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            );
          })}
        </div>
      </div>

      {/* OPTION 1 — Minimal Cinema Cockpit (Voice-First Stage) */}
      {layout === 'cinema' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch flex-1 min-h-0 overflow-hidden">
          <div className="xl:col-span-8 flex flex-col gap-3 min-w-0 min-h-0 overflow-y-auto pr-0.5">
            <div className="flex flex-col gap-2.5">
              <AiCoreVisualizer
                voiceState={voiceState}
                primaryModel={primaryModel}
                onActivateVoice={onToggleVoice}
                onStopSpeaking={onStopSpeaking}
                isMutedByVoice={isMutedByVoice}
                voiceGender={voiceGender}
                onSelectVoiceGender={onSelectVoiceGender}
                outputLevel={voiceOutputLevel}
                agents={agents}
                activeVideoJob={activeVideoJob}
                activeTaskLabels={activeTaskLabels}
                onOpenVideoStudio={() => onNavigate('video-studio')}
              />
              <QuickCommandDock
                voiceState={voiceState}
                onToggleVoice={onToggleVoice}
                onSendMessage={onSendMessage}
                placeholder="Type or speak a command for MIKI..."
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 min-h-[260px]">
              <div className="lg:col-span-8 min-w-0 flex flex-col">
                <LivePreviewPanel
                  item={latestPreviewItem}
                  history={previewHistory}
                  onSelectHistoryItem={onSelectHistoryItem}
                  onQuickFetchNews={onQuickFetchNews}
                  onQuickFetchSocial={onQuickFetchSocial}
                  onQuickFetchCategory={onQuickFetchCategory}
                  onRefreshCurrent={onRefreshCurrent}
                  onClearPreview={onClearPreview}
                  onOpenConversations={() => onNavigate('conversations')}
                  onSaveToFiles={onSavePreviewToFiles}
                  onOpenDownloads={onOpenDownloads}
                  downloadCount={generatedFiles.length}
                />
              </div>
              <div className="lg:col-span-4 min-w-0 flex flex-col gap-3">
                <SavedDownloadsMiniCard
                  files={generatedFiles}
                  onDownloadFile={onDownloadFile}
                  onOpenAll={onOpenDownloads}
                />
                <MemoryInsights
                  growth={memoryGrowth}
                  totalMemories={totalMemories}
                  sessionTurns={sessionTurns}
                  openTasks={openTaskCount}
                  onOpenMemory={() => onNavigate('memory')}
                  compact
                />
              </div>
            </div>
          </div>

          <div className="xl:col-span-4 flex flex-col gap-3 min-w-0 min-h-0 overflow-y-auto pr-0.5">
            <LiveIntelligenceFeed logs={logs} />
            <MissionTimeline missions={missions} onToggleMission={onToggleMission} />
            <SystemMonitor
              telemetry={telemetry}
              localPcOnline={localPcOnline}
              onToggleLocalPc={onRetryBridge}
              activePc={activePc}
              pcMode={pcMode}
              onSelectPc={onSelectPc}
              onSelectPcMode={onSelectPcMode}
              bridgeUrls={bridgeUrls}
              onSaveBridgeUrls={onSaveBridgeUrls}
              onResetBridgeUrls={onResetBridgeUrls}
              onSyncRemoteUrls={onSyncRemoteUrls}
              bridgeVersion={bridgeVersion}
            />
          </div>
        </div>
      ) : null}

      {/* OPTION 2 — Bento Studio Grid (Balanced Modern Dashboard) */}
      {layout === 'bento' ? (
        <div className="flex-1 min-h-0 overflow-y-auto pr-0.5 space-y-3">
          {/* Top Hero Bento Row */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch">
            <div className="xl:col-span-8 flex flex-col gap-3 min-w-0">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 items-stretch">
                <div className="md:col-span-5 min-w-0 flex flex-col">
                  <AiCoreOverview
                    memoryCount={totalMemories}
                    activeAgentsCount={activeAgentsCount}
                    totalAgentsCount={agents.length}
                    connectedLlmsCount={connectedLlmsCount}
                    voiceState={voiceState}
                    systemHealth={systemHealth}
                    localPcOnline={localPcOnline}
                    onNavigate={onNavigate}
                  />
                </div>
                <div className="md:col-span-7 min-w-0 flex flex-col gap-2">
                  <AiCoreVisualizer
                    voiceState={voiceState}
                    primaryModel={primaryModel}
                    onActivateVoice={onToggleVoice}
                    onStopSpeaking={onStopSpeaking}
                    isMutedByVoice={isMutedByVoice}
                    voiceGender={voiceGender}
                    onSelectVoiceGender={onSelectVoiceGender}
                    outputLevel={voiceOutputLevel}
                    agents={agents}
                    activeVideoJob={activeVideoJob}
                    activeTaskLabels={activeTaskLabels}
                    onOpenVideoStudio={() => onNavigate('video-studio')}
                  />
                </div>
              </div>
              <QuickCommandDock
                voiceState={voiceState}
                onToggleVoice={onToggleVoice}
                onSendMessage={onSendMessage}
                placeholder="Ask MIKI anything — create video, search live, or control PC..."
              />
            </div>

            <div className="xl:col-span-4 min-w-0 flex flex-col gap-3">
              <SystemMonitor
                telemetry={telemetry}
                localPcOnline={localPcOnline}
                onToggleLocalPc={onRetryBridge}
                activePc={activePc}
                pcMode={pcMode}
                onSelectPc={onSelectPc}
                onSelectPcMode={onSelectPcMode}
                bridgeUrls={bridgeUrls}
                onSaveBridgeUrls={onSaveBridgeUrls}
                onResetBridgeUrls={onResetBridgeUrls}
                onSyncRemoteUrls={onSyncRemoteUrls}
                bridgeVersion={bridgeVersion}
              />
            </div>
          </div>

          {/* Middle Bento Row: Wide Live Preview + Active Agents */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch">
            <div className="xl:col-span-8 min-w-0 min-h-[300px] flex flex-col">
              <LivePreviewPanel
                item={latestPreviewItem}
                history={previewHistory}
                onSelectHistoryItem={onSelectHistoryItem}
                onQuickFetchNews={onQuickFetchNews}
                onQuickFetchSocial={onQuickFetchSocial}
                onQuickFetchCategory={onQuickFetchCategory}
                onRefreshCurrent={onRefreshCurrent}
                onClearPreview={onClearPreview}
                onOpenConversations={() => onNavigate('conversations')}
                onSaveToFiles={onSavePreviewToFiles}
                onOpenDownloads={onOpenDownloads}
                downloadCount={generatedFiles.length}
              />
            </div>
            <div className="xl:col-span-4 min-w-0 flex flex-col">
              <ActiveAgentsGrid
                agents={agents}
                onToggleAgent={onToggleAgent}
                onViewAll={() => onNavigate('agents')}
                compact
              />
            </div>
          </div>

          {/* Bottom Bento Row: Memory | Mission | Downloads */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-stretch">
            <MemoryInsights
              growth={memoryGrowth}
              totalMemories={totalMemories}
              sessionTurns={sessionTurns}
              openTasks={openTaskCount}
              onOpenMemory={() => onNavigate('memory')}
              compact
            />
            <MissionTimeline missions={missions} onToggleMission={onToggleMission} />
            <SavedDownloadsMiniCard
              files={generatedFiles}
              onDownloadFile={onDownloadFile}
              onOpenAll={onOpenDownloads}
            />
          </div>
        </div>
      ) : null}

      {/* OPTION 3 — Mission Control Studio (Workstation + Docked Right Inspector) */}
      {layout === 'mission' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch flex-1 min-h-0 overflow-hidden">
          {/* Wide Main Output Workspace + Activity Feed + Floating Bottom Command Dock */}
          <div className="xl:col-span-8 flex flex-col gap-3 min-w-0 min-h-0 overflow-hidden">
            <div className="flex-1 min-h-[260px] flex flex-col overflow-hidden">
              <LivePreviewPanel
                item={latestPreviewItem}
                history={previewHistory}
                onSelectHistoryItem={onSelectHistoryItem}
                onQuickFetchNews={onQuickFetchNews}
                onQuickFetchSocial={onQuickFetchSocial}
                onQuickFetchCategory={onQuickFetchCategory}
                onRefreshCurrent={onRefreshCurrent}
                onClearPreview={onClearPreview}
                onOpenConversations={() => onNavigate('conversations')}
                onSaveToFiles={onSavePreviewToFiles}
                onOpenDownloads={onOpenDownloads}
                downloadCount={generatedFiles.length}
              />
            </div>
            <div className="max-h-[210px] min-h-[150px] overflow-y-auto shrink-0">
              <LiveIntelligenceFeed logs={logs} />
            </div>
            <div className="shrink-0">
              <QuickCommandDock
                voiceState={voiceState}
                onToggleVoice={onToggleVoice}
                onSendMessage={onSendMessage}
                placeholder="Input command or launch agent workflow..."
              />
            </div>
          </div>

          {/* Right Docked Inspector Column */}
          <div className="xl:col-span-4 flex flex-col gap-3 min-w-0 min-h-0 overflow-y-auto pr-0.5">
            <AiCoreVisualizer
              voiceState={voiceState}
              primaryModel={primaryModel}
              onActivateVoice={onToggleVoice}
              onStopSpeaking={onStopSpeaking}
              isMutedByVoice={isMutedByVoice}
              voiceGender={voiceGender}
              onSelectVoiceGender={onSelectVoiceGender}
              outputLevel={voiceOutputLevel}
              agents={agents}
              activeVideoJob={activeVideoJob}
              activeTaskLabels={activeTaskLabels}
              onOpenVideoStudio={() => onNavigate('video-studio')}
            />
            <SystemMonitor
              telemetry={telemetry}
              localPcOnline={localPcOnline}
              onToggleLocalPc={onRetryBridge}
              activePc={activePc}
              pcMode={pcMode}
              onSelectPc={onSelectPc}
              onSelectPcMode={onSelectPcMode}
              bridgeUrls={bridgeUrls}
              onSaveBridgeUrls={onSaveBridgeUrls}
              onResetBridgeUrls={onResetBridgeUrls}
              onSyncRemoteUrls={onSyncRemoteUrls}
              bridgeVersion={bridgeVersion}
            />
            <ActiveAgentsGrid
              agents={agents}
              onToggleAgent={onToggleAgent}
              onViewAll={() => onNavigate('agents')}
              compact
            />
            <MissionTimeline missions={missions} onToggleMission={onToggleMission} />
            <SavedDownloadsMiniCard
              files={generatedFiles}
              onDownloadFile={onDownloadFile}
              onOpenAll={onOpenDownloads}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
