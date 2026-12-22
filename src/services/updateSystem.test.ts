import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  compareSemver,
  computeSha256Hex,
  downloadArtifactWithProgress,
  evaluateUpdateStatus,
  fetchUpdateManifest,
  parseReleaseManifest,
  validateHttpsUrl,
  type DownloadProgressSnapshot,
  type ReleaseManifest,
} from './updateSystem';

function makeManifest(overrides: Partial<ReleaseManifest> = {}): ReleaseManifest {
  return {
    schemaVersion: 1,
    appId: 'com.mavxon.miki',
    appVersion: '1.2.0',
    minimumSupportedVersion: '1.0.0',
    latestStableVersion: '1.2.0',
    latestBetaVersion: '1.3.0-beta.1',
    mandatory: false,
    releaseNotes: 'Performance improvements and security hardening.',
    publishedAt: '2026-12-22T00:00:00.000Z',
    channel: 'stable',
    platforms: {
      windows: {
        version: '1.2.0',
        url: 'https://github.com/mavxon/miki/releases/download/v1.2.0/MIKI-AI-Setup-1.2.0.exe',
        sha256: 'a'.repeat(64),
        sizeBytes: 1024,
      },
      android: {
        version: '1.2.0',
        versionCode: 120,
        url: 'https://github.com/mavxon/miki/releases/download/v1.2.0/miki-1.2.0.apk',
        sha256: 'b'.repeat(64),
        sizeBytes: 2048,
        packageId: 'com.mavxon.miki',
        signingCertSha256: 'c'.repeat(64),
      },
      web: {
        version: '1.2.0',
        url: 'https://miki.mavxon.com',
      },
    },
    ...overrides,
  };
}

