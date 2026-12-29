/**
 * MIKI Supabase Persistence Layer (Phase 2)
 * -----------------------------------------
 * Syncs Operator Profile, Memories, Agency/Project Knowledge Vault, Tasks,
 * and Generated Downloadable Files with the authenticated user's Supabase
 * tables (defined in supabase/migrations/001_miki_core.sql).
 *
 * Honest Fallback: If Supabase is unconfigured or the SQL migration hasn't
 * been run yet, functions return { ok: false, missingSchema } so the UI can
 * show a truthful "Local only" badge instead of pretending cloud sync works.
 */

import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';
import type {
  AuditLogEntry,
  CalendarEvent,
  ConversationMessage,
  GeneratedFile,
  KnowledgeDoc,
  MemoryEntry,
  OperatorProfile,
  TaskItem,
} from '../types/miki';
import { sanitizeExternalUrl } from './security';

export const STORAGE_KEY_OPERATOR_PROFILE = 'miki.operatorProfile.v1';
export const STORAGE_KEY_KNOWLEDGE_DOCS = 'miki.knowledgeDocs.v1';

export type SyncState = 'checking' | 'synced' | 'migration-needed' | 'local-only' | 'error';

export interface KnowledgeSearchMatch {
  doc: KnowledgeDoc;
  score: number;
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isUuid(value?: string): boolean {
  return typeof value === 'string' && UUID_RE.test(value);
}

export function isMissingTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { code?: string; message?: string };
  if (err.code === '42P01' || err.code === 'PGRST205') return true;
  const msg = (err.message ?? '').toLowerCase();
  return msg.includes('does not exist') || msg.includes('could not find the table');
}

export function estimateChunkCount(content?: string): number {
  const text = (content ?? '').trim();
  if (!text) return 1;
  return Math.max(1, Math.ceil(text.length / 450));
}

/**
 * Pure keyword/phrase search over Agency/Project Knowledge Vault entries
 * so voice and text agents can answer from stored project information.
 */
export function searchKnowledgeEntries(
  docs: KnowledgeDoc[],
  query: string,
  limit: number = 5
): KnowledgeSearchMatch[] {
  const qLower = query.toLowerCase().trim();
  if (!qLower || docs.length === 0) return [];

  const tokens = qLower
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);

  if (tokens.length === 0) return [];

  return docs
    .map((doc) => {
      const hay = [
        doc.title,
        doc.projectName ?? '',
        (doc.tags ?? []).join(' '),
        doc.content ?? '',
        doc.source,
      ]
        .join(' ')
        .toLowerCase();
      let score = 0;
      for (const token of tokens) {
        if (doc.title.toLowerCase().includes(token)) score += 3;
        else if ((doc.projectName ?? '').toLowerCase().includes(token)) score += 3;
        else if ((doc.tags ?? []).some((t) => t.toLowerCase().includes(token))) score += 2;
        else if (hay.includes(token)) score += 1;
      }
      return { doc, score };
    })
    .filter((m) => m.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/**
 * Validates operator avatar URL: permits safe https/http URLs or compact image data URLs.
 */
export function sanitizeAvatarUrl(raw?: string | null): string {
  const trimmed = raw?.trim() ?? '';
  if (!trimmed) return '';
  if (trimmed.startsWith('data:image/')) {
    return trimmed.length <= 250_000 ? trimmed : '';
  }
  if (trimmed.startsWith('./src/assets/') || trimmed.startsWith('/src/assets/')) {
    if (trimmed.includes('..')) return '';
    if (typeof window !== 'undefined' && window.location?.protocol === 'file:' && trimmed.startsWith('/')) return '.' + trimmed;
    return trimmed;
  }
  return sanitizeExternalUrl(trimmed) ?? '';
}

export function loadLocalOperatorProfile(fallbackAvatar: string): OperatorProfile {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_OPERATOR_PROFILE);
    if (!raw) return { displayName: 'Operator', avatarUrl: fallbackAvatar };
    const parsed = JSON.parse(raw) as Partial<OperatorProfile> | null;
    const displayName =
      typeof parsed?.displayName === 'string' && parsed.displayName.trim()
        ? parsed.displayName.trim().slice(0, 48)
        : 'Operator';
    const avatarUrl = sanitizeAvatarUrl(parsed?.avatarUrl) || fallbackAvatar;
    return { displayName, avatarUrl };
  } catch {
    return { displayName: 'Operator', avatarUrl: fallbackAvatar };
  }
}

