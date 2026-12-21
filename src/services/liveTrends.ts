/**
 * Live News & Social Media Trends Service (No Local PC Required)
 * --------------------------------------------------------------
 * Fetches real-time headlines and trending topics across Google News,
 * Hacker News, and major social platforms (Facebook, X/Twitter, LinkedIn,
 * TikTok, Instagram) directly in the browser as a reliable fallback when the
 * local PC bridge is offline or the Cloudflare Worker lacks search grounding.
 */

export type ResearchIntent = 'social' | 'news' | 'general';

export type TrendPlatform =
  | 'Google News'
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
  title: string;
  summary: string;
  url: string;
  publishedAt?: string;
}

export interface LiveTrendsResult {
  intent: ResearchIntent;
  items: TrendItem[];
  summary: string;
  providerUsed: string;
}

const RSS2JSON_BASE = 'https://api.rss2json.com/v1/api.json?rss_url=';
const HN_FRONT_PAGE_URL =
  'https://hn.algolia.com/api/v1/search?tags=front_page&hitsPerPage=6';
const FETCH_TIMEOUT_MS = 7000;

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
    /\b(news|headline|headlines|today|latest|current|breaking|update|khobor|ajker)\b/.test(
      p
    ) ||
    /(খবর|আজকের|ব্রেকিং|নিউজ|আপডেট)/.test(p)
  ) {
    return 'news';
  }
  return 'general';
}

