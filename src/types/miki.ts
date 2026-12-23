/**
 * Core domain types for the MIKI AI Command Center.
 * Designed so Supabase rows, local Python WebSocket telemetry,
 * Ollama 14B responses, and Gemini Live events can drop right in.
 */

export type NavSection =
  | 'command-center'
  | 'ai-core'
  | 'agents'
  | 'tasks'
  | 'calendar'
  | 'memory'
  | 'conversations'
  | 'knowledge-base'
  | 'tools-skills'
  | 'workflows'
  | 'video-studio';

export type VoiceState = 'idle' | 'listening' | 'thinking' | 'speaking';

export type LogSeverity = 'INFO' | 'WARN' | 'OK';

export type AgentStatus = 'active' | 'standby';

export interface IntelligenceLog {
  id: string;
  timestamp: string;
  severity: LogSeverity;
  source: string;
  message: string;
  read?: boolean;
}

export interface AgentInfo {
  id: string;
  name: string;
  role: string;
  status: AgentStatus;
  currentTask: string;
  latencyMs: number;
  tasksCompleted: number;
  waveSeed: number;
}

export interface MissionItem {
  id: string;
  time: string;
  title: string;
  agent: string;
  status: 'completed' | 'in-progress' | 'scheduled';
}

export interface SystemTelemetry {
  cpuPercent: number;
  ramPercent: number;
  ramUsedGb: number;
  ramTotalGb: number;
  diskPercent: number;
  diskUsedGb: number;
  diskTotalGb: number;
  gpuName: string;
  gpuTempC: number;
  gpuUtilPercent: number;
  networkMbps: number;
}

export interface MemoryGrowthPoint {
  label: string;
  memories: number;
  contextTokensK: number;
}

export interface LlmProvider {
  id: string;
  name: string;
  host: 'Local' | 'Cloud' | 'Hybrid';
  status: 'connected' | 'standby' | 'latency' | 'offline';
  latencyMs: number;
  contextWindow: string;
  isPrimary: boolean;
  roleLabel?: string;
}

export interface TaskItem {
  id: string;
  title: string;
  category: string;
  priority: 'high' | 'medium' | 'low';
  dueTime: string;
  completed: boolean;
  assignedAgent: string;
}

export interface CalendarEvent {
  id: string;
  day: string;
  time: string;
  title: string;
  type: 'meeting' | 'automation' | 'focus' | 'reminder';
  notes: string;
}

export interface MemoryEntry {
  id: string;
  title: string;
  category: 'Preference' | 'Project' | 'Contact' | 'System' | 'Research';
  content: string;
  updatedAt: string;
  relevance: number;
}

export interface ConversationMessage {
  id: string;
  sender: 'operator' | 'miki';
  text: string;
  timestamp: string;
  mode: 'voice' | 'text';
  modelUsed?: string;
}

export interface KnowledgeDoc {
  id: string;
  title: string;
  source: 'Drive' | 'Local MD' | 'PDF' | 'Web' | 'Note' | 'Project';
  chunks: number;
  lastIndexed: string;
  status: 'indexed' | 'syncing';
  content?: string;
  projectName?: string;
  tags?: string[];
  sourceUrl?: string;
}

export interface GeneratedFile {
  id: string;
  filename: string;
  mimeType: string;
  fileExt: string;
  sourceAgent: string;
  summary: string;
  contentText: string;
  sizeBytes: number;
  createdAt: string;
  storageBackend?: 'supabase' | 'local';
}

export interface OperatorProfile {
  displayName: string;
  avatarUrl: string;
}

export interface ToolSkill {
  id: string;
  name: string;
  category: string;
  description: string;
  enabled: boolean;
  endpointHint: string;
}

export interface WorkflowPipeline {
  id: string;
  name: string;
  trigger: string;
  steps: string[];
  active: boolean;
  lastRun: string;
  runsToday: number;
}

export interface SearchResultItem {
  id: string;
  title: string;
  subtitle: string;
  section: NavSection;
  sectionLabel: string;
}

export interface MikiQuickCommand {
  id: 'security-audit' | 'sync-drive' | 'open-folder' | 'daily-summary';
  label: string;
  subtitle: string;
  severity: LogSeverity;
  requiresLocalPc?: boolean;
}

export type RiskLevel = 'low' | 'medium' | 'high';

export type ApprovalStatus = 'auto' | 'pending' | 'approved' | 'denied' | 'expired';

export interface ApprovalRequest {
  id: string;
  actor: string;
  actionType: string;
  riskLevel: RiskLevel;
  target: string;
  summary: string;
  createdAtMs: number;
  expiresAtMs: number;
  status: ApprovalStatus;
}

export interface AuditLogEntry {
  id: string;
  actor: string;
  actionType: string;
  riskLevel: RiskLevel;
  approvalStatus: ApprovalStatus;
  target: string;
  modelUsed?: string;
  outcome: 'ok' | 'warn' | 'error' | 'info';
  details?: Record<string, string | number | boolean>;
  createdAt: string;
  storageBackend?: 'supabase' | 'local';
}

export interface ModelUsageEntry {
  id: string;
  providerId: string;
  providerLabel: string;
  promptChars: number;
  latencyMs: number;
  ok: boolean;
  error?: string;
  timestamp: string;
}

export interface WorkflowStepResult {
  step: string;
  status: 'pending' | 'running' | 'done' | 'blocked' | 'failed';
  output: string;
  durationMs: number;
}

export interface ScheduledJob {
  id: string;
  name: string;
  intervalMinutes: number;
  action: 'live-trends-brief' | 'vault-audit' | 'bridge-health' | 'daily-summary';
  enabled: boolean;
  lastRun?: string;
  nextRunAtMs: number;
}

