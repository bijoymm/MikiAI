const http = require('node:http');
const https = require('node:https');
const dns = require('node:dns');
const { BlockList } = require('node:net');
const zlib = require('node:zlib');

const blocked = new BlockList();
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
  ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24],
  ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3],
]) blocked.addSubnet(address, bits);
const publicV6 = new BlockList();
publicV6.addSubnet('2000::', 3, 'ipv6');

function publicAddress(address, family) {
  return family === 4 ? !blocked.check(address) : publicV6.check(address, 'ipv6');
}

function getPage(url, signal, redirects = 0) {
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password ||
      (url.port && !['80', '443'].includes(url.port)) || redirects > 5) {
    throw new Error('Only public HTTP(S) pages are supported.');
  }
  const hostname = url.hostname.replace(/^\[|\]$/g, '');
  return new Promise((resolve, reject) => {
    dns.lookup(hostname, { all: true }, (error, addresses) => {
      if (error) return reject(error);
      const endpoint = addresses.find(({ address, family }) => publicAddress(address, family));
      if (!endpoint) return reject(new Error('The host has no public network address.'));
      const client = url.protocol === 'https:' ? https : http;
      const request = client.get(url, {
        signal,
        family: endpoint.family,
        autoSelectFamily: false,
        lookup: (_host, _options, callback) => callback(null, endpoint.address, endpoint.family),
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36',
          Accept: 'text/html,application/xhtml+xml,text/plain,application/json,application/xml',
          'Accept-Encoding': 'gzip, deflate, br',
        },
      }, async (response) => {
        try {
          if ([301, 302, 303, 307, 308].includes(response.statusCode) && response.headers.location) {
            response.destroy();
            return resolve(await getPage(new URL(response.headers.location, url), signal, redirects + 1));
          }
          const type = response.headers['content-type'] || '';
          if (response.statusCode !== 200 || !/text\/|html|json|xml|javascript/i.test(type)) {
            response.destroy();
            return reject(new Error('Unsupported page response (HTTP ' + response.statusCode + ').'));
          }
          const decoder = { gzip: zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress }[response.headers['content-encoding']];
          const stream = decoder ? response.pipe(decoder()) : response;
          if (decoder) response.on('error', (err) => stream.destroy(err));
          const cap = 3 * 1024 * 1024;
          let size = 0;
          const chunks = [];
          for await (const chunk of stream) {
            chunks.push(chunk.subarray(0, cap - size));
            size += chunk.length;
            if (size > cap) {
              response.destroy();
              break;
            }
          }
          const charset = type.match(/charset\s*=\s*["']?([^;"'\s]+)/i)?.[1];
          let decoderText;
          try { decoderText = new TextDecoder(charset || 'utf-8'); }
          catch { decoderText = new TextDecoder(); }
          resolve({ url, type, headers: response.headers, raw: decoderText.decode(Buffer.concat(chunks)), truncated: size > cap });
        } catch (err) {
          reject(err);
        }
      });
      request.on('error', reject);
    });
  });
}

const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–' };
function decode(text) {
  return text.replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (full, value) => {
    if (!value.startsWith('#')) return entities[value] ?? full;
    const number = value[1].toLowerCase() === 'x' ? parseInt(value.slice(2), 16) : Number(value.slice(1));
    return number <= 0x10ffff ? String.fromCodePoint(number) : full;
  });
}

