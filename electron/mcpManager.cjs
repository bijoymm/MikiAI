const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');
const { openCrawlConnector, tool: crawlTool } = require('./crawlConnector.cjs');
const { connectorFetch, validateEndpoint, validateHeaders } = require('./mcpNetwork.cjs');

const execFileAsync = promisify(execFile);

const FETCH_PRESET = { id: 'fetch', command: 'python', args: ['-m', 'mcp_server_fetch'] };
const DEFAULT_SERVERS = [
  FETCH_PRESET,
  { id: 'search', command: 'npx', args: ['-y', 'duckduckgo-mcp-server'] },
  { id: 'browser', command: 'npx', args: ['-y', '@playwright/mcp@latest', '--headless', '--isolated'] },
  { id: 'filesystem', command: 'npx', args: ['-y', '@modelcontextprotocol/server-filesystem', '{workspace}'] },
  { id: 'memory', command: 'npx', args: ['-y', '@modelcontextprotocol/server-memory'] },
];

function isLegacyFetchPreset(server) {
  return server?.id === 'fetch' && server.command === 'uvx' &&
    Array.isArray(server.args) && server.args.length === 1 && server.args[0] === 'mcp-server-fetch';
}

async function findWindowsCommand(command, env) {
  const pathExt = env.PATHEXT || process.env.PATHEXT || '.COM;.EXE;.BAT;.CMD';
  if (path.basename(command) !== command) {
    const candidates = path.extname(command) ? [command]
      : [command, ...pathExt.split(';').filter(Boolean).map((ext) => command + ext)];
    for (const candidate of candidates) {
      const fullPath = path.resolve(candidate);
      const info = await fs.stat(fullPath, { throwIfNoEntry: false }).catch((err) => {
        if (err.code === 'ENOENT' || err.code === 'ENOTDIR') return undefined;
        throw err;
      });
      if (info?.isFile()) return fullPath;
    }
    return undefined;
  }
  if (/[?*]/.test(command) || !(env.PATH ?? process.env.PATH)) return undefined;
  const whereExe = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'where.exe');
  try {
    const { stdout } = await execFileAsync(whereExe, ['$PATH:' + command], {
      env: { SystemRoot: process.env.SystemRoot, PATH: env.PATH ?? process.env.PATH, PATHEXT: pathExt },
      shell: false,
      windowsHide: true,
      timeout: 5000,
    });
    return stdout.split(/\r?\n/).map((line) => line.trim()).find((line) => path.isAbsolute(line));
  } catch (err) {
    if (err.code === 1) return undefined;
    throw err;
  }
}

async function resolveServerCommand(server, args, env) {
  const command = server.command;
  if (process.platform !== 'win32') return { command, args };
  const pythonPreset = server.id === 'fetch' && command === FETCH_PRESET.command &&
    args.length === 2 && args[0] === FETCH_PRESET.args[0] && args[1] === FETCH_PRESET.args[1];
  if (pythonPreset || isLegacyFetchPreset(server)) {
    const uvx = await findWindowsCommand('uvx', env);
    if (uvx) return { command: uvx, args: ['mcp-server-fetch'] };
    return { command: await findWindowsCommand('python', env) ?? await findWindowsCommand('py', env),
      args: FETCH_PRESET.args, missing: 'python' };
  }

  const shim = /^(npm|npx)$/i.test(command) ? await findWindowsCommand(command + '.cmd', env) : undefined;
  return { command: shim ?? await findWindowsCommand(command, env), args, missing: command };
}

function normalizeServers(input) {
  if (!Array.isArray(input) || input.length > 32) throw new Error('Expected an array of at most 32 MCP servers.');
  const ids = new Set();
  return input.map((entry) => {
    if (!entry || typeof entry.id !== 'string' || !/^[\w.-]{1,64}$/.test(entry.id) || ids.has(entry.id)) {
      throw new Error('MCP servers need unique IDs containing letters, numbers, dots, dashes or underscores.');
    }
    ids.add(entry.id);
    const transport = entry.transport ?? 'stdio';
    const timeoutMs = entry.timeoutMs ?? 60000;
    if (!['stdio', 'http', 'sse', 'webhook', 'browserless', 'crawl4ai'].includes(transport) ||
        !Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 180000) {
      throw new Error('Invalid MCP transport or tool timeout.');
    }
    const settings = { id: entry.id, enabled: entry.enabled === true, transport, timeoutMs };
    if (transport === 'crawl4ai') return { ...settings, command: 'python', args: [], env: {}, headers: {} };
    if (transport !== 'stdio') {
      const allowLocal = entry.allowLocal === true;
      const url = validateEndpoint(entry.url, allowLocal).href;
      return { ...settings, command: '', args: [], env: {}, url, allowLocal, headers: validateHeaders(entry.headers) };
    }
    const command = typeof entry.command === 'string' ? entry.command.trim() : '';
    if (!command || /[\0\r\n]/.test(command)) throw new Error('Invalid executable for server ' + entry.id);
    const args = entry.args ?? [];
    const env = entry.env ?? {};
    if (!Array.isArray(args) || args.some((arg) => typeof arg !== 'string' || arg.includes('\0')) ||
        !env || typeof env !== 'object' || Array.isArray(env) ||
        Object.entries(env).some(([key, value]) => !/^[a-z_]\w*$/i.test(key) || typeof value !== 'string' || value.includes('\0'))) {
      throw new Error('Invalid arguments or environment for server ' + entry.id);
    }
    return { ...settings, command, args, env, headers: {} };
  });
}

