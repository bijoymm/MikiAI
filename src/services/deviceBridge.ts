/**
 * MIKI Supabase Realtime Remote Device Bridge
 * -------------------------------------------
 * Allows Web (miki.mavxon.com) and Android (.apk) to send real PC commands
 * via Supabase `device_commands` while the Windows Desktop (.exe) listens in
 * real time, executes safely through Electron IPC + Approval Gate, and writes
 * live status/output back.
 */

import { isSupabaseConfigured, supabase } from '../lib/supabaseClient';
import type { RiskLevel } from '../types/miki';
import { classifyActionRisk } from './approvalGate';
import { isMissingTableError } from './supabaseStore';

export const HEARTBEAT_STALE_MS = 45_000;

export type DeviceCommandStatus = 'queued' | 'running' | 'completed' | 'failed' | 'denied';

export interface DeviceCommandRow {
  id: string;
  userId: string;
  targetDevice: 'home' | 'office';
  sourcePlatform: string;
  toolName: string;
  payload: Record<string, unknown>;
  riskLevel: RiskLevel;
  status: DeviceCommandStatus;
  resultOutput?: string;
  createdAt: string;
}

export interface DeviceHeartbeatRow {
  deviceId: 'home' | 'office' | 'mobile' | 'web';
  platform: string;
  hostname?: string;
  telemetry?: Record<string, unknown>;
  lastSeenAt: string;
}

export function isDeviceHeartbeatFresh(
  lastSeenIso?: string | null,
  nowMs: number = Date.now(),
  staleMs: number = HEARTBEAT_STALE_MS
): boolean {
  if (!lastSeenIso) return false;
  const parsed = Date.parse(lastSeenIso);
  if (!Number.isFinite(parsed)) return false;
  return nowMs - parsed <= staleMs;
}

export function normalizeDeviceCommandRow(row: Record<string, unknown>): DeviceCommandRow {
  return {
    id: String(row.id ?? ''),
    userId: String(row.user_id ?? ''),
    targetDevice: row.target_device === 'home' ? 'home' : 'office',
    sourcePlatform: String(row.source_platform ?? 'web-browser'),
    toolName: String(row.tool_name ?? ''),
    payload:
      row.payload && typeof row.payload === 'object'
        ? (row.payload as Record<string, unknown>)
        : {},
    riskLevel:
      row.risk_level === 'high' || row.risk_level === 'medium' ? row.risk_level : 'low',
    status:
      row.status === 'running' ||
      row.status === 'completed' ||
      row.status === 'failed' ||
      row.status === 'denied'
        ? row.status
        : 'queued',
    resultOutput: typeof row.result_output === 'string' ? row.result_output : undefined,
    createdAt: String(row.created_at ?? new Date().toISOString()),
  };
}

export async function publishDeviceHeartbeat(input: {
  userId: string;
  deviceId: 'home' | 'office';
  platform: string;
  hostname?: string;
  telemetry?: Record<string, unknown>;
}): Promise<{ ok: boolean; missingSchema?: boolean }> {
  if (!isSupabaseConfigured || !supabase || !input.userId) return { ok: false };
  const { error } = await supabase.from('device_heartbeats').upsert(
    {
      user_id: input.userId,
      device_id: input.deviceId,
      platform: input.platform,
      hostname: input.hostname ?? null,
      telemetry: input.telemetry ?? {},
      last_seen_at: new Date().toISOString(),
    },
    { onConflict: 'user_id,device_id' }
  );
  if (error) {
    return { ok: false, missingSchema: isMissingTableError(error) };
  }
  return { ok: true };
}