describe('updateSystem', () => {
  it('compares semantic versions including prerelease beta tags accurately', () => {
    assert.equal(compareSemver('1.0.0', '1.0.0'), 0);
    assert.equal(compareSemver('1.0.0', '1.0.1'), -1);
    assert.equal(compareSemver('1.2.0', '1.1.9'), 1);
    assert.equal(compareSemver('1.3.0-beta.1', '1.3.0'), -1);
    assert.equal(compareSemver('1.3.0-beta.2', '1.3.0-beta.1'), 1);
    assert.equal(compareSemver('v2.0.0', '1.9.9'), 1);
  });

  it('enforces HTTPS-only URLs and rejects unsafe schemes and loopback hosts', () => {
    assert.ok(validateHttpsUrl('https://github.com/mavxon/miki/releases/latest'));
    assert.equal(validateHttpsUrl('http://github.com/mavxon/miki'), null);
    assert.equal(validateHttpsUrl('javascript:alert(1)'), null);
    assert.equal(validateHttpsUrl('file:///etc/passwd'), null);
    assert.equal(validateHttpsUrl('https://127.0.0.1/update.exe'), null);
    assert.equal(validateHttpsUrl('https://user:pass@github.com/update.exe'), null);
  });

  it('detects new version available vs up-to-date across stable and beta channels', () => {
    const manifest = makeManifest();

    const winNew = evaluateUpdateStatus({
      currentVersion: '1.0.0',
      platform: 'desktop-electron',
      channel: 'stable',
      manifest,
    });
    assert.equal(winNew.hasUpdate, true);
    assert.equal(winNew.targetVersion, '1.2.0');
    assert.equal(winNew.integrityOk, true);

    const winCurrent = evaluateUpdateStatus({
      currentVersion: '1.2.0',
      platform: 'desktop-electron',
      channel: 'stable',
      manifest,
    });
    assert.equal(winCurrent.hasUpdate, false);

    const webBeta = evaluateUpdateStatus({
      currentVersion: '1.2.0',
      platform: 'web-browser',
      channel: 'beta',
      manifest: makeManifest({ platforms: {} }),
    });
    assert.equal(webBeta.hasUpdate, true);
    assert.equal(webBeta.targetVersion, '1.3.0-beta.1');
  });

  it('flags mandatory update when installed version is below minimumSupportedVersion', () => {
    const ev = evaluateUpdateStatus({
      currentVersion: '0.9.5',
      platform: 'desktop-electron',
      channel: 'stable',
      manifest: makeManifest({ minimumSupportedVersion: '1.0.0', mandatory: false }),
    });
    assert.equal(ev.hasUpdate, true);
    assert.equal(ev.isMandatory, true);
  });

  it('supports Android rollback when previous semver is published with higher versionCode', () => {
    const manifest = makeManifest({
      platforms: {
        android: {
          version: '1.1.0',
          versionCode: 130,
          url: 'https://github.com/mavxon/miki/releases/download/v1.1.0-rb/miki.apk',
          sha256: 'd'.repeat(64),
          packageId: 'com.mavxon.miki',
        },
      },
    });
    const ev = evaluateUpdateStatus({
      currentVersion: '1.2.0',
      currentVersionCode: 120,
      platform: 'mobile-capacitor',
      channel: 'stable',
      manifest,
    });
    assert.equal(ev.hasUpdate, true);
    assert.equal(ev.isRollback, true);
    assert.equal(ev.targetVersion, '1.1.0');
    assert.equal(ev.targetVersionCode, 130);
  });

  it('blocks update when SHA-256 checksum is missing or invalid', () => {
    const manifest = makeManifest({
      platforms: {
        windows: {
          version: '1.5.0',
          url: 'https://github.com/mavxon/miki/releases/download/v1.5.0/setup.exe',
          sha256: 'invalid',
        },
      },
    });
    const ev = evaluateUpdateStatus({
      currentVersion: '1.0.0',
      platform: 'desktop-electron',
      channel: 'stable',
      manifest,
    });
    assert.equal(ev.hasUpdate, true);
    assert.equal(ev.integrityOk, false);
  });

  it('streams download progress and verifies real SHA-256 checksum', async () => {
    const chunkA = new TextEncoder().encode('MIKI-UPDATE-PART-1-');
    const chunkB = new TextEncoder().encode('MIKI-UPDATE-PART-2');
    const full = new Uint8Array(chunkA.length + chunkB.length);
    full.set(chunkA, 0);
    full.set(chunkB, chunkA.length);
    const expectedHash = await computeSha256Hex(full);

    const progressEvents: DownloadProgressSnapshot[] = [];
    const mockFetch: typeof fetch = async () =>
      new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(chunkA);
            controller.enqueue(chunkB);
            controller.close();
          },
        }),
        {
          status: 200,
          headers: { 'content-length': String(full.byteLength) },
        }
      );

    const res = await downloadArtifactWithProgress({
      url: 'https://github.com/mavxon/miki/releases/download/v1.2.0/app.bin',
      expectedSha256: expectedHash,
      expectedSizeBytes: full.byteLength,
      fetchImpl: mockFetch,
      onProgress: (p) => progressEvents.push(p),
    });

    assert.equal(res.ok, true);
    assert.equal(res.sha256, expectedHash);
    assert.ok(progressEvents.length >= 2);
    assert.equal(progressEvents[progressEvents.length - 1].percent, 100);
  });

  it('rejects corrupted download (size mismatch) and invalid checksum', async () => {
    const payload = new TextEncoder().encode('tampered-bytes');
    const wrongHash = '0'.repeat(64);

    const mockFetch: typeof fetch = async () =>
      new Response(payload, { status: 200, headers: { 'content-length': String(payload.byteLength) } });

    const badChecksum = await downloadArtifactWithProgress({
      url: 'https://github.com/mavxon/miki/releases/download/v1.2.0/app.bin',
      expectedSha256: wrongHash,
      fetchImpl: mockFetch,
    });
    assert.equal(badChecksum.ok, false);
    assert.match(badChecksum.error || '', /SHA-256/i);

    const truncated = await downloadArtifactWithProgress({
      url: 'https://github.com/mavxon/miki/releases/download/v1.2.0/app.bin',
      expectedSha256: await computeSha256Hex(payload),
      expectedSizeBytes: payload.byteLength + 50,
      fetchImpl: mockFetch,
    });
    assert.equal(truncated.ok, false);
    assert.match(truncated.error || '', /Corrupted/i);
  });

  it('supports download cancellation via AbortController and clean retry', async () => {
    const payload = new TextEncoder().encode('retry-success-payload');
    const hash = await computeSha256Hex(payload);

    const abortController = new AbortController();
    abortController.abort();

    const cancelled = await downloadArtifactWithProgress({
      url: 'https://github.com/mavxon/miki/releases/download/v1.2.0/app.bin',
      expectedSha256: hash,
      signal: abortController.signal,
      fetchImpl: async () => new Response(payload, { status: 200 }),
    });
    assert.equal(cancelled.ok, false);
    assert.equal(cancelled.cancelled, true);

    // Retry succeeds with a fresh signal
    let attempts = 0;
    const flakyFetch: typeof fetch = async () => {
      attempts++;
      if (attempts === 1) throw new Error('Network dropped');
      return new Response(payload, { status: 200, headers: { 'content-length': String(payload.byteLength) } });
    };
    const first = await downloadArtifactWithProgress({
      url: 'https://github.com/mavxon/miki/releases/download/v1.2.0/app.bin',
      expectedSha256: hash,
      fetchImpl: flakyFetch,
    });
    assert.equal(first.ok, false);

    const second = await downloadArtifactWithProgress({
      url: 'https://github.com/mavxon/miki/releases/download/v1.2.0/app.bin',
      expectedSha256: hash,
      fetchImpl: flakyFetch,
    });
    assert.equal(second.ok, true);
    assert.equal(second.sha256, hash);
  });

  it('parses valid manifests and rejects non-HTTPS manifest fetches', async () => {
    const parsed = parseReleaseManifest(makeManifest());
    assert.ok(parsed.manifest);
    assert.equal(parsed.manifest?.appId, 'com.mavxon.miki');

    const blocked = await fetchUpdateManifest({
      url: 'http://example.com/update.json',
      fetchImpl: async () => {
        throw new Error('fetch should not be called');
      },
    });
    assert.equal(blocked.ok, false);
    assert.match(blocked.error || '', /HTTPS/i);
  });
});