export function saveLocalOperatorProfile(profile: OperatorProfile): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_OPERATOR_PROFILE, JSON.stringify(profile));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadLocalKnowledgeDocs(): KnowledgeDoc[] | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_KNOWLEDGE_DOCS);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as KnowledgeDoc[]) : null;
  } catch {
    return null;
  }
}

export function saveLocalKnowledgeDocs(docs: KnowledgeDoc[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_KNOWLEDGE_DOCS, JSON.stringify(docs));
  } catch {
    // Ignore storage quota errors
  }
}

export interface HydrateResult {
  syncState: SyncState;
  message?: string;
  profile?: Partial<OperatorProfile>;
  memories?: MemoryEntry[];
  knowledgeDocs?: KnowledgeDoc[];
  tasks?: TaskItem[];
  generatedFiles?: GeneratedFile[];
  calendarEvents?: CalendarEvent[];
  conversations?: ConversationMessage[];
  auditLogs?: AuditLogEntry[];
}

function formatDbTimestamp(iso?: string | null): string {
  if (!iso) return 'Saved';
  try {
    return new Date(iso).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
  } catch {
    return 'Saved';
  }
}

export async function hydrateUserWorkspaceFromSupabase(userId: string): Promise<HydrateResult> {
  if (!isSupabaseConfigured || !supabase || !userId) {
    return { syncState: 'local-only', message: 'Supabase not configured.' };
  }

  try {
    const [prefsRes, memRes, knowRes, taskRes, fileRes] = await Promise.all([
      supabase
        .from('user_preferences')
        .select('display_name, avatar_url')
        .eq('user_id', userId)
        .maybeSingle(),
      supabase
        .from('memories')
        .select('id, title, category, content, relevance, updated_at')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })
        .limit(100),
      supabase
        .from('knowledge_entries')
        .select('id, title, source, project_name, tags, content, source_url, chunks, status, updated_at')
        .eq('user_id', userId)
        .order('updated_at', { ascending: false })
        .limit(150),
      supabase
        .from('tasks')
        .select('id, title, category, priority, due_time, completed, assigned_agent')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(100),
      supabase
        .from('generated_files')
        .select('id, filename, mime_type, file_ext, source_agent, summary, content_text, size_bytes, created_at')
        .eq('user_id', userId)
        .order('created_at', { ascending: false })
        .limit(50),
    ]);

    const anyMissing = [prefsRes.error, memRes.error, knowRes.error, taskRes.error, fileRes.error].some(
      (err) => isMissingTableError(err)
    );
    if (anyMissing) {
      return {
        syncState: 'migration-needed',
        message: 'Run supabase/migrations/001_miki_core.sql in Supabase SQL Editor to enable cloud sync.',
      };
    }

    const firstErr = prefsRes.error || memRes.error || knowRes.error || taskRes.error || fileRes.error;
    if (firstErr) {
      return {
        syncState: 'error',
        message: firstErr.message || 'Unable to load workspace from Supabase.',
      };
    }

    const memories: MemoryEntry[] = (memRes.data ?? []).map((row) => ({
      id: String(row.id),
      title: String(row.title),
      category: (row.category as MemoryEntry['category']) || 'Project',
      content: String(row.content),
      relevance: Number(row.relevance ?? 90),
      updatedAt: formatDbTimestamp(row.updated_at as string | undefined),
    }));

    const knowledgeDocs: KnowledgeDoc[] = (knowRes.data ?? []).map((row) => ({
      id: String(row.id),
      title: String(row.title),
      source: (row.source as KnowledgeDoc['source']) || 'Note',
      projectName: (row.project_name as string | null) ?? undefined,
      tags: Array.isArray(row.tags) ? (row.tags as string[]) : [],
      content: String(row.content ?? ''),
      sourceUrl: (row.source_url as string | null) ?? undefined,
      chunks: Number(row.chunks ?? estimateChunkCount(String(row.content ?? ''))),
      status: (row.status as KnowledgeDoc['status']) || 'indexed',
      lastIndexed: formatDbTimestamp(row.updated_at as string | undefined),
    }));

    const tasks: TaskItem[] = (taskRes.data ?? []).map((row) => ({
      id: String(row.id),
      title: String(row.title),
      category: String(row.category ?? 'Operations'),
      priority: (row.priority as TaskItem['priority']) || 'medium',
      dueTime: String(row.due_time ?? '17:00'),
      completed: Boolean(row.completed),
      assignedAgent: String(row.assigned_agent ?? 'Task Agent'),
    }));

    const generatedFiles: GeneratedFile[] = (fileRes.data ?? []).map((row) => ({
      id: String(row.id),
      filename: String(row.filename),
      mimeType: String(row.mime_type ?? 'text/plain;charset=utf-8'),
      fileExt: String(row.file_ext ?? 'txt'),
      sourceAgent: String(row.source_agent ?? 'research'),
      summary: String(row.summary ?? ''),
      contentText: String(row.content_text ?? ''),
      sizeBytes: Number(row.size_bytes ?? 0),
      createdAt: formatDbTimestamp(row.created_at as string | undefined),
      storageBackend: 'supabase',
    }));

    const profile: Partial<OperatorProfile> | undefined = prefsRes.data
      ? {
          displayName: String(prefsRes.data.display_name || 'Operator'),
          avatarUrl: sanitizeAvatarUrl(prefsRes.data.avatar_url as string | null) || undefined,
        }
      : undefined;

    return {
      syncState: 'synced',
      profile,
      memories,
      knowledgeDocs,
      tasks,
      generatedFiles,
    };
  } catch (err) {
    return {
      syncState: 'error',
      message: err instanceof Error ? err.message : 'Supabase sync error.',
    };
  }
}