export function inferPlatformFromText(text: string, fallback: TrendPlatform): TrendPlatform {
  const lower = text.toLowerCase();
  if (/\b(tiktok|tik\s*tok)\b/.test(lower)) return 'TikTok';
  if (/\b(instagram|insta|reels)\b/.test(lower)) return 'Instagram';
  if (/\b(facebook|meta\s*fb|\bfb\b)\b/.test(lower)) return 'Facebook';
  if (/\b(twitter|x\.com|tweet)\b/.test(lower)) return 'X / Twitter';
  if (/\b(linkedin)\b/.test(lower)) return 'LinkedIn';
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
      title: 'Facebook Trending Topics',
      summary: 'Open live trending stories and public posts mentioning viral topics on Facebook.',
      url: 'https://www.google.com/search?q=site:facebook.com+trending+today&tbm=nws',
      publishedAt: stamp,
    },
    {
      id: 'explore-x',
      platform: 'X / Twitter',
      title: 'X / Twitter Breaking Trends',
      summary: 'Explore live conversations, breaking news, and top trending hashtags on X.',
      url: 'https://trends24.in/',
      publishedAt: stamp,
    },
    {
      id: 'explore-li',
      platform: 'LinkedIn',
      title: 'LinkedIn Industry & AI News',
      summary: 'Latest tech, career, AI, and business discussions trending on LinkedIn today.',
      url: 'https://www.linkedin.com/news/top/',
      publishedAt: stamp,
    },
    {
      id: 'explore-tt',
      platform: 'TikTok',
      title: 'TikTok Viral Hashtags & Sounds',
      summary: 'Check what hashtags, creators, and topics are spiking on TikTok Creative Center.',
      url: 'https://ads.tiktok.com/business/creativecenter/inspiration/popular/hashtag/pc/en',
      publishedAt: stamp,
    },
    {
      id: 'explore-ig',
      platform: 'Instagram',
      title: 'Instagram Reels & Viral Trends',
      summary: 'Browse today’s trending Instagram topics, reels news, and creator updates.',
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

async function fetchGoogleNewsItems(
  query: string,
  useBangla: boolean,
  fallbackPlatform: TrendPlatform,
  limit = 6
): Promise<TrendItem[]> {
  const rssUrl = buildGoogleNewsRssUrl(query, useBangla);
  const data = (await fetchJsonWithTimeout(
    `${RSS2JSON_BASE}${encodeURIComponent(rssUrl)}`
  )) as Rss2JsonResponse;
  if (!Array.isArray(data?.items)) return [];

  return data.items.slice(0, limit).map((item, idx) => {
    const cleanTitle = stripHtml(item.title || 'Headline');
    const cleanDesc = stripHtml(item.description || '').slice(0, 140);
    return {
      id: `gnews-${Date.now()}-${idx}`,
      platform: inferPlatformFromText(`${cleanTitle} ${cleanDesc}`, fallbackPlatform),
      title: cleanTitle,
      summary: cleanDesc || 'Live headline from Google News feed.',
      url: item.link || 'https://news.google.com',
      publishedAt: item.pubDate ? item.pubDate.slice(0, 16) : undefined,
    };
  });
}

async function fetchHackerNewsItems(limit = 5): Promise<TrendItem[]> {
  const data = (await fetchJsonWithTimeout(HN_FRONT_PAGE_URL)) as HnResponse;
  if (!Array.isArray(data?.hits)) return [];

  return data.hits
    .filter((h) => Boolean(h.title))
    .slice(0, limit)
    .map((hit, idx) => ({
      id: `hn-${hit.objectID ?? idx}`,
      platform: 'Hacker News',
      title: String(hit.title),
      summary: `${hit.points ?? 0} points · ${hit.num_comments ?? 0} comments on Hacker News.`,
      url:
        hit.url ||
        `https://news.ycombinator.com/item?id=${hit.objectID ?? ''}`,
      publishedAt: hit.created_at ? hit.created_at.slice(0, 10) : undefined,
    }));
}

export async function fetchLiveNewsAndTrends(
  rawPrompt: string,
  forcedIntent: ResearchIntent | 'auto' = 'auto'
): Promise<LiveTrendsResult> {
  const prompt = rawPrompt.trim() || 'top news today';
  const intent: ResearchIntent =
    forcedIntent === 'auto' ? detectResearchIntent(prompt) : forcedIntent;
  const wantsBangla = /[\u0980-\u09FF]/.test(prompt) || /\b(bangla|bangladesh|bd|dhaka|ajker|khobor)\b/i.test(prompt);

  const tasks: Array<Promise<TrendItem[]>> = [];

  if (intent === 'social') {
    tasks.push(
      fetchGoogleNewsItems(
        'trending today TikTok OR Instagram OR Facebook OR "Twitter" OR LinkedIn',
        false,
        'Web',
        6
      ).catch(() => [])
    );
    tasks.push(fetchHackerNewsItems(3).catch(() => []));
  } else {
    const cleanQuery = prompt
      .replace(/\b(give me|tell me|read|show|fetch|latest|today'?s?|news|headlines?|about|ajker|khobor|dao|bolo|সর্বশেষ|আজকের|খবর|দাও|বলো)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const gnewsQuery =
      cleanQuery.length >= 3
        ? cleanQuery
        : wantsBangla
          ? 'বাংলাদেশ সর্বশেষ খবর'
          : 'top world news today';
    tasks.push(
      fetchGoogleNewsItems(gnewsQuery, wantsBangla, 'Google News', 6).catch(() => [])
    );
    if (!wantsBangla) {
      tasks.push(fetchHackerNewsItems(4).catch(() => []));
    }
  }

  const settled = await Promise.all(tasks);
  let items: TrendItem[] = settled.flat();

  if (intent === 'social') {
    const existingPlatforms = new Set(items.map((i) => i.platform));
    const exploreFallback = buildSocialTrendExploreLinks().filter(
      (link) => !existingPlatforms.has(link.platform)
    );
    items = [...items, ...exploreFallback].slice(0, 8);
  } else if (items.length === 0) {
    items = buildSocialTrendExploreLinks();
  }

  const spokenHeadlines = items
    .slice(0, 4)
    .map((item, i) => `${i + 1}. [${item.platform}] ${item.title}`)
    .join('. ');

  const summary =
    intent === 'social'
      ? `Live social media trends (Facebook, X, LinkedIn, TikTok, Instagram): ${spokenHeadlines}`
      : `Live headlines (${new Date().toISOString().slice(0, 10)}): ${spokenHeadlines}`;

  return {
    intent,
    items,
    summary,
    providerUsed: 'Live News & Social Feeds (No PC Needed)',
  };
}
