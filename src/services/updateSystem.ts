/**
 * MIKI AI — Shared Universal Update System Core
 * ---------------------------------------------
 * Pure, decoupled, Node-testable module handling:
 *  - Semantic version comparison (stable & pre-release/beta)
 *  - Android versionCode comparison & rollback support
 *  - Strict HTTPS URL & SHA-256 checksum validation
 *  - Real streaming downloads with progress, cancellation & integrity verification
 *  - Channel, startup & periodic check preferences
 */

import type { MikiPlatform } from '../utils/platform';

export type UpdateChannel = 'stable' | 'beta';

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'verifying'
  | 'ready-to-install'
  | 'installing'
  | 'error'
  | 'cancelled'
  | 'unsupported';

export interface WindowsReleaseAsset {
  version: string;
  url: string;
  sha256: string;
  sizeBytes?: number;
  publisher?: string;
}

export interface AndroidReleaseAsset {
  version: string;
  versionCode: number;
  url: string;
  sha256: string;
  sizeBytes?: number;
  packageId: string;
  signingCertSha256?: string;
  minAndroidSdk?: number;
}

export interface WebReleaseAsset {
  version: string;
  url: string;
  releaseNotes?: string;
}

export interface ReleaseManifest {
  schemaVersion: 1;
  appId: string;
  appVersion: string;
  minimumSupportedVersion: string;
  latestStableVersion: string;
  latestBetaVersion: string | null;
  mandatory: boolean;
  releaseNotes: string;
  publishedAt: string;
  channel: UpdateChannel;
  platforms: {
    windows?: WindowsReleaseAsset;
    android?: AndroidReleaseAsset;
    web?: WebReleaseAsset;
  };
}

export interface UpdatePreferences {
  channel: UpdateChannel;
  autoCheckOnStartup: boolean;
  checkIntervalHours: 0 | 1 | 6 | 12 | 24;
  dismissedVersion: string | null;
}

export interface DownloadProgressSnapshot {
  percent: number;
  transferredBytes: number;
  totalBytes: number;
  bytesPerSecond: number;
}

export interface UpdateEvaluation {
  hasUpdate: boolean;
  isMandatory: boolean;
  isRollback: boolean;
  integrityOk: boolean;
  integrityError?: string;
  platform: MikiPlatform;
  channel: UpdateChannel;
  currentVersion: string;
  currentVersionCode?: number;
  targetVersion: string;
  targetVersionCode?: number;
  minimumSupportedVersion: string;
  downloadUrl: string | null;
  expectedSha256: string | null;
  sizeBytes?: number;
  packageId?: string;
  signingCertSha256?: string;
  publisher?: string;
  releaseNotes: string;
  publishedAt: string;
  reason: string;
}

export const MIKI_APP_ID = 'com.mavxon.miki';
export const DEFAULT_APP_VERSION = '1.0.0';
export const DEFAULT_APP_VERSION_CODE = 100;
export const UPDATE_PREFS_STORAGE_KEY = 'miki.update.prefs.v1';

export const DEFAULT_UPDATE_PREFERENCES: UpdatePreferences = {
  channel: 'stable',
  autoCheckOnStartup: true,
  checkIntervalHours: 6,
  dismissedVersion: null,
};

declare const __MIKI_APP_VERSION__: string | undefined;
declare const __MIKI_APP_VERSION_CODE__: number | undefined;

export function getInstalledAppVersion(): string {
  try {
    if (typeof __MIKI_APP_VERSION__ === 'string' && parseSemver(__MIKI_APP_VERSION__)) {
      return __MIKI_APP_VERSION__;
    }
  } catch {
    // Fallback when running under raw Node test runner
  }
  return DEFAULT_APP_VERSION;
}

export function getInstalledAppVersionCode(): number {
  try {
    if (typeof __MIKI_APP_VERSION_CODE__ === 'number' && Number.isInteger(__MIKI_APP_VERSION_CODE__)) {
      return __MIKI_APP_VERSION_CODE__;
    }
  } catch {
    // Fallback when running under raw Node test runner
  }
  return DEFAULT_APP_VERSION_CODE;
}

interface ParsedSemver {
  major: number;
  minor: number;
  patch: number;
  prerelease: string[];
}

const SEMVER_RE =
  /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