export async function enqueueRemoteDeviceCommand(input: {
  userId: string;
  targetDevice: 'home' | 'office';
  sourcePlatform: string;
  toolName: string;
  payload: Record<string, unknown>;
}): Promise<{ ok: true; command: DeviceCommandRow } | { ok: false; missingSchema?: boolean; error: string }> {
  if (!isSupabaseConfigured || !supabase || !input.userId) {
    return { ok: false, error: 'Supabase not configured.' };
  }
  const targetStr = JSON.stringify(input.payload).slice(0, 200);
  const riskLevel = classifyActionRisk(input.toolName, targetStr);
  const { data, error } = await supabase
    .from('device_commands')
    .insert({
      user_id: input.userId,
      target_device: input.targetDevice,
      source_platform: input.sourcePlatform,
      tool_name: input.toolName,
      payload: input.payload,
      risk_level: riskLevel,
      status: 'queued',
    })
    .select('*')
    .single();
  if (error || !data) {
    return {
      ok: false,
      missingSchema: isMissingTableError(error),
      error: error?.message || 'Could not queue remote command.',
    };
  }
  return { ok: true, command: normalizeDeviceCommandRow(data as Record<string, unknown>) };
}

export async function updateDeviceCommandStatus(
  userId: string,
  commandId: string,
  status: DeviceCommandStatus,
  resultOutput?: string
): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase || !userId || !commandId) return false;
  const { error } = await supabase
    .from('device_commands')
    .update({
      status,
      result_output: resultOutput ? resultOutput.slice(0, 8000) : null,
    })
    .eq('user_id', userId)
    .eq('id', commandId);
  return !error;
}

export async function fetchDeviceHeartbeats(
  userId: string
): Promise<{ ok: boolean; missingSchema?: boolean; heartbeats: DeviceHeartbeatRow[] }> {
  if (!isSupabaseConfigured || !supabase || !userId) {
    return { ok: false, heartbeats: [] };
  }
  const { data, error } = await supabase
    .from('device_heartbeats')
    .select('device_id, platform, hostname, telemetry, last_seen_at')
    .eq('user_id', userId);
  if (error) {
    return { ok: false, missingSchema: isMissingTableError(error), heartbeats: [] };
  }
  return {
    ok: true,
    heartbeats: (data ?? []).map((row) => ({
      deviceId: (row.device_id as DeviceHeartbeatRow['deviceId']) || 'office',
      platform: String(row.platform ?? 'desktop-electron'),
      hostname: typeof row.hostname === 'string' ? row.hostname : undefined,
      telemetry:
        row.telemetry && typeof row.telemetry === 'object'
          ? (row.telemetry as Record<string, unknown>)
          : undefined,
      lastSeenAt: String(row.last_seen_at ?? ''),
    })),
  };
}

export function subscribeDeviceRealtime(
  userId: string,
  callbacks: {
    onCommand?: (cmd: DeviceCommandRow, eventType: 'INSERT' | 'UPDATE') => void;
    onHeartbeat?: (hb: DeviceHeartbeatRow) => void;
  }
): () => void {
  if (!isSupabaseConfigured || !supabase || !userId) {
    return () => {};
  }

  const channel = supabase
    .channel(`miki-device-bridge-${userId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'device_commands', filter: `user_id=eq.${userId}` },
      (payload) => {
        if (payload.eventType === 'DELETE') return;
        const row = payload.new as Record<string, unknown> | undefined;
        if (!row) return;
        callbacks.onCommand?.(
          normalizeDeviceCommandRow(row),
          payload.eventType === 'INSERT' ? 'INSERT' : 'UPDATE'
        );
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'device_heartbeats', filter: `user_id=eq.${userId}` },
      (payload) => {
        const row = payload.new as Record<string, unknown> | undefined;
        if (!row) return;
        callbacks.onHeartbeat?.({
          deviceId: (row.device_id as DeviceHeartbeatRow['deviceId']) || 'office',
          platform: String(row.platform ?? 'desktop-electron'),
          hostname: typeof row.hostname === 'string' ? row.hostname : undefined,
          telemetry:
            row.telemetry && typeof row.telemetry === 'object'
              ? (row.telemetry as Record<string, unknown>)
              : undefined,
          lastSeenAt: String(row.last_seen_at ?? ''),
        });
      }
    )
    .subscribe();

  return () => {
    void supabase?.removeChannel(channel);
  };
}
