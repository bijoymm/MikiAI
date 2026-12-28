import type { DesktopWebResult } from '../types/mikiDesktop';

export type ResearchIntent = 'social' | 'news' | 'general';

export type TrendCategory =
  | 'all'
  | 'politics'
  | 'economy'
  | 'entertainment'
  | 'sports'
  | 'tech'
  | 'cyber'
  | 'social';

export type TrendEdition = 'BD' | 'International' | 'Social';

export type TrendPlatform =
  | 'Google News'
  | 'Prothom Alo'
  | 'The Daily Star'
  | 'Kaler Kantho'
  | 'Jugantor'
  | 'BDNews24'
  | 'BBC'
  | 'Reuters'
  | 'Al Jazeera'
  | 'CNN'
  | 'The Guardian'
  | 'BleepingComputer'
  | 'The Hacker News'
  | 'KrebsOnSecurity'
  | 'Facebook'
  | 'X / Twitter'
  | 'LinkedIn'
  | 'TikTok'
  | 'Instagram'
  | 'Hacker News'
  | 'Web';

export interface TrendItem {
  id: string;
  platform: TrendPlatform;
  category?: TrendCategory;
  edition?: TrendEdition;
  title: string;
  summary: string;
  url: string;
  publishedAt?: string;
}

export interface LiveTrendsResult {
  intent: ResearchIntent;
  category: TrendCategory;
  items: TrendItem[];
  summary: string;
  providerUsed: string;
}

export interface FetchLiveTrendsOptions {
  skipCache?: boolean;
  skipWorker?: boolean;
  fetchFn?: typeof fetch;
  nowMs?: number;
}

export const BD_NEWSPAPERS = [
  'Prothom Alo',
  'The Daily Star',
  'Kaler Kantho',
  'Jugantor',
  'BDNews24',
  'Samakal',
  'Ittefaq',
] as const;

export const INTL_NEWSPAPERS = [
  'BBC',
  'Reuters',
  'Al Jazeera',
  'CNN',
  'The Guardian',
] as const;

export const TREND_CATEGORIES: Array<{ id: TrendCategory; label: string; labelBn: string }> = [
  { id: 'all', label: 'All', labelBn: 'সব' },
  { id: 'politics', label: 'Politics', labelBn: 'রাজনীতি' },
  { id: 'economy', label: 'Economy', labelBn: 'অর্থনীতি' },
  { id: 'sports', label: 'Sports', labelBn: 'খেলাধুলা' },
  { id: 'tech', label: 'Tech', labelBn: 'প্রযুক্তি' },
  { id: 'entertainment', label: 'Ent.', labelBn: 'বিনোদন' },
  { id: 'cyber', label: 'Cyber', labelBn: 'সাইবার ও ব্যাংকিং' },
  { id: 'social', label: 'Social', labelBn: 'সোশ্যাল মিডিয়া' },
];

const WORKER_NEWS_URL = 'https://miki-cloud-fallback.mavxon.workers.dev/news';
const CACHE_TTL_MS = 90000;
const STALE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const feedCache = new Map<string, { expiresAt: number; items: TrendItem[] }>();
export function clearLiveTrendsCache(): void {
  feedCache.clear();
}

export function detectResearchIntent(prompt: string): ResearchIntent {
  const p = prompt.toLowerCase();
  if (
    /\b(social\s*media|facebook|fb|twitter|x\.com|linkedin|tiktok|tik\s*tok|instagram|insta|ig|reel|viral|trending|trend)\b/.test(
      p
    ) ||
    /(সোশ্যাল|ফেসবুক|টুইটার|টিকটক|ইনস্টাগ্রাম|লিংকডইন|ট্রেন্ড)/.test(p)
  ) {
    return 'social';
  }
  if (
    /\b(news|headline|headlines|newspaper|paper|today|latest|current|breaking|update|khobor|ajker|politics|rajniti|economy|orthoniti|sports|khela|cricket|football|entertainment|binodon|cyber|bank|prothom\s*alo|daily\s*star|bbc|reuters|cnn|al\s*jazeera|guardian|kaler\s*kantho|jugantor|bdnews)\b/.test(
      p
    ) ||
    /(খবর|আজকের|ব্রেকিং|নিউজ|আপডেট|পত্রিকা|রাজনীতি|অর্থনীতি|বিনোদন|খেলা|প্রযুক্তি|সাইবার|ব্যাংক|প্রথম আলো|যুগান্তর|কালের কণ্ঠ|তারেক|ক্ষমতা|প্রধানমন্ত্রী|সরকার)/.test(
      p
    )
  ) {
    return 'news';
  }
  return 'general';
}

