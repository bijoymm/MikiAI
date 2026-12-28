/** Native multi-engine entity search with public API fallbacks for browser builds. */

export interface EntityLookupResult {
  found: boolean;
  query: string;
  title: string;
  description: string;
  extract: string;
  url: string;
  source: 'Wikipedia (BN)' | 'Wikipedia (EN)' | 'DuckDuckGo' | 'Live Web' | 'None';
  alternatives: Array<{ title: string; snippet: string; url: string; source: string }>;
}

const LOOKUP_TIMEOUT_MS = 6500;

function stripMarkup(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractEntityQuery(rawPrompt: string): string {
  const bnStopwords = new Set([
    'সম্পর্কে', 'সম্বন্ধে', 'ব্যাপারে', 'কে', 'কী', 'কি', 'জানাও', 'বলো', 'বলুন',
    'খুঁজে', 'গুগলে', 'গুগল', 'সার্চ', 'কতদিন', 'কত', 'দিন', 'ধরে', 'ক্ষমতায়',
    'ক্ষমতায়', 'আছে', 'আছেন', 'ছিলেন', 'হয়েছে', 'হয়েছে', 'কখন', 'কোথায়',
    'কোথায়', 'তাঁর', 'তার', 'একটু', 'আমাকে', 'দাও', 'নিয়ে', 'নিয়ে', 'জীবনী',
    'তথ্য', 'বিস্তারিত', 'কোন', 'কেমন',
  ]);
  const cleaned = rawPrompt
    .replace(/[?!।,;:()"'`]+/g, ' ')
    .replace(
      /\b(who\s+is|who\s+was|tell\s+me\s+about|what\s+is|what\s+about|search\s+(for|google|about)|google|look\s+up|find\s+out\s+about|info\s+about|information\s+about|biography\s+of|how\s+long\s+has|has\s+been\s+in\s+power|is\s+currently|please|can\s+you|ke|somporke|shomporke|jante\s+chai|bolo|janao|khujo|koto\s+din\s+dhore|khomotay\s+ache|in\s+power|current\s+role)\b/gi,
      ' '
    )
    .split(/\s+/)
    .filter((tok) => tok && !bnStopwords.has(tok))
    .join(' ')
    .trim();

  return cleaned || rawPrompt.trim();
}

export function isEntityOrFactQuery(rawPrompt: string): boolean {
  const p = rawPrompt.trim();
  if (!p) return false;
  const lower = p.toLowerCase();

  // Pure generic news/headline requests stay on RSS feeds
  const isGenericNews =
    /\b(headlines?|breaking\s+news|today'?s?\s+news|top\s+news|latest\s+news|newspaper|social\s+media|trending|viral)\b/i.test(
      p
    ) && !/\b(who\s+is|tell\s+me\s+about|biography|somporke|সম্পর্কে|কে\s|কতদিন)\b/i.test(p);
  if (isGenericNews) return false;

  if (
    /\b(who\s+is|who\s+was|tell\s+me\s+about|what\s+is|biography|profile\s+of|google|look\s+up|search\s+about|search\s+for|info\s+about|somporke|shomporke|how\s+long|in\s+power)\b/.test(
      lower
    )
  ) {
    return true;
  }

  if (
    /(সম্পর্কে|সম্বন্ধে|ব্যাপারে|কে\?|কে\s|কতদিন|ক্ষমতায়|ক্ষমতায়|জীবনী|পরিচয়|পরিচয়|গুগলে|খুঁজে)/.test(
      p
    )
  ) {
    return true;
  }

  // Bengali or English short name / question without newspaper keywords
  const hasNewspaperWord =
    /(খবর|নিউজ|পত্রিকা|শিরোনাম|রাজনীতি|অর্থনীতি|খেলা|বিনোদন|প্রযুক্তি|সাইবার|সোশ্যাল|news|paper|rss|feed|sport|economy|tech|cyber|social)/i.test(
      p
    );
  const words = extractEntityQuery(p).split(/\s+/).filter((w) => w.length >= 2);
  if (!hasNewspaperWord && words.length >= 1 && words.length <= 5) {
    return true;
  }

  return false;
}

async function fetchJsonSafe(
  url: string,
  fetchFn: typeof fetch = fetch,
  timeoutMs = LOOKUP_TIMEOUT_MS
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { signal: controller.signal });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

interface WikiSearchResponse {
  query?: {
    search?: Array<{
      title?: string;
      snippet?: string;
    }>;
  };
}

interface WikiSummaryResponse {
  title?: string;
  description?: string;
  extract?: string;
  content_urls?: {
    desktop?: {
      page?: string;
    };
  };
}

interface DdgResponse {
  Heading?: string;
  AbstractText?: string;
  AbstractURL?: string;
  RelatedTopics?: Array<{
    Text?: string;
    FirstURL?: string;
  }>;
}

async function lookupWikipediaLang(
  lang: 'bn' | 'en',
  query: string,
  fetchFn: typeof fetch
): Promise<EntityLookupResult | null> {
  const base = `https://${lang}.wikipedia.org`;
  const searchUrl = `${base}/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(
    query
  )}&srlimit=3&utf8=1&format=json&origin=*`;

  const searchData = (await fetchJsonSafe(searchUrl, fetchFn)) as WikiSearchResponse | null;
  const hits = searchData?.query?.search ?? [];
  if (hits.length === 0 || !hits[0]?.title) return null;

  const topTitle = hits[0].title;
  const summaryUrl = `${base}/api/rest_v1/page/summary/${encodeURIComponent(topTitle)}`;
  const summaryData = (await fetchJsonSafe(summaryUrl, fetchFn)) as WikiSummaryResponse | null;

  const extract = stripMarkup(summaryData?.extract || hits[0].snippet || '');
  if (!extract || extract.length < 15) return null;

  const pageUrl =
    summaryData?.content_urls?.desktop?.page ||
    `${base}/wiki/${encodeURIComponent(topTitle.replace(/\s+/g, '_'))}`;

  const sourceLabel = lang === 'bn' ? 'Wikipedia (BN)' : 'Wikipedia (EN)';
  const alternatives = hits.slice(1).map((h) => ({
    title: h.title || query,
    snippet: stripMarkup(h.snippet || ''),
    url: `${base}/wiki/${encodeURIComponent((h.title || '').replace(/\s+/g, '_'))}`,
    source: sourceLabel,
  }));

  return {
    found: true,
    query,
    title: summaryData?.title || topTitle,
    description: summaryData?.description || '',
    extract: extract.slice(0, 1200),
    url: pageUrl,
    source: sourceLabel,
    alternatives,
  };
}

async function lookupDuckDuckGo(
  query: string,
  fetchFn: typeof fetch
): Promise<EntityLookupResult | null> {
  const url = `https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`;
  const data = (await fetchJsonSafe(url, fetchFn)) as DdgResponse | null;
  if (!data) return null;

  const extract = stripMarkup(data.AbstractText || '');
  const related = (data.RelatedTopics ?? [])
    .filter((t) => t?.Text && t?.FirstURL)
    .slice(0, 3)
    .map((t) => ({
      title: stripMarkup(t.Text || '').slice(0, 60),
      snippet: stripMarkup(t.Text || ''),
      url: t.FirstURL || `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
      source: 'DuckDuckGo',
    }));

  if (!extract && related.length === 0) return null;

  return {
    found: true,
    query,
    title: data.Heading || query,
    description: 'DuckDuckGo Instant Answer',
    extract: extract || related[0].snippet,
    url: data.AbstractURL || related[0]?.url || `https://duckduckgo.com/?q=${encodeURIComponent(query)}`,
    source: 'DuckDuckGo',
    alternatives: related,
  };
}

export async function searchPersonOrEntity(
  rawPrompt: string,
  fetchFn: typeof fetch = fetch
): Promise<EntityLookupResult> {
  const query = extractEntityQuery(rawPrompt);
  if (!query) {
    return {
      found: false,
      query: '',
      title: '',
      description: '',
      extract: '',
      url: '',
      source: 'None',
      alternatives: [],
    };
  }

  const hasBengali = /[\u0980-\u09FF]/.test(query);
  const search = typeof window !== 'undefined' && fetchFn === fetch ? window.mikiDesktop?.liveSearch : undefined;
  if (search) {
    const response = await search(rawPrompt.trim()).catch(() => undefined);
    const [first, ...otherResults] = response?.ok ? (response.data?.results ?? []) : [];
    if (first) {
      return {
        found: true,
        query,
        title: first.title,
        description: first.source,
        extract: first.snippet,
        url: first.url,
        source: 'Live Web',
        alternatives: otherResults,
      };
    }
    return { found: false, query, title: query, description: '', extract: '', url: '', source: 'None', alternatives: [] };
  }
  // Query both Bengali & English Wikipedia in parallel (prioritize user's language)
  const [bnRes, enRes, ddgRes] = await Promise.all([
    hasBengali ? lookupWikipediaLang('bn', query, fetchFn) : Promise.resolve(null),
    lookupWikipediaLang('en', query, fetchFn),
    lookupDuckDuckGo(query, fetchFn),
  ]);

  const ordered = hasBengali ? [bnRes, enRes, ddgRes] : [enRes, ddgRes, bnRes];
  const winner = ordered.find((r) => r && r.found && r.extract.length >= 20);
  if (winner) return winner;

  // Retry Bengali fallback for non-Bengali prompt just in case
  if (!hasBengali) {
    const bnFallback = await lookupWikipediaLang('bn', query, fetchFn);
    if (bnFallback && bnFallback.found) return bnFallback;
  }

  return {
    found: false,
    query,
    title: query,
    description: '',
    extract: '',
    url: `https://www.google.com/search?q=${encodeURIComponent(query)}`,
    source: 'None',
    alternatives: [],
  };
}
