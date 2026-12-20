import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GEMINI_LIVE_WS_BASE,
  INPUT_SAMPLE_RATE,
  MIC_SOFT_GAIN,
  VOICE_NAME_BY_GENDER,
  applyGentleMicGain,
  base64ToBytes,
  buildClientTextTurnMessage,
  buildGeminiLiveWsUrl,
  buildRealtimeAudioChunkMessage,
  buildToolResponseMessage,
  bytesToBase64,
  computeRms,
  detectVoiceMuteCommand,
  downsampleFloat32,
  float32ToInt16Pcm,
  formatMicLevelLabel,
  int16PcmToFloat32,
  parseLiveServerMessage,
} from './geminiLiveAudio';

test('maps Female to Aoede and Male to Charon in Live WebSocket URL', () => {
  assert.equal(VOICE_NAME_BY_GENDER.female, 'Aoede');
  assert.equal(VOICE_NAME_BY_GENDER.male, 'Charon');
  assert.equal(
    buildGeminiLiveWsUrl('female'),
    `${GEMINI_LIVE_WS_BASE}?voice=Aoede`
  );
  assert.equal(
    buildGeminiLiveWsUrl('male'),
    `${GEMINI_LIVE_WS_BASE}?voice=Charon`
  );
});

test('downsamples Float32 audio and round-trips Int16 PCM + base64 cleanly', () => {
  const input48k = new Float32Array(480);
  for (let i = 0; i < input48k.length; i += 1) {
    input48k[i] = Math.sin((i / 480) * Math.PI * 2) * 0.5;
  }
  const down16k = downsampleFloat32(input48k, 48000, INPUT_SAMPLE_RATE);
  assert.equal(down16k.length, 160);

  const pcm16 = float32ToInt16Pcm(down16k);
  assert.equal(pcm16.length, 160);
  const b64 = bytesToBase64(new Uint8Array(pcm16.buffer));
  const decodedBytes = base64ToBytes(b64);
  const decodedPcm16 = new Int16Array(
    decodedBytes.buffer,
    decodedBytes.byteOffset,
    decodedBytes.byteLength / 2
  );
  const roundTripFloat = int16PcmToFloat32(decodedPcm16);
  assert.equal(roundTripFloat.length, 160);
  assert.ok(Math.abs(roundTripFloat[40] - down16k[40]) < 0.002);

  const chunkMsg = buildRealtimeAudioChunkMessage(b64);
  assert.equal(chunkMsg.realtimeInput.audio.mimeType, 'audio/pcm;rate=16000');
  assert.equal(chunkMsg.realtimeInput.audio.data, b64);
});

test('parseLiveServerMessage extracts 24kHz PCM chunks, transcripts, and lifecycle flags', () => {
  const raw = JSON.stringify({
    serverContent: {
      interrupted: false,
      turnComplete: true,
      inputTranscription: { text: 'Hello Miki' },
      outputTranscription: { text: 'Good morning, Operator.' },
      modelTurn: {
        parts: [
          {
            inlineData: {
              mimeType: 'audio/pcm;rate=24000',
              data: 'AAAAAQID',
            },
          },
          { text: 'Good morning, Operator.' },
        ],
      },
    },
  });

  const parsed = parseLiveServerMessage(raw);
  assert.ok(parsed);
  assert.deepEqual(parsed.audioChunksBase64, ['AAAAAQID']);
  assert.equal(parsed.inputTranscript, 'Hello Miki');
  assert.equal(parsed.outputTranscript, 'Good morning, Operator.');
  assert.equal(parsed.transcriptText, 'Good morning, Operator.');
  assert.equal(parsed.interrupted, false);
  assert.equal(parsed.turnComplete, true);
  assert.equal(parsed.errorMessage, null);

  assert.equal(parseLiveServerMessage('{bad'), null);
  assert.equal(parseLiveServerMessage(null), null);
});

test('detectVoiceMuteCommand recognizes English, Banglish, and Bengali mute/unmute phrases', () => {
  // Mute commands (higher precedence than wake word "miki")
  assert.equal(detectVoiceMuteCommand('Miki mute'), 'mute');
  assert.equal(detectVoiceMuteCommand('mute!'), 'mute');
  assert.equal(detectVoiceMuteCommand('be quiet'), 'mute');
  assert.equal(detectVoiceMuteCommand('stop talking'), 'mute');
  assert.equal(detectVoiceMuteCommand('mute hou'), 'mute');
  assert.equal(detectVoiceMuteCommand('chup koro'), 'mute');
  assert.equal(detectVoiceMuteCommand('চুপ করো'), 'mute');
  assert.equal(detectVoiceMuteCommand('মিউট হও'), 'mute');
  assert.equal(detectVoiceMuteCommand('Hey Miki, please chup koro now.'), 'mute');

  // Unmute / wake commands
  assert.equal(detectVoiceMuteCommand('Miki speak'), 'unmute');
  assert.equal(detectVoiceMuteCommand('Miki, what time is it?'), 'unmute');
  assert.equal(detectVoiceMuteCommand('মিকি আজকে খবর বলো'), 'unmute');
  assert.equal(detectVoiceMuteCommand('unmute'), 'unmute');
  assert.equal(detectVoiceMuteCommand('kotha bolo'), 'unmute');
  assert.equal(detectVoiceMuteCommand('মিকি কথা বলো'), 'unmute');
  assert.equal(detectVoiceMuteCommand('কথা বলো'), 'unmute');

  // Precedence & non-commands
  assert.equal(detectVoiceMuteCommand('please unmute now'), 'unmute');
  assert.equal(detectVoiceMuteCommand('my morning commute is fine'), null);
  assert.equal(detectVoiceMuteCommand('What is the weather?'), null);
  assert.equal(detectVoiceMuteCommand(''), null);
});

