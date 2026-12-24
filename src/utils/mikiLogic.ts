import type {
  AgentInfo,
  ConversationMessage,
  IntelligenceLog,
  KnowledgeDoc,
  MemoryEntry,
  MissionItem,
  NavSection,
  SearchResultItem,
  SystemTelemetry,
  TaskItem,
  VoiceState,
} from '../types/miki';

export const OPERATOR_AVATAR_URL =
  './src/assets/images/operator_avatar_1797756335976.jpg';

export const NAV_ITEMS: Array<{ id: NavSection; label: string }> = [
  { id: 'command-center', label: 'Command Center' },
  { id: 'ai-core', label: 'AI Core' },
  { id: 'agents', label: 'Agents' },
  { id: 'tasks', label: 'Tasks' },
  { id: 'calendar', label: 'Calendar' },
  { id: 'memory', label: 'Memory' },
  { id: 'conversations', label: 'Conversations' },
  { id: 'knowledge-base', label: 'Knowledge Base' },
  { id: 'tools-skills', label: 'Tools & Skills' },
  { id: 'workflows', label: 'Workflows' },
  { id: 'video-studio', label: 'Video Studio' },
];

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/** Computes stroke-dasharray & stroke-dashoffset for circular SVG radial gauges. */
export function computeGaugeGeometry(radius: number, percent: number): {
  circumference: number;
  dashOffset: number;
  safePercent: number;
} {
  const safePercent = clamp(Math.round(percent), 0, 100);
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (safePercent / 100) * circumference;
  return { circumference, dashOffset, safePercent };
}

/** Computes aggregate system health score (0-100) from CPU, RAM, and Disk usage. */
export function calculateSystemHealth(telemetry: Pick<SystemTelemetry, 'cpuPercent' | 'ramPercent' | 'diskPercent'>): number {
  const weightedLoad =
    telemetry.cpuPercent * 0.4 +
    telemetry.ramPercent * 0.35 +
    telemetry.diskPercent * 0.25;
  return clamp(Math.round(100 - weightedLoad * 0.42), 62, 99);
}

/** Cycles voice state predictably when stepping through an active voice interaction. */
export function getNextVoiceState(current: VoiceState): VoiceState {
  switch (current) {
    case 'idle':
      return 'listening';
    case 'listening':
      return 'thinking';
    case 'thinking':
      return 'speaking';
    case 'speaking':
      return 'idle';
  }
}

export function getVoiceStatusText(state: VoiceState, focusMode: boolean): string {
  if (focusMode && state === 'idle') {
    return 'Focus Mode · Quiet wake';
  }
  switch (state) {
    case 'idle':
      return "Say 'Miki' to start";
    case 'listening':
      return 'Listening...';
    case 'thinking':
      return 'Reasoning via core...';
    case 'speaking':
      return 'Speaking response...';
  }
}

export function countActiveAgents(agents: AgentInfo[]): number {
  return agents.filter((a) => a.status === 'active').length;
}

export function filterLogs(
  logs: IntelligenceLog[],
  severity: 'ALL' | 'INFO' | 'WARN' | 'OK'
): IntelligenceLog[] {
  if (severity === 'ALL') return logs;
  return logs.filter((entry) => entry.severity === severity);
}

export function filterTasks(
  tasks: TaskItem[],
  statusFilter: 'all' | 'active' | 'completed',
  query: string
): TaskItem[] {
  const normalized = query.trim().toLowerCase();
  return tasks.filter((task) => {
    const matchesStatus =
      statusFilter === 'all' ||
      (statusFilter === 'active' && !task.completed) ||
      (statusFilter === 'completed' && task.completed);
    const matchesQuery =
      !normalized ||
      task.title.toLowerCase().includes(normalized) ||
      task.category.toLowerCase().includes(normalized) ||
      task.assignedAgent.toLowerCase().includes(normalized);
    return matchesStatus && matchesQuery;
  });
}

export function toggleMissionStatus(status: MissionItem['status']): MissionItem['status'] {
  if (status === 'completed') return 'scheduled';
  if (status === 'scheduled') return 'in-progress';
  return 'completed';
}

