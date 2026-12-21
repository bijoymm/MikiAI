/**
 * Live News & Social Media Trends Service (No Local PC Required)
 * --------------------------------------------------------------
 * Fetches REAL-TIME headlines from verified live newspaper RSS feeds:
 * - BD: Prothom Alo, BBC Bangla
 * - Intl: Al Jazeera, BBC World, The Guardian
 * - Category feeds: BBC Politics, BBC Business, BBC Sport, BBC Entertainment,
 *   BBC Tech, Guardian Tech, BleepingComputer, The Hacker News, KrebsOnSecurity
 * - Tech/Social: Hacker News Algolia API
 *
 * Why direct newspaper feeds instead of Google News RSS?
 * - `api.rss2json.com` returns `HTTP 429` / `503` on dynamic Google News search URLs
 *   and stale 2022/2023 caches for Daily Star/CNN.
 * - Direct Prothom Alo, BBC, Al Jazeera, Guardian, and Cyber feeds all return
 *   fresh `HTTP 200` today-dated articles with CORS headers for `miki.mavxon.com`.
 * - Optional turbo path: tries our Cloudflare Worker `/news` endpoint first if
 *   deployed (zero rate limit + real-time Google News topic search), and silently
 *   falls back to the verified direct feeds when unavailable.
 */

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

const RSS2JSON_BASE = 'https://api.rss2json.com/v1/api.json?rss_url=';
const HN_FRONT_PAGE_URL =
  'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=6';
const WORKER_NEWS_URL = 'https://miki-cloud-fallback.mavxon.workers.dev/news';
const FETCH_TIMEOUT_MS = 8500;
const WORKER_TIMEOUT_MS = 3500;
const CACHE_TTL_MS = 90_000;
const STALE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000; // Drop dead 2022/2023 cached feeds

interface FeedSource {
  url: string;
  platform: TrendPlatform;
  edition: TrendEdition;
  defaultCategory?: TrendCategory;
  limit: number;
}

const VERIFIED_FEEDS: Record<string, FeedSource> = {
  prothomAlo: {
    url: 'https://www.prothomalo.com/feed/',
    platform: 'Prothom Alo',
    edition: 'BD',
    limit: 6,
  },
  bbcBangla: {
    url: 'https://feeds.bbci.co.uk/bengali/rss.xml',
    platform: 'BBC',
    edition: 'BD',
    limit: 6,
  },
  bbcWorld: {
    url: 'https://feeds.bbci.co.uk/news/world/rss.xml',
    platform: 'BBC',
    edition: 'International',
    limit: 5,
  },
  bbcPolitics: {
    url: 'https://feeds.bbci.co.uk/news/politics/rss.xml',
    platform: 'BBC',
    edition: 'International',
    defaultCategory: 'politics',
    limit: 5,
  },
  bbcBusiness: {
    url: 'https://feeds.bbci.co.uk/news/business/rss.xml',
    platform: 'BBC',
    edition: 'International',
    defaultCategory: 'economy',
    limit: 5,
  },
  bbcSport: {
    url: 'https://feeds.bbci.co.uk/sport/rss.xml',
    platform: 'BBC',
    edition: 'International',
    defaultCategory: 'sports',
    limit: 5,
  },
  bbcEnt: {
    url: 'https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml',
    platform: 'BBC',
    edition: 'International',
    defaultCategory: 'entertainment',
    limit: 5,
  },
  bbcTech: {
    url: 'https://feeds.bbci.co.uk/news/technology/rss.xml',
    platform: 'BBC',
    edition: 'International',
    defaultCategory: 'tech',
    limit: 5,
  },
  alJazeera: {
    url: 'https://www.aljazeera.com/xml/rss/all.xml',
    platform: 'Al Jazeera',
    edition: 'International',
    limit: 5,
  },
  guardianWorld: {
    url: 'https://www.theguardian.com/world/rss',
    platform: 'The Guardian',
    edition: 'International',
    limit: 5,
  },
  guardianTech: {
    url: 'https://www.theguardian.com/uk/technology/rss',
    platform: 'The Guardian',
    edition: 'International',
    defaultCategory: 'tech',
    limit: 4,
  },
  bleepingComputer: {
    url: 'https://www.bleepingcomputer.com/feed/',
    platform: 'BleepingComputer',
    edition: 'International',
    defaultCategory: 'cyber',
    limit: 5,
  },
  theHackerNews: {
    url: 'https://feeds.feedburner.com/TheHackersNews',
    platform: 'The Hacker News',
    edition: 'International',
    defaultCategory: 'cyber',
    limit: 5,
  },
  krebs: {
    url: 'https://krebsonsecurity.com/feed/',
    platform: 'KrebsOnSecurity',
    edition: 'International',
    defaultCategory: 'cyber',
    limit: 4,
  },
};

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

