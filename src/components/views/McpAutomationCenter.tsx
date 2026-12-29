import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  AutomationEngine, AutomationEngineStatus, DesktopMcpConfig, DesktopMcpServer, McpExecution, McpTransport,
} from '../../types/mikiDesktop';
import { supabase } from '../../lib/supabaseClient';
import { RemoteMcpClient, validateRemoteMcp } from '../../services/mcpHttpClient';
import {
  deleteMcpProfile, loadMcpJobs, loadMcpProfiles, queueMcpJob, runQueuedMcpJob, syncMcpAudit, syncMcpProfile, watchMcpJobs,
  type McpCloudJob,
} from '../../services/mcpCloudStore';

const INPUT = 'w-full rounded-lg border border-slate-700 bg-slate-950/70 px-3 py-2 text-sm text-slate-100';
const BUTTON = 'rounded-lg border border-sky-400/30 px-3 py-2 text-xs font-medium text-sky-200 disabled:opacity-50';
const PANEL = 'space-y-2 rounded-lg border border-slate-700 p-3';
const TABS = ['Dashboard', 'Server Manager', 'Tool Explorer', 'Approval Center', 'Execution Monitor'] as const;
const ENGINES: AutomationEngine[] = ['n8n', 'node-red'];
const PRESETS: Record<string, Partial<DesktopMcpConfig>> = {
  Playwright: { id: 'browser', transport: 'stdio', command: 'npx', args: ['-y', '@playwright/mcp@latest', '--headless', '--isolated'] },
  Crawl4AI: { id: 'crawl4ai', transport: 'crawl4ai' },
  n8n: { id: 'n8n', transport: 'http', url: 'http://localhost:5678/mcp-server/http', allowLocal: true },
  'n8n MCP trigger (SSE)': { id: 'n8n-trigger', transport: 'sse', url: 'http://localhost:5678/mcp/workflow/sse', allowLocal: true },
  'n8n webhook': { id: 'n8n-webhook', transport: 'webhook', url: 'http://localhost:5678/webhook/workflow', allowLocal: true },
  'Node-RED': { id: 'node-red', transport: 'webhook', url: 'http://localhost:1880/workflow', allowLocal: true },
  Browserless: { id: 'browserless', transport: 'browserless', url: 'http://localhost:3000/content', allowLocal: true },
};
const blankDraft = (desktop: boolean) => ({
  id: '', transport: (desktop ? 'stdio' : 'http') as McpTransport,
  command: '', args: '', url: '', credentials: '', allowLocal: false, timeout: '60000',
});

function configOf(server: DesktopMcpConfig): DesktopMcpConfig {
  const { id, command, args, url, transport, enabled, timeoutMs, allowLocal, headers, env } = server;
  return { id, command, args, url, transport, enabled, timeoutMs, allowLocal, headers, env };
}

function objectJson(text: string): Record<string, unknown> {
  const data = JSON.parse(text || '{}');
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Enter a JSON object.');
  return data;
}

function statusLabel(status: DesktopMcpServer['status']) {
  return status === 'connected' ? 'Connected' : status === 'connecting' ? 'Connecting' : 'Standby / Offline';
}

