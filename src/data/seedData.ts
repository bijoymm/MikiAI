import type {
  AgentInfo,
  CalendarEvent,
  ConversationMessage,
  IntelligenceLog,
  KnowledgeDoc,
  LlmProvider,
  MemoryEntry,
  MemoryGrowthPoint,
  MikiQuickCommand,
  MissionItem,
  SystemTelemetry,
  TaskItem,
  ToolSkill,
  WorkflowPipeline,
} from '../types/miki';

// Empty readings until a live bridge or the desktop process reports telemetry.
export const INITIAL_TELEMETRY: SystemTelemetry = {
  cpuPercent: 0,
  ramPercent: 0,
  ramUsedGb: 0,
  ramTotalGb: 0,
  diskPercent: 0,
  diskUsedGb: 0,
  diskTotalGb: 0,
  gpuName: '',
  gpuTempC: 0,
  gpuUtilPercent: 0,
  networkMbps: 0,
};

export const INITIAL_AGENTS: AgentInfo[] = [
  {
    id: 'coding',
    name: 'Coding Agent',
    role: 'Refactoring & PR checks',
    status: 'standby',
    currentTask: 'Idle — awaiting command',
    latencyMs: 0,
    tasksCompleted: 0,
    waveSeed: 1,
  },
  {
    id: 'research',
    name: 'Research Agent',
    role: 'Briefings & web synthesis',
    status: 'standby',
    currentTask: 'Idle — awaiting command',
    latencyMs: 0,
    tasksCompleted: 0,
    waveSeed: 2,
  },
  {
    id: 'browser',
    name: 'Browser Agent',
    role: 'Headless monitoring & DOM QA',
    status: 'standby',
    currentTask: 'Idle — awaiting command',
    latencyMs: 0,
    tasksCompleted: 0,
    waveSeed: 3,
  },
  {
    id: 'task',
    name: 'Task Agent',
    role: 'Priority triage & reminders',
    status: 'standby',
    currentTask: 'Idle — awaiting command',
    latencyMs: 0,
    tasksCompleted: 0,
    waveSeed: 4,
  },
  {
    id: 'memory',
    name: 'Memory Agent',
    role: 'Semantic recall & embeddings',
    status: 'standby',
    currentTask: 'Idle — awaiting command',
    latencyMs: 0,
    tasksCompleted: 0,
    waveSeed: 5,
  },
  {
    id: 'system',
    name: 'System Agent',
    role: 'Telemetry & local bridge',
    status: 'standby',
    currentTask: 'Idle — awaiting command',
    latencyMs: 0,
    tasksCompleted: 0,
    waveSeed: 6,
  },
];

export const INITIAL_LOGS: IntelligenceLog[] = [];

export const INITIAL_MISSIONS: MissionItem[] = [];

export const INITIAL_MEMORY_GROWTH: MemoryGrowthPoint[] = [];

export const INITIAL_LLM_PROVIDERS: LlmProvider[] = [
  {
    id: 'gemini-4-hydrogen',
    name: 'Gemini 4 Hydrogen',
    host: 'Cloud',
    status: 'standby',
    latencyMs: 0,
    contextWindow: '250K',
    isPrimary: false,
    roleLabel: 'Primary Coding',
  },
  {
    id: 'ollama-14b',
    name: 'Ollama 14B (Local)',
    host: 'Local',
    status: 'offline',
    latencyMs: 0,
    contextWindow: '32K',
    isPrimary: false,
    roleLabel: 'Coding Fallback 1',
  },
  {
    id: 'gemma-4-26b',
    name: 'Gemma 4 26B',
    host: 'Cloud',
    status: 'standby',
    latencyMs: 0,
    contextWindow: '128K',
    isPrimary: false,
    roleLabel: 'Cloud Fallback 1',
  },
  {
    id: 'gemini-3-1-flash-lite',
    name: 'Gemini 3.1 Flash Lite',
    host: 'Cloud',
    status: 'standby',
    latencyMs: 0,
    contextWindow: '1M',
    isPrimary: false,
    roleLabel: 'Live Search / Fallback',
  },
  {
    id: 'gemini-4-live',
    name: 'Gemini 4 Live',
    host: 'Cloud',
    status: 'standby',
    latencyMs: 0,
    contextWindow: '1M',
    isPrimary: true,
    roleLabel: 'Primary Voice',
  },
  {
    id: 'gemini-flash-audio',
    name: 'Gemini 2.5 Flash Native Audio',
    host: 'Cloud',
    status: 'standby',
    latencyMs: 0,
    contextWindow: '128K',
    isPrimary: false,
    roleLabel: 'Backup Voice',
  },
  {
    id: 'antigravity',
    name: 'Antigravity',
    host: 'Cloud',
    status: 'standby',
    latencyMs: 0,
    contextWindow: '200K',
    isPrimary: false,
    roleLabel: 'Optional (Paid)',
  },
];

export const QUICK_COMMANDS: MikiQuickCommand[] = [
  {
    id: 'security-audit',
    label: 'Run Security Audit',
    subtitle: 'Requires PC bridge connection',
    severity: 'WARN',
  },
  {
    id: 'sync-drive',
    label: 'Sync Drive Posts',
    subtitle: 'Requires Google Drive OAuth',
    severity: 'WARN',
  },
  {
    id: 'open-folder',
    label: 'Open Project Folder',
    subtitle: 'Launch Explorer via PC bridge',
    severity: 'INFO',
    requiresLocalPc: true,
  },
  {
    id: 'daily-summary',
    label: 'Daily Summary',
    subtitle: 'Live status from current state',
    severity: 'OK',
  },
];

export const INITIAL_TASKS: TaskItem[] = [];

export const INITIAL_CALENDAR_EVENTS: CalendarEvent[] = [];

export const INITIAL_MEMORIES: MemoryEntry[] = [];

export const INITIAL_CONVERSATIONS: ConversationMessage[] = [];

export const INITIAL_DOCS: KnowledgeDoc[] = [];

export const INITIAL_TOOLS: ToolSkill[] = [];

export const INITIAL_WORKFLOWS: WorkflowPipeline[] = [];
