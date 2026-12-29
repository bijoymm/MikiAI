import { DesignBar, savedDesign, WorkspaceHome } from './components/WorkspaceDesign';
import { cinemaInputs } from './services/cinemaExport';
import { pcVideoPayload, readPcVideo } from './services/pcVideo';
import { isPcActivityQuery, wantsPcStatus, pcActivity, pcActivityReply } from './services/pcActivity';
import { generateStoryboardHybrid } from './services/hybridMediaEngine';
import { saveAndroidVideo } from './services/androidVideo';
import { readVideoBrief, produceVideo, type VideoBrief } from './services/videoProduction';
import { CLOUD_FALLBACK_ENDPOINT as operatorWorker } from './services/workerClient';
import type { Session } from '@supabase/supabase-js';
import { Loader2 } from 'lucide-react';
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AvatarStage, useAvatarStage } from './components/AiCoreVisualizer';
import { AvatarContext } from './components/MikiAvatar';
import {
  CommandCenterView,
  type CommandCenterLayoutId,
} from './components/CommandCenterView';
import { FloatingVoiceBar } from './components/FloatingVoiceBar';
import { FileDownloadsCard } from './components/FileDownloadsCard';
import type { PreviewItem } from './components/LivePreviewPanel';
import { LoginScreen } from './components/LoginScreen';
import { MobileBottomNav, MobileCommandCenter } from './components/MobileCommandCenter';
import { OperatorProfileModal } from './components/OperatorProfileModal';
import { Sidebar } from './components/Sidebar';
import { TopHeader } from './components/TopHeader';
import { ApprovalGateModal } from './components/ApprovalGateModal';
import { AuditTrailModal } from './components/AuditTrailModal';
import { CommandPinModal } from './components/CommandPinModal';
import {
  createOrUpdateCommandPin,
  hasStoredCommandPin,
  isCommandPinEnabled,
  setCommandPinEnabled,
  verifyStoredCommandPin,
} from './services/commandPin';
import { parseUiCommand } from './services/uiCommandParser';
import {
  buildLiveStatusReply,
  detectDirectDesktopPcCommand,
  detectLiveStatusQuery,
  executeDesktopPcCommand,
} from './services/desktopControl';
import { UpdateCenterModal } from './components/UpdateCenterModal';
import { VoiceLockModal } from './components/VoiceLockModal';
import {
  downloadAndInstallAndroidApk,
  getAndroidInstalledInfo,
  getCapacitorAndroidUpdaterPlugin,
} from './services/androidUpdater';
import {
  buildReleaseManifestJson,
  evaluateUpdateStatus,
  getInstalledAppVersion,
  getInstalledAppVersionCode,
  loadUpdatePreferences,
  saveUpdatePreferences,
  type DownloadProgressSnapshot,
  type ReleaseManifest,
  type UpdateEvaluation,
  type UpdatePreferences,
  type UpdateStatus,
} from './services/updateSystem';
import {
  type AppReleaseRecord,
  checkIsUpdateAdmin,
  fetchCentralManifest,
  listAllReleasesForAdmin,
  publishReleaseRecord,
  updateReleaseFlags,
} from './services/updateStore';
import {
  enqueueRemoteDeviceCommand, pendingCommands, isRemoteWindowOrMediaAction,
  fetchDeviceHeartbeats,
  isDeviceHeartbeatFresh,
  publishDeviceHeartbeat,
  subscribeDeviceRealtime,
  updateDeviceCommandStatus,
} from './services/deviceBridge';
import { detectMikiPlatform, getPlatformLabel } from './utils/platform';
import { AgentsView, AiCoreView } from './components/views/CoreAndAgentsViews';
import {
  exportBrowserWebmVideo,
  type VideoStudioActivityItem,
  VideoStudioView,
} from './components/views/VideoStudioView';
import { ProgressNarrator } from './services/progressNarrator';
import {
  DEFAULT_VIDEO_SPEC,
  parseVideoCommandIntent,
  type VideoEngineStatus,
  type VideoProjectSpec,
  type VideoRenderJob,
} from './services/videoStudio';
import {
  KnowledgeBaseView,
  ToolsSkillsView,
  WorkflowsView,
} from './components/views/KnowledgeAndToolsViews';
import {
  CalendarView,
  ConversationsView,
  MemoryView,
  TasksView,
} from './components/views/ProductivityViews';
import {
  INITIAL_AGENTS,
  INITIAL_CALENDAR_EVENTS,
  INITIAL_CONVERSATIONS,
  INITIAL_DOCS,
  INITIAL_LLM_PROVIDERS,
  INITIAL_LOGS,
  INITIAL_MEMORIES,
  INITIAL_MEMORY_GROWTH,
  INITIAL_MISSIONS,
  INITIAL_TASKS,
  INITIAL_TELEMETRY,
  INITIAL_TOOLS,
  INITIAL_WORKFLOWS,
} from './data/seedData';
import { isSupabaseConfigured, supabase } from './lib/supabaseClient';
import { callCloudFallback, routeGeneralCommand } from './services/aiRouter';
import {
  buildTrendsCsv,
  buildTrendsMarkdown,
  createTextArtifact,
  loadLocalGeneratedFiles,
  saveLocalGeneratedFiles,
  triggerArtifactDownload,
} from './services/fileArtifacts';
import {
  buildAuditLogEntry,
  buildAuditLogsCsv,
  classifyDeviceCommandRisk,
  createApprovalRequest,
  loadLocalAuditLogs,
  MAX_LOCAL_AUDIT_LOGS,
  resolveApprovalStatus,
  saveLocalAuditLogs,
} from './services/approvalGate';
import {
  buildAndroidCompanionApiSpec,
  buildWakeWordConfigTemplate,
} from './services/companionSpec';
import {
  applyProbeResultsToProviders,
  loadLocalModelUsage,
  MAX_USAGE_ENTRIES,
  probeAllConfiguredProviders,
  type ProviderProbeResult,
  recordModelUsageEntry,
  saveLocalModelUsage,
} from './services/modelHealth';
import {
  advanceJobNextRun,
  buildApSchedulerPythonScript,
  getDueScheduledJobs,
  loadLocalScheduledJobs,
  saveLocalScheduledJobs,
} from './services/scheduler';
import {
  deleteGeneratedFileDb,
  deleteKnowledgeDocDb,
  deleteMemoryDb,
  deleteTaskDb,
  hydrateUserWorkspaceFromSupabase,
  insertAuditLogDb,
  insertCalendarEventDb,
  insertConversationMessageDb,
  insertGeneratedFileDb,
  insertKnowledgeDocDb,
  insertMemoryDb,
  insertTaskDb,
  loadAuditLogsDb,
  loadCalendarEventsDb,
  loadCachedConversations,
  loadConversationsDb,
  loadLocalKnowledgeDocs,
  loadLocalOperatorProfile,
  saveLocalKnowledgeDocs,
  saveLocalOperatorProfile,
  type SyncState,
  updateTaskCompletedDb,
  upsertOperatorProfileDb,
} from './services/supabaseStore';
import { runWorkflowPipeline } from './services/workflowRunner';
import {
  AGENT_DISPLAY_NAMES,
  detectDirectAppControlIntent,
  detectSaveFileIntent,
  dispatchAgentCommand,
  inferArtifactSpec,
  type MikiAgentId,
  parseAgentToolCallArgs,
  runConfiguredDesktopAgent,
} from './services/agentDispatcher';
import {
  getProviderMeta,
  loadMultiAiRouting,
  type MultiAiProviderId,
  type MultiAiRoutingMap,
  type MultiAiTaskRole,
  normalizeRoutingMap,
  sanitizeProxyEndpoint,
  saveMultiAiRouting,
} from './services/multiAiConfig';
import {
  bytesToBase64,
  detectVoiceMuteCommand,
  float32ToInt16Pcm,
  GeminiLiveAudioClient,
  loadVoiceGender,
  type MikiVoiceGender,
  saveVoiceGender,
  VOICE_NAME_BY_GENDER,
} from './services/geminiLiveAudio';
import {
  buildMemoryContextBlock,
  buildStartupGreeting,
  cancelSpokenSpeech,
  detectMemorySaveIntent,
  mergeMemoriesPreserveLocal,
  speakTextSafely,
} from './services/memoryAndGreeting';
import {
  loadVoiceLockState,
  saveVoiceLockState,
  scoreVoiceMatch,
  VOICE_LOCK_HOLD_MS,
  VOICE_LOCK_MIN_RMS,
  VOICE_LOCK_ROOM_GATE_RMS,
  type VoiceBridgeResult,
  type VoiceLockState,
} from './services/voiceLock';
import {
  clearLiveTrendsCache,
  fetchLiveNewsAndTrends,
  TREND_CATEGORIES,
  type TrendCategory,
} from './services/liveTrends';
import {
  type BridgeAgentHandle,
  DEFAULT_BRIDGE_URLS,
  clearBridgeAuthTokens,
  loadActivePcDevice,
  loadBridgeUrlOverrides,
  PC_DEVICE_LABELS,
  type PcBridgeUrls,
  type PcDeviceId,
  saveActivePcDevice,
  saveBridgeUrlOverrides,
  subscribeSystemTelemetry,
} from './services/mikiBridge';
import {
  fetchRemotePcUrls,
  loadPcSelectionMode,
  mergePcBridgeUrls,
  type PcSelectionMode,
  type RemotePcRegistry,
  savePcSelectionMode,
} from './services/pcRegistry';
import type {
  AgentInfo,
  ApprovalRequest,
  AuditLogEntry,
  CalendarEvent,
  ConversationMessage,
  GeneratedFile,
  IntelligenceLog,
  KnowledgeDoc,
  LlmProvider,
  MemoryEntry,
  MikiQuickCommand,
  MissionItem,
  ModelUsageEntry,
  NavSection,
  OperatorProfile,
  ScheduledJob,
  SystemTelemetry,
  TaskItem,
  ToolSkill,
  WorkflowStepResult,
  VoiceState,
  WorkflowPipeline,
} from './types/miki';
import {
  buildGlobalSearchResults,
  calculateSystemHealth,
  countActiveAgents,
  formatLogTime,
  NAV_ITEMS,
  toggleMissionStatus,
} from './utils/mikiLogic';

