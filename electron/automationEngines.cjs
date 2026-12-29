const path = require('node:path');
const fs = require('node:fs/promises');
const { spawn } = require('node:child_process');

const ENGINES = {
  n8n: { port: 5678, executable: 'n8n', entry: ['n8n', 'bin', 'n8n'],
    args: ['start'], env: { N8N_LISTEN_ADDRESS: '127.0.0.1', N8N_PORT: '5678' }, health: '/healthz' },
  'node-red': { port: 1880, executable: 'node-red', entry: ['node-red', 'red.js'],
    args: ['--port', '1880'], env: {}, health: '/' },
};

function createAutomationEngines(resolveCommand, userData) {
  const children = new Map();
  const launches = new Map();
  let stopped = false;

  async function isOnline(id) {
    const engine = ENGINES[id];
    try {
      const response = await fetch('http://127.0.0.1:' + engine.port + engine.health, {
        signal: AbortSignal.timeout(1800), redirect: 'error',
      });
      await response.body?.cancel();
      return response.ok || response.status === 401;
    } catch {
      return false;
    }
  }

  async function launch(id) {
    const engine = ENGINES[id];
    if (await isOnline(id)) return { ok: true, output: 'Local engine is online.' };
    if (children.has(id)) return { ok: true, output: 'Local engine is starting.' };
    const executable = await resolveCommand(engine.executable);
    if (!executable) return { ok: false, output: 'Standby: ' + id + ' is not installed or on PATH.' };
    const windows = process.platform === 'win32';
    const shim = windows && /\.(cmd|bat)$/i.test(executable);
    const command = shim ? await resolveCommand('node') : executable;
    const entry = shim ? path.join(path.dirname(executable), 'node_modules', ...engine.entry) : null;
    if (!command || (entry && !await fs.stat(entry).then((stat) => stat.isFile(), () => false))) {
      return { ok: false, output: 'Standby: the global npm installation could not be resolved.' };
    }

    const args = [...engine.args];
    if (id === 'node-red') {
      const project = path.join(userData, 'node-red');
      await fs.mkdir(project, { recursive: true });
      const config = path.join(project, 'miki-loopback.cjs');
      await fs.writeFile(config, 'module.exports = { uiHost: "127.0.0.1" };\n', { mode: 0o600 });
      args.push('--userDir', project, '--settings', config);
    }
    if (stopped) return { ok: false, output: 'Local engine manager is stopping.' };
    const child = spawn(command, entry ? [entry, ...args] : args, {
      env: { ...process.env, ...engine.env },
      shell: false, windowsHide: true, stdio: 'ignore',
    });
    children.set(id, child);
    const forget = () => { if (children.get(id) === child) children.delete(id); };
    child.on('error', forget);
    child.once('exit', forget);
    return new Promise((resolve) => {
      child.once('spawn', () => resolve({ ok: true, output: 'Starting ' + id + ' in the background.' }));
      child.once('error', () => resolve({ ok: false, output: 'Standby: could not start ' + id + '.' }));
    });
  }

  return {
    status: async () => Object.fromEntries(await Promise.all(Object.keys(ENGINES).map(async (id) =>
      [id, await isOnline(id) ? 'connected' : children.has(id) ? 'starting' : 'standby']))),
    start(id) {
      if (!Object.hasOwn(ENGINES, id)) return { ok: false, output: 'Unknown local engine.' };
      if (!launches.has(id)) {
        launches.set(id, launch(id).catch(() => ({ ok: false, output: 'Standby: engine launch failed.' }))
          .finally(() => launches.delete(id)));
      }
      return launches.get(id);
    },
    stop: () => { stopped = true; for (const child of children.values()) child.kill(); },
  };
}
module.exports = { createAutomationEngines };