export function parseSemver(input: string): ParsedSemver | null {
  if (typeof input !== 'string') return null;
  const match = input.trim().match(SEMVER_RE);
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.') : [],
  };
}

export function isValidSemver(input: string): boolean {
  return parseSemver(input) !== null;
}

/**
 * Compares two semantic versions: returns -1 if a < b, 0 if equal, 1 if a > b.
 */
export function compareSemver(a: string, b: string): -1 | 0 | 1 {
  const pa = parseSemver(a);
  const pb = parseSemver(b);
  if (!pa || !pb) {
    throw new Error(`Invalid semantic version comparison: "${a}" vs "${b}"`);
  }
  for (const key of ['major', 'minor', 'patch'] as const) {
    if (pa[key] < pb[key]) return -1;
    if (pa[key] > pb[key]) return 1;
  }

  const aPre = pa.prerelease;
  const bPre = pb.prerelease;
  if (aPre.length === 0 && bPre.length === 0) return 0;
  if (aPre.length === 0) return 1;
  if (bPre.length === 0) return -1;

  const len = Math.max(aPre.length, bPre.length);
  for (let i = 0; i < len; i++) {
    const ai = aPre[i];
    const bi = bPre[i];
    if (ai === undefined) return -1;
    if (bi === undefined) return 1;
    if (ai === bi) continue;

    const aNum = /^\d+$/.test(ai);
    const bNum = /^\d+$/.test(bi);
    if (aNum && bNum) {
      const diff = Number(ai) - Number(bi);
      return diff < 0 ? -1 : 1;
    }
    if (aNum) return -1;
    if (bNum) return 1;
    return ai < bi ? -1 : 1;
  }
  return 0;
}

function isPrivateOrLoopbackHost(hostname: string): boolean {
  const host = hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '[::1]' ||
    host === '0.0.0.0' ||
    host.endsWith('.local')
  ) {
    return true;
  }
  const ipv4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (ipv4) {
    const a = Number(ipv4[1]);
    const b = Number(ipv4[2]);
    if (a === 10 || a === 127 || (a === 169 && b === 254)) return true;
    if (a === 192 && b === 168) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
  }
  return false;
}

export function validateHttpsUrl(
  rawUrl: string | null | undefined,
  options?: { allowLocalhost?: boolean }
): string | null {
  if (typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
    if (!options?.allowLocalhost && isPrivateOrLoopbackHost(parsed.hostname)) {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isValidSha256Hex(value: string | null | undefined): boolean {
  if (typeof value !== 'string') return false;
  return /^[a-f0-9]{64}$/i.test(value.trim());
}

export function normalizeSha256Hex(value: string): string {
  return value.trim().toLowerCase();
}

function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, '0');
  }
  return out;
}

function constantTimeHexEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export async function computeSha256Hex(input: Uint8Array | ArrayBuffer): Promise<string> {
  const cryptoObj = globalThis.crypto;
  if (!cryptoObj?.subtle) {
    throw new Error('Web Crypto SHA-256 is unavailable in this runtime.');
  }
  const src = input instanceof Uint8Array ? input : new Uint8Array(input);
  const ab = new ArrayBuffer(src.byteLength);
  new Uint8Array(ab).set(src);
  const digest = await cryptoObj.subtle.digest('SHA-256', ab);
  return bytesToHex(new Uint8Array(digest));
}

export async function verifyChecksum(
  bytes: Uint8Array | ArrayBuffer,
  expectedSha256: string
): Promise<{ ok: boolean; actual: string; expected: string }> {
  if (!isValidSha256Hex(expectedSha256)) {
    return { ok: false, actual: '', expected: expectedSha256 };
  }
  const expected = normalizeSha256Hex(expectedSha256);
  const actual = await computeSha256Hex(bytes);
  return {
    ok: constantTimeHexEqual(actual, expected),
    actual,
    expected,
  };
}

