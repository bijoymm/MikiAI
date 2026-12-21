import type { Session } from '@supabase/supabase-js';
import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActiveAgentsGrid } from './components/ActiveAgentsGrid';
import { AiCoreOverview } from './components/AiCoreOverview';
import { AiCoreVisualizer } from './components/AiCoreVisualizer';
import { FloatingVoiceBar } from './components/FloatingVoiceBar';
import { LiveIntelligenceFeed } from './components/LiveIntelligenceFeed';
import { LivePreviewPanel, type PreviewItem } from './components/LivePreviewPanel';
import { LlmStatusPanel } from './components/LlmStatusPanel';
import { LoginScreen } from './components/LoginScreen';
import { MemoryInsights } from './components/MemoryInsights';
import { MissionTimeline } from './components/MissionTimeline';
import { MobileBottomNav, MobileCommandCenter } from './components/MobileCommandCenter';
import { QuickCommandsPanel } from './components/QuickCommandsPanel';
import { Sidebar } from './components/Sidebar';
import { SystemMonitor } from './components/SystemMonitor';
import { TopHeader } from './components/TopHeader';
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
  dispatchAgentCommand,
  type MikiAgentId,
  parseAgentToolCallArgs,
} from './services/agentDispatcher';
import {
  GeminiLiveAudioClient,
  loadVoiceGender,
  type MikiVoiceGender,
  saveVoiceGender,
  VOICE_NAME_BY_GENDER,
} from './services/geminiLiveAudio';
import { fetchLiveNewsAndTrends } from './services/liveTrends';
import {
  type BridgeAgentHandle,
  DEFAULT_BRIDGE_URLS,
  getEffectiveBridgeUrl,
  loadActivePcDevice,
  loadBridgeUrlOverrides,
  PC_DEVICE_LABELS,
  type PcBridgeUrls,
  type PcDeviceId,
  saveActivePcDevice,
  saveBridgeUrlOverrides,
  subscribeSystemTelemetry,
} from './services/mikiBridge';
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
  const [activePc, setActivePc] = useState<PcDeviceId>(() => loadActivePcDevice());
  const [bridgeUrlOverrides, setBridgeUrlOverrides] = useState<Partial<PcBridgeUrls>>(() =>
    loadBridgeUrlOverrides()
  );
  const [localPcOnline, setLocalPcOnline] = useState(false);
  const [bridgeReconnectNonce, setBridgeReconnectNonce] = useState(0);
  const [latestPreviewItem, setLatestPreviewItem] = useState<PreviewItem | null>(null);
  const [previewHistory, setPreviewHistory] = useState<PreviewItem[]>([]);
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
    () => ({
      home: getEffectiveBridgeUrl('home', bridgeUrlOverrides, DEFAULT_BRIDGE_URLS),
      office: getEffectiveBridgeUrl('office', bridgeUrlOverrides, DEFAULT_BRIDGE_URLS),
    }),
    [bridgeUrlOverrides]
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

  // Subscribe to the selected PC's WebSocket telemetry bridge (auto-reconnects every 5s)
  useEffect(() => {
    if (!session) return;

    const deviceLabel = PC_DEVICE_LABELS[activePc];

    const applyBridgeStatus = (online: boolean) => {
      setLocalPcOnline(online);
      setProviders((list) =>
        list.map((p) => {
          if (p.id === 'ollama-14b') {
            return { ...p, status: online ? 'connected' : 'offline' };
          }
          if (p.id === 'gemma-4-26b') {
            return { ...p, status: 'connected' };
          }
          return p;
        })
      );
      if (prevPcOnlineRef.current !== online) {
        prevPcOnlineRef.current = online;
        pushLog(
          online ? 'OK' : 'WARN',
          deviceLabel,
          online
            ? `${deviceLabel} Online (Live) — receiving real-time WebSocket telemetry.`
            : activeBridgeUrl
              ? `PC Offline — Cloud Mode Active (${deviceLabel}). Retrying every 5s.`
              : `PC Offline — Cloud Mode Active (${deviceLabel} URL not configured yet).`
        );
      }
    };

    if (!activeBridgeUrl) {
      applyBridgeStatus(false);
      return;
    }

    let lastLoggedErr = '';
    return subscribeSystemTelemetry(
      INITIAL_TELEMETRY,
      {
        onUpdate: (next, pcOnline) => {
          lastLoggedErr = '';
          setTelemetry(next);
          applyBridgeStatus(pcOnline);
        },
        onStatusChange: (online) => {
          if (online) lastLoggedErr = '';
          applyBridgeStatus(online);
        },
        onBridgeReady: (handle) => {
          bridgeHandleRef.current = handle;
        },
        onError: (reason) => {
          if (reason === lastLoggedErr) return;
          lastLoggedErr = reason;
          pushLog('WARN', deviceLabel, `${activeBridgeUrl} — ${reason}`);
        },
      },
      activeBridgeUrl
    );
  }, [session, activePc, activeBridgeUrl, bridgeReconnectNonce, pushLog]);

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
      pushLog(
        'INFO',
        'Voice Core',
        `Opening Gemini 4 Live audio session (${voiceName} voice).`
      );

      const client = new GeminiLiveAudioClient({
        voiceGender: gender,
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
                  l.id === existing.logId
                    ? { ...l, message: `${merged} (Gemini 4 Live · ${voiceName})` }
                    : l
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
                source: 'Voice Core',
                message: `${chunk} (Gemini 4 Live · ${voiceName})`,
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
          pushLog(severity, 'Voice Core', message);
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
              const p = `${action} ${prompt}`.toLowerCase();
              if (/\b(male|purush|ছেলে|charon|পুরুষ)\b/.test(p)) {
                voiceGenderActionRef.current?.('male');
                return { ok: true, summary: 'Switched voice to Male (Charon).' };
              }
              if (/\b(female|mey|নারী|মেয়ে|aoede|মহিলা)\b/.test(p)) {
                voiceGenderActionRef.current?.('female');
                return { ok: true, summary: 'Switched voice to Female (Aoede).' };
              }
              if (/\b(focus)\b/.test(p)) {
                const enable = !/\b(off|disable|bandho|বন্ধ)\b/.test(p);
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
    [pushLog, stopVoiceSession, upsertPreviewItem]
  );

  const handleQuickLiveFeed = useCallback(
    async (intent: 'news' | 'social') => {
      const id = `prev-live-${intent}-${Date.now()}`;
      const stamp = formatLogTime(new Date());
      const label = intent === 'social' ? 'Social Trends (FB/X/LI/TT/IG)' : "Today's Top News";
      upsertPreviewItem({
        id,
        title: label,
        agent: 'research',
        modelUsed: 'Live Feeds (No PC Needed)',
        timestamp: stamp,
        content: `Fetching live ${intent === 'social' ? 'social media trends' : 'news headlines'}...`,
        kind: 'research',
        status: 'working',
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
          intent === 'social'
            ? 'Facebook X Twitter LinkedIn TikTok Instagram trending today'
            : 'top latest news headlines today',
          intent
        );
        upsertPreviewItem({
          id,
          title: label,
          agent: 'research',
          modelUsed: res.providerUsed,
          timestamp: formatLogTime(new Date()),
          content: res.summary,
          kind: 'research',
          status: 'done',
          items: res.items,
        });
        pushLog('OK', 'Research Agent', `Loaded ${res.items.length} live ${intent} items (No PC required).`);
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

  const handleToggleVoice = useCallback(() => {
    if (liveClientRef.current || voiceState !== 'idle') {
      stopVoiceSession();
      pushLog('INFO', 'Voice Core', 'Gemini 4 Live session stopped by Operator.');
      return;
    }
    startLiveAudioSession(voiceGender);
  }, [pushLog, startLiveAudioSession, stopVoiceSession, voiceGender, voiceState]);

  const handleSelectVoiceGender = useCallback(
    (gender: MikiVoiceGender) => {
      if (gender === voiceGender) return;
      setVoiceGender(gender);
      saveVoiceGender(gender);
      pushLog(
        'INFO',
        'Voice Core',
        `Voice persona set to ${gender === 'male' ? 'Male' : 'Female'} (${VOICE_NAME_BY_GENDER[gender]}).`
      );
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

  const handleSelectPc = useCallback(
    (device: PcDeviceId) => {
      if (device === activePc) return;
      prevPcOnlineRef.current = null;
      setLocalPcOnline(false);
      setActivePc(device);
      saveActivePcDevice(device);
      pushLog('INFO', 'Local Bridge', `Switched telemetry target to ${PC_DEVICE_LABELS[device]}.`);
    },
    [activePc, pushLog]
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
    pushLog('INFO', 'Local Bridge', 'Updated PC WebSocket bridge URLs and reconnecting...');
  };

  const handleResetBridgeUrls = () => {
    prevPcOnlineRef.current = null;
    setLocalPcOnline(false);
    setBridgeUrlOverrides({});
    saveBridgeUrlOverrides({});
    setBridgeReconnectNonce((n) => n + 1);
    pushLog('INFO', 'Local Bridge', 'Reset PC WebSocket bridge URLs to defaults.');
  };

  const handleRetryBridge = () => {
    if (!localPcOnline && activeBridgeUrl) {
      pushLog(
        'INFO',
        PC_DEVICE_LABELS[activePc],
        `Retrying ${PC_DEVICE_LABELS[activePc]} WebSocket bridge connection...`
      );
      setBridgeReconnectNonce((n) => n + 1);
    }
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
        'AI Router',
        `Response served by ${routed.providerUsed}.`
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
    <div className="min-h-screen w-full miki-grid-bg text-slate-100 flex">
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
              'Focus Mode',
              next ? 'Quiet wake enabled for deep work.' : 'Standard voice alerts restored.'
            );
            return next;
          });
        }}
        openTaskCount={openTaskCount}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
        isMutedByVoice={isMutedByVoice}
      />

      {/* Right Main Area */}
      <div className="flex-1 flex flex-col min-w-0">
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

        <main className="flex-1 px-4 py-4 lg:px-5 lg:py-3.5 pb-24 lg:pb-3.5 max-w-[2000px] w-full mx-auto">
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

              {/* Desktop / 2K Widescreen Command Center Layout — Center Hero Avatar + Live Preview */}
              <div className="hidden lg:flex flex-col gap-3">
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch">
                  {/* Left Compact Rail: Overview | System Monitor | LLM Status */}
                  <div className="xl:col-span-3 flex flex-col gap-3 min-w-0">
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
                      onSelectPc={handleSelectPc}
                      bridgeUrls={bridgeUrls}
                      onSaveBridgeUrls={handleSaveBridgeUrls}
                      onResetBridgeUrls={handleResetBridgeUrls}
                    />
                    <LlmStatusPanel
                      providers={providers}
                      onSelectPrimary={handleSelectPrimaryProvider}
                    />
                  </div>

                  {/* Center Hero Column: BIG AI Avatar Card + Multi-Agent Live Preview directly below */}
                  <div className="xl:col-span-6 flex flex-col gap-3 min-w-0 min-h-0">
                    <AiCoreVisualizer
                      voiceState={voiceState}
                      primaryModel={primaryProvider.name}
                      onActivateVoice={handleToggleVoice}
                      isMutedByVoice={isMutedByVoice}
                      voiceGender={voiceGender}
                    />
                    <LivePreviewPanel
                      item={latestPreviewItem}
                      history={previewHistory}
                      onSelectHistoryItem={setLatestPreviewItem}
                      onQuickFetchNews={() => {
                        void handleQuickLiveFeed('news');
                      }}
                      onQuickFetchSocial={() => {
                        void handleQuickLiveFeed('social');
                      }}
                      onOpenConversations={() => setActiveSection('conversations')}
                    />
                  </div>

                  {/* Right Compact Rail: Intelligence Feed | Compact Active Agents | Mission Timeline */}
                  <div className="xl:col-span-3 flex flex-col gap-3 min-w-0">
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

                {/* Compact Bottom Strip: Memory Insights | Quick Commands */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-stretch">
                  <div className="xl:col-span-6">
                    <MemoryInsights
                      growth={memoryGrowth}
                      totalMemories={totalMemories}
                      sessionTurns={sessionTurns}
                      openTasks={openTaskCount}
                      onOpenMemory={() => setActiveSection('memory')}
                    />
                  </div>
                  <div className="xl:col-span-6">
                    <QuickCommandsPanel
                      onRunCommand={handleRunCommand}
                      lastRunId={lastCommandId}
                      localPcOnline={localPcOnline}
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
        />
      </div>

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