const McpAutomationCenter = lazy(() => import('./components/views/McpAutomationCenter').then((module) => ({ default: module.McpAutomationCenter })));

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [operatorError, setOperatorError] = useState('');
  const [showLogin, setShowLogin] = useState(false);
  const [authLoading, setAuthLoading] = useState<boolean>(isSupabaseConfigured);

  const [activeSection, setActiveSection] = useState<NavSection>('command-center');
  const [automationOpened, setAutomationOpened] = useState(false);
  useEffect(() => {
    if (activeSection === 'ai-core') setAutomationOpened(true);
  }, [activeSection]);
  const [commandCenterLayout, setCommandCenterLayout] = useState<CommandCenterLayoutId>(() => {
    try {
      const saved = window.localStorage.getItem('miki.commandCenterLayout.v1');
      if (saved === 'cinema' || saved === 'bento' || saved === 'mission') return saved;
    } catch {
      // Ignore storage read errors
    }
    return 'bento';
  });
  const handleSelectCommandCenterLayout = useCallback((next: CommandCenterLayoutId) => {
    setCommandCenterLayout(next);
    try {
      window.localStorage.setItem('miki.commandCenterLayout.v1', next);
    } catch {
      // Ignore storage write errors
    }
  }, []);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Voice & focus state
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [isMutedByVoice, setIsMutedByVoice] = useState(false);
  const [voiceOutputLevel, setVoiceOutputLevel] = useState(0);
  const [voiceGender, setVoiceGender] = useState<MikiVoiceGender>(() => loadVoiceGender());
  const voiceGenderRef = useRef<MikiVoiceGender>(voiceGender);
  const voiceSwitchTimerRef = useRef<number | null>(null);
  const [focusMode, setFocusMode] = useState(false);
  const [lastTranscript, setLastTranscript] = useState('');
  const voiceTimersRef = useRef<number[]>([]);
  const liveClientRef = useRef<GeminiLiveAudioClient | null>(null);
  const voiceSessionIdRef = useRef(0);

  // Global search
  const [searchQuery, setSearchQuery] = useState('');

  // Core reactive state (swap with Supabase & WebSocket bridge later)
  const [telemetry, setTelemetry] = useState<SystemTelemetry>(INITIAL_TELEMETRY);
  const [agents, setAgents] = useState<AgentInfo[]>(INITIAL_AGENTS);
  const [logs, setLogs] = useState<IntelligenceLog[]>(INITIAL_LOGS);
  const [missions, setMissions] = useState<MissionItem[]>(INITIAL_MISSIONS);
  const [providers, setProviders] = useState<LlmProvider[]>(INITIAL_LLM_PROVIDERS);
  const [tasks, setTasks] = useState<TaskItem[]>(() => {
    try {
      const saved = window.localStorage.getItem('miki.tasks.v1');
      if (saved) {
        const parsed = JSON.parse(saved) as TaskItem[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Fallback to initial seed tasks
    }
    return INITIAL_TASKS;
  });
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>(INITIAL_CALENDAR_EVENTS);
  const [memories, setMemories] = useState<MemoryEntry[]>(() => {
    try {
      const saved = window.localStorage.getItem('miki.memories.v1');
      if (saved) {
        const parsed = JSON.parse(saved) as MemoryEntry[];
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // Fallback to initial seed memories
    }
    return INITIAL_MEMORIES;
  });
  const [messages, setMessages] = useState<ConversationMessage[]>(INITIAL_CONVERSATIONS);
  const [docs, setDocs] = useState<KnowledgeDoc[]>(() => loadLocalKnowledgeDocs() ?? INITIAL_DOCS);
  const [generatedFiles, setGeneratedFiles] = useState<GeneratedFile[]>(() =>
    loadLocalGeneratedFiles()
  );
  const [operatorProfile, setOperatorProfile] = useState<OperatorProfile>(() =>
    loadLocalOperatorProfile('./src/assets/images/operator_avatar_1797756335976.jpg')
  );
  const [syncState, setSyncState] = useState<SyncState>('local-only');
  const [downloadsModalOpen, setDownloadsModalOpen] = useState(false);
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [auditModalOpen, setAuditModalOpen] = useState(false);
  const [updateModalOpen, setUpdateModalOpen] = useState(false);
  const [updatePrefs, setUpdatePrefs] = useState<UpdatePreferences>(() => loadUpdatePreferences());
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>('idle');
  const [updateEvaluation, setUpdateEvaluation] = useState<UpdateEvaluation | null>(null);
  const [updateManifest, setUpdateManifest] = useState<ReleaseManifest | null>(null);
  const [updateProgress, setUpdateProgress] = useState<DownloadProgressSnapshot | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [updateMessage, setUpdateMessage] = useState<string | null>(null);
  const [updateLastCheckedAt, setUpdateLastCheckedAt] = useState<string | null>(null);
  const [installedVersion, setInstalledVersion] = useState<string>(() => getInstalledAppVersion());
  const [installedVersionCode, setInstalledVersionCode] = useState<number>(() =>
    getInstalledAppVersionCode()
  );
  const [desktopUpdaterReady, setDesktopUpdaterReady] = useState(false);
  const [desktopUpdateProvider, setDesktopUpdateProvider] = useState<string>('GitHub Releases');
  const [needsAndroidInstallPerm, setNeedsAndroidInstallPerm] = useState(false);
  const verifiedApkPathRef = useRef<string | null>(null);
  const [isUpdateAdmin, setIsUpdateAdmin] = useState(false);
  const [adminReleases, setAdminReleases] = useState<AppReleaseRecord[]>([]);
  const [adminReleasesLoading, setAdminReleasesLoading] = useState(false);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>(() => loadLocalAuditLogs());
  const [autoApproveSafe, setAutoApproveSafe] = useState(false);
  const [pendingApproval, setPendingApproval] = useState<ApprovalRequest | null>(null);
  const approvalResolverRef = useRef<{ request: ApprovalRequest; resolve: (approved: boolean) => void } | null>(null);
  const runtimePlatform = useMemo(() => detectMikiPlatform(), []);
  const autoApproveSafeRef = useRef(autoApproveSafe);
  useEffect(() => {
    autoApproveSafeRef.current = autoApproveSafe;
  }, [autoApproveSafe]);
  const [modelUsage, setModelUsage] = useState<ModelUsageEntry[]>(() => loadLocalModelUsage());
  const [multiAiRouting, setMultiAiRouting] = useState<MultiAiRoutingMap>(() =>
    loadMultiAiRouting()
  );
  const multiAiRoutingRef = useRef<MultiAiRoutingMap>(multiAiRouting);
  useEffect(() => {
    multiAiRoutingRef.current = multiAiRouting;
  }, [multiAiRouting]);
  const [probeResults, setProbeResults] = useState<ProviderProbeResult[]>([]);
  const [isProbingProviders, setIsProbingProviders] = useState(false);
  const [scheduledJobs, setScheduledJobs] = useState<ScheduledJob[]>(() => loadLocalScheduledJobs());
  const [workflowStepLogs, setWorkflowStepLogs] = useState<Record<string, WorkflowStepResult[]>>({});
  const [devToolOutput, setDevToolOutput] = useState<string | null>(null);
  const docsRef = useRef<KnowledgeDoc[]>(docs);
  const syncStateRef = useRef<SyncState>(syncState);
  const userIdRef = useRef<string | null>(null);
  const operatorProfileRef = useRef<OperatorProfile>(operatorProfile);
  const [tools, setTools] = useState<ToolSkill[]>(INITIAL_TOOLS);
  const [workflows, setWorkflows] = useState<WorkflowPipeline[]>(INITIAL_WORKFLOWS);
  const [lastCommandId, setLastCommandId] = useState<string | null>(null);
  const [sessionTurns, setSessionTurns] = useState(0);
  const [pcMode, setPcMode] = useState<PcSelectionMode>(() => loadPcSelectionMode());
  const [activePc, setActivePc] = useState<PcDeviceId>(() => loadActivePcDevice());
  const [remotePcUrls, setRemotePcUrls] = useState<RemotePcRegistry>({});
  const [bridgeUrlOverrides, setBridgeUrlOverrides] = useState<Partial<PcBridgeUrls>>(() =>
    loadBridgeUrlOverrides()
  );
  const [remoteStatus, setRemoteStatus] = useState('');
  const [localPcOnline, setLocalPcOnline] = useState(
    () => typeof window !== 'undefined' && Boolean(window.mikiDesktop)
  );
  const electronDesktopOnlineRef = useRef<boolean>(
    typeof window !== 'undefined' && Boolean(window.mikiDesktop)
  );
  const [bridgeVersion, setBridgeVersion] = useState<string | undefined>(undefined);
  const [bridgeReconnectNonce, setBridgeReconnectNonce] = useState(0);
  const [latestPreviewItem, setLatestPreviewItem] = useState<PreviewItem | null>(null);
  const [previewHistory, setPreviewHistory] = useState<PreviewItem[]>([]);
  const [voiceLock, setVoiceLock] = useState<VoiceLockState>(() => loadVoiceLockState());
  const [voiceLockModalOpen, setVoiceLockModalOpen] = useState(false);
  const [neuralVoiceStatus, setNeuralVoiceStatus] = useState<VoiceBridgeResult | null>(null);
  const voiceLockRef = useRef(voiceLock);
  const neuralVoiceStatusRef = useRef<VoiceBridgeResult | null>(null);
  const voiceVerifiedHoldUntilRef = useRef(0);
  const neuralVerifiedUntilRef = useRef(0);
  const canActOnVoice = () => {
    if (pinLockEnabledRef.current && !commandPinUnlockedRef.current) return false;
    const lock = voiceLockRef.current;
    if (lock.guestMode) return false;
    if (!lock.enabled) return true;
    const now = Date.now();
    if (!lock.profile || now > voiceVerifiedHoldUntilRef.current) return false;
    return !neuralVoiceStatusRef.current?.hasProfile ||
      (!neuralVerifyInFlightRef.current && now <= neuralVerifiedUntilRef.current);
  };
  const neuralVerifyBufferRef = useRef<Float32Array[]>([]);
  const lastVerifyChunksRef = useRef<Float32Array[]>([]);
  const neuralVerifyInFlightRef = useRef(false);
  const lastVoiceBlockLogMsRef = useRef(0);
  const prevPcOnlineRef = useRef<boolean | null>(null);
  const bridgeHandleRef = useRef<BridgeAgentHandle | null>(null);
  const heartbeatRef = useRef<Partial<Record<PcDeviceId, string>>>({});
  const [usePcForVideo,setUsePcForVideo] = useState(false);
  const sendingVideoRef = useRef(false);
  const startDesktopVideoRef = useRef<((payload:Record<string,unknown>)=>{ok:boolean;output:string})|null>(null);
  const pcSnapshotRef = useRef<Partial<Record<PcDeviceId,import('./services/deviceBridge').DeviceHeartbeatRow>>>({});
  const localPcOnlineRef = useRef(localPcOnline);
  const activePcRef = useRef(activePc);
  const telemetryRef = useRef(telemetry);
  const tasksRef = useRef(tasks);
  const memoriesRef = useRef(memories);
  const agentIdleTimersRef = useRef<Record<string, number>>({});
  const voiceGenderActionRef = useRef<((gender: MikiVoiceGender) => void) | null>(null);
  const switchPcActionRef = useRef<((device: PcDeviceId) => void) | null>(null);
  const activeVoiceTurnRef = useRef<{
    role: 'operator' | 'miki';
    msgId: string;
    logId: string;
    text: string;
  } | null>(null);

  // Video Studio & Proactive Progress Narrator state
  const [videoSpec, setVideoSpec] = useState<VideoProjectSpec>(DEFAULT_VIDEO_SPEC);
  const videoBriefRef = useRef<VideoBrief | null>(null);
  const [videoQuestion, setVideoQuestion] = useState('');
  const productionRef = useRef<AbortController | null>(null);
  const videoSpecRef = useRef<VideoProjectSpec>(videoSpec);
  useEffect(() => {
    const generated = (project:VideoProjectSpec)=>[project.recordedSpeech?.url,project.voiceoverUrl,...(project.scenes || []).map(s=>s.videoUrl)];
    const keep = new Set(generated(videoSpec));
    for (const url of generated(videoSpecRef.current)) if (url?.startsWith('blob:') && !keep.has(url)) URL.revokeObjectURL(url);
    videoSpecRef.current = videoSpec;
  }, [videoSpec]);
  const [videoEngineStatus, setVideoEngineStatus] = useState<VideoEngineStatus | null>(null);
  const [activeVideoJob, setActiveVideoJob] = useState<VideoRenderJob | null>(null);
  const activeVideoJobRef = useRef<VideoRenderJob | null>(null);
  useEffect(() => {
    activeVideoJobRef.current = activeVideoJob;
  }, [activeVideoJob]);
  const updateStatusRef = useRef<UpdateStatus>(updateStatus);
  useEffect(() => {
    updateStatusRef.current = updateStatus;
  }, [updateStatus]);
  const updateProgressRef = useRef<DownloadProgressSnapshot | null>(updateProgress);
  useEffect(() => {
    updateProgressRef.current = updateProgress;
  }, [updateProgress]);
  const updateEvaluationRef = useRef<UpdateEvaluation | null>(updateEvaluation);
  useEffect(() => {
    updateEvaluationRef.current = updateEvaluation;
  }, [updateEvaluation]);
  const [dismissedGlobalJobId, setDismissedGlobalJobId] = useState<string | null>(null);
  const browserExportAbortRef = useRef<AbortController | null>(null);
  const [activeTaskLabels, setActiveTaskLabels] = useState<string[]>([]);
  const narratorRef = useRef<ProgressNarrator | null>(null);
  const applyVideoCommandRef = useRef<((commandText: string, create?: boolean) => { ok: boolean; summary: string }) | null>(null);
  const executeUiCommandRef = useRef<((rawText: string) => { handled: boolean; ok: boolean; summary: string }) | null>(null);
  const [videoActivityLog, setVideoActivityLog] = useState<VideoStudioActivityItem[]>([]);
  const [lastVideoCodeUpdatedAt, setLastVideoCodeUpdatedAt] = useState<number>(0);
  const avatar = useAvatarStage();
  const closeMobileMenu = useCallback(()=>setMobileMenuOpen(false),[]);

  // Command PIN Gate (disabled by default — Boss can enable anytime in Profile settings)
  const [pinLockEnabled, setPinLockEnabled] = useState<boolean>(() => isCommandPinEnabled());
  const pinLockEnabledRef = useRef<boolean>(pinLockEnabled);
  useEffect(() => {
    pinLockEnabledRef.current = pinLockEnabled;
    setCommandPinEnabled(pinLockEnabled);
  }, [pinLockEnabled]);
  const [commandPinUnlocked, setCommandPinUnlocked] = useState(false);
  const commandPinUnlockedRef = useRef(false);
  useEffect(() => {
    commandPinUnlockedRef.current = commandPinUnlocked;
  }, [commandPinUnlocked]);
  const [commandPinModalOpen, setCommandPinModalOpen] = useState(false);
  const [commandPinModalMode, setCommandPinModalMode] = useState<'setup' | 'unlock' | 'change'>('unlock');
  const [commandPinActionLabel, setCommandPinActionLabel] = useState<string | undefined>(undefined);
  const pendingPinCallbackRef = useRef<(() => void) | null>(null);

  // Non-blocking concurrent task completion toasts
  const [completionToasts, setCompletionToasts] = useState<
    Array<{ id: string; title: string; detail: string; kind: 'ok' | 'info' }>
  >([]);

  useEffect(() => {
    voiceVerifiedHoldUntilRef.current = 0;
    neuralVerifiedUntilRef.current = 0;
    lastVerifyChunksRef.current = [];
    neuralVerifyBufferRef.current = [];
    voiceLockRef.current = voiceLock;
    saveVoiceLockState(voiceLock);
  }, [voiceLock]);

  useEffect(() => {
    neuralVoiceStatusRef.current = neuralVoiceStatus;
  }, [neuralVoiceStatus]);

  useEffect(() => {
    voiceGenderRef.current = voiceGender;
  }, [voiceGender]);

  useEffect(() => {
    localPcOnlineRef.current = localPcOnline;
  }, [localPcOnline]);
  useEffect(() => {
    activePcRef.current = activePc;
  }, [activePc]);
  useEffect(() => {
    telemetryRef.current = telemetry;
  }, [telemetry]);
  useEffect(() => {
    tasksRef.current = tasks;
    try {
      window.localStorage.setItem('miki.tasks.v1', JSON.stringify(tasks));
    } catch {
      // Ignore storage quota errors
    }
  }, [tasks]);
  useEffect(() => {
    memoriesRef.current = memories;
    try {
      window.localStorage.setItem('miki.memories.v1', JSON.stringify(memories));
    } catch {
      // Ignore storage quota errors
    }
  }, [memories]);
  useEffect(() => {
    docsRef.current = docs;
    saveLocalKnowledgeDocs(docs);
  }, [docs]);
  useEffect(() => {
    saveLocalGeneratedFiles(generatedFiles);
  }, [generatedFiles]);
  useEffect(() => {
    operatorProfileRef.current = operatorProfile;
    saveLocalOperatorProfile(operatorProfile);
  }, [operatorProfile]);
  useEffect(() => {
    syncStateRef.current = syncState;
  }, [syncState]);
  useEffect(() => {
    userIdRef.current = session?.user?.id ?? null;
  }, [session?.user?.id]);

  const bridgeUrls = useMemo<PcBridgeUrls>(
    () => mergePcBridgeUrls(DEFAULT_BRIDGE_URLS, remotePcUrls, bridgeUrlOverrides),
    [remotePcUrls, bridgeUrlOverrides]
  );
  const activeBridgeUrl = bridgeUrls[activePc];

  // Initialize Supabase Auth session and listen for auth changes
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setAuthLoading(false);
      setSession(null);
      return;
    }

    let active = true;
    let check = 0;
    const verify = async (candidate: Session | null) => {
      const seq = ++check;
      let allowed = false;
      if (candidate) {
        try {
          const res = await fetch(operatorWorker + '/operator', {
            headers: { Authorization: 'Bearer ' + candidate.access_token },
            redirect: 'error', signal: AbortSignal.timeout(12000),
          });
          allowed = res.ok && (await res.json()).id === candidate.user.id;
        } catch { /* Keep local mode available when offline. */ }
      }
      if (!active || seq !== check) return;
      setSession(allowed ? candidate : null);
      setAuthLoading(false);
      setOperatorError(!allowed && candidate ? "Operator verification failed. Check the account and connection." : "");
      if (allowed) setShowLogin(false);
      else {
        setUsePcForVideo(false);
    clearBridgeAuthTokens();
        setCommandPinUnlocked(false);
        if (candidate) setLastTranscript('Operator verification failed. Check your account and connection.');
      }
    };
    const { data: listener } = supabase.auth.onAuthStateChange((_event, candidate) => {
      void verify(candidate);
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, []);

  const pushLog = useCallback(
    (severity: IntelligenceLog['severity'], source: string, message: string) => {
      const entry: IntelligenceLog = {
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        timestamp: formatLogTime(new Date()),
        severity,
        source,
        message,
        read: false,
      };
      setLogs((prev) => [entry, ...prev].slice(0, 30));
    },
    []
  );

  // Hydrate operator profile, memories, knowledge vault, tasks, and files from Supabase
  useEffect(() => {
    const uid = session?.user?.id;
    if (!uid || !isSupabaseConfigured) {
      setSyncState('local-only');
      return;
    }
    let cancelled = false;
    setSyncState('checking');
    void hydrateUserWorkspaceFromSupabase(uid).then((res) => {
      if (cancelled) return;
      setSyncState(res.syncState);
      if (res.syncState === 'synced') {
        if (res.profile) {
          setOperatorProfile((prev) => ({
            displayName: res.profile?.displayName || prev.displayName,
            avatarUrl: res.profile?.avatarUrl || prev.avatarUrl,
          }));
        }
        if (res.memories && res.memories.length > 0) {
          setMemories((prev) => mergeMemoriesPreserveLocal(prev, res.memories ?? []));
        }
        if (res.knowledgeDocs && res.knowledgeDocs.length > 0) setDocs(res.knowledgeDocs);
        if (res.tasks && res.tasks.length > 0) setTasks(res.tasks);
        if (res.generatedFiles && res.generatedFiles.length > 0) {
          setGeneratedFiles(res.generatedFiles);
        }
        void Promise.all([
          loadCalendarEventsDb(uid),
          loadAuditLogsDb(uid),
        ]).then(([calEvents, dbAudits]) => {
          if (cancelled) return;
          if (calEvents && calEvents.length > 0) setCalendarEvents(calEvents);
          if (dbAudits && dbAudits.length > 0) setAuditLogs(dbAudits);
        });
        pushLog('OK', 'Supabase', 'Cloud workspace synced (Vault, Memories, Tasks & Files).');
      } else if (res.syncState === 'migration-needed') {
        pushLog(
          'WARN',
          'Supabase',
          'Tables not found yet — run supabase/migrations/001_miki_core.sql in Supabase SQL Editor.'
        );
      }
    });
    return () => {
      cancelled = true;
    };
  }, [session?.user?.id, pushLog]);

  useEffect(() => {
    const uid = session?.user.id;
    setMessages(uid ? loadCachedConversations(uid) : INITIAL_CONVERSATIONS);
    if (!uid) return;
    let live = true;
    let revision = 0;
    const refreshChat = () => {
      const request = ++revision;
      void loadConversationsDb(uid).then((remote) => {
        if (!live || request !== revision || !remote) return;
        setMessages((current) => {
          const known = new Set(remote.map((message) => message.id));
          return [...remote, ...current.filter((message) => !known.has(message.id))].slice(-120);
        });
      }).catch(() => {});
    };
    const channel = supabase?.channel('chat-messages-' + uid).on('postgres_changes', {
      event: 'INSERT', schema: 'public', table: 'chat_messages', filter: 'user_id=eq.' + uid,
    }, refreshChat).subscribe();
    refreshChat();
    window.addEventListener('online', refreshChat);
    return () => {
      live = false;
      window.removeEventListener('online', refreshChat);
      if (channel) void supabase?.removeChannel(channel);
    };
  }, [session?.user.id]);

  useEffect(() => {
    saveLocalAuditLogs(auditLogs);
  }, [auditLogs]);

  useEffect(() => {
    saveLocalModelUsage(modelUsage);
  }, [modelUsage]);

  useEffect(() => {
    saveLocalScheduledJobs(scheduledJobs);
  }, [scheduledJobs]);

  const appendAuditLog = useCallback(
    (entry: AuditLogEntry) => {
      setAuditLogs((prev) => [entry, ...prev].slice(0, MAX_LOCAL_AUDIT_LOGS));
      const uid = userIdRef.current;
      if (uid && syncStateRef.current === 'synced') {
        void insertAuditLogDb(uid, entry).then((saved) => {
          if (saved) {
            setAuditLogs((prev) => prev.map((a) => (a.id === entry.id ? saved : a)));
          }
        });
      }
    },
    []
  );

  const requestOperatorApproval = useCallback(
    (input: { actor: string; actionType: string; target: string; summary: string; riskLevel?: ApprovalRequest['riskLevel'] }) =>
      new Promise<boolean>((resolve) => {
        if (approvalResolverRef.current) return resolve(false);
        const req = createApprovalRequest(input);
        approvalResolverRef.current = { request: req, resolve };
        setPendingApproval(req);
      }),
    []
  );

  const finalizeApprovalDecision = useCallback(
    (id: string, decision: 'approved' | 'denied' | 'expired') => {
      const pending = approvalResolverRef.current;
      if (!pending || pending.request.id !== id) return;
      approvalResolverRef.current = null;
      setPendingApproval(null);
      const current = pending.request;
      const resolved = decision === 'expired' ? 'expired' : resolveApprovalStatus(current, decision);
      pending.resolve(resolved === 'approved');
      appendAuditLog(buildAuditLogEntry({
        actor: current.actor, actionType: current.actionType, riskLevel: current.riskLevel,
        approvalStatus: resolved, target: current.target, outcome: resolved === 'approved' ? 'ok' : 'warn',
      }));
    },
    [appendAuditLog]
  );

  const runPcCommand = useCallback<BridgeAgentHandle['sendAgentCommand']>(async (args, timeout) => {
    const failed = (output: string) => ({ ok: false, id: 'pc-' + Date.now(), output, modelUsed: 'PC Control' });
    const locked = () => pinLockEnabledRef.current && !commandPinUnlockedRef.current;
    if (locked()) return failed('Command PIN locked.');
    try {
      if (window.mikiDesktop) return await executeDesktopPcCommand(window.mikiDesktop, args);
      const bridge = bridgeHandleRef.current;
      if (bridge) {
        const approved = await requestOperatorApproval({
          actor: 'pc-bridge', actionType: args.action, target: args.url || args.prompt,
          summary: 'Send this command to ' + PC_DEVICE_LABELS[activePcRef.current] + '?',
        });
        if (!approved || locked() || bridgeHandleRef.current !== bridge) return failed('PC command cancelled.');
        return await bridge.sendAgentCommand(args, timeout);
      }
      const userId = userIdRef.current;
      const targetDevice = activePcRef.current;
      if (!userId || !isDeviceHeartbeatFresh(heartbeatRef.current[targetDevice])) {
        return failed('No connected PC. Open the Windows app or connect your PC bridge.');
      }
      // Only expose the subset already implemented by the desktop Realtime listener.
      const app = args.action === 'open_app' || isRemoteWindowOrMediaAction(args.action, args.prompt);
      const list = args.action === 'list_files' || args.action === 'find_duplicates';
      if (args.agent !== 'system' || (!app && !list)) return failed('This action requires the Windows desktop app.');
      const queued = await enqueueRemoteDeviceCommand({
        userId, targetDevice, sourcePlatform: runtimePlatform,
        toolName: app ? 'control_pc_app_and_terminal' : 'manage_local_files_and_docs',
        payload: app ? { action: args.action, target: args.prompt }
          : { action: args.action === 'list_files' ? 'list' : 'duplicates', folder: args.prompt },
      });
      if (!queued.ok) return failed(queued.error);
      return { id: queued.command.id, ok: true, output: 'Queued for ' + PC_DEVICE_LABELS[targetDevice] + '. Check desktop approval and the activity feed for the result.', modelUsed: 'Realtime Bridge' };
    } catch (error) {
      return failed(error instanceof Error ? error.message : 'PC command failed.');
    }
  }, [requestOperatorApproval, runtimePlatform]);

  const saveCustomArtifact = useCallback(
    (input: {
      title: string;
      contentText: string;
      fileExt: string;
      sourceAgent: string;
      summary: string;
    }) => {
      const artifact = createTextArtifact(input);
      setGeneratedFiles((prev) => [artifact, ...prev].slice(0, 30));
      triggerArtifactDownload(artifact);
      pushLog('OK', 'File Center', `Saved & downloaded: ${artifact.filename}`);
      const uid = userIdRef.current;
      if (uid && syncStateRef.current === 'synced') {
        void insertGeneratedFileDb(uid, artifact).then((saved) => {
          if (saved) {
            setGeneratedFiles((prev) => prev.map((f) => (f.id === artifact.id ? saved : f)));
          }
        });
      }
      return artifact;
    },
    [pushLog]
  );

  const handleProbeProviders = useCallback(async () => {
    setIsProbingProviders(true);
    try {
      const results = await probeAllConfiguredProviders(providers);
      setProbeResults(results);
      setProviders((prev) => applyProbeResultsToProviders(prev, results));
      appendAuditLog(
        buildAuditLogEntry({
          actor: 'ai-router',
          actionType: 'probe_providers',
          riskLevel: 'low',
          approvalStatus: 'auto',
          target: `${results.length} endpoints checked`,
          outcome: results.some((r) => r.status === 'connected') ? 'ok' : 'warn',
        })
      );
      pushLog(
        'INFO',
        'AI Router',
        `Probed ${results.length} endpoints (${results.filter((r) => r.status === 'connected').length} reachable).`
      );
    } finally {
      setIsProbingProviders(false);
    }
  }, [providers, appendAuditLog, pushLog]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      const due = getDueScheduledJobs(scheduledJobs, Date.now());
      if (due.length === 0) return;
      setScheduledJobs((prev) =>
        prev.map((j) =>
          due.some((d) => d.id === j.id) ? advanceJobNextRun(j, Date.now()) : j
        )
      );
      for (const job of due) {
        if (job.action === 'bridge-health') {
          pushLog(
            localPcOnlineRef.current ? 'OK' : 'WARN',
            'Scheduler',
            `PC Bridge check: ${localPcOnlineRef.current ? 'Online' : 'Offline'}.`
          );
        } else if (job.action === 'vault-audit') {
          pushLog(
            'INFO',
            'Scheduler',
            `Vault snapshot: ${docsRef.current.length} entries indexed locally/cloud.`
          );
        } else {
          pushLog('INFO', 'Scheduler', `Triggered scheduled job: ${job.name}.`);
        }
        appendAuditLog(
          buildAuditLogEntry({
            actor: 'scheduler',
            actionType: `schedule:${job.action}`,
            riskLevel: 'low',
            approvalStatus: 'auto',
            target: job.name,
            outcome: 'info',
          })
        );
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [scheduledJobs, pushLog, appendAuditLog]);

  const captureActivity = useCallback(async () => {
    const locked = () => pinLockEnabledRef.current && !commandPinUnlockedRef.current;
    const result = !locked() ? await window.mikiDesktop?.listWindows?.().catch(()=>null) : null;
    return pcActivity({
      locked:locked(),windows:result?.ok ? result.data?.windows : undefined,
      video:activeVideoJobRef.current, tasks:narratorRef.current?.getActiveTasks() || [],
      update:updateStatusRef.current,percent:updateProgressRef.current?.percent,
    });
  }, []);

  const readPcActivity = useCallback(async () => {
    const device = activePcRef.current;
    const uid = userIdRef.current;
    if (!uid) return 'PC-র কাজ জানতে অপারেটর অ্যাকাউন্টে লগইন করুন।';
    let hb = pcSnapshotRef.current[device];
    if (window.mikiDesktop) {
      const activity = await captureActivity();
      hb = {deviceId:device,platform:'desktop-electron',lastSeenAt:new Date().toISOString(),
        telemetry:{...telemetryRef.current,activity}};
    } else if (!hb || !isDeviceHeartbeatFresh(hb.lastSeenAt,Date.now(),5000)) {
      const result = await fetchDeviceHeartbeats(uid).catch(()=>null);
      const latest = result?.heartbeats.find(item=>item.deviceId===device);
      if (latest && (!hb || Date.parse(latest.lastSeenAt)>Date.parse(hb.lastSeenAt))) hb=latest;
    }
    if (userIdRef.current!==uid || activePcRef.current!==device ||
        (pinLockEnabledRef.current && !commandPinUnlockedRef.current)) return 'PC সংযোগ বা PIN যাচাই করুন।';
    return pcActivityReply(device,hb);
  }, [captureActivity]);

  // Hybrid Desktop (.exe) live Node OS telemetry + Supabase Realtime device_commands bridge
  useEffect(() => {
    if (runtimePlatform !== 'desktop-electron' || !window.mikiDesktop) return;
    let disposed = false;

    const uid = session?.user.id;
    let publishing = false;
    setRemoteStatus(uid ? 'Connecting to phone…' : 'Sign in to connect a phone');
    const pollDesktop = async () => {
      try {
        const snap = await window.mikiDesktop!.getTelemetry();
        if (disposed) return;
        electronDesktopOnlineRef.current = true;
        setLocalPcOnline(true);
        if (window.mikiDesktop?.engines) {
          void window.mikiDesktop.engines.getStatus().then((status) => {
            if (!disposed) setProviders((list) => list.map((p) => p.id === 'ollama-14b'
              ? { ...p, status: status?.ollama.hasQwen14b ? 'connected' : 'offline' } : p));
          }).catch(() => {});
        }
        setTelemetry((prev) => ({
          ...prev,
          cpuPercent: snap.cpuPercent,
          ramPercent: snap.ramPercent,
          ramUsedGb: snap.ramUsedGb,
          ramTotalGb: snap.ramTotalGb,
          diskPercent: snap.diskPercent || prev.diskPercent,
          diskUsedGb: snap.diskUsedGb || prev.diskUsedGb,
          diskTotalGb: snap.diskTotalGb || prev.diskTotalGb,
          gpuName: snap.gpuName && snap.gpuName.trim() ? snap.gpuName.trim() : prev.gpuName,
          gpuUtilPercent:
            typeof snap.gpuUtilPercent === 'number' ? snap.gpuUtilPercent : prev.gpuUtilPercent,
          gpuTempC: typeof snap.gpuTempC === 'number' ? snap.gpuTempC : prev.gpuTempC,
        }));
        if (uid && uid === userIdRef.current && isSupabaseConfigured && !publishing) {
          publishing = true;
          const activity = await captureActivity().catch(()=>undefined);
          if (disposed || userIdRef.current!==uid) { publishing=false; return; }
          void publishDeviceHeartbeat({
            userId: uid,
            deviceId: activePc,
            platform: runtimePlatform,
            hostname: snap.hostname,
            telemetry: {
              cpuPercent: snap.cpuPercent,
              ramPercent: snap.ramPercent,
              diskPercent: snap.diskPercent,
              uptimeSeconds: snap.uptimeSeconds,
              gpuUtilPercent: snap.gpuUtilPercent, activity,
            },
          }).then(result=>{
            if (disposed) return;
            setRemoteStatus(result.ok ? PC_DEVICE_LABELS[activePc]+' · Phone link available'
              : result.missingSchema ? 'PC link tables missing' : 'PC link unavailable · Check account access');
          }).catch(()=>{
            if (!disposed) setRemoteStatus('PC link offline · Retrying');
          }).finally(()=>{publishing=false;});
        }
      } catch {
        if (!disposed) { electronDesktopOnlineRef.current = false; setLocalPcOnline(false); }
      }
    };

    void pollDesktop();
    const timer = window.setInterval(pollDesktop, 15_000);
    window.addEventListener('online',pollDesktop);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener('online',pollDesktop);
    };
  }, [runtimePlatform, activePc, session?.user.id, captureActivity, pinLockEnabled, commandPinUnlocked]);

  useEffect(() => {
    const uid = session?.user?.id;
    if (!uid || !isSupabaseConfigured) {
      if (runtimePlatform !== 'desktop-electron' && !bridgeHandleRef.current) {
        setLocalPcOnline(false);
        setRemoteStatus('Sign in on this device and in the Windows app');
      }
      return;
    }

    let disposed = false;
    const heartbeat = (hb: import('./services/deviceBridge').DeviceHeartbeatRow) => {
      if (disposed || runtimePlatform === 'desktop-electron') return;
      if (hb.deviceId !== 'home' && hb.deviceId !== 'office') return;
      if (!isDeviceHeartbeatFresh(hb.lastSeenAt)) return;
      const prev = pcSnapshotRef.current[hb.deviceId];
      if (prev && Date.parse(prev.lastSeenAt)>Date.parse(hb.lastSeenAt)) return;
      pcSnapshotRef.current[hb.deviceId] = hb;
      if (bridgeHandleRef.current) return;
      heartbeatRef.current[hb.deviceId] = hb.lastSeenAt;
      if (hb.deviceId !== activePcRef.current) {
        if (pcMode !== 'auto' || isDeviceHeartbeatFresh(heartbeatRef.current[activePcRef.current])) return;
        activePcRef.current = hb.deviceId;
        setActivePc(hb.deviceId);
      }
      setLocalPcOnline(true);
      setRemoteStatus(PC_DEVICE_LABELS[hb.deviceId]+' · Connected via Supabase');
      const data = hb.telemetry;
      if (data && typeof data.cpuPercent === 'number') {
        setTelemetry(prev => ({
          ...prev, cpuPercent: Number(data.cpuPercent), ramPercent: Number(data.ramPercent ?? prev.ramPercent),
          diskPercent: Number(data.diskPercent ?? prev.diskPercent),
          gpuUtilPercent: Number(data.gpuUtilPercent ?? prev.gpuUtilPercent),
        }));
      }
    };
    const poll = async () => {
      if (runtimePlatform === 'desktop-electron') return;
      const res = await fetchDeviceHeartbeats(uid);
      if (disposed) return;
      if (res.ok) res.heartbeats.forEach(heartbeat);
      if (bridgeHandleRef.current) return;
      const connected = isDeviceHeartbeatFresh(heartbeatRef.current[activePcRef.current]);
      setLocalPcOnline(connected);
      if (!connected) {
        const target = pcMode === 'auto' ? 'PC' : PC_DEVICE_LABELS[pcMode];
        setRemoteStatus(!res.ok ? (res.missingSchema ? 'PC link tables missing' : 'Check connection and account access')
          : target+' offline · Open the Windows app and sign in');
      }
    };
    const inFlight = new Set<string>();
    const onCommand = (cmd: import('./services/deviceBridge').DeviceCommandRow, eventType: 'INSERT' | 'UPDATE') => {
        if (disposed) return;
        if (runtimePlatform !== 'desktop-electron' || !window.mikiDesktop) {
          if (eventType==='UPDATE' && cmd.resultOutput && cmd.toolName==='start_pc_video' && cmd.userId===uid &&
              cmd.targetDevice===activePcRef.current && cmd.sourcePlatform===runtimePlatform &&
              ['completed','denied','failed'].includes(cmd.status)) {
            const output = cmd.resultOutput.slice(0,320);
            setVideoQuestion(output);
            setMessages(prev=>[...prev,{id:'pc-video-'+cmd.id,sender:'miki',text:output,
              timestamp:formatLogTime(new Date()),mode:'text',modelUsed:'MIKI PC Video'}]);
          }
          if (eventType === 'UPDATE' && cmd.resultOutput) {
            pushLog(
              cmd.status === 'completed' ? 'OK' : cmd.status === 'failed' || cmd.status === 'denied' ? 'WARN' : 'INFO',
              'Remote PC',
              `${cmd.toolName}: ${cmd.resultOutput.slice(0, 120)}`
            );
          }
          return;
        }
        if (eventType !== 'INSERT' || cmd.userId !== uid || cmd.status !== 'queued' || cmd.targetDevice !== activePc) return;

        if (inFlight.has(cmd.id)) return;
        inFlight.add(cmd.id);
        void (async () => {
          const canRun = () => !disposed && userIdRef.current === uid && activePcRef.current === cmd.targetDevice &&
            (!pinLockEnabledRef.current || commandPinUnlockedRef.current) && isDeviceHeartbeatFresh(cmd.createdAt, Date.now(), 90_000);
          if (!canRun()) {
            await updateDeviceCommandStatus(uid, cmd.id, 'denied', 'PC locked or command expired.');
            return;
          }
          const effectiveRisk = classifyDeviceCommandRisk(cmd.toolName, cmd.payload);
          const isLowRiskAuto = effectiveRisk === 'low' && autoApproveSafeRef.current &&
            cmd.toolName === 'control_pc_app_and_terminal' && cmd.payload.action === 'open_app';
          if (!isLowRiskAuto) {
            const approved = await requestOperatorApproval({
              actor: `remote:${cmd.sourcePlatform}`,
              riskLevel: effectiveRisk,
              actionType: cmd.toolName,
              target: JSON.stringify(cmd.payload).slice(0, 180),
              summary: cmd.toolName==='start_pc_video'
                ? 'Create and save a video on this PC? '+String(cmd.payload.durationSec)+' seconds · '+String(cmd.payload.motionMode)+'. Google may charge for text, speech, images and video. Local AI takes over on technical errors.'
                : `Remote command from ${cmd.sourcePlatform} wants to run ${cmd.toolName} (${effectiveRisk} risk).`,
            });
            if (!approved) {
              await updateDeviceCommandStatus(uid, cmd.id, 'denied', 'Declined by desktop Operator.');
              return;
            }
          }

          if (!canRun()) {
            await updateDeviceCommandStatus(uid, cmd.id, 'denied', 'Session changed or command expired.');
            return;
          }
          if (!await updateDeviceCommandStatus(uid, cmd.id, 'running')) return;
          if (!canRun()) {
            await updateDeviceCommandStatus(uid, cmd.id, 'failed', 'Session changed or command expired.');
            return;
          }
          try {
            let res: { ok: boolean; output: string } = { ok: false, output: 'Unsupported desktop tool.' };
            if (cmd.toolName==='start_pc_video') {
              res = startDesktopVideoRef.current?.(cmd.payload) || {ok:false,output:'Video Studio is not ready.'};
            } else if (cmd.toolName === 'control_pc_app_and_terminal') {
              const action = String(cmd.payload.action || '');
              const target = String(cmd.payload.target || '');
              if (action === 'run_command') res = await window.mikiDesktop!.runAllowedCommand(target);
              if (action === 'open_app') res = await window.mikiDesktop!.openAllowedApp(target);
              if (isRemoteWindowOrMediaAction(action, target)) {
                res = await executeDesktopPcCommand(window.mikiDesktop!, { agent: 'system', action, prompt: target });
              }
            } else if (cmd.toolName === 'control_mouse_keyboard_screen') {
              const action = String(cmd.payload.action || '');
              if (action === 'screenshot') {
                const shot = await window.mikiDesktop!.captureScreenBase64();
                res = shot.ok
                  ? { ok: true, output: `Captured screenshot (${shot.mimeType || 'image/jpeg'}, ${Math.round(((shot.base64?.length || 0) * 3) / 4 / 1024)}KB).` }
                  : { ok: false, output: shot.error || 'Screenshot failed.' };
              } else if (action === 'click' || action === 'move' || action === 'type' || action === 'hotkey') {
                res = await window.mikiDesktop!.guiAction({
                  action,
                  x: Number(cmd.payload.x ?? 0),
                  y: Number(cmd.payload.y ?? 0),
                  text: typeof cmd.payload.text === 'string' ? cmd.payload.text : undefined,
                  keys: typeof cmd.payload.keys === 'string' ? cmd.payload.keys : undefined,
                });
              }
            } else if (cmd.toolName === 'manage_local_files_and_docs') {
              const action = String(cmd.payload.action || 'list');
              const folder = (cmd.payload.folder as 'downloads' | 'documents' | 'desktop') || 'downloads';
              const filename = String(cmd.payload.filename || '');
              if (action === 'duplicates') {
                res = await window.mikiDesktop!.findDuplicateFiles(folder);
              } else if (action === 'read') {
                res = await window.mikiDesktop!.readUserTextFile(folder, filename);
              } else if (action === 'write') {
                res = await window.mikiDesktop!.writeUserTextFile(folder, filename, String(cmd.payload.content || ''));
              } else if (action === 'list') {
                const result = await window.mikiDesktop!.listUserFiles(folder, filename);
                const names = Array.isArray(result.data?.entries)
                  ? result.data.entries.slice(0, 12).map(entry => String(entry.name)).join(', ') : '';
                res = { ok: result.ok, output: [result.output, names].filter(Boolean).join(' ') };
              }
            }
            await updateDeviceCommandStatus(uid, cmd.id, res.ok ? 'completed' : 'failed', res.output);
            appendAuditLog(
              buildAuditLogEntry({
                actor: `remote:${cmd.sourcePlatform}`,
                actionType: cmd.toolName,
                riskLevel: effectiveRisk,
                approvalStatus: isLowRiskAuto ? 'auto' : 'approved',
                target: JSON.stringify(cmd.payload).slice(0, 140),
                outcome: res.ok ? 'ok' : 'error',
              })
            );
          } catch (err) {
            await updateDeviceCommandStatus(
              uid,
              cmd.id,
              'failed',
              err instanceof Error ? err.message : 'Desktop execution error.'
            );
          }
        })().catch(() => pushLog('WARN', 'Remote PC', 'Remote request failed.'))
          .finally(() => inFlight.delete(cmd.id));
    };
    const unsubscribe = subscribeDeviceRealtime(uid, {onHeartbeat: heartbeat, onCommand});
    const refresh = async () => {
      if (runtimePlatform !== 'desktop-electron') return poll();
      if (inFlight.size || disposed || approvalResolverRef.current) return;
      const queued = await pendingCommands(uid, activePc);
      if (!disposed && queued.length) onCommand(queued[0], 'INSERT');
    };
    let polling=false;
    const tick = () => {
      if (disposed || polling) return;
      polling=true;
      void refresh().catch(() => {
        if (!disposed) pushLog('WARN','Remote PC','Status refresh failed.');
      }).finally(()=>{polling=false;});
    };
    const wake = () => { if (!document.hidden) tick(); };
    tick();
    const timer = window.setInterval(tick, 12000);
    window.addEventListener('online', tick);
    document.addEventListener('visibilitychange', wake);

    return () => {
      disposed = true;
      window.clearInterval(timer);
      window.removeEventListener('online', tick);
      document.removeEventListener('visibilitychange', wake);
      heartbeatRef.current = {};
      pcSnapshotRef.current = {};
      unsubscribe();
    };
  }, [session?.user?.id, runtimePlatform, activePc, pcMode, pushLog, requestOperatorApproval, appendAuditLog]);

  const handleSaveOperatorProfile = useCallback(
    (next: OperatorProfile) => {
      setOperatorProfile(next);
      const uid = userIdRef.current;
      if (uid && syncStateRef.current === 'synced') {
        void upsertOperatorProfileDb(uid, next);
      }
      pushLog('OK', 'Profile', `Operator profile updated (${next.displayName}).`);
    },
    [pushLog]
  );

  const handleSavePreviewToFiles = useCallback(
    (item: PreviewItem, format: 'csv' | 'md' | 'txt' | 'html' | 'json') => {
      let contentText = item.content;
      let ext = format;
      if (item.items && item.items.length > 0) {
        if (format === 'json') {
          contentText = JSON.stringify(item.items, null, 2);
          ext = 'json';
        } else if (format === 'md') {
          contentText = buildTrendsMarkdown(item.title, item.items);
          ext = 'md';
        } else {
          contentText = buildTrendsCsv(item.items);
          ext = 'csv';
        }
      }
      const artifact = createTextArtifact({
        title: item.title,
        contentText,
        fileExt: ext,
        sourceAgent: item.agent ?? 'research',
        summary: item.items?.length
          ? `${item.items.length} live headlines exported (${ext.toUpperCase()})`
          : `Saved output from ${item.agent ?? 'MIKI'} (${ext.toUpperCase()})`,
      });
      setGeneratedFiles((prev) => [artifact, ...prev].slice(0, 30));
      triggerArtifactDownload(artifact);
      pushLog('OK', 'File Center', `Ready & downloaded: ${artifact.filename}`);
      const uid = userIdRef.current;
      if (uid && syncStateRef.current === 'synced') {
        void insertGeneratedFileDb(uid, artifact).then((saved) => {
          if (saved) {
            setGeneratedFiles((prev) =>
              prev.map((f) => (f.id === artifact.id ? saved : f))
            );
          }
        });
      }
    },
    [pushLog]
  );

  const handleDeleteGeneratedFile = useCallback((id: string) => {
    setGeneratedFiles((prev) => prev.filter((f) => f.id !== id));
    const uid = userIdRef.current;
    if (uid && syncStateRef.current === 'synced') {
      void deleteGeneratedFileDb(uid, id);
    }
  }, []);

  const handleAddKnowledgeDoc = useCallback(
    (doc: Omit<KnowledgeDoc, 'id' | 'lastIndexed' | 'status'>) => {
      const localDoc: KnowledgeDoc = {
        ...doc,
        id: `doc-${Date.now()}`,
        lastIndexed: 'Just now',
        status: 'indexed',
      };
      setDocs((prev) => [localDoc, ...prev]);
      pushLog('OK', 'Knowledge Vault', `Saved "${doc.title}" to vault.`);
      const uid = userIdRef.current;
      if (uid && syncStateRef.current === 'synced') {
        void insertKnowledgeDocDb(uid, doc).then((saved) => {
          if (saved) {
            setDocs((prev) => prev.map((d) => (d.id === localDoc.id ? saved : d)));
          }
        });
      }
    },
    [pushLog]
  );

  const handleDeleteKnowledgeDoc = useCallback((id: string) => {
    setDocs((prev) => prev.filter((d) => d.id !== id));
    const uid = userIdRef.current;
    if (uid && syncStateRef.current === 'synced') {
      void deleteKnowledgeDocDb(uid, id);
    }
  }, []);

  const upsertPreviewItem = useCallback((item: PreviewItem) => {
    setLatestPreviewItem(item);
    setPreviewHistory((prev) => {
      const withoutSame = prev.filter((p) => p.id !== item.id);
      return [item, ...withoutSame].slice(0, 8);
    });
  }, []);

  const handleClearPreview = useCallback(() => {
    setLatestPreviewItem(null);
    setPreviewHistory([]);
    pushLog('OK', 'MIKI', 'Cleared Agent Live Preview.');
  }, [pushLog]);

  // Periodically sync auto-registered Home & Office PC URLs from the Cloudflare Worker
  const refreshRemotePcUrls = useCallback(async (manual = false) => {
    if (!session || window.mikiDesktop) return;
    const fetched = await fetchRemotePcUrls();
    if (session.user.id !== userIdRef.current) return;
    if (fetched.home || fetched.office) {
      setRemotePcUrls((prev) => {
        if (prev.home === fetched.home && prev.office === fetched.office) {
          return prev;
        }
        return fetched;
      });
      if (manual) {
        pushLog('OK', 'MIKI', 'Synced latest Home & Office PC URLs.');
      }
    } else {
      setRemotePcUrls({});
      if (manual) pushLog('INFO', 'MIKI', 'No auto-registered PC URLs found yet.');
    }
  }, [pushLog, session]);

  useEffect(() => {
    if (!session || window.mikiDesktop) { setRemotePcUrls({}); return; }
    void refreshRemotePcUrls(false);
    const intervalMs = localPcOnline ? 60000 : 10000;
    const id = window.setInterval(() => {
      void refreshRemotePcUrls(false);
    }, intervalMs);
    const onWake = () => {
      void refreshRemotePcUrls(false);
    };
    window.addEventListener('online', onWake);
    window.addEventListener('focus', onWake);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') onWake();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('online', onWake);
      window.removeEventListener('focus', onWake);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [localPcOnline, refreshRemotePcUrls]);

  const homeBridgeUrl = bridgeUrls.home;
  const officeBridgeUrl = bridgeUrls.office;

  // Subscribe to Home & Office PC bridges (runs in both signed-in and Local Mode; auto-connects whichever PC is live!)
  useEffect(() => {

    if (window.mikiDesktop) { setLocalPcOnline(electronDesktopOnlineRef.current); return; }
    const urlByDevice: Record<PcDeviceId, string> = {
      home: homeBridgeUrl,
      office: officeBridgeUrl,
    };
    const targetDevices: PcDeviceId[] =
      pcMode === 'auto' ? ['home', 'office'] : [pcMode];

    const deviceOnline: Record<PcDeviceId, boolean> = { home: false, office: false };
    const deviceHandles: Partial<Record<PcDeviceId, BridgeAgentHandle | null>> = {};
    const lastErrors: Partial<Record<PcDeviceId, string>> = {};
    let currentConnectedDevice: PcDeviceId | null = null;

    const syncAggregateStatus = () => {
      const nextOnlineDevice: PcDeviceId | null =
        deviceOnline.home && deviceOnline.office
          ? activePcRef.current
          : deviceOnline.office
            ? 'office'
            : deviceOnline.home
              ? 'home'
              : null;

      const desktopNativeOnline = electronDesktopOnlineRef.current;
      const isAnyOnline = nextOnlineDevice !== null || desktopNativeOnline || isDeviceHeartbeatFresh(heartbeatRef.current[activePcRef.current]);
      setLocalPcOnline(isAnyOnline);
      if (nextOnlineDevice && !desktopNativeOnline) {
        setActivePc(nextOnlineDevice);
        activePcRef.current = nextOnlineDevice;
        bridgeHandleRef.current = deviceHandles[nextOnlineDevice] ?? null;
      } else {
        bridgeHandleRef.current = null;
      }

      if (prevPcOnlineRef.current !== isAnyOnline || currentConnectedDevice !== nextOnlineDevice) {
        prevPcOnlineRef.current = isAnyOnline;
        currentConnectedDevice = nextOnlineDevice;
        if (nextOnlineDevice) {
          pushLog(
            'OK',
            'MIKI',
            `${PC_DEVICE_LABELS[nextOnlineDevice]} Online (Live) — auto-connected.`
          );
        } else if (isAnyOnline && !desktopNativeOnline) {
          pushLog('OK', 'Remote PC', PC_DEVICE_LABELS[activePcRef.current]+' online via Supabase.');
        } else if (desktopNativeOnline) {
          pushLog(
            'OK',
            'MIKI',
            'Desktop Native PC Control (.exe) Online — auto-connected.'
          );
        } else {
          pushLog(
            'WARN',
            'MIKI',
            pcMode === 'auto'
              ? 'Home & Office PC Offline — Cloud Mode Active. Auto-scanning every 5s.'
              : `${PC_DEVICE_LABELS[pcMode]} Offline — Cloud Mode Active.`
          );
        }
      }
    };

    const unsubs: Array<() => void> = [];
    let anyUrl = false;
    let lastAutoSyncAt = 0;

    for (const dev of targetDevices) {
      const url = urlByDevice[dev];
      if (!url) continue;
      anyUrl = true;
      let hostLabel = url;
      try {
        hostLabel = new URL(url).host;
      } catch {
        // Keep raw URL string if invalid
      }

      unsubs.push(
        subscribeSystemTelemetry(
          INITIAL_TELEMETRY,
          {
            onUpdate: (next, pcOnline, version) => {
              lastErrors[dev] = '';
              deviceOnline[dev] = pcOnline;
              // Only update visible telemetry from the active/connected device
              if (!currentConnectedDevice || currentConnectedDevice === dev || !deviceOnline[currentConnectedDevice]) {
                setTelemetry(next);
                setBridgeVersion(version);
              }
              syncAggregateStatus();
            },
            onStatusChange: (online) => {
              if (online) lastErrors[dev] = '';
              else setBridgeVersion(undefined);
              deviceOnline[dev] = online;
              syncAggregateStatus();
            },
            onBridgeReady: (handle) => {
              deviceHandles[dev] = handle;
              if (!electronDesktopOnlineRef.current && currentConnectedDevice === dev) {
                bridgeHandleRef.current = handle;
              }
            },
            onError: (reason) => {
              const now = Date.now();
              if (now - lastAutoSyncAt > 10000) {
                lastAutoSyncAt = now;
                void refreshRemotePcUrls(false);
              }
              if (lastErrors[dev] === reason) return;
              lastErrors[dev] = reason;
              if (pcMode !== 'auto') {
                pushLog('WARN', 'MIKI', `${PC_DEVICE_LABELS[dev]} (${hostLabel}): ${reason}`);
              }
            },
          },
          url
        )
      );
    }

    if (!anyUrl) {
      syncAggregateStatus();
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [pcMode, homeBridgeUrl, officeBridgeUrl, bridgeReconnectNonce, pushLog, refreshRemotePcUrls]);

  const clearVoiceTimers = useCallback(() => {
    voiceTimersRef.current.forEach((id) => window.clearTimeout(id));
    voiceTimersRef.current = [];
  }, []);

  const stopVoiceSession = useCallback(() => {
    voiceSessionIdRef.current += 1;
    voiceVerifiedHoldUntilRef.current = 0;
    neuralVerifiedUntilRef.current = 0;
    if (voiceSwitchTimerRef.current !== null) {
      window.clearTimeout(voiceSwitchTimerRef.current);
      voiceSwitchTimerRef.current = null;
    }
    clearVoiceTimers();
    activeVoiceTurnRef.current = null;
    lastVerifyChunksRef.current = [];
    neuralVerifyBufferRef.current = [];
    if (liveClientRef.current) {
      liveClientRef.current.stop();
      liveClientRef.current = null;
    }
    setIsMutedByVoice(false);
    setVoiceOutputLevel(0);
    setVoiceState('idle');
    setLastTranscript('');
  }, [clearVoiceTimers]);

  // A disconnected session must not restart after sign-out or failed verification.
  useEffect(()=>{
    if (!session && liveClientRef.current) stopVoiceSession();
  },[session,stopVoiceSession]);

  // Cleanup active Gemini Live audio session on unmount
  useEffect(() => {
    return () => {
      voiceSessionIdRef.current += 1;
      if (voiceSwitchTimerRef.current !== null) {
        window.clearTimeout(voiceSwitchTimerRef.current);
        voiceSwitchTimerRef.current = null;
      }
      voiceTimersRef.current.forEach((id) => window.clearTimeout(id));
      if (liveClientRef.current) {
        liveClientRef.current.stop();
        liveClientRef.current = null;
      }
      browserExportAbortRef.current?.abort();
      narratorRef.current?.clear();
    };
  }, []);

  // Initialize proactive Bengali progress narrator for long-running concurrent tasks
  useEffect(() => {
    const narrator = new ProgressNarrator({
      firstDelayMs: 6000,
      secondDelayMs: 18000,
      repeatDelayMs: 20000,
      maxNudgesPerTask: 4,
      cooldownMs: 5500,
      onNarrate: (ev) => {
        pushLog('INFO', 'MIKI', ev.message);
        setLastTranscript(ev.message);
        // Speak warmly through live voice session if active (without interrupting tools)
        const client = liveClientRef.current;
        if (client && !client.getMutedByVoice()) {
          client.sendTextTurn(
            `[STATUS UPDATE — DO NOT CALL ANY TOOL. Speak this single short reassuring Bengali update warmly right now]: ${ev.message}`
          );
        }
      },
      onActiveChange: (list) => {
        setActiveTaskLabels(list.map((t) => t.label));
      },
    });
    narratorRef.current = narrator;
    return () => {
      narrator.clear();
      narratorRef.current = null;
    };
  }, [pushLog]);

  // Detect native Electron Video Engine (FFmpeg + optional Remotion) and stream real render progress
  useEffect(() => {
    if (runtimePlatform === 'desktop-electron' && window.mikiDesktop?.video) {
      void window.mikiDesktop.video
        .getStatus()
        .then((status) => {
          if (status) setVideoEngineStatus(status);
        })
        .catch(() => {
          setVideoEngineStatus({
            platform: 'web',
            ffmpegAvailable: false,
            ffmpegPath: null,
            ffmpegSource: 'none',
            remotionAvailable: false,
            downloadsDir: null,
          });
        });

      const unsub = window.mikiDesktop.video.onProgress((payload) => {
        const job: VideoRenderJob = {
          id: String(payload.id || 'video-job'),
          engine:
            payload.engine === 'remotion'
              ? 'remotion'
              : payload.engine === 'browser-webm'
                ? 'browser-webm'
                : 'ffmpeg',
          status: (payload.status as VideoRenderJob['status']) || 'rendering',
          progress: Number(payload.progress ?? 0),
          stage: String(payload.stage || 'Processing video...'),
          resolution: (payload.resolution as VideoRenderJob['resolution']) || videoSpecRef.current.resolution,
          aspect: (payload.aspect as VideoRenderJob['aspect']) || videoSpecRef.current.aspect,
          outputPath: typeof payload.outputPath === 'string' ? payload.outputPath : null,
          filename: typeof payload.filename === 'string' ? payload.filename : null,
          error: typeof payload.error === 'string' ? payload.error : null,
          startedAt: Date.now(),
        };
        setActiveVideoJob(job);
        if (job.status === 'completed') {
          narratorRef.current?.finish('video-render');
          pushLog('OK', 'Video Studio', job.stage);
          pushVideoActivity('done', `সেভ হয়েছে: ${job.filename || 'MP4'}`);
          announceCompletion(
            'ভিডিও রেন্ডার সম্পন্ন',
            `${job.filename || 'Video'} সেভ হয়েছে।`,
            `বস, ভিডিও রেন্ডার শেষ! ${job.filename || 'ভিডিও'} সেভ হয়েছে।`
          );
        } else if (job.status === 'error' || job.status === 'cancelled') {
          narratorRef.current?.finish('video-render');
          pushLog(job.status === 'error' ? 'WARN' : 'INFO', 'Video Studio', job.stage);
          pushVideoActivity('render', job.stage);
        }
      });
      return () => {
        unsub();
      };
    }

    setVideoEngineStatus({
      platform: 'web',
      ffmpegAvailable: false,
      ffmpegPath: null,
      ffmpegSource: 'none',
      remotionAvailable: false,
      downloadsDir: null,
    });
  }, [runtimePlatform, pushLog]);

  const pushVideoActivity = useCallback((kind: VideoStudioActivityItem['kind'], text: string) => {
    const entry: VideoStudioActivityItem = {
      id: `va-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: formatLogTime(new Date()),
      kind,
      text,
    };
    setVideoActivityLog((prev) => [entry, ...prev].slice(0, 24));
  }, []);

  const announceCompletion = useCallback(
    (title: string, detail: string, spokenText?: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setCompletionToasts((prev) => [{ id, title, detail, kind: 'ok' as const }, ...prev].slice(0, 4));
      window.setTimeout(() => {
        setCompletionToasts((prev) => prev.filter((t) => t.id !== id));
      }, 7500);
      if (spokenText && liveClientRef.current && !liveClientRef.current.getMutedByVoice()) {
        liveClientRef.current.sendTextTurn(
          `[STATUS UPDATE — DO NOT CALL ANY TOOL. Speak warmly in 1 short Bengali sentence]: ${spokenText}`
        );
      }
    },
    []
  );

  const requireCommandPin = useCallback((actionLabel: string, callback: () => void) => {
    if (!pinLockEnabledRef.current || commandPinUnlockedRef.current) {
      callback();
      return;
    }
    pendingPinCallbackRef.current = callback;
    setCommandPinActionLabel(actionLabel);
    setCommandPinModalMode(hasStoredCommandPin() ? 'unlock' : 'setup');
    setCommandPinModalOpen(true);
  }, []);

  const handleChangeVideoSpec = useCallback(
    (patch: Partial<VideoProjectSpec>) => {
      setVideoSpec((prev) => ({ ...prev, ...patch }));
      setLastVideoCodeUpdatedAt(Date.now());
      const keys = Object.keys(patch).join(', ');
      if (keys) {
        pushVideoActivity('code', `লাইভ কোড আপডেট হয়েছে: ${keys} → প্রিভিউ সিঙ্ক সম্পন্ন`);
      }
    },
    [pushVideoActivity]
  );

  const handlePickSourceVideo = useCallback(async () => {
    if (runtimePlatform !== 'desktop-electron' || !window.mikiDesktop?.video) return;
    const res = await window.mikiDesktop.video.pickSource();
    if (res.ok && res.data) {
      const sourcePath = String(res.data.sourcePath || '');
      const sourceName = String(res.data.sourceName || 'Selected video');
      setVideoSpec((prev) => ({ ...prev, sourcePath, sourceName }));
      pushLog('OK', 'Video Studio', `Loaded source video: ${sourceName}`);
    } else if (!res.canceled && res.output) {
      pushLog('WARN', 'Video Studio', res.output);
    }
  }, [runtimePlatform, pushLog]);

  const handleCancelVideoRender = useCallback(async () => {
    productionRef.current?.abort();
    browserExportAbortRef.current?.abort();
    browserExportAbortRef.current = null;
    narratorRef.current?.finish('video-render');
    if (runtimePlatform === 'desktop-electron' && window.mikiDesktop?.video) {
      await window.mikiDesktop.video.cancel();
    }
    setActiveVideoJob((prev) =>
      prev ? { ...prev, status: 'cancelled', stage: 'Export cancelled.', progress: 0 } : null
    );
  }, [runtimePlatform]);

  const handleRevealVideoOutput = useCallback(async (outputPath: string) => {
    if (runtimePlatform === 'desktop-electron' && window.mikiDesktop?.video) {
      await window.mikiDesktop.video.reveal(outputPath);
    }
  }, [runtimePlatform]);

  const handleStartVideoRender = useCallback(
    async (
      mode: 'auto' | 'ffmpeg' | 'remotion' | 'browser-webm',
      overrideSpec?: VideoProjectSpec
    ) => {
      const spec = overrideSpec ?? videoSpecRef.current;
      const isElectron = runtimePlatform === 'desktop-electron' && Boolean(window.mikiDesktop?.video);
      if (spec.sourcePath && mode === 'auto' && (!videoEngineStatus?.ffmpegAvailable || spec.outputFormat === 'webm')) {
        pushVideoActivity('render', 'Source clip editing requires FFmpeg and MP4. Choose MP4 first.');
        return;
      }
      const chosenEngine: VideoRenderJob['engine'] =
        mode === 'auto'
          ? isElectron && spec.sourcePath && videoEngineStatus?.ffmpegAvailable
            ? 'ffmpeg'
            : 'browser-webm'
          : mode;

      narratorRef.current?.start(
        'video-render',
        `${spec.resolution.toUpperCase()} ${spec.aspect} ভিডিও রেন্ডার`
      );

      setDismissedGlobalJobId(null);

      if (chosenEngine === 'ffmpeg' && isElectron && window.mikiDesktop?.video) {
        const res = await window.mikiDesktop.video.renderFfmpeg({ ...spec });
        if (!res.ok) {
          pushLog('WARN', 'Video Studio', `FFmpeg fallback: ${res.output}`);
          pushVideoActivity('render', res.output);
          if (spec.sourcePath || mode !== 'auto') {
            narratorRef.current?.finish('video-render');
            setActiveVideoJob({
              id: `ff-err-${Date.now()}`,
              engine: 'ffmpeg',
              status: 'error',
              progress: 0,
              stage: res.output,
              resolution: spec.resolution,
              aspect: spec.aspect,
              error: res.output,
              startedAt: Date.now(),
            });
            return;
          }
        } else {
          return;
        }
      }

      if (chosenEngine === 'remotion' && isElectron && window.mikiDesktop?.video) {
        const res = await window.mikiDesktop.video.renderRemotion({ ...spec });
        if (!res.ok) {
          pushLog('WARN', 'Video Studio', `Native Remotion fallback: ${res.output}`);
          pushVideoActivity('render', `Native Remotion প্রস্তুত নয় (${res.output}) — সরাসরি WebM এক্সপোর্টে যাচ্ছি...`);
          if (mode !== 'auto') {
            narratorRef.current?.finish('video-render');
            setActiveVideoJob({
              id: `rm-err-${Date.now()}`,
              engine: 'remotion',
              status: 'error',
              progress: 0,
              stage: res.output,
              resolution: spec.resolution,
              aspect: spec.aspect,
              error: res.output,
              startedAt: Date.now(),
            });
            return;
          }
        } else {
          return;
        }
      }

      const wantsMp4ViaFfmpeg =
        mode !== 'browser-webm' &&
        (spec.outputFormat ?? 'mp4') !== 'webm' &&
        isElectron &&
        Boolean(videoEngineStatus?.ffmpegAvailable) &&
        typeof window.mikiDesktop?.video?.convertToMp4 === 'function';

      // Multi-scene topic renderer -> real H.264 MP4 via bundled FFmpeg on Windows (.exe),
      // or direct WebM download on Web preview.
      browserExportAbortRef.current?.abort();
      const abortCtrl = new AbortController();
      browserExportAbortRef.current = abortCtrl;
      const jobId = `vid-${Date.now().toString(36)}`;
      setActiveVideoJob({
        id: jobId,
        engine: wantsMp4ViaFfmpeg ? 'ffmpeg' : 'browser-webm',
        status: 'preparing',
        progress: 1,
        stage: wantsMp4ViaFfmpeg
          ? `Preparing ${spec.resolution.toUpperCase()} ${spec.aspect} MP4 render...`
          : `Preparing ${spec.resolution.toUpperCase()} ${spec.aspect} WebM export...`,
        resolution: spec.resolution,
        aspect: spec.aspect,
        startedAt: Date.now(),
      });

      try {
        if(wantsMp4ViaFfmpeg && window.mikiDesktop?.video?.convertToMp4) {
          const cinema=await cinemaInputs(spec,abortCtrl.signal);
          if(cinema){
            abortCtrl.signal.throwIfAborted();
            const result=await window.mikiDesktop.video.convertToMp4({
              cinema,title:spec.title,outputFilename:spec.outputFilename || spec.title,
              resolution:spec.resolution,aspect:spec.aspect,fps:spec.fps,durationSec:spec.durationSec,muteAudio:spec.muteAudio,
            });
            abortCtrl.signal.throwIfAborted();
            if(result.ok)return;
            throw Error(result.output || 'FFmpeg assembly failed.');
          }
        }
        const { blob, filename } = await exportBrowserWebmVideo(
          spec,
          (pct, stage) => {
            const scaledPct = wantsMp4ViaFfmpeg ? Math.max(1, Math.round(pct * 0.64)) : pct;
            setActiveVideoJob((prev) =>
              prev && prev.id === jobId
                ? {
                    ...prev,
                    status: 'rendering',
                    progress: scaledPct,
                    stage: wantsMp4ViaFfmpeg
                      ? `Rendering scenes · ${scaledPct}% (${spec.resolution.toUpperCase()})`
                      : stage,
                  }
                : prev
            );
          },
          abortCtrl.signal
        );

        abortCtrl.signal.throwIfAborted();
        if (wantsMp4ViaFfmpeg && window.mikiDesktop?.video?.convertToMp4) {
          setActiveVideoJob((prev) =>
            prev && prev.id === jobId
              ? {
                  ...prev,
                  engine: 'ffmpeg',
                  status: 'rendering',
                  progress: 65,
                  stage: `Encoding H.264 MP4 with FFmpeg (${spec.resolution.toUpperCase()})...`,
                }
              : prev
          );
          const bytes = new Uint8Array(await blob.arrayBuffer());
          abortCtrl.signal.throwIfAborted();
          const mp4Res = await window.mikiDesktop.video.convertToMp4({
            bytes,
            title: spec.title,
            outputFilename: spec.outputFilename || spec.title,
            resolution: spec.resolution,
            aspect: spec.aspect,
            fps: spec.fps,
            durationSec: spec.durationSec,
            muteAudio: spec.muteAudio,
          });
          abortCtrl.signal.throwIfAborted();
          if (mp4Res.ok) return; // the native job emits its own completion event
          throw Error(mp4Res.output || 'MP4 conversion failed.');
        }

        if (isElectron && window.mikiDesktop?.video) {
          if (mode !== 'browser-webm' && spec.outputFormat === 'mp4') throw Error('MP4 encoder unavailable. Choose WebM.');
          const bytes = new Uint8Array(await blob.arrayBuffer());
          abortCtrl.signal.throwIfAborted();
          const result = await window.mikiDesktop.video.saveWebm({
            bytes, title: spec.outputFilename || spec.title, resolution: spec.resolution, aspect: spec.aspect,
          });
          if (!result.ok) throw Error(result.output);
          const outputPath = String(result.data?.outputPath);
          const saved = String(result.data?.filename);
          setActiveVideoJob({ id: jobId, engine: 'browser-webm', status: 'completed',
            stage: outputPath, outputPath, filename: saved, resolution: spec.resolution, aspect: spec.aspect,
            progress: 100, startedAt: Date.now(), finishedAt: Date.now() });
          pushVideoActivity('done', outputPath);
          announceCompletion('ভিডিও সেভ হয়েছে', outputPath, 'ভিডিও সেভ হয়েছে।');
          return;
        }
        const phonePath = await saveAndroidVideo(blob, spec.title, abortCtrl.signal);
        if (phonePath) {
          setActiveVideoJob({id:jobId, engine:'browser-webm', status:'completed', progress:100,
            filename, stage:phonePath, resolution:spec.resolution, aspect:spec.aspect,
            startedAt:Date.now(),finishedAt:Date.now()});
          pushVideoActivity('done', phonePath);
          announceCompletion('ভিডিও সেভ হয়েছে', phonePath, 'ভিডিও সেভ হয়েছে।');
          return;
        }
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);

        setActiveVideoJob({
          id: jobId,
          engine: 'browser-webm',
          status: 'completed',
          progress: 100,
          stage: `Downloaded ${filename}`,
          resolution: spec.resolution,
          aspect: spec.aspect,
          filename,
          startedAt: Date.now(),
          finishedAt: Date.now(),
        });
        pushLog('OK', 'Video Studio', `Downloaded ${filename} (${Math.round(blob.size / 1024)} KB).`);
        pushVideoActivity('done', `ডাউনলোড সম্পন্ন: ${filename} (${Math.round(blob.size / 1024)} KB)`);
        announceCompletion(
          'ভিডিও ডাউনলোড সম্পন্ন',
          `${filename} (${Math.round(blob.size / 1024)} KB) ব্রাউজারে ডাউনলোড শুরু হয়েছে।`,
          `বস, "${filename}" ভিডিওর ডাউনলোড শুরু হয়েছে।`
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Video export failed.';
        setActiveVideoJob({
          id: jobId,
          engine: 'browser-webm',
          status: abortCtrl.signal.aborted ? 'cancelled' : 'error',
          progress: 0,
          stage: msg,
          resolution: spec.resolution,
          aspect: spec.aspect,
          error: abortCtrl.signal.aborted ? null : msg,
          startedAt: Date.now(),
        });
        pushLog(abortCtrl.signal.aborted ? 'INFO' : 'WARN', 'Video Studio', msg);
        pushVideoActivity('render', msg);
        if (productionRef.current && !abortCtrl.signal.aborted) throw err;
      } finally {
        browserExportAbortRef.current = null;
        narratorRef.current?.finish('video-render');
      }
    },
    [runtimePlatform, videoEngineStatus, pushLog, pushVideoActivity, announceCompletion]
  );

  const generateAndSave = useCallback(async (spec: VideoProjectSpec, approvedOnDesktop=false) => {
    if (productionRef.current || browserExportAbortRef.current) return;
    if (!approvedOnDesktop && spec.motionMode && spec.motionMode!=='slides') {
      const owner = spec.motionMode==='dialogue' && (spec.voiceEngine==='local-cloned' || !!spec.recordedSpeech);
      const notice = owner ? 'Local Wan S2V • Owner audio stays on this PC. Gemini script and image charges may apply.' :
        'Gemini Omni 720p • '+spec.durationSec+' seconds. Google may charge for video, images, text and speech. Cancelling may not stop charges for submitted shots.';
      if (!window.confirm(notice+'\nভিডিও তৈরি শুরু করবেন?')) return;
    }
    const ctrl = new AbortController();
    productionRef.current = ctrl;
    const base = { id: 'ai-' + Date.now(), engine: 'browser-webm' as const, resolution: spec.resolution,
      aspect: spec.aspect, startedAt: Date.now() };
    setDismissedGlobalJobId(null);
    setActiveSection('video-studio');
    try {
      if (spec.motionMode==='dialogue' && (spec.recordedSpeech || spec.voiceEngine==='local-cloned')) {
        const local = await window.mikiDesktop?.engines?.getStatus();
        if (!local?.comfyui.wan?.dialogue) throw Error('Local Lip Sync needs the Windows app, ComfyUI and completed Wan S2V downloads.');
        ctrl.signal.throwIfAborted();
      }
      const ready = await produceVideo(spec, ctrl.signal, (stage, progress) => {
        setActiveVideoJob({ ...base, status: 'preparing', stage, progress });
        pushVideoActivity('code', stage);
      });
      ctrl.signal.throwIfAborted();
      setVideoSpec(ready);
      setLastVideoCodeUpdatedAt(Date.now());
      await handleStartVideoRender('auto', ready);
    } catch (err) {
      if (ctrl.signal.aborted) return;
      const stage = err instanceof Error ? err.message : 'Video generation failed.';
      setActiveVideoJob({ ...base, status: 'error', stage, error: stage, progress: 0 });
      pushVideoActivity('render', stage);
      pushLog('WARN', 'Video Studio', stage);
      setLastTranscript(stage);
      setMessages(prev=>[...prev,{id:base.id+'-error',sender:'miki',text:stage,
        timestamp:formatLogTime(new Date()),mode:'text',modelUsed:'Video Studio'}]);
      const client=liveClientRef.current;
      if (client && !client.getMutedByVoice()) {
        client.sendTextTurn('[STATUS UPDATE. Do not call tools. Say in Bengali that the video failed and details are shown in Video Studio.]');
      }
    } finally {
      productionRef.current = null;
    }
  }, [handleStartVideoRender, pushLog, pushVideoActivity]);

  const startDesktopVideo = useCallback((payload:Record<string,unknown>) => {
    if (productionRef.current || browserExportAbortRef.current) return {ok:false,output:'PC-তে আগের ভিডিওর কাজ চলছে।'};
    const spec = readPcVideo(payload);
    setVideoSpec(spec);
    void generateAndSave(spec,true);
    return {ok:true,output:'PC-তে ভিডিও তৈরির কাজ শুরু হয়েছে। অগ্রগতি জানতে বলুন “পিসিতে ভিডিও কতদূর?”'};
  }, [generateAndSave]);
  useEffect(()=>{ startDesktopVideoRef.current=startDesktopVideo; },[startDesktopVideo]);

  const startVideo = useCallback((spec:VideoProjectSpec) => {
    if (!usePcForVideo || window.mikiDesktop) {
      void generateAndSave(spec);
      return productionRef.current ? {ok:true,summary:'ভিডিওর কাজ শুরু হয়েছে। সেভ হলে জানাব।'} :
        {ok:false,summary:'ভিডিও শুরু হয়নি।'};
    }
    const userId=userIdRef.current, targetDevice=activePcRef.current;
    if (!userId || !isDeviceHeartbeatFresh(pcSnapshotRef.current[targetDevice]?.lastSeenAt)) {
      return {ok:false,summary:'Windows অ্যাপ খুলে একই অ্যাকাউন্ট দিয়ে লগইন করুন।'};
    }
    if (sendingVideoRef.current) return {ok:false,summary:'PC-তে অনুরোধ পাঠানো হচ্ছে।'};
    try {
      const payload=pcVideoPayload(spec);
      readPcVideo(payload);
      sendingVideoRef.current=true;
      void enqueueRemoteDeviceCommand({userId,targetDevice,sourcePlatform:runtimePlatform,toolName:'start_pc_video',payload})
        .then(result=>{
          if (userIdRef.current!==userId) return;
          if (!result.ok) throw Error('Could not queue video');
          pushVideoActivity('preview','PC-তে অনুমতির অপেক্ষায়।');
        })
        .catch(()=>{ if(userIdRef.current===userId) setVideoQuestion('PC-তে অনুরোধ পাঠানো যায়নি। সংযোগ পরীক্ষা করুন।'); })
        .finally(()=>{sendingVideoRef.current=false;});
      return {ok:true,summary:'PC-তে অনুরোধ পাঠাচ্ছি। Windows অ্যাপে অনুমতি দিলে ভিডিও শুরু হবে।'};
    } catch (err) {
      return {ok:false,summary:err instanceof Error ? err.message : 'ভিডিওর তথ্য যাচাই করুন।'};
    }
  }, [generateAndSave, usePcForVideo, runtimePlatform, pushVideoActivity]);

  const handleApplyVideoCommand = useCallback(
    (commandText: string, create = false): { ok: boolean; summary: string } => {
      const intent = parseVideoCommandIntent(commandText);
      const pending = videoBriefRef.current;
      if (/^(?:cancel|stop|বাদ|বাতিল|বন্ধ)(?: video| করো| করুন| কর)?[.!।]?$/i.test(commandText.trim())) {
        videoBriefRef.current = null;
        setVideoQuestion('');
        if (productionRef.current || browserExportAbortRef.current) void handleCancelVideoRender();
        return {ok: true, summary: 'ভিডিওর কাজ বাতিল হয়েছে।'};
      }
      const topicRequest = /(?:\b(?:make|create|generate|about|niye|banao|banaw|banate|banano|baniye)\b|নিয়ে|নিয়ে|বানাও|বানিয়ে|বানিয়ে|তৈরি)/i.test(commandText);
      const preview = /preview|প্রিভিউ|video studio|ভিডিও স্টুডিও/i.test(commandText) && !intent.autoRender;
      if (pending || create || (intent.matched && !preview && (topicRequest || (intent.autoRender && intent.topic && !videoSpecRef.current.sourcePath)))) {
        if (productionRef.current || browserExportAbortRef.current) return {ok:false, summary: 'আগের ভিডিওর কাজ চলছে।'};
        const {brief, question} = readVideoBrief(commandText, pending || {motionMode:'action',visualStyle:'realistic',language:'bn'});
        videoBriefRef.current = question ? brief : null;
        setVideoQuestion(question);
        setActiveSection('video-studio');
        if (question) {
          pushVideoActivity('preview', question);
          return {ok: true, summary: question};
        }
        const spec = { ...videoSpecRef.current, ...brief, sourcePath: null, sourceName: null, outputFilename: undefined };
        setVideoSpec(spec);
        const outcome=startVideo(spec);
        if (usePcForVideo || !outcome.ok) setVideoQuestion(outcome.summary);
        return outcome;
      }
      if (!intent.matched) {
        setActiveSection('video-studio');
        pushVideoActivity('preview', `Video Studio খোলা হয়েছে`);
        return { ok: true, summary: 'Opened Video Studio.' };
      }
      const nextSpec: VideoProjectSpec = {
        ...videoSpecRef.current,
        ...(intent.resolution ? { resolution: intent.resolution } : {}),
        ...(intent.aspect ? { aspect: intent.aspect } : {}),
        ...(intent.durationSec ? { durationSec: intent.durationSec } : {}),
        ...(intent.speed ? { speed: intent.speed } : {}),
        ...(intent.muteAudio !== undefined ? { muteAudio: intent.muteAudio } : {}),
        ...(intent.trimStartSec !== undefined ? { trimStartSec: intent.trimStartSec } : {}),
        ...(intent.trimEndSec !== undefined ? { trimEndSec: intent.trimEndSec } : {}),
        ...(intent.title ? { title: intent.title } : {}),
        ...(intent.subtitle ? { subtitle: intent.subtitle } : {}),
        ...(intent.topic ? { topic: intent.topic, badgeText: intent.topic.toUpperCase().slice(0, 22) } : {}),
        ...(intent.scenes && intent.scenes.length > 0 ? { scenes: intent.scenes } : {}),
        ...(intent.theme ? { theme: intent.theme } : {}),
        outputFormat: intent.outputFormat ?? (runtimePlatform === 'desktop-electron' ? 'mp4' : 'mp4'),
      };
      setVideoSpec(nextSpec);
      setLastVideoCodeUpdatedAt(Date.now());
      setActiveSection('video-studio');
      setLatestPreviewItem({
        id: `prev-vid-${Date.now()}`,
        title: `Video Studio · ${nextSpec.title.slice(0, 32)}`,
        modelUsed: 'MIKI Topic Video Engine',
        timestamp: formatLogTime(new Date()),
        content: `Topic: ${nextSpec.topic || nextSpec.title}\nScenes: ${(nextSpec.scenes ?? []).map((s, i) => `${i + 1}. [${s.label}] ${s.headline}`).join('\n')}\nOutput: ${nextSpec.resolution.toUpperCase()} (${nextSpec.aspect}) · ${(nextSpec.outputFormat || 'mp4').toUpperCase()}\nStatus: ${intent.autoRender ? 'Rendering & saving MP4...' : 'Live preview updated.'}`,
        kind: 'code',
      });
      pushLog('OK', 'Video Studio', `Configured: ${intent.summary}`);
      pushVideoActivity('code', `টপিক অনুযায়ী ${nextSpec.scenes?.length ?? 0}টি সিন তৈরি: ${intent.summary}`);
      if (intent.autoRender) {
        pushVideoActivity('render', `MP4 রেন্ডার শুরু হচ্ছে (${intent.summary}) — পাশে অন্য কাজ করতে পারেন`);
        if (!nextSpec.sourcePath && (!nextSpec.scenes?.length || !nextSpec.scenes.every(scene=>scene.videoUrl))) {
          return startVideo({...nextSpec,motionMode:nextSpec.motionMode==='dialogue'?'dialogue':'action'});
        }
        void handleStartVideoRender('auto', nextSpec);
        return { ok: true, summary: `Opening Video Studio and rendering MP4 (${intent.summary})...` };
      }

      if (intent.topic) {
        const topicForAi = intent.topic;
        void generateStoryboardHybrid(topicForAi,{language:nextSpec.language || 'bn',durationSec:nextSpec.durationSec})
          .then(board=>{
            if (board.engine==='offline-template') return pushVideoActivity('code',board.note);
            if (productionRef.current || videoSpecRef.current.topic!==topicForAi) return;
            setVideoSpec(cur=>cur.topic===topicForAi ? {...cur,title:board.title,badgeText:board.badgeText,
              theme:board.theme,scenes:board.scenes} : cur);
            setLastVideoCodeUpdatedAt(Date.now());
            pushVideoActivity('code',board.note);
          }).catch(()=>pushVideoActivity('code','স্ক্রিপ্ট প্রিভিউ তৈরি হয়নি।'));
      }

      return { ok: true, summary: `Updated Video Studio storyboard (${intent.summary}).` };
    },
    [startVideo, usePcForVideo, handleStartVideoRender, handleCancelVideoRender, pushLog, pushVideoActivity, runtimePlatform]
  );

  useEffect(() => {
    applyVideoCommandRef.current = handleApplyVideoCommand;
  }, [handleApplyVideoCommand]);

  const handleLogout = useCallback(async () => {
    clearBridgeAuthTokens();
    setBridgeReconnectNonce(n => n + 1);
    setCommandPinUnlocked(false);
    stopVoiceSession();
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch {
        // Still clear local session state if signOut encounters a network error
      }
    }
    setSession(null);
  }, [stopVoiceSession]);

  const primaryProvider = useMemo(
    () => providers.find((p) => p.isPrimary) ?? providers[0],
    [providers]
  );

  const activeAgentsCount = useMemo(() => countActiveAgents(agents), [agents]);
  const openTaskCount = useMemo(() => tasks.filter((t) => !t.completed).length, [tasks]);
  const totalMemories = memories.length;
  const connectedLlmsCount = useMemo(
    () => providers.filter((p) => p.status === 'connected').length,
    [providers]
  );
  const systemHealth = useMemo(() => calculateSystemHealth(telemetry), [telemetry]);

  const memoryGrowth = useMemo(() => {
    if (totalMemories === 0) return [];
    const base = [...INITIAL_MEMORY_GROWTH];
    if (base.length === 0) {
      return [{ label: 'Now', memories: totalMemories, contextTokensK: 0 }];
    }
    base[base.length - 1] = {
      ...base[base.length - 1],
      memories: totalMemories,
    };
    return base;
  }, [totalMemories]);

  const searchResults = useMemo(
    () =>
      buildGlobalSearchResults(searchQuery, {
        agents,
        tasks,
        memories,
        logs,
        docs,
        messages,
      }),
    [searchQuery, agents, tasks, memories, logs, docs, messages]
  );

  const startLiveAudioSession = useCallback(
    (gender: MikiVoiceGender) => {
      stopVoiceSession();
      const sessionId = voiceSessionIdRef.current;
      voiceVerifiedHoldUntilRef.current = 0;
      neuralVerifiedUntilRef.current = 0;
      const voiceName = VOICE_NAME_BY_GENDER[gender];
      setLastTranscript(`Connecting to Gemini 4 Live (${voiceName})...`);
      pushLog('INFO', 'MIKI', 'Opening live voice session.');

      const client = new GeminiLiveAudioClient({
        voiceGender: gender,
        getInitialContext: () => {
          const todayIso = new Date().toISOString().slice(0, 10);
          const memoryBlock = buildMemoryContextBlock(memoriesRef.current, docsRef.current, 40, 12);
          return [
            `[SYSTEM CONTEXT - DO NOT REPLY TO THIS NOTE]`,
            `Today's date is ${todayIso}. Operator name: ${operatorProfileRef.current.displayName}. Address the user warmly as "বস" (Boss) in Bengali.`,
            `Always call run_agent when the user asks to:`,
            `- Save or recall any personal fact/memory or agency/project vault info (agent="memory", action="save" or "recall").`,
            `- Look up any person, news, newspaper, or current fact (agent="research" or "browser"). Never guess old facts from pre-2026 memory.`,
            `- Open/close browser or control PC apps/volume/lock/shutdown/restart/sleep/window-switch/PDF read/folder CRUD (agent="browser" or "system").`,
            `- On the Windows desktop app, use run_agent with agent="system" and action="open_folder", "rename_item", or "control_window", or agent="browser" and action="browser_control". Put a JSON object serialized as text in prompt. Use {"path":"Desktop"} for open_folder, {"folder":"Downloads","oldName":"old.txt","newName":"new.txt"} for rename_item, {"titleQuery":"Notepad","action":"minimize"} for control_window (also maximize, restore, focus, close; Current means the foreground window), and {"action":"open_url","url":"https://youtube.com"}, {"action":"list_tabs"}, or {"action":"close_tab","tabQuery":"YouTube"} for browser_control. Translate spoken Bangla folder aliases into the corresponding Windows folder name. Preserve literal filenames and Windows paths, and escape backslashes in JSON. Use close_tab for a named Chrome tab and ask which one if several titles match.`,
            `- Clear Agent Live Preview (agent="app", action="clear_preview").`,
            `- Switch Male/Female voice (agent="app", action="voice_gender", prompt="male" or "female"). Always call this when user asks to change between male and female voice.`,
            `- Write or save text/code/reports into the File Downloads Card (agent="app", action="save_file", prompt="the full content or exact request to write and save").`,
            `- Create topic videos and relay follow-up answers (agent="app", action="create_video", prompt="exact spoken words only"). Default to a Bengali cinematic live-action story. Ask the returned questions without guessing. Never create presentation graphics. For existing video edits use video_edit.`,
            `- Control Windows PC directly inside .exe: open apps/websites, switch/list windows, read PDF files, create/delete/rename/move/copy folders and files, mouse move/click/scroll, keyboard type/hotkeys, volume up/down/mute, lock/sleep/shutdown/restart PC, screenshot, live web search, live webpage read, and organize folders (agent="system" or "browser" or "research").`,
            `- When asked what is running on the PC, what work is in progress, or which apps are open ("পিসিতে কী কী কাজ চলছে", "PC te ki ki kaj cholche"), use run_agent agent="system", action="telemetry", prompt=the exact question. Report only the tool result. Never guess.`,
            `- Check live video render progress %, update download progress %, or PC online status (agent="app", action="status", prompt="the user question"). Always call this whenever Boss asks "koto percent", "progress", "render status", "download status", or "PC online?".`,
            `- Navigate to ANY page or add/edit/delete items on the MIKI interface — Command Center, AI Core, Agents, Tasks, Calendar, Memory, Conversations, Knowledge Base, Tools & Skills, Workflows, Video Studio — AND switch agent AI models live (agent="app", action="navigate"|"agent_edit"|"agent_toggle"|"task_add"|"task_edit"|"task_toggle"|"task_delete"|"calendar_add"|"calendar_delete"|"memory_add"|"memory_delete"|"knowledge_add"|"knowledge_delete"|"tool_toggle"|"workflow_toggle"|"workflow_run"|"model_switch", prompt="exact request"). IMPORTANT: This works directly in the web/desktop UI even WITHOUT a PC connection! Never tell the user you cannot open pages or edit items in the MIKI interface.`,
            `- For long tasks, reassure Boss warmly in Bengali ("বস, কাজটা করছি, একটু সময় লাগছে—সাথেই থাকুন, আর কোনো কাজ থাকলে বলতে পারেন").`,
            memoryBlock,
          ]
            .filter(Boolean)
            .join('\n');
        },
        onBeforeMute: async () => {
          const phrase = 'ঠিক আছে বস, আমি এখন মিউট হচ্ছি।';
          setLastTranscript(phrase);
          setMessages((prev) => [
            ...prev,
            {
              id: `msg-miki-mute-${Date.now()}`,
              sender: 'miki',
              text: phrase,
              timestamp: formatLogTime(new Date()),
              mode: 'voice',
              modelUsed: 'MIKI Voice Control',
            },
          ]);
          pushLog('INFO', 'MIKI', phrase);
          await speakTextSafely(phrase, { lang: 'bn-BD', timeoutMs: 2600 });
        },
        onStateChange: (next) => {
          if (sessionId !== voiceSessionIdRef.current) return;
          setVoiceState(next);
          if (next === 'listening') {
            setLastTranscript(
              client.getMutedByVoice()
                ? "Audio muted — say 'Miki speak' to resume."
                : `Live mic active (${voiceName}) — speak freely.`
            );
          } else if (next === 'thinking') {
            setLastTranscript(`Connecting Gemini 4 Live (${voiceName})...`);
          }
        },
        onMuteChange: (muted) => {
          if (sessionId !== voiceSessionIdRef.current) return;
          setIsMutedByVoice(muted);
          setLastTranscript(
            muted
              ? "Audio muted — say 'Miki speak' to resume."
              : `Live mic active (${voiceName}) — speak freely.`
          );
        },
        onMicLevel: (label) => {
          if (sessionId !== voiceSessionIdRef.current) return;
          if (!client.getMutedByVoice()) {
            setLastTranscript((cur) =>
              cur.startsWith('Live mic active') || cur.startsWith('Mic RMS:')
                ? label
                : cur
            );
          }
        },
        onOutputLevel: (level) => {
          if (sessionId !== voiceSessionIdRef.current) return;
          setVoiceOutputLevel(level);
        },
        onTranscript: (text, role) => {
          if (sessionId !== voiceSessionIdRef.current) return;
          const chunk = text.trim();
          if (!chunk) return;
          const stamp = formatLogTime(new Date());
          const existing = activeVoiceTurnRef.current;

          if (existing && existing.role === role) {
            // Coalesce streaming word/phrase chunks into the SAME turn card
            const merged = /^[.,!?;:।]/.test(chunk)
              ? `${existing.text}${chunk}`
              : `${existing.text} ${chunk}`;
            existing.text = merged;

            if (!client.getMutedByVoice()) {
              setLastTranscript(role === 'operator' ? `"${merged}"` : merged);
            }
            setMessages((prev) =>
              prev.map((m) => (m.id === existing.msgId ? { ...m, text: merged } : m))
            );
            setLogs((prev) =>
              prev.map((l) =>
                l.id === existing.logId ? { ...l, message: merged } : l
              )
            );
            return;
          }

          // Start a fresh turn card when the speaker switches or after turnComplete
          const msgId = `msg-${role}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
          const logId = `log-${role}-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
          activeVoiceTurnRef.current = { role, msgId, logId, text: chunk };

          if (!client.getMutedByVoice()) {
            setLastTranscript(role === 'operator' ? `"${chunk}"` : chunk);
          }
          setSessionTurns((n) => n + 1);
          setMessages((prev) => [
            ...prev,
            {
              id: msgId,
              sender: role,
              text: chunk,
              timestamp: stamp,
              mode: 'voice',
              modelUsed: role === 'miki' ? `Gemini 4 Live (${voiceName})` : undefined,
            },
          ]);
          setLogs((prev) => [
            {
              id: logId,
              timestamp: stamp,
              severity: (role === 'miki' ? 'OK' : 'INFO') as 'OK' | 'INFO',
              source: role === 'miki' ? 'MIKI (Voice)' : 'You (Voice)',
              message: chunk,
              read: false,
            },
            ...prev,
          ].slice(0, 40));
        },
        onTurnComplete: () => {
          if (sessionId !== voiceSessionIdRef.current) return;
          activeVoiceTurnRef.current = null;
        },
        onStatusLog: (severity, message) => {
          if (sessionId !== voiceSessionIdRef.current) return;
          pushLog(severity, 'MIKI', message);
        },
        onToolCall: async (call) => {
          if (sessionId !== voiceSessionIdRef.current || !canActOnVoice()) return { ok: false, error: 'Session inactive or speaker unverified.' };
          if (call.name !== 'run_agent') {
            return { ok: false, error: `Unknown tool: ${call.name}` };
          }
          const parsedArgs = parseAgentToolCallArgs(call.args);
          if (!parsedArgs) {
            return { ok: false, error: 'Invalid run_agent arguments.' };
          }
          const statusAction = ['status','progress','telemetry','get_telemetry','list_windows','list_processes','pc_activity'].includes(parsedArgs.action);
          if (isPcActivityQuery(parsedArgs.prompt) ||
              (statusAction && (parsedArgs.agent==='system' || wantsPcStatus(parsedArgs.prompt,!!window.mikiDesktop,!!activeVideoJobRef.current)))) {
            const summary = await readPcActivity();
            if (sessionId !== voiceSessionIdRef.current) return {ok:false,summary:'Session ended.'};
            return {ok:true,summary};
          }
          if (parsedArgs.agent === 'app' && ['create_video', 'video_edit', 'render_video', 'video'].includes(parsedArgs.action)) {
            return applyVideoCommandRef.current?.(parsedArgs.prompt, parsedArgs.action === 'create_video') ||
              {ok:false, summary:'Video Studio is initializing.'};
          }
          const agentLabel = AGENT_DISPLAY_NAMES[parsedArgs.agent];
          pushLog(
            'INFO',
            agentLabel,
            `Voice command (${parsedArgs.action}): ${parsedArgs.prompt}`
          );

          const markAgentWorking = (agentId: MikiAgentId, taskText: string) => {
            const existingTimer = agentIdleTimersRef.current[agentId];
            if (existingTimer) {
              window.clearTimeout(existingTimer);
              delete agentIdleTimersRef.current[agentId];
            }
            const name = AGENT_DISPLAY_NAMES[agentId];
            setAgents((prev) =>
              prev.map((a) =>
                a.name === name
                  ? {
                      ...a,
                      status: 'active',
                      currentTask: taskText.slice(0, 64),
                      latencyMs: Math.max(a.latencyMs, 64),
                    }
                  : a
              )
            );
          };

          const finishAgentWorking = (agentId: MikiAgentId, detail?: string) => {
            const name = AGENT_DISPLAY_NAMES[agentId];
            setAgents((prev) =>
              prev.map((a) =>
                a.name === name
                  ? {
                      ...a,
                      status: 'active',
                      currentTask: (detail || a.currentTask).slice(0, 64),
                      tasksCompleted: a.tasksCompleted + 1,
                    }
                  : a
              )
            );
            const existingTimer = agentIdleTimersRef.current[agentId];
            if (existingTimer) window.clearTimeout(existingTimer);
            agentIdleTimersRef.current[agentId] = window.setTimeout(() => {
              delete agentIdleTimersRef.current[agentId];
              setAgents((prev) =>
                prev.map((a) =>
                  a.name === name
                    ? {
                        ...a,
                        status: 'standby',
                        latencyMs: 0,
                        currentTask: 'Idle — awaiting command',
                      }
                    : a
                )
              );
            }, 4000);
          };

          const findTaskMatch = (query: string, openOnly: boolean): TaskItem | null => {
            const list = openOnly
              ? tasksRef.current.filter((t) => !t.completed)
              : tasksRef.current;
            const numMatch = query.match(/\b(\d+)\b/);
            if (numMatch) {
              const idx = Number(numMatch[1]) - 1;
              if (idx >= 0 && idx < list.length) return list[idx];
            }
            const needle = query
              .toLowerCase()
              .replace(/^(delete|remove|cancel|complete|done|finish|mark|task)\s+/gi, '')
              .trim();
            if (needle) {
              const direct = list.find((t) => t.title.toLowerCase().includes(needle));
              if (direct) return direct;
              const words = needle.split(/\s+/).filter((w) => w.length >= 2);
              if (words.length > 0) {
                const scored = list
                  .map((t) => ({
                    task: t,
                    score: words.filter((w) => t.title.toLowerCase().includes(w)).length,
                  }))
                  .filter((x) => x.score > 0)
                  .sort((a, b) => b.score - a.score);
                if (scored.length > 0) return scored[0].task;
              }
            }
            return null;
          };

          markAgentWorking(parsedArgs.agent, `${parsedArgs.action}: ${parsedArgs.prompt}`);
          const previewId = `prev-${parsedArgs.agent}-${Date.now()}`;
          const startStamp = formatLogTime(new Date());
          upsertPreviewItem({
            id: previewId,
            title: parsedArgs.prompt.slice(0, 44),
            agent: parsedArgs.agent,
            modelUsed:
              parsedArgs.agent === 'coding'
                ? 'Gemini 4 Hydrogen'
                : parsedArgs.agent === 'research'
                  ? 'Google Search / Live Feeds'
                  : AGENT_DISPLAY_NAMES[parsedArgs.agent],
            timestamp: startStamp,
            content:
              parsedArgs.agent === 'coding'
                ? `Writing code for: "${parsedArgs.prompt}"...`
                : parsedArgs.agent === 'research'
                  ? `Searching live web, news & social media for: "${parsedArgs.prompt}"...`
                  : parsedArgs.agent === 'browser'
                    ? `Opening ${parsedArgs.url || parsedArgs.prompt}...`
                    : `Running ${parsedArgs.action}: ${parsedArgs.prompt}...`,
            kind:
              parsedArgs.agent === 'coding'
                ? 'code'
                : parsedArgs.agent === 'research'
                  ? 'research'
                  : parsedArgs.agent === 'browser'
                    ? 'browser'
                    : 'agent',
            status: 'working',
            url: parsedArgs.url,
          });

          const taskTrackId = `voice-${previewId}`;
          narratorRef.current?.start(
            taskTrackId,
            `${AGENT_DISPLAY_NAMES[parsedArgs.agent]} · ${parsedArgs.prompt.slice(0, 32)}`
          );
          let result;
          try {
            result = await dispatchAgentCommand(parsedArgs, {
            localPcOnline: localPcOnlineRef.current,
            pcLabel: PC_DEVICE_LABELS[activePcRef.current],
            getTelemetry: () => telemetryRef.current,
            getTasks: () => tasksRef.current,
            addTask: (title) => {
              const created: TaskItem = {
                id: `task-voice-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                title,
                category: 'Voice',
                priority: 'medium',
                completed: false,
                dueTime: 'Today',
                assignedAgent: 'Task Agent',
              };
              const next = [created, ...tasksRef.current];
              tasksRef.current = next;
              setTasks(next);
              return created;
            },
            completeTask: (query) => {
              const match = findTaskMatch(query, true);
              if (!match) return null;
              const updated = { ...match, completed: true };
              const next = tasksRef.current.map((t) =>
                t.id === match.id ? updated : t
              );
              tasksRef.current = next;
              setTasks(next);
              return updated;
            },
            deleteTask: (query) => {
              const match = findTaskMatch(query, false);
              if (!match) return null;
              const next = tasksRef.current.filter((t) => t.id !== match.id);
              tasksRef.current = next;
              setTasks(next);
              return match;
            },
            getMemories: () => memoriesRef.current,
            getKnowledgeDocs: () => docsRef.current,
            addMemory: (content) => {
              const created: MemoryEntry = {
                id: `mem-voice-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                title: content.slice(0, 36) + (content.length > 36 ? '...' : ''),
                content,
                category: 'System',
                updatedAt: 'Just now',
                relevance: 98,
              };
              const next = [created, ...memoriesRef.current];
              memoriesRef.current = next;
              setMemories(next);
              const uid = userIdRef.current;
              if (uid && syncStateRef.current === 'synced') {
                void insertMemoryDb(uid, {
                  title: created.title,
                  content: created.content,
                  category: created.category,
                }).then((saved) => {
                  if (saved) {
                    setMemories((prev) => prev.map((m) => (m.id === created.id ? saved : m)));
                  }
                });
              }
              return created;
            },
            callCloudFallback: (prompt, options) => {
              const role = (options?.taskRole as MultiAiTaskRole | undefined) ?? 'general';
              const route = multiAiRoutingRef.current[role] ?? multiAiRoutingRef.current.general;
              return callCloudFallback(prompt, undefined, route.proxyEndpoint || undefined, {
                ...options,
                taskRole: role,
                preferredProvider: options?.preferredProvider ?? route.providerId,
                preferredModel: options?.preferredModel ?? route.modelId,
              });
            },
            saveFileArtifact: (input) => {
              const saved = saveCustomArtifact(input);
              return { id: saved.id, filename: saved.filename };
            },
            onAppControl: (action, prompt) => {
              const normAction = action.toLowerCase().trim();
              if (normAction === 'voice_gender' || normAction === 'switch_voice') {
                const pLow = prompt.toLowerCase();
                const targetGender: MikiVoiceGender =
                  pLow.includes('female') || pLow.includes('aoede') || pLow.includes('meye') || pLow.includes('মেয়ে') || pLow.includes('মেয়ে') || pLow.includes('নারী')
                    ? 'female'
                    : 'male';
                voiceGenderActionRef.current?.(targetGender);
                return {
                  ok: true,
                  summary:
                    targetGender === 'male'
                      ? 'Switched voice to Male (Charon).'
                      : 'Switched voice to Female (Aoede).',
                };
              }
              const directIntent = detectDirectAppControlIntent(`${action} ${prompt}`);
              if (directIntent?.type === 'clear_preview') {
                handleClearPreview();
                return { ok: true, summary: 'Cleared Agent Live Preview screen.' };
              }
              if (directIntent?.type === 'voice_gender') {
                voiceGenderActionRef.current?.(directIntent.gender);
                return {
                  ok: true,
                  summary:
                    directIntent.gender === 'male'
                      ? 'Switched voice to Male (Charon).'
                      : 'Switched voice to Female (Aoede).',
                };
              }
              const p = `${action} ${prompt}`.toLowerCase();
              if (/\b(focus)\b/.test(p)) {
                const enable = !/\b(off|disable|bandho)\b/.test(p) && !p.includes('বন্ধ');
                setFocusMode((prev) => (/\b(toggle)\b/.test(p) ? !prev : enable));
                return {
                  ok: true,
                  summary: `Focus Mode turned ${enable ? 'on' : 'off'}.`,
                };
              }
              if (/\b(office\s*pc|office)\b/.test(p)) {
                switchPcActionRef.current?.('office');
                return { ok: true, summary: 'Switched target telemetry to Office PC.' };
              }
              if (/\b(home\s*pc|home)\b/.test(p)) {
                switchPcActionRef.current?.('home');
                return { ok: true, summary: 'Switched target telemetry to Home PC.' };
              }

              if (normAction === 'status' || normAction === 'progress' || detectLiveStatusQuery(`${action} ${prompt}`)) {
                return {
                  ok: true,
                  summary: buildLiveStatusReply({
                    activeVideoJob: activeVideoJobRef.current,
                    videoSpec: videoSpecRef.current,
                    updateStatus: updateStatusRef.current,
                    updateProgress: updateProgressRef.current,
                    targetUpdateVersion: updateEvaluationRef.current?.targetVersion,
                    localPcOnline: localPcOnlineRef.current,
                    isElectron: Boolean(window.mikiDesktop),
                    cpuPercent: telemetryRef.current.cpuPercent,
                    ramPercent: telemetryRef.current.ramPercent,
                    diskPercent: telemetryRef.current.diskPercent,
                  }),
                };
              }

              if (normAction === 'video_edit' || normAction === 'video' || normAction === 'render_video') {
                return applyVideoCommandRef.current
                  ? applyVideoCommandRef.current(prompt || action)
                  : { ok: false, summary: 'Video Studio is initializing.' };
              }
              const videoIntent = parseVideoCommandIntent(`${action} ${prompt}`);
              if (videoIntent.matched) {
                return applyVideoCommandRef.current
                  ? applyVideoCommandRef.current(`${action} ${prompt}`)
                  : { ok: false, summary: 'Video Studio is initializing.' };
              }

              const uiExec = executeUiCommandRef.current?.(`${action} ${prompt}`);
              if (uiExec?.handled) {
                return { ok: uiExec.ok, summary: uiExec.summary };
              }

              const navMap: Array<{ section: NavSection; label: string; keys: RegExp }> = [
                { section: 'command-center', label: 'Command Center', keys: /command\s*center|dashboard|main|home\s*screen/ },
                { section: 'ai-core', label: 'AI Core', keys: /ai\s*core|voice\s*settings|settings/ },
                { section: 'agents', label: 'Agents', keys: /\bagents?\b|এজেন্ট/ },
                { section: 'tasks', label: 'Tasks', keys: /\btasks?\b|todo|টাস্ক|কাজ/ },
                { section: 'calendar', label: 'Calendar', keys: /calendar|schedule|ক্যালেন্ডার/ },
                { section: 'memory', label: 'Memory', keys: /memory|memories|মেমোরি/ },
                { section: 'conversations', label: 'Conversations', keys: /conversation|chat|history|কথা|চ্যাট/ },
                { section: 'knowledge-base', label: 'Knowledge Base', keys: /knowledge|docs?|নলেজ/ },
                { section: 'tools-skills', label: 'Tools & Skills', keys: /tools?|skills?|টুল/ },
                { section: 'workflows', label: 'Workflows', keys: /workflow|pipeline|ওয়ার্কফ্লো/ },
                { section: 'video-studio', label: 'Video Studio', keys: /video|remotion|ffmpeg|ভিডিও/ },
              ];
              const match = navMap.find((item) => item.keys.test(p));
              if (match) {
                setActiveSection(match.section);
                return { ok: true, summary: `Opened ${match.label}.` };
              }
              return {
                ok: false,
                summary: `Available sections: Command Center, AI Core, Agents, Tasks, Calendar, Memory, Conversations, Knowledge Base, Tools & Skills, Workflows, Video Studio. I can navigate, add/edit/delete items on every page, switch agent AI models live, report render/download progress %, toggle Focus Mode, or switch Male/Female voice.`,
              };
            },
            sendPcCommand: runPcCommand,
            onAgentActivity: (agentId, detail) => {
              finishAgentWorking(agentId, detail);
              pushLog('OK', AGENT_DISPLAY_NAMES[agentId], detail);
            },
          });
          } finally {
            narratorRef.current?.finish(taskTrackId);
          }

          if (!result.ok) {
            finishAgentWorking(parsedArgs.agent, result.summary);
          }

          if (result.summary) {
            const stamp = formatLogTime(new Date());
            setMessages((prev) => [
              ...prev,
              {
                id: `msg-agent-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                sender: 'miki',
                text: result.summary,
                timestamp: stamp,
                mode: 'voice',
                modelUsed: `${AGENT_DISPLAY_NAMES[result.agent]} · ${result.modelUsed}`,
              },
            ]);
            upsertPreviewItem({
              id: previewId,
              title: parsedArgs.prompt.slice(0, 44),
              agent: result.agent,
              modelUsed: result.modelUsed,
              timestamp: stamp,
              content: result.summary,
              kind:
                result.agent === 'coding' || result.summary.includes('```')
                  ? 'code'
                  : result.agent === 'research'
                    ? 'research'
                    : result.agent === 'browser'
                      ? 'browser'
                      : 'agent',
              status: result.ok ? 'done' : 'error',
              url: parsedArgs.url,
              items: result.items,
            });
          }

          const hasCodeBlock = result.summary.includes('```');
          return {
            ok: result.ok,
            agent: result.agent,
            modelUsed: result.modelUsed,
            summary: hasCodeBlock
              ? 'Code generated and shown in the Agent Live Preview panel directly below the avatar (and saved in Conversations) with Preview, Copy, and Download buttons.'
              : result.summary,
          };
        },
        shouldForwardMicFrame: (samples16k, rms, nowMs) => {
          const lock = voiceLockRef.current;
          if (lock.enabled && !lock.profile) return false;

          // Immediate Room Noise Filter (blocks quiet distant chatter even before enrolling a voiceprint)
          if (lock.roomNoiseGate && !lock.guestMode) {
            if (rms >= VOICE_LOCK_ROOM_GATE_RMS) {
              if (!lock.enabled || !lock.profile) {
                voiceVerifiedHoldUntilRef.current = nowMs + VOICE_LOCK_HOLD_MS;
              }
            } else if (!lock.enabled || !lock.profile) {
              return nowMs <= voiceVerifiedHoldUntilRef.current;
            }
          }

          if (!lock.enabled || !lock.profile || lock.guestMode) {
            return true;
          }

          const effectiveMinRms = lock.roomNoiseGate
            ? VOICE_LOCK_ROOM_GATE_RMS
            : VOICE_LOCK_MIN_RMS;
          if (rms >= effectiveMinRms) {
            // Keep a short rolling speech window (~300–350ms) so matching evaluates real voiced
            // syllables instead of a single 32ms consonant edge!
            lastVerifyChunksRef.current.push(new Float32Array(samples16k));
            if (lastVerifyChunksRef.current.length > 3) {
              lastVerifyChunksRef.current.shift();
            }
            const totalWin = lastVerifyChunksRef.current.reduce((acc, c) => acc + c.length, 0);
            const rolling = new Float32Array(totalWin);
            let wOff = 0;
            for (const c of lastVerifyChunksRef.current) {
              rolling.set(c, wOff);
              wOff += c.length;
            }
            const match = scoreVoiceMatch(
              lock.profile,
              rolling,
              undefined,
              lock.threshold
            );
            if (match.active && match.matched) {
              voiceVerifiedHoldUntilRef.current = nowMs + VOICE_LOCK_HOLD_MS;

              // Layer 3: Async Resemblyzer 256-dim neural verification
              // Prefers bundled .exe local server (127.0.0.1:8766), falls back to remote PC bridge
              const neural = neuralVoiceStatusRef.current;
              const desktopVoiceLock = window.mikiDesktop?.engines?.localVoiceLock;
              const bridge = bridgeHandleRef.current;
              const hasNeuralTransport = Boolean(desktopVoiceLock) || (localPcOnlineRef.current && Boolean(bridge));
              if (
                hasNeuralTransport &&
                neural?.neuralAvailable &&
                neural.hasProfile &&
                !neuralVerifyInFlightRef.current
              ) {
                neuralVerifyBufferRef.current.push(new Float32Array(samples16k));
                const totalSamples = neuralVerifyBufferRef.current.reduce(
                  (acc, buf) => acc + buf.length,
                  0
                );
                if (totalSamples >= 12800) {
                  // ~0.8s of 16kHz speech collected -> verify via Resemblyzer
                  const merged = new Float32Array(totalSamples);
                  let offset = 0;
                  for (const chunk of neuralVerifyBufferRef.current) {
                    merged.set(chunk, offset);
                    offset += chunk.length;
                  }
                  neuralVerifyBufferRef.current = [];
                  neuralVerifyInFlightRef.current = true;
                  const pcm16 = float32ToInt16Pcm(merged);
                  const b64 = bytesToBase64(
                    new Uint8Array(pcm16.buffer, pcm16.byteOffset, pcm16.byteLength)
                  );
                  const verifyPromise = desktopVoiceLock
                    ? desktopVoiceLock({
                        action: 'verify',
                        audioBase64: b64,
                        sampleRate: 16000,
                        threshold: Math.max(0.62, Math.min(0.88, lock.threshold + 0.08)),
                      })
                    : bridge!.sendVoiceCommand('verify', b64, 5000);
                  void verifyPromise
                    .then((res) => {
                      if (voiceSessionIdRef.current !== sessionId || voiceLockRef.current !== lock) return;
                      if (res.ok && res.matched === true) {
                        neuralVerifiedUntilRef.current = Date.now() + 6000;
                      } else {
                        neuralVerifiedUntilRef.current = 0;
                        voiceVerifiedHoldUntilRef.current = 0;
                        pushLog(
                          'WARN',
                          'MIKI',
                          `Neural Voice Lock blocked unverified voice (${Math.round((res.score ?? 0) * 100)}%).`
                        );
                      }
                    })
                    .catch(() => {
                      if (voiceSessionIdRef.current === sessionId) {
                        neuralVerifiedUntilRef.current = 0;
                        voiceVerifiedHoldUntilRef.current = 0;
                      }
                    })
                    .finally(() => {
                      neuralVerifyInFlightRef.current = false;
                    });
                }
              }
              return true;
            }

            // Allow silence between words but never extend a match on rejected speech.
            if (match.active) {
              voiceVerifiedHoldUntilRef.current = 0;
              neuralVerifiedUntilRef.current = 0;
            }
            if (nowMs - lastVoiceBlockLogMsRef.current > 4000) {
              lastVoiceBlockLogMsRef.current = nowMs;
              pushLog(
                'INFO',
                'MIKI',
                `Voice Lock ignored unverified voice (${Math.round(match.score * 100)}%).`
              );
            }
            return false;
          }

          return nowMs <= voiceVerifiedHoldUntilRef.current;
        },
        onDirectVoiceCommand: (intent) => {
          if (sessionId !== voiceSessionIdRef.current || !canActOnVoice()) return;
          if (intent.type === 'clear_preview') {
            handleClearPreview();
            setLastTranscript('Agent Live Preview cleared.');
          } else if (intent.type === 'voice_gender') {
            voiceGenderActionRef.current?.(intent.gender);
          }
        },
        onVoiceLockCommand: (command) => {
          if (sessionId !== voiceSessionIdRef.current) return;
          if (command === 'guest_on') {
            setLastTranscript('Guest Mode requires owner approval in Voice Lock settings.');
            pushLog('WARN', 'MIKI', 'Voice commands cannot disable the owner lock.');
          } else {
            if (!voiceLockRef.current.profile) {
              setLastTranscript('Enroll your voice in Voice Lock first.');
              return;
            }
            setVoiceLock((prev) => ({
              ...prev,
              guestMode: false,
              enabled: prev.profile ? true : prev.enabled,
            }));
            pushLog('OK', 'MIKI', 'Owner Voice Lock ON — only your voice accepted.');
            setLastTranscript('Voice Lock ON (owner only)');
          }
        },
        onError: (message) => {
          if (sessionId !== voiceSessionIdRef.current) return;
          pushLog('WARN', 'Voice Core', message);
          setLastTranscript(message);
        },
        onClose: () => {
          if (sessionId !== voiceSessionIdRef.current) return;
          activeVoiceTurnRef.current = null;
          liveClientRef.current = null;
          setIsMutedByVoice(false);
          setVoiceOutputLevel(0);
          setVoiceState('idle');
          setLastTranscript('');
        },
      });

      liveClientRef.current = client;
      void client.start().catch(() => {
        client.stop();
        if (sessionId === voiceSessionIdRef.current) pushLog('WARN', 'Voice Core', 'Live connection failed.');
      });
    },
    [handleClearPreview, pushLog, stopVoiceSession, upsertPreviewItem, readPcActivity]
  );

  const handleQuickLiveFeed = useCallback(
    async (intent: 'news' | 'social', category: TrendCategory = 'all', forceRefresh = false) => {
      if (forceRefresh) {
        clearLiveTrendsCache();
      }
      const resolvedCategory: TrendCategory = intent === 'social' ? 'social' : category;
      const catMeta = TREND_CATEGORIES.find((c) => c.id === resolvedCategory);
      const id = `prev-live-${intent}-${resolvedCategory}-${Date.now()}`;
      const stamp = formatLogTime(new Date());
      const label =
        resolvedCategory === 'social'
          ? 'Social Trends (FB/X/LI/TT/IG)'
          : resolvedCategory === 'all'
            ? 'BD & Intl Newspapers'
            : `${catMeta?.label ?? resolvedCategory} · BD & Intl`;
      upsertPreviewItem({
        id,
        title: label,
        agent: 'research',
        modelUsed: 'Live Feeds (No PC Needed)',
        timestamp: stamp,
        content: `Fetching live ${label} headlines...`,
        kind: 'research',
        status: 'working',
        category: resolvedCategory,
      });
      setAgents((prev) =>
        prev.map((a) =>
          a.id === 'research'
            ? { ...a, status: 'active', currentTask: `Fetching ${label}...`, latencyMs: 68 }
            : a
        )
      );
      try {
        const res = await fetchLiveNewsAndTrends(
          resolvedCategory === 'social'
            ? 'Facebook X Twitter LinkedIn TikTok Instagram trending today'
            : `${catMeta?.label ?? 'top'} news headlines today`,
          resolvedCategory === 'social' ? 'social' : 'news',
          resolvedCategory,
          { skipCache: forceRefresh }
        );
        upsertPreviewItem({
          id,
          title: label,
          agent: 'research',
          modelUsed: res.providerUsed,
          timestamp: formatLogTime(new Date()),
          content: res.summary,
          kind: 'research',
          status: res.items.length > 0 ? 'done' : 'error',
          items: res.items,
          category: resolvedCategory,
        });
        pushLog('OK', 'MIKI', `Loaded ${res.items.length} live ${label} items.`);
      } catch (err) {
        upsertPreviewItem({
          id,
          title: label,
          agent: 'research',
          modelUsed: 'Live Feeds',
          timestamp: formatLogTime(new Date()),
          content: `Could not load live feeds: ${err instanceof Error ? err.message : 'network error'}.`,
          kind: 'research',
          status: 'error',
          category: resolvedCategory,
        });
      } finally {
        window.setTimeout(() => {
          setAgents((prev) =>
            prev.map((a) =>
              a.id === 'research'
                ? { ...a, status: 'standby', latencyMs: 0, currentTask: 'Idle — awaiting command' }
                : a
            )
          );
        }, 3000);
      }
    },
    [pushLog, upsertPreviewItem]
  );

  const handleCheckNeuralStatus = useCallback(() => {
    const desktopVoiceLock = window.mikiDesktop?.engines?.localVoiceLock;
    if (desktopVoiceLock) {
      void desktopVoiceLock({ action: 'status' })
        .then((res) => setNeuralVoiceStatus(res))
        .catch(() => {});
      return;
    }
    const bridge = bridgeHandleRef.current;
    if (!localPcOnlineRef.current || !bridge) return;
    void bridge
      .sendVoiceCommand('status', undefined, 5000)
      .then((res) => setNeuralVoiceStatus(res))
      .catch(() => {});
  }, []);

  // Auto-probe bundled .exe Resemblyzer status on startup
  useEffect(() => {
    const desktopVoiceLock = window.mikiDesktop?.engines?.localVoiceLock;
    if (!desktopVoiceLock) return;
    const timer = window.setTimeout(() => {
      void desktopVoiceLock({ action: 'status' })
        .then((res) => setNeuralVoiceStatus(res))
        .catch(() => {});
    }, 1800);
    return () => window.clearTimeout(timer);
  }, []);

  const autoNewsBootedRef = useRef(false);
  useEffect(() => {
    if (autoNewsBootedRef.current) return;
    if (isSupabaseConfigured && !session) return;
    autoNewsBootedRef.current = true;
    void handleQuickLiveFeed('news', 'all', false);
  }, [handleQuickLiveFeed, session]);

  const greetedOnLaunchRef = useRef(false);
  useEffect(() => {
    if (greetedOnLaunchRef.current) return;
    if (authLoading) return;
    if (isSupabaseConfigured && !session) return;
    greetedOnLaunchRef.current = true;
    const greeting = buildStartupGreeting(operatorProfileRef.current.displayName);
    const stamp = formatLogTime(new Date());
    setMessages((prev) => [
      ...prev,
      {
        id: `msg-miki-greet-${Date.now()}`,
        sender: 'miki',
        text: greeting,
        timestamp: stamp,
        mode: 'text',
        modelUsed: 'MIKI Greeting',
      },
    ]);
    pushLog('OK', 'MIKI', greeting);
    const timer = window.setTimeout(() => {
      void speakTextSafely(greeting, { lang: 'bn-BD', timeoutMs: 6500 });
    }, 650);
    return () => window.clearTimeout(timer);
  }, [authLoading, pushLog, session]);

  const handleStopSpeaking = useCallback(() => {
    cancelSpokenSpeech();
    if (liveClientRef.current) {
      liveClientRef.current.stopSpeaking();
      setVoiceOutputLevel(0);
    }
    pushLog('INFO', 'MIKI', 'বস, আমি থেমেছি — আপনার পরবর্তী নির্দেশের অপেক্ষায়।');
  }, [pushLog]);

  const handleToggleVoice = useCallback(() => {
    if (liveClientRef.current || voiceState !== 'idle') {
      cancelSpokenSpeech();
      stopVoiceSession();
      pushLog('INFO', 'MIKI', 'Voice session stopped.');
      return;
    }
    if (!session) {
      if (isSupabaseConfigured) setShowLogin(true);
      else {
        setLastTranscript('Live voice requires Supabase configuration and operator sign-in.');
        pushLog('WARN', 'Voice Core', 'Configure Supabase before using Live voice.');
      }
      return;
    }
    requireCommandPin('Voice Command', () => {
      cancelSpokenSpeech();
      startLiveAudioSession(voiceGender);
    });
  }, [pushLog, requireCommandPin, session, startLiveAudioSession, stopVoiceSession, voiceGender, voiceState]);

  const handleSelectVoiceGender = useCallback(
    (gender: MikiVoiceGender) => {
      if (gender === voiceGenderRef.current) return;
      const wasLive = Boolean(liveClientRef.current);
      voiceGenderRef.current = gender;
      setVoiceGender(gender);
      saveVoiceGender(gender);
      pushLog(
        'INFO',
        'MIKI',
        `Voice switched to ${gender === 'male' ? 'Male (Charon)' : 'Female (Aoede)'}.`
      );
      if (wasLive) {
        stopVoiceSession();
        voiceSwitchTimerRef.current = window.setTimeout(() => {
          voiceSwitchTimerRef.current = null;
          startLiveAudioSession(gender);
        }, 180);
      }
    },
    [pushLog, startLiveAudioSession, stopVoiceSession]
  );

  const handleToggleAgent = (id: string) => {
    setAgents((prev) =>
      prev.map((a) => {
        if (a.id !== id) return a;
        const nextStatus = a.status === 'active' ? 'standby' : 'active';
        pushLog(
          nextStatus === 'active' ? 'OK' : 'INFO',
          a.name,
          `Agent switched to ${nextStatus === 'active' ? 'Active' : 'Standby'} mode.`
        );
        return {
          ...a,
          status: nextStatus,
          latencyMs: nextStatus === 'active' ? a.latencyMs : 0,
        };
      })
    );
  };

  const handleDispatchAgent = (agent: AgentInfo) => {
    requireCommandPin(`Dispatch ${agent.name}`, () => {
      pushLog(
        'INFO',
        agent.name,
        `Manual run requested for "${agent.currentTask}". Send a command via chat or voice to execute.`
      );
    });
  };

  const handleToggleMission = (id: string) => {
    setMissions((prev) =>
      prev.map((m) =>
        m.id === id ? { ...m, status: toggleMissionStatus(m.status) } : m
      )
    );
  };

  const handleSelectPcMode = useCallback(
    (mode: PcSelectionMode) => {
      prevPcOnlineRef.current = null;
      setLocalPcOnline(false);
      setPcMode(mode);
      savePcSelectionMode(mode);
      if (mode !== 'auto') {
        setActivePc(mode);
        saveActivePcDevice(mode);
      }
      pushLog(
        'INFO',
        'MIKI',
        mode === 'auto'
          ? 'PC Bridge set to Auto (connects whichever PC is online: Home or Office).'
          : `Switched PC target to ${PC_DEVICE_LABELS[mode]}.`
      );
    },
    [pushLog]
  );

  const handleSelectPc = useCallback(
    (device: PcDeviceId) => {
      handleSelectPcMode(device);
    },
    [handleSelectPcMode]
  );

  useEffect(() => {
    voiceGenderActionRef.current = handleSelectVoiceGender;
  }, [handleSelectVoiceGender]);

  useEffect(() => {
    switchPcActionRef.current = handleSelectPc;
  }, [handleSelectPc]);

  const handleSaveBridgeUrls = (next: Partial<PcBridgeUrls>) => {
    prevPcOnlineRef.current = null;
    setLocalPcOnline(false);
    setBridgeUrlOverrides(next);
    saveBridgeUrlOverrides(next);
    setBridgeReconnectNonce((n) => n + 1);
    pushLog('INFO', 'MIKI', 'Updated PC WebSocket bridge URLs and reconnecting...');
  };

  const handleResetBridgeUrls = () => {
    prevPcOnlineRef.current = null;
    setLocalPcOnline(false);
    setBridgeUrlOverrides({});
    saveBridgeUrlOverrides({});
    setBridgeReconnectNonce((n) => n + 1);
    pushLog('INFO', 'MIKI', 'Cleared manual PC URL overrides — using auto-registry.');
  };

  const handleRetryBridge = () => {
    void refreshRemotePcUrls(false);
    setBridgeReconnectNonce((n) => n + 1);
    pushLog('INFO', 'MIKI', 'Checking Home & Office PC connections...');
  };

  const handleRunCommand = (cmd: MikiQuickCommand) => {
    if (cmd.requiresLocalPc && !localPcOnline) {
      pushLog('WARN', 'Local Bridge', `${cmd.label} requires the local PC bridge to be online.`);
      return;
    }
    setLastCommandId(cmd.id);
    if (cmd.id === 'security-audit') {
      pushLog(
        'WARN',
        'Security Audit',
        'Not connected: real domain/CSP scanning is scheduled for Phase 3 (no simulated scan executed).'
      );
    } else if (cmd.id === 'sync-drive') {
      pushLog(
        'WARN',
        'Drive Sync',
        'Not connected: Google Drive OAuth integration is scheduled for Phase 6 (no simulated sync executed).'
      );
    } else if (cmd.id === 'open-folder') {
      void runPcCommand({ agent: 'system', action: 'open_app', prompt: 'explorer' }, 10000)
        .then(res => pushLog(res.ok ? 'OK' : 'WARN', 'PC Control', res.output));
    } else {
      const pcLabel = localPcOnline
        ? `${PC_DEVICE_LABELS[activePc]} online (health ${systemHealth}%)`
        : 'PC offline (Cloud Mode)';
      const summaryText = `Live summary: ${pcLabel}, ${activeAgentsCount} agents active, ${openTaskCount} open tasks, ${memories.length} saved memories.`;
      pushLog('OK', 'Daily Summary', summaryText);
    }
    window.setTimeout(() => {
      setLastCommandId((cur) => (cur === cmd.id ? null : cur));
    }, 2800);
  };

  const handleSelectPrimaryProvider = (id: string) => {
    const chosen = providers.find((p) => p.id === id);
    if (!chosen || chosen.status === 'offline') {
      pushLog('WARN', 'LLM Router', `${chosen?.name ?? 'Provider'} is offline; staying on cloud fallback.`);
      return;
    }
    setProviders((prev) =>
      prev.map((p) => ({
        ...p,
        isPrimary: p.id === id,
      }))
    );
    pushLog('INFO', 'LLM Router', `Primary model preference switched to ${chosen.name}.`);
  };

  const handleUpdateMultiAiRoute = useCallback(
    (
      role: MultiAiTaskRole,
      patch: { providerId?: MultiAiProviderId; modelId?: string; proxyEndpoint?: string }
    ) => {
      setMultiAiRouting((prev) => {
        const nextEntry = {
          ...prev[role],
          ...(patch.providerId ? { providerId: patch.providerId } : {}),
          ...(patch.modelId !== undefined ? { modelId: patch.modelId } : {}),
          ...(patch.proxyEndpoint !== undefined
            ? { proxyEndpoint: sanitizeProxyEndpoint(patch.proxyEndpoint) ?? undefined }
            : {}),
        };
        const updated = normalizeRoutingMap({ ...prev, [role]: nextEntry });
        saveMultiAiRouting(updated);
        return updated;
      });
    },
    []
  );

  const executeUiCommand = useCallback(
    (rawText: string): { handled: boolean; ok: boolean; summary: string } => {
      const cmd = parseUiCommand(rawText);
      if (cmd.kind === 'none') return { handled: false, ok: false, summary: '' };

      if (cmd.kind === 'navigate') {
        setActiveSection(cmd.section);
        const msg = `${cmd.label} পেজ খোলা হয়েছে।`;
        pushLog('OK', 'UI Control', msg);
        return { handled: true, ok: true, summary: msg };
      }

      if (cmd.kind === 'model_switch') {
        const provMeta = getProviderMeta(cmd.providerId);
        const nextModel = cmd.modelId || provMeta.defaultModels[cmd.role];
        handleUpdateMultiAiRoute(cmd.role, { providerId: cmd.providerId, modelId: nextModel });
        setActiveSection('ai-core');
        const msg = `${cmd.role} এজেন্টের মডেল এখন ${provMeta.label} (${nextModel}) — চলমান কাজ বন্ধ হবে না।`;
        pushLog('OK', 'AI Router', msg);
        announceCompletion('মডেল আপডেট সম্পন্ন', msg, `বস, ${cmd.role} এজেন্ট এখন ${provMeta.label} এ শিফট হয়েছে।`);
        return { handled: true, ok: true, summary: msg };
      }

      if (cmd.kind === 'agent_toggle') {
        let matchedName = '';
        setAgents((prev) =>
          prev.map((a) => {
            if (!a.name.toLowerCase().includes(cmd.agentNameQuery.toLowerCase())) return a;
            matchedName = a.name;
            const nextStatus =
              cmd.status === 'toggle'
                ? a.status === 'active'
                  ? 'standby'
                  : 'active'
                : cmd.status;
            return { ...a, status: nextStatus };
          })
        );
        setActiveSection('agents');
        const msg = matchedName
          ? `${matchedName} এজেন্ট আপডেট করা হয়েছে (${cmd.status})।`
          : `এজেন্ট "${cmd.agentNameQuery}" পাওয়া যায়নি।`;
        pushLog(matchedName ? 'OK' : 'WARN', 'Agents', msg);
        return { handled: true, ok: Boolean(matchedName), summary: msg };
      }

      if (cmd.kind === 'agent_edit') {
        let matchedName = '';
        setAgents((prev) =>
          prev.map((a) => {
            if (!a.name.toLowerCase().includes(cmd.agentNameQuery.toLowerCase())) return a;
            matchedName = a.name;
            return { ...a, currentTask: cmd.newTask.slice(0, 64), status: 'active' };
          })
        );
        setActiveSection('agents');
        const msg = matchedName
          ? `${matchedName} এজেন্টের কাজ আপডেট হয়েছে: "${cmd.newTask}"`
          : `এজেন্ট "${cmd.agentNameQuery}" পাওয়া যায়নি।`;
        pushLog(matchedName ? 'OK' : 'WARN', 'Agents', msg);
        if (matchedName) announceCompletion('এজেন্ট আপডেট হয়েছে', msg);
        return { handled: true, ok: Boolean(matchedName), summary: msg };
      }

      if (cmd.kind === 'task_add') {
        const newTask: TaskItem = {
          id: `task-${Date.now()}`,
          title: cmd.title.slice(0, 120),
          category: cmd.category || 'General',
          priority: cmd.priority || 'medium',
          dueTime: 'Today',
          completed: false,
          assignedAgent: 'Task Agent',
        };
        setTasks((prev) => [newTask, ...prev]);
        setActiveSection('tasks');
        const msg = `Tasks পেজে যোগ হয়েছে: "${newTask.title}"`;
        pushLog('OK', 'Tasks', msg);
        announceCompletion('নতুন টাস্ক যোগ হয়েছে', msg);
        return { handled: true, ok: true, summary: msg };
      }

      if (cmd.kind === 'task_edit') {
        const needle = cmd.query.toLowerCase();
        let updated = false;
        setTasks((prev) =>
          prev.map((t, idx) => {
            const matchIdx = /^\d+$/.test(needle) && idx === Number(needle) - 1;
            if (!updated && (matchIdx || t.title.toLowerCase().includes(needle))) {
              updated = true;
              return { ...t, title: cmd.newTitle.slice(0, 120) };
            }
            return t;
          })
        );
        setActiveSection('tasks');
        const msg = updated
          ? `টাস্ক আপডেট হয়েছে: "${cmd.newTitle}"`
          : `টাস্ক "${cmd.query}" পাওয়া যায়নি।`;
        pushLog(updated ? 'OK' : 'WARN', 'Tasks', msg);
        return { handled: true, ok: updated, summary: msg };
      }

      if (cmd.kind === 'task_toggle') {
        const needle = cmd.query.toLowerCase();
        let updatedTitle = '';
        setTasks((prev) =>
          prev.map((t, idx) => {
            const matchIdx = /^\d+$/.test(needle) && idx === Number(needle) - 1;
            if (!updatedTitle && (matchIdx || t.title.toLowerCase().includes(needle))) {
              updatedTitle = t.title;
              return { ...t, completed: cmd.completed ?? !t.completed };
            }
            return t;
          })
        );
        setActiveSection('tasks');
        const msg = updatedTitle
          ? `টাস্ক "${updatedTitle}" সম্পন্ন হিসেবে মার্ক করা হয়েছে।`
          : `টাস্ক "${cmd.query}" পাওয়া যায়নি।`;
        pushLog(updatedTitle ? 'OK' : 'WARN', 'Tasks', msg);
        return { handled: true, ok: Boolean(updatedTitle), summary: msg };
      }

      if (cmd.kind === 'task_delete') {
        const needle = cmd.query.toLowerCase();
        let deletedTitle = '';
        setTasks((prev) =>
          prev.filter((t, idx) => {
            const matchIdx = /^\d+$/.test(needle) && idx === Number(needle) - 1;
            if (!deletedTitle && (matchIdx || t.title.toLowerCase().includes(needle))) {
              deletedTitle = t.title;
              return false;
            }
            return true;
          })
        );
        setActiveSection('tasks');
        const msg = deletedTitle
          ? `টাস্ক "${deletedTitle}" ডিলিট করা হয়েছে।`
          : `টাস্ক "${cmd.query}" পাওয়া যায়নি।`;
        pushLog(deletedTitle ? 'OK' : 'WARN', 'Tasks', msg);
        return { handled: true, ok: Boolean(deletedTitle), summary: msg };
      }

      if (cmd.kind === 'calendar_add') {
        const ev: CalendarEvent = {
          id: `cal-${Date.now()}`,
          day: cmd.day || 'Today',
          time: cmd.time || '10:00 AM',
          title: cmd.title.slice(0, 100),
          type: cmd.eventType || 'meeting',
          notes: 'Added via MIKI UI Control',
        };
        setCalendarEvents((prev) => [ev, ...prev]);
        setActiveSection('calendar');
        const msg = `Calendar এ যোগ হয়েছে: "${ev.title}" (${ev.day} ${ev.time})`;
        pushLog('OK', 'Calendar', msg);
        announceCompletion('ক্যালেন্ডারে ইভেন্ট যোগ হয়েছে', msg);
        return { handled: true, ok: true, summary: msg };
      }

      if (cmd.kind === 'calendar_delete') {
        const needle = cmd.query.toLowerCase();
        let deleted = '';
        setCalendarEvents((prev) =>
          prev.filter((ev) => {
            if (!deleted && ev.title.toLowerCase().includes(needle)) {
              deleted = ev.title;
              return false;
            }
            return true;
          })
        );
        setActiveSection('calendar');
        const msg = deleted ? `ইভেন্ট "${deleted}" ডিলিট হয়েছে।` : `ইভেন্ট পাওয়া যায়নি।`;
        pushLog(deleted ? 'OK' : 'WARN', 'Calendar', msg);
        return { handled: true, ok: Boolean(deleted), summary: msg };
      }

      if (cmd.kind === 'memory_add') {
        const mem: MemoryEntry = {
          id: `mem-${Date.now()}`,
          title: cmd.title.slice(0, 60),
          category: cmd.category || 'Preference',
          content: cmd.content.slice(0, 500),
          updatedAt: 'Just now',
          relevance: 95,
        };
        setMemories((prev) => [mem, ...prev]);
        setActiveSection('memory');
        const msg = `Memory তে সেভ হয়েছে: "${mem.title}"`;
        pushLog('OK', 'Memory', msg);
        announceCompletion('মেমোরিতে সেভ হয়েছে', msg);
        return { handled: true, ok: true, summary: msg };
      }

      if (cmd.kind === 'memory_delete') {
        const needle = cmd.query.toLowerCase();
        let deleted = '';
        setMemories((prev) =>
          prev.filter((m) => {
            if (!deleted && (m.title.toLowerCase().includes(needle) || m.content.toLowerCase().includes(needle))) {
              deleted = m.title;
              return false;
            }
            return true;
          })
        );
        setActiveSection('memory');
        const msg = deleted ? `মেমোরি "${deleted}" ডিলিট হয়েছে।` : `মেমোরি পাওয়া যায়নি।`;
        pushLog(deleted ? 'OK' : 'WARN', 'Memory', msg);
        return { handled: true, ok: Boolean(deleted), summary: msg };
      }

      if (cmd.kind === 'knowledge_add') {
        handleAddKnowledgeDoc({
          title: cmd.title,
          source: 'Note',
          chunks: 1,
          content: cmd.content,
        });
        setActiveSection('knowledge-base');
        const msg = `Knowledge Base এ সেভ হয়েছে: "${cmd.title}"`;
        announceCompletion('নলেজ বেসে সেভ হয়েছে', msg);
        return { handled: true, ok: true, summary: msg };
      }

      if (cmd.kind === 'knowledge_delete') {
        const needle = cmd.query.toLowerCase();
        const found = docsRef.current.find((d) => d.title.toLowerCase().includes(needle));
        if (found) handleDeleteKnowledgeDoc(found.id);
        setActiveSection('knowledge-base');
        const msg = found ? `ডকুমেন্ট "${found.title}" ডিলিট হয়েছে।` : `ডকুমেন্ট পাওয়া যায়নি।`;
        pushLog(found ? 'OK' : 'WARN', 'Knowledge Base', msg);
        return { handled: true, ok: Boolean(found), summary: msg };
      }

      if (cmd.kind === 'tool_toggle') {
        const needle = cmd.query.toLowerCase();
        let foundName = '';
        setTools((prev) =>
          prev.map((t) => {
            if (!foundName && t.name.toLowerCase().includes(needle)) {
              foundName = t.name;
              return { ...t, enabled: cmd.enabled ?? !t.enabled };
            }
            return t;
          })
        );
        setActiveSection('tools-skills');
        const msg = foundName ? `টুল "${foundName}" আপডেট হয়েছে।` : `টুল "${cmd.query}" পাওয়া যায়নি।`;
        pushLog(foundName ? 'OK' : 'WARN', 'Tools', msg);
        return { handled: true, ok: Boolean(foundName), summary: msg };
      }

      if (cmd.kind === 'workflow_toggle' || cmd.kind === 'workflow_run') {
        const needle = cmd.query.toLowerCase();
        let foundName = '';
        setWorkflows((prev) =>
          prev.map((w) => {
            if (!foundName && w.name.toLowerCase().includes(needle)) {
              foundName = w.name;
              return cmd.kind === 'workflow_toggle'
                ? { ...w, active: cmd.active ?? !w.active }
                : w;
            }
            return w;
          })
        );
        setActiveSection('workflows');
        const msg = foundName
          ? cmd.kind === 'workflow_run'
            ? `Workflow "${foundName}" ওপেন করা হয়েছে — Run বাটন দিয়ে এক্সিকিউট করতে পারবেন।`
            : `Workflow "${foundName}" আপডেট হয়েছে।`
          : `Workflow "${cmd.query}" পাওয়া যায়নি।`;
        pushLog(foundName ? 'OK' : 'WARN', 'Workflows', msg);
        return { handled: true, ok: Boolean(foundName), summary: msg };
      }

      return { handled: false, ok: false, summary: '' };
    },
    [announceCompletion, handleAddKnowledgeDoc, handleDeleteKnowledgeDoc, handleUpdateMultiAiRoute, pushLog]
  );

  useEffect(() => {
    executeUiCommandRef.current = executeUiCommand;
  }, [executeUiCommand]);

  const handleSendMessageInternal = (text: string) => {
    const stamp = formatLogTime(new Date());
    const messageId = crypto.randomUUID();
    const callStart = Date.now();
    setSessionTurns((n) => n + 1);
    setMessages((prev) => [
      ...prev,
      {
        id: messageId,
        sender: 'operator',
        text,
        timestamp: stamp,
        mode: 'text',
      },
    ]);
    pushLog('INFO', 'You', text.length > 140 ? `${text.slice(0, 140)}...` : text);
    const uid = userIdRef.current;
    if (uid) {
      void insertConversationMessageDb(uid, { sender: 'operator', text, mode: 'text' }, messageId);
    }

    const wantsFileSave = detectSaveFileIntent(text);
    const muteCmd = /\b(?:un)?mute\s+(?:pc|volume)\b/i.test(text) ? null : detectVoiceMuteCommand(text);
    if (muteCmd === 'mute') {
      const phrase = 'ঠিক আছে বস, আমি এখন মিউট হচ্ছি।';
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-miki-${Date.now() + 1}`,
          sender: 'miki',
          text: phrase,
          timestamp: stamp,
          mode: 'text',
          modelUsed: 'MIKI Voice Control',
        },
      ]);
      pushLog('INFO', 'MIKI', phrase);
      if (liveClientRef.current) {
        void liveClientRef.current.requestMute(true);
      } else {
        setIsMutedByVoice(true);
        void speakTextSafely(phrase, { lang: 'bn-BD', timeoutMs: 2600 });
      }
      return;
    }
    if (muteCmd === 'unmute') {
      const phrase = 'জি বস, আমি আবার শুনছি ও কথা বলতে প্রস্তুত।';
      if (liveClientRef.current) {
        void liveClientRef.current.requestMute(false);
      } else {
        setIsMutedByVoice(false);
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-miki-${Date.now() + 1}`,
          sender: 'miki',
          text: phrase,
          timestamp: stamp,
          mode: 'text',
          modelUsed: 'MIKI Voice Control',
        },
      ]);
      pushLog('OK', 'MIKI', phrase);
      void speakTextSafely(phrase, { lang: 'bn-BD', timeoutMs: 3200 });
      return;
    }

    if (/^(?:থামো|থাম|চুপ|stop|stop\s+speaking|stop\s+talking|be\s+quiet|quiet|shhh?)$/i.test(text.trim())) {
      handleStopSpeaking();
      const phrase = 'ঠিক আছে বস, থেমেছি।';
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-miki-${Date.now() + 1}`,
          sender: 'miki',
          text: phrase,
          timestamp: stamp,
          mode: 'text',
          modelUsed: 'MIKI Voice Control',
        },
      ]);
      return;
    }

    const memorySave = detectMemorySaveIntent(text);
    if (memorySave) {
      const localMem = {
        id: `mem-${Date.now()}`,
        title: memorySave.title,
        content: memorySave.content,
        category: memorySave.category,
        updatedAt: new Date().toISOString().slice(0, 10),
        relevance: 99,
      };
      setMemories((prev) => [localMem, ...prev]);
      if (uid && syncStateRef.current === 'synced') {
        void insertMemoryDb(uid, {
          title: localMem.title,
          content: localMem.content,
          category: localMem.category,
        }).then((saved) => {
          if (saved) {
            setMemories((prev) => prev.map((m) => (m.id === localMem.id ? saved : m)));
          }
        });
      }
      const replyText = `জি বস! স্থায়ী মেমোরিতে সেভ করেছি — "${memorySave.title}": ${memorySave.content}। আপনি ডিলিট না করা পর্যন্ত এটা আমার মনে থাকবে।`;
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-miki-${Date.now() + 1}`,
          sender: 'miki',
          text: replyText,
          timestamp: stamp,
          mode: 'text',
          modelUsed: 'MIKI Permanent Memory',
        },
      ]);
      pushLog('OK', 'Memory', `Saved permanently: ${memorySave.title}`);
      if (liveClientRef.current && !liveClientRef.current.getMutedByVoice()) {
        liveClientRef.current.sendTextTurn(
          `[MEMORY SAVED — acknowledge warmly in 1 short Bengali sentence]: ${memorySave.title}: ${memorySave.content}`
        );
      } else if (!isMutedByVoice) {
        void speakTextSafely('জি বস, আমি এটা স্থায়ী মেমোরিতে সেভ করে রেখেছি।', { lang: 'bn-BD', timeoutMs: 3600 });
      }
      return;
    }

    const directVoice = detectDirectAppControlIntent(text);
    if (directVoice?.type === 'voice_gender') {
      handleSelectVoiceGender(directVoice.gender);
      const replyText =
        directVoice.gender === 'male'
          ? 'জি বস, ভয়েস Male (Charon) এ পরিবর্তন করা হয়েছে।'
          : 'জি বস, ভয়েস Female (Aoede) এ পরিবর্তন করা হয়েছে।';
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-miki-${Date.now() + 1}`,
          sender: 'miki',
          text: replyText,
          timestamp: stamp,
          mode: 'text',
          modelUsed: 'MIKI UI Controller',
        },
      ]);
      pushLog('OK', 'MIKI', replyText);
      return;
    }

    if (isPcActivityQuery(text) || (detectLiveStatusQuery(text) &&
        wantsPcStatus(text,!!window.mikiDesktop,!!activeVideoJobRef.current))) {
      void readPcActivity().then(reply=>{
        if (userIdRef.current!==uid) return;
        setMessages(prev=>[...prev,{id:'pc-status-'+Date.now(),sender:'miki',text:reply,
          timestamp:formatLogTime(new Date()),mode:'text',modelUsed:'MIKI PC Monitor'}]);
      });
      return;
    }

    if (detectLiveStatusQuery(text)) {
      const replyText = buildLiveStatusReply({
        activeVideoJob: activeVideoJobRef.current,
        videoSpec: videoSpecRef.current,
        updateStatus: updateStatusRef.current,
        updateProgress: updateProgressRef.current,
        targetUpdateVersion: updateEvaluationRef.current?.targetVersion,
        localPcOnline: localPcOnlineRef.current,
        isElectron: Boolean(window.mikiDesktop),
        cpuPercent: telemetryRef.current.cpuPercent,
        ramPercent: telemetryRef.current.ramPercent,
        diskPercent: telemetryRef.current.diskPercent,
      });
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-miki-${Date.now() + 1}`,
          sender: 'miki',
          text: replyText,
          timestamp: stamp,
          mode: 'text',
          modelUsed: 'MIKI Live Monitor',
        },
      ]);
      pushLog('INFO', 'MIKI', replyText);
      return;
    }

    const videoIntent = parseVideoCommandIntent(text);
    if (videoIntent.matched || videoBriefRef.current) {
      const outcome = handleApplyVideoCommand(text);
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-miki-${Date.now() + 1}`,
          sender: 'miki',
          text: `জি বস! ${outcome.summary}`,
          timestamp: stamp,
          mode: 'text',
          modelUsed: 'MIKI Video Studio',
        },
      ]);
      return;
    }

    const uiResult = executeUiCommand(text);
    if (uiResult.handled) {
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-miki-${Date.now() + 1}`,
          sender: 'miki',
          text: `জি বস! ${uiResult.summary}`,
          timestamp: stamp,
          mode: 'text',
          modelUsed: 'MIKI UI Controller',
        },
      ]);
      return;
    }

    const directPcCmd = detectDirectDesktopPcCommand(text);
    if (directPcCmd && (directPcCmd.agent === 'system' || window.mikiDesktop || bridgeHandleRef.current)) {
      const execPromise = runPcCommand(directPcCmd, 15000);
      void execPromise.then((res) => {
        setMessages((prev) => [
          ...prev,
          {
            id: `msg-miki-${Date.now() + 1}`,
            sender: 'miki',
            text: res.output,
            timestamp: formatLogTime(new Date()),
            mode: 'text',
            modelUsed: res.modelUsed,
          },
        ]);
        pushLog(res.ok ? 'OK' : 'WARN', 'PC Control', res.output.slice(0, 140));
      });
      return;
    }

    const generalRoute = multiAiRoutingRef.current.general;
    const isCodeReq = /\b(code|html|css|js|ts|python|script|component|function|api)\b/i.test(text);
    const activeRole: MultiAiTaskRole = isCodeReq ? 'coding' : 'general';
    const route = multiAiRoutingRef.current[activeRole] ?? generalRoute;

    const chatTaskId = `chat-${callStart}`;
    narratorRef.current?.start(chatTaskId, text.slice(0, 38) || 'AI অনুরোধ');

    void routeGeneralCommand(
      text,
      {
        activeAgents: activeAgentsCount,
        openTasks: openTaskCount,
      },
      {
        localPcOnline,
        useLiveEndpoints: true,
        runDesktopAgent: (prompt) => runConfiguredDesktopAgent(prompt, window.mikiDesktop,
          (tool) => pushLog('INFO', 'Desktop Agent', tool)),
        adapters: {
          checkOllamaHealth: async () => Boolean(window.mikiDesktop?.engines && !route.proxyEndpoint &&
            (route.providerId === 'ollama' || route.providerId === 'gemini')),
          callOllama: async (prompt) => {
            const response = await window.mikiDesktop!.engines!.localOllamaGenerate({
              model: route.providerId === 'ollama' ? route.modelId : 'qwen2.5:14b',
              prompt,
              system: buildMemoryContextBlock(memoriesRef.current, docsRef.current, 40, 12),
            });
            if (!response.ok || !response.text) throw new Error(response.error || 'Ollama unavailable.');
            return response.text;
          },
          callGemma26b: async (prompt) => {
            const memoryBlock = buildMemoryContextBlock(memoriesRef.current, docsRef.current, 40, 12);
            const contextualPrompt = [
              `[MIKI CAPABILITY NOTE: You are MIKI, a warm Bengali/English AI assistant inside MIKI AI Command Center. Address the user warmly as "বস" (Boss). Even without a connected PC, MIKI's built-in UI Controller CAN open all 11 pages, add/edit/delete items, hot-swap AI models, switch Male/Female voice, save files, and edit/preview/export videos. Always answer accurately using PERMANENT USER MEMORIES below whenever Boss asks about themselves, their website, projects, or saved facts.]`,
              memoryBlock,
              `USER MESSAGE:\n${prompt}`,
            ]
              .filter(Boolean)
              .join('\n\n');
            const res = await callCloudFallback(
              contextualPrompt,
              undefined,
              route.proxyEndpoint || undefined,
              {
                taskRole: activeRole,
                preferredProvider: route.providerId,
                preferredModel: route.modelId,
              }
            );
            return res;
          },
        },
      }
    ).then((routed) => {
      const latencyMs = Math.max(1, Date.now() - callStart);
      setModelUsage((prev) =>
        [
          recordModelUsageEntry({
            providerId: routed.providerId,
            providerLabel: routed.providerUsed,
            promptChars: text.length,
            latencyMs,
            ok: routed.completed !== false,
          }),
          ...prev,
        ].slice(0, MAX_USAGE_ENTRIES)
      );
      if (uid !== userIdRef.current) return;
      const replyId = crypto.randomUUID();
      setMessages((prev) => [
        ...prev,
        {
          id: replyId,
          sender: 'miki',
          text: routed.reply,
          timestamp: stamp,
          mode: 'text',
          modelUsed: routed.providerUsed,
        },
      ]);
      if (uid) {
        void insertConversationMessageDb(uid, {
          sender: 'miki',
          text: routed.reply,
          mode: 'text',
          modelUsed: routed.providerUsed,
        }, replyId);
      }
      if (wantsFileSave && routed.completed !== false) {
        const fenced = routed.reply.match(/```(?:[a-z0-9_+-]*)\n([\s\S]*?)```/i);
        const spec = inferArtifactSpec(text, routed.reply);
        saveCustomArtifact({
          title: spec.title,
          contentText: fenced ? fenced[1].trim() : routed.reply.trim(),
          fileExt: spec.fileExt,
          sourceAgent: routed.providerUsed,
          summary: `Saved from chat: ${text.slice(0, 72)}`,
        });
      }
      if (routed.reply.includes('```')) {
        setLatestPreviewItem({
          id: `prev-txt-${Date.now()}`,
          title: text.slice(0, 42),
          modelUsed: routed.providerUsed,
          timestamp: stamp,
          content: routed.reply,
          kind: 'code',
        });
      }
      pushLog(
        routed.usedFallback ? 'WARN' : 'INFO',
        'MIKI',
        routed.reply.length > 140 ? `${routed.reply.slice(0, 140)}...` : routed.reply
      );
      // Make MIKI read & respond to typed Conversation chat aloud
      if (!isMutedByVoice) {
        if (liveClientRef.current && !liveClientRef.current.getMutedByVoice()) {
          const cleanSpoken = routed.reply.replace(/```[\s\S]*?```/g, 'কোডটি চ্যাটে লিখে দিয়েছি।').slice(0, 420);
          liveClientRef.current.sendTextTurn(
            `[CONVERSATION CHAT REPLY — speak this warmly in Bengali to Boss without calling any tool]: ${cleanSpoken}`
          );
        } else {
          const shortSpoken = routed.reply
            .replace(/```[\s\S]*?```/g, 'কোডটি চ্যাটে দেওয়া হয়েছে।')
            .replace(/[*_`#>-]/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 260);
          if (shortSpoken) {
            void speakTextSafely(shortSpoken, { timeoutMs: 12000 });
          }
        }
      }
    }).catch((error) => {
      const reason = error instanceof Error ? error.message : 'AI unavailable';
      pushLog('WARN', 'AI Router', reason);
      setMessages((prev) => [...prev, {
        id: 'msg-ai-error-' + Date.now(), sender: 'miki', timestamp: stamp, mode: 'text',
        text: 'AI থেকে উত্তর পাওয়া যায়নি। ' + reason, modelUsed: 'AI Router',
      }]);
    }).finally(() => {
      narratorRef.current?.finish(chatTaskId);
    });
  };

  const handleSendMessage = (text: string) => {
    requireCommandPin('Text Command', () => {
      handleSendMessageInternal(text);
    });
  };

  // --- Universal Auto-Update System Handlers ---
  const handleUpdatePrefs = useCallback(
    (patch: Partial<UpdatePreferences>) => {
      setUpdatePrefs((prev) => {
        const next = { ...prev, ...patch };
        saveUpdatePreferences(next);
        if (runtimePlatform === 'desktop-electron' && window.mikiDesktop?.update) {
          void window.mikiDesktop.update.setConfig({
            channel: next.channel,
            autoCheckOnStartup: next.autoCheckOnStartup,
            checkIntervalHours: next.checkIntervalHours,
          });
        }
        return next;
      });
    },
    [runtimePlatform]
  );

  const handleCheckForUpdates = useCallback(
    async (manual = false) => {
      setUpdateStatus('checking');
      setUpdateError(null);
      setNeedsAndroidInstallPerm(false);
      if (manual) setUpdateMessage('Checking release feed...');

      // Read native installed version when running inside Capacitor Android
      let curVersion = installedVersion;
      let curCode = installedVersionCode;
      if (runtimePlatform === 'mobile-capacitor') {
        const info = await getAndroidInstalledInfo();
        if (info) {
          curVersion = info.versionName;
          curCode = info.versionCode;
          setInstalledVersion(info.versionName);
          setInstalledVersionCode(info.versionCode);
        }
      }

      // On Electron desktop, prefer native electron-updater state when ready
      const desktopBridge =
        runtimePlatform === 'desktop-electron' ? window.mikiDesktop?.update : undefined;
      if (desktopBridge) {
        const dState = await desktopBridge.getState();
        if (dState) {
          setInstalledVersion(dState.currentVersion);
          setDesktopUpdaterReady(dState.updaterReady);
          setDesktopUpdateProvider(dState.provider);
          curVersion = dState.currentVersion;
        }
        if (dState?.updaterReady) {
          const res = await desktopBridge.check();
          setUpdateLastCheckedAt(new Date().toISOString());
          if (!res.ok) {
            setUpdateStatus('error');
            setUpdateError(res.error || 'Desktop update check failed.');
            setUpdateMessage(null);
          }
          return;
        }
      }

      // Shared manifest check (Supabase app_releases -> optional HTTPS JSON fallback)
      const manifestRes = await fetchCentralManifest(updatePrefs.channel);
      setUpdateLastCheckedAt(new Date().toISOString());
      if (!manifestRes.ok || !manifestRes.manifest) {
        setUpdateStatus('idle');
        setUpdateManifest(null);
        setUpdateEvaluation(null);
        setUpdateMessage(null);
        setUpdateError(manual ? manifestRes.error || 'No update feed configured.' : null);
        return;
      }

      setUpdateManifest(manifestRes.manifest);
      const ev = evaluateUpdateStatus({
        currentVersion: curVersion,
        currentVersionCode: curCode,
        platform: runtimePlatform,
        channel: updatePrefs.channel,
        manifest: manifestRes.manifest,
      });
      setUpdateEvaluation(ev);

      if (ev.hasUpdate) {
        setUpdateStatus('available');
        setUpdateMessage(ev.reason);
        setUpdateError(ev.integrityOk ? null : ev.integrityError || 'Manifest integrity issue.');
        if (ev.isMandatory && ev.targetVersion !== updatePrefs.dismissedVersion) {
          setUpdateModalOpen(true);
        } else if (manual || ev.targetVersion !== updatePrefs.dismissedVersion) {
          pushLog(
            ev.isMandatory ? 'WARN' : 'INFO',
            'Updates',
            `${ev.isMandatory ? 'Mandatory' : 'New'} v${ev.targetVersion} available (${updatePrefs.channel}).`
          );
        }
      } else {
        setUpdateStatus('up-to-date');
        setUpdateMessage(ev.reason);
        setUpdateError(null);
      }
    },
    [
      installedVersion,
      installedVersionCode,
      pushLog,
      runtimePlatform,
      updatePrefs.channel,
      updatePrefs.dismissedVersion,
    ]
  );

  const handleDownloadUpdate = useCallback(async () => {
    setUpdateError(null);
    setNeedsAndroidInstallPerm(false);

    if (runtimePlatform === 'web-browser') {
      window.location.reload();
      return;
    }

    if (runtimePlatform === 'desktop-electron' && window.mikiDesktop?.update) {
      const res = await window.mikiDesktop.update.download();
      if (!res.ok) {
        setUpdateStatus(res.error && /cancel/i.test(res.error) ? 'cancelled' : 'error');
        setUpdateError(res.error || 'Desktop update download failed.');
      }
      return;
    }

    if (runtimePlatform === 'mobile-capacitor' && updateEvaluation) {
      const outcome = await downloadAndInstallAndroidApk({
        evaluation: updateEvaluation,
        onProgress: (p) => setUpdateProgress(p),
        onPhaseChange: (phase) => setUpdateStatus(phase),
      });
      if (outcome.ok) {
        verifiedApkPathRef.current = outcome.filePath ?? null;
        setUpdateStatus('ready-to-install');
        setUpdateMessage(outcome.message);
      } else if (outcome.code === 'cancelled') {
        verifiedApkPathRef.current = null;
        setUpdateStatus('cancelled');
        setUpdateMessage(outcome.message);
        setUpdateProgress(null);
      } else if (outcome.code === 'permission-required') {
        setUpdateStatus('error');
        setNeedsAndroidInstallPerm(true);
        setUpdateError(outcome.message);
      } else {
        verifiedApkPathRef.current = null;
        setUpdateStatus('error');
        setUpdateError(outcome.message);
      }
    }
  }, [runtimePlatform, updateEvaluation]);

  const handleCancelUpdateDownload = useCallback(async () => {
    if (runtimePlatform === 'desktop-electron' && window.mikiDesktop?.update) {
      await window.mikiDesktop.update.cancel();
      return;
    }
    if (runtimePlatform === 'mobile-capacitor') {
      const plugin = getCapacitorAndroidUpdaterPlugin();
      if (plugin) await plugin.cancelDownload();
      verifiedApkPathRef.current = null;
      setUpdateStatus('cancelled');
      setUpdateProgress(null);
      setUpdateMessage('APK download cancelled.');
    }
  }, [runtimePlatform]);

  const handleInstallUpdate = useCallback(async () => {
    if (runtimePlatform === 'desktop-electron' && window.mikiDesktop?.update) {
      const res = await window.mikiDesktop.update.installAndRestart();
      if (!res.ok) {
        setUpdateStatus('error');
        setUpdateError(res.error || 'Unable to start installer.');
      }
      return;
    }
    if (runtimePlatform === 'mobile-capacitor') {
      const plugin = getCapacitorAndroidUpdaterPlugin();
      const cachedPath = verifiedApkPathRef.current;
      if (plugin && cachedPath) {
        const res = await plugin.installApk({ filePath: cachedPath });
        if (res.cancelled) {
          setUpdateStatus('cancelled');
          setUpdateMessage('Installation cancelled before completion.');
        } else if (!res.ok) {
          setUpdateStatus('error');
          setUpdateError(res.error || 'Unable to open Android package installer.');
        }
        return;
      }
      if (updateEvaluation) {
        await handleDownloadUpdate();
      }
    }
  }, [handleDownloadUpdate, runtimePlatform, updateEvaluation]);

  const handleRefreshAdminReleases = useCallback(async () => {
    setAdminReleasesLoading(true);
    const res = await listAllReleasesForAdmin();
    if (res.ok) {
      setAdminReleases(res.releases);
    }
    setAdminReleasesLoading(false);
  }, []);

  // Subscribe to real Electron auto-updater IPC events
  useEffect(() => {
    const bridge =
      runtimePlatform === 'desktop-electron' ? window.mikiDesktop?.update : undefined;
    if (!bridge) return;

    void bridge.getState().then((dState) => {
      if (!dState) return;
      setInstalledVersion(dState.currentVersion);
      setDesktopUpdaterReady(dState.updaterReady);
      setDesktopUpdateProvider(dState.provider);
      setUpdateStatus(dState.status);
      setUpdateProgress(dState.progress);
      setUpdateLastCheckedAt(dState.lastCheckedAt);
      if (dState.error) setUpdateError(dState.error);
    });

    const unsubscribe = bridge.onEvent(({ event, state: dState }) => {
      setDesktopUpdaterReady(dState.updaterReady);
      setDesktopUpdateProvider(dState.provider);
      setUpdateStatus(dState.status);
      setUpdateProgress(dState.progress);
      setUpdateLastCheckedAt(dState.lastCheckedAt);
      setUpdateError(dState.error);

      if (dState.availableVersion) {
        setUpdateEvaluation({
          hasUpdate: true,
          isMandatory: false,
          isRollback: false,
          integrityOk: true,
          platform: 'desktop-electron',
          channel: dState.channel,
          currentVersion: dState.currentVersion,
          targetVersion: dState.availableVersion,
          minimumSupportedVersion: dState.currentVersion,
          downloadUrl: null,
          expectedSha256: null,
          releaseNotes: dState.releaseNotes,
          publishedAt: new Date().toISOString(),
          reason: `New ${dState.channel} desktop release ${dState.availableVersion} is available.`,
        });
      } else if (event === 'not-available') {
        setUpdateEvaluation(null);
        setUpdateMessage(`You are running the latest ${dState.channel} version (${dState.currentVersion}).`);
      }

      if (event === 'downloaded') {
        const ver = dState.availableVersion || '';
        const msg = `Update v${ver} downloaded and verified. Click Install & Restart when ready.`;
        setUpdateMessage(msg);
        pushLog('OK', 'Auto-Update', msg);
      } else if (event === 'cancelled') {
        setUpdateMessage('Download cancelled.');
      }
    });

    return () => {
      unsubscribe();
    };
  }, [runtimePlatform, pushLog]);

  // Check Supabase update admin status when signed in
  useEffect(() => {
    if (!session) {
      setIsUpdateAdmin(false);
      return;
    }
    let cancelled = false;
    void checkIsUpdateAdmin().then((allowed) => {
      if (!cancelled) setIsUpdateAdmin(allowed);
    });
    return () => {
      cancelled = true;
    };
  }, [session]);

  // Startup & configurable periodic update checks (works in both signed-in and Local Mode)
  useEffect(() => {
    if (!updatePrefs.autoCheckOnStartup) return;
    const startupTimer = window.setTimeout(() => {
      void handleCheckForUpdates(false);
    }, 6000);

    let intervalId: number | null = null;
    if (updatePrefs.checkIntervalHours > 0) {
      intervalId = window.setInterval(
        () => {
          void handleCheckForUpdates(false);
        },
        updatePrefs.checkIntervalHours * 60 * 60 * 1000
      );
    }

    return () => {
      window.clearTimeout(startupTimer);
      if (intervalId !== null) window.clearInterval(intervalId);
    };
  }, [handleCheckForUpdates, updatePrefs.autoCheckOnStartup, updatePrefs.checkIntervalHours]);

  const [design,setDesign] = useState(savedDesign);
  const [detailed,setDetailed] = useState(false);
  const activeSectionLabel =
    NAV_ITEMS.find((item) => item.id === activeSection)?.label ?? 'Command Center';

  const todayMeetings = calendarEvents.filter(
    (e) => e.day === 'Today' && e.type === 'meeting'
  ).length;
  const remindersCount = calendarEvents.filter((e) => e.type === 'reminder').length;
  const unreadEmails = logs.filter((l) => l.source === 'Email Monitor' && !l.read).length;

  // Main dashboard opens directly without a mandatory login wall.
  // Commands remain locked behind the user's salted SHA-256 Command PIN.

  return (
    <AvatarContext.Provider value={{design,state:voiceState,muted:isMutedByVoice,level:voiceOutputLevel,open:avatar.open}}>
    <div data-design={design} className="min-h-screen lg:h-screen lg:overflow-hidden w-full miki-grid-bg text-slate-100 flex">
      {showLogin && !session && (
        <div role="dialog" aria-label="Operator sign in" aria-modal="true" className="fixed inset-0 z-[150] overflow-auto bg-[#060D1A]">
          <button className="absolute left-5 top-4 z-10 p-2 text-sm text-sky-300" onClick={() => setShowLogin(false)}>← Back to dashboard</button>
          <LoginScreen operatorError={operatorError} />
        </div>
      )}
      {/* Left Sidebar Navigation */}
      <Sidebar
        activeSection={activeSection}
        onSelectSection={setActiveSection}
        voiceState={voiceState}
        onToggleVoice={handleToggleVoice}
        focusMode={focusMode}
        onToggleFocusMode={() => {
          setFocusMode((prev) => {
            const next = !prev;
            pushLog(
              'INFO',
              'MIKI',
              next ? 'Quiet wake enabled for deep work.' : 'Standard voice alerts restored.'
            );
            return next;
          });
        }}
        openTaskCount={openTaskCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={closeMobileMenu}
        isMutedByVoice={isMutedByVoice}
        providers={providers}
        onSelectPrimaryProvider={handleSelectPrimaryProvider}
        onRunQuickCommand={(cmd) => {
          requireCommandPin(cmd.label, () => {
            handleRunCommand(cmd);
          });
        }}
        lastQuickCommandId={lastCommandId}
        localPcOnline={localPcOnline}
      />

      {/* Right Main Area */}
      <div className="flex-1 flex flex-col min-w-0 lg:min-h-0 lg:overflow-hidden">
        <TopHeader
          activeSectionLabel={activeSectionLabel}
          systemHealth={systemHealth}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          searchResults={searchResults}
          onSelectSearchResult={(sec) => {
            setActiveSection(sec);
            setSearchQuery('');
          }}
          logs={logs}
          onMarkAllNotificationsRead={() =>
            setLogs((prev) => prev.map((entry) => ({ ...entry, read: true })))
          }
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          userEmail={session?.user?.email ?? 'Local Mode'}
          operatorProfile={operatorProfile}
          onOpenProfile={() => setProfileModalOpen(true)}
          onOpenDownloads={() => setDownloadsModalOpen(true)}
          downloadCount={generatedFiles.length}
          onOpenAuditTrail={() => setAuditModalOpen(true)}
          auditCount={auditLogs.length}
          onOpenUpdates={() => setUpdateModalOpen(true)}
          hasAvailableUpdate={Boolean(updateEvaluation?.hasUpdate)}
          mandatoryUpdate={Boolean(updateEvaluation?.isMandatory)}
          commandPinUnlocked={commandPinUnlocked}
          onClickCommandPin={() => {
            if (commandPinUnlocked) {
              setCommandPinUnlocked(false);
              stopVoiceSession();
              pushLog('INFO', 'Security', 'Command PIN locked.');
            } else {
              setCommandPinActionLabel(undefined);
              setCommandPinModalMode(hasStoredCommandPin() ? 'unlock' : 'setup');
              setCommandPinModalOpen(true);
            }
          }}
          onLogin={isSupabaseConfigured && !session && !authLoading ? () => setShowLogin(true) : undefined}
          onLogout={
            session
              ? () => {
                  void handleLogout();
                }
              : undefined
          }
        />

        <DesignBar design={design} select={setDesign} detailed={detailed}
          toggle={activeSection==='command-center'?()=>setDetailed(v=>!v):undefined}/>
        <main
          className={`flex-1 min-h-0 px-4 py-4 lg:px-5 lg:py-3 pb-24 lg:pb-3 max-w-[2000px] w-full mx-auto ${
            activeSection === 'command-center' && detailed
              ? 'lg:flex lg:flex-col lg:overflow-hidden'
              : 'lg:overflow-y-auto'
          }`}
        >
          {activeSection==='command-center' && !detailed &&
            <WorkspaceHome design={design} telemetry={telemetry} online={localPcOnline} logs={logs}
              remoteStatus={bridgeHandleRef.current ? 'Connected via PC bridge' : remoteStatus}
              voice={voiceState} toggleMic={handleToggleVoice} send={handleSendMessage} navigate={setActiveSection}
              tasks={openTaskCount} recent={activeTaskLabels[0]} job={activeVideoJob?.stage}/>}
          {activeSection === 'command-center' && detailed ? (
            <>
              {/* Mobile Command Center Layout */}
              <MobileCommandCenter
                telemetry={telemetry}
                voiceState={voiceState}
                onToggleVoice={handleToggleVoice}
                logs={logs}
                meetingsCount={todayMeetings}
                emailsCount={unreadEmails}
                tasksCount={openTaskCount}
                remindersCount={remindersCount}
                activeAgentsCount={activeAgentsCount}
                activeSection={activeSection}
                onNavigate={setActiveSection}
              />

              {/* Desktop Command Center — Switchable Cinema | Bento | Mission Layouts */}
              <CommandCenterView
                layout={commandCenterLayout}
                onSelectLayout={handleSelectCommandCenterLayout}
                totalMemories={totalMemories}
                memoryGrowth={memoryGrowth}
                sessionTurns={sessionTurns}
                openTaskCount={openTaskCount}
                agents={agents}
                activeAgentsCount={activeAgentsCount}
                connectedLlmsCount={connectedLlmsCount}
                voiceState={voiceState}
                systemHealth={systemHealth}
                localPcOnline={localPcOnline}
                telemetry={telemetry}
                primaryModel={primaryProvider?.name}
                isMutedByVoice={isMutedByVoice}
                activeVideoJob={activeVideoJob}
                activeTaskLabels={activeTaskLabels}
                latestPreviewItem={latestPreviewItem}
                previewHistory={previewHistory}
                generatedFiles={generatedFiles}
                logs={logs}
                missions={missions}
                activePc={activePc}
                pcMode={pcMode}
                bridgeUrls={bridgeUrls}
                bridgeVersion={bridgeVersion}
                onNavigate={setActiveSection}
                onToggleVoice={handleToggleVoice}
                onStopSpeaking={handleStopSpeaking}
                onSendMessage={handleSendMessage}
                onSelectHistoryItem={setLatestPreviewItem}
                onQuickFetchNews={() => {
                  void handleQuickLiveFeed('news', 'all');
                }}
                onQuickFetchSocial={() => {
                  void handleQuickLiveFeed('social', 'social');
                }}
                onQuickFetchCategory={(cat) => {
                  void handleQuickLiveFeed(cat === 'social' ? 'social' : 'news', cat);
                }}
                onRefreshCurrent={() => {
                  const cat = latestPreviewItem?.category ?? 'all';
                  void handleQuickLiveFeed(cat === 'social' ? 'social' : 'news', cat, true);
                }}
                onClearPreview={handleClearPreview}
                onSavePreviewToFiles={handleSavePreviewToFiles}
                onOpenDownloads={() => setDownloadsModalOpen(true)}
                onDownloadFile={(file) => triggerArtifactDownload(file)}
                onToggleAgent={handleToggleAgent}
                onToggleMission={handleToggleMission}
                onRetryBridge={handleRetryBridge}
                onSelectPc={handleSelectPc}
                onSelectPcMode={handleSelectPcMode}
                onSaveBridgeUrls={handleSaveBridgeUrls}
                onResetBridgeUrls={handleResetBridgeUrls}
                onSyncRemoteUrls={() => {
                  void refreshRemotePcUrls(true);
                }}
              />
            </>
          ) : null}

          {activeSection === 'ai-core' ? (
            <AiCoreView
              voiceState={voiceState}
              onToggleVoice={handleToggleVoice}
              onStopSpeaking={handleStopSpeaking}
              providers={providers}
              onSelectPrimary={handleSelectPrimaryProvider}
              focusMode={focusMode}
              onToggleFocusMode={() => setFocusMode((v) => !v)}
              localPcOnline={localPcOnline}
              activePc={activePc}
              activeBridgeUrl={activeBridgeUrl}
              voiceGender={voiceGender}
              onSelectVoiceGender={handleSelectVoiceGender}
              isMutedByVoice={isMutedByVoice}
              onProbeProviders={() => {
                void handleProbeProviders();
              }}
              isProbingProviders={isProbingProviders}
              probeResults={probeResults}
              usageEntries={modelUsage}
              multiAiRouting={multiAiRouting}
              onUpdateMultiAiRoute={handleUpdateMultiAiRoute}
            />
          ) : null}

          {automationOpened && <div hidden={activeSection !== 'ai-core'}>
            <Suspense fallback={<p className="text-sm text-slate-400">Loading Automation Center?</p>}>
              <McpAutomationCenter key={session?.user.id ?? 'offline'} visible={activeSection === 'ai-core'} />
            </Suspense>
          </div>}

          {activeSection === 'agents' ? (
            <AgentsView
              agents={agents}
              onToggleAgent={handleToggleAgent}
              onDispatchAgent={handleDispatchAgent}
            />
          ) : null}

          {activeSection === 'tasks' ? (
            <TasksView
              tasks={tasks}
              onToggleTask={(id) => {
                const target = tasks.find((t) => t.id === id);
                setTasks((prev) =>
                  prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t))
                );
                const uid = userIdRef.current;
                if (uid && target && syncStateRef.current === 'synced') {
                  void updateTaskCompletedDb(uid, id, !target.completed);
                }
              }}
              onAddTask={(task) => {
                const localTask: TaskItem = { ...task, id: `task-${Date.now()}`, completed: false };
                setTasks((prev) => [localTask, ...prev]);
                pushLog('INFO', 'Task Agent', `Added task: "${task.title}".`);
                const uid = userIdRef.current;
                if (uid && syncStateRef.current === 'synced') {
                  void insertTaskDb(uid, task).then((saved) => {
                    if (saved) {
                      setTasks((prev) => prev.map((t) => (t.id === localTask.id ? saved : t)));
                    }
                  });
                }
              }}
              onDeleteTask={(id) => {
                setTasks((prev) => prev.filter((t) => t.id !== id));
                const uid = userIdRef.current;
                if (uid && syncStateRef.current === 'synced') {
                  void deleteTaskDb(uid, id);
                }
              }}
            />
          ) : null}

          {activeSection === 'calendar' ? (
            <CalendarView
              events={calendarEvents}
              onAddEvent={(ev) => {
                const localEv: CalendarEvent = { ...ev, id: `ev-${Date.now()}` };
                setCalendarEvents((prev) => [...prev, localEv]);
                pushLog('INFO', 'Calendar', `Scheduled "${ev.title}" (${ev.day} ${ev.time}).`);
                const uid = userIdRef.current;
                if (uid && syncStateRef.current === 'synced') {
                  void insertCalendarEventDb(uid, ev).then((saved) => {
                    if (saved) {
                      setCalendarEvents((prev) =>
                        prev.map((item) => (item.id === localEv.id ? saved : item))
                      );
                    }
                  });
                }
              }}
              onSaveEmailDraft={(filename, content, recipient) => {
                saveCustomArtifact({
                  title: filename.replace(/\.eml$/, ''),
                  contentText: content,
                  fileExt: 'eml',
                  sourceAgent: 'mail-draft',
                  summary: `Unsent email draft to ${recipient}`,
                });
                appendAuditLog(
                  buildAuditLogEntry({
                    actor: 'mail-draft',
                    actionType: 'export_email_draft',
                    riskLevel: 'low',
                    approvalStatus: 'auto',
                    target: recipient,
                    outcome: 'ok',
                  })
                );
              }}
            />
          ) : null}

          {activeSection === 'memory' ? (
            <MemoryView
              memories={memories}
              totalMemories={totalMemories}
              sessionTurns={sessionTurns}
              openTasks={openTaskCount}
              growth={memoryGrowth}
              onAddMemory={(mem) => {
                const localMem: MemoryEntry = {
                  ...mem,
                  id: `mem-${Date.now()}`,
                  updatedAt: 'Just now',
                  relevance: 95,
                };
                setMemories((prev) => [localMem, ...prev]);
                pushLog('OK', 'Memory Agent', `Stored new memory: "${mem.title}".`);
                const uid = userIdRef.current;
                if (uid && syncStateRef.current === 'synced') {
                  void insertMemoryDb(uid, mem).then((saved) => {
                    if (saved) {
                      setMemories((prev) => prev.map((m) => (m.id === localMem.id ? saved : m)));
                    }
                  });
                }
              }}
              onDeleteMemory={(id) => {
                setMemories((prev) => prev.filter((m) => m.id !== id));
                const uid = userIdRef.current;
                if (uid && syncStateRef.current === 'synced') {
                  void deleteMemoryDb(uid, id);
                }
              }}
            />
          ) : null}

          {activeSection === 'conversations' ? (
            <ConversationsView
              messages={messages}
              onSendMessage={handleSendMessage}
              primaryModel={primaryProvider.name}
            />
          ) : null}

          {activeSection === 'knowledge-base' ? (
            <KnowledgeBaseView
              docs={docs}
              syncState={syncState}
              onAddDoc={handleAddKnowledgeDoc}
              onDeleteDoc={handleDeleteKnowledgeDoc}
              onReindexDoc={(id) => {
                setDocs((prev) =>
                  prev.map((d) =>
                    d.id === id ? { ...d, lastIndexed: 'Just now' } : d
                  )
                );
                const doc = docs.find((d) => d.id === id);
                if (doc) pushLog('OK', 'Knowledge Vault', `Refreshed "${doc.title}".`);
              }}
            />
          ) : null}

          {activeSection === 'tools-skills' ? (
            <ToolsSkillsView
              tools={tools}
              onToggleTool={(id) => {
                setTools((prev) =>
                  prev.map((t) => (t.id === id ? { ...t, enabled: !t.enabled } : t))
                );
              }}
              devToolOutput={devToolOutput}
              onRunDevTool={(command, risk) => {
                requireCommandPin('Developer command', () => {
                  void runPcCommand({ agent: 'system', action: 'run_command', prompt: command }, 15000).then(res => {
                    setDevToolOutput(res.output);
                    appendAuditLog(buildAuditLogEntry({
                      actor: 'dev-tools', actionType: 'run_command', riskLevel: risk, target: command,
                      approvalStatus: res.ok ? 'approved' : 'denied', outcome: res.ok ? 'ok' : 'error',
                    }));
                  });
                });
              }}
              scheduledJobs={scheduledJobs}
              onToggleScheduledJob={(id) => {
                setScheduledJobs((prev) =>
                  prev.map((j) =>
                    j.id === id
                      ? { ...j, enabled: !j.enabled, nextRunAtMs: Date.now() + j.intervalMinutes * 60_000 }
                      : j
                  )
                );
              }}
              onDownloadSchedulerScript={() => {
                saveCustomArtifact({
                  title: 'miki-scheduler',
                  contentText: buildApSchedulerPythonScript(scheduledJobs),
                  fileExt: 'py',
                  sourceAgent: 'scheduler',
                  summary: '24/7 Python APScheduler starter script',
                });
              }}
              onDownloadCompanionSpec={() => {
                saveCustomArtifact({
                  title: 'miki-companion-api-v3',
                  contentText: buildAndroidCompanionApiSpec(),
                  fileExt: 'json',
                  sourceAgent: 'companion',
                  summary: 'Android Companion Bridge API v3 contract (OpenAPI 3.1)',
                });
              }}
              onDownloadWakeWordConfig={() => {
                saveCustomArtifact({
                  title: 'miki-wake-word-config',
                  contentText: buildWakeWordConfigTemplate(),
                  fileExt: 'json',
                  sourceAgent: 'voice',
                  summary: 'Offline openWakeWord / Vosk starter config',
                });
              }}
            />
          ) : null}

          {activeSection === 'workflows' ? (
            <WorkflowsView
              workflows={workflows}
              workflowStepLogs={workflowStepLogs}
              onToggleWorkflow={(id) => {
                setWorkflows((prev) =>
                  prev.map((w) => (w.id === id ? { ...w, active: !w.active } : w))
                );
              }}
              onRunWorkflow={async (wf, connector) => {
                if (connector) {
                  const desktop = window.mikiDesktop;
                  const status = await desktop?.listMcp?.().catch(() => undefined);
                  const available = status?.servers.some((server) => server.id === connector.serverId &&
                    server.status === 'connected' && server.tools.some((tool) => tool.name === connector.tool));
                  if (available && desktop?.callMcp) {
                    const started = Date.now();
                    const result = await desktop.callMcp(connector.serverId, connector.tool, {
                      workflowId: wf.id, name: wf.name, steps: wf.steps,
                    }).catch(() => ({ ok: false, output: 'Remote workflow execution failed.' }));
                    setWorkflowStepLogs((current) => ({ ...current, [wf.id]: [{
                      step: connector.serverId + ' / ' + connector.tool, status: result.ok ? 'done' : 'failed',
                      output: result.output.slice(0, 2000), durationMs: Date.now() - started,
                    }] }));
                    if (result.ok) setWorkflows((current) => current.map((workflow) => workflow.id === wf.id
                      ? { ...workflow, lastRun: 'Just now', runsToday: workflow.runsToday + 1 } : workflow));
                    pushLog(result.ok ? 'OK' : 'WARN', 'Workflows', wf.name + (result.ok ? ' completed remotely.' : ' remote run failed.'));
                    return;
                  }
                  pushLog('INFO', 'Workflows', connector.serverId + ' is on standby. Starting the built-in workflow.');
                }
                void runWorkflowPipeline(
                  wf,
                  {
                    fetchTrendsBrief: async () => {
                      const res = await fetchLiveNewsAndTrends('top news today', 'news');
                      return `${res.items.length} live headlines loaded (${res.providerUsed}).`;
                    },
                    summarizeVault: async () =>
                      `${docsRef.current.length} Knowledge Vault entries ready.`,
                    summarizeTasks: async () =>
                      `${tasks.filter((t) => !t.completed).length} open / ${tasks.length} total tasks.`,
                    checkBridgeHealth: async () => ({
                      online: localPcOnlineRef.current,
                      detail: localPcOnlineRef.current
                        ? `${PC_DEVICE_LABELS[activePc]} live`
                        : 'Not connected',
                    }),
                    exportSummaryArtifact: async (title, content) => {
                      const file = saveCustomArtifact({
                        title: `${title}-report`,
                        contentText: content,
                        fileExt: 'md',
                        sourceAgent: 'workflow',
                        summary: `Workflow report for ${title}`,
                      });
                      return `Saved ${file.filename}`;
                    },
                    requestStepApproval: (step) =>
                      requestOperatorApproval({
                        actor: `workflow:${wf.id}`,
                        actionType: 'workflow_sensitive_step',
                        target: step,
                        summary: `Workflow "${wf.name}" requests approval for: ${step}`,
                      }),
                  },
                  (progress) => {
                    setWorkflowStepLogs((prev) => ({ ...prev, [wf.id]: progress }));
                  }
                ).then((report) => {
                  setWorkflows((prev) =>
                    prev.map((w) =>
                      w.id === wf.id
                        ? { ...w, lastRun: 'Just now', runsToday: w.runsToday + 1 }
                        : w
                    )
                  );
                  appendAuditLog(
                    buildAuditLogEntry({
                      actor: 'workflows',
                      actionType: 'run_workflow',
                      riskLevel: 'low',
                      approvalStatus: 'auto',
                      target: wf.name,
                      outcome: report.ok ? 'ok' : 'warn',
                    })
                  );
                  pushLog(
                    report.ok ? 'OK' : 'WARN',
                    'Workflows',
                    `${wf.name}: ${report.ok ? 'completed' : 'finished with blocked/failed step'} (${report.totalDurationMs}ms).`
                  );
                });
              }}
            />
          ) : null}
          {activeSection === 'video-studio' ? (
            <VideoStudioView
              spec={videoSpec}
              onChangeSpec={handleChangeVideoSpec}
              engineStatus={videoEngineStatus}
              pcDestination={runtimePlatform==='desktop-electron' ? undefined : {
                enabled:usePcForVideo,label:PC_DEVICE_LABELS[activePc],onChange:setUsePcForVideo,
              }}
              question={videoQuestion}
              onGenerate={(topic) => requireCommandPin('Generate Video', () => {
                if (videoBriefRef.current) handleApplyVideoCommand(topic,true);
                else {
                  const current = videoSpecRef.current;
                  const changes = topic ? readVideoBrief(topic).brief : {};
                  if (topic && !changes.topic) changes.topic = topic;
                  const result=startVideo({...current,...changes});
                  setVideoQuestion(usePcForVideo || !result.ok ? result.summary : '');
                }
              })}
              onChooseFolder={() => requireCommandPin('Choose output folder', () => {
                void window.mikiDesktop?.video?.pickOutputFolder().then(status => {
                  if (status) setVideoEngineStatus(status);
                }).catch(err => pushVideoActivity('render', String(err)));
              })}
              activeJob={activeVideoJob}
              activityLog={videoActivityLog}
              lastCodeUpdatedAt={lastVideoCodeUpdatedAt}
              onStartRender={(mode) => {
                requireCommandPin('Video Render', () => {
                  void handleStartVideoRender(mode);
                });
              }}
              onCancelRender={() => {
                void handleCancelVideoRender();
              }}
              onPickSourceVideo={() => {
                requireCommandPin('Pick Local Video', () => {
                  void handlePickSourceVideo();
                });
              }}
              onRevealOutput={(outputPath) => {
                void handleRevealVideoOutput(outputPath);
              }}
              onApplyCommand={(commandText) => {
                requireCommandPin('Video Edit Command', () => {
                  handleApplyVideoCommand(commandText, !parseVideoCommandIntent(commandText).matched);
                });
              }}
              onOpenAvatarFullscreen={avatar.open}
              onLogActivity={(kind, text) => pushVideoActivity(kind, text)}
            />
          ) : null}
        </main>

        {/* Ready-to-install automatic update banner (never interrupts active work) */}
        {updateStatus === 'ready-to-install' && updateEvaluation?.targetVersion ? (
          <div className="mx-3 lg:mx-4 mb-1.5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/12 px-3.5 py-2 text-xs text-emerald-100 backdrop-blur-md">
            <span>
              বস, নতুন আপডেট <strong>v{updateEvaluation.targetVersion}</strong> অটো-ডাউনলোড হয়ে প্রস্তুত। কাজ শেষ হলে রিস্টার্ট করে ইনস্টল করুন।
            </span>
            <button
              type="button"
              onClick={() => {
                void handleInstallUpdate();
              }}
              className="rounded-lg border border-emerald-300/60 bg-emerald-400/20 px-3 py-1 font-semibold text-emerald-50 hover:bg-emerald-400/30 transition-colors"
            >
              এখনই ইনস্টল ও রিস্টার্ট
            </button>
          </div>
        ) : null}

        {/* Global Live Video Render Progress Bar (visible on every page) */}
        {activeVideoJob &&
        activeVideoJob.status !== 'idle' &&
        activeVideoJob.id !== dismissedGlobalJobId &&
        (activeVideoJob.status === 'preparing' ||
          activeVideoJob.status === 'rendering' ||
          activeVideoJob.status === 'completed' ||
          activeVideoJob.status === 'error') ? (
          <div className="mx-3 lg:mx-4 mb-1.5 rounded-xl border border-sky-400/35 bg-[#081326]/95 px-3.5 py-2 text-xs text-slate-100 backdrop-blur-md shadow-[0_10px_28px_-12px_rgba(2,6,23,0.9)]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 min-w-0 truncate">
                {(activeVideoJob.status === 'preparing' || activeVideoJob.status === 'rendering') ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-300 shrink-0" />
                ) : null}
                <span className="truncate font-medium">
                  {activeVideoJob.status === 'completed'
                    ? `ভিডিও তৈরি সম্পন্ন: ${activeVideoJob.filename || `${activeVideoJob.resolution.toUpperCase()} ${activeVideoJob.aspect}`}`
                    : activeVideoJob.stage}
                </span>
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono text-[11px] tabular-nums text-sky-300">
                  {Math.round(activeVideoJob.progress)}%
                </span>
                {(activeVideoJob.status === 'preparing' || activeVideoJob.status === 'rendering') ? (
                  <button
                    type="button"
                    onClick={() => {
                      void handleCancelVideoRender();
                    }}
                    className="rounded-md border border-rose-400/40 bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-medium text-rose-100 hover:bg-rose-500/25"
                  >
                    বাতিল
                  </button>
                ) : (
                  <>
                    {activeVideoJob.status === 'completed' &&
                    activeVideoJob.outputPath &&
                    runtimePlatform === 'desktop-electron' ? (
                      <button
                        type="button"
                        onClick={() => {
                          void handleRevealVideoOutput(activeVideoJob.outputPath!);
                        }}
                        className="rounded-md border border-emerald-400/45 bg-emerald-500/18 px-2 py-0.5 text-[10.5px] font-medium text-emerald-100 hover:bg-emerald-500/28"
                      >
                        Downloads খুলুন
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => setDismissedGlobalJobId(activeVideoJob.id)}
                      className="rounded-md border border-slate-500/40 bg-slate-700/30 px-2 py-0.5 text-[10.5px] text-slate-200 hover:bg-slate-600/40"
                    >
                      বন্ধ
                    </button>
                  </>
                )}
              </div>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
              <div
                className={`h-full transition-[width] duration-200 ${
                  activeVideoJob.status === 'error'
                    ? 'bg-rose-500'
                    : activeVideoJob.status === 'completed'
                      ? 'bg-emerald-400'
                      : 'bg-sky-400'
                }`}
                style={{ width: `${Math.min(100, Math.max(0, activeVideoJob.progress))}%` }}
              />
            </div>
          </div>
        ) : null}

        {/* Global Live Update Download Progress Bar (visible on every page) */}
        {(updateStatus === 'downloading' || updateStatus === 'verifying') ? (
          <div className="mx-3 lg:mx-4 mb-1.5 rounded-xl border border-cyan-400/35 bg-[#071525]/95 px-3.5 py-2 text-xs text-cyan-100 backdrop-blur-md">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 truncate">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-cyan-300 shrink-0" />
                <span className="truncate">
                  {updateStatus === 'verifying'
                    ? `আপডেট যাচাই হচ্ছে${updateEvaluation?.targetVersion ? ` v${updateEvaluation.targetVersion}` : ''}...`
                    : `আপডেট ডাউনলোড হচ্ছে${updateEvaluation?.targetVersion ? ` v${updateEvaluation.targetVersion}` : ''}`}
                  {updateProgress && updateProgress.totalBytes > 0
                    ? ` (${(updateProgress.transferredBytes / (1024 * 1024)).toFixed(1)}/${(updateProgress.totalBytes / (1024 * 1024)).toFixed(1)} MB)`
                    : ''}
                </span>
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono text-[11px] tabular-nums text-cyan-300">
                  {Math.round(updateProgress?.percent ?? 0)}%
                </span>
                {updateStatus === 'downloading' ? (
                  <button
                    type="button"
                    onClick={() => {
                      void handleCancelUpdateDownload();
                    }}
                    className="rounded-md border border-rose-400/40 bg-rose-500/15 px-2 py-0.5 text-[10.5px] font-medium text-rose-100 hover:bg-rose-500/25"
                  >
                    বাতিল
                  </button>
                ) : null}
              </div>
            </div>
            <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
              <div
                className="h-full bg-cyan-400 transition-[width] duration-200"
                style={{ width: `${Math.min(100, Math.max(0, updateProgress?.percent ?? 0))}%` }}
              />
            </div>
          </div>
        ) : null}

        {/* Subtle Non-Intrusive Active Background Task Strip */}
        {activeTaskLabels.length > 0 ? (
          <div className="mx-3 lg:mx-4 mb-1.5 flex items-center justify-between gap-2 rounded-xl border border-violet-400/25 bg-[#0A1324]/92 px-3 py-1.5 text-[11px] text-violet-100 backdrop-blur-md">
            <span className="inline-flex items-center gap-2 truncate">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-300 shrink-0" />
              <span className="truncate">
                {activeTaskLabels.length === 1
                  ? `চলছে: ${activeTaskLabels[0]} — চাইলে অন্য কাজও বলতে পারেন`
                  : `একসাথে ${activeTaskLabels.length}টি কাজ চলছে: ${activeTaskLabels[0]}`}
              </span>
            </span>
          </div>
        ) : null}

        {/* Non-blocking concurrent task completion toasts */}
        {completionToasts.length > 0 ? (
          <div className="fixed bottom-20 right-4 z-[90] flex flex-col gap-2 max-w-[340px]">
            {completionToasts.map((toast) => (
              <div
                key={toast.id}
                className="rounded-xl border border-emerald-400/40 bg-[#0A1324]/95 px-3.5 py-2.5 shadow-[0_12px_32px_-12px_rgba(2,6,23,0.9)] backdrop-blur-md"
              >
                <div className="text-xs font-semibold text-emerald-200">{toast.title}</div>
                <div className="mt-0.5 text-[11px] text-slate-300 leading-snug">{toast.detail}</div>
              </div>
            ))}
          </div>
        ) : null}

        {avatar.visible ? (
          <AvatarStage
            select={setDesign}
            transcript={lastTranscript}
            protectedDialogOpen={commandPinModalOpen || (showLogin && !session) || voiceLockModalOpen}
            voiceState={voiceState}
            primaryModel={primaryProvider?.name}
            onActivateVoice={handleToggleVoice}
            onStopSpeaking={handleStopSpeaking}
            isMutedByVoice={isMutedByVoice}
            voiceGender={voiceGender}
            onSelectVoiceGender={handleSelectVoiceGender}
            agents={agents}
            activeVideoJob={activeVideoJob}
            activeTaskLabels={activeTaskLabels}
            onExitFullscreen={avatar.close}
            onOpenVideoStudio={() => {
              avatar.close();
              setActiveSection('video-studio');
            }}
          />
        ) : null}

        <CommandPinModal
          open={commandPinModalOpen}
          mode={commandPinModalMode}
          actionLabel={commandPinActionLabel}
          onClose={() => {
            setCommandPinModalOpen(false);
            pendingPinCallbackRef.current = null;
          }}
          onSubmitSetup={async (pin) => {
            const res = await createOrUpdateCommandPin(pin);
            if (!res.ok) return { ok: false, error: res.error };
            setPinLockEnabled(true);
            commandPinUnlockedRef.current = true;
            setCommandPinUnlocked(true);
            setCommandPinModalOpen(false);
            pushLog('OK', 'Security', 'Command PIN set & enabled.');
            const cb = pendingPinCallbackRef.current;
            pendingPinCallbackRef.current = null;
            cb?.();
            return { ok: true };
          }}
          onSubmitUnlock={async (pin) => {
            const ok = await verifyStoredCommandPin(pin);
            if (!ok) return false;
            commandPinUnlockedRef.current = true;
            setCommandPinUnlocked(true);
            setCommandPinModalOpen(false);
            pushLog('OK', 'Security', 'Command PIN verified.');
            const cb = pendingPinCallbackRef.current;
            pendingPinCallbackRef.current = null;
            cb?.();
            return true;
          }}
          onSubmitChange={async (currentPin, nextPin) => {
            const ok = await verifyStoredCommandPin(currentPin);
            if (!ok) return { ok: false, error: 'বর্তমান PIN সঠিক নয়।' };
            const res = await createOrUpdateCommandPin(nextPin);
            if (!res.ok) return { ok: false, error: res.error };
            setCommandPinModalOpen(false);
            pushLog('OK', 'Security', 'Command PIN updated.');
            return { ok: true };
          }}
        />

        {/* Dedicated Bottom Voice Dock Row (no card overlap) */}
        <FloatingVoiceBar
          voiceState={voiceState}
          lastTranscript={lastTranscript}
          onToggleVoice={handleToggleVoice}
          onStopSpeaking={handleStopSpeaking}
          voiceGender={voiceGender}
          onSelectVoiceGender={handleSelectVoiceGender}
          isMutedByVoice={isMutedByVoice}
          voiceLockStatus={
            voiceLock.guestMode
              ? 'guest'
              : voiceLock.enabled && voiceLock.profile
                ? 'locked'
                : 'off'
          }
          onOpenVoiceLock={() => setVoiceLockModalOpen(true)}
        />
      </div>

      <VoiceLockModal
        open={voiceLockModalOpen}
        onClose={() => setVoiceLockModalOpen(false)}
        state={voiceLock}
        onUpdateState={setVoiceLock}
        pcOnline={localPcOnline}
        neuralStatus={neuralVoiceStatus}
        onCheckNeuralStatus={handleCheckNeuralStatus}
        onEnrollNeuralPc={async (audioPcm16Base64) => {
          const desktopVoiceLock = window.mikiDesktop?.engines?.localVoiceLock;
          if (desktopVoiceLock) {
            const res = await desktopVoiceLock({
              action: 'enroll',
              audioBase64: audioPcm16Base64,
              sampleRate: 16000,
            });
            setNeuralVoiceStatus(res);
            return res;
          }
          const bridge = bridgeHandleRef.current;
          if (!bridge) {
            throw new Error('PC bridge offline');
          }
          const res = await bridge.sendVoiceCommand('enroll', audioPcm16Base64, 20000);
          setNeuralVoiceStatus(res);
          return res;
        }}
        onClearNeuralPc={async () => {
          const desktopVoiceLock = window.mikiDesktop?.engines?.localVoiceLock;
          if (desktopVoiceLock) {
            try {
              const res = await desktopVoiceLock({ action: 'clear' });
              setNeuralVoiceStatus(res);
            } catch {
              // Ignore clear errors if local server offline
            }
            return;
          }
          const bridge = bridgeHandleRef.current;
          if (!bridge || !localPcOnlineRef.current) return;
          try {
            const res = await bridge.sendVoiceCommand('clear', undefined, 5000);
            setNeuralVoiceStatus(res);
          } catch {
            // Ignore clear errors if bridge offline
          }
        }}
      />

      <FileDownloadsCard
        open={downloadsModalOpen}
        files={generatedFiles}
        syncState={syncState}
        onClose={() => setDownloadsModalOpen(false)}
        onDeleteFile={handleDeleteGeneratedFile}
      />

      <OperatorProfileModal
        open={profileModalOpen}
        profile={operatorProfile}
        defaultAvatarUrl="./src/assets/images/operator_avatar_1797756335976.jpg"
        userEmail={session?.user?.email ?? 'Local Mode'}
        syncState={syncState}
        pinLockEnabled={pinLockEnabled}
        onTogglePinLock={(enabled) => {
          if (!enabled && pinLockEnabledRef.current && hasStoredCommandPin() && !commandPinUnlockedRef.current) {
            setProfileModalOpen(false);
            setCommandPinActionLabel('Disable PIN lock');
            setCommandPinModalMode('unlock');
            pendingPinCallbackRef.current = () => setPinLockEnabled(false);
            setCommandPinModalOpen(true);
            return;
          }
          setPinLockEnabled(enabled);
          if (!enabled) {
            setCommandPinModalOpen(false);
            pendingPinCallbackRef.current = null;
          }
          pushLog('INFO', 'Security', enabled ? 'Command PIN Lock enabled.' : 'Command PIN Lock disabled.');
        }}
        onClose={() => setProfileModalOpen(false)}
        onSave={handleSaveOperatorProfile}
      />

      <ApprovalGateModal
        request={pendingApproval}
        onApprove={(id) => finalizeApprovalDecision(id, 'approved')}
        onDeny={(id) => finalizeApprovalDecision(id, 'denied')}
        onExpire={(id) => finalizeApprovalDecision(id, 'expired')}
        autoApproveSafe={autoApproveSafe}
        onToggleAutoApproveSafe={setAutoApproveSafe}
      />

      <AuditTrailModal
        open={auditModalOpen}
        entries={auditLogs}
        syncState={syncState}
        onClose={() => setAuditModalOpen(false)}
        autoApproveSafe={autoApproveSafe}
        onToggleAutoApproveSafe={setAutoApproveSafe}
        platformLabel={getPlatformLabel(runtimePlatform)}
        onExportCsv={() => {
          saveCustomArtifact({
            title: 'miki-audit-trail',
            contentText: buildAuditLogsCsv(auditLogs),
            fileExt: 'csv',
            sourceAgent: 'security',
            summary: `${auditLogs.length} audit log records`,
          });
        }}
        onClearLocal={() => {
          setAuditLogs([]);
          saveLocalAuditLogs([]);
        }}
      />

      <UpdateCenterModal
        open={updateModalOpen}
        onClose={() => setUpdateModalOpen(false)}
        platform={runtimePlatform}
        status={updateStatus}
        currentVersion={installedVersion}
        currentVersionCode={installedVersionCode}
        evaluation={updateEvaluation}
        progress={updateProgress}
        errorMessage={updateError}
        statusMessage={updateMessage}
        lastCheckedAt={updateLastCheckedAt}
        prefs={updatePrefs}
        onUpdatePrefs={handleUpdatePrefs}
        onCheckNow={() => {
          void handleCheckForUpdates(true);
        }}
        onDownload={() => {
          void handleDownloadUpdate();
        }}
        onCancelDownload={() => {
          void handleCancelUpdateDownload();
        }}
        onInstallAndRestart={() => {
          void handleInstallUpdate();
        }}
        needsAndroidPermission={needsAndroidInstallPerm}
        onOpenAndroidPermissionSettings={() => {
          const plugin = getCapacitorAndroidUpdaterPlugin();
          if (plugin) void plugin.openInstallPermissionSettings();
        }}
        desktopReady={desktopUpdaterReady}
        desktopProvider={desktopUpdateProvider}
        isUpdateAdmin={isUpdateAdmin}
        adminReleases={adminReleases}
        adminLoading={adminReleasesLoading}
        onRefreshAdminReleases={() => {
          void handleRefreshAdminReleases();
        }}
        onPublishRelease={async (input) => publishReleaseRecord(input)}
        onToggleReleaseFlag={async (id, patch) => {
          await updateReleaseFlags(id, patch);
          await handleRefreshAdminReleases();
        }}
        onExportManifestJson={() => {
          const manifestToExport: ReleaseManifest = updateManifest ?? {
            schemaVersion: 1,
            appId: 'com.mavxon.miki',
            appVersion: installedVersion,
            minimumSupportedVersion: installedVersion,
            latestStableVersion: installedVersion,
            latestBetaVersion: null,
            mandatory: false,
            releaseNotes: 'Current active configuration snapshot.',
            publishedAt: new Date().toISOString(),
            channel: updatePrefs.channel,
            platforms: {},
          };
          saveCustomArtifact({
            title: 'miki-update-manifest',
            contentText: buildReleaseManifestJson(manifestToExport),
            fileExt: 'json',
            sourceAgent: 'system',
            summary: `Release manifest v${manifestToExport.appVersion} (${manifestToExport.channel})`,
          });
        }}
      />

      {/* Sticky Mobile Bottom Nav on secondary views too */}
      {activeSection !== 'command-center' || !detailed ? (
        <MobileBottomNav
          activeSection={activeSection}
          voiceState={voiceState}
          onNavigate={setActiveSection}
          onToggleVoice={handleToggleVoice}
          isListening={voiceState !== 'idle'}
        />
      ) : null}
    </div>
    </AvatarContext.Provider>
  );
}