export async function upsertOperatorProfileDb(
  userId: string,
  profile: OperatorProfile
): Promise<boolean> {
  if (!supabase || !userId) return false;
  const { error } = await supabase.from('user_preferences').upsert(
    {
      user_id: userId,
      display_name: profile.displayName.trim().slice(0, 48) || 'Operator',
      avatar_url: sanitizeAvatarUrl(profile.avatarUrl) || null,
    },
    { onConflict: 'user_id' }
  );
  return !error;
}

export async function insertKnowledgeDocDb(
  userId: string,
  doc: Omit<KnowledgeDoc, 'id' | 'lastIndexed' | 'status'>
): Promise<KnowledgeDoc | null> {
  if (!supabase || !userId) return null;
  const { data, error } = await supabase
    .from('knowledge_entries')
    .insert({
      user_id: userId,
      title: doc.title.trim(),
      source: doc.source,
      project_name: doc.projectName?.trim() || null,
      tags: doc.tags ?? [],
      content: doc.content?.trim() ?? '',
      source_url: sanitizeExternalUrl(doc.sourceUrl) ?? null,
      chunks: doc.chunks || estimateChunkCount(doc.content),
      status: 'indexed',
    })
    .select('id, title, source, project_name, tags, content, source_url, chunks, status, updated_at')
    .single();
  if (error || !data) return null;
  return {
    id: String(data.id),
    title: String(data.title),
    source: (data.source as KnowledgeDoc['source']) || 'Note',
    projectName: (data.project_name as string | null) ?? undefined,
    tags: Array.isArray(data.tags) ? (data.tags as string[]) : [],
    content: String(data.content ?? ''),
    sourceUrl: (data.source_url as string | null) ?? undefined,
    chunks: Number(data.chunks ?? 1),
    status: 'indexed',
    lastIndexed: formatDbTimestamp(data.updated_at as string | undefined),
  };
}

export async function deleteKnowledgeDocDb(userId: string, docId: string): Promise<boolean> {
  if (!supabase || !userId || !isUuid(docId)) return false;
  const { error } = await supabase
    .from('knowledge_entries')
    .delete()
    .eq('user_id', userId)
    .eq('id', docId);
  return !error;
}

