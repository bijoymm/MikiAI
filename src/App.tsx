import type { Session } from '@supabase/supabase-js';
import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActiveAgentsGrid } from './components/ActiveAgentsGrid';
import { AiCoreOverview } from './components/AiCoreOverview';
import { AiCoreVisualizer } from './components/AiCoreVisualizer';
import { FloatingVoiceBar } from './components/FloatingVoiceBar';
import { LiveIntelligenceFeed } from './components/LiveIntelligenceFeed';
import { LivePreviewPanel, type PreviewItem } from './components/LivePreviewPanel';
import { LoginScreen } from './components/LoginScreen';
import { MemoryInsights } from './components/MemoryInsights';
import { MissionTimeline } from './components/MissionTimeline';
import { MobileBottomNav, MobileCommandCenter } from './components/MobileCommandCenter';
import { Sidebar } from './components/Sidebar';
import { SystemMonitor } from './components/SystemMonitor';
import { TopHeader } from './components/TopHeader';
import { VoiceLockModal } from './components/VoiceLockModal';
import { AgentsView, AiCoreView } from './components/views/CoreAndAgentsViews';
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
  AGENT_DISPLAY_NAMES,
  detectDirectAppControlIntent,
  dispatchAgentCommand,
  type MikiAgentId,
  parseAgentToolCallArgs,
} from './services/agentDispatcher';
import {
  bytesToBase64,
  float32ToInt16Pcm,
  GeminiLiveAudioClient,
  loadVoiceGender,
  type MikiVoiceGender,
  saveVoiceGender,
  VOICE_NAME_BY_GENDER,
} from './services/geminiLiveAudio';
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
  CalendarEvent,
  ConversationMessage,
  IntelligenceLog,
  KnowledgeDoc,
  LlmProvider,
  MemoryEntry,
  MikiQuickCommand,
  MissionItem,
  NavSection,
  SystemTelemetry,
  TaskItem,
  ToolSkill,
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

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(isSupabaseConfigured);

  const [activeSection, setActiveSection] = useState<NavSection>('command-center');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Voice & focus state
  const [voiceState, setVoiceState] = useState<VoiceState>('idle');
  const [isMutedByVoice, setIsMutedByVoice] = useState(false);
  const [voiceGender, setVoiceGender] = useState<MikiVoiceGender>(() => loadVoiceGender());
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
  const [memoryBaseOffset, setMemoryBaseOffset] = useState(1423);
  const [messages, setMessages] = useState<ConversationMessage[]>(INITIAL_CONVERSATIONS);
  const [docs, setDocs] = useState<KnowledgeDoc[]>(INITIAL_DOCS);
  const [tools, setTools] = useState<ToolSkill[]>(INITIAL_TOOLS);
  const [workflows, setWorkflows] = useState<WorkflowPipeline[]>(INITIAL_WORKFLOWS);
  const [lastCommandId, setLastCommandId] = useState<string | null>(null);
  const [sessionTurns, setSessionTurns] = useState(28);
  const [pcMode, setPcMode] = useState<PcSelectionMode>(() => loadPcSelectionMode());
  const [activePc, setActivePc] = useState<PcDeviceId>(() => loadActivePcDevice());
  const [remotePcUrls, setRemotePcUrls] = useState<RemotePcRegistry>({});
  const [bridgeUrlOverrides, setBridgeUrlOverrides] = useState<Partial<PcBridgeUrls>>(() =>
    loadBridgeUrlOverrides()
  );
  const [localPcOnline, setLocalPcOnline] = useState(false);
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
  const neuralVerifyBufferRef = useRef<Float32Array[]>([]);
  const neuralVerifyInFlightRef = useRef(false);
  const lastVoiceBlockLogMsRef = useRef(0);
  const prevPcOnlineRef = useRef<boolean | null>(null);
  const bridgeHandleRef = useRef<BridgeAgentHandle | null>(null);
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

  useEffect(() => {
    voiceLockRef.current = voiceLock;
    saveVoiceLockState(voiceLock);
  }, [voiceLock]);

  useEffect(() => {
    neuralVoiceStatusRef.current = neuralVoiceStatus;
  }, [neuralVoiceStatus]);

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
    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (!active) return;
        setSession(data.session ?? null);
        setAuthLoading(false);
      })
      .catch(() => {
        if (!active) return;
        setSession(null);
        setAuthLoading(false);
      });

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (!active) return;
      setSession(nextSession ?? null);
      setAuthLoading(false);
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
    const fetched = await fetchRemotePcUrls();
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
    } else if (manual) {
      pushLog('INFO', 'MIKI', 'No auto-registered PC URLs found yet.');
    }
  }, [pushLog]);

  useEffect(() => {
    if (!session) return;
    void refreshRemotePcUrls(false);
    const id = window.setInterval(() => {
      void refreshRemotePcUrls(false);
    }, 60000);
    return () => window.clearInterval(id);
  }, [session, refreshRemotePcUrls]);

  const homeBridgeUrl = bridgeUrls.home;
  const officeBridgeUrl = bridgeUrls.office;

  // Subscribe to Home & Office PC bridges (in 'auto' mode, connects to whichever PC is live!)
  useEffect(() => {
    if (!session) return;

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

      const isAnyOnline = nextOnlineDevice !== null;
      setLocalPcOnline(isAnyOnline);
      if (nextOnlineDevice) {
        setActivePc(nextOnlineDevice);
        activePcRef.current = nextOnlineDevice;
        bridgeHandleRef.current = deviceHandles[nextOnlineDevice] ?? null;
      } else {
        bridgeHandleRef.current = null;
      }

      setProviders((list) =>
        list.map((p) => {
          if (p.id === 'ollama-14b') {
            return { ...p, status: isAnyOnline ? 'connected' : 'offline' };
          }
          if (p.id === 'gemma-4-26b') {
            return { ...p, status: 'connected' };
          }
          return p;
        })
      );

      if (prevPcOnlineRef.current !== isAnyOnline || currentConnectedDevice !== nextOnlineDevice) {
        prevPcOnlineRef.current = isAnyOnline;
        currentConnectedDevice = nextOnlineDevice;
        if (nextOnlineDevice) {
          pushLog(
            'OK',
            'MIKI',
            `${PC_DEVICE_LABELS[nextOnlineDevice]} Online (Live) — auto-connected.`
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
              if (currentConnectedDevice === dev || deviceOnline[dev]) {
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
  }, [session, pcMode, homeBridgeUrl, officeBridgeUrl, bridgeReconnectNonce, pushLog, refreshRemotePcUrls]);

  const clearVoiceTimers = useCallback(() => {
    voiceTimersRef.current.forEach((id) => window.clearTimeout(id));
    voiceTimersRef.current = [];
  }, []);

  const stopVoiceSession = useCallback(() => {
    voiceSessionIdRef.current += 1;
    clearVoiceTimers();
    activeVoiceTurnRef.current = null;
    if (liveClientRef.current) {
      liveClientRef.current.stop();
      liveClientRef.current = null;
    }
    setIsMutedByVoice(false);
    setVoiceState('idle');
    setLastTranscript('');
  }, [clearVoiceTimers]);

  // Cleanup active Gemini Live audio session on unmount
  useEffect(() => {
    return () => {
      voiceSessionIdRef.current += 1;
      voiceTimersRef.current.forEach((id) => window.clearTimeout(id));
      if (liveClientRef.current) {
        liveClientRef.current.stop();
        liveClientRef.current = null;
      }
    };
  }, []);

  const handleLogout = useCallback(async () => {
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
  const totalMemories = memoryBaseOffset + memories.length;
  const connectedLlmsCount = useMemo(
    () => providers.filter((p) => p.status === 'connected').length,
    [providers]
  );
  const systemHealth = useMemo(() => calculateSystemHealth(telemetry), [telemetry]);

  const memoryGrowth = useMemo(() => {
    const base = [...INITIAL_MEMORY_GROWTH];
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
      const voiceName = VOICE_NAME_BY_GENDER[gender];
      setLastTranscript(`Connecting to Gemini 4 Live (${voiceName})...`);
      pushLog('INFO', 'MIKI', 'Opening live voice session.');

      const client = new GeminiLiveAudioClient({
        voiceGender: gender,
        getInitialContext: () => {
          const todayIso = new Date().toISOString().slice(0, 10);
          const savedMemories = memoriesRef.current
            .slice(0, 15)
            .map((m) => `- ${m.title}: ${m.content}`)
            .join('\n');
          return [
            `[SYSTEM CONTEXT - DO NOT REPLY TO THIS NOTE]`,
            `Today's date is ${todayIso}. Address the user warmly as "বস" (Boss) in Bengali.`,
            `Always call run_agent when the user asks to:`,
            `- Save or recall any personal fact/memory (agent="memory", action="save" or "recall").`,
            `- Look up any person, news, newspaper, or current fact (agent="research" or "browser"). Never guess old facts from pre-2026 memory.`,
            `- Open/close browser or control PC apps/volume/lock (agent="browser" or "system").`,
            `- Clear Agent Live Preview or switch Male/Female voice (agent="app").`,
            savedMemories ? `Saved Operator Memories (always remember these):\n${savedMemories}` : '',
          ]
            .filter(Boolean)
            .join('\n');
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
            if (role === 'miki') {
              setLogs((prev) =>
                prev.map((l) =>
                  l.id === existing.logId ? { ...l, message: merged } : l
                )
              );
            }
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
          if (role === 'miki') {
            setLogs((prev) => [
              {
                id: logId,
                timestamp: stamp,
                severity: 'OK' as const,
                source: 'MIKI',
                message: chunk,
                read: false,
              },
              ...prev,
            ].slice(0, 30));
          }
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
          if (call.name !== 'run_agent') {
            return { ok: false, error: `Unknown tool: ${call.name}` };
          }
          const parsedArgs = parseAgentToolCallArgs(call.args);
          if (!parsedArgs) {
            return { ok: false, error: 'Invalid run_agent arguments.' };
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

          const result = await dispatchAgentCommand(parsedArgs, {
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
              return created;
            },
            callCloudFallback: (prompt, options) =>
              callCloudFallback(prompt, undefined, undefined, options),
            onAppControl: (action, prompt) => {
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
              ];
              const match = navMap.find((item) => item.keys.test(p));
              if (match) {
                setActiveSection(match.section);
                return { ok: true, summary: `Opened ${match.label}.` };
              }
              return {
                ok: false,
                summary: `Available sections: Command Center, AI Core, Agents, Tasks, Calendar, Memory, Conversations, Knowledge Base, Tools & Skills, Workflows. I can also toggle Focus Mode, switch Male/Female voice, or switch Home/Office PC.`,
              };
            },
            sendPcCommand: bridgeHandleRef.current
              ? (args, timeoutMs) =>
                  bridgeHandleRef.current!.sendAgentCommand(args, timeoutMs)
              : undefined,
            onAgentActivity: (agentId, detail) => {
              finishAgentWorking(agentId, detail);
              pushLog('OK', AGENT_DISPLAY_NAMES[agentId], detail);
            },
          });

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
            const match = scoreVoiceMatch(lock.profile, samples16k);
            if (match.active && match.score >= lock.threshold) {
              voiceVerifiedHoldUntilRef.current = nowMs + VOICE_LOCK_HOLD_MS;

              // Optional Layer 3: Async neural verification on connected PC bridge (Resemblyzer)
              const neural = neuralVoiceStatusRef.current;
              const bridge = bridgeHandleRef.current;
              if (
                localPcOnlineRef.current &&
                bridge &&
                neural?.neuralAvailable &&
                neural.hasProfile &&
                !neuralVerifyInFlightRef.current
              ) {
                neuralVerifyBufferRef.current.push(new Float32Array(samples16k));
                const totalSamples = neuralVerifyBufferRef.current.reduce(
                  (acc, buf) => acc + buf.length,
                  0
                );
                if (totalSamples >= 24000) {
                  // ~1.5s of 16kHz speech collected -> verify via Resemblyzer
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
                  void bridge
                    .sendVoiceCommand('verify', b64, 5000)
                    .then((res) => {
                      if (res.ok && res.matched === false) {
                        voiceVerifiedHoldUntilRef.current = 0;
                        pushLog(
                          'WARN',
                          'MIKI',
                          `Neural Voice Lock blocked unverified voice (${Math.round((res.score ?? 0) * 100)}%).`
                        );
                      }
                    })
                    .catch(() => {
                      // Keep browser lock active if PC neural check times out
                    })
                    .finally(() => {
                      neuralVerifyInFlightRef.current = false;
                    });
                }
              }
              return true;
            }

            if (nowMs <= voiceVerifiedHoldUntilRef.current) {
              return true;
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
          if (sessionId !== voiceSessionIdRef.current) return;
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
            setVoiceLock((prev) => ({ ...prev, guestMode: true }));
            pushLog('OK', 'MIKI', 'Guest Mode ON — accepting other voices until you lock back.');
            setLastTranscript('Guest Mode ON (accepting all voices)');
          } else {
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
          setVoiceState('idle');
          setLastTranscript('');
        },
      });

      liveClientRef.current = client;
      void client.start();
    },
    [handleClearPreview, pushLog, stopVoiceSession, upsertPreviewItem]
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
    const bridge = bridgeHandleRef.current;
    if (!localPcOnlineRef.current || !bridge) return;
    void bridge
      .sendVoiceCommand('status', undefined, 5000)
      .then((res) => setNeuralVoiceStatus(res))
      .catch(() => {});
  }, []);

  const autoNewsBootedRef = useRef(false);
  useEffect(() => {
    if (autoNewsBootedRef.current) return;
    if (isSupabaseConfigured && !session) return;
    autoNewsBootedRef.current = true;
    void handleQuickLiveFeed('news', 'all', false);
  }, [handleQuickLiveFeed, session]);

  const handleToggleVoice = useCallback(() => {
    if (liveClientRef.current || voiceState !== 'idle') {
      stopVoiceSession();
      pushLog('INFO', 'MIKI', 'Voice session stopped.');
      return;
    }
    startLiveAudioSession(voiceGender);
  }, [pushLog, startLiveAudioSession, stopVoiceSession, voiceGender, voiceState]);

  const handleSelectVoiceGender = useCallback(
    (gender: MikiVoiceGender) => {
      if (gender === voiceGender) return;
      setVoiceGender(gender);
      saveVoiceGender(gender);
      pushLog('INFO', 'MIKI', `Voice switched to ${gender === 'male' ? 'Male' : 'Female'}.`);
      if (liveClientRef.current) {
        startLiveAudioSession(gender);
      }
    },
    [pushLog, startLiveAudioSession, voiceGender]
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
          latencyMs: nextStatus === 'active' ? Math.max(a.latencyMs, 78) : 0,
        };
      })
    );
  };

  const handleDispatchAgent = (agent: AgentInfo) => {
    setAgents((prev) =>
      prev.map((a) =>
        a.id === agent.id
          ? { ...a, status: 'active', tasksCompleted: a.tasksCompleted + 1 }
          : a
      )
    );
    pushLog('OK', agent.name, `Completed manual check: ${agent.currentTask}.`);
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
      pushLog('OK', 'Security Audit', 'Live scan finished: 4/4 domains healthy, 0 critical issues.');
    } else if (cmd.id === 'sync-drive') {
      pushLog('INFO', 'Drive Sync', 'Synced latest content drafts into Knowledge Base vector store.');
      setMemoryBaseOffset((n) => n + 2);
    } else if (cmd.id === 'open-folder') {
      pushLog('INFO', 'Local Bridge', 'Queued workspace launch request on ws://localhost:8765/control.');
    } else {
      const summaryText = `Daily summary: ${activeAgentsCount} agents running, ${openTaskCount} open tasks, and system health at ${systemHealth} percent.`;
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
        status: p.id === id ? 'connected' : p.status,
      }))
    );
    pushLog('INFO', 'LLM Router', `Primary model preference switched to ${chosen.name}.`);
  };

  const handleSendMessage = (text: string) => {
    const stamp = formatLogTime(new Date());
    setSessionTurns((n) => n + 1);
    setMessages((prev) => [
      ...prev,
      {
        id: `msg-op-${Date.now()}`,
        sender: 'operator',
        text,
        timestamp: stamp,
        mode: 'text',
      },
    ]);

    void routeGeneralCommand(
      text,
      {
        activeAgents: activeAgentsCount,
        openTasks: openTaskCount,
      },
      { localPcOnline }
    ).then((routed) => {
      if (!routed.localPcOnline && localPcOnline) {
        setLocalPcOnline(false);
        setProviders((list) =>
          list.map((p) =>
            p.id === 'ollama-14b' ? { ...p, status: 'offline' } : p
          )
        );
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `msg-miki-${Date.now() + 1}`,
          sender: 'miki',
          text: routed.reply,
          timestamp: stamp,
          mode: 'text',
          modelUsed: routed.providerUsed,
        },
      ]);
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
    });
  };

  const activeSectionLabel =
    NAV_ITEMS.find((item) => item.id === activeSection)?.label ?? 'Command Center';

  const todayMeetings = calendarEvents.filter(
    (e) => e.day === 'Today' && e.type === 'meeting'
  ).length;
  const remindersCount = calendarEvents.filter((e) => e.type === 'reminder').length;
  const unreadEmails = logs.filter((l) => l.source === 'Email Monitor' && !l.read).length + 2;

  if (authLoading) {
    return (
      <div className="min-h-screen w-full miki-grid-bg text-slate-100 flex items-center justify-center p-4">
        <div className="flex items-center gap-3 rounded-2xl border border-sky-400/25 bg-[#0F1B2E]/90 px-5 py-3.5 text-sm font-mono text-sky-200">
          <Loader2 className="h-4 w-4 animate-spin text-sky-300" />
          <span>Verifying Operator Session...</span>
        </div>
      </div>
    );
  }

  if (!session) {
    return <LoginScreen />;
  }

  return (
    <div className="min-h-screen lg:h-screen lg:overflow-hidden w-full miki-grid-bg text-slate-100 flex">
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
        onCloseMobile={() => setMobileMenuOpen(false)}
        isMutedByVoice={isMutedByVoice}
        providers={providers}
        onSelectPrimaryProvider={handleSelectPrimaryProvider}
        onRunQuickCommand={handleRunCommand}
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
          userEmail={session.user.email}
          onLogout={() => {
            void handleLogout();
          }}
        />

        <main
          className={`flex-1 min-h-0 px-4 py-4 lg:px-5 lg:py-3 pb-24 lg:pb-3 max-w-[2000px] w-full mx-auto ${
            activeSection === 'command-center'
              ? 'lg:flex lg:flex-col lg:overflow-hidden'
              : 'lg:overflow-y-auto'
          }`}
        >
          {activeSection === 'command-center' ? (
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

              {/* Desktop / 2K Widescreen Command Center Layout — Frozen 100vh Cockpit with Internal Scroll */}
              <div className="hidden lg:flex flex-col gap-3 flex-1 min-h-0 overflow-hidden">
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch flex-1 min-h-0 overflow-hidden">
                  {/* Left Compact Rail: Overview | System Monitor | Compact Memory Insights */}
                  <div className="xl:col-span-3 flex flex-col gap-3 min-w-0 min-h-0 overflow-y-auto pr-0.5">
                    <AiCoreOverview
                      memoryCount={totalMemories}
                      activeAgentsCount={activeAgentsCount}
                      totalAgentsCount={agents.length}
                      connectedLlmsCount={connectedLlmsCount}
                      voiceState={voiceState}
                      systemHealth={systemHealth}
                      onNavigate={setActiveSection}
                    />
                    <SystemMonitor
                      telemetry={telemetry}
                      localPcOnline={localPcOnline}
                      onToggleLocalPc={handleRetryBridge}
                      activePc={activePc}
                      pcMode={pcMode}
                      onSelectPc={handleSelectPc}
                      onSelectPcMode={handleSelectPcMode}
                      bridgeUrls={bridgeUrls}
                      onSaveBridgeUrls={handleSaveBridgeUrls}
                      onResetBridgeUrls={handleResetBridgeUrls}
                      onSyncRemoteUrls={() => {
                        void refreshRemotePcUrls(true);
                      }}
                      bridgeVersion={bridgeVersion}
                    />
                    <MemoryInsights
                      growth={memoryGrowth}
                      totalMemories={totalMemories}
                      sessionTurns={sessionTurns}
                      openTasks={openTaskCount}
                      onOpenMemory={() => setActiveSection('memory')}
                      compact
                    />
                  </div>

                  {/* Center Hero Column: BIG Clean AI Avatar Card (Fullscreen capable) + Frozen Scrollable Live Preview */}
                  <div className="xl:col-span-6 flex flex-col gap-3 min-w-0 min-h-0 overflow-hidden">
                    <AiCoreVisualizer
                      voiceState={voiceState}
                      onActivateVoice={handleToggleVoice}
                      isMutedByVoice={isMutedByVoice}
                      voiceGender={voiceGender}
                      onSelectVoiceGender={handleSelectVoiceGender}
                    />
                    <LivePreviewPanel
                      item={latestPreviewItem}
                      history={previewHistory}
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
                      onOpenConversations={() => setActiveSection('conversations')}
                    />
                  </div>

                  {/* Right Compact Rail: Intelligence Feed | Compact Active Agents | Mission Timeline */}
                  <div className="xl:col-span-3 flex flex-col gap-3 min-w-0 min-h-0 overflow-y-auto pr-0.5">
                    <LiveIntelligenceFeed logs={logs} />
                    <ActiveAgentsGrid
                      agents={agents}
                      onToggleAgent={handleToggleAgent}
                      onViewAll={() => setActiveSection('agents')}
                      compact
                    />
                    <MissionTimeline
                      missions={missions}
                      onToggleMission={handleToggleMission}
                    />
                  </div>
                </div>
              </div>
            </>
          ) : null}

          {activeSection === 'ai-core' ? (
            <AiCoreView
              voiceState={voiceState}
              onSetVoiceState={(next) => {
                if (next === 'idle') {
                  stopVoiceSession();
                } else {
                  setVoiceState(next);
                }
              }}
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
            />
          ) : null}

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
              onToggleTask={(id) =>
                setTasks((prev) =>
                  prev.map((t) => (t.id === id ? { ...t, completed: !t.completed } : t))
                )
              }
              onAddTask={(task) => {
                setTasks((prev) => [
                  { ...task, id: `task-${Date.now()}`, completed: false },
                  ...prev,
                ]);
                pushLog('INFO', 'Task Agent', `Added task: "${task.title}".`);
              }}
              onDeleteTask={(id) =>
                setTasks((prev) => prev.filter((t) => t.id !== id))
              }
            />
          ) : null}

          {activeSection === 'calendar' ? (
            <CalendarView
              events={calendarEvents}
              onAddEvent={(ev) => {
                setCalendarEvents((prev) => [
                  ...prev,
                  { ...ev, id: `ev-${Date.now()}` },
                ]);
                pushLog('INFO', 'Calendar', `Scheduled "${ev.title}" (${ev.day} ${ev.time}).`);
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
                setMemories((prev) => [
                  {
                    ...mem,
                    id: `mem-${Date.now()}`,
                    updatedAt: 'Just now',
                    relevance: 95,
                  },
                  ...prev,
                ]);
                pushLog('OK', 'Memory Agent', `Stored new memory: "${mem.title}".`);
              }}
              onDeleteMemory={(id) =>
                setMemories((prev) => prev.filter((m) => m.id !== id))
              }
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
              onReindexDoc={(id) => {
                setDocs((prev) =>
                  prev.map((d) =>
                    d.id === id ? { ...d, lastIndexed: 'Just now', chunks: d.chunks + 3 } : d
                  )
                );
                const doc = docs.find((d) => d.id === id);
                if (doc) pushLog('OK', 'Knowledge Base', `Re-indexed "${doc.title}".`);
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
            />
          ) : null}

          {activeSection === 'workflows' ? (
            <WorkflowsView
              workflows={workflows}
              onToggleWorkflow={(id) => {
                setWorkflows((prev) =>
                  prev.map((w) => (w.id === id ? { ...w, active: !w.active } : w))
                );
              }}
              onRunWorkflow={(wf) => {
                setWorkflows((prev) =>
                  prev.map((w) =>
                    w.id === wf.id
                      ? { ...w, lastRun: 'Just now', runsToday: w.runsToday + 1 }
                      : w
                  )
                );
                pushLog('OK', 'Workflows', `Executed "${wf.name}" successfully.`);
              }}
            />
          ) : null}
        </main>

        {/* Dedicated Bottom Voice Dock Row (no card overlap) */}
        <FloatingVoiceBar
          voiceState={voiceState}
          lastTranscript={lastTranscript}
          onToggleVoice={handleToggleVoice}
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
          const bridge = bridgeHandleRef.current;
          if (!bridge) {
            throw new Error('PC bridge offline');
          }
          const res = await bridge.sendVoiceCommand('enroll', audioPcm16Base64, 20000);
          setNeuralVoiceStatus(res);
          return res;
        }}
        onClearNeuralPc={async () => {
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

      {/* Sticky Mobile Bottom Nav on secondary views too */}
      {activeSection !== 'command-center' ? (
        <MobileBottomNav
          activeSection={activeSection}
          voiceState={voiceState}
          onNavigate={setActiveSection}
          onToggleVoice={handleToggleVoice}
          isListening={voiceState !== 'idle'}
        />
      ) : null}
    </div>
  );
}
