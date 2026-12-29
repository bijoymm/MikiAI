const dns = require('node:dns/promises');
const http = require('node:http');
const https = require('node:https');
const { isIP, BlockList } = require('node:net');
const { Readable } = require('node:stream');
const { setTimeout: delay } = require('node:timers/promises');

const privateV4 = new BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
  ['192.168.0.0', 16], ['192.88.99.0', 24], ['198.18.0.0', 15], ['198.51.100.0', 24],
  ['203.0.113.0', 24], ['224.0.0.0', 3],
]) privateV4.addSubnet(address, bits);
const globalV6 = new BlockList();
globalV6.addSubnet('2000::', 3, 'ipv6');
const specialV6 = new BlockList();
for (const [address, bits] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) {
  specialV6.addSubnet(address, bits, 'ipv6');
}
const loopback = new BlockList();
loopback.addSubnet('127.0.0.0', 8);
loopback.addAddress('::1', 'ipv6');

function validateEndpoint(value, allowLocal = false, allowQuery = false) {
  if (typeof value !== 'string' || value.length > 2048) throw new Error('Invalid connector URL.');
  const url = new URL(value);
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const local = ['localhost', '127.0.0.1', '::1'].includes(hostname);
  if (url.username || url.password || url.hash || (!allowQuery && url.search)
    || (local ? !allowLocal || !['http:', 'https:'].includes(url.protocol) : url.protocol !== 'https:')
    || (!local && (/\.(localhost|local|internal|lan)$/.test(hostname) || (!isIP(hostname) && !hostname.includes('.'))))) {
    throw new Error('Use a public HTTPS endpoint or explicitly enable localhost. Enter credentials in headers.');
  }
  if (isIP(hostname) && !permittedAddress(hostname, local)) throw new Error('Private connector addresses are blocked.');
  return url;
}

function permittedAddress(address, local) {
  const version = isIP(address);
  if (version !== 4 && version !== 6) return false;
  if (local) return loopback.check(address, version === 4 ? 'ipv4' : 'ipv6');
  return version === 4
    ? !privateV4.check(address)
    : globalV6.check(address, 'ipv6') && !specialV6.check(address, 'ipv6');
}

function validateHeaders(input = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length > 24) {
    throw new Error('Expected a JSON object of request headers.');
  }
  return Object.fromEntries(Object.entries(input).map(([key, value]) => {
    const name = key.toLowerCase();
    if (!/^[a-z][a-z0-9-]{0,63}$/.test(name)
      || /^(host|cookie|origin|referer|connection|content-length|content-encoding|content-type|transfer-encoding|accept|upgrade|expect|te|trailer|mcp-.*|last-event-id|proxy-.*|sec-.*)$/i.test(name)
      || typeof value !== 'string' || !/^[\x20-\x7e]{1,8192}$/.test(value)) {
      throw new Error('Invalid or reserved connector header.');
    }
    return [name, value];
  }));
}

async function resolveEndpoint(url) {
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  const local = ['localhost', '127.0.0.1', '::1'].includes(hostname);
  const timer = new AbortController();
  let addresses;
  try {
    addresses = isIP(hostname) ? [{ address: hostname, family: isIP(hostname) }]
      : await Promise.race([
        dns.lookup(hostname, { all: true }),
        delay(5000, undefined, { signal: timer.signal, ref: false }).then(() => {
          throw new Error('Connector DNS timed out.');
        }),
      ]);
  } finally {
    timer.abort();
  }
  if (!addresses.length || addresses.some(({ address }) => !permittedAddress(address, local))) {
    throw new Error('Connector DNS returned a prohibited address.');
  }
  return addresses.find(({ family }) => family === 4) ?? addresses[0];
}

function connectorFetch(endpoint, allowLocal, extraHeaders, lifetime) {
  return async (input, init = {}) => {
    const url = validateEndpoint(String(input), allowLocal, true);
    if (url.origin !== endpoint.origin) throw new Error('Cross-origin MCP requests are blocked.');
    const selected = await resolveEndpoint(url);
    const signal = AbortSignal.any([lifetime, ...(init.signal ? [init.signal] : [])]);
    const headers = new Headers(init.headers);
    for (const [key, value] of Object.entries(extraHeaders)) headers.set(key, value);
    headers.set('accept-encoding', 'identity');
    return new Promise((resolve, reject) => {
      const request = (url.protocol === 'https:' ? https : http).request(url, {
        agent: false,
        method: init.method || 'GET',
        headers: Object.fromEntries(headers),
        lookup: (_host, options, callback) => options.all
          ? callback(null, [selected])
          : callback(null, selected.address, selected.family),
        signal,
      }, (res) => {
        clearTimeout(responseTimer);
        const status = res.statusCode;
        if ([301, 302, 303, 307, 308].includes(status)) {
          res.destroy();
          reject(new Error('Connector redirects are blocked.'));
          return;
        }
        const noBody = init.method === 'HEAD' || [204, 205, 304].includes(status);
        if (noBody) res.resume();
        let size = 0;
        const source = noBody ? null : Readable.from((async function* () {
          try {
            for await (const chunk of res) {
              size += chunk.length;
              if (size > 16 * 1024 * 1024) throw new Error('Connector response exceeded its limit.');
              yield chunk;
            }
          } finally {
            res.destroy();
          }
        })());
        source?.once('close', () => res.destroy());
        resolve(new Response(source ? Readable.toWeb(source) : null, { status, statusText: res.statusMessage, headers: res.headers }));
      });
      const responseTimer = setTimeout(() => request.destroy(new Error('Connector response timed out.')), 12000);
      responseTimer.unref?.();
      request.on('error', (error) => { clearTimeout(responseTimer); reject(error); });
      request.end(init.body ?? undefined);
    });
  };
}

module.exports = { connectorFetch, resolveEndpoint, validateEndpoint, validateHeaders };
