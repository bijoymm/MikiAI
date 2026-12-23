import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildFfmpegArgs,
  buildSafeOutputFilename,
  getVideoDimensions,
  parseFfmpegDurationSeconds,
  parseFfmpegTimeSeconds,
  parseVideoCommandIntent,
  sanitizeOverlayText,
} from './videoStudio';

test('getVideoDimensions returns even dimensions for all presets and aspects', () => {
  const specs = [
    ['720p', 'landscape', 1280, 720],
    ['1080p', 'landscape', 1920, 1080],
    ['2k', 'landscape', 2560, 1440],
    ['4k', 'landscape', 3840, 2160],
    ['1080p', 'portrait', 1080, 1920],
    ['4k', 'portrait', 2160, 3840],
    ['2k', 'square', 1440, 1440],
  ] as const;

  for (const [res, aspect, w, h] of specs) {
    const out = getVideoDimensions(res, aspect);
    assert.equal(out.width, w);
    assert.equal(out.height, h);
    assert.equal(out.width % 2, 0);
    assert.equal(out.height % 2, 0);
  }
});

test('sanitizeOverlayText removes shell and FFmpeg filtergraph metacharacters', () => {
  const cleaned = sanitizeOverlayText("Hello'world;rm -rf /\\:{test}[0]%$");
  assert.ok(!cleaned.includes("'"));
  assert.ok(!cleaned.includes(';'));
  assert.ok(!cleaned.includes(':'));
  assert.ok(!cleaned.includes('\\'));
  assert.ok(!cleaned.includes('['));
  assert.ok(!cleaned.includes('%'));
});

test('buildSafeOutputFilename prevents path traversal', () => {
  const name = buildSafeOutputFilename('../../evil/my clip!.mp4', '4k', 'portrait', 'mp4');
  assert.ok(!name.includes('/'));
  assert.ok(!name.includes('\\'));
  assert.ok(!name.includes('..'));
  assert.ok(name.endsWith('-4k-portrait.mp4'));
});

test('buildFfmpegArgs returns shell-safe argument array with trim, scale, speed, mute', () => {
  const args = buildFfmpegArgs({
    inputPath: 'C:\\Users\\Boss\\Videos\\clip.mp4',
    outputPath: 'C:\\Users\\Boss\\Downloads\\out-4k-portrait.mp4',
    resolution: '4k',
    aspect: 'portrait',
    trimStartSec: 2,
    trimEndSec: 12,
    speed: 2,
    muteAudio: true,
    burnOverlayText: true,
    title: 'MIKI Reel',
  });

  assert.ok(Array.isArray(args));
  assert.equal(args[args.indexOf('-ss') + 1], '2.00');
  assert.equal(args[args.indexOf('-to') + 1], '12.00');
  assert.equal(args[args.indexOf('-i') + 1], 'C:\\Users\\Boss\\Videos\\clip.mp4');
  assert.ok(args.includes('-an'));
  const vf = args[args.indexOf('-vf') + 1];
  assert.ok(vf.includes('scale=2160:3840'));
  assert.ok(vf.includes('setpts=0.5000*PTS'));
  assert.ok(vf.includes('drawtext='));
  assert.equal(args[args.length - 1], 'C:\\Users\\Boss\\Downloads\\out-4k-portrait.mp4');
});

test('buildFfmpegArgs chains atempo properly for speed 3.0x', () => {
  const args = buildFfmpegArgs({
    inputPath: '/tmp/in.mp4',
    outputPath: '/tmp/out.mp4',
    resolution: '1080p',
    aspect: 'landscape',
    speed: 3,
    muteAudio: false,
  });
  const af = args[args.indexOf('-af') + 1];
  assert.ok(af.includes('atempo=2.0'));
  assert.ok(af.includes('atempo=1.5000'));
});

test('parseFfmpegTimeSeconds and parseFfmpegDurationSeconds parse real FFmpeg output', () => {
  assert.equal(parseFfmpegDurationSeconds('  Duration: 00:01:30.50, start: 0.000000'), 90.5);
  assert.equal(parseFfmpegTimeSeconds('frame=120 fps=30 time=00:00:45.25 bitrate=4500kbits/s'), 45.25);
  assert.equal(parseFfmpegTimeSeconds('no time here'), null);
});

test('parseVideoCommandIntent handles English, Banglish, and Bengali commands', () => {
  const en = parseVideoCommandIntent('Edit this video in 4k portrait reel and save to downloads');
  assert.equal(en.matched, true);
  assert.equal(en.autoRender, true);
  assert.equal(en.resolution, '4k');
  assert.equal(en.aspect, 'portrait');

  const bn = parseVideoCommandIntent('এই ভিডিও ২কে পোর্ট্রেট করে ডাউনলোড ফোল্ডারে সেভ করো');
  assert.equal(bn.matched, true);
  assert.equal(bn.autoRender, true);
  assert.equal(bn.resolution, '2k');
  assert.equal(bn.aspect, 'portrait');

  const unrelated = parseVideoCommandIntent('what is the weather today');
  assert.equal(unrelated.matched, false);
});
