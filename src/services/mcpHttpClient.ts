import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { DesktopMcpConfig, DesktopMcpServer } from '../types/mikiDesktop';

export function validateRemoteMcp(config: DesktopMcpConfig): URL {
  if (!/^[\w.-]{1,64}$/.test(config.id) || !['http', 'sse', 'webhook', 'browserless'].includes(config.transport ?? '')) {
    throw new Error('Enter a valid ID and remote transport.');
  }
  const url = new URL(config.url ?? '');
  const host = url.hostname;
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || url.search
    || !/^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*$/i.test(host)
    || /\.(localhost|local|internal|lan|home|test|invalid|onion)$/i.test(host)) {
    throw new Error('Enter a public HTTPS hostname. Supply credentials through headers.');
  }
  return url;
}

export class RemoteMcpClient {
  private client?: Client;
  private lifetime = new AbortController();

  readonly profile: DesktopMcpConfig;
  private readonly endpoint: URL;

  constructor(profile: DesktopMcpConfig) {
    this.endpoint = validateRemoteMcp(profile);
    this.profile = profile;
  }

  private request: typeof fetch = async (input, init) => {
    const destination = new URL(input instanceof Request ? input.url : String(input));
    if (destination.origin !== this.endpoint.origin) throw new Error('Cross-origin MCP requests are blocked.');
    const headers = new Headers(init?.headers);
    for (const [name, value] of Object.entries(this.profile.headers ?? {})) {
      if (!/^[a-z][a-z0-9-]{0,63}$/i.test(name)
        || /^(host|cookie|origin|referer|connection|content-length|content-type|transfer-encoding|accept|upgrade|mcp-.*|last-event-id|proxy-.*|sec-.*)$/i.test(name)
        || typeof value !== 'string' || !/^[\x20-\x7e]{1,8192}$/.test(value)) {
        throw new Error('Invalid or reserved request header.');
      }
      headers.set(name, value);
    }
    return fetch(destination, {
      ...init, headers, credentials: 'omit', redirect: 'error', cache: 'no-store',
      signal: AbortSignal.any([this.lifetime.signal, ...(init?.signal ? [init.signal] : [])]),
    });
  };

  async connect(): Promise<DesktopMcpServer['tools']> {
    const { transport } = this.profile;
    if (transport === 'webhook' || transport === 'browserless') {
      const response = await this.request(this.endpoint, { method: 'OPTIONS', signal: AbortSignal.timeout(6000) });
      await response.body?.cancel();
      if (response.status >= 500 || [401, 403].includes(response.status)) throw new Error('Connector probe failed.');
      return [{ name: transport === 'webhook' ? 'trigger_workflow' : 'render_page', inputSchema: { type: 'object' }, risk: 'high' }];
    }
    const client = new Client({ name: 'miki-mobile', version: '1.0.0' });
    this.client = client;
    const options = { fetch: this.request, eventSourceInit: { fetch: this.request } };
    const handshake = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const connect = client.connect(transport === 'sse' ? new SSEClientTransport(this.endpoint, options)
        : new StreamableHTTPClientTransport(this.endpoint, options),
      { timeout: 12000, signal: AbortSignal.any([this.lifetime.signal, handshake.signal]) });
      const expired = new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => { handshake.abort(); reject(new Error('MCP handshake timed out.')); }, 12500);
      });
      await Promise.race([connect, expired]);
      clearTimeout(timer);
      const tools: DesktopMcpServer['tools'] = [];
      const cursors = new Set<string>();
      let cursor: string | undefined;
      for (let page = 0; page < 20; page += 1) {
        const result = await client.listTools(cursor ? { cursor } : undefined, { timeout: 8000, signal: this.lifetime.signal });
        tools.push(...result.tools.slice(0, Math.max(0, 500 - tools.length)).map(({ name, inputSchema }) => ({
          name, inputSchema, risk: /terminal|shell|exec|eval|wipe/i.test(name) ? 'critical' as const : 'high' as const,
        })));
        cursor = result.nextCursor;
        if (!cursor || tools.length >= 500) return tools;
        if (cursors.has(cursor)) break;
        cursors.add(cursor);
      }
      throw new Error('Invalid MCP tool pagination.');
    } catch (error) {
      await this.close();
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  async call(name: string, args: Record<string, unknown>, signal: AbortSignal) {
    const timeout = this.profile.timeoutMs ?? 60000;
    const callSignal = AbortSignal.any([signal, AbortSignal.timeout(timeout)]);
    if (this.profile.transport === 'webhook' || this.profile.transport === 'browserless') {
      const response = await this.request(this.endpoint, {
        method: 'POST', signal: callSignal,
        headers: { 'content-type': 'application/json' }, body: JSON.stringify(args),
      });
      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      let output = '';
      if (reader) {
        try {
          while (output.length < 24000) {
            const { done, value } = await reader.read();
            if (done) break;
            output += decoder.decode(value.subarray(0, 24000 - output.length), { stream: true });
          }
        } finally {
          await reader.cancel().catch(() => {});
        }
      }
      return { ok: response.ok, output: output + decoder.decode() };
    }
    if (!this.client) throw new Error('MCP server is offline.');
    const response = await this.client.callTool({ name, arguments: args }, undefined, { signal: callSignal, timeout });
    const text = Array.isArray(response.content) ? response.content
      .filter((item) => item?.type === 'text' && typeof item.text === 'string').map((item) => item.text).join('\n') : '';
    return { ok: !response.isError, output: (text || JSON.stringify(response.structuredContent) || 'MCP returned no text.').slice(0, 24000) };
  }

  async close() {
    this.lifetime.abort();
    await this.client?.close().catch(() => {});
    this.client = undefined;
  }
}
