import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLOUD_FALLBACK_ENDPOINT,
  OLLAMA_HEALTH_TIMEOUT_MS,
  routeGeneralCommand,
  routeVoiceCommand,
} from './aiRouter';

const CTX = { activeAgents: 5, openTasks: 3 };

test('live routing never fabricates an AI response when the desktop is online', async () => {
  const result = await routeGeneralCommand('hello', CTX, {
    localPcOnline: true, useLiveEndpoints: true,
    adapters: {
      checkOllamaHealth: async () => true,
      callGemma26b: async () => ({ reply: 'real answer', providerUsed: 'gemini-helium' }),
    },
  });
  assert.equal(result.reply, 'real answer');
  assert.equal(result.providerUsed, 'gemini-helium');
  await assert.rejects(routeGeneralCommand('hello', CTX, {
    localPcOnline: false, useLiveEndpoints: true,
    adapters: {
      checkOllamaHealth: async () => false,
      callGemma26b: async () => { throw Error('Worker unavailable'); },
    },
  }), /Worker unavailable/);
});

test('uses 2500ms timeout for local Ollama health check', () => {
  assert.equal(OLLAMA_HEALTH_TIMEOUT_MS, 2500);
});

test('general command routes to Ollama 14B (Local) when PC bridge is online', async () => {
  const res = await routeGeneralCommand('Status check', CTX, {
    localPcOnline: true,
  });
  assert.equal(res.providerId, 'ollama-14b');
  assert.equal(res.providerUsed, 'Ollama 14B (Local)');
  assert.equal(res.usedFallback, false);
  assert.equal(res.localPcOnline, true);
  assert.equal(res.attempts.length, 1);
});

test('general command POSTs { prompt } to cloud fallback worker when Ollama is offline', async () => {
  const originalFetch = globalThis.fetch;
  let capturedUrl = '';
  let capturedInit: RequestInit | undefined;

  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    capturedUrl = String(input);
    capturedInit = init;
    return new Response(
      JSON.stringify({
        reply: 'Cloud briefing ready.',
        providerUsed: 'Gemma 4 26B (Cloud Fallback)',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    const res = await routeGeneralCommand('Give me a daily summary', CTX, {
      localPcOnline: false,
    });
    assert.equal(capturedUrl, CLOUD_FALLBACK_ENDPOINT);
    assert.equal(capturedUrl, 'https://miki-cloud-fallback.mavxon.workers.dev');
    assert.equal(capturedInit?.method, 'POST');
    assert.deepEqual(JSON.parse(String(capturedInit?.body)), {
      prompt: 'Give me a daily summary',
    });
    assert.equal(res.reply, 'Cloud briefing ready.');
    assert.equal(res.providerId, 'gemma-4-26b');
    assert.equal(res.providerUsed, 'Gemma 4 26B (Cloud Fallback)');
    assert.equal(res.usedFallback, true);
    assert.equal(res.localPcOnline, false);
    assert.equal(res.attempts.length, 2);
    assert.equal(res.attempts[0].ok, false);
    assert.equal(res.attempts[1].ok, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('general command falls back to Gemini 3.1 Flash Lite when Ollama is offline AND cloud fallback fails', async () => {
  const res = await routeGeneralCommand('Run security briefing', CTX, {
    localPcOnline: false,
    simulateGemmaOverload: true,
  });
  assert.equal(res.providerId, 'gemini-3-1-flash-lite');
  assert.equal(res.providerUsed, 'Gemini 3.1 Flash Lite (Cloud Fallback)');
  assert.equal(res.usedFallback, true);
  assert.equal(res.attempts.length, 3);
  assert.equal(res.attempts[0].ok, false);
  assert.equal(res.attempts[1].ok, false);
  assert.equal(res.attempts[2].ok, true);
});

test('general command falls back smoothly to cloud worker when Ollama health probe times out or throws', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response(
      JSON.stringify({
        reply: 'Fallback task summary.',
        providerUsed: 'Gemini 3.1 Flash Lite (Cloud Fallback)',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    )) as typeof fetch;

  try {
    const res = await routeGeneralCommand('Summarize tasks', CTX, {
      localPcOnline: true,
      adapters: {
        checkOllamaHealth: async () => {
          throw new Error('AbortError: timeout after 2500ms');
        },
      },
    });
    assert.equal(res.reply, 'Fallback task summary.');
    assert.equal(res.providerId, 'gemini-3-1-flash-lite');
    assert.equal(res.providerUsed, 'Gemini 3.1 Flash Lite (Cloud Fallback)');
    assert.equal(res.localPcOnline, false);
    assert.equal(res.usedFallback, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('general command handles non-OK HTTP response from cloud fallback worker', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () =>
    new Response('Service Unavailable', { status: 503 })) as typeof fetch;

  try {
    const res = await routeGeneralCommand('Status report', CTX, {
      localPcOnline: false,
    });
    assert.equal(res.providerId, 'gemini-3-1-flash-lite');
    assert.equal(res.usedFallback, true);
    assert.equal(res.attempts[1].ok, false);
    assert.equal(res.attempts[1].reason, 'Cloud fallback HTTP 503');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('voice command prefers Gemini 4 Live and falls back to Gemini 2.5 Flash Native Audio', async () => {
  const primary = await routeVoiceCommand('Daily summary', CTX, {
    localPcOnline: false,
  });
  assert.equal(primary.providerId, 'gemini-4-live');
  assert.equal(primary.providerUsed, 'Gemini 4 Live');
  assert.equal(primary.usedFallback, false);

  const backup = await routeVoiceCommand('Daily summary', CTX, {
    localPcOnline: false,
    simulateVoicePrimaryFailure: true,
  });
  assert.equal(backup.providerId, 'gemini-2-5-flash-native-audio');
  assert.equal(backup.providerUsed, 'Gemini 2.5 Flash Native Audio (Backup)');
  assert.equal(backup.usedFallback, true);
});

test('callCloudFallback redacts secrets before POSTing to external worker', async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody = '';
  const fakeKey = ['sk-', 'proj-9876543210abcdefghijklmnop'].join('');

  globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
    capturedBody = String(init?.body ?? '');
    return new Response(
      JSON.stringify({
        reply: 'Received safely.',
        providerUsed: 'Gemma 4 26B (Cloud Fallback)',
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } }
    );
  }) as typeof fetch;

  try {
    await routeGeneralCommand(`Use api_key=${fakeKey} and password=secretPass99`, CTX, {
      localPcOnline: false,
    });
    assert.equal(capturedBody.includes(fakeKey), false);
    assert.equal(capturedBody.includes('secretPass99'), false);
    assert.match(capturedBody, /\[REDACTED/);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
