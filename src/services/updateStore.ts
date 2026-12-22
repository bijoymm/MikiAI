/**
 * MIKI AI — Supabase Release Manifest & Admin Store
 * -------------------------------------------------
 * Fetches centralized active releases from Supabase (`app_releases`),
 * falls back to an optional HTTPS manifest URL (`VITE_MIKI_UPDATE_MANIFEST_URL`),
 * and exposes admin-only publishing helpers protected by Supabase RLS.
 */

import { supabase } from '../lib/supabaseClient';
import {
  compareSemver,
  fetchUpdateManifest,
  isValidSemver,
  isValidSha256Hex,
  MIKI_APP_ID,
  normalizeSha256Hex,
  validateHttpsUrl,
  type ReleaseManifest,
  type UpdateChannel,
} from './updateSystem';

export type ReleasePlatform = 'web' | 'windows' | 'android';

export interface AppReleaseRecord {
  id: string;
  appId: string;
  platform: ReleasePlatform;
  channel: UpdateChannel;
  version: string;
  versionCode: number | null;
  minimumSupportedVersion: string;
  mandatory: boolean;
  releaseNotes: string;
  downloadUrl: string;
  sha256: string | null;
  sizeBytes: number | null;
  packageId: string | null;
  signingCertSha256: string | null;
  publisher: string | null;
  minAndroidSdk: number | null;
  isActive: boolean;
  publishedAt: string;
}

export interface PublishReleaseInput {
  platform: ReleasePlatform;
  channel: UpdateChannel;
  version: string;
  versionCode?: number | null;
  minimumSupportedVersion: string;
  mandatory: boolean;
  releaseNotes: string;
  downloadUrl: string;
  sha256?: string | null;
  sizeBytes?: number | null;
  signingCertSha256?: string | null;
  publisher?: string | null;
  minAndroidSdk?: number | null;
}

function mapRow(row: Record<string, unknown>): AppReleaseRecord {
  return {
    id: String(row.id ?? ''),
    appId: String(row.app_id ?? MIKI_APP_ID),
    platform: (row.platform === 'windows' || row.platform === 'android' ? row.platform : 'web') as ReleasePlatform,
    channel: row.channel === 'beta' ? 'beta' : 'stable',
    version: String(row.version ?? '1.0.0'),
    versionCode: typeof row.version_code === 'number' ? row.version_code : null,
    minimumSupportedVersion: String(row.minimum_supported_version ?? '1.0.0'),
    mandatory: Boolean(row.mandatory),
    releaseNotes: String(row.release_notes ?? ''),
    downloadUrl: String(row.download_url ?? ''),
    sha256: typeof row.sha256 === 'string' ? row.sha256 : null,
    sizeBytes: typeof row.size_bytes === 'number' ? row.size_bytes : null,
    packageId: typeof row.package_id === 'string' ? row.package_id : MIKI_APP_ID,
    signingCertSha256: typeof row.signing_cert_sha256 === 'string' ? row.signing_cert_sha256 : null,
    publisher: typeof row.publisher === 'string' ? row.publisher : null,
    minAndroidSdk: typeof row.min_android_sdk === 'number' ? row.min_android_sdk : null,
    isActive: row.is_active !== false,
    publishedAt: String(row.published_at ?? new Date().toISOString()),
  };
}

export function validatePublishReleaseInput(input: PublishReleaseInput): string | null {
  if (!isValidSemver(input.version)) {
    return 'Version must follow semantic versioning (e.g., 1.1.0 or 1.2.0-beta.1).';
  }
  if (!isValidSemver(input.minimumSupportedVersion)) {
    return 'Minimum supported version must follow semantic versioning.';
  }
  if (!validateHttpsUrl(input.downloadUrl)) {
    return 'Download URL must be a valid public HTTPS URL.';
  }
  if (input.platform === 'android') {
    if (!input.versionCode || !Number.isInteger(input.versionCode) || input.versionCode <= 0) {
      return 'Android releases require a positive integer versionCode.';
    }
  }
  if (input.platform === 'windows' || input.platform === 'android') {
    if (!input.sha256 || !isValidSha256Hex(input.sha256)) {
      return 'Windows and Android releases require a 64-character SHA-256 hex checksum.';
    }
  }
  if (input.signingCertSha256 && !isValidSha256Hex(input.signingCertSha256)) {
    return 'Signing certificate SHA-256 must be a valid 64-character hex string.';
  }
  return null;
}

/**
 * Pure helper that builds a unified ReleaseManifest from Supabase rows.
 * Selects the newest valid release per platform for the requested channel.
 */