export function parseReleaseManifest(raw: unknown): {
  manifest: ReleaseManifest | null;
  error?: string;
} {
  if (!raw || typeof raw !== 'object') {
    return { manifest: null, error: 'Release manifest must be a JSON object.' };
  }
  const rec = raw as Record<string, unknown>;
  const appId = typeof rec.appId === 'string' && rec.appId.trim() ? rec.appId.trim() : MIKI_APP_ID;
  const latestStableVersion = typeof rec.latestStableVersion === 'string' ? rec.latestStableVersion.trim() : '';
  const appVersion =
    typeof rec.appVersion === 'string' && rec.appVersion.trim()
      ? rec.appVersion.trim()
      : latestStableVersion;
  const minimumSupportedVersion =
    typeof rec.minimumSupportedVersion === 'string' && rec.minimumSupportedVersion.trim()
      ? rec.minimumSupportedVersion.trim()
      : '0.0.0';
  const latestBetaVersion =
    typeof rec.latestBetaVersion === 'string' && rec.latestBetaVersion.trim()
      ? rec.latestBetaVersion.trim()
      : null;

  if (!isValidSemver(latestStableVersion || appVersion)) {
    return { manifest: null, error: 'Manifest is missing a valid latestStableVersion.' };
  }
  if (!isValidSemver(minimumSupportedVersion)) {
    return { manifest: null, error: 'Manifest minimumSupportedVersion is not valid SemVer.' };
  }
  if (latestBetaVersion && !isValidSemver(latestBetaVersion)) {
    return { manifest: null, error: 'Manifest latestBetaVersion is not valid SemVer.' };
  }

  const rawPlatforms =
    rec.platforms && typeof rec.platforms === 'object'
      ? (rec.platforms as Record<string, unknown>)
      : {};
  const platforms: ReleaseManifest['platforms'] = {};

  if (rawPlatforms.windows && typeof rawPlatforms.windows === 'object') {
    const w = rawPlatforms.windows as Record<string, unknown>;
    const url = validateHttpsUrl(typeof w.url === 'string' ? w.url : null);
    const sha256 = typeof w.sha256 === 'string' ? w.sha256.trim().toLowerCase() : '';
    const version = typeof w.version === 'string' ? w.version.trim() : appVersion;
    if (isValidSemver(version) && url) {
      platforms.windows = {
        version,
        url,
        sha256,
        sizeBytes: typeof w.sizeBytes === 'number' && w.sizeBytes > 0 ? Math.floor(w.sizeBytes) : undefined,
        publisher: typeof w.publisher === 'string' ? w.publisher.trim().slice(0, 120) : undefined,
      };
    }
  }

  if (rawPlatforms.android && typeof rawPlatforms.android === 'object') {
    const a = rawPlatforms.android as Record<string, unknown>;
    const url = validateHttpsUrl(typeof a.url === 'string' ? a.url : null);
    const sha256 = typeof a.sha256 === 'string' ? a.sha256.trim().toLowerCase() : '';
    const version = typeof a.version === 'string' ? a.version.trim() : appVersion;
    const versionCode = Number(a.versionCode);
    const packageId = typeof a.packageId === 'string' && a.packageId.trim() ? a.packageId.trim() : MIKI_APP_ID;
    if (isValidSemver(version) && Number.isInteger(versionCode) && versionCode > 0 && url) {
      platforms.android = {
        version,
        versionCode,
        url,
        sha256,
        sizeBytes: typeof a.sizeBytes === 'number' && a.sizeBytes > 0 ? Math.floor(a.sizeBytes) : undefined,
        packageId,
        signingCertSha256:
          typeof a.signingCertSha256 === 'string' && isValidSha256Hex(a.signingCertSha256)
            ? normalizeSha256Hex(a.signingCertSha256)
            : undefined,
        minAndroidSdk:
          typeof a.minAndroidSdk === 'number' && a.minAndroidSdk >= 21
            ? Math.floor(a.minAndroidSdk)
            : undefined,
      };
    }
  }

  if (rawPlatforms.web && typeof rawPlatforms.web === 'object') {
    const wb = rawPlatforms.web as Record<string, unknown>;
    const url = validateHttpsUrl(typeof wb.url === 'string' ? wb.url : null);
    const version = typeof wb.version === 'string' ? wb.version.trim() : appVersion;
    if (isValidSemver(version) && url) {
      platforms.web = {
        version,
        url,
        releaseNotes: typeof wb.releaseNotes === 'string' ? wb.releaseNotes.slice(0, 4000) : undefined,
      };
    }
  }

  const channel: UpdateChannel = rec.channel === 'beta' ? 'beta' : 'stable';

  return {
    manifest: {
      schemaVersion: 1,
      appId,
      appVersion: appVersion || latestStableVersion,
      minimumSupportedVersion,
      latestStableVersion: latestStableVersion || appVersion,
      latestBetaVersion,
      mandatory: Boolean(rec.mandatory),
      releaseNotes: typeof rec.releaseNotes === 'string' ? rec.releaseNotes.slice(0, 8000) : '',
      publishedAt:
        typeof rec.publishedAt === 'string' && rec.publishedAt.trim()
          ? rec.publishedAt.trim()
          : new Date().toISOString(),
      channel,
      platforms,
    },
  };
}