export function buildGlobalSearchResults(
  query: string,
  data: {
    agents: AgentInfo[];
    tasks: TaskItem[];
    memories: MemoryEntry[];
    logs: IntelligenceLog[];
    docs: KnowledgeDoc[];
    messages: ConversationMessage[];
  }
): SearchResultItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];

  const results: SearchResultItem[] = [];

  for (const agent of data.agents) {
    if (agent.name.toLowerCase().includes(q) || agent.currentTask.toLowerCase().includes(q)) {
      results.push({
        id: `search-agent-${agent.id}`,
        title: agent.name,
        subtitle: agent.currentTask,
        section: 'agents',
        sectionLabel: 'Agents',
      });
    }
  }

  for (const task of data.tasks) {
    if (task.title.toLowerCase().includes(q) || task.category.toLowerCase().includes(q)) {
      results.push({
        id: `search-task-${task.id}`,
        title: task.title,
        subtitle: `${task.category} · ${task.dueTime}`,
        section: 'tasks',
        sectionLabel: 'Tasks',
      });
    }
  }

  for (const mem of data.memories) {
    if (mem.title.toLowerCase().includes(q) || mem.content.toLowerCase().includes(q)) {
      results.push({
        id: `search-mem-${mem.id}`,
        title: mem.title,
        subtitle: mem.category,
        section: 'memory',
        sectionLabel: 'Memory',
      });
    }
  }

  for (const log of data.logs) {
    if (log.message.toLowerCase().includes(q) || log.source.toLowerCase().includes(q)) {
      results.push({
        id: `search-log-${log.id}`,
        title: `${log.source}: ${log.message.slice(0, 46)}${log.message.length > 46 ? '...' : ''}`,
        subtitle: `${log.severity} · ${log.timestamp}`,
        section: 'command-center',
        sectionLabel: 'Intel Feed',
      });
    }
  }

  for (const doc of data.docs) {
    if (doc.title.toLowerCase().includes(q) || doc.source.toLowerCase().includes(q)) {
      results.push({
        id: `search-doc-${doc.id}`,
        title: doc.title,
        subtitle: `${doc.source} · ${doc.chunks} chunks`,
        section: 'knowledge-base',
        sectionLabel: 'Knowledge Base',
      });
    }
  }

  for (const msg of data.messages) {
    if (msg.text.toLowerCase().includes(q)) {
      results.push({
        id: `search-msg-${msg.id}`,
        title: msg.text.slice(0, 52) + (msg.text.length > 52 ? '...' : ''),
        subtitle: `${msg.sender === 'miki' ? 'MIKI' : 'Operator'} · ${msg.timestamp}`,
        section: 'conversations',
        sectionLabel: 'Conversations',
      });
    }
  }

  return results.slice(0, 8);
}

/** Generates a gently drifting next telemetry snapshot for the mock Python bridge. */
export function stepMockTelemetry(prev: SystemTelemetry, seed: number): SystemTelemetry {
  const waveA = Math.sin(seed * 0.7) * 3.2;
  const waveB = Math.cos(seed * 0.45) * 1.8;
  const cpuPercent = clamp(Math.round(prev.cpuPercent + waveA * 0.65), 14, 78);
  const ramPercent = clamp(Math.round(prev.ramPercent + waveB * 0.45), 36, 82);
  const ramUsedGb = Number(((ramPercent / 100) * prev.ramTotalGb).toFixed(1));
  const gpuTempC = clamp(Math.round(48 + cpuPercent * 0.28 + Math.sin(seed * 0.3) * 2), 42, 76);
  const gpuUtilPercent = clamp(Math.round(18 + cpuPercent * 0.55), 8, 86);
  const networkMbps = clamp(Math.round(42 + Math.abs(Math.sin(seed * 0.5)) * 120), 12, 320);

  return {
    ...prev,
    cpuPercent,
    ramPercent,
    ramUsedGb,
    gpuTempC,
    gpuUtilPercent,
    networkMbps,
  };
}

/** Computes normalized SVG polyline points for the Memory Insights mini chart. */
export function buildLineChartPaths(
  points: number[],
  width: number,
  height: number,
  padding = 8
): { linePath: string; areaPath: string; coords: Array<{ x: number; y: number }> } {
  if (points.length === 0) {
    return { linePath: '', areaPath: '', coords: [] };
  }
  const minVal = Math.min(...points);
  const maxVal = Math.max(...points);
  const span = Math.max(maxVal - minVal, 1);
  const usableW = Math.max(width - padding * 2, 1);
  const usableH = Math.max(height - padding * 2, 1);

  const coords = points.map((val, idx) => {
    const x =
      points.length === 1
        ? width / 2
        : padding + (idx / (points.length - 1)) * usableW;
    const normalized = (val - minVal) / span;
    const y = padding + usableH - normalized * usableH;
    return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)) };
  });

  const linePath = coords
    .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
    .join(' ');
  const baseline = height - padding;
  const first = coords[0];
  const last = coords[coords.length - 1];
  const areaPath = `${linePath} L ${last.x} ${baseline} L ${first.x} ${baseline} Z`;

  return { linePath, areaPath, coords };
}

export function formatShortTime(date: Date): string {
  return date.toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatLogTime(date: Date): string {
  return date.toLocaleTimeString('en-US', {
    hour12: false,
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function generateMikiReply(input: string, contextSummary: { activeAgents: number; openTasks: number; primaryModel: string }): string {
  const lower = input.toLowerCase();
  if (lower.includes('security') || lower.includes('audit')) {
    return `জি বস, security sweep complete! No critical vulnerabilities detected; two HTTP header recommendations are queued in your Intel Feed.`;
  }
  if (lower.includes('task') || lower.includes('todo') || lower.includes('schedule')) {
    return `বস, You currently have ${contextSummary.openTasks} open tasks on your docket with ${contextSummary.activeAgents} agents running in parallel. একটু আগে SSL renewal check টা শেষ করলে শান্তিতে চা খেতে পারবেন!`;
  }
  if (lower.includes('memory') || lower.includes('remember')) {
    return `সব মনে রেখেছি বস — আমার মেমোরি খুব একটা দুর্বল না! Memory context is synced via ${contextSummary.primaryModel}.`;
  }
  if (lower.includes('summary') || lower.includes('brief')) {
    return `Daily briefing ready, Boss! System health is optimal, ${contextSummary.activeAgents} specialized agents are active, and ${contextSummary.openTasks} tasks remain open today. কোনো ক্রিটিক্যাল অ্যালার্ট নেই।`;
  }
  return `হয়ে যাবে বস! Routing your request through ${contextSummary.primaryModel} with ${contextSummary.activeAgents} active agents standing by. All local telemetry remains nominal.`;
}
