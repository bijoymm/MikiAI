import { supabase } from '../lib/supabaseClient';
import type { DesktopMcpConfig, McpExecution } from '../types/mikiDesktop';

const encoder = new TextEncoder();
const decoder = new TextDecoder();
const encode = (buffer: Uint8Array) => btoa(Array.from(buffer, (byte) => String.fromCharCode(byte)).join(''));
const decode = (text: string) => Uint8Array.from(atob(text), (byte) => byte.charCodeAt(0));
interface Envelope { version: 1; salt: string; iv: string; ciphertext: string }

async function keyFor(passphrase: string, salt: Uint8Array<ArrayBuffer>) {
  if (passphrase.length < 12) throw new Error('Enter a sync passphrase of at least 12 characters.');
  const material = await crypto.subtle.importKey('raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: 600000, hash: 'SHA-256' },
    material, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function seal(value: unknown, passphrase: string, context: string): Promise<Envelope> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFor(passphrase, salt);
  const ciphertext = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: encoder.encode(context) },
    key, encoder.encode(JSON.stringify(value)));
  return { version: 1, salt: encode(salt), iv: encode(iv), ciphertext: encode(new Uint8Array(ciphertext)) };
}

async function unseal<T>(value: Envelope, passphrase: string, context: string): Promise<T> {
  if (value.version !== 1) throw new Error('Unsupported encrypted data version.');
  const key = await keyFor(passphrase, decode(value.salt));
  const plaintext = await crypto.subtle.decrypt({
    name: 'AES-GCM', iv: decode(value.iv), additionalData: encoder.encode(context),
  }, key, decode(value.ciphertext));
  return JSON.parse(decoder.decode(plaintext)) as T;
}

async function sessionClient() {
  if (!supabase) throw new Error('Supabase is unavailable.');
  const { data } = await supabase.auth.getSession();
  const user = data.session?.user;
  if (!user) throw new Error('Sign in to use Supabase sync.');
  return { client: supabase, userId: user.id };
}

export async function syncMcpProfile(profile: DesktopMcpConfig, passphrase: string) {
  const { client, userId } = await sessionClient();
  const { id, command, args, env, headers, transport = 'stdio', url, timeoutMs, allowLocal } = profile;
  const encrypted = await seal({ command, args, env, url, headers }, passphrase, userId + ':profile:' + id);
  const { error } = await client.from('mcp_servers').upsert({
    user_id: userId, server_id: id, config: { transport, timeoutMs, allowLocal },
    secrets_encrypted: encrypted,
    updated_at: new Date().toISOString(),
  }, { onConflict: 'user_id,server_id', defaultToNull: false });
  if (error) throw new Error('Cloud registry could not be saved.');
}

export async function loadMcpProfiles(passphrase: string): Promise<DesktopMcpConfig[]> {
  const { client, userId } = await sessionClient();
  const { data, error } = await client.from('mcp_servers').select('server_id,config,secrets_encrypted')
    .eq('user_id', userId).limit(32);
  if (error) throw new Error('Cloud registry is unavailable.');
  return Promise.all((data ?? []).map(async (row) => {
    const { transport, timeoutMs, allowLocal } = row.config as DesktopMcpConfig;
    return {
      id: row.server_id, transport, timeoutMs, allowLocal, command: '', args: [], enabled: false,
      ...(await unseal<Partial<Pick<DesktopMcpConfig, 'command' | 'args' | 'env' | 'url' | 'headers'>>>(row.secrets_encrypted,
        passphrase, userId + ':profile:' + row.server_id)),
    };
  }));
}

export async function deleteMcpProfile(id: string) {
  const { client, userId } = await sessionClient();
  const { error } = await client.from('mcp_servers').delete().eq('user_id', userId).eq('server_id', id);
  if (error) throw new Error('Cloud profile could not be removed.');
}

export interface McpCloudJob {
  id: string;
  server_id: string;
  tool: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
}

export async function queueMcpJob(serverId: string, tool: string, args: Record<string, unknown>, passphrase: string) {
  const { client, userId } = await sessionClient();
  const id = crypto.randomUUID();
  const encrypted = await seal(args, passphrase, userId + ':job:' + id + ':' + serverId + ':' + tool);
  const { error } = await client.from('mcp_background_jobs').insert({
    user_id: userId, id, server_id: serverId, tool, payload_encrypted: encrypted,
  });
  if (error) throw new Error('Cloud queue is unavailable.');
}

export async function watchMcpJobs(onChange: () => void) {
  const { client, userId } = await sessionClient();
  const channel = client.channel('mcp-jobs-' + crypto.randomUUID()).on('postgres_changes', {
    event: '*', schema: 'public', table: 'mcp_background_jobs', filter: 'user_id=eq.' + userId,
  }, onChange).subscribe();
  return () => { void client.removeChannel(channel); };
}

export async function loadMcpJobs(): Promise<McpCloudJob[]> {
  const { client, userId } = await sessionClient();
  const { data, error } = await client.from('mcp_background_jobs').select('id,server_id,tool,status')
    .eq('user_id', userId).order('created_at', { ascending: false }).limit(50);
  if (error) throw new Error('Cloud queue is unavailable.');
  return data ?? [];
}

export async function runQueuedMcpJob(job: McpCloudJob, passphrase: string,
  execute: (args: Record<string, unknown>) => Promise<boolean>) {
  const { client, userId } = await sessionClient();
  const { data, error } = await client.from('mcp_background_jobs').select('payload_encrypted')
    .eq('user_id', userId).eq('id', job.id).eq('status', 'queued').maybeSingle();
  if (error || !data) throw new Error('Queued job is unavailable.');
  const args = await unseal<Record<string, unknown>>(data.payload_encrypted, passphrase,
    userId + ':job:' + job.id + ':' + job.server_id + ':' + job.tool);
  const lease = await client.rpc('claim_mcp_job', { target: job.id }).maybeSingle<{ claim_token: string }>();
  if (lease.error || !lease.data) throw new Error('This job was already claimed.');
  let status = 'failed';
  try {
    if (await execute(args)) status = 'succeeded';
  } finally {
    const result = await client.from('mcp_background_jobs').update({ status, finished_at: new Date().toISOString() })
      .eq('user_id', userId).eq('id', job.id).eq('claim_token', lease.data.claim_token).eq('status', 'running');
    if (result.error) throw new Error('Could not finalize the claimed job.');
  }
}

export async function syncMcpAudit(executions: McpExecution[]) {
  const { client, userId } = await sessionClient();
  const final = executions.filter((entry) => entry.durationMs !== undefined);
  if (!final.length) return;
  const { error } = await client.from('mcp_audit_logs').upsert(final.map((entry) => ({
    id: entry.id, user_id: userId, server_id: entry.serverId, tool: entry.name, risk: entry.risk,
    approval: entry.approval, status: entry.status, duration_ms: entry.durationMs,
    summary: entry.status + ' after ' + entry.attempt + ' attempt(s)',
    created_at: new Date(entry.startedAt).toISOString(),
  })), { onConflict: 'user_id,id', ignoreDuplicates: true });
  if (error) throw new Error('Cloud audit sync is unavailable.');
}