function createMcpManager(userData, safeStorage, getWorkspace = () => '') {
  const configPath = path.join(userData, 'mcp_settings.json');
  const auditPath = path.join(userData, 'mcp_audit.json');
  let servers = [];
  let storageError = '';
  let sessions = new Map();
  let pendingSave = Promise.resolve();
  let shuttingDown = false;

  const running = new Map();
  const history = [];
  let pendingAudit = Promise.resolve();

  function persistAudit() {
    const data = JSON.stringify(history);
    pendingAudit = pendingAudit.then(async () => {
      await fs.writeFile(auditPath + '.tmp', data, { mode: 0o600 });
      await fs.rename(auditPath + '.tmp', auditPath);
    }).catch(() => {});
    return pendingAudit;
  }

  function riskFor(serverId, name) {
    if (/(terminal|shell|(?:^|_)exec(?:_|$)|eval|delete_all|wipe|execute_code)/i.test(name)) return 'critical';
    if (serverId === 'fetch' && name === 'fetch') {
      const server = servers.find((entry) => entry.id === 'fetch');
      if (server?.command === FETCH_PRESET.command && JSON.stringify(server.args) === JSON.stringify(FETCH_PRESET.args)
        && !Object.keys(server.env).length) return 'medium';
    }
    if (serverId === 'memory' && ['read_graph', 'search_nodes', 'open_nodes'].includes(name)) {
      const server = servers.find((entry) => entry.id === serverId);
      if (server?.command === 'npx' && JSON.stringify(server.args) === '["-y","@modelcontextprotocol/server-memory"]'
        && !Object.keys(server.env).length) return 'low';
    }
    return 'high';
  }

  function scheduleReconnect(server, session) {
    if (shuttingDown || sessions.get(server.id) !== session || session.controller.signal.aborted
      || server.transport === 'stdio' || session.retryTimer) return;
    const wait = Math.min(30000, 1000 * 2 ** Math.min(session.failures++, 5));
    session.retryTimer = setTimeout(() => {
      session.retryTimer = undefined;
      if (sessions.get(server.id) !== session || session.controller.signal.aborted) return;
      session.ready = connect(server, session);
    }, wait);
    session.retryTimer.unref?.();
  }

  function newSession(server) {
    const session = { status: 'connecting', tools: [], failures: 0, controller: new AbortController() };
    sessions.set(server.id, session);
    session.ready = connect(server, session);
    return session;
  }

  async function closeSession(session) {
    clearTimeout(session.retryTimer);
    clearTimeout(session.healthTimer);
    session.controller.abort();
    await session.client?.close();
  }

  async function connect(server, session) {
    let client;
    let spawnError;
    let commandName = server.command;
    try {
      const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
      session.status = 'connecting';
      if (server.transport === 'crawl4ai') {
        const command = await resolveServerCommand({ command: 'python', id: 'crawl4ai' }, [], {});
        const crawler = await openCrawlConnector(command.command, session.controller.signal);
        session.invokeWebhook = crawler.call;
        session.tools = [crawlTool];
        session.status = 'connected';
        session.error = '';
        session.failures = 0;
        return;
      }
      if (server.transport !== 'stdio') {
        const endpoint = new URL(server.url);
        const fetch = connectorFetch(endpoint, server.allowLocal, server.headers, session.controller.signal);
        if (['webhook', 'browserless'].includes(server.transport)) {
          const probe = async () => {
            const response = await fetch(endpoint, { method: 'OPTIONS', signal: AbortSignal.timeout(5000) });
            await response.body?.cancel();
            if (response.status >= 500 || [401, 403].includes(response.status)) throw new Error('Connector probe failed.');
          };
          await probe();
          const monitor = () => {
            if (session.controller.signal.aborted) return;
            session.healthTimer = setTimeout(() => {
              void probe().then(monitor, () => {
                if (session.controller.signal.aborted) return;
                session.status = 'disconnected';
                session.tools = [];
                session.error = 'Connector is offline.';
                scheduleReconnect(server, session);
              });
            }, 15000);
            session.healthTimer.unref?.();
          };
          monitor();
          session.tools = [{ name: server.transport === 'browserless' ? 'render_page' : 'trigger_workflow',
            inputSchema: { type: 'object', additionalProperties: true } }];
          session.invokeWebhook = async (args, signal) => {
            const result = await fetch(endpoint, { method: 'POST', signal,
              headers: { 'content-type': 'application/json' }, body: JSON.stringify(args) });
            return { isError: !result.ok, content: [{ type: 'text', text: await result.text() }] };
          };
        } else {
          const Transport = server.transport === 'sse'
            ? require('@modelcontextprotocol/sdk/client/sse.js').SSEClientTransport
            : require('@modelcontextprotocol/sdk/client/streamableHttp.js').StreamableHTTPClientTransport;
          client = new Client({ name: 'miki-desktop', version: '1.0.0' }, { capabilities: {} });
          session.client = client;
          client.onclose = () => {
            session.status = 'disconnected';
            session.tools = [];
            scheduleReconnect(server, session);
          };
          const init = new AbortController();
          try {
            await Promise.race([
              client.connect(new Transport(endpoint, { fetch, eventSourceInit: { fetch } }),
                { timeout: 12000, signal: session.controller.signal }),
              delay(12500, undefined, { signal: init.signal, ref: false }).then(() => {
                throw new Error('MCP handshake timed out.');
              }),
            ]);
          } finally {
            init.abort();
          }
          session.tools = await discover(client);
        }
        session.status = 'connected';
        session.error = '';
        session.failures = 0;
        return;
      }
      const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
      const workspace = getWorkspace();
      if (server.args.includes('{workspace}') && !workspace) {
        session.status = 'error';
        session.error = 'Choose a workspace before starting this server.';
        return;
      }
      const env = Object.fromEntries(Object.entries(server.env).map(([key, value]) =>
        [process.platform === 'win32' ? key.toUpperCase() : key, value]));
      const args = server.args.map((arg) => arg === '{workspace}' ? workspace : arg);
      const launch = await resolveServerCommand(server, args, env);
      if (shuttingDown || sessions.get(server.id) !== session) return;
      if (!launch.command) {
        session.status = 'error';
        session.error = 'Missing command: ' + launch.missing;
        return;
      }
      commandName = path.basename(launch.command);
      if (server.args.includes('@modelcontextprotocol/server-memory')) {
        env.MEMORY_FILE_PATH ||= path.join(userData, 'mcp-memory.jsonl');
      }
      const transport = new StdioClientTransport({
        command: launch.command,
        args: launch.args,
        env,
        stderr: 'ignore',
      });
      client = new Client({ name: 'miki-desktop', version: '1.0.0' }, { capabilities: {} });
      session.client = client;
      client.onerror = (err) => {
        if (err?.code === 'ENOENT') spawnError = err;
      };
      client.onclose = () => {
        session.status = 'disconnected';
        session.tools = [];
      };
      await client.connect(transport, { timeout: 45000 });
      session.tools = await discover(client);
      session.status = 'connected';
    } catch (err) {
      await client?.close().catch(() => {});
      session.status = server.transport === 'stdio' ? 'error' : 'disconnected';
      scheduleReconnect(server, session);
      session.error = err?.code === 'MODULE_NOT_FOUND' ? 'MCP SDK is unavailable.'
        : err?.code === 'ENOENT' || spawnError ? 'Missing command: ' + commandName
        : server.transport === 'crawl4ai' ? 'Crawl4AI or Python is unavailable.'
        : 'Server failed to start or list tools.';
    }
  }

  async function discover(client) {
    const tools = [];
    const seen = new Set();
    let cursor;
    for (let page = 0; page < 20; page++) {
      const result = await client.listTools(cursor ? { cursor } : undefined, { timeout: 10000 });
      tools.push(...result.tools.slice(0, Math.max(0, 500 - tools.length)));
      cursor = result.nextCursor;
      if (!cursor || tools.length >= 500) return tools;
      if (seen.has(cursor)) break;
      seen.add(cursor);
    }
    throw new Error('Invalid MCP tool pagination.');
  }

  async function applyServers(next) {
    const prior = sessions;
    sessions = new Map();
    await Promise.allSettled(Array.from(prior.values(), closeSession));
    if (shuttingDown) return;
    servers = next;
    for (const server of servers) {
      if (!server.enabled) continue;
      newSession(server);
    }
  }

  async function writeSettings(data) {
    const temporary = configPath + '.tmp';
    await fs.writeFile(temporary, JSON.stringify(data, null, 2), { mode: 0o600 });
    await fs.rename(temporary, configPath);
  }

  async function start() {
    try {
      const savedAudit = JSON.parse(await fs.readFile(auditPath, 'utf8'));
      if (Array.isArray(savedAudit)) history.push(...savedAudit.slice(0, 200));
    } catch { /* Audit storage is optional for startup. */ }
    try {
      const data = JSON.parse(await fs.readFile(configPath, 'utf8'));
      const saved = Array.isArray(data.servers) ? data.servers : [];
      const next = saved.map((entry) => isLegacyFetchPreset(entry) ? { ...entry, ...FETCH_PRESET } : entry);
      const normalized = normalizeServers(next.map((entry) => ({
        ...entry,
        headers: entry.encryptedHeaders
          ? JSON.parse(safeStorage.decryptString(Buffer.from(entry.encryptedHeaders, 'base64')))
          : undefined,
        env: entry.encryptedEnv
          ? JSON.parse(safeStorage.decryptString(Buffer.from(entry.encryptedEnv, 'base64')))
          : entry.env,
      })));
      if (next.some((entry, index) => entry !== saved[index])) {
        await writeSettings({ ...data, servers: next });
      }
      await applyServers(normalized);
    } catch (err) {
      if (err?.code !== 'ENOENT') {
        storageError = 'Unable to read MCP settings.';
        return;
      }
      try {
        await fs.mkdir(userData, { recursive: true });
        await save(DEFAULT_SERVERS.map((server) => ({ ...server, enabled: false })));
      } catch {
        storageError = 'Unable to initialize MCP settings.';
      }
    }
  }

  function save(input) {
    const task = pendingSave.then(async () => {
      const next = normalizeServers(input).map((server, index) => {
        const prior = servers.find((entry) => entry.id === server.id);
        if (server.transport !== 'stdio' && input[index].headers === undefined && prior &&
            server.url === prior.url && server.transport === prior.transport) {
          return { ...server, headers: prior.headers };
        }
        if (input[index].env === undefined && prior && server.command === prior.command &&
            JSON.stringify(server.args) === JSON.stringify(prior.args)) {
          return { ...server, env: prior.env };
        }
        return server;
      });
      const persisted = next.map(({ env, headers, ...server }) => {
        if (!Object.keys(env).length && !Object.keys(headers).length) return server;
        if (!safeStorage.isEncryptionAvailable()) throw new Error('System secret storage is unavailable.');
        const encrypt = (value) => safeStorage.encryptString(JSON.stringify(value)).toString('base64');
        return { ...server, ...(Object.keys(env).length ? { encryptedEnv: encrypt(env) } : {}),
          ...(Object.keys(headers).length ? { encryptedHeaders: encrypt(headers) } : {}) };
      });
      await writeSettings({ servers: persisted });
      storageError = '';
      await applyServers(next);
      return list(false, true);
    });
    pendingSave = task.catch(() => {});
    return task;
  }

  async function list(refresh = false, includeConfig = false) {
    if (refresh) await Promise.all(Array.from(sessions.values(), async (session) => {
      await session.ready;
      if (session.status !== 'connected' || !session.client) return;
      try {
        session.tools = await discover(session.client);
        session.error = '';
      } catch {
        session.tools = [];
        session.error = 'Tool discovery failed.';
      }
    }));
    return {
      error: storageError,
      servers: servers.map(({ env, headers, ...server }) => {
        const session = sessions.get(server.id);
        const fallback = browserFallback(server, session);
        return {
          ...(includeConfig ? { ...server, envKeys: Object.keys(env), headerKeys: Object.keys(headers) } : { id: server.id, enabled: server.enabled, transport: server.transport }),
          status: session?.status ?? 'disabled',
          error: session?.error,
          fallback: fallback ? 'Playwright' : undefined,
          tools: (fallback ? [browserlessTool] : session?.tools ?? []).map(({ name, inputSchema }) => ({
            name, inputSchema, risk: riskFor(server.id, name),
          })),
        };
      }),
    };
  }

  const browserlessTool = { name: 'render_page', inputSchema: {
    type: 'object', properties: { url: { type: 'string' } }, required: ['url'],
  } };

  function browserFallback(server, current) {
    if (server?.transport !== 'browserless' || !server.enabled || current?.status === 'connected') return undefined;
    const browser = sessions.get('browser');
    if (browser?.status !== 'connected' || !browser.tools.some((tool) => tool.name === 'browser_navigate')) return undefined;
    return browser;
  }

  async function call(serverId, name, args, authorize) {
    if (typeof serverId !== 'string' || typeof name !== 'string' || !args || typeof args !== 'object' || Array.isArray(args)) {
      throw new Error('Invalid MCP tool call.');
    }
    const original = sessions.get(serverId);
    const server = servers.find((entry) => entry.id === serverId);
    const fallback = name === browserlessTool.name ? browserFallback(server, original) : undefined;
    const session = fallback || original;
    if (!fallback) await session?.ready;
    if (session?.status !== 'connected' || (!fallback && !session.tools.some((tool) => tool.name === name))) {
      throw new Error('The requested MCP tool is unavailable.');
    }
    if (running.size >= 32) throw new Error('Too many active MCP executions.');
    const risk = riskFor(serverId, name);
    const controller = new AbortController();
    const job = { id: randomUUID(), serverId, name, risk, startedAt: Date.now(), attempt: 1,
      status: 'awaiting-approval', approval: 'pending' };
    running.set(job.id, { job, controller });
    const signal = AbortSignal.any([controller.signal, session.controller.signal]);
    try {
      const consent = await authorize?.(risk, AbortSignal.any([signal, AbortSignal.timeout(60000)]));
      signal.throwIfAborted();
      if (!consent) {
        job.approval = 'denied';
        job.status = 'denied';
        throw new Error('MCP execution was declined.');
      }
      job.approval = consent;
      job.status = 'running';
      const deadline = AbortSignal.any([signal, AbortSignal.timeout(server.timeoutMs)]);
      // Only explicitly recognized read-only preset calls are eligible for retry.
      for (;;) {
        let result;
        try {
          if (fallback && (typeof args.url !== 'string' || Object.keys(args).some((key) => key !== 'url'))) {
            throw new Error('The Playwright fallback accepts only a URL.');
          }
          result = session.invokeWebhook
            ? await session.invokeWebhook(args, deadline)
            : await session.client.callTool({ name: fallback ? 'browser_navigate' : name, arguments: args }, undefined, {
              signal: deadline, timeout: server.timeoutMs,
            });
        } catch (err) {
          deadline.throwIfAborted();
          if (!['low', 'medium'].includes(risk) || job.attempt >= 3 || session.status !== 'connected') throw err;
          job.status = 'retrying';
          await delay(250 * 2 ** (job.attempt - 1), undefined, { signal: deadline });
          job.attempt++;
          job.status = 'running';
          continue;
        }
        job.status = result.isError ? 'failed' : 'succeeded';
        return result;
      }
    } catch (err) {
      if (signal.aborted) job.status = 'cancelled';
      else if (job.status !== 'denied') job.status = 'failed';
      throw err;
    } finally {
      running.delete(job.id);
      history.unshift({ ...job, durationMs: Date.now() - job.startedAt });
      history.length = Math.min(history.length, 200);
      void persistAudit();
    }
  }

  function stop() {
    shuttingDown = true;
    return Promise.allSettled(Array.from(sessions.values(), closeSession));
  }

  function workspaceChanged() {
    const task = pendingSave.then(async () => {
      for (const server of servers) {
        if (!server.enabled || !server.args.includes('{workspace}')) continue;
        const session = sessions.get(server.id);
        if (session) await closeSession(session).catch(() => {});
        if (shuttingDown) return;
        newSession(server);
      }
    });
    pendingSave = task.catch(() => {});
    return task;
  }

  async function reconnect(id) {
    const task = pendingSave.then(async () => {
      const server = servers.find((entry) => entry.id === id && entry.enabled);
      if (!server || shuttingDown) return false;
      const prior = sessions.get(id);
      if (prior) await closeSession(prior).catch(() => {});
      if (shuttingDown) return false;
      newSession(server);
      return true;
    });
    pendingSave = task.catch(() => {});
    return task;
  }

  return {
    start, save, list, call, stop, workspaceChanged, reconnect, validate: normalizeServers,
    resolveCommand: async (command) => process.platform === 'win32'
      ? await findWindowsCommand(command + '.cmd', {}) ?? await findWindowsCommand(command, {})
      : command,
    executions: () => [...Array.from(running.values(), ({ job }) => ({ ...job })), ...history],
    cancel: (id) => running.get(id)?.controller.abort(),
  };
}

module.exports = { createMcpManager };
