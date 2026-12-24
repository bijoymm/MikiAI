import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildVoiceProfileFromFrames,
  cosineSimilarity,
  detectVoiceLockCommand,
  extractVoiceFeatures,
  hashOwnerPin,
  parseVoiceBridgeResult,
  scoreVoiceMatch,
  verifyOwnerPin,
  VOICE_LOCK_SAMPLE_RATE,
} from './voiceLock';

function synthesizeVoiceFrame(
  f0Hz: number,
  harmonicWeights: number[],
  length = 1024,
  sampleRate = VOICE_LOCK_SAMPLE_RATE
): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    let sum = 0;
    for (let h = 0; h < harmonicWeights.length; h++) {
      sum += harmonicWeights[h] * Math.sin(2 * Math.PI * f0Hz * (h + 1) * t);
    }
    out[i] = sum * 0.2;
  }
  return out;
}

test('enrolls owner voiceprint and scores same voice significantly higher than another speaker', () => {
  const ownerFrames = [
    synthesizeVoiceFrame(130, [1.0, 0.85, 0.55, 0.2, 0.15], 1536),
    synthesizeVoiceFrame(132, [0.95, 0.8, 0.5, 0.22, 0.12], 1536),
    synthesizeVoiceFrame(128, [1.0, 0.9, 0.58, 0.18, 0.14], 1536),
  ];
  const profile = buildVoiceProfileFromFrames(ownerFrames, VOICE_LOCK_SAMPLE_RATE, 'Boss');
  assert.ok(profile, 'Expected owner voiceprint to be created');
  assert.ok(profile.avgPitchHz > 110 && profile.avgPitchHz < 150);

  const sameSpeaker = synthesizeVoiceFrame(131, [0.98, 0.82, 0.54, 0.2, 0.13], 1024);
  const otherSpeaker = synthesizeVoiceFrame(255, [0.35, 0.2, 0.8, 0.95, 0.7], 1024);

  const sameResult = scoreVoiceMatch(profile, sameSpeaker);
  const otherResult = scoreVoiceMatch(profile, otherSpeaker);

  assert.equal(sameResult.active, true);
  assert.equal(otherResult.active, true);
  assert.ok(
    sameResult.score > otherResult.score + 0.2,
    `Expected owner score (${sameResult.score}) >> other speaker (${otherResult.score})`
  );
  assert.ok(sameResult.score >= 0.8);
});

test('ignores silent noise frames during enrollment and verification', () => {
  const silence = new Float32Array(1024);
  assert.equal(extractVoiceFeatures(silence), null);
  assert.equal(buildVoiceProfileFromFrames([silence, silence, silence]), null);
  assert.equal(cosineSimilarity([1, 0], [0, 1]), 0);
});

test('detects Bengali, Banglish, and English Guest Mode and Lock commands', () => {
  assert.equal(detectVoiceLockCommand('অন্য ভয়েস অ্যালাও করো'), 'guest_on');
  assert.equal(detectVoiceLockCommand('গেস্ট মোড চালু করো'), 'guest_on');
  assert.equal(detectVoiceLockCommand('Please allow other voices now'), 'guest_on');
  assert.equal(detectVoiceLockCommand('onno voice allow koro'), 'guest_on');

  assert.equal(detectVoiceLockCommand('শুধু আমার ভয়েস রাখো'), 'lock_on');
  assert.equal(detectVoiceLockCommand('গেস্ট মোড বন্ধ করো'), 'lock_on');
  assert.equal(detectVoiceLockCommand('Lock voice to owner only'), 'lock_on');
  assert.equal(detectVoiceLockCommand('shudhu amar voice'), 'lock_on');

  assert.equal(detectVoiceLockCommand('আজকের খবর বলো'), null);
});

test('parses PC neural voice verification result messages cleanly', () => {
  const parsed = parseVoiceBridgeResult(
    JSON.stringify({
      type: 'voice_result',
      id: 'v-1',
      ok: true,
      action: 'verify',
      neuralAvailable: true,
      hasProfile: true,
      matched: true,
      score: 0.91,
      message: 'Verified via Resemblyzer',
    })
  );
  assert.ok(parsed);
  assert.equal(parsed.matched, true);
  assert.equal(parsed.score, 0.91);
  assert.equal(parsed.neuralAvailable, true);
  assert.equal(parseVoiceBridgeResult('{"type":"telemetry"}'), null);
});

test('hashes and verifies Owner PIN securely without storing plaintext', async () => {
  const hash = await hashOwnerPin('4829');
  assert.notEqual(hash, '4829');
  assert.ok(hash.length >= 16);
  assert.equal(await verifyOwnerPin('4829', hash), true);
  assert.equal(await verifyOwnerPin('0000', hash), false);
  assert.equal(await verifyOwnerPin('', hash), false);
});