export function detectTrendCategory(prompt: string): TrendCategory {
  const p = prompt.toLowerCase();
  if (
    /\b(social\s*media|facebook|fb|twitter|x\.com|linkedin|tiktok|tik\s*tok|instagram|insta|reel|viral)\b/.test(
      p
    ) ||
    /(সোশ্যাল|ফেসবুক|টুইটার|টিকটক|ইনস্টাগ্রাম|লিংকডইন)/.test(p)
  ) {
    return 'social';
  }
  if (
    /\b(cyber|hack|breach|ransomware|phishing|malware|bank\s*website|banking\s*down|outage|security)\b/.test(
      p
    ) ||
    /(সাইবার|হ্যাক|ব্যাংক|ওয়েবসাইট|ওয়েবসাইট|বন্ধ|নিরাপত্তা)/.test(p)
  ) {
    return 'cyber';
  }
  if (
    /\b(politic|election|government|minister|parliament|pm|president|rajniti|tarek|tarique|bnp|awami|jamat)\b/.test(
      p
    ) ||
    /(রাজনীতি|সরকার|নির্বাচন|মন্ত্রী|সংসদ|তারেক|ক্ষমতা|প্রধানমন্ত্রী)/.test(p)
  ) {
    return 'politics';
  }
  if (
    /\b(econom|business|finance|market|stock|dollar|inflation|gdp|trade|orthoniti|remittance|bank)\b/.test(
      p
    ) ||
    /(অর্থনীতি|ব্যবসা|বাজার|ডলার|মুদ্রাস্ফীতি|রেমিট্যান্স|ব্যাংকিং)/.test(p)
  ) {
    return 'economy';
  }
  if (
    /\b(sport|cricket|football|soccer|match|tournament|ipl|bpl|fifa|world\s*cup|khela)\b/.test(
      p
    ) ||
    /(খেলা|ক্রিকেট|ফুটবল|ম্যাচ|টুর্নামেন্ট|বিশ্বকাপ)/.test(p)
  ) {
    return 'sports';
  }
  if (
    /\b(entertain|movie|film|cinema|music|song|celebrity|drama|natok|bollywood|hollywood|binodon)\b/.test(
      p
    ) ||
    /(বিনোদন|সিনেমা|মুভি|গান|নাটক|অভিনেতা|তারকা)/.test(p)
  ) {
    return 'entertainment';
  }
  if (
    /\b(tech|technology|ai|software|startup|apple|google|openai|chip|phone|laptop|gadget|projukti)\b/.test(
      p
    ) ||
    /(প্রযুক্তি|টেক|সফটওয়্যার|এআই|ফোন|ল্যাপটপ)/.test(p)
  ) {
    return 'tech';
  }
  return 'all';
}

export function inferPlatformFromText(text: string, fallback: TrendPlatform): TrendPlatform {
  const lower = text.toLowerCase();
  if (/(prothom\s*alo|প্রথম আলো)/.test(lower)) return 'Prothom Alo';
  if (/(the\s*daily\s*star|dailystar|ডেইলি স্টার)/.test(lower)) return 'The Daily Star';
  if (/(kaler\s*kantho|কালের কণ্ঠ)/.test(lower)) return 'Kaler Kantho';
  if (/(jugantor|যুগান্তর)/.test(lower)) return 'Jugantor';
  if (/(bdnews24|bdnews|বিডিনিউজ)/.test(lower)) return 'BDNews24';
  if (/\bbleepingcomputer\b/.test(lower)) return 'BleepingComputer';
  if (/\bthe\s*hacker\s*news\b/.test(lower)) return 'The Hacker News';
  if (/\bkrebs\s*on\s*security\b/.test(lower)) return 'KrebsOnSecurity';
  if (/\bbbc\b|বিবিসি/.test(lower)) return 'BBC';
  if (/\breuters\b|রয়টার্স/.test(lower)) return 'Reuters';
  if (/(al\s*jazeera|aljazeera|আল জাজিরা)/.test(lower)) return 'Al Jazeera';
  if (/\bcnn\b/.test(lower)) return 'CNN';
  if (/(the\s*guardian|guardian)/.test(lower)) return 'The Guardian';
  if (/\b(tiktok|tik\s*tok)\b/.test(lower)) return 'TikTok';
  if (/\b(instagram|insta|reels)\b/.test(lower)) return 'Instagram';
  if (/\b(facebook|meta\s*fb|\bfb\b)\b/.test(lower)) return 'Facebook';
  if (/\b(twitter|x\.com|tweet)\b/.test(lower)) return 'X / Twitter';
  if (/\b(linkedin)\b/.test(lower)) return 'LinkedIn';
  return fallback;
}

export function inferEditionFromPlatform(
  platform: TrendPlatform,
  fallback: TrendEdition = 'International'
): TrendEdition {
  if (
    platform === 'Prothom Alo' ||
    platform === 'The Daily Star' ||
    platform === 'Kaler Kantho' ||
    platform === 'Jugantor' ||
    platform === 'BDNews24'
  ) {
    return 'BD';
  }
  if (
    platform === 'BBC' ||
    platform === 'Reuters' ||
    platform === 'Al Jazeera' ||
    platform === 'CNN' ||
    platform === 'The Guardian' ||
    platform === 'BleepingComputer' ||
    platform === 'The Hacker News' ||
    platform === 'KrebsOnSecurity' ||
    platform === 'Hacker News'
  ) {
    return 'International';
  }
  if (
    platform === 'Facebook' ||
    platform === 'X / Twitter' ||
    platform === 'LinkedIn' ||
    platform === 'TikTok' ||
    platform === 'Instagram'
  ) {
    return 'Social';
  }
  return fallback;
}