export async function insertMemoryDb(
  userId: string,
  mem: Omit<MemoryEntry, 'id' | 'updatedAt' | 'relevance'>
): Promise<MemoryEntry | null> {
  if (!supabase || !userId) return null;
  const { data, error } = await supabase
    .from('memories')
    .insert({
      user_id: userId,
      title: mem.title.trim(),
      category: mem.category,
      content: mem.content.trim(),
      relevance: 95,
    })
    .select('id, title, category, content, relevance, updated_at')
    .single();
  if (error || !data) return null;
  return {
    id: String(data.id),
    title: String(data.title),
    category: (data.category as MemoryEntry['category']) || 'Project',
    content: String(data.content),
    relevance: Number(data.relevance ?? 95),
    updatedAt: formatDbTimestamp(data.updated_at as string | undefined),
  };
}

export async function deleteMemoryDb(userId: string, memId: string): Promise<boolean> {
  if (!supabase || !userId || !isUuid(memId)) return false;
  const { error } = await supabase
    .from('memories')
    .delete()
    .eq('user_id', userId)
    .eq('id', memId);
  return !error;
}

export async function insertTaskDb(
  userId: string,
  task: Omit<TaskItem, 'id' | 'completed'>
): Promise<TaskItem | null> {
  if (!supabase || !userId) return null;
  const { data, error } = await supabase
    .from('tasks')
    .insert({
      user_id: userId,
      title: task.title.trim(),
      category: task.category,
      priority: task.priority,
      due_time: task.dueTime,
      completed: false,
      assigned_agent: task.assignedAgent,
    })
    .select('id, title, category, priority, due_time, completed, assigned_agent')
    .single();
  if (error || !data) return null;
  return {
    id: String(data.id),
    title: String(data.title),
    category: String(data.category),
    priority: (data.priority as TaskItem['priority']) || 'medium',
    dueTime: String(data.due_time),
    completed: Boolean(data.completed),
    assignedAgent: String(data.assigned_agent),
  };
}

export async function updateTaskCompletedDb(
  userId: string,
  taskId: string,
  completed: boolean
): Promise<boolean> {
  if (!supabase || !userId || !isUuid(taskId)) return false;
  const { error } = await supabase
    .from('tasks')
    .update({ completed })
    .eq('user_id', userId)
    .eq('id', taskId);
  return !error;
}

export async function deleteTaskDb(userId: string, taskId: string): Promise<boolean> {
  if (!supabase || !userId || !isUuid(taskId)) return false;
  const { error } = await supabase
    .from('tasks')
    .delete()
    .eq('user_id', userId)
    .eq('id', taskId);
  return !error;
}

export async function insertGeneratedFileDb(
  userId: string,
  file: GeneratedFile
): Promise<GeneratedFile | null> {
  if (!supabase || !userId) return null;
  const { data, error } = await supabase
    .from('generated_files')
    .insert({
      user_id: userId,
      filename: file.filename,
      mime_type: file.mimeType,
      file_ext: file.fileExt,
      source_agent: file.sourceAgent,
      summary: file.summary,
      content_text: file.contentText.slice(0, 250_000),
      size_bytes: file.sizeBytes,
    })
    .select('id, filename, mime_type, file_ext, source_agent, summary, content_text, size_bytes, created_at')
    .single();
  if (error || !data) return null;
  return {
    id: String(data.id),
    filename: String(data.filename),
    mimeType: String(data.mime_type),
    fileExt: String(data.file_ext),
    sourceAgent: String(data.source_agent),
    summary: String(data.summary),
    contentText: String(data.content_text ?? ''),
    sizeBytes: Number(data.size_bytes ?? 0),
    createdAt: formatDbTimestamp(data.created_at as string | undefined),
    storageBackend: 'supabase',
  };
}

export async function deleteGeneratedFileDb(userId: string, fileId: string): Promise<boolean> {
  if (!supabase || !userId || !isUuid(fileId)) return false;
  const { error } = await supabase
    .from('generated_files')
    .delete()
    .eq('user_id', userId)
    .eq('id', fileId);
  return !error;
}

interface ConversationRow {
  id: string;
  user_id: string;
  sender: 'operator' | 'miki';
  text: string;
  mode: 'voice' | 'text';
  model_used: string | null;
  created_at: string;
}

interface ConversationCache {
  messages: ConversationRow[];
  pending: ConversationRow[];
}

