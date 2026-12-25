/**
 * MIKI Approval Gate & Action Audit Trail (Phase 3)
 * -------------------------------------------------
 * Pure logic for classifying risky actions, managing time-bound Operator
 * approval prompts, redacting sensitive values, and producing real audit logs
 * aligned with public.action_audit_logs in Supabase.
 */

import type {
  ApprovalRequest,
  ApprovalStatus,
  AuditLogEntry,
  RiskLevel,
} from '../types/miki';
import { escapeCsvCell } from './fileArtifacts';
import { redactSecrets } from './security';

export const DEFAULT_APPROVAL_TTL_MS = 60_000;
export const STORAGE_KEY_AUDIT_LOGS = 'miki.auditLogs.v1';
export const MAX_LOCAL_AUDIT_LOGS = 200;

const HIGH_RISK_ACTIONS = new Set([
  'delete_file',
  'remove_file',
  'rm',
  'format_disk',
  'shutdown',
  'reboot',
  'restart',
  'sleep',
  'delete_item',
  'kill_process',
  'run_command',
  'terminal_exec',
  'send_email',
  'send_message',
  'delete_all',
  'wipe_memory',
  'clear_vault',
  'git_push',
  'docker_rm',
  'registry_edit',
]);

const MEDIUM_RISK_ACTIONS = new Set([
  'write_file',
  'organize_folder',
  'rename_item',
  'move_item',
  'copy_item',
  'create_folder',
  'move_file',
  'rename_file',
  'install_package',
  'close_app',
  'close_browser',
  'git_commit',
  'docker_restart',
  'schedule_job',
]);

const HIGH_RISK_TARGET_RE =
  /\b(rm\s+-rf|del\s+\/[fsq]|format\s+[a-z]:|shutdown|taskkill|drop\s+table|sudo\s+|powershell\s+-enc)\b/i;

export function classifyActionRisk(actionType: string, target: string = ''): RiskLevel {
  const normalizedAction = actionType.trim().toLowerCase().replace(/[\s-]+/g, '_');
  const combined = `${normalizedAction} ${target}`;
  if (HIGH_RISK_ACTIONS.has(normalizedAction) || HIGH_RISK_TARGET_RE.test(combined)) {
    return 'high';
  }
  if (MEDIUM_RISK_ACTIONS.has(normalizedAction)) {
    return 'medium';
  }
  return 'low';
}

/**
 * Classifies hybrid remote/local tool calls by inspecting both toolName and payload.action
 * so mutating/GUI/terminal operations cannot bypass the Operator Approval Gate.
 */
export function classifyDeviceCommandRisk(
  toolName: string,
  payload: Record<string, unknown> = {}
): RiskLevel {
  const tool = toolName.trim().toLowerCase();
  const action = typeof payload.action === 'string' ? payload.action.trim().toLowerCase() : '';
  const target =
    typeof payload.target === 'string'
      ? payload.target
      : typeof payload.filename === 'string'
        ? payload.filename
        : typeof payload.text === 'string'
          ? payload.text
          : '';

  if (HIGH_RISK_TARGET_RE.test(`${tool} ${action} ${target}`)) {
    return 'high';
  }

  if (tool === 'start_pc_video') return 'medium';
  if (tool === 'control_pc_app_and_terminal') {
    if (action === 'run_command') return 'medium';
    if (action === 'close_app' || action === 'kill_process') return 'high';
    return 'low';
  }

  if (tool === 'control_mouse_keyboard_screen') {
    if (action === 'screenshot') return 'low';
    return 'medium';
  }

  if (tool === 'manage_local_files_and_docs') {
    if (action === 'delete' || action === 'remove') return 'high';
    if (action === 'read') return 'medium';
    if (action === 'write' || action === 'move' || action === 'rename') return 'medium';
    return 'low';
  }

  return classifyActionRisk(toolName, `${action} ${target}`);
}