function inlineText(html) {
  return decode(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
}

function parseDdg(html, base) {
  const anchors = [...html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)];
  const results = [];
  for (const [index, anchor] of anchors.entries()) {
    if (!/\bclass\s*=\s*["'][^"']*\b(?:result__a|result-link)\b/i.test(anchor[1])) continue;
    const href = anchor[1].match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i);
    if (!href) continue;
    try {
      let target = new URL(decode(href[1] ?? href[2] ?? href[3]), base);
      if (/(^|\.)duckduckgo\.com$/i.test(target.hostname)) {
        const destination = target.searchParams.get('uddg');
        if (!destination) continue;
        target = new URL(destination);
      }
      if (!['http:', 'https:'].includes(target.protocol) || target.username || target.password) continue;
      const between = html.slice(anchor.index + anchor[0].length, anchors[index + 8]?.index ?? html.length);
      const snippet = between.match(/<(?:a|div|td)\b[^>]*\bclass\s*=\s*["'][^"']*(?:result__snippet|result-snippet)[^"']*["'][^>]*>([\s\S]*?)<\/(?:a|div|td)>/i);
      const title = inlineText(anchor[2]);
      if (title) results.push({ title, url: target.href, snippet: inlineText(snippet?.[1] ?? ''), source: 'DuckDuckGo' });
    } catch {
      // Ignore malformed search links.
    }
  }
  return results;
}

function localeForQuery(query, locale) {
  const regions = [
    ['BD', /বাংলাদেশ|bangladesh|\bdhaka\b/i], ['IN', /ভারত|ইন্ডিয়া|\bindia\b/i],
    ['US', /যুক্তরাষ্ট্র|\b(?:united states|usa)\b/i], ['GB', /যুক্তরাজ্য|\b(?:united kingdom|uk)\b/i],
    ['PK', /পাকিস্তান|\bpakistan\b/i], ['AU', /অস্ট্রেলিয়া|\baustralia\b/i],
    ['CA', /কানাডা|\bcanada\b/i], ['JP', /জাপান|\bjapan\b/i],
  ];
  const settings = new Intl.Locale(locale || 'en-US').maximize();
  const language = /[\u0980-\u09ff]/.test(query) ? 'bn' : settings.language;
  const country = regions.find(([, pattern]) => pattern.test(query))?.[0] || (language === 'bn' ? 'BD' : settings.region);
  return { language, country, ddgLocale: country.toLowerCase() + '-' + language };
}

function parseNews(raw) {
  const field = (item, name) => {
    const value = item.match(new RegExp('<' + name + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + name + '>', 'i'))?.[1] || '';
    return value.replace(/^<!\[CDATA\[([\s\S]*)\]\]>$/, '$1');
  };
  return Array.from(raw.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi), ([, item]) => {
    const url = decode(field(item, 'link')).trim();
    const title = inlineText(field(item, 'title'));
    const date = Date.parse(field(item, 'pubDate'));
    return { title, url, snippet: inlineText(decode(field(item, 'description'))).slice(0, 450),
      source: inlineText(field(item, 'source')) || 'Google News',
      publishedAt: Number.isFinite(date) ? new Date(date).toISOString() : undefined };
  }).filter(({ title, url }) => title && /^https?:\/\//i.test(url)).slice(0, 10);
}

async function searchWeb(rawQuery, ground, locale) {
  const query = typeof rawQuery === 'string' ? rawQuery.trim().slice(0, 1000) : '';
  if (!query) return { ok: false, output: 'Empty search query.' };
  const { language, country, ddgLocale } = localeForQuery(query, locale);
  const request = (url) => getPage(url, AbortSignal.timeout(9000));
  const searchDdg = async (endpoint) => {
    const url = new URL(endpoint);
    url.searchParams.set('q', query);
    url.searchParams.set('kl', ddgLocale);
    const page = await request(url);
    return parseDdg(page.raw, page.url).slice(0, 10);
  };
  const searchNews = async () => {
    const url = new URL('https://news.google.com/rss/search');
    url.search = new URLSearchParams({ q: query, hl: language + '-' + country, gl: country, ceid: country + ':' + language });
    return parseNews((await request(url)).raw);
  };
  const searchWiki = async (lang) => {
    const url = new URL('https://' + lang + '.wikipedia.org/w/api.php');
    url.search = new URLSearchParams({ action: 'query', list: 'search', srsearch: query, srlimit: '3', format: 'json' });
    const data = JSON.parse((await request(url)).raw);
    return (data.query?.search || []).map((match) => ({
      title: match.title,
      url: new URL('/wiki/' + encodeURIComponent(match.title.replaceAll(' ', '_')), url).href,
      snippet: inlineText(match.snippet || ''),
      source: 'Wikipedia (' + lang.toUpperCase() + ')',
    }));
  };
  const sources = await Promise.allSettled([
    ...(ground ? [Promise.resolve().then(() => ground(query))] : []),
    searchDdg('https://html.duckduckgo.com/html/'),
    searchDdg('https://lite.duckduckgo.com/lite/'),
    searchNews(),
    searchWiki(language === 'bn' ? 'bn' : 'en'),
    searchWiki(language === 'bn' ? 'en' : 'bn'),
  ]);
  const results = [];
  const seen = new Set();
  const providers = sources.flatMap((provider) => provider.status === 'fulfilled' ? [provider.value] : []);
  for (let rank = 0; rank < Math.max(0, ...providers.map((provider) => provider.length)); rank++) {
    for (const provider of providers) {
      const result = provider[rank];
      if (!result) continue;
      if (!seen.has(result.url)) {
        seen.add(result.url);
        results.push(result);
      }
    }
  }
  const items = results.slice(0, 16);
  return {
    ok: items.length > 0,
    output: items.length ? items.map(({ title, url, snippet, source, publishedAt }) =>
      [title, source, publishedAt, snippet, url].filter(Boolean).join('\n')).join('\n\n')
      : 'No live search results were returned by the available providers.',
    data: { results: items },
  };
}

async function readWeb(rawUrl) {
  try {
    const page = await getPage(new URL(rawUrl), AbortSignal.timeout(15000));
    const html = /html/i.test(page.type);
    const title = html ? inlineText(page.raw.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? '') : '';
    const dateMeta = html ? [...page.raw.matchAll(/<meta\b[^>]*>/gi)].find(([tag]) =>
      /\b(?:property|name|itemprop)\s*=\s*["'](?:article:published_time|datePublished)["']/i.test(tag))?.[0] : '';
    const published = Date.parse(dateMeta?.match(/\bcontent\s*=\s*["']([^"']+)/i)?.[1] ?? '');
    const publishedAt = Number.isFinite(published) ? new Date(published).toISOString() : undefined;
    const article = html && page.raw.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i)?.[1];
    const main = html && page.raw.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i)?.[1];
    const text = html ? decode((article || main || page.raw)
      .replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<(script|style|noscript|svg|template|nav|footer|head)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
      .replace(/<\/?(?:br|p|div|li|h[1-6]|tr|section|article)\b[^>]*>/gi, '\n')
      .replace(/<[^>]+>/g, ''))
      .split('\n').map((line) => line.replace(/[^\S\n]+/g, ' ').trim()).filter(Boolean).join('\n')
      : page.raw.trim();
    return {
      ok: Boolean(text),
      output: text ? [title || page.url.hostname, page.url.href, ...(publishedAt ? ['Published: ' + publishedAt] : []), '', text].join('\n') : 'No extractable text was returned.',
      data: { title: title || page.url.hostname, url: page.url.href, text, publishedAt, truncated: page.truncated },
    };
  } catch (err) {
    return { ok: false, output: err instanceof Error ? err.message : 'Failed to read webpage.' };
  }
}

module.exports = { searchWeb, readWeb, parseDdg, parseNews, getPage };
