const fs = require('node:fs/promises');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');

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
    const command = typeof entry.command === 'string' ? entry.command.trim() : '';
    if (!command || /[\0\r\n]/.test(command)) throw new Error('Invalid executable for server ' + entry.id);
    const args = entry.args ?? [];
    const env = entry.env ?? {};
    if (!Array.isArray(args) || args.some((arg) => typeof arg !== 'string' || arg.includes('\0')) ||
        typeof env !== 'object' || Array.isArray(env) ||
        Object.entries(env).some(([key, value]) => !/^[a-z_]\w*$/i.test(key) || typeof value !== 'string' || value.includes('\0'))) {
      throw new Error('Invalid arguments or environment for server ' + entry.id);
    }
    return { id: entry.id, command, args, env, enabled: entry.enabled === true };
  });
}

function createMcpManager(userData, safeStorage, getWorkspace = () => '') {
  const configPath = path.join(userData, 'mcp_settings.json');
  let servers = [];
  let storageError = '';
  let sessions = new Map();
  let pendingSave = Promise.resolve();
  let shuttingDown = false;

  async function connect(server, session) {
    let client;
    let spawnError;
    let commandName = server.command;
    try {
      const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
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
      session.status = 'error';
      session.error = err?.code === 'MODULE_NOT_FOUND' ? 'MCP SDK is unavailable.'
        : err?.code === 'ENOENT' || spawnError ? 'Missing command: ' + commandName
        : 'Server failed to start or list tools.';
    }
  }

  async function discover(client) {
    const tools = [];
    const seen = new Set();
    let cursor;
    for (let page = 0; page < 20; page++) {
      const result = await client.listTools(cursor ? { cursor } : undefined, { timeout: 10000 });
      tools.push(...result.tools);
      cursor = result.nextCursor;
      if (!cursor) return tools;
      if (seen.has(cursor)) break;
      seen.add(cursor);
    }
    throw new Error('Invalid MCP tool pagination.');
  }

  async function applyServers(next) {
    const prior = sessions;
    sessions = new Map();
    await Promise.allSettled(Array.from(prior.values(), (session) => session.client?.close()));
    if (shuttingDown) return;
    servers = next;
    for (const server of servers) {
      if (!server.enabled) continue;
      const session = { status: 'connecting', tools: [] };
      sessions.set(server.id, session);
      session.ready = connect(server, session);
    }
  }

  async function writeSettings(data) {
    const temporary = configPath + '.tmp';
    await fs.writeFile(temporary, JSON.stringify(data, null, 2), { mode: 0o600 });
    await fs.rename(temporary, configPath);
  }

  async function start() {
    try {
      const data = JSON.parse(await fs.readFile(configPath, 'utf8'));
      const saved = Array.isArray(data.servers) ? data.servers : [];
      const next = saved.map((entry) => isLegacyFetchPreset(entry) ? { ...entry, ...FETCH_PRESET } : entry);
      const normalized = normalizeServers(next.map((entry) => ({
        ...entry,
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
        if (input[index].env === undefined && prior && server.command === prior.command &&
            JSON.stringify(server.args) === JSON.stringify(prior.args)) {
          return { ...server, env: prior.env };
        }
        return server;
      });
      const persisted = next.map(({ env, ...server }) => {
        if (!Object.keys(env).length) return server;
        if (!safeStorage.isEncryptionAvailable()) throw new Error('System secret storage is unavailable.');
        return { ...server, encryptedEnv: safeStorage.encryptString(JSON.stringify(env)).toString('base64') };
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
      if (session.status !== 'connected') return;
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
      servers: servers.map(({ env, ...server }) => {
        const session = sessions.get(server.id);
        return {
          ...(includeConfig ? { ...server, envKeys: Object.keys(env) } : { id: server.id, enabled: server.enabled }),
          status: session?.status ?? 'disabled',
          error: session?.error,
          tools: session?.tools ?? [],
        };
      }),
    };
  }

  async function call(serverId, name, args) {
    if (typeof serverId !== 'string' || typeof name !== 'string' || !args || typeof args !== 'object' || Array.isArray(args)) {
      throw new Error('Invalid MCP tool call.');
    }
    const session = sessions.get(serverId);
    await session?.ready;
    if (session?.status !== 'connected' || !session.tools.some((tool) => tool.name === name)) {
      throw new Error('The requested MCP tool is unavailable.');
    }
    return session.client.callTool({ name, arguments: args }, undefined, { timeout: 60000 });
  }

  function stop() {
    shuttingDown = true;
    return Promise.allSettled(Array.from(sessions.values(), (session) => session.client?.close()));
  }

  function workspaceChanged() {
    const task = pendingSave.then(async () => {
      for (const server of servers) {
        if (!server.enabled || !server.args.includes('{workspace}')) continue;
        await sessions.get(server.id)?.client?.close().catch(() => {});
        if (shuttingDown) return;
        const session = { status: 'connecting', tools: [] };
        sessions.set(server.id, session);
        session.ready = connect(server, session);
      }
    });
    pendingSave = task.catch(() => {});
    return task;
  }

  return { start, save, list, call, stop, workspaceChanged };
}

module.exports = { createMcpManager };