export function evaluateUpdateStatus(input: {
  currentVersion: string;
  currentVersionCode?: number;
  platform: MikiPlatform;
  channel: UpdateChannel;
  manifest: ReleaseManifest;
}): UpdateEvaluation {
  const { currentVersion, currentVersionCode, platform, channel, manifest } = input;
  const safeCurrent = isValidSemver(currentVersion) ? currentVersion : DEFAULT_APP_VERSION;

  const belowMinimum = compareSemver(safeCurrent, manifest.minimumSupportedVersion) < 0;
  const isMandatory = manifest.mandatory || belowMinimum;

  let targetVersion = manifest.latestStableVersion;
  if (channel === 'beta' && manifest.latestBetaVersion) {
    targetVersion =
      compareSemver(manifest.latestBetaVersion, manifest.latestStableVersion) >= 0
        ? manifest.latestBetaVersion
        : manifest.latestStableVersion;
  }

  if (platform === 'desktop-electron') {
    const win = manifest.platforms.windows;
    const candidateVersion = win?.version && isValidSemver(win.version) ? win.version : targetVersion;
    const hasUpdate = compareSemver(candidateVersion, safeCurrent) > 0;
    const validUrl = validateHttpsUrl(win?.url);
    const validHash = isValidSha256Hex(win?.sha256);
    const integrityOk = !hasUpdate || (Boolean(validUrl) && validHash);
    return {
      hasUpdate,
      isMandatory: hasUpdate && isMandatory,
      isRollback: false,
      integrityOk,
      integrityError: !integrityOk
        ? !validUrl
          ? 'Windows installer URL must use HTTPS.'
          : 'Missing or invalid SHA-256 checksum for Windows release.'
        : undefined,
      platform,
      channel,
      currentVersion: safeCurrent,
      targetVersion: candidateVersion,
      minimumSupportedVersion: manifest.minimumSupportedVersion,
      downloadUrl: validUrl,
      expectedSha256: validHash && win?.sha256 ? normalizeSha256Hex(win.sha256) : null,
      sizeBytes: win?.sizeBytes,
      publisher: win?.publisher,
      releaseNotes: manifest.releaseNotes,
      publishedAt: manifest.publishedAt,
      reason: hasUpdate
        ? belowMinimum
          ? `Current version ${safeCurrent} is below minimum supported ${manifest.minimumSupportedVersion}.`
          : `New ${channel} desktop release ${candidateVersion} is available.`
        : `You are running the latest ${channel} desktop version (${safeCurrent}).`,
    };
  }

  if (platform === 'mobile-capacitor') {
    const android = manifest.platforms.android;
    const installedCode =
      typeof currentVersionCode === 'number' && Number.isInteger(currentVersionCode)
        ? currentVersionCode
        : DEFAULT_APP_VERSION_CODE;
    const candidateVersion =
      android?.version && isValidSemver(android.version) ? android.version : targetVersion;
    const candidateCode = android?.versionCode ?? 0;
    const hasNewerCode = candidateCode > installedCode;
    const hasNewerSemver = compareSemver(candidateVersion, safeCurrent) > 0;
    // Android permits installing a rollback APK when published with a strictly higher versionCode.
    const isRollback = hasNewerCode && compareSemver(candidateVersion, safeCurrent) < 0;
    const hasUpdate = hasNewerCode || (!android?.versionCode && hasNewerSemver);

    const validUrl = validateHttpsUrl(android?.url);
    const validHash = isValidSha256Hex(android?.sha256);
    const validPackage = !android?.packageId || android.packageId === manifest.appId;
    const integrityOk = !hasUpdate || (Boolean(validUrl) && validHash && validPackage);

    return {
      hasUpdate,
      isMandatory: hasUpdate && isMandatory,
      isRollback,
      integrityOk,
      integrityError: !integrityOk
        ? !validPackage
          ? `APK package ID mismatch (${android?.packageId} !== ${manifest.appId}).`
          : !validUrl
            ? 'APK download URL must use HTTPS.'
            : 'Missing or invalid SHA-256 checksum for Android APK.'
        : undefined,
      platform,
      channel,
      currentVersion: safeCurrent,
      currentVersionCode: installedCode,
      targetVersion: candidateVersion,
      targetVersionCode: candidateCode || undefined,
      minimumSupportedVersion: manifest.minimumSupportedVersion,
      downloadUrl: validUrl,
      expectedSha256: validHash && android?.sha256 ? normalizeSha256Hex(android.sha256) : null,
      sizeBytes: android?.sizeBytes,
      packageId: android?.packageId ?? manifest.appId,
      signingCertSha256: android?.signingCertSha256,
      releaseNotes: manifest.releaseNotes,
      publishedAt: manifest.publishedAt,
      reason: hasUpdate
        ? isRollback
          ? `Rollback release ${candidateVersion} (build ${candidateCode}) published.`
          : belowMinimum
            ? `Current version ${safeCurrent} is below minimum supported ${manifest.minimumSupportedVersion}.`
            : `New Android release ${candidateVersion} (build ${candidateCode}) is available.`
        : `You are running the latest Android release (${safeCurrent} · build ${installedCode}).`,
    };
  }

  // Web browser
  const web = manifest.platforms.web;
  const candidateVersion = web?.version && isValidSemver(web.version) ? web.version : targetVersion;
  const hasUpdate = compareSemver(candidateVersion, safeCurrent) > 0;
  return {
    hasUpdate,
    isMandatory: hasUpdate && isMandatory,
    isRollback: false,
    integrityOk: true,
    platform,
    channel,
    currentVersion: safeCurrent,
    targetVersion: candidateVersion,
    minimumSupportedVersion: manifest.minimumSupportedVersion,
    downloadUrl: validateHttpsUrl(web?.url),
    expectedSha256: null,
    releaseNotes: web?.releaseNotes || manifest.releaseNotes,
    publishedAt: manifest.publishedAt,
    reason: hasUpdate
      ? `New web release ${candidateVersion} is live. Reload to apply.`
      : `You are running the latest web version (${safeCurrent}).`,
  };
}