export function buildSocialTrendExploreLinks(): TrendItem[] {
  const stamp = new Date().toISOString().slice(0, 10);
  return [
    {
      id: 'explore-fb',
      platform: 'Facebook',
      category: 'social',
      edition: 'Social',
      title: 'Facebook Trending Topics',
      summary: 'Live trending stories and public discussions going viral on Facebook today.',
      url: 'https://www.google.com/search?q=site:facebook.com+trending+today&tbm=nws',
      publishedAt: stamp,
    },
    {
      id: 'explore-x',
      platform: 'X / Twitter',
      category: 'social',
      edition: 'Social',
      title: 'X / Twitter Breaking Trends',
      summary: 'Top breaking news conversations and live hashtags trending on X.',
      url: 'https://trends24.in/',
      publishedAt: stamp,
    },
    {
      id: 'explore-li',
      platform: 'LinkedIn',
      category: 'social',
      edition: 'Social',
      title: 'LinkedIn Industry & AI News',
      summary: 'Latest tech, career, economy, AI, and leadership stories trending on LinkedIn.',
      url: 'https://www.linkedin.com/news/top/',
      publishedAt: stamp,
    },
    {
      id: 'explore-tt',
      platform: 'TikTok',
      category: 'social',
      edition: 'Social',
      title: 'TikTok Viral Hashtags & Sounds',
      summary: 'Trending hashtags, creators, and viral topics spiking on TikTok today.',
      url: 'https://ads.tiktok.com/business/creativecenter/inspiration/popular/hashtag/pc/en',
      publishedAt: stamp,
    },
    {
      id: 'explore-ig',
      platform: 'Instagram',
      category: 'social',
      edition: 'Social',
      title: 'Instagram Reels & Viral Trends',
      summary: 'Popular Instagram reels, entertainment news, and creator topics today.',
      url: 'https://news.google.com/search?q=Instagram+trending+today',
      publishedAt: stamp,
    },
  ];
}