export function assembleManifestFromRows(
  rows: AppReleaseRecord[],
  channel: UpdateChannel
): ReleaseManifest | null {
  const active = rows.filter((r) => r.isActive);
  if (active.length === 0) return null;

  const pickBest = (platform: ReleasePlatform, targetChannel: UpdateChannel): AppReleaseRecord | null => {
    const candidates = active.filter((r) => r.platform === platform && r.channel === targetChannel);
    if (candidates.length === 0) return null;
    candidates.sort((a, b) => {
      if (platform === 'android') {
        const diff = (b.versionCode ?? 0) - (a.versionCode ?? 0);
        if (diff !== 0) return diff;
      }
      if (isValidSemver(a.version) && isValidSemver(b.version)) {
        const s = compareSemver(b.version, a.version);
        if (s !== 0) return s;
      }
      return b.publishedAt.localeCompare(a.publishedAt);
    });
    return candidates[0];
  };

  const pickForChannel = (platform: ReleasePlatform): AppReleaseRecord | null => {
    if (channel === 'beta') {
      const beta = pickBest(platform, 'beta');
      const stable = pickBest(platform, 'stable');
      if (beta && stable) {
        if (platform === 'android') {
          return (beta.versionCode ?? 0) >= (stable.versionCode ?? 0) ? beta : stable;
        }
        return compareSemver(beta.version, stable.version) >= 0 ? beta : stable;
      }
      return beta ?? stable;
    }
    return pickBest(platform, 'stable');
  };

  const win = pickForChannel('windows');
  const android = pickForChannel('android');
  const web = pickForChannel('web');

  const stableTop = [
    pickBest('windows', 'stable')?.version,
    pickBest('android', 'stable')?.version,
    pickBest('web', 'stable')?.version,
  ]
    .filter((v): v is string => Boolean(v && isValidSemver(v)))
    .sort((a, b) => compareSemver(b, a))[0];

  const betaTop = [
    pickBest('windows', 'beta')?.version,
    pickBest('android', 'beta')?.version,
    pickBest('web', 'beta')?.version,
  ]
    .filter((v): v is string => Boolean(v && isValidSemver(v)))
    .sort((a, b) => compareSemver(b, a))[0] ?? null;

  const selected = [win, android, web].filter((r): r is AppReleaseRecord => Boolean(r));
  if (selected.length === 0) return null;

  const highestMinSupported = selected
    .map((r) => r.minimumSupportedVersion)
    .filter((v) => isValidSemver(v))
    .sort((a, b) => compareSemver(b, a))[0] ?? '1.0.0';

  const latestPublished = selected
    .map((r) => r.publishedAt)
    .sort((a, b) => b.localeCompare(a))[0];

  return {
    schemaVersion: 1,
    appId: MIKI_APP_ID,
    appVersion: stableTop ?? betaTop ?? selected[0].version,
    minimumSupportedVersion: highestMinSupported,
    latestStableVersion: stableTop ?? selected[0].version,
    latestBetaVersion: betaTop,
    mandatory: selected.some((r) => r.mandatory),
    releaseNotes: selected[0].releaseNotes,
    publishedAt: latestPublished,
    channel,
    platforms: {
      ...(win
        ? {
            windows: {
              version: win.version,
              url: win.downloadUrl,
              sha256: win.sha256 ?? '',
              sizeBytes: win.sizeBytes ?? undefined,
              publisher: win.publisher ?? undefined,
            },
          }
        : {}),
      ...(android
        ? {
            android: {
              version: android.version,
              versionCode: android.versionCode ?? 1,
              url: android.downloadUrl,
              sha256: android.sha256 ?? '',
              sizeBytes: android.sizeBytes ?? undefined,
              packageId: android.packageId ?? MIKI_APP_ID,
              signingCertSha256: android.signingCertSha256 ?? undefined,
              minAndroidSdk: android.minAndroidSdk ?? undefined,
            },
          }
        : {}),
      ...(web
        ? {
            web: {
              version: web.version,
              url: web.downloadUrl,
              releaseNotes: web.releaseNotes,
            },
          }
        : {}),
    },
  };
}

export function getConfiguredManifestUrl(): string | null {
  const env = typeof import.meta !== 'undefined' ? import.meta.env : undefined;
  const raw =
    typeof env?.VITE_MIKI_UPDATE_MANIFEST_URL === 'string'
      ? env.VITE_MIKI_UPDATE_MANIFEST_URL.trim()
      : '';
  return validateHttpsUrl(raw);
}

