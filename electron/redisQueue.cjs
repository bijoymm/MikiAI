const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { isIP } = require('node:net');
const { validateEndpoint, resolveEndpoint } = require('./mcpNetwork.cjs');

function redisEndpoint(raw) {
  const url = new URL(raw);
  const hostname = url.hostname;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(hostname);
  if ((url.protocol !== 'rediss:' && !(local && url.protocol === 'redis:')) || url.hash || url.search
      || !/^\/?\d{0,3}$/.test(url.pathname) || raw.length > 2048 || Number(url.port || 6379) < 1) {
    throw new Error('Use rediss:// for remote Redis or redis:// on localhost.');
  }
  const endpoint = validateEndpoint((url.protocol === 'rediss:' ? 'https://' : 'http://') + hostname, local);
  return { endpoint, url, hostname: hostname.replace(/^\[|\]$/g, '') };
}

function createRedisQueue(userData, safeStorage) {
  const file = path.join(userData, 'mcp_redis.json');
  let namespace = randomUUID();
  let configured = '';
  let ready;
  let stopped = false;

  function load() {
    ready ??= (async () => {
      try {
        const data = JSON.parse(await fs.readFile(file, 'utf8'));
        if (/^[a-f0-9-]{36}$/i.test(data.namespace)) namespace = data.namespace;
        if (data.encrypted) configured = safeStorage.decryptString(Buffer.from(data.encrypted, 'base64'));
        else if (!data.disabled) configured = process.env.REDIS_URL || '';
      } catch (error) {
        if (error.code !== 'ENOENT') return;
        configured = process.env.REDIS_URL || '';
        if (configured) {
          await fs.mkdir(userData, { recursive: true });
          await fs.writeFile(file, JSON.stringify({ namespace }), { mode: 0o600 });
        }
      }
    })();
    return ready;
  }

  let changes = Promise.resolve();
  function configure(url) {
    const task = changes.then(async () => {
      await load();
      if (typeof url !== 'string') throw new Error('Enter a Redis URL.');
      if (url) redisEndpoint(url);
      if (url && !safeStorage.isEncryptionAvailable()) throw new Error('System secret storage is unavailable.');
      const encrypted = url ? safeStorage.encryptString(url).toString('base64') : undefined;
      await fs.mkdir(userData, { recursive: true });
      await fs.writeFile(file + '.tmp', JSON.stringify({ namespace, encrypted, disabled: !url }), { mode: 0o600 });
      await fs.rename(file + '.tmp', file);
      configured = url;
    });
    changes = task.catch(() => {});
    return task;
  }

  const active = new Set();
  async function use(operation) {
    await load();
    await changes;
    if (!configured || stopped) throw new Error('Redis is in standby.');
    const { endpoint, url, hostname } = redisEndpoint(configured);
    const target = await resolveEndpoint(endpoint);
    if (stopped) throw new Error('Redis is in standby.');
    const { createClient } = require('redis');
    const client = createClient({
      socket: {
        host: target.address, port: Number(url.port || 6379), connectTimeout: 2500, reconnectStrategy: false,
        ...(url.protocol === 'rediss:' ? { tls: true, servername: isIP(hostname) ? undefined : hostname,
          checkServerIdentity: (_host, certificate) => require('node:tls').checkServerIdentity(hostname, certificate) } : {}),
      },
      username: url.username ? decodeURIComponent(url.username) : undefined,
      password: url.password ? decodeURIComponent(url.password) : undefined,
      database: Number(url.pathname.slice(1) || 0),
      disableOfflineQueue: true,
    });
    client.on('error', () => {});
    active.add(client);
    const timer = setTimeout(() => { if (client.isOpen) client.destroy(); }, 6000);
    timer.unref?.();
    try {
      await client.connect();
      return await operation(client);
    } finally {
      if (client.isOpen) client.destroy();
      active.delete(client);
      clearTimeout(timer);
    }
  }

  function accountKey(userId) {
    if (typeof userId !== 'string' || !/^[a-f0-9-]{36}$/i.test(userId)) throw new Error('Sign in to use the Redis queue.');
    return 'miki:mcp:' + namespace + ':' + userId;
  }

  async function enqueue(userId, serverId, tool, args) {
    if (!/^[\w.-]{1,64}$/.test(serverId) || !/^[\w.-]{1,128}$/.test(tool)
      || !args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Invalid background job.');
    const id = randomUUID();
    const payload = JSON.stringify({ id, userId, serverId, tool, args });
    if (payload.length > 30000 || !safeStorage.isEncryptionAvailable()) throw new Error('Could not secure the background job.');
    const job = { id, server_id: serverId, tool, status: 'queued',
      encrypted: safeStorage.encryptString(payload).toString('base64') };
    return use(async (client) => {
      const key = accountKey(userId);
      await client.set(key + ':' + job.id, JSON.stringify(job), { EX: 604800 });
      await client.zAdd(key, { score: Date.now(), value: job.id });
      await client.zRemRangeByRank(key, 0, -101);
      return job.id;
    });
  }

  function jobs(userId) {
    return use(async (client) => {
      const key = accountKey(userId);
      const ids = await client.zRange(key, 0, 49, { REV: true });
      if (!ids.length) return [];
      const rows = await client.mGet(ids.map((id) => key + ':' + id));
      return rows.filter(Boolean).map((row) => {
        const { id, server_id, tool, status } = JSON.parse(row);
        return { id, server_id, tool, status };
      });
    });
  }

  async function run(userId, id, execute) {
    if (typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id)) throw new Error('Invalid background job ID.');
    const claim = await use(async (client) => {
      const key = accountKey(userId) + ':' + id;
      await client.watch(key);
      const value = await client.get(key);
      if (!value) throw new Error('Queued job is unavailable.');
      const job = JSON.parse(value);
      if (job.status !== 'queued') throw new Error('The job was already claimed.');
      const payload = JSON.parse(safeStorage.decryptString(Buffer.from(job.encrypted, 'base64')));
      if (payload.id !== id || payload.userId !== userId || payload.serverId !== job.server_id || payload.tool !== job.tool) {
        throw new Error('Queued job metadata failed validation.');
      }
      const claimed = { ...job, status: 'running' };
      await client.multi().set(key, JSON.stringify(claimed), { KEEPTTL: true }).exec();
      return { key, claimed, args: payload.args };
    });
    let status = 'failed';
    try {
      if (await execute(claim.claimed.server_id, claim.claimed.tool, claim.args)) status = 'succeeded';
    } finally {
      await use((client) => client.set(claim.key, JSON.stringify({ ...claim.claimed, status }),
        { KEEPTTL: true, XX: true }));
    }
    return status;
  }

  return {
    configure, jobs, enqueue, run,
    status: async () => use((client) => client.ping()).then(() => 'connected', () => 'standby'),
    stop() {
      stopped = true;
      for (const client of active) if (client.isOpen) client.destroy();
    },
  };
}
module.exports = { createRedisQueue };