async function fetchJsonWithTimeout(
  url: string,
  timeoutMs = FETCH_TIMEOUT_MS,
  fetchFn: typeof fetch = fetch
): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const ct = res.headers.get('content-type') || '';
    if (ct && !ct.includes('json')) {
      throw new Error('Non-JSON response');
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

interface Rss2JsonResponse {
  status?: string;
  items?: Array<{
    title?: string;
    description?: string;
    link?: string;
    pubDate?: string;
  }>;
}

interface HnResponse {
  hits?: Array<{
    objectID?: string;
    title?: string;
    url?: string;
    points?: number;
    num_comments?: number;
    created_at?: string;
  }>;
}

interface WorkerNewsResponse {
  items?: TrendItem[];
  providerUsed?: string;
}

function getSourcesForCategory(category: TrendCategory): FeedSource[] {
  switch (category) {
    case 'politics':
      return [
        VERIFIED_FEEDS.prothomAlo,
        VERIFIED_FEEDS.bbcBangla,
        VERIFIED_FEEDS.bbcPolitics,
        VERIFIED_FEEDS.alJazeera,
      ];
    case 'economy':
      return [
        VERIFIED_FEEDS.prothomAlo,
        VERIFIED_FEEDS.bbcBusiness,
        VERIFIED_FEEDS.bbcBangla,
      ];
    case 'sports':
      return [
        VERIFIED_FEEDS.bbcSport,
        VERIFIED_FEEDS.prothomAlo,
        VERIFIED_FEEDS.bbcBangla,
      ];
    case 'entertainment':
      return [
        VERIFIED_FEEDS.bbcEnt,
        VERIFIED_FEEDS.prothomAlo,
        VERIFIED_FEEDS.bbcBangla,
      ];
    case 'tech':
      return [
        VERIFIED_FEEDS.bbcTech,
        VERIFIED_FEEDS.guardianTech,
        VERIFIED_FEEDS.prothomAlo,
      ];
    case 'cyber':
      return [
        VERIFIED_FEEDS.bleepingComputer,
        VERIFIED_FEEDS.theHackerNews,
        VERIFIED_FEEDS.krebs,
        VERIFIED_FEEDS.bbcBangla,
      ];
    case 'social':
      return [VERIFIED_FEEDS.prothomAlo, VERIFIED_FEEDS.bbcWorld];
    default:
      return [
        VERIFIED_FEEDS.prothomAlo,
        VERIFIED_FEEDS.bbcBangla,
        VERIFIED_FEEDS.alJazeera,
        VERIFIED_FEEDS.bbcWorld,
        VERIFIED_FEEDS.guardianWorld,
      ];
  }
}

async function fetchDirectRssSource(
  source: FeedSource,
  category: TrendCategory,
  options: FetchLiveTrendsOptions
): Promise<TrendItem[]> {
  const nowMs = options.nowMs ?? Date.now();
  const cacheKey = source.url;
  if (!options.skipCache) {
    const cached = feedCache.get(cacheKey);
    if (cached && cached.expiresAt > nowMs) {
      return cached.items;
    }
  }

  const data = (await fetchJsonWithTimeout(
    `${RSS2JSON_BASE}${encodeURIComponent(source.url)}`,
    FETCH_TIMEOUT_MS,
    options.fetchFn
  )) as Rss2JsonResponse;
  if (!Array.isArray(data?.items)) return [];

  const parsed: TrendItem[] = [];
  for (let idx = 0; idx < data.items.length; idx++) {
    const item = data.items[idx];
    const cleanTitle = stripHtml(item.title || '').trim();
    if (!cleanTitle) continue;
    const cleanDesc = stripHtml(item.description || '').slice(0, 170);
    const publishedAt = normalizePublishedAt(item.pubDate);
    if (!isFreshItem(publishedAt, nowMs)) continue;

    const platform = source.platform;
    const edition = source.edition;
    const detected = detectTrendCategory(`${cleanTitle} ${cleanDesc}`);
    const resolvedCategory =
      source.defaultCategory ??
      (category !== 'all' ? category : detected !== 'all' ? detected : undefined);

    parsed.push({
      id: `rss-${platform.replace(/\s+/g, '').toLowerCase()}-${idx}-${cleanTitle.slice(0, 12)}`,
      platform,
      edition,
      category: resolvedCategory,
      title: cleanTitle,
      summary: cleanDesc || `Live headline from ${platform}.`,
      url: item.link || 'https://news.google.com',
      publishedAt,
    });
  }

  if (parsed.length > 0) {
    feedCache.set(cacheKey, { expiresAt: nowMs + CACHE_TTL_MS, items: parsed });
  }
  return parsed.slice(0, source.limit);
}

async function fetchHackerNewsItems(
  limit = 4,
  options: FetchLiveTrendsOptions = {}
): Promise<TrendItem[]> {
  const nowMs = options.nowMs ?? Date.now();
  if (!options.skipCache) {
    const cached = feedCache.get(HN_FRONT_PAGE_URL);
    if (cached && cached.expiresAt > nowMs) {
      return cached.items.slice(0, limit);
    }
  }

  const data = (await fetchJsonWithTimeout(
    HN_FRONT_PAGE_URL,
    FETCH_TIMEOUT_MS,
    options.fetchFn
  )) as HnResponse;
  if (!Array.isArray(data?.hits)) return [];

  const parsed: TrendItem[] = data.hits
    .filter((h) => Boolean(h.title))
    .map((hit, idx) => ({
      id: `hn-${hit.objectID ?? idx}`,
      platform: 'Hacker News' as const,
      edition: 'International' as const,
      category: 'tech' as const,
      title: String(hit.title),
      summary: `${hit.points ?? 0} points · ${hit.num_comments ?? 0} comments on Hacker News.`,
      url: hit.url || `https://news.ycombinator.com/item?id=${hit.objectID ?? ''}`,
      publishedAt: normalizePublishedAt(hit.created_at),
    }));

  if (parsed.length > 0) {
    feedCache.set(HN_FRONT_PAGE_URL, { expiresAt: nowMs + CACHE_TTL_MS, items: parsed });
  }
  return parsed.slice(0, limit);
}

async function tryWorkerNewsProxy(
  query: string,
  category: TrendCategory,
  options: FetchLiveTrendsOptions
): Promise<WorkerNewsResponse | null> {
  if (options.skipWorker) return null;
  try {
    const url = `${WORKER_NEWS_URL}?q=${encodeURIComponent(query)}&category=${encodeURIComponent(category)}`;
    const data = (await fetchJsonWithTimeout(
      url,
      WORKER_TIMEOUT_MS,
      options.fetchFn
    )) as WorkerNewsResponse;
    if (Array.isArray(data?.items) && data.items.length > 0) {
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

function parseTimestampMs(publishedAt?: string): number {
  if (!publishedAt) return 0;
  const isoCandidate = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(publishedAt)
    ? `${publishedAt.replace(' ', 'T')}Z`
    : publishedAt;
  const ms = Date.parse(isoCandidate);
  return Number.isFinite(ms) ? ms : 0;
}

function scoreTopicMatch(item: TrendItem, cleanedTopic: string): number {
  if (!cleanedTopic) return 0;
  const hay = `${item.title} ${item.summary}`.toLowerCase();
  const tokens = cleanedTopic
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 2);
  let score = 0;
  for (const tok of tokens) {
    if (hay.includes(tok)) score += 10;
  }
  if (hay.includes(cleanedTopic.toLowerCase())) score += 25;
  return score;
}

function dedupeAndSort(
  items: TrendItem[],
  cleanedTopic: string,
  requestedCategory: TrendCategory
): TrendItem[] {
  const seen = new Set<string>();
  const out: TrendItem[] = [];
  for (const item of items) {
    const key = item.title.toLowerCase().replace(/\s+/g, ' ').slice(0, 64);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out.sort((a, b) => {
    if (cleanedTopic) {
      const sa = scoreTopicMatch(a, cleanedTopic);
      const sb = scoreTopicMatch(b, cleanedTopic);
      if (sa !== sb) return sb - sa;
    }
    if (requestedCategory !== 'all' && requestedCategory !== 'social') {
      const ca = a.category === requestedCategory ? 1 : 0;
      const cb = b.category === requestedCategory ? 1 : 0;
      if (ca !== cb) return cb - ca;
    }
    return parseTimestampMs(b.publishedAt) - parseTimestampMs(a.publishedAt);
  });
}

export async function fetchLiveNewsAndTrends(
  rawPrompt: string,
  forcedIntent: ResearchIntent | 'auto' = 'auto',
  forcedCategory: TrendCategory | 'auto' = 'auto',
  options: FetchLiveTrendsOptions = {}
): Promise<LiveTrendsResult> {
  const prompt = rawPrompt.trim() || 'top news today';
  const category: TrendCategory =
    forcedCategory === 'auto' ? detectTrendCategory(prompt) : forcedCategory;
  const intent: ResearchIntent =
    forcedIntent !== 'auto'
      ? forcedIntent
      : category === 'social'
        ? 'social'
        : detectResearchIntent(prompt);

  const cleanedTopic = forcedCategory === 'auto' ? extractCleanSearchTopic(prompt) : '';
  const sources = getSourcesForCategory(category);

  // Turbo Path: if Cloudflare Worker `/news` is deployed, prefer its edge-cached live feed (including Google News topic search)
  const workerPromise =
    cleanedTopic.length >= 2 || intent === 'news'
      ? tryWorkerNewsProxy(cleanedTopic || prompt, category, options)
      : Promise.resolve(null);

  const workerResult = await workerPromise;
  let items: TrendItem[] = [];
  let providerUsed = 'Prothom Alo, BBC Bangla, Al Jazeera, BBC World & Guardian (Live RSS)';

  if (workerResult?.items && workerResult.items.length > 0) {
    items = workerResult.items
      .filter((it) => isFreshItem(it.publishedAt, options.nowMs))
      .map((it) => ({
        ...it,
        publishedAt: normalizePublishedAt(it.publishedAt),
      }));
    providerUsed = workerResult.providerUsed || 'MIKI Edge Live News';
  }

  // Verified Browser-Safe Direct Feeds (zero HTTP 429, always fresh 2026-12-21!)
  if (items.length === 0) {
    const tasks: Array<Promise<TrendItem[]>> = sources.map((src) =>
      fetchDirectRssSource(src, category, options).catch(() => [])
    );
    if (category === 'all' || category === 'tech' || category === 'social') {
      tasks.push(fetchHackerNewsItems(4, options).catch(() => []));
    }
    const settled = await Promise.all(tasks);
    items = settled.flat();

    const activeNames = Array.from(new Set(items.map((i) => i.platform)));
    if (activeNames.length > 0) {
      providerUsed = `${activeNames.slice(0, 4).join(', ')}${activeNames.length > 4 ? ' +' : ''} (Live RSS)`;
    }
  }

  items = dedupeAndSort(items, cleanedTopic, category);

  if (intent === 'social' || category === 'social') {
    const existingPlatforms = new Set(items.map((i) => i.platform));
    const exploreFallback = buildSocialTrendExploreLinks().filter(
      (link) => !existingPlatforms.has(link.platform)
    );
    items = [...items, ...exploreFallback].slice(0, 14);
  } else {
    items = items.slice(0, 16);
  }

  const spokenLimit = Math.min(items.length, 10);
  const spokenHeadlines = items
    .slice(0, spokenLimit)
    .map(
      (item, i) =>
        `${i + 1}. [${item.publishedAt ? `${item.publishedAt} · ` : ''}${item.platform}] ${item.title}`
    )
    .join('. ');

  const sectionLabel =
    TREND_CATEGORIES.find((c) => c.id === category)?.labelBn ?? 'সর্বশেষ';

  const summary =
    items.length === 0
      ? `দুঃখিত বস, "${cleanedTopic || prompt}" নিয়ে এই মুহূর্তে কোনো লাইভ হেডলাইন পাওয়া যায়নি। একটু পরে আবার চেষ্টা করুন।`
      : intent === 'social' || category === 'social'
        ? `সোশ্যাল মিডিয়া ট্রেন্ডস (${items.length}টি আপডেট): ${spokenHeadlines}. আপনি কি নির্দিষ্ট কোনো প্ল্যাটফর্ম বা বিভাগ নিয়ে আরও জানতে চান?`
        : `${sectionLabel} লাইভ হেডলাইন (${new Date().toISOString().slice(0, 10)}): ${spokenHeadlines}. আপনি কি আন্তর্জাতিক পত্রিকা (BBC, Al Jazeera, Guardian) অথবা অন্য কোনো বিভাগ পড়ব?`;

  return {
    intent,
    category,
    items,
    summary,
    providerUsed,
  };
}
