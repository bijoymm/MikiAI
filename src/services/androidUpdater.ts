/**
 * MIKI AI — Android APK Update Manager (Capacitor-Compatible)
 * -----------------------------------------------------------
 * Coordinates safe, user-confirmed Android APK updates:
 *  - Verifies HTTPS download URL, package ID, SHA-256 checksum & signing cert
 *  - Checks available device storage before downloading (1.25x safety buffer)
 *  - Streams real download progress from native Capacitor plugin
 *  - Checks REQUEST_INSTALL_PACKAGES permission before invoking Android Installer
 *  - Supports cancellation, retry, and rollback (published as higher versionCode)
 *  - Never attempts silent installation or bypasses Android security
 */

import {
  isValidSha256Hex,
  MIKI_APP_ID,
  normalizeSha256Hex,
  validateHttpsUrl,
  type DownloadProgressSnapshot,
  type UpdateEvaluation,
} from './updateSystem';

export interface AndroidInstalledAppInfo {
  packageId: string;
  versionName: string;
  versionCode: number;
  signingCertSha256?: string;
}

export interface AndroidPluginDownloadResult {
  ok: boolean;
  filePath?: string;
  sha256?: string;
  packageId?: string;
  versionCode?: number;
  signingCertSha256?: string;
  cancelled?: boolean;
  error?: string;
}

export interface AndroidUpdaterPlugin {
  getAppInfo(): Promise<AndroidInstalledAppInfo>;
  getAvailableStorageBytes(): Promise<{ bytes: number }>;
  canRequestPackageInstalls(): Promise<{ allowed: boolean }>;
  openInstallPermissionSettings(): Promise<void>;
  downloadAndVerifyApk(options: {
    url: string;
    expectedSha256: string;
    expectedPackageId: string;
    expectedSigningCertSha256?: string;
    fileName: string;
  }): Promise<AndroidPluginDownloadResult>;
  cancelDownload(): Promise<void>;
  installApk(options: { filePath: string }): Promise<{ ok: boolean; cancelled?: boolean; error?: string }>;
  addListener?: (
    eventName: 'downloadProgress',
    listenerFunc: (progress: DownloadProgressSnapshot) => void
  ) => Promise<{ remove: () => Promise<void> }>;
}

export type AndroidUpdateResultCode =
  | 'installed-prompt-opened'
  | 'permission-required'
  | 'insufficient-storage'
  | 'invalid-manifest'
  | 'checksum-mismatch'
  | 'signature-mismatch'
  | 'package-mismatch'
  | 'cancelled'
  | 'plugin-unavailable'
  | 'failed';

export interface AndroidUpdateOutcome {
  ok: boolean;
  code: AndroidUpdateResultCode;
  filePath?: string;
  message: string;
}

export function getCapacitorAndroidUpdaterPlugin(): AndroidUpdaterPlugin | null {
  if (typeof window === 'undefined') return null;
  const cap = (window as unknown as {
    Capacitor?: {
      isNativePlatform?: () => boolean;
      Plugins?: { MikiAndroidUpdater?: AndroidUpdaterPlugin };
    };
  }).Capacitor;
  if (!cap?.isNativePlatform?.()) return null;
  return cap.Plugins?.MikiAndroidUpdater ?? null;
}

export async function getAndroidInstalledInfo(
  plugin: AndroidUpdaterPlugin | null = getCapacitorAndroidUpdaterPlugin()
): Promise<AndroidInstalledAppInfo | null> {
  if (!plugin) return null;
  try {
    return await plugin.getAppInfo();
  } catch {
    return null;
  }
}

