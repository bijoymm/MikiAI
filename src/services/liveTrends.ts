/**
 * Live News & Social Media Trends Service (No Local PC Required)
 * --------------------------------------------------------------
 * Fetches real-time headlines across popular Bangladeshi & International
 * newspapers (Prothom Alo, The Daily Star, Kaler Kantho, Jugantor, BDNews24,
 * Samakal, Ittefaq, BBC, Reuters, Al Jazeera, CNN, The Guardian), category
 * sections (politics, economy, entertainment, sports, tech, cyber/banking),
 * Hacker News, and major social platforms (Facebook, X/Twitter, LinkedIn,
 * TikTok, Instagram) directly in the browser.
 *
 * NOTE: RSS feeds deliver live headlines. For deep Google-search-style factual
 * synthesis (e.g. "how long has X been in power?"), the Cloudflare Worker must
 * run Gemini with `tools: [{ google_search: {} }]`.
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
const FETCH_TIMEOUT_MS = 7500;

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
    /(খবর|আজকের|ব্রেকিং|নিউজ|আপডেট|পত্রিকা|রাজনীতি|অর্থনীতি|বিনোদন|খেলা|প্রযুক্তি|সাইবার|ব্যাংক|প্রথম আলো|যুগান্তর|কালের কণ্ঠ)/.test(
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
    /(রাজনীতি|সরকার|নির্বাচন|মন্ত্রী|সংসদ|তারেক|ক্ষমতা)/.test(p)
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
  if (/(the\s*daily\s*star|dailystar)/.test(lower)) return 'The Daily Star';
  if (/(kaler\s*kantho|কালের কণ্ঠ)/.test(lower)) return 'Kaler Kantho';
  if (/(jugantor|যুগান্তর)/.test(lower)) return 'Jugantor';
  if (/(bdnews24|bdnews)/.test(lower)) return 'BDNews24';
  if (/\bbbc\b/.test(lower)) return 'BBC';
  if (/\breuters\b/.test(lower)) return 'Reuters';
  if (/(al\s*jazeera|aljazeera)/.test(lower)) return 'Al Jazeera';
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

export function buildSocialTrendExploreLinks(): TrendItem[] {
  const stamp = new Date().toLocaleDateString();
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

async function fetchJsonWithTimeout(url: string, timeoutMs = FETCH_TIMEOUT_MS): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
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

function buildGoogleNewsRssUrl(query: string, useBangla: boolean): string {
  const q = encodeURIComponent(query.trim());
  if (useBangla) {
    return `https://news.google.com/rss/search?q=${q}&hl=bn&gl=BD&ceid=BD:bn`;
  }
  return `https://news.google.com/rss/search?q=${q}&hl=en-US&gl=US&ceid=US:en`;
}

function buildCategoryQueries(category: TrendCategory): { bdQuery: string; intlQuery: string } {
  const bdSites = '(site:prothomalo.com OR site:thedailystar.net OR site:kalerkantho.com OR site:jugantor.com OR site:bdnews24.com OR site:samakal.com OR site:ittefaq.com.bd)';
  const intlSites = '(site:bbc.com OR site:reuters.com OR site:aljazeera.com OR site:cnn.com OR site:theguardian.com)';

  switch (category) {
    case 'politics':
      return {
        bdQuery: `বাংলাদেশ রাজনীতি সরকার ${bdSites}`,
        intlQuery: `world politics government election ${intlSites}`,
      };
    case 'economy':
      return {
        bdQuery: `অর্থনীতি বাজার ডলার ব্যাংক ${bdSites}`,
        intlQuery: `global economy finance market inflation ${intlSites}`,
      };
    case 'entertainment':
      return {
        bdQuery: `বিনোদন সিনেমা নাটক তারকা ${bdSites}`,
        intlQuery: `entertainment movie music celebrity ${intlSites}`,
      };
    case 'sports':
      return {
        bdQuery: `খেলাধুলা ক্রিকেট ফুটবল বাংলাদেশ ${bdSites}`,
        intlQuery: `sports cricket football breaking ${intlSites}`,
      };
    case 'tech':
      return {
        bdQuery: `প্রযুক্তি AI সফটওয়্যার ${bdSites}`,
        intlQuery: `technology AI software startup ${intlSites}`,
      };
    case 'cyber':
      return {
        bdQuery: `সাইবার ব্যাংক ওয়েবসাইট নিরাপত্তা হ্যাক ${bdSites}`,
        intlQuery: `cybersecurity bank website outage breach ${intlSites}`,
      };
    case 'social':
      return {
        bdQuery: 'Bangladesh trending Facebook OR TikTok OR Instagram OR LinkedIn OR Twitter',
        intlQuery: 'trending today TikTok OR Instagram OR Facebook OR "Twitter" OR LinkedIn',
      };
    default:
      return {
        bdQuery: `বাংলাদেশ সর্বশেষ খবর ${bdSites}`,
        intlQuery: `top world news today ${intlSites}`,
      };
  }
}

async function fetchGoogleNewsItems(
  query: string,
  useBangla: boolean,
  fallbackPlatform: TrendPlatform,
  fallbackEdition: TrendEdition,
  category: TrendCategory,
  limit = 6
): Promise<TrendItem[]> {
  const rssUrl = buildGoogleNewsRssUrl(query, useBangla);
  const data = (await fetchJsonWithTimeout(
    `${RSS2JSON_BASE}${encodeURIComponent(rssUrl)}`
  )) as Rss2JsonResponse;
  if (!Array.isArray(data?.items)) return [];

  return data.items.slice(0, limit).map((item, idx) => {
    const rawTitle = stripHtml(item.title || 'Headline');
    // Google News titles often end with " - Source Name"
    const cleanTitle = rawTitle;
    const cleanDesc = stripHtml(item.description || '').slice(0, 150);
    const platform = inferPlatformFromText(`${cleanTitle} ${cleanDesc}`, fallbackPlatform);
    const edition = inferEditionFromPlatform(platform, fallbackEdition);
    const resolvedCategory =
      category === 'all' ? detectTrendCategory(`${cleanTitle} ${cleanDesc}`) : category;

    return {
      id: `gnews-${fallbackEdition}-${Date.now()}-${idx}`,
      platform,
      edition,
      category: resolvedCategory === 'all' ? undefined : resolvedCategory,
      title: cleanTitle,
      summary: cleanDesc || `Live headline from ${platform}.`,
      url: item.link || 'https://news.google.com',
      publishedAt: item.pubDate ? item.pubDate.slice(0, 16) : undefined,
    };
  });
}

async function fetchHackerNewsItems(limit = 4): Promise<TrendItem[]> {
  const data = (await fetchJsonWithTimeout(HN_FRONT_PAGE_URL)) as HnResponse;
  if (!Array.isArray(data?.hits)) return [];

  return data.hits
    .filter((h) => Boolean(h.title))
    .slice(0, limit)
    .map((hit, idx) => ({
      id: `hn-${hit.objectID ?? idx}`,
      platform: 'Hacker News',
      edition: 'International',
      category: 'tech',
      title: String(hit.title),
      summary: `${hit.points ?? 0} points · ${hit.num_comments ?? 0} comments on Hacker News.`,
      url:
        hit.url ||
        `https://news.ycombinator.com/item?id=${hit.objectID ?? ''}`,
      publishedAt: hit.created_at ? hit.created_at.slice(0, 10) : undefined,
    }));
}

function dedupeItems(items: TrendItem[]): TrendItem[] {
  const seen = new Set<string>();
  const out: TrendItem[] = [];
  for (const item of items) {
    const key = item.title.toLowerCase().replace(/\s+/g, ' ').slice(0, 64);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

export async function fetchLiveNewsAndTrends(
  rawPrompt: string,
  forcedIntent: ResearchIntent | 'auto' = 'auto',
  forcedCategory: TrendCategory | 'auto' = 'auto'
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

  const { bdQuery, intlQuery } = buildCategoryQueries(category);
  const cleanedCustom = prompt
    .replace(
      /\b(give me|tell me|read|show|fetch|latest|today'?s?|news|headlines?|about|ajker|khobor|dao|bolo|newspaper|paper|all|সর্বশেষ|আজকের|খবর|দাও|বলো|পত্রিকা|সব)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  const tasks: Array<Promise<TrendItem[]>> = [];

  if (intent === 'social' || category === 'social') {
    tasks.push(fetchGoogleNewsItems(bdQuery, false, 'Web', 'Social', 'social', 5).catch(() => []));
    tasks.push(fetchGoogleNewsItems(intlQuery, false, 'Web', 'Social', 'social', 6).catch(() => []));
    tasks.push(fetchHackerNewsItems(3).catch(() => []));
  } else {
    const isSpecificQuestion = category === 'all' && cleanedCustom.length >= 10;
    const bdSearch = isSpecificQuestion ? `${cleanedCustom} বাংলাদেশ` : bdQuery;
    const intlSearch = isSpecificQuestion ? cleanedCustom : intlQuery;

    tasks.push(
      fetchGoogleNewsItems(bdSearch, true, 'Google News', 'BD', category, 6).catch(() => [])
    );
    tasks.push(
      fetchGoogleNewsItems(intlSearch, false, 'Google News', 'International', category, 6).catch(
        () => []
      )
    );
    if (category === 'all' || category === 'tech' || category === 'cyber') {
      tasks.push(fetchHackerNewsItems(3).catch(() => []));
    }
  }

  const settled = await Promise.all(tasks);
  let items: TrendItem[] = dedupeItems(settled.flat());

  if (intent === 'social' || category === 'social') {
    const existingPlatforms = new Set(items.map((i) => i.platform));
    const exploreFallback = buildSocialTrendExploreLinks().filter(
      (link) => !existingPlatforms.has(link.platform)
    );
    items = [...items, ...exploreFallback].slice(0, 12);
  } else if (items.length === 0) {
    items = buildSocialTrendExploreLinks();
  } else {
    items = items.slice(0, 12);
  }

  const bdItems = items.filter((i) => i.edition === 'BD');
  const intlItems = items.filter((i) => i.edition === 'International');
  const socialItems = items.filter((i) => i.edition === 'Social');

  const spokenLimit = Math.min(items.length, 10);
  const spokenHeadlines = items
    .slice(0, spokenLimit)
    .map((item, i) => `${i + 1}. [${item.platform}] ${item.title}`)
    .join('. ');

  const sectionLabel =
    TREND_CATEGORIES.find((c) => c.id === category)?.labelBn ?? 'সর্বশেষ';

  const confirmationPrompt =
    intent === 'social' || category === 'social'
      ? 'আপনি কি নির্দিষ্ট কোনো প্ল্যাটফর্ম (যেমন Facebook, X, LinkedIn, TikTok বা Instagram) অথবা কোনো বিভাগ (রাজনীতি, অর্থনীতি, বিনোদন, খেলাধুলা বা প্রযুক্তি) সম্পর্কে আরও বিস্তারিত শুনতে চান?'
      : intlItems.length > 0 && bdItems.length > 0
        ? `আমি বাংলাদেশ ও আন্তর্জাতিক পত্রিকার ${spokenLimit}টি প্রধান শিরোনাম পড়লাম। আপনি কি এখন আন্তর্জাতিক পত্রিকা (BBC, Reuters, Al Jazeera, CNN) থেকে আরও বিস্তারিত শুনবেন, নাকি রাজনীতি, অর্থনীতি, বিনোদন, খেলাধুলা, প্রযুক্তি বা সাইবার ও ব্যাংকিং বিভাগ পড়ব?`
        : 'আপনি কি এখন অন্য কোনো পত্রিকা (যেমন Prothom Alo, The Daily Star, Kaler Kantho, BBC, Reuters) অথবা অন্য কোনো বিভাগের শিরোনাম শুনতে চান?';

  const summary =
    intent === 'social' || category === 'social'
      ? `সোশ্যাল মিডিয়া ট্রেন্ডস (${socialItems.length || items.length}টি আপডেট): ${spokenHeadlines}. ${confirmationPrompt}`
      : `${sectionLabel} লাইভ হেডলাইন (${new Date().toISOString().slice(0, 10)}): ${spokenHeadlines}. ${confirmationPrompt}`;

  return {
    intent,
    category,
    items,
    summary,
    providerUsed: 'BD + Intl Live News & Social Feeds (No PC Needed)',
  };
}
