import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  downloadAndInstallAndroidApk,
  type AndroidUpdaterPlugin,
} from './androidUpdater';
import type { UpdateEvaluation } from './updateSystem';

function makeEval(overrides: Partial<UpdateEvaluation> = {}): UpdateEvaluation {
  return {
    hasUpdate: true,
    isMandatory: false,
    isRollback: false,
    integrityOk: true,
    platform: 'mobile-capacitor',
    channel: 'stable',
    currentVersion: '1.0.0',
    currentVersionCode: 100,
    targetVersion: '1.1.0',
    targetVersionCode: 110,
    minimumSupportedVersion: '1.0.0',
    downloadUrl: 'https://github.com/mavxon/miki/releases/download/v1.1.0/miki.apk',
    expectedSha256: 'a'.repeat(64),
    sizeBytes: 20 * 1024 * 1024,
    packageId: 'com.mavxon.miki',
    signingCertSha256: 'b'.repeat(64),
    releaseNotes: 'Bug fixes',
    publishedAt: '2026-12-22T00:00:00.000Z',
    reason: 'New Android release available.',
    ...overrides,
  };
}

function makePlugin(overrides: Partial<AndroidUpdaterPlugin> = {}): AndroidUpdaterPlugin {
  return {
    async getAppInfo() {
      return {
        packageId: 'com.mavxon.miki',
        versionName: '1.0.0',
        versionCode: 100,
        signingCertSha256: 'b'.repeat(64),
      };
    },
    async getAvailableStorageBytes() {
      return { bytes: 500 * 1024 * 1024 };
    },
    async canRequestPackageInstalls() {
      return { allowed: true };
    },
    async openInstallPermissionSettings() {},
    async downloadAndVerifyApk() {
      return {
        ok: true,
        filePath: '/data/user/0/com.mavxon.miki/cache/updates/miki.apk',
        sha256: 'a'.repeat(64),
        packageId: 'com.mavxon.miki',
        versionCode: 110,
        signingCertSha256: 'b'.repeat(64),
      };
    },
    async cancelDownload() {},
    async installApk() {
      return { ok: true };
    },
    ...overrides,
  };
}

describe('androidUpdater', () => {
  it('returns honest plugin-unavailable when native Capacitor plugin is absent', async () => {
    const res = await downloadAndInstallAndroidApk({
      evaluation: makeEval(),
      plugin: null,
    });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'plugin-unavailable');
  });

  it('blocks download when storage is insufficient', async () => {
    const res = await downloadAndInstallAndroidApk({
      evaluation: makeEval(),
      plugin: makePlugin({
        async getAvailableStorageBytes() {
          return { bytes: 1024 * 1024 };
        },
      }),
    });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'insufficient-storage');
  });

  it('respects unknown-source installation permission', async () => {
    const res = await downloadAndInstallAndroidApk({
      evaluation: makeEval(),
      plugin: makePlugin({
        async canRequestPackageInstalls() {
          return { allowed: false };
        },
      }),
    });
    assert.equal(res.ok, false);
    assert.equal(res.code, 'permission-required');
  });

  it('blocks mismatched SHA-256 checksum, package ID, and signing certificate', async () => {
    const badSha = await downloadAndInstallAndroidApk({
      evaluation: makeEval(),
      plugin: makePlugin({
        async downloadAndVerifyApk() {
          return {
            ok: true,
            filePath: '/cache/miki.apk',
            sha256: 'f'.repeat(64),
            packageId: 'com.mavxon.miki',
            signingCertSha256: 'b'.repeat(64),
          };
        },
      }),
    });
    assert.equal(badSha.code, 'checksum-mismatch');

    const badCert = await downloadAndInstallAndroidApk({
      evaluation: makeEval(),
      plugin: makePlugin({
        async downloadAndVerifyApk() {
          return {
            ok: true,
            filePath: '/cache/miki.apk',
            sha256: 'a'.repeat(64),
            packageId: 'com.mavxon.miki',
            signingCertSha256: 'e'.repeat(64),
          };
        },
      }),
    });
    assert.equal(badCert.code, 'signature-mismatch');

    const badPkg = await downloadAndInstallAndroidApk({
      evaluation: makeEval({ packageId: 'com.evil.clone' }),
      plugin: makePlugin(),
    });
    assert.equal(badPkg.code, 'package-mismatch');
  });

  it('handles download and installer cancellation gracefully', async () => {
    const dlCancel = await downloadAndInstallAndroidApk({
      evaluation: makeEval(),
      plugin: makePlugin({
        async downloadAndVerifyApk() {
          return { ok: false, cancelled: true };
        },
      }),
    });
    assert.equal(dlCancel.code, 'cancelled');

    const installCancel = await downloadAndInstallAndroidApk({
      evaluation: makeEval(),
      plugin: makePlugin({
        async installApk() {
          return { ok: false, cancelled: true };
        },
      }),
    });
    assert.equal(installCancel.code, 'cancelled');
  });

  it('opens official Android package installer after passing all integrity checks', async () => {
    const phases: string[] = [];
    const res = await downloadAndInstallAndroidApk({
      evaluation: makeEval(),
      plugin: makePlugin(),
      onPhaseChange: (p) => phases.push(p),
    });
    assert.equal(res.ok, true);
    assert.equal(res.code, 'installed-prompt-opened');
    assert.deepEqual(phases, ['checking', 'downloading', 'verifying', 'installing']);
  });
});