export async function downloadAndInstallAndroidApk(input: {
  evaluation: UpdateEvaluation;
  plugin?: AndroidUpdaterPlugin | null;
  onProgress?: (progress: DownloadProgressSnapshot) => void;
  onPhaseChange?: (phase: 'checking' | 'downloading' | 'verifying' | 'installing') => void;
}): Promise<AndroidUpdateOutcome> {
  const plugin = input.plugin ?? getCapacitorAndroidUpdaterPlugin();
  const ev = input.evaluation;

  if (!plugin) {
    return {
      ok: false,
      code: 'plugin-unavailable',
      message:
        'Native Android updater plugin (MikiAndroidUpdater) is not compiled into this build. Follow android-plugin/README.md after `npx cap add android`.',
    };
  }

  const safeUrl = validateHttpsUrl(ev.downloadUrl);
  if (!safeUrl) {
    return {
      ok: false,
      code: 'invalid-manifest',
      message: 'APK download URL must use HTTPS.',
    };
  }
  if (!ev.expectedSha256 || !isValidSha256Hex(ev.expectedSha256)) {
    return {
      ok: false,
      code: 'invalid-manifest',
      message: 'Release manifest is missing a valid SHA-256 checksum for this APK.',
    };
  }
  const expectedPkg = ev.packageId || MIKI_APP_ID;
  if (expectedPkg !== MIKI_APP_ID) {
    return {
      ok: false,
      code: 'package-mismatch',
      message: `Package ID mismatch: expected ${MIKI_APP_ID}, received ${expectedPkg}.`,
    };
  }

  input.onPhaseChange?.('checking');

  // 1. Check installed app identity & signing cert compatibility
  const installed = await plugin.getAppInfo();
  if (installed.packageId !== MIKI_APP_ID) {
    return {
      ok: false,
      code: 'package-mismatch',
      message: `Installed package (${installed.packageId}) does not match ${MIKI_APP_ID}.`,
    };
  }
  const expectedCert =
    ev.signingCertSha256 && isValidSha256Hex(ev.signingCertSha256)
      ? normalizeSha256Hex(ev.signingCertSha256)
      : installed.signingCertSha256 && isValidSha256Hex(installed.signingCertSha256)
        ? normalizeSha256Hex(installed.signingCertSha256)
        : undefined;

  // 2. Check free storage before downloading (minimum 50 MB or 1.25x APK size)
  const requiredBytes = ev.sizeBytes
    ? Math.ceil(ev.sizeBytes * 1.25)
    : 50 * 1024 * 1024;
  try {
    const storage = await plugin.getAvailableStorageBytes();
    if (storage.bytes < requiredBytes) {
      return {
        ok: false,
        code: 'insufficient-storage',
        message: `Insufficient storage: need at least ${Math.ceil(requiredBytes / (1024 * 1024))} MB free to download and verify the APK.`,
      };
    }
  } catch {
    // Continue if StatFs probe is unavailable on an OEM ROM
  }

  // 3. Respect Android "Install unknown apps" permission
  const perm = await plugin.canRequestPackageInstalls();
  if (!perm.allowed) {
    return {
      ok: false,
      code: 'permission-required',
      message:
        'Permission required: allow MIKI AI to install app updates in Android Settings, then retry.',
    };
  }

  // 4. Download & verify APK integrity via native plugin
  let listenerHandle: { remove: () => Promise<void> } | null = null;
  if (plugin.addListener && input.onProgress) {
    try {
      listenerHandle = await plugin.addListener('downloadProgress', input.onProgress);
    } catch {
      listenerHandle = null;
    }
  }

  try {
    input.onPhaseChange?.('downloading');
    const safeFileName = `miki-ai-${ev.targetVersion.replace(/[^0-9A-Za-z._-]/g, '')}-${ev.targetVersionCode ?? 'update'}.apk`;
    const dl = await plugin.downloadAndVerifyApk({
      url: safeUrl,
      expectedSha256: normalizeSha256Hex(ev.expectedSha256),
      expectedPackageId: MIKI_APP_ID,
      expectedSigningCertSha256: expectedCert,
      fileName: safeFileName,
    });

    if (dl.cancelled) {
      return { ok: false, code: 'cancelled', message: 'APK download cancelled by user.' };
    }
    if (!dl.ok || !dl.filePath) {
      const errText = dl.error || 'Failed to download APK.';
      if (/checksum|sha-?256/i.test(errText)) {
        return { ok: false, code: 'checksum-mismatch', message: errText };
      }
      if (/sign|cert/i.test(errText)) {
        return { ok: false, code: 'signature-mismatch', message: errText };
      }
      if (/package/i.test(errText)) {
        return { ok: false, code: 'package-mismatch', message: errText };
      }
      return { ok: false, code: 'failed', message: errText };
    }

    input.onPhaseChange?.('verifying');

    // Double-check returned metadata in JS layer too
    if (dl.packageId && dl.packageId !== MIKI_APP_ID) {
      return {
        ok: false,
        code: 'package-mismatch',
        message: `Downloaded APK package (${dl.packageId}) does not match ${MIKI_APP_ID}.`,
      };
    }
    if (
      dl.sha256 &&
      normalizeSha256Hex(dl.sha256) !== normalizeSha256Hex(ev.expectedSha256)
    ) {
      return {
        ok: false,
        code: 'checksum-mismatch',
        message: 'SHA-256 verification failed after download.',
      };
    }
    if (
      expectedCert &&
      dl.signingCertSha256 &&
      normalizeSha256Hex(dl.signingCertSha256) !== expectedCert
    ) {
      return {
        ok: false,
        code: 'signature-mismatch',
        message:
          'APK signing certificate does not match the installed app. Installation blocked to preserve data and security.',
      };
    }

    // 5. Launch official Android package installer (user confirmation required)
    input.onPhaseChange?.('installing');
    const installRes = await plugin.installApk({ filePath: dl.filePath });
    if (installRes.cancelled) {
      return {
        ok: false,
        code: 'cancelled',
        filePath: dl.filePath,
        message: 'Installation was cancelled before completion.',
      };
    }
    if (!installRes.ok) {
      return {
        ok: false,
        code: 'failed',
        filePath: dl.filePath,
        message: installRes.error || 'Android package installer failed to open.',
      };
    }

    return {
      ok: true,
      code: 'installed-prompt-opened',
      filePath: dl.filePath,
      message:
        'Verified APK ready. Confirm the update inside Android’s official installer prompt.',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unexpected Android update error.';
    if (/cancel/i.test(msg)) {
      return { ok: false, code: 'cancelled', message: 'Android update cancelled.' };
    }
    return { ok: false, code: 'failed', message: msg };
  } finally {
    if (listenerHandle) {
      await listenerHandle.remove().catch(() => undefined);
    }
  }
}
