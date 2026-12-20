import type { Session } from '@supabase/supabase-js';
import { Loader2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActiveAgentsGrid } from './components/ActiveAgentsGrid';
import { AiCoreOverview } from './components/AiCoreOverview';
import { AiCoreVisualizer } from './components/AiCoreVisualizer';
import { FloatingVoiceBar } from './components/FloatingVoiceBar';
import { LiveIntelligenceFeed } from './components/LiveIntelligenceFeed';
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
import { routeGeneralCommand } from './services/aiRouter';
import {
  cancelSpeech,
  isSpeechRecognitionSupported,
  speakText,
  startVoiceRecognition,
  type VoiceRecognitionHandle,
} from './services/speechService';
import {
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
  const [focusMode, setFocusMode] = useState(false);
  const [lastTranscript, setLastTranscript] = useState('');
  const voiceTimersRef = useRef<number[]>([]);
  const recognitionRef = useRef<VoiceRecognitionHandle | null>(null);
  const voiceSessionIdRef = useRef(0);

  // Global search
  const [searchQuery, setSearchQuery] = useState('');

  // Core reactive state (swap with Supabase & WebSocket bridge later)
  const [telemetry, setTelemetry] = useState<SystemTelemetry>(INITIAL_TELEMETRY);
  const [agents, setAgents] = useState<AgentInfo[]>(INITIAL_AGENTS);
  const [logs, setLogs] = useState<IntelligenceLog[]>(INITIAL_LOGS);
  const [missions, setMissions] = useState<MissionItem[]>(INITIAL_MISSIONS);
  const [providers, setProviders] = useState<LlmProvider[]>(INITIAL_LLM_PROVIDERS);
  const [tasks, setTasks] = useState<TaskItem[]>(INITIAL_TASKS);
  const [calendarEvents, setCalendarEvents] = useState<CalendarEvent[]>(INITIAL_CALENDAR_EVENTS);
  const [memories, setMemories] = useState<MemoryEntry[]>(INITIAL_MEMORIES);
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
  const prevPcOnlineRef = useRef<boolean | null>(null);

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

    return subscribeSystemTelemetry(
      INITIAL_TELEMETRY,
      {
        onUpdate: (next, pcOnline) => {
          setTelemetry(next);
          applyBridgeStatus(pcOnline);
        },
        onStatusChange: (online) => {
          applyBridgeStatus(online);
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
    if (recognitionRef.current) {
      recognitionRef.current.abort();
      recognitionRef.current = null;
    }
    cancelSpeech();
    setVoiceState('idle');
    setLastTranscript('');
  }, [clearVoiceTimers]);

  // Cleanup active speech & recognition on unmount
  useEffect(() => {
    return () => {
      voiceSessionIdRef.current += 1;
      voiceTimersRef.current.forEach((id) => window.clearTimeout(id));
      recognitionRef.current?.abort();
      recognitionRef.current = null;
      cancelSpeech();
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

  const speakReply = useCallback(
    (text: string, label: string, sessionId: number) => {
      if (sessionId !== voiceSessionIdRef.current) return;
      setVoiceState('speaking');
      setLastTranscript(`${text} (${label})`);
      speakText(text, {
        onError: (msg) => {
          pushLog('WARN', 'Voice Core', msg);
        },
        onEnd: () => {
          if (sessionId === voiceSessionIdRef.current) {
            setVoiceState('idle');
            setLastTranscript('');
          }
        },
      });
    },
    [pushLog]
  );

  const processVoiceCommand = useCallback(
    (commandText: string, sessionId: number) => {
      if (sessionId !== voiceSessionIdRef.current) return;
      setVoiceState('thinking');
      setLastTranscript(`"${commandText}"`);
      pushLog('INFO', 'Voice Core', `Heard: "${commandText}"`);

      void routeGeneralCommand(
        commandText,
        { activeAgents: activeAgentsCount, openTasks: openTaskCount },
        { localPcOnline }
      )
        .then((routed) => {
          if (sessionId !== voiceSessionIdRef.current) return;
          if (!routed.localPcOnline && localPcOnline) {
            setLocalPcOnline(false);
            setProviders((list) =>
              list.map((p) =>
                p.id === 'ollama-14b' ? { ...p, status: 'offline' } : p
              )
            );
          }
          setSessionTurns((n) => n + 1);
          const stamp = formatLogTime(new Date());
          setMessages((prev) => [
            ...prev,
            {
              id: `msg-op-${Date.now()}`,
              sender: 'operator',
              text: commandText,
              timestamp: stamp,
              mode: 'voice',
            },
            {
              id: `msg-miki-${Date.now() + 1}`,
              sender: 'miki',
              text: routed.reply,
              timestamp: stamp,
              mode: 'voice',
              modelUsed: routed.providerUsed,
            },
          ]);
          pushLog(
            routed.usedFallback ? 'WARN' : 'OK',
            'Voice Core',
            `${routed.reply} (${routed.providerUsed})`
          );
          speakReply(routed.reply, routed.providerUsed, sessionId);
        })
        .catch(() => {
          if (sessionId !== voiceSessionIdRef.current) return;
          const fallbackMsg = 'I encountered an issue reaching the AI service. Please try again.';
          pushLog('WARN', 'Voice Core', fallbackMsg);
          speakReply(fallbackMsg, 'Voice Core', sessionId);
        });
    },
    [activeAgentsCount, localPcOnline, openTaskCount, pushLog, speakReply]
  );

  // Interactive real Voice Session: mic STT -> aiRouter -> real TTS output
  const handleToggleVoice = useCallback(() => {
    if (voiceState !== 'idle') {
      stopVoiceSession();
      pushLog('INFO', 'Voice Core', 'Voice session stopped by Operator.');
      return;
    }

    stopVoiceSession();
    const sessionId = voiceSessionIdRef.current;
    setVoiceState('listening');
    setLastTranscript('Listening to microphone...');

    if (!isSpeechRecognitionSupported()) {
      pushLog(
        'WARN',
        'Voice Core',
        'Browser speech recognition unavailable — delivering spoken system briefing.'
      );
      processVoiceCommand('Give me a quick system and mission summary.', sessionId);
      return;
    }

    pushLog('INFO', 'Voice Core', 'Microphone listening via Web Speech Recognition.');
    let gotFinal = false;
    let hadError = false;

    const handle = startVoiceRecognition({
      onInterim: (interim) => {
        if (sessionId !== voiceSessionIdRef.current) return;
        setLastTranscript(`"${interim}"`);
      },
      onFinal: (transcript) => {
        if (sessionId !== voiceSessionIdRef.current) return;
        gotFinal = true;
        recognitionRef.current?.stop();
        recognitionRef.current = null;
        processVoiceCommand(transcript, sessionId);
      },
      onError: (message, code) => {
        if (sessionId !== voiceSessionIdRef.current) return;
        recognitionRef.current = null;
        if (code === 'aborted') {
          setVoiceState('idle');
          setLastTranscript('');
          return;
        }
        hadError = true;
        pushLog('WARN', 'Voice Core', message);
        setLastTranscript(message);
        const timer = window.setTimeout(() => {
          if (sessionId === voiceSessionIdRef.current) {
            setVoiceState('idle');
            setLastTranscript('');
          }
        }, 2800);
        voiceTimersRef.current = [timer];
      },
      onEnd: () => {
        if (sessionId !== voiceSessionIdRef.current) return;
        recognitionRef.current = null;
        if (!gotFinal && !hadError) {
          setVoiceState((cur) => (cur === 'listening' ? 'idle' : cur));
        }
      },
    });

    if (handle) {
      recognitionRef.current = handle;
    }
  }, [processVoiceCommand, pushLog, stopVoiceSession, voiceState]);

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

  const handleSelectPc = (device: PcDeviceId) => {
    if (device === activePc) return;
    prevPcOnlineRef.current = null;
    setLocalPcOnline(false);
    setActivePc(device);
    saveActivePcDevice(device);
    pushLog('INFO', 'Local Bridge', `Switched telemetry target to ${PC_DEVICE_LABELS[device]}.`);
  };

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
      stopVoiceSession();
      speakReply(summaryText, 'Daily Summary', voiceSessionIdRef.current);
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
      pushLog(
        routed.usedFallback ? 'WARN' : 'INFO',
        'AI Router',
        `Response served by ${routed.providerUsed}.`
      );
      stopVoiceSession();
      speakReply(routed.reply, routed.providerUsed, voiceSessionIdRef.current);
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

              {/* Desktop / 2K Widescreen Command Center Layout */}
              <div className="hidden lg:flex flex-col gap-3.5">
                {/* Row 1: AI Core Overview | Central Visualizer | Live Intelligence Feed */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-3.5 items-stretch">
                  <div className="xl:col-span-3">
                    <AiCoreOverview
                      memoryCount={totalMemories}
                      activeAgentsCount={activeAgentsCount}
                      totalAgentsCount={agents.length}
                      connectedLlmsCount={connectedLlmsCount}
                      voiceState={voiceState}
                      systemHealth={systemHealth}
                      onNavigate={setActiveSection}
                    />
                  </div>
                  <div className="xl:col-span-5">
                    <AiCoreVisualizer
                      voiceState={voiceState}
                      primaryModel={primaryProvider.name}
                      onActivateVoice={handleToggleVoice}
                    />
                  </div>
                  <div className="xl:col-span-4">
                    <LiveIntelligenceFeed logs={logs} />
                  </div>
                </div>

                {/* Row 2: Active Agents Grid | Mission Timeline | Quick Commands */}
                <div className="grid grid-cols-1 xl:grid-cols-[1.65fr_1fr_0.9fr] gap-3.5 items-stretch">
                  <ActiveAgentsGrid
                    agents={agents}
                    onToggleAgent={handleToggleAgent}
                    onViewAll={() => setActiveSection('agents')}
                  />
                  <MissionTimeline
                    missions={missions}
                    onToggleMission={handleToggleMission}
                  />
                  <QuickCommandsPanel
                    onRunCommand={handleRunCommand}
                    lastRunId={lastCommandId}
                    localPcOnline={localPcOnline}
                  />
                </div>

                {/* Row 3: Bottom Telemetry Row */}
                <div className="grid grid-cols-1 xl:grid-cols-12 gap-3.5 items-stretch">
                  <div className="xl:col-span-4">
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
                  </div>
                  <div className="xl:col-span-4">
                    <MemoryInsights
                      growth={memoryGrowth}
                      totalMemories={totalMemories}
                      sessionTurns={sessionTurns}
                      openTasks={openTaskCount}
                      onOpenMemory={() => setActiveSection('memory')}
                    />
                  </div>
                  <div className="xl:col-span-4">
                    <LlmStatusPanel
                      providers={providers}
                      onSelectPrimary={handleSelectPrimaryProvider}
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
                if (next === 'speaking') {
                  stopVoiceSession();
                  speakReply(
                    `MIKI voice output online. ${activeAgentsCount} agents active and ${openTaskCount} open tasks.`,
                    primaryProvider.name,
                    voiceSessionIdRef.current
                  );
                } else {
                  clearVoiceTimers();
                  if (recognitionRef.current) {
                    recognitionRef.current.abort();
                    recognitionRef.current = null;
                  }
                  cancelSpeech();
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