function readConversationCache(userId: string): ConversationCache {
  try {
    const value = JSON.parse(window.localStorage.getItem('miki.chat.' + userId) ?? 'null');
    if (value && Array.isArray(value.messages) && Array.isArray(value.pending)) return value;
  } catch { /* Storage can be unavailable in the renderer. */ }
  return { messages: [], pending: [] };
}

function writeConversationCache(userId: string, cache: ConversationCache) {
  try {
    window.localStorage.setItem('miki.chat.' + userId, JSON.stringify({
      messages: cache.messages.slice(-120), pending: cache.pending,
    }));
  } catch { /* The active chat remains in memory. */ }
}

const conversationFields = 'id, user_id, sender, text, mode, model_used, created_at';
const conversationSync = new Map<string, Promise<void>>();

function toConversation(row: ConversationRow): ConversationMessage {
  return {
    id: row.id, sender: row.sender, text: row.text, mode: row.mode,
    modelUsed: row.model_used ?? undefined, timestamp: formatDbTimestamp(row.created_at),
  };
}

export function loadCachedConversations(userId: string): ConversationMessage[] {
  const cache = readConversationCache(userId);
  const byId = new Map([...cache.messages, ...cache.pending].map((row) => [row.id, row]));
  return Array.from(byId.values()).sort((a, b) => a.created_at.localeCompare(b.created_at))
    .slice(-120).map(toConversation);
}

function flushConversationOutbox(userId: string): Promise<void> {
  const active = conversationSync.get(userId);
  if (active) return active;
  const client = supabase;
  if (!client) return Promise.resolve();
  const task = (async () => {
    for (;;) {
      const batch = readConversationCache(userId).pending.slice(0, 25);
      if (!batch.length) break;
      const { error } = await client.from('conversations')
        .upsert(batch, { onConflict: 'id', ignoreDuplicates: true });
      if (error) break;
      const acknowledged = new Set(batch.map((row) => row.id));
      const current = readConversationCache(userId);
      const combined = new Map([...current.messages, ...batch].map((row) => [row.id, row]));
      writeConversationCache(userId, {
        messages: Array.from(combined.values()).sort((a, b) => a.created_at.localeCompare(b.created_at)),
        pending: current.pending.filter((row) => !acknowledged.has(row.id)),
      });
      // If the browser disallows writes, leave the batch for the next sync attempt.
      if (readConversationCache(userId).pending.some((row) => acknowledged.has(row.id))) break;
    }
  })().catch(() => {}).finally(() => conversationSync.delete(userId));
  conversationSync.set(userId, task);
  return task;
}

export async function insertConversationMessageDb(
  userId: string,
  msg: Omit<ConversationMessage, 'id' | 'timestamp'>,
  id = crypto.randomUUID(),
): Promise<ConversationMessage | null> {
  if (!userId) return null;
  const row: ConversationRow = {
    id, user_id: userId, sender: msg.sender, text: msg.text.slice(0, 20_000),
    mode: msg.mode, model_used: msg.modelUsed ?? null, created_at: new Date().toISOString(),
  };
  const cache = readConversationCache(userId);
  writeConversationCache(userId, { ...cache, pending: [...cache.pending, row] });
  if (readConversationCache(userId).pending.some((entry) => entry.id === id)) {
    await flushConversationOutbox(userId);
  } else {
    // Private mode and full local storage can still use the live database.
    try {
      await supabase?.from('conversations').upsert(row, { onConflict: 'id', ignoreDuplicates: true });
    } catch { /* The active chat remains available in memory. */ }
  }
  return toConversation(row);
}

export async function loadConversationsDb(userId: string): Promise<ConversationMessage[] | null> {
  if (!supabase || !userId) return userId ? loadCachedConversations(userId) : null;
  await flushConversationOutbox(userId);
  const client = supabase;
  let query = await client.from('chat_messages').select(conversationFields).eq('user_id', userId)
    .eq('thread_id', 'default').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(120);
  if (isMissingTableError(query.error)) {
    query = await client.from('conversations').select(conversationFields).eq('user_id', userId)
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(120);
  }
  if (query.error || !query.data) return loadCachedConversations(userId);
  const current = readConversationCache(userId);
  writeConversationCache(userId, { ...current, messages: [...(query.data as ConversationRow[])].reverse() });
  const rows = new Map([...(query.data as ConversationRow[]), ...current.pending].map((row) => [row.id, row]));
  return Array.from(rows.values()).sort((a, b) => a.created_at.localeCompare(b.created_at)).slice(-120).map(toConversation);
}