export async function fetchCentralManifest(channel: UpdateChannel): Promise<{
  ok: boolean;
  source: 'supabase' | 'manifest-url' | 'none';
  manifest?: ReleaseManifest;
  error?: string;
}> {
  // 1. Primary: Supabase centralized app_releases table
  if (supabase) {
    try {
      const { data, error } = await supabase
        .from('app_releases')
        .select('*')
        .eq('is_active', true)
        .order('published_at', { ascending: false })
        .limit(50);

      if (!error && Array.isArray(data) && data.length > 0) {
        const rows = data.map((r) => mapRow(r as Record<string, unknown>));
        const manifest = assembleManifestFromRows(rows, channel);
        if (manifest) {
          return { ok: true, source: 'supabase', manifest };
        }
      }
      if (!error && Array.isArray(data) && data.length === 0) {
        return {
          ok: false,
          source: 'supabase',
          error: 'No active releases published yet in Supabase app_releases.',
        };
      }
    } catch {
      // Fall through to HTTPS manifest URL if configured
    }
  }

  // 2. Optional HTTPS JSON manifest URL fallback
  const fallbackUrl = getConfiguredManifestUrl();
  if (fallbackUrl) {
    const res = await fetchUpdateManifest({ url: fallbackUrl });
    if (res.ok && res.manifest) {
      return { ok: true, source: 'manifest-url', manifest: res.manifest };
    }
    return { ok: false, source: 'manifest-url', error: res.error };
  }

  return {
    ok: false,
    source: 'none',
    error:
      'Update feed not configured yet. Run supabase/migrations/003_app_updates.sql and publish a release, or set VITE_MIKI_UPDATE_MANIFEST_URL.',
  };
}

export async function checkIsUpdateAdmin(): Promise<boolean> {
  if (!supabase) return false;
  try {
    const { data, error } = await supabase.rpc('is_update_admin');
    if (error) return false;
    return data === true;
  } catch {
    return false;
  }
}

export async function listAllReleasesForAdmin(): Promise<{
  ok: boolean;
  releases: AppReleaseRecord[];
  error?: string;
}> {
  if (!supabase) return { ok: false, releases: [], error: 'Supabase is not configured.' };
  const { data, error } = await supabase
    .from('app_releases')
    .select('*')
    .order('published_at', { ascending: false })
    .limit(100);
  if (error) {
    return { ok: false, releases: [], error: error.message };
  }
  return {
    ok: true,
    releases: (data ?? []).map((row) => mapRow(row as Record<string, unknown>)),
  };
}

export async function publishReleaseRecord(
  input: PublishReleaseInput
): Promise<{ ok: boolean; release?: AppReleaseRecord; error?: string }> {
  const validationError = validatePublishReleaseInput(input);
  if (validationError) return { ok: false, error: validationError };
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };

  const { data: userRes } = await supabase.auth.getUser();
  const userId = userRes?.user?.id ?? null;

  const { data, error } = await supabase
    .from('app_releases')
    .insert({
      app_id: MIKI_APP_ID,
      platform: input.platform,
      channel: input.channel,
      version: input.version.trim(),
      version_code: input.platform === 'android' ? input.versionCode : null,
      minimum_supported_version: input.minimumSupportedVersion.trim(),
      mandatory: input.mandatory,
      release_notes: input.releaseNotes.trim().slice(0, 8000),
      download_url: input.downloadUrl.trim(),
      sha256: input.sha256 ? normalizeSha256Hex(input.sha256) : null,
      size_bytes: input.sizeBytes && input.sizeBytes > 0 ? Math.floor(input.sizeBytes) : null,
      package_id: MIKI_APP_ID,
      signing_cert_sha256: input.signingCertSha256
        ? normalizeSha256Hex(input.signingCertSha256)
        : null,
      publisher: input.publisher?.trim() || null,
      min_android_sdk: input.minAndroidSdk ?? null,
      is_active: true,
      published_by: userId,
    })
    .select('*')
    .single();

  if (error || !data) {
    return { ok: false, error: error?.message || 'Unable to publish release (admin role required).' };
  }
  return { ok: true, release: mapRow(data as Record<string, unknown>) };
}

export async function updateReleaseFlags(
  id: string,
  patch: Partial<{
    mandatory: boolean;
    isActive: boolean;
    minimumSupportedVersion: string;
    releaseNotes: string;
  }>
): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  if (patch.minimumSupportedVersion && !isValidSemver(patch.minimumSupportedVersion)) {
    return { ok: false, error: 'Invalid minimum supported version.' };
  }
  const dbPatch: Record<string, unknown> = {};
  if (patch.mandatory !== undefined) dbPatch.mandatory = patch.mandatory;
  if (patch.isActive !== undefined) dbPatch.is_active = patch.isActive;
  if (patch.minimumSupportedVersion !== undefined) {
    dbPatch.minimum_supported_version = patch.minimumSupportedVersion.trim();
  }
  if (patch.releaseNotes !== undefined) {
    dbPatch.release_notes = patch.releaseNotes.trim().slice(0, 8000);
  }
  const { error } = await supabase.from('app_releases').update(dbPatch).eq('id', id);
  if (error) return { ok: false, error: error.message };
  return { ok: true };
}
