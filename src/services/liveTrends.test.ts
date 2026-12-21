import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSocialTrendExploreLinks,
  detectResearchIntent,
  inferPlatformFromText,
  stripHtml,
} from './liveTrends';

test('detects social media, news, and general research intents accurately', () => {
  assert.equal(detectResearchIntent('What is trending on TikTok and Instagram today?'), 'social');
  assert.equal(detectResearchIntent('Facebook ar twitter e ki trend cholche?'), 'social');
  assert.equal(detectResearchIntent('ajker latest news headline dao'), 'news');
  assert.equal(detectResearchIntent('আজকের ব্রেকিং খবর বলো'), 'news');
  assert.equal(detectResearchIntent('Explain WebSocket protocol'), 'general');
});

test('infers social platforms, strips HTML tags, and provides explore links for all 5 platforms', () => {
  assert.equal(inferPlatformFromText('Viral video on TikTok today', 'Web'), 'TikTok');
  assert.equal(inferPlatformFromText('New LinkedIn AI hiring report', 'Web'), 'LinkedIn');
  assert.equal(inferPlatformFromText('Instagram Reels update', 'Web'), 'Instagram');
  assert.equal(inferPlatformFromText('Facebook trending post', 'Web'), 'Facebook');
  assert.equal(inferPlatformFromText('Breaking tweet on X.com', 'Web'), 'X / Twitter');
  assert.equal(stripHtml('<b>Hello</b> &amp; <i>world</i>'), 'Hello & world');

  const links = buildSocialTrendExploreLinks();
  const platforms = links.map((l) => l.platform);
  assert.ok(platforms.includes('Facebook'));
  assert.ok(platforms.includes('X / Twitter'));
  assert.ok(platforms.includes('LinkedIn'));
  assert.ok(platforms.includes('TikTok'));
  assert.ok(platforms.includes('Instagram'));
});
