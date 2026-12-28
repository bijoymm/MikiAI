import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BD_NEWSPAPERS,
  detectResearchIntent,
  detectTrendCategory,
  extractCleanSearchTopic,
  fetchLiveNewsAndTrends,
  inferEditionFromPlatform,
  inferPlatformFromText,
  INTL_NEWSPAPERS,
  isFreshItem,
  normalizePublishedAt,
  stripHtml,
  TREND_CATEGORIES,
} from './liveTrends';

test('detects social media, news, and general research intents accurately', () => {
  assert.equal(detectResearchIntent('What is trending on TikTok and Instagram today?'), 'social');
  assert.equal(detectResearchIntent('Facebook ar twitter e ki trend cholche?'), 'social');
  assert.equal(detectResearchIntent('ajker latest news headline dao'), 'news');
  assert.equal(detectResearchIntent('আজকের ব্রেকিং খবর বলো'), 'news');
  assert.equal(detectResearchIntent('Explain WebSocket protocol'), 'general');
});

test('detects newspaper categories in both English and Bengali', () => {
  assert.equal(detectTrendCategory('bangladesh rajniti news'), 'politics');
  assert.equal(detectTrendCategory('আজকের রাজনীতি খবর'), 'politics');
  assert.equal(detectTrendCategory('global economy and dollar market'), 'economy');
  assert.equal(detectTrendCategory('ক্রিকেট খেলাধুলা আপডেট'), 'sports');
  assert.equal(detectTrendCategory('বিনোদন ও নতুন সিনেমা'), 'entertainment');
  assert.equal(detectTrendCategory('cyber security bank website outage'), 'cyber');
  assert.equal(detectTrendCategory('latest AI tech news'), 'tech');
  assert.equal(detectTrendCategory('Facebook and TikTok trend'), 'social');
  assert.equal(detectTrendCategory('top headlines today'), 'all');
});

test('infers BD & International newspapers, editions, social platforms, and strips HTML', () => {
  assert.equal(inferPlatformFromText('Headline - Prothom Alo', 'Google News'), 'Prothom Alo');
  assert.equal(inferPlatformFromText('Update - The Daily Star', 'Google News'), 'The Daily Star');
  assert.equal(inferPlatformFromText('Report - Kaler Kantho', 'Google News'), 'Kaler Kantho');
  assert.equal(inferPlatformFromText('News - Jugantor', 'Google News'), 'Jugantor');
  assert.equal(inferPlatformFromText('Story - BBC News', 'Google News'), 'BBC');
  assert.equal(inferPlatformFromText('Brief - Reuters', 'Google News'), 'Reuters');
  assert.equal(inferPlatformFromText('World - Al Jazeera', 'Google News'), 'Al Jazeera');
  assert.equal(inferPlatformFromText('Tech - The Guardian', 'Google News'), 'The Guardian');

  assert.equal(inferEditionFromPlatform('Prothom Alo'), 'BD');
  assert.equal(inferEditionFromPlatform('BBC'), 'International');
  assert.equal(inferEditionFromPlatform('Facebook'), 'Social');

  assert.equal(stripHtml('<b>Hello</b> &amp; <i>world</i>'), 'Hello & world');

  assert.ok(BD_NEWSPAPERS.includes('Prothom Alo'));
  assert.ok(BD_NEWSPAPERS.includes('The Daily Star'));
  assert.ok(INTL_NEWSPAPERS.includes('BBC'));
  assert.ok(INTL_NEWSPAPERS.includes('Reuters'));
  assert.ok(TREND_CATEGORIES.length >= 8);

});

test('preserves Bengali topics and historical publication dates without adding static social links', async () => {
  assert.equal(extractCleanSearchTopic('তারেক রহমান কতদিন ধরে ক্ষমতায় আছে?'), 'তারেক রহমান ক্ষমতায়');
  assert.equal(normalizePublishedAt('2026-12-21 08:19:57'), '2026-12-21 08:19');

  const nowMs = Date.parse('2026-12-21T12:00:00Z');
  assert.equal(isFreshItem('2026-12-21 08:19', nowMs), true);
  assert.equal(isFreshItem('2022-07-22 12:00', nowMs), false);

  const query = '????? ????? 2022-07-22';
  const mockFetch: typeof fetch = async (input) => {
    assert.equal(new URL(String(input)).searchParams.get('q'), query);
    return Response.json({ items: [{
      id: "article", platform: "Prothom Alo", title: "Historical article", summary: "Live archive result",
      url: "https://www.prothomalo.com/archive", publishedAt: "2022-07-22 12:00",
    }] });
  };
  const res = await fetchLiveNewsAndTrends(query, "news", "auto", { fetchFn: mockFetch, skipCache: true, nowMs });
  assert.equal(res.items.length, 1);
  assert.equal(res.items[0].publishedAt, "2022-07-22 12:00");
  const emptyRes = await fetchLiveNewsAndTrends(query, "social", "auto", { fetchFn: mockFetch, skipCache: true, nowMs });
  assert.equal(emptyRes.items.length, 0);
  assert.ok(emptyRes.summary.includes("????? ?????"));
});