test('computes RMS safely, boosts quiet mic frames with clamping, and strips NaN values', () => {
  const quiet = new Float32Array([0.02, -0.02, 0.02, -0.02]);
  const rms = computeRms(quiet);
  assert.ok(Math.abs(rms - 0.02) < 0.0001);

  const boosted = applyGentleMicGain(quiet, rms);
  assert.ok(Math.abs(boosted[0] - 0.02 * MIC_SOFT_GAIN) < 0.0001);

  // Loud signal stays unboosted so it does not clip
  const loud = new Float32Array([0.7, -0.7, 0.7, -0.7]);
  const unboosted = applyGentleMicGain(loud, computeRms(loud));
  assert.ok(Math.abs(unboosted[0] - 0.7) < 0.0001);

  // NaN / Infinity safely become 0 in downsampleFloat32 and float32ToInt16Pcm
  const dirty = new Float32Array([NaN, 0.1, Infinity, -0.1, -Infinity, 0.0]);
  const cleanResampled = downsampleFloat32(dirty, 48000, 16000);
  for (const s of cleanResampled) {
    assert.equal(Number.isFinite(s), true);
  }
  const pcm = float32ToInt16Pcm(dirty);
  assert.equal(pcm[0], 0);
  assert.equal(pcm[2], 0);
  assert.equal(pcm[4], 0);

  // Invalid sample rates fall back cleanly without NaN
  const invalidRate = downsampleFloat32(quiet, 0, 16000);
  assert.equal(invalidRate.length, quiet.length);
  assert.equal(Number.isFinite(invalidRate[0]), true);
});

test('formats live mic RMS label, builds clientContent text turn, and extracts non-audio events', () => {
  assert.equal(formatMicLevelLabel(0.004), 'Mic RMS: 0.00 (SILENT)');
  assert.equal(formatMicLevelLabel(0.042), 'Mic RMS: 0.04 (ACTIVE)');

  const textMsg = buildClientTextTurnMessage('hello');
  assert.deepEqual(textMsg, {
    clientContent: {
      turns: [{ role: 'user', parts: [{ text: 'hello' }] }],
      turnComplete: true,
    },
  });

  const setup = parseLiveServerMessage({ setupComplete: true });
  assert.ok(setup?.nonAudioEvents.includes('setupComplete'));

  const workerClose = parseLiveServerMessage({
    type: 'workerClose',
    code: 1011,
    reason: 'upstream ended',
  });
  assert.equal(workerClose?.workerClose?.code, 1011);
  assert.equal(workerClose?.workerClose?.reason, 'upstream ended');
  assert.ok(workerClose?.nonAudioEvents.some((e) => e.includes('workerClose')));

  const workerStatus = parseLiveServerMessage({
    workerStatus: 'gemini_ws_open_setup_sent',
  });
  assert.ok(
    workerStatus?.nonAudioEvents.includes('workerStatus(gemini_ws_open_setup_sent)')
  );

  const workerErr = parseLiveServerMessage({
    workerError: 'Gemini WebSocket error',
  });
  assert.equal(workerErr?.errorMessage, 'Gemini WebSocket error');
  assert.ok(workerErr?.nonAudioEvents.some((e) => e.includes('Gemini WebSocket error')));

  // Windows 48kHz -> 16kHz non-zero Int16 PCM verification
  const mic48k = new Float32Array(4800);
  for (let i = 0; i < mic48k.length; i += 1) {
    mic48k[i] = Math.sin((i / 4800) * Math.PI * 10) * 0.08;
  }
  const down = downsampleFloat32(mic48k, 48000, 16000);
  const pcm16 = float32ToInt16Pcm(down);
  const hasNonZero = pcm16.some((sample) => sample !== 0);
  assert.equal(hasNonZero, true);
});

test('parses toolCall functionCalls and builds valid toolResponse payload', () => {
  const msg = parseLiveServerMessage({
    toolCall: {
      functionCalls: [
        {
          id: 'fc-1',
          name: 'run_agent',
          args: { agent: 'coding', action: 'analyze', prompt: 'Check login bug' },
        },
      ],
    },
  });
  assert.ok(msg);
  assert.equal(msg.toolCalls.length, 1);
  assert.deepEqual(msg.toolCalls[0], {
    id: 'fc-1',
    name: 'run_agent',
    args: { agent: 'coding', action: 'analyze', prompt: 'Check login bug' },
  });
  assert.ok(msg.nonAudioEvents.includes('toolCall(run_agent)'));

  const responsePayload = buildToolResponseMessage([
    { id: 'fc-1', name: 'run_agent', response: { ok: true, summary: 'Fixed!' } },
  ]);
  assert.deepEqual(responsePayload, {
    toolResponse: {
      functionResponses: [
        { id: 'fc-1', name: 'run_agent', response: { ok: true, summary: 'Fixed!' } },
      ],
    },
  });
});
