import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  applyProbeResultsToProviders,
  probeAllConfiguredProviders,
  probeHttpEndpoint,
  recordModelUsageEntry,
  summarizeModelUsage,
} from './modelHealth';

describe('modelHealth', () => {
  it('treats HTTP 200 and 405 POST endpoints as reachable and errors as offline', async () => {
    const okProbe = await probeHttpEndpoint('ollama', 'http://localhost:11434/api/tags', 500, async () =>
      new Response('{}', { status: 200 })
    );
    assert.equal(okProbe.status, 'connected');
    assert.equal(okProbe.latencyMs >= 1, true);

    const postOnlyProbe = await probeHttpEndpoint('gemma', 'https://example.workers.dev', 500, async () =>
      new Response('', { status: 405 })
    );
    assert.equal(postOnlyProbe.status, 'connected');

    const failProbe = await probeHttpEndpoint('ollama', 'http://localhost:11434/api/tags', 500, async () => {
      throw new Error('ECONNREFUSED');
    });
    assert.equal(failProbe.status, 'offline');
    assert.equal(failProbe.latencyMs, 0);

    let called = false;
    const badScheme = await probeHttpEndpoint('bad', 'javascript:alert(1)', 500, async () => {
      called = true;
      return new Response('', { status: 200 });
    });
    assert.equal(badScheme.status, 'offline');
    assert.equal(called, false);
  });

  it('applies probe results honestly to provider list without faking standby providers', async () => {
    const providers = [
      { id: 'ollama-14b', name: 'Ollama 14B', host: 'Local' as const, status: 'standby' as const, latencyMs: 0, contextWindow: '32K', isPrimary: true },
      { id: 'gemini-live', name: 'Gemini 4 Live', host: 'Cloud' as const, status: 'standby' as const, latencyMs: 0, contextWindow: '1M', isPrimary: false },
    ];
    const results = await probeAllConfiguredProviders(providers, {
      fetchImpl: async () => new Response('', { status: 503 }),
    });
    const next = applyProbeResultsToProviders(providers, results);
    assert.equal(next[0].status, 'offline');
    assert.equal(next[1].status, 'standby');
    assert.equal(next[1].latencyMs, 0);
  });

  it('computes honest call count, success rate, and average latency', () => {
    const entries = [
      recordModelUsageEntry({ providerId: 'gemma', providerLabel: 'Gemma', promptChars: 100, latencyMs: 400, ok: true }),
      recordModelUsageEntry({ providerId: 'gemma', providerLabel: 'Gemma', promptChars: 80, latencyMs: 600, ok: true }),
      recordModelUsageEntry({ providerId: 'ollama', providerLabel: 'Ollama', promptChars: 40, latencyMs: 0, ok: false, error: 'offline' }),
    ];
    const stats = summarizeModelUsage(entries);
    assert.equal(stats.totalCalls, 3);
    assert.equal(stats.successRate, 67);
    assert.equal(stats.avgLatencyMs, 500);
  });
});