export async function insertCalendarEventDb(
  userId: string,
  ev: Omit<CalendarEvent, 'id'>
): Promise<CalendarEvent | null> {
  if (!supabase || !userId) return null;
  const { data, error } = await supabase
    .from('calendar_events')
    .insert({
      user_id: userId,
      day_label: ev.day,
      event_time: ev.time,
      title: ev.title.trim(),
      event_type: ev.type,
      notes: ev.notes.trim(),
    })
    .select('id, day_label, event_time, title, event_type, notes')
    .single();
  if (error || !data) return null;
  return {
    id: String(data.id),
    day: String(data.day_label),
    time: String(data.event_time),
    title: String(data.title),
    type: (data.event_type as CalendarEvent['type']) || 'meeting',
    notes: String(data.notes ?? ''),
  };
}

export async function loadCalendarEventsDb(userId: string): Promise<CalendarEvent[] | null> {
  if (!supabase || !userId) return null;
  const { data, error } = await supabase
    .from('calendar_events')
    .select('id, day_label, event_time, title, event_type, notes')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error || !data) return null;
  return data.map((row) => ({
    id: String(row.id),
    day: String(row.day_label),
    time: String(row.event_time),
    title: String(row.title),
    type: (row.event_type as CalendarEvent['type']) || 'meeting',
    notes: String(row.notes ?? ''),
  }));
}

export async function insertAuditLogDb(
  userId: string,
  entry: AuditLogEntry
): Promise<AuditLogEntry | null> {
  if (!supabase || !userId) return null;
  const { data, error } = await supabase
    .from('action_audit_logs')
    .insert({
      user_id: userId,
      actor: entry.actor,
      action_type: entry.actionType,
      risk_level: entry.riskLevel,
      approval_status: entry.approvalStatus,
      target: entry.target.slice(0, 240),
      model_used: entry.modelUsed ?? null,
      outcome: entry.outcome,
      details: entry.details ?? {},
    })
    .select('id, actor, action_type, risk_level, approval_status, target, model_used, outcome, details, created_at')
    .single();
  if (error || !data) return null;
  return {
    id: String(data.id),
    actor: String(data.actor),
    actionType: String(data.action_type),
    riskLevel: (data.risk_level as AuditLogEntry['riskLevel']) || 'low',
    approvalStatus: (data.approval_status as AuditLogEntry['approvalStatus']) || 'auto',
    target: String(data.target ?? ''),
    modelUsed: (data.model_used as string | null) ?? undefined,
    outcome: (data.outcome as AuditLogEntry['outcome']) || 'info',
    details: (data.details as AuditLogEntry['details']) ?? undefined,
    createdAt: formatDbTimestamp(data.created_at as string | undefined),
    storageBackend: 'supabase',
  };
}

export async function loadAuditLogsDb(userId: string): Promise<AuditLogEntry[] | null> {
  if (!supabase || !userId) return null;
  const { data, error } = await supabase
    .from('action_audit_logs')
    .select('id, actor, action_type, risk_level, approval_status, target, model_used, outcome, details, created_at')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(150);
  if (error || !data) return null;
  return data.map((row) => ({
    id: String(row.id),
    actor: String(row.actor),
    actionType: String(row.action_type),
    riskLevel: (row.risk_level as AuditLogEntry['riskLevel']) || 'low',
    approvalStatus: (row.approval_status as AuditLogEntry['approvalStatus']) || 'auto',
    target: String(row.target ?? ''),
    modelUsed: (row.model_used as string | null) ?? undefined,
    outcome: (row.outcome as AuditLogEntry['outcome']) || 'info',
    details: (row.details as AuditLogEntry['details']) ?? undefined,
    createdAt: formatDbTimestamp(row.created_at as string | undefined),
    storageBackend: 'supabase',
  }));
}

