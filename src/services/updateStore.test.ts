import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  assembleManifestFromRows,
  validatePublishReleaseInput,
  type AppReleaseRecord,
} from './updateStore';

function makeRow(overrides: Partial<AppReleaseRecord> = {}): AppReleaseRecord {
  return {
    id: 'r1',
    appId: 'com.mavxon.miki',
    platform: 'windows',
    channel: 'stable',
    version: '1.1.0',
    versionCode: null,
    minimumSupportedVersion: '1.0.0',
    mandatory: false,
    releaseNotes: 'Stable update',
    downloadUrl: 'https://github.com/mavxon/miki/releases/download/v1.1.0/setup.exe',
    sha256: 'a'.repeat(64),
    sizeBytes: 123456,
    packageId: 'com.mavxon.miki',
    signingCertSha256: null,
    publisher: 'Mavxon',
    minAndroidSdk: null,
    isActive: true,
    publishedAt: '2026-12-22T00:00:00.000Z',
    ...overrides,
  };
}

describe('updateStore', () => {
  it('validates admin publish payloads strictly', () => {
    assert.equal(
      validatePublishReleaseInput({
        platform: 'windows',
        channel: 'stable',
        version: '1.1.0',
        minimumSupportedVersion: '1.0.0',
        mandatory: false,
        releaseNotes: 'Release',
        downloadUrl: 'https://github.com/mavxon/miki/releases/download/v1.1.0/setup.exe',
        sha256: 'a'.repeat(64),
      }),
      null
    );

    assert.match(
      validatePublishReleaseInput({
        platform: 'windows',
        channel: 'stable',
        version: '1.1.0',
        minimumSupportedVersion: '1.0.0',
        mandatory: false,
        releaseNotes: '',
        downloadUrl: 'http://insecure.example.com/setup.exe',
        sha256: 'a'.repeat(64),
      }) || '',
      /HTTPS/i
    );

    assert.match(
      validatePublishReleaseInput({
        platform: 'android',
        channel: 'stable',
        version: '1.1.0',
        minimumSupportedVersion: '1.0.0',
        mandatory: false,
        releaseNotes: '',
        downloadUrl: 'https://github.com/mavxon/miki/releases/download/v1.1.0/app.apk',
        sha256: 'a'.repeat(64),
      }) || '',
      /versionCode/i
    );

    assert.match(
      validatePublishReleaseInput({
        platform: 'windows',
        channel: 'stable',
        version: '1.1.0',
        minimumSupportedVersion: '1.0.0',
        mandatory: false,
        releaseNotes: '',
        downloadUrl: 'https://github.com/mavxon/miki/releases/download/v1.1.0/setup.exe',
        sha256: 'short',
      }) || '',
      /SHA-256/i
    );
  });

  it('assembles unified manifest respecting channel, archive flag, and Android versionCode', () => {
    const rows: AppReleaseRecord[] = [
      makeRow({ id: 'w-stable', platform: 'windows', channel: 'stable', version: '1.1.0' }),
      makeRow({ id: 'w-beta', platform: 'windows', channel: 'beta', version: '1.2.0-beta.1' }),
      makeRow({
        id: 'w-archived',
        platform: 'windows',
        channel: 'stable',
        version: '9.9.9',
        isActive: false,
      }),
      makeRow({
        id: 'a-old',
        platform: 'android',
        channel: 'stable',
        version: '1.2.0',
        versionCode: 120,
        downloadUrl: 'https://github.com/mavxon/miki/releases/download/v1.2.0/app.apk',
      }),
      makeRow({
        id: 'a-rollback',
        platform: 'android',
        channel: 'stable',
        version: '1.1.5',
        versionCode: 130,
        mandatory: true,
        minimumSupportedVersion: '1.0.5',
        downloadUrl: 'https://github.com/mavxon/miki/releases/download/v1.1.5/app.apk',
      }),
    ];

    const stableManifest = assembleManifestFromRows(rows, 'stable');
    assert.ok(stableManifest);
    assert.equal(stableManifest?.platforms.windows?.version, '1.1.0');
    assert.equal(stableManifest?.platforms.android?.versionCode, 130);
    assert.equal(stableManifest?.platforms.android?.version, '1.1.5');
    assert.equal(stableManifest?.minimumSupportedVersion, '1.0.5');
    assert.equal(stableManifest?.mandatory, true);

    const betaManifest = assembleManifestFromRows(rows, 'beta');
    assert.equal(betaManifest?.platforms.windows?.version, '1.2.0-beta.1');
  });
});
