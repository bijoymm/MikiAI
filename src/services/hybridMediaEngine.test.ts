import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeSceneDurationsFromAudio,
  generateAmbientMusicWavBytes,
  generateBackgroundMusicHybrid,
  generateSceneVisualHybrid,
  generateStoryboardHybrid,
  MAX_VIDEO_DURATION_SEC,
  synthesizeVoiceoverHybrid,
} from './hybridMediaEngine';
import { DEFAULT_VIDEO_SCENES } from './videoStudio';

test('synthesizeVoiceoverHybrid defaults to local cloned voice first', async () => {
  const calls: string[] = [];
  const res = await synthesizeVoiceoverHybrid(
    'Hello world',
    { language: 'en' },
    {
      localVoiceTts: async () => {
        calls.push('local');
        return { ok: true, audioBase64: 'AAAABBBB', mimeType: 'audio/wav', durationSec: 2.5 };
      },
      fetchImpl: (async () => {
        calls.push('cloud');
        throw new Error('should not call cloud');
      }) as typeof fetch,
    }
  );
  assert.equal(res.ok, true);
  assert.equal(res.engine, 'local-xtts-v2');
  assert.equal(res.fallbackUsed, false);
  assert.deepEqual(calls, ['local']);
});

test('synthesizeVoiceoverHybrid seamlessly falls back to Cloud Gemini TTS on local error', async () => {
  const res = await synthesizeVoiceoverHybrid(
    'স্বাগতম',
    { language: 'bn' },
    {
      localVoiceTts: async () => ({ ok: false, reason: 'missing-sample', error: 'No sample' }),
      fetchImpl: (async (_url, init) => {
        const body = JSON.parse(String(init?.body || '{}'));
        assert.equal(body.model, 'gemini-3.8-flash-lite-tts');
        return new Response(JSON.stringify({ audioBase64: 'CLOUDWAV', mimeType: 'audio/wav', durationSec: 1.8 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch,
    }
  );
  assert.equal(res.ok, true);
  assert.equal(res.engine, 'cloud-gemini-tts');
  assert.equal(res.fallbackUsed, true);
  assert.equal(res.audioBase64, 'CLOUDWAV');
});

test('generateSceneVisualHybrid uses Cloud Nano Banana 2 Lite first, falls back to ComfyUI Flux', async () => {
  const res = await generateSceneVisualHybrid(
    DEFAULT_VIDEO_SCENES[0],
    { style: 'pixar-3d' },
    {
      fetchImpl: (async () => new Response('quota exceeded', { status: 429 })) as typeof fetch,
      localComfyImage: async () => ({
        ok: true,
        imageBase64: 'FLUXPNG',
        mimeType: 'image/png',
      }),
    }
  );
  assert.equal(res.ok, true);
  assert.equal(res.engine, 'local-comfyui-flux');
  assert.equal(res.fallbackUsed, true);
  assert.equal(res.imageBase64, 'FLUXPNG');
});

test('generateStoryboardHybrid falls back to Ollama qwen2.5:14b when cloud returns 429', async () => {
  const res = await generateStoryboardHybrid(
    'Space Exploration',
    { language: 'en', durationSec: 30 },
    {
      fetchImpl: (async () => new Response('rate limit', { status: 429 })) as typeof fetch,
      localOllamaGenerate: async (payload) => {
        assert.equal(payload.model, 'qwen2.5:14b');
        return {
          ok: true,
          text: JSON.stringify({
            title: 'Space Frontier',
            badgeText: 'SPACE',
            theme: 'cyber',
            scenes: [
              { label: 'INTRO', headline: 'Beyond Earth', body: 'Rockets reach orbit.', visualKind: 'hero' },
              { label: 'OUTRO', headline: 'Next Horizon', body: 'Mars awaits.', visualKind: 'cta' },
            ],
          }),
        };
      },
    }
  );
  assert.equal(res.engine, 'local-ollama-qwen14b');
  assert.equal(res.fallbackUsed, true);
  assert.equal(res.title, 'Space Frontier');
  assert.equal(res.scenes.length, 2);
});

test('generateBackgroundMusicHybrid falls back to valid stereo WAV ambient track', async () => {
  const res = await generateBackgroundMusicHybrid(
    'Morning Coffee',
    { durationSec: 12, theme: 'amber' },
    {
      fetchImpl: (async () => {
        throw new Error('offline');
      }) as typeof fetch,
    }
  );
  assert.equal(res.ok, true);
  assert.equal(res.engine, 'builtin-ambient');
  assert.equal(res.fallbackUsed, true);
  assert.ok(res.audioBase64.length > 1000);

  const bytes = generateAmbientMusicWavBytes(4, 'cyber');
  assert.equal(String.fromCharCode(...bytes.slice(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...bytes.slice(8, 12)), 'WAVE');
});

test('computeSceneDurationsFromAudio supports unlimited length up to 900s', () => {
  const longScenes = DEFAULT_VIDEO_SCENES.map((s) => ({ ...s, audioDurationSec: 45 }));
  const calc = computeSceneDurationsFromAudio(longScenes, 60, 30);
  assert.equal(MAX_VIDEO_DURATION_SEC, 900);
  assert.ok(calc.totalDurationSec > 180);
  assert.equal(calc.totalFrames, Math.round(calc.totalDurationSec * 30));
});