export function requiresOperatorApproval(riskLevel: RiskLevel): boolean {
  return riskLevel === 'high' || riskLevel === 'medium';
}

export function createApprovalRequest(input: {
  actor: string;
  actionType: string;
  target: string;
  summary: string;
  nowMs?: number;
  ttlMs?: number;
  riskLevel?: RiskLevel;
}): ApprovalRequest {
  const nowMs = input.nowMs ?? Date.now();
  const ttlMs = Math.max(10_000, input.ttlMs ?? DEFAULT_APPROVAL_TTL_MS);
  const safeTarget = redactSecrets(input.target).redacted.slice(0, 240);
  const safeSummary = redactSecrets(input.summary).redacted.slice(0, 320);
  const riskLevel = input.riskLevel ?? classifyActionRisk(input.actionType, input.target);

  return {
    id: `apr-${nowMs}-${Math.random().toString(36).slice(2, 8)}`,
    actor: input.actor.trim() || 'agent',
    actionType: input.actionType.trim() || 'unknown_action',
    riskLevel,
    target: safeTarget,
    summary: safeSummary,
    createdAtMs: nowMs,
    expiresAtMs: nowMs + ttlMs,
    status: 'pending',
  };
}

export function isApprovalExpired(req: ApprovalRequest, nowMs: number = Date.now()): boolean {
  return req.status === 'pending' && nowMs >= req.expiresAtMs;
}

export function resolveApprovalStatus(
  req: ApprovalRequest,
  decision: 'approved' | 'denied',
  nowMs: number = Date.now()
): ApprovalStatus {
  if (req.status !== 'pending') return req.status;
  if (nowMs >= req.expiresAtMs) return 'expired';
  return decision;
}

export function buildAuditLogEntry(input: {
  actor: string;
  actionType: string;
  riskLevel?: RiskLevel;
  approvalStatus?: ApprovalStatus;
  target: string;
  modelUsed?: string;
  outcome: AuditLogEntry['outcome'];
  details?: Record<string, string | number | boolean>;
  storageBackend?: 'supabase' | 'local';
  now?: Date;
}): AuditLogEntry {
  const now = input.now ?? new Date();
  const riskLevel = input.riskLevel ?? classifyActionRisk(input.actionType, input.target);
  const safeTarget = redactSecrets(input.target).redacted.slice(0, 240);

  return {
    id: `aud-${now.getTime()}-${Math.random().toString(36).slice(2, 8)}`,
    actor: input.actor.trim() || 'operator',
    actionType: input.actionType.trim() || 'event',
    riskLevel,
    approvalStatus: input.approvalStatus ?? 'auto',
    target: safeTarget,
    modelUsed: input.modelUsed?.trim() || undefined,
    outcome: input.outcome,
    details: input.details,
    createdAt: now.toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }),
    storageBackend: input.storageBackend ?? 'local',
  };
}

export function buildAuditLogsCsv(entries: AuditLogEntry[]): string {
  const header = [
    'Timestamp',
    'Actor',
    'Action',
    'Risk',
    'Approval',
    'Outcome',
    'Target',
    'Model',
    'Storage',
  ]
    .map(escapeCsvCell)
    .join(',');

  const rows = entries.map((e) =>
    [
      e.createdAt,
      e.actor,
      e.actionType,
      e.riskLevel,
      e.approvalStatus,
      e.outcome,
      e.target,
      e.modelUsed ?? '',
      e.storageBackend ?? 'local',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return [header, ...rows].join('\n');
}

export function loadLocalAuditLogs(): AuditLogEntry[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_AUDIT_LOGS);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as AuditLogEntry[]).slice(0, MAX_LOCAL_AUDIT_LOGS) : [];
  } catch {
    return [];
  }
}

export function saveLocalAuditLogs(entries: AuditLogEntry[]): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY_AUDIT_LOGS,
      JSON.stringify(entries.slice(0, MAX_LOCAL_AUDIT_LOGS))
    );
  } catch {
    // Ignore storage quota errors
  }
}