export function stripHtml(raw: string): string {
  return raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractCleanSearchTopic(prompt: string): string {
  return prompt
    .replace(/[?!।,;:]+/g, ' ')
    .replace(
      /\b(give me|tell me|read|show|fetch|latest|today'?s?|news|headlines?|about|ajker|khobor|dao|bolo|newspaper|paper|all|what is|who is|how long|has been|are there|please|top|politics|economy|sports|tech|entertainment|cyber|social|trending)\b/gi,
      ' '
    )
    .replace(
      /(সর্বশেষ|আজকের|খবর|দাও|বলো|পত্রিকা|সব|শিরোনাম|জানাও|দেখাও|কি|কী|কতদিন|ধরে|আছে|আছেন|হয়েছে|হয়েছেন|সম্পর্কে)/g,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizePublishedAt(raw?: string): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  // Convert `YYYY-MM-DD HH:mm:ss` into ISO-safe `YYYY-MM-DDTHH:mm:ssZ` for cross-browser parsing
  const isoCandidate = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(trimmed)
    ? `${trimmed.replace(' ', 'T')}Z`
    : trimmed;
  const ms = Date.parse(isoCandidate);
  if (!Number.isFinite(ms)) return trimmed.slice(0, 16);
  return new Date(ms).toISOString().slice(0, 16).replace('T', ' ');
}

export function isFreshItem(publishedAt: string | undefined, nowMs = Date.now()): boolean {
  if (!publishedAt) return true;
  const isoCandidate = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(publishedAt)
    ? `${publishedAt.replace(' ', 'T')}Z`
    : publishedAt;
  const ms = Date.parse(isoCandidate);
  if (!Number.isFinite(ms)) return true;
  // Allow slight future clock drift (+24h), reject anything older than 14 days
  return nowMs - ms <= STALE_MAX_AGE_MS && ms <= nowMs + 24 * 60 * 60 * 1000;
}

function toTrendItem(result: DesktopWebResult, category: TrendCategory): TrendItem {
  const platform = inferPlatformFromText(result.source + ' ' + result.url, 'Web');
  return { id: result.url, platform, category, edition: inferEditionFromPlatform(platform),
    title: result.title, summary: result.snippet, url: result.url, publishedAt: normalizePublishedAt(result.publishedAt) };
}

export async function fetchLiveNewsAndTrends(
  rawPrompt: string,
  forcedIntent: ResearchIntent | 'auto' = 'auto',
  forcedCategory: TrendCategory | 'auto' = 'auto',
  options: FetchLiveTrendsOptions = {},
): Promise<LiveTrendsResult> {
  const prompt = rawPrompt.trim() || 'top news today';
  const category = forcedCategory === 'auto' ? detectTrendCategory(prompt) : forcedCategory;
  const intent = forcedIntent !== 'auto' ? forcedIntent : category === 'social' ? 'social' : detectResearchIntent(prompt);
  const now = options.nowMs ?? Date.now();
  const cacheKey = JSON.stringify([prompt, category, intent, options.skipWorker]);
  const cached = !options.skipCache && feedCache.get(cacheKey);
  let providerUsed = 'Live web search';
  let items: TrendItem[] = [];
  const search = typeof window !== 'undefined' && !options.fetchFn ? window.mikiDesktop?.liveSearch : undefined;
  if (cached && cached.expiresAt > now) {
    items = cached.items;
    providerUsed = search ? providerUsed : 'MIKI Live News';
  } else if (search) {
    const response = await search(prompt).catch(() => undefined);
    if (response?.ok) items = (response.data?.results ?? []).map((result) => toTrendItem(result, category));
  } else if (!options.skipWorker && intent !== 'social') {
    providerUsed = "MIKI Live News";
    try {
      const url = new URL(WORKER_NEWS_URL);
      url.search = new URLSearchParams({ q: prompt, category }).toString();
      const response = await (options.fetchFn ?? fetch)(url, { signal: AbortSignal.timeout(5000) });
      if (response.ok) {
        const data: { items?: TrendItem[]; providerUsed?: string } = await response.json();
        if (Array.isArray(data.items)) items = data.items;
        providerUsed = data.providerUsed || providerUsed;
      }
    } catch { /* A failed provider returns an empty result. */ }
  }
  const seen = new Set<string>();
  items = items.filter(({ url, title }) => {
    if (!title || typeof url !== 'string' || !/^https?:\/\//i.test(url) || seen.has(url)) return false;
    seen.add(url);
    return true;
  });
  if (items.length && !options.skipCache) {
    if (feedCache.size >= 100) feedCache.clear();
    feedCache.set(cacheKey, { expiresAt: now + CACHE_TTL_MS, items });
  }
  const summary = items.length
    ? items.slice(0, 10).map((item, index) => [index + 1 + ". " + item.title, item.publishedAt, item.url].filter(Boolean).join(" ? ")).join("\n")
    : "?? ?????????? ???? ???? ??? ????? ??????";
  return { intent, category, items, summary, providerUsed };
}