test('rejects short pop/click captures when enforcing minimum enrollment frames', () => {
  const shortPop = [synthesizeVoiceFrame(130, [1.0, 0.8, 0.5], 512)];
  assert.equal(buildVoiceProfileFromFrames(shortPop, VOICE_LOCK_SAMPLE_RATE, 'Boss', 10), null);
  const longSpeech = Array.from({ length: 12 }, () =>
    synthesizeVoiceFrame(130, [1.0, 0.8, 0.5], 512)
  );
  const profile = buildVoiceProfileFromFrames(longSpeech, VOICE_LOCK_SAMPLE_RATE, 'Boss', 10);
  assert.ok(profile);
  assert.ok(profile.frameCount >= 10);
});

test('multi-window scoreVoiceMatch finds voiced speech even after leading silence', () => {
  const ownerFrames = Array.from({ length: 10 }, () =>
    synthesizeVoiceFrame(135, [1.0, 0.85, 0.55, 0.25, 0.1], 1024)
  );
  const profile = buildVoiceProfileFromFrames(ownerFrames, VOICE_LOCK_SAMPLE_RATE, 'Boss', 6);
  assert.ok(profile);
  assert.ok(Array.isArray(profile.subVectors) && profile.subVectors.length >= 1);

  const silenceLead = new Float32Array(700);
  const tailSpeech = synthesizeVoiceFrame(142, [0.95, 0.82, 0.52, 0.22, 0.12], 1024);
  const chunk = new Float32Array(silenceLead.length + tailSpeech.length);
  chunk.set(silenceLead, 0);
  chunk.set(tailSpeech, silenceLead.length);

  const res = scoreVoiceMatch(profile, chunk, VOICE_LOCK_SAMPLE_RATE, 0.62);
  assert.equal(res.active, true);
  assert.equal(res.matched, true);
  assert.ok(res.voicedWindows >= 1);
});

test('adaptive enrollment energy floor ignores low-level background hum mixed with speech', () => {
  const humFrames = Array.from({ length: 12 }, () => {
    const out = new Float32Array(512);
    for (let i = 0; i < out.length; i++) {
      out[i] = Math.sin((2 * Math.PI * 60 * i) / VOICE_LOCK_SAMPLE_RATE) * 0.012;
    }
    return out;
  });
  const ownerFrames = Array.from({ length: 12 }, () =>
    synthesizeVoiceFrame(145, [1.0, 0.8, 0.5, 0.2], 512)
  );
  const profile = buildVoiceProfileFromFrames(
    [...humFrames, ...ownerFrames],
    VOICE_LOCK_SAMPLE_RATE,
    'Boss',
    6
  );
  assert.ok(profile);
  assert.ok(profile.avgPitchHz > 125 && profile.avgPitchHz < 165);
  const match = scoreVoiceMatch(
    profile,
    synthesizeVoiceFrame(148, [0.98, 0.78, 0.48, 0.22], 1024),
    VOICE_LOCK_SAMPLE_RATE,
    0.62
  );
  assert.equal(match.matched, true);
});

test('natural pitch variation for same speaker still passes while distant speaker fails', () => {
  const vowelA = synthesizeVoiceFrame(125, [1.0, 0.85, 0.5, 0.2], 1024);
  const vowelB = synthesizeVoiceFrame(165, [0.8, 0.9, 0.6, 0.3], 1024);
  const profile = buildVoiceProfileFromFrames(
    [vowelA, vowelA, vowelA, vowelB, vowelB, vowelB],
    VOICE_LOCK_SAMPLE_RATE,
    'Boss',
    6
  );
  assert.ok(profile);
  const raisedTone = synthesizeVoiceFrame(172, [0.82, 0.88, 0.58, 0.28], 1024);
  const differentSpeaker = synthesizeVoiceFrame(310, [0.2, 0.15, 0.9, 1.0, 0.8], 1024);
  const sameRes = scoreVoiceMatch(profile, raisedTone, VOICE_LOCK_SAMPLE_RATE, 0.62);
  const diffRes = scoreVoiceMatch(profile, differentSpeaker, VOICE_LOCK_SAMPLE_RATE, 0.62);
  assert.equal(sameRes.matched, true);
  assert.ok(sameRes.score > diffRes.score + 0.15);
});

test('invalid enrollment and persisted guest flags never silently open a locked session', async t => {
  const {loadVoiceLockState, STORAGE_KEY_VOICE_PROFILE, STORAGE_KEY_VOICE_GUEST,
    STORAGE_KEY_VOICE_ENABLED} = await import('./voiceLock');
  const data = new Map([[STORAGE_KEY_VOICE_PROFILE,'{'],[STORAGE_KEY_VOICE_GUEST,'true'],[STORAGE_KEY_VOICE_ENABLED,'true']]);
  const old = Object.getOwnPropertyDescriptor(globalThis, 'window');
  Object.defineProperty(globalThis, 'window', {configurable:true,value:{localStorage:{getItem:(k:string) => data.get(k)}}});
  t.after(() => {
    if (old) Object.defineProperty(globalThis, 'window', old);
    else Reflect.deleteProperty(globalThis,'window');
  });
  const lock = loadVoiceLockState();
  assert.equal(lock.enabled,true);
  assert.equal(lock.profile,null);
  assert.equal(lock.guestMode,false);
});