export async function fetchUpdateManifest(input: {
  url: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  allowLocalhost?: boolean;
}): Promise<{ ok: boolean; manifest?: ReleaseManifest; error?: string }> {
  const safeUrl = validateHttpsUrl(input.url, { allowLocalhost: input.allowLocalhost });
  if (!safeUrl) {
    return { ok: false, error: 'Update manifest URL must use HTTPS.' };
  }
  const fetchFn = input.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    return { ok: false, error: 'HTTP fetch is unavailable.' };
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), input.timeoutMs ?? 12000);
  try {
    const res = await fetchFn(safeUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      return { ok: false, error: `Manifest request failed (HTTP ${res.status}).` };
    }
    const json = await res.json();
    const parsed = parseReleaseManifest(json);
    if (!parsed.manifest) {
      return { ok: false, error: parsed.error || 'Malformed release manifest.' };
    }
    return { ok: true, manifest: parsed.manifest };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      return { ok: false, error: 'Manifest request timed out.' };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to reach update manifest.',
    };
  } finally {
    clearTimeout(timeout);
  }
}

export async function downloadArtifactWithProgress(input: {
  url: string;
  expectedSha256: string;
  expectedSizeBytes?: number;
  onProgress?: (progress: DownloadProgressSnapshot) => void;
  signal?: AbortSignal;
  fetchImpl?: typeof fetch;
  allowLocalhost?: boolean;
}): Promise<{
  ok: boolean;
  cancelled?: boolean;
  bytes?: Uint8Array;
  sha256?: string;
  error?: string;
}> {
  const safeUrl = validateHttpsUrl(input.url, { allowLocalhost: input.allowLocalhost });
  if (!safeUrl) {
    return { ok: false, error: 'Artifact download URL must use HTTPS.' };
  }
  if (!isValidSha256Hex(input.expectedSha256)) {
    return { ok: false, error: 'Refusing download: missing or invalid SHA-256 checksum.' };
  }

  const fetchFn = input.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    return { ok: false, error: 'HTTP fetch is unavailable.' };
  }

  try {
    const res = await fetchFn(safeUrl, {
      method: 'GET',
      cache: 'no-store',
      signal: input.signal,
    });
    if (!res.ok) {
      return { ok: false, error: `Download failed (HTTP ${res.status}).` };
    }

    const headerLen = Number(res.headers.get('content-length') || '0');
    const totalBytes =
      Number.isFinite(headerLen) && headerLen > 0
        ? headerLen
        : input.expectedSizeBytes && input.expectedSizeBytes > 0
          ? input.expectedSizeBytes
          : 0;

    let combined: Uint8Array;
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let transferredBytes = 0;
      const startedAt = Date.now();

      while (true) {
        if (input.signal?.aborted) {
          await reader.cancel().catch(() => undefined);
          return { ok: false, cancelled: true, error: 'Download cancelled by user.' };
        }
        const { done, value } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          chunks.push(value);
          transferredBytes += value.byteLength;
          const elapsedSec = Math.max(0.05, (Date.now() - startedAt) / 1000);
          const percent =
            totalBytes > 0 ? Math.min(99, Math.round((transferredBytes / totalBytes) * 100)) : 0;
          input.onProgress?.({
            percent,
            transferredBytes,
            totalBytes: totalBytes || transferredBytes,
            bytesPerSecond: Math.round(transferredBytes / elapsedSec),
          });
        }
      }

      combined = new Uint8Array(transferredBytes);
      let offset = 0;
      for (const chunk of chunks) {
        combined.set(chunk, offset);
        offset += chunk.byteLength;
      }
    } else {
      const buf = new Uint8Array(await res.arrayBuffer());
      combined = buf;
      input.onProgress?.({
        percent: 99,
        transferredBytes: buf.byteLength,
        totalBytes: totalBytes || buf.byteLength,
        bytesPerSecond: buf.byteLength,
      });
    }

    if (input.expectedSizeBytes && combined.byteLength !== input.expectedSizeBytes) {
      return {
        ok: false,
        error: `Corrupted download: expected ${input.expectedSizeBytes} bytes, received ${combined.byteLength} bytes.`,
      };
    }

    const verification = await verifyChecksum(combined, input.expectedSha256);
    if (!verification.ok) {
      return {
        ok: false,
        sha256: verification.actual,
        error: `SHA-256 verification failed. Expected ${verification.expected.slice(0, 12)}..., got ${verification.actual.slice(0, 12)}...`,
      };
    }

    input.onProgress?.({
      percent: 100,
      transferredBytes: combined.byteLength,
      totalBytes: combined.byteLength,
      bytesPerSecond: 0,
    });

    return { ok: true, bytes: combined, sha256: verification.actual };
  } catch (err) {
    if (input.signal?.aborted || (err instanceof Error && err.name === 'AbortError')) {
      return { ok: false, cancelled: true, error: 'Download cancelled by user.' };
    }
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Download interrupted.',
    };
  }
}

export function loadUpdatePreferences(): UpdatePreferences {
  if (typeof localStorage === 'undefined') return { ...DEFAULT_UPDATE_PREFERENCES };
  try {
    const raw = localStorage.getItem(UPDATE_PREFS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_UPDATE_PREFERENCES };
    const parsed = JSON.parse(raw) as Partial<UpdatePreferences>;
    const interval = parsed.checkIntervalHours;
    return {
      channel: parsed.channel === 'beta' ? 'beta' : 'stable',
      autoCheckOnStartup:
        typeof parsed.autoCheckOnStartup === 'boolean' ? parsed.autoCheckOnStartup : true,
      checkIntervalHours:
        interval === 0 || interval === 1 || interval === 6 || interval === 12 || interval === 24
          ? interval
          : 6,
      dismissedVersion:
        typeof parsed.dismissedVersion === 'string' ? parsed.dismissedVersion : null,
    };
  } catch {
    return { ...DEFAULT_UPDATE_PREFERENCES };
  }
}

export function saveUpdatePreferences(prefs: UpdatePreferences): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(UPDATE_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function buildReleaseManifestJson(manifest: ReleaseManifest): string {
  return JSON.stringify(manifest, null, 2);
}
