import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_MULTI_AI_ROUTING,
  getProviderMeta,
  getRouteForRole,
  normalizeRoutingMap,
  sanitizeProxyEndpoint,
} from './multiAiConfig';

test('normalizeRoutingMap returns defaults when given invalid input', () => {
  const normalized = normalizeRoutingMap(null);
  assert.deepEqual(normalized, DEFAULT_MULTI_AI_ROUTING);
});

test('normalizeRoutingMap accepts valid GPT/Claude/DeepSeek role assignments and strips unsafe proxy URLs', () => {
  const normalized = normalizeRoutingMap({
    coding: {
      providerId: 'anthropic',
      modelId: 'claude-sonnet-4-20250514',
      proxyEndpoint: 'https://worker.example.com/api/ai',
    },
    automation: {
      providerId: 'deepseek',
      modelId: 'deepseek-chat',
      proxyEndpoint: 'http://insecure.example.com/api',
    },
    image: {
      providerId: 'openai',
      modelId: 'gpt-image-1',
      proxyEndpoint: 'http://localhost:8787/proxy',
    },
  });

  assert.equal(normalized.coding.providerId, 'anthropic');
  assert.equal(normalized.coding.proxyEndpoint, 'https://worker.example.com/api/ai');
  assert.equal(normalized.automation.providerId, 'deepseek');
  assert.equal(normalized.automation.proxyEndpoint, undefined);
  assert.equal(normalized.image.providerId, 'openai');
  assert.equal(normalized.image.proxyEndpoint, 'http://localhost:8787/proxy');
});

test('sanitizeProxyEndpoint blocks non-https remote URLs and allows localhost', () => {
  assert.equal(sanitizeProxyEndpoint('https://api.example.com/v1'), 'https://api.example.com/v1');
  assert.equal(sanitizeProxyEndpoint('http://127.0.0.1:8787/v1'), 'http://127.0.0.1:8787/v1');
  assert.equal(sanitizeProxyEndpoint('http://example.com/v1'), undefined);
  assert.equal(sanitizeProxyEndpoint('javascript:alert(1)'), undefined);
});

test('getProviderMeta and getRouteForRole return expected env var hints', () => {
  assert.equal(getProviderMeta('openai').serverEnvVar, 'OPENAI_API_KEY');
  assert.equal(getProviderMeta('anthropic').serverEnvVar, 'ANTHROPIC_API_KEY');
  assert.equal(getProviderMeta('deepseek').serverEnvVar, 'DEEPSEEK_API_KEY');
  assert.equal(getRouteForRole(DEFAULT_MULTI_AI_ROUTING, 'coding').providerId, 'gemini');
});