export function McpAutomationCenter({ visible = true }: { visible?: boolean }) {
  const desktop = window.mikiDesktop;
  const [tab, setTab] = useState<typeof TABS[number]>('Dashboard');
  const [servers, setServers] = useState<DesktopMcpServer[]>([]);
  const [engineStatus, setEngineStatus] = useState<Partial<Record<AutomationEngine, AutomationEngineStatus>>>({});
  const [editing, setEditing] = useState<string>();
  const [draft, setDraft] = useState(() => blankDraft(Boolean(desktop)));
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [query, setQuery] = useState('');
  const [args, setArgs] = useState('{}');
  const [result, setResult] = useState('');
  const [executions, setExecutions] = useState<McpExecution[]>([]);
  const [auditFilter, setAuditFilter] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [cloudJobs, setCloudJobs] = useState<McpCloudJob[]>([]);
  const [processQueue, setProcessQueue] = useState(false);
  const [queueBackend, setQueueBackend] = useState<'memory' | 'supabase' | 'redis'>('memory');
  const [redisUrl, setRedisUrl] = useState('');
  const [redisStatus, setRedisStatus] = useState<'connected' | 'standby'>('standby');
  const [redisJobs, setRedisJobs] = useState<McpCloudJob[]>([]);
  const cloudQueue = queueBackend === 'supabase';
  const redisQueue = queueBackend === 'redis';
  const redisUser = async () => {
    const { data } = await supabase?.auth.getSession() ?? {};
    if (!data?.session?.user.id) throw new Error('Sign in to use Redis.');
    return data.session.user.id;
  };
  const [localJobs, setLocalJobs] = useState<Array<{ job: McpCloudJob; args: Record<string, unknown> }>>([]);
  const [autoApprove, setAutoApprove] = useState({ low: false, medium: false });
  const [activeTool, setActiveTool] = useState<{ server: string; name: string }>();
  const clients = useRef(new Map<string, RemoteMcpClient>());
  const mobileRunning = useRef(new Map<string, AbortController>());
  const mobileRetries = useRef(new Map<string, { due: number; attempts: number }>());
  const cloudAuditSent = useRef(new Set<string>());
  const worker = useRef(false);
  const triedJobs = useRef(new Set<string>());

  const refreshDesktop = useCallback(async () => {
    const listing = await desktop?.listMcp?.({ includeConfig: true });
    if (listing) {
      setServers(listing.servers);
      if (listing.error) setNotice(listing.error);
    }
    const jobs = await desktop?.listMcpExecutions?.();
    if (jobs) setExecutions(jobs);
  }, [desktop]);

  useEffect(() => {
    if (!desktop || (!visible && !processQueue)) return;
    void refreshDesktop().catch(() => {});
    const timer = window.setInterval(() => { void refreshDesktop().catch(() => {}); }, 900);
    return () => window.clearInterval(timer);
  }, [desktop, refreshDesktop, visible, processQueue]);

  useEffect(() => {
    if (!visible || !desktop?.getAutomationEngines || tab !== 'Dashboard') return;
    let active = true;
    const check = () => { void desktop.getAutomationEngines?.().then((status) => {
      if (active) setEngineStatus(status);
    }).catch(() => {}); };
    check();
    const timer = window.setInterval(check, 4000);
    return () => { active = false; window.clearInterval(timer); };
  }, [desktop, tab, visible]);

  useEffect(() => {
    const activeClients = clients.current;
    const activeCalls = mobileRunning.current;
    return () => {
      for (const client of activeClients.values()) void client.close();
      for (const controller of activeCalls.values()) controller.abort();
      activeClients.clear();
      activeCalls.clear();
    };
  }, []);

  useEffect(() => {
    if (!cloudQueue) return;
    let active = true;
    let dispose: (() => void) | undefined;
    const refresh = () => { void loadMcpJobs().then((jobs) => {
      if (active) setCloudJobs(jobs);
    }).catch(() => {}); };
    void watchMcpJobs(refresh).then((stop) => {
      if (!active) { stop(); return; }
      dispose = stop;
      refresh();
    }).catch(() => {});
    return () => { active = false; dispose?.(); };
  }, [cloudQueue]);

  useEffect(() => {
    if (!desktop?.getRedisStatus || (!visible && !processQueue) || (tab !== 'Server Manager' && tab !== 'Dashboard' && !redisQueue)) return;
    let active = true;
    const probe = () => { void desktop.getRedisStatus?.().then((status) => {
      if (active) setRedisStatus(status);
    }).catch(() => {}); };
    probe();
    const timer = window.setInterval(probe, 10000);
    return () => { active = false; window.clearInterval(timer); };
  }, [desktop, tab, redisQueue, visible, processQueue]);

  useEffect(() => {
    if (tab !== 'Approval Center') return;
    let active = true;
    void desktop?.getAgentSettings?.().then((settings) => {
      if (!active) return;
      setAutoApprove({
        low: settings.mcpAutoApprove?.low ?? settings.autoApprove.mcp ?? false,
        medium: settings.mcpAutoApprove?.medium ?? settings.autoApprove.mcp ?? false,
      });
    }).catch(() => {});
    return () => { active = false; };
  }, [tab, desktop]);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setNotice('');
    try {
      await work();
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'MCP operation failed.');
    } finally {
      setBusy(false);
    }
  };

  const connect = async (profile: DesktopMcpConfig) => {
    const old = clients.current.get(profile.id);
    clients.current.delete(profile.id);
    await old?.close();
    const next: DesktopMcpServer = { ...profile, status: profile.enabled ? 'connecting' : 'disabled', tools: [] };
    setServers((current) => [...current.filter((server) => server.id !== profile.id), next]);
    if (!profile.enabled) { mobileRetries.current.delete(profile.id); return; }
    const client = new RemoteMcpClient(profile);
    clients.current.set(profile.id, client);
    try {
      const tools = await client.connect();
      if (clients.current.get(profile.id) !== client) return;
      mobileRetries.current.delete(profile.id);
      setServers((current) => current.map((server) => server.id === profile.id ? { ...next, status: 'connected', tools } : server));
    } catch {
      if (clients.current.get(profile.id) !== client) return;
      clients.current.delete(profile.id);
      await client.close();
      const attempts = (mobileRetries.current.get(profile.id)?.attempts ?? 0) + 1;
      mobileRetries.current.set(profile.id, { attempts, due: Date.now() + Math.min(30000, 1000 * 2 ** Math.min(attempts, 5)) });
      setServers((current) => current.map((server) => server.id === profile.id ? {
        ...next, status: 'disconnected', error: 'Could not connect. Check the endpoint, credentials and CORS settings.',
      } : server));
    }
  };

  useEffect(() => {
    if (desktop || (!visible && !processQueue)) return;
    const timer = window.setInterval(() => {
      for (const server of servers) {
        const retry = mobileRetries.current.get(server.id);
        if (server.enabled && server.status === 'disconnected' && retry && retry.due <= Date.now()) {
          retry.due = Infinity;
          void connect(server).catch(() => {});
        }
      }
    }, 1500);
    return () => window.clearInterval(timer);
  });

  const save = async (next: DesktopMcpConfig[]) => {
    if (!desktop?.saveMcpConfig) return;
    const listing = await desktop.saveMcpConfig(next);
    setServers(listing.servers);
    if (listing.error) setNotice(listing.error);
  };

  const readDraft = (): DesktopMcpConfig => {
    const { transport } = draft;
    const id = draft.id.trim();
    const timeoutMs = Number(draft.timeout);
    if (!/^[\w.-]{1,64}$/.test(id) || !Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 180000) {
      throw new Error('Enter a valid ID and a timeout between 1,000 and 180,000 ms.');
    }
    if (servers.some((server) => server.id === id && id !== editing)) throw new Error('This server ID already exists.');
    const parameters = transport === 'stdio' ? JSON.parse(draft.args || '[]') : [];
    if (!Array.isArray(parameters) || parameters.some((arg) => typeof arg !== 'string')) throw new Error('Arguments must be a JSON array of strings.');
    const values = draft.credentials ? objectJson(draft.credentials) : undefined;
    if (values && Object.values(values).some((value) => typeof value !== 'string')) throw new Error('Credentials must contain only string values.');
    const credentials = values as Record<string, string> | undefined;
    return {
      id, command: draft.command.trim(), args: parameters, transport, timeoutMs,
      enabled: servers.find((server) => server.id === editing)?.enabled ?? false,
      ...(transport === 'stdio' ? { env: credentials } : transport === 'crawl4ai' ? {} : {
        url: draft.url.trim(), allowLocal: draft.allowLocal, headers: credentials,
      }),
    };
  };

  const saveDraft = async () => {
    let profile = readDraft();
    if (desktop) {
      await save([...servers.filter((server) => server.id !== editing).map(configOf), profile]);
    } else {
      validateRemoteMcp(profile);
      const old = servers.find((server) => server.id === editing);
      if (old && old.url === profile.url && profile.headers === undefined) profile = { ...profile, headers: old.headers };
      await connect({ ...profile, enabled: true });
    }
    setEditing(undefined);
    setDraft(blankDraft(Boolean(desktop)));
  };

  const execute = async (serverId: string, name: string, parameters: Record<string, unknown>) => {
    const server = servers.find((entry) => entry.id === serverId);
    const tool = server?.tools.find((entry) => entry.name === name);
    if (!server || !tool) throw new Error('The requested tool is offline.');
    if (desktop?.callMcp) {
      const output = await desktop.callMcp(serverId, name, parameters);
      setResult(output.output);
      await refreshDesktop();
      return output.ok;
    }
    const client = clients.current.get(serverId);
    if (!client) throw new Error('The requested server is offline.');
    const approval = window.confirm('Allow ' + (tool.risk ?? 'high').toUpperCase() + ' risk MCP call once?\n'
      + serverId + ' / ' + name + '\nParameter names: ' + Object.keys(parameters).join(', '));
    const job: McpExecution = {
      id: crypto.randomUUID(), serverId, name, risk: tool.risk ?? 'high', attempt: 1,
      startedAt: Date.now(), approval: approval ? 'approved' : 'denied', status: approval ? 'running' : 'denied',
    };
    if (!approval) {
      setExecutions((current) => [{ ...job, durationMs: 0 }, ...current].slice(0, 200));
      return false;
    }
    const controller = new AbortController();
    mobileRunning.current.set(job.id, controller);
    setExecutions((current) => [job, ...current].slice(0, 200));
    try {
      const output = await client.call(name, parameters, controller.signal);
      setResult(output.output);
      job.status = output.ok ? 'succeeded' : 'failed';
      return output.ok;
    } catch (error) {
      job.status = controller.signal.aborted ? 'cancelled' : 'failed';
      throw error;
    } finally {
      mobileRunning.current.delete(job.id);
      setExecutions((current) => current.map((entry) => entry.id === job.id ? {
        ...job, durationMs: Date.now() - job.startedAt,
      } : entry));
    }
  };

  const runQueued = async (job: McpCloudJob) => {
    if (worker.current) return;
    worker.current = true;
    try {
      const local = localJobs.find((entry) => entry.job.id === job.id);
      if (local) {
        setLocalJobs((current) => current.filter((entry) => entry.job.id !== job.id));
        await execute(job.server_id, job.tool, local.args);
      } else if (redisQueue) {
        const account = await redisUser();
        await desktop?.runRedisJob?.(account, job.id);
        setRedisJobs(await desktop?.listRedisJobs?.(account) ?? []);
      } else {
        await runQueuedMcpJob(job, passphrase, (parameters) => execute(job.server_id, job.tool, parameters));
        setCloudJobs(await loadMcpJobs());
      }
    } finally {
      worker.current = false;
    }
  };

  const allJobs = [...localJobs.map(({ job }) => job), ...(cloudQueue ? cloudJobs : redisQueue ? redisJobs : [])];
  const readyJob = processQueue && !busy ? allJobs.find((job) => job.status === 'queued'
    && !triedJobs.current.has(job.id) && servers.some((server) => server.id === job.server_id
      && server.tools.some((tool) => tool.name === job.tool))) : undefined;
  useEffect(() => {
    if (!readyJob) return;
    const timer = window.setTimeout(() => {
      triedJobs.current.add(readyJob.id);
      void run(() => runQueued(readyJob));
    }, 250);
    return () => window.clearTimeout(timer);
  });

  const edit = (server: DesktopMcpServer) => {
    setEditing(server.id);
    setDraft({
      id: server.id, transport: server.transport ?? 'stdio', command: server.command, args: JSON.stringify(server.args),
      url: server.url ?? '', timeout: String(server.timeoutMs ?? 60000), credentials: '', allowLocal: server.allowLocal ?? false,
    });
  };

  const audit = executions.filter((job) => [job.serverId, job.name, job.status, job.risk].join(' ').toLowerCase().includes(auditFilter.toLowerCase()));
  const selected = servers.find((server) => server.id === activeTool?.server);
  const selectedTool = selected?.tools.find((tool) => tool.name === activeTool?.name);
  const approvals = executions.filter((job) => job.status === 'awaiting-approval');
  const statusCount = (status: McpExecution['status']) => executions.filter((job) => job.status === status).length;
  const remote = draft.transport !== 'stdio' && draft.transport !== 'crawl4ai';

  return (
    <section className="miki-panel space-y-4 rounded-2xl p-6" aria-label="MCP Automation Center">
      <h3 className="text-sm font-semibold text-slate-100">MCP Automation Center</h3>
      <div className="flex flex-wrap gap-2" aria-label="Automation Center sections">
        {TABS.map((name) => <button type="button" key={name} aria-pressed={tab === name}
          className={BUTTON + (tab === name ? ' bg-sky-500/20' : '')} onClick={() => setTab(name)}>{name}</button>)}
      </div>

      {tab === 'Dashboard' && <div className="grid gap-3 sm:grid-cols-2">
        <div className={PANEL}>
          <h4 className="text-sm text-slate-100">Connections</h4>
          {servers.length === 0 && <p>Use Server Manager to add a connection.</p>}
          {servers.map((server) => <p key={server.id}>{server.id} · {server.transport ?? 'stdio'} · {statusLabel(server.status)}{server.fallback ? ' ? ' + server.fallback + ' fallback' : ''}</p>)}
        </div>
        <div className={PANEL}>
          <h4 className="text-sm text-slate-100">Executions</h4>
          <p>{statusCount('succeeded')} succeeded · {statusCount('failed')} failed · {statusCount('running')} running</p>
        </div>
        {desktop && <div className={PANEL}>Redis ? {redisStatus === 'connected' ? 'Connected' : 'Standby / Offline'}</div>}
        {desktop && ENGINES.map((id) => <div className={PANEL} key={id}>
          <p>{id === 'n8n' ? 'n8n' : 'Node-RED'} · {engineStatus[id] === 'connected' ? 'Connected' : engineStatus[id] === 'starting' ? 'Starting' : 'Standby / Offline'}</p>
          <button type="button" className={BUTTON} disabled={busy} onClick={() => void run(async () => {
            const response = await desktop.startAutomationEngine?.(id);
            setNotice(response?.output ?? '');
            const status = await desktop.getAutomationEngines?.();
            if (status) setEngineStatus(status);
          })}>Start Local {id === 'n8n' ? 'n8n' : 'Node-RED'}</button>
        </div>)}
      </div>}

      {tab === 'Server Manager' && <div className="space-y-3">
        {servers.map((server) => <div className={PANEL} key={server.id}>
          <div className="flex flex-wrap items-center gap-2">
            <strong>{server.id}</strong>
            <span>{statusLabel(server.status)}{server.fallback ? ' ? ' + server.fallback + ' fallback' : ''}</span>
            <button type="button" className={BUTTON} disabled={busy} onClick={() => void run(async () => {
              if (desktop) await save(servers.map((entry) => ({ ...configOf(entry), enabled: entry.id === server.id ? !entry.enabled : entry.enabled })));
              else await connect({ ...server, enabled: !server.enabled });
            })}>{server.enabled ? 'Disable' : 'Enable'}</button>
            <button type="button" className={BUTTON} disabled={busy || !server.enabled} onClick={() => void run(async () => {
              if (desktop) await desktop.reconnectMcp?.(server.id);
              else await connect(server);
            })}>Reconnect / probe</button>
            <button type="button" className={BUTTON} disabled={busy} onClick={() => edit(server)}>Edit</button>
            <button type="button" className={BUTTON} disabled={busy} onClick={() => void run(async () => {
              if (desktop) await save(servers.filter((entry) => entry.id !== server.id).map(configOf));
              else {
                await clients.current.get(server.id)?.close();
                clients.current.delete(server.id);
                setServers((current) => current.filter((entry) => entry.id !== server.id));
              }
              if (editing === server.id) { setEditing(undefined); setDraft(blankDraft(Boolean(desktop))); }
            })}>Remove</button>
          </div>
          <p className="break-all text-slate-400">{server.url || [server.command, ...server.args].join(' ')}</p>
          {server.error && <p className="text-amber-300">{server.error}</p>}
        </div>)}
        {!editing && <div className="flex flex-wrap gap-2">
          {Object.entries(PRESETS).filter(([, preset]) => Boolean(desktop) || !['stdio', 'crawl4ai'].includes(preset.transport ?? '')).map(([name, preset]) =>
            <button type="button" key={name} className={BUTTON} onClick={() => {
              setDraft({ ...blankDraft(Boolean(desktop)), ...preset, args: preset.args ? JSON.stringify(preset.args) : '',
                url: desktop ? preset.url ?? '' : '', allowLocal: Boolean(desktop && preset.allowLocal) });
            }}>{name}</button>)}
        </div>}
        <div className="grid gap-2 sm:grid-cols-2">
          <label>Server ID<input className={INPUT} value={draft.id} disabled={Boolean(editing)} onChange={(event) => setDraft({ ...draft, id: event.target.value })} /></label>
          <label>Transport<select className={INPUT} value={draft.transport} onChange={(event) => setDraft({ ...draft, transport: event.target.value as McpTransport })}>
            {desktop && <><option value="stdio">STDIO</option><option value="crawl4ai">Crawl4AI</option></>}
            <option value="http">Streamable HTTP</option><option value="sse">Legacy SSE</option><option value="webhook">Workflow webhook</option><option value="browserless">Browserless HTTP</option>
          </select></label>
          {draft.transport === 'stdio' && <>
            <label>Executable<input className={INPUT} value={draft.command} onChange={(event) => setDraft({ ...draft, command: event.target.value })} /></label>
            <label>Arguments (JSON array)<input className={INPUT} value={draft.args} onChange={(event) => setDraft({ ...draft, args: event.target.value })} /></label>
          </>}
          {remote && <label>Endpoint URL<input className={INPUT} value={draft.url} onChange={(event) => setDraft({ ...draft, url: event.target.value })} /></label>}
          {draft.transport !== 'crawl4ai' && <label>{remote ? 'Request headers' : 'Environment'} (JSON object)
            <input className={INPUT} type="password" autoComplete="off" value={draft.credentials}
              placeholder={editing ? 'Blank retains credentials for this endpoint' : '{}'} onChange={(event) => setDraft({ ...draft, credentials: event.target.value })} />
          </label>}
          <label>Tool timeout (ms)<input className={INPUT} inputMode="numeric" value={draft.timeout} onChange={(event) => setDraft({ ...draft, timeout: event.target.value })} /></label>
          {remote && desktop && <label className="flex items-center gap-2"><input type="checkbox" checked={draft.allowLocal} onChange={(event) => setDraft({ ...draft, allowLocal: event.target.checked })} />Allow localhost</label>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={BUTTON} disabled={busy} onClick={() => void run(saveDraft)}>{editing ? 'Save server' : 'Add server'}</button>
          {editing && <button type="button" className={BUTTON} onClick={() => { setEditing(undefined); setDraft(blankDraft(Boolean(desktop))); }}>Cancel edit</button>}
        </div>
        {desktop && <div className={PANEL}>
          <p>Optional Redis ? {redisStatus === 'connected' ? 'Connected' : 'Standby / Offline'}</p>
          <label>Redis URL<input className={INPUT} type="password" autoComplete="off" value={redisUrl}
            placeholder="redis://localhost:6379" onChange={(event) => setRedisUrl(event.target.value)} /></label>
          <button type="button" className={BUTTON} disabled={busy || !redisUrl.trim()} onClick={() => void run(async () => {
            await desktop.configureRedis?.(redisUrl.trim());
            setRedisUrl('');
            setRedisStatus(await desktop.getRedisStatus?.() ?? 'standby');
          })}>Save and probe Redis</button>
          <button type="button" className={BUTTON + ' ml-2'} disabled={busy} onClick={() => void run(async () => {
            await desktop.configureRedis?.('');
            setRedisStatus('standby');
            setQueueBackend('memory');
          })}>Disconnect Redis</button>
        </div>}
        <div className={PANEL}>
          <label>Cloud sync passphrase<input className={INPUT} type="password" autoComplete="off" value={passphrase} onChange={(event) => setPassphrase(event.target.value)} /></label>
          <p className="text-xs text-slate-400">Include existing credentials when replacing a cloud profile.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={BUTTON} disabled={busy || !draft.id} onClick={() => void run(async () => {
              const profile = readDraft();
              if (!desktop) validateRemoteMcp(profile);
              if (profile.transport === 'stdio' && !profile.command) throw new Error('Enter a STDIO executable.');
              if (remote && !profile.url) throw new Error('Enter an endpoint URL.');
              await syncMcpProfile(profile, passphrase);
              setNotice('Cloud profile saved.');
            })}>Save draft to Supabase</button>
            {editing && <button type="button" className={BUTTON} disabled={busy} onClick={() => void run(async () => {
              if (!window.confirm('Remove the synced cloud profile for ' + editing + '?')) return;
              await deleteMcpProfile(editing);
              setNotice('Cloud profile removed.');
            })}>Remove cloud profile</button>}
            <button type="button" className={BUTTON} disabled={busy} onClick={() => void run(async () => {
              const profiles = await loadMcpProfiles(passphrase);
              const fresh = profiles.filter((profile) => {
                if (servers.some((server) => server.id === profile.id)) return false;
                if (desktop) return true;
                try { validateRemoteMcp(profile); return true; } catch { return false; }
              });
              if (desktop && fresh.length) await save([...servers.map(configOf), ...fresh]);
              if (!desktop) setServers((current) => [...current, ...fresh.map((profile): DesktopMcpServer => ({
                ...profile, status: 'disabled', tools: [],
              }))]);
              setNotice(fresh.length + ' cloud profile(s) imported.');
            })}>Import cloud profiles</button>
          </div>
        </div>
      </div>}

      {tab === 'Tool Explorer' && <div className="space-y-3">
        <label>Search tools<input className={INPUT} value={query} onChange={(event) => setQuery(event.target.value)} /></label>
        {servers.flatMap((server) => server.tools.filter((tool) => (server.id + ' ' + tool.name).toLowerCase().includes(query.toLowerCase())).map((tool) =>
          <button type="button" className={BUTTON + ' mr-2 mb-1'} key={server.id + '/' + tool.name}
            aria-pressed={activeTool?.server === server.id && activeTool?.name === tool.name}
            onClick={() => { setActiveTool({ server: server.id, name: tool.name }); setResult(''); }}>
            {server.id} / {tool.name} · {(tool.risk ?? 'high').toUpperCase()}
          </button>))}
        {selected && selectedTool && <div className={PANEL}>
          <details><summary>Input schema</summary><pre className="max-h-44 overflow-auto">{JSON.stringify(selectedTool.inputSchema, null, 2)}</pre></details>
          <label>Tool arguments (JSON)<textarea className={INPUT} rows={5} value={args} onChange={(event) => setArgs(event.target.value)} /></label>
          <button type="button" className={BUTTON} disabled={busy} onClick={() => void run(async () => {
            setResult('');
            await execute(selected.id, selectedTool.name, objectJson(args));
          })}>Run tool</button>
          <button type="button" className={BUTTON + ' ml-2'} disabled={busy} onClick={() => void run(async () => {
            const parameters = objectJson(args);
            const queueMemory = () => setLocalJobs((current) => [...current, {
              job: { id: crypto.randomUUID(), server_id: selected.id, tool: selectedTool.name, status: 'queued' }, args: parameters,
            }]);
            if (redisQueue) {
              const account = await redisUser();
              if (!desktop?.queueRedisJob || await desktop.getRedisStatus?.() !== 'connected') {
                queueMemory();
                setNotice('Redis is offline. Job queued in memory.');
                return;
              }
              await desktop.queueRedisJob(account, selected.id, selectedTool.name, parameters);
              setRedisJobs(await desktop.listRedisJobs?.(account) ?? []);
            } else if (cloudQueue) {
              // Probe before inserting so a lost insert response cannot duplicate a run.
              let online = false;
              try { await loadMcpJobs(); online = true; } catch { /* Offline fallback. */ }
              if (!online) {
                queueMemory();
                setNotice('Supabase queue is offline. Job queued in memory.');
                return;
              }
              await queueMcpJob(selected.id, selectedTool.name, parameters, passphrase);
              setCloudJobs(await loadMcpJobs());
            } else {
              queueMemory();
            }
            setNotice('Job queued.');
          })}>Queue tool</button>
          {!!result && <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-words">{result}</pre>}
        </div>}
      </div>}

      {tab === 'Approval Center' && <div className="space-y-2">
        {approvals.length === 0 && <p>No MCP approvals are waiting.</p>}
        {approvals.map((job) => <div className={PANEL} key={job.id}>
          <p>{job.serverId} / {job.name} · {job.risk.toUpperCase()} · Respond in the desktop confirmation dialog.</p>
          <button type="button" className={BUTTON} onClick={() => void desktop?.cancelMcpExecution?.(job.id)}>Cancel request</button>
        </div>)}
        {desktop && (['low', 'medium'] as const).map((risk) => <label key={risk} className="flex items-center gap-2">
          <input type="checkbox" checked={autoApprove[risk]} disabled={busy} onChange={(event) => {
            const next = { ...autoApprove, [risk]: event.target.checked };
            void run(async () => {
              const saved = await desktop.saveAgentSettings?.({ mcpAutoApprove: next });
              if (saved) setAutoApprove(next);
            });
          }} />Automatically approve {risk} risk MCP tools
        </label>)}
        <p>High and critical MCP actions require approval for each call.</p>
      </div>}

      {tab === 'Execution Monitor' && <div className="space-y-3">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={processQueue} onChange={(event) => {
            triedJobs.current.clear();
            setProcessQueue(event.target.checked);
          }} />Process queued jobs while MIKI is open
        </label>
        <label>Queue backend<select className={INPUT} value={queueBackend} onChange={(event) => {
          const backend = event.target.value as typeof queueBackend;
          setQueueBackend(backend);
          if (backend === 'supabase') void run(async () => { setCloudJobs(await loadMcpJobs()); });
          if (backend === 'redis') void run(async () => { setRedisJobs(await desktop?.listRedisJobs?.(await redisUser()) ?? []); });
        }}>
          <option value="memory">Memory</option><option value="supabase">Supabase</option>
          {desktop && <option value="redis">Redis</option>}
        </select></label>
        <button type="button" className={BUTTON} disabled={busy} onClick={() => void run(async () => {
          const pending = executions.filter((job) => !cloudAuditSent.current.has(job.id) && job.durationMs !== undefined);
          await syncMcpAudit(pending);
          pending.forEach((job) => cloudAuditSent.current.add(job.id));
          setNotice('Audit history synced.');
        })}>Sync audit history</button>
        {allJobs.map((job) => {
          const local = localJobs.find((entry) => entry.job.id === job.id);
          return <div className={PANEL} key={job.id}>
            <p>{job.server_id} / {job.tool} · {job.status} · {local ? 'Memory queue' : redisQueue ? 'Redis queue' : 'Supabase queue'}</p>
            {job.status === 'queued' && <button type="button" className={BUTTON} disabled={busy} onClick={() => void run(() => runQueued(job))}>Run queued job</button>}
            {job.status === 'queued' && local && <button type="button" className={BUTTON + ' ml-2'} onClick={() =>
              setLocalJobs((current) => current.filter((entry) => entry.job.id !== job.id))}>Remove</button>}
          </div>;
        })}
        <label>Filter audit history<input className={INPUT} value={auditFilter} onChange={(event) => setAuditFilter(event.target.value)} /></label>
        {audit.map((job) => <div className={PANEL} key={job.id}>
          <p>{job.serverId} / {job.name} · {job.status} · {job.risk.toUpperCase()} · {job.approval} · Attempt {job.attempt}</p>
          <p>{((job.durationMs ?? Date.now() - job.startedAt) / 1000).toFixed(1)} seconds</p>
          {job.durationMs === undefined && <button type="button" className={BUTTON} onClick={() => {
            if (desktop) void desktop.cancelMcpExecution?.(job.id);
            else mobileRunning.current.get(job.id)?.abort();
          }}>Cancel</button>}
        </div>)}
      </div>}
      {notice && <p role="status" className="text-xs text-slate-200">{notice}</p>}
    </section>
  );
}
