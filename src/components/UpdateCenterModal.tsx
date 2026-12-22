import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  ExternalLink,
  Lock,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { createPortal } from 'react-dom';
import type { MikiPlatform } from '../utils/platform';
import { getPlatformLabel } from '../utils/platform';
import {
  formatBytes,
  type DownloadProgressSnapshot,
  type UpdateChannel,
  type UpdateEvaluation,
  type UpdatePreferences,
  type UpdateStatus,
} from '../services/updateSystem';
import type {
  AppReleaseRecord,
  PublishReleaseInput,
  ReleasePlatform,
} from '../services/updateStore';

interface UpdateCenterModalProps {
  open: boolean;
  onClose: () => void;
  platform: MikiPlatform;
  status: UpdateStatus;
  currentVersion: string;
  currentVersionCode?: number;
  evaluation: UpdateEvaluation | null;
  progress: DownloadProgressSnapshot | null;
  errorMessage: string | null;
  statusMessage: string | null;
  lastCheckedAt: string | null;
  prefs: UpdatePreferences;
  onUpdatePrefs: (patch: Partial<UpdatePreferences>) => void;
  onCheckNow: () => void;
  onDownload: () => void;
  onCancelDownload: () => void;
  onInstallAndRestart: () => void;
  onOpenAndroidPermissionSettings?: () => void;
  needsAndroidPermission?: boolean;
  desktopReady?: boolean;
  desktopProvider?: string;
  isUpdateAdmin: boolean;
  adminReleases: AppReleaseRecord[];
  adminLoading: boolean;
  onRefreshAdminReleases: () => void;
  onPublishRelease: (input: PublishReleaseInput) => Promise<{ ok: boolean; error?: string }>;
  onToggleReleaseFlag: (
    id: string,
    patch: { mandatory?: boolean; isActive?: boolean; minimumSupportedVersion?: string }
  ) => Promise<void>;
  onExportManifestJson: () => void;
}

export function UpdateCenterModal({
  open,
  onClose,
  platform,
  status,
  currentVersion,
  currentVersionCode,
  evaluation,
  progress,
  errorMessage,
  statusMessage,
  lastCheckedAt,
  prefs,
  onUpdatePrefs,
  onCheckNow,
  onDownload,
  onCancelDownload,
  onInstallAndRestart,
  onOpenAndroidPermissionSettings,
  needsAndroidPermission = false,
  desktopReady = false,
  desktopProvider,
  isUpdateAdmin,
  adminReleases,
  adminLoading,
  onRefreshAdminReleases,
  onPublishRelease,
  onToggleReleaseFlag,
  onExportManifestJson,
}: UpdateCenterModalProps) {
  const [tab, setTab] = useState<'updates' | 'admin'>('updates');
  const [confirmInstall, setConfirmInstall] = useState(false);

  // Admin publish form state
  const [relPlatform, setRelPlatform] = useState<ReleasePlatform>('windows');
  const [relChannel, setRelChannel] = useState<UpdateChannel>('stable');
  const [relVersion, setRelVersion] = useState('1.1.0');
  const [relVersionCode, setRelVersionCode] = useState('110');
  const [relMinVersion, setRelMinVersion] = useState('1.0.0');
  const [relMandatory, setRelMandatory] = useState(false);
  const [relUrl, setRelUrl] = useState('');
  const [relSha256, setRelSha256] = useState('');
  const [relSizeBytes, setRelSizeBytes] = useState('');
  const [relCertSha256, setRelCertSha256] = useState('');
  const [relPublisher, setRelPublisher] = useState('');
  const [relNotes, setRelNotes] = useState('');
  const [publishBusy, setPublishBusy] = useState(false);
  const [publishFeedback, setPublishFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  if (!open || typeof document === 'undefined') return null;

  const isMandatory = Boolean(evaluation?.isMandatory);
  const canDismiss = !isMandatory;

  const statusBadgeClass =
    status === 'ready-to-install' || status === 'up-to-date'
      ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200'
      : status === 'available' || status === 'downloading' || status === 'verifying'
        ? 'border-sky-400/35 bg-sky-500/15 text-sky-200'
        : status === 'error'
          ? 'border-rose-400/35 bg-rose-500/15 text-rose-200'
          : 'border-slate-600/50 bg-slate-800/60 text-slate-300';

  const statusLabel =
    status === 'checking'
      ? 'Checking...'
      : status === 'up-to-date'
        ? 'Up to date'
        : status === 'available'
          ? isMandatory
            ? 'Mandatory update'
            : 'Update available'
          : status === 'downloading'
            ? `Downloading ${progress?.percent ?? 0}%`
            : status === 'verifying'
              ? 'Verifying checksum...'
              : status === 'ready-to-install'
                ? 'Ready to install'
                : status === 'installing'
                  ? 'Installing...'
                  : status === 'cancelled'
                    ? 'Cancelled'
                    : status === 'error'
                      ? 'Update error'
                      : status === 'unsupported'
                        ? 'Native bridge required'
                        : 'Idle';

  const handlePublishSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setPublishBusy(true);
    setPublishFeedback(null);
    const res = await onPublishRelease({
      platform: relPlatform,
      channel: relChannel,
      version: relVersion,
      versionCode: relPlatform === 'android' ? Number(relVersionCode) : null,
      minimumSupportedVersion: relMinVersion,
      mandatory: relMandatory,
      downloadUrl: relUrl,
      sha256: relSha256 || null,
      sizeBytes: relSizeBytes ? Number(relSizeBytes) : null,
      signingCertSha256: relPlatform === 'android' && relCertSha256 ? relCertSha256 : null,
      publisher: relPlatform === 'windows' && relPublisher ? relPublisher : null,
      releaseNotes: relNotes,
    });
    setPublishBusy(false);
    if (res.ok) {
      setPublishFeedback({ ok: true, text: `Published ${relPlatform} v${relVersion} (${relChannel}).` });
      setRelUrl('');
      setRelSha256('');
      setRelSizeBytes('');
      setRelNotes('');
      onRefreshAdminReleases();
    } else {
      setPublishFeedback({ ok: false, text: res.error || 'Failed to publish release.' });
    }
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="miki-update-center-title"
      onClick={(e) => {
        if (canDismiss && e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[125] flex items-center justify-center bg-[#020617]/82 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border border-sky-400/35 bg-[#081121] shadow-[0_24px_80px_rgba(0,0,0,0.9)] overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/18 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <RefreshCw
              className={`h-4.5 w-4.5 text-sky-300 ${status === 'checking' ? 'animate-spin' : ''}`}
            />
            <div>
              <h2 id="miki-update-center-title" className="text-sm font-semibold text-slate-100">
                Universal Update Center
              </h2>
              <p className="font-mono text-[10px] text-slate-400">
                {getPlatformLabel(platform)} · Installed v{currentVersion}
                {platform === 'mobile-capacitor' && currentVersionCode
                  ? ` (build ${currentVersionCode})`
                  : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <span
              className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${statusBadgeClass}`}
            >
              {statusLabel}
            </span>
            {canDismiss ? (
              <button
                type="button"
                onClick={onClose}
                aria-label="Close Update Center"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-sky-400/20 text-slate-400 hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        </div>

        {/* Tabs */}
        <div className="flex items-center justify-between border-b border-sky-400/12 px-5 py-2">
          <div className="inline-flex items-center gap-1 rounded-xl border border-sky-400/18 bg-[#060D1A] p-0.5">
            <button
              type="button"
              onClick={() => setTab('updates')}
              className={`rounded-lg px-3 py-1 font-mono text-[11px] transition-colors ${
                tab === 'updates'
                  ? 'bg-sky-400/20 text-sky-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              Client Updates
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('admin');
                if (isUpdateAdmin) onRefreshAdminReleases();
              }}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 font-mono text-[11px] transition-colors ${
                tab === 'admin'
                  ? 'bg-sky-400/20 text-sky-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              {isUpdateAdmin ? <ShieldCheck className="h-3 w-3 text-emerald-300" /> : <Lock className="h-3 w-3" />}
              Admin Control
            </button>
          </div>
          {lastCheckedAt ? (
            <span className="font-mono text-[10px] text-slate-400">
              Checked: {new Date(lastCheckedAt).toLocaleTimeString()}
            </span>
          ) : null}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {tab === 'updates' ? (
            <>
              {isMandatory ? (
                <div className="flex items-start gap-2 rounded-xl border border-amber-400/40 bg-amber-500/12 p-3 text-xs text-amber-100">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
                  <p>
                    A mandatory update is required to continue using this version safely
                    {evaluation?.minimumSupportedVersion
                      ? ` (minimum supported: v${evaluation.minimumSupportedVersion})`
                      : ''}
                    . This dialog cannot be dismissed until the update is installed.
                  </p>
                </div>
              ) : null}

              {/* Version Summary Card */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-xl border border-sky-400/15 bg-[#0A1324]/80 p-3">
                  <div className="font-mono text-[10px] uppercase text-slate-400">Current</div>
                  <div className="mt-1 font-mono text-base font-semibold text-slate-100">
                    v{currentVersion}
                  </div>
                  {platform === 'mobile-capacitor' && currentVersionCode ? (
                    <div className="font-mono text-[10px] text-slate-400">build {currentVersionCode}</div>
                  ) : null}
                </div>

                <div className="rounded-xl border border-sky-400/15 bg-[#0A1324]/80 p-3">
                  <div className="font-mono text-[10px] uppercase text-slate-400">Available</div>
                  <div className="mt-1 font-mono text-base font-semibold text-sky-200">
                    {evaluation?.hasUpdate ? `v${evaluation.targetVersion}` : '—'}
                  </div>
                  {evaluation?.isRollback ? (
                    <div className="inline-flex items-center gap-1 font-mono text-[10px] text-amber-300">
                      <RotateCcw className="h-3 w-3" /> Rollback build {evaluation.targetVersionCode}
                    </div>
                  ) : evaluation?.targetVersionCode ? (
                    <div className="font-mono text-[10px] text-slate-400">
                      build {evaluation.targetVersionCode}
                    </div>
                  ) : null}
                </div>

                <div className="rounded-xl border border-sky-400/15 bg-[#0A1324]/80 p-3">
                  <div className="font-mono text-[10px] uppercase text-slate-400">Channel</div>
                  <div className="mt-1.5 flex items-center gap-1.5">
                    {(['stable', 'beta'] as const).map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        onClick={() => onUpdatePrefs({ channel: ch })}
                        className={`rounded-lg px-2.5 py-1 font-mono text-[10.5px] uppercase transition-colors ${
                          prefs.channel === ch
                            ? 'bg-sky-400/20 text-sky-200 border border-sky-400/40'
                            : 'border border-slate-700 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {ch}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* Startup & Periodic Schedule */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-sky-400/12 bg-[#060D1A]/75 px-3.5 py-2.5 text-xs">
                <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefs.autoCheckOnStartup}
                    onChange={(e) => onUpdatePrefs({ autoCheckOnStartup: e.target.checked })}
                  />
                  <span>Check automatically on startup</span>
                </label>

                <div className="flex items-center gap-2 font-mono text-[11px] text-slate-300">
                  <span className="text-slate-400">Interval:</span>
                  <select
                    value={prefs.checkIntervalHours}
                    onChange={(e) =>
                      onUpdatePrefs({
                        checkIntervalHours: Number(e.target.value) as 0 | 1 | 6 | 12 | 24,
                      })
                    }
                    className="rounded-lg border border-sky-400/25 bg-[#0F1B2E] px-2 py-1 text-[11px] text-slate-100 focus:outline-none"
                  >
                    <option value={0}>Manual only</option>
                    <option value={1}>Every 1 hour</option>
                    <option value={6}>Every 6 hours</option>
                    <option value={12}>Every 12 hours</option>
                    <option value={24}>Every 24 hours</option>
                  </select>
                </div>
              </div>

              {/* Real Progress Bar */}
              {(status === 'downloading' || status === 'verifying' || status === 'ready-to-install') &&
              progress ? (
                <div className="rounded-xl border border-sky-400/25 bg-[#0A1324] p-3.5 space-y-2">
                  <div className="flex items-center justify-between font-mono text-[11px]">
                    <span className="text-sky-200">
                      {status === 'ready-to-install'
                        ? 'Download complete & verified'
                        : status === 'verifying'
                          ? 'Verifying SHA-256 & signature...'
                          : `Downloading update... ${progress.percent}%`}
                    </span>
                    <span className="tabular-nums text-slate-400">
                      {formatBytes(progress.transferredBytes)}
                      {progress.totalBytes > 0 ? ` / ${formatBytes(progress.totalBytes)}` : ''}
                      {progress.bytesPerSecond > 0 ? ` · ${formatBytes(progress.bytesPerSecond)}/s` : ''}
                    </span>
                  </div>
                  <div className="h-2 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all duration-150 ${
                        status === 'ready-to-install' ? 'bg-emerald-400' : 'bg-sky-400'
                      }`}
                      style={{ width: `${Math.min(100, Math.max(0, progress.percent))}%` }}
                    />
                  </div>
                </div>
              ) : null}

              {/* Status / Error Feedback */}
              {errorMessage ? (
                <div className="flex items-start gap-2 rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-xs text-rose-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <div className="space-y-1">
                    <p>{errorMessage}</p>
                    {needsAndroidPermission && onOpenAndroidPermissionSettings ? (
                      <button
                        type="button"
                        onClick={onOpenAndroidPermissionSettings}
                        className="inline-flex items-center gap-1 rounded-lg border border-amber-400/40 bg-amber-500/15 px-2.5 py-1 font-mono text-[10.5px] text-amber-200 hover:bg-amber-500/25"
                      >
                        <ExternalLink className="h-3 w-3" />
                        Open Install Permission Settings
                      </button>
                    ) : null}
                  </div>
                </div>
              ) : statusMessage ? (
                <div className="flex items-start gap-2 rounded-xl border border-sky-400/20 bg-sky-500/8 p-3 text-xs text-slate-200">
                  {status === 'up-to-date' || status === 'ready-to-install' ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-300" />
                  ) : (
                    <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-sky-300" />
                  )}
                  <p>{statusMessage}</p>
                </div>
              ) : null}

              {/* Integrity Metadata */}
              {evaluation?.hasUpdate ? (
                <div className="rounded-xl border border-sky-400/15 bg-[#060D1A]/80 p-3 space-y-1.5 font-mono text-[10.5px]">
                  <div className="flex items-center gap-1.5 text-slate-200">
                    <ShieldCheck
                      className={`h-3.5 w-3.5 ${evaluation.integrityOk ? 'text-emerald-300' : 'text-rose-300'}`}
                    />
                    <span>
                      Integrity:{' '}
                      {evaluation.integrityOk
                        ? 'HTTPS + SHA-256 checksum present'
                        : evaluation.integrityError || 'Verification metadata missing'}
                    </span>
                  </div>
                  {evaluation.expectedSha256 ? (
                    <div className="text-slate-400 break-all">
                      SHA-256: {evaluation.expectedSha256}
                    </div>
                  ) : null}
                  {evaluation.publisher ? (
                    <div className="text-slate-400">Publisher: {evaluation.publisher}</div>
                  ) : null}
                  {evaluation.signingCertSha256 ? (
                    <div className="text-slate-400 break-all">
                      Cert SHA-256: {evaluation.signingCertSha256}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Release Notes */}
              {evaluation?.releaseNotes ? (
                <div className="rounded-xl border border-sky-400/15 bg-[#0A1324]/70 p-3.5">
                  <div className="mb-1.5 font-mono text-[10px] uppercase tracking-wider text-sky-300">
                    Release Notes
                  </div>
                  <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-200">
                    {evaluation.releaseNotes}
                  </p>
                </div>
              ) : null}

              {/* Runtime Honesty Note */}
              <div className="rounded-xl border border-slate-700/60 bg-[#060D1A]/60 px-3 py-2 font-mono text-[10px] text-slate-400">
                {platform === 'desktop-electron'
                  ? `Provider: ${desktopProvider || 'GitHub Releases'} · Updater ready: ${desktopReady ? 'Yes' : 'Packaged .exe + GitHub repo config required'} · Existing user data preserved.`
                  : platform === 'mobile-capacitor'
                    ? 'Android updates open the official system package installer with explicit user confirmation. Silent install is never used.'
                    : 'Web builds update on reload once a newer release is deployed.'}
              </div>

              {/* Action Controls */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <button
                  type="button"
                  onClick={onExportManifestJson}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/20 px-3 py-2 font-mono text-[11px] text-slate-300 hover:bg-slate-800/60"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export Manifest JSON
                </button>

                <div className="flex flex-wrap items-center gap-2">
                  {status === 'downloading' ? (
                    <button
                      type="button"
                      onClick={onCancelDownload}
                      className="rounded-xl border border-rose-400/35 bg-rose-500/12 px-4 py-2 text-xs font-medium text-rose-200 hover:bg-rose-500/20"
                    >
                      Cancel Download
                    </button>
                  ) : null}

                  <button
                    type="button"
                    disabled={status === 'checking' || status === 'downloading' || status === 'installing'}
                    onClick={onCheckNow}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-sky-400/30 bg-sky-500/12 px-4 py-2 text-xs font-medium text-sky-100 hover:bg-sky-500/22 disabled:opacity-45"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${status === 'checking' ? 'animate-spin' : ''}`} />
                    Check for Updates
                  </button>

                  {evaluation?.hasUpdate &&
                  (status === 'available' || status === 'cancelled' || status === 'error') &&
                  evaluation.integrityOk ? (
                    <>
                      {canDismiss && status === 'available' ? (
                        <button
                          type="button"
                          onClick={() => {
                            onUpdatePrefs({ dismissedVersion: evaluation.targetVersion });
                            onClose();
                          }}
                          className="rounded-xl border border-slate-600/60 px-3.5 py-2 text-xs text-slate-300 hover:bg-slate-800"
                        >
                          Later
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={onDownload}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-sky-400 px-4 py-2 text-xs font-semibold text-[#060D1A] hover:bg-sky-300"
                      >
                        <Download className="h-3.5 w-3.5" />
                        {status === 'error' || status === 'cancelled'
                          ? 'Retry Download'
                          : platform === 'web-browser'
                            ? 'Reload to Update'
                            : 'Download Update'}
                      </button>
                    </>
                  ) : null}

                  {status === 'ready-to-install' && !confirmInstall ? (
                    <>
                      {canDismiss ? (
                        <button
                          type="button"
                          onClick={onClose}
                          className="rounded-xl border border-slate-600/60 px-3.5 py-2 text-xs text-slate-300 hover:bg-slate-800"
                        >
                          Install Later
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setConfirmInstall(true)}
                        className="rounded-xl bg-emerald-400 px-4 py-2 text-xs font-semibold text-[#060D1A] hover:bg-emerald-300"
                      >
                        {platform === 'mobile-capacitor' ? 'Open Installer' : 'Install & Restart'}
                      </button>
                    </>
                  ) : null}

                  {status === 'ready-to-install' && confirmInstall ? (
                    <div className="flex items-center gap-2 rounded-xl border border-emerald-400/40 bg-emerald-500/12 px-3 py-1.5">
                      <span className="text-xs text-emerald-100">
                        {platform === 'mobile-capacitor'
                          ? 'Launch Android installer?'
                          : 'Confirm restart?'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setConfirmInstall(false)}
                        className="rounded-lg border border-slate-600 px-2.5 py-1 text-[11px] text-slate-300"
                      >
                        Back
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setConfirmInstall(false);
                          onInstallAndRestart();
                        }}
                        className="rounded-lg bg-emerald-400 px-3 py-1 text-[11px] font-semibold text-[#060D1A]"
                      >
                        Confirm
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            </>
          ) : !isUpdateAdmin ? (
            <div className="rounded-2xl border border-amber-400/25 bg-amber-500/8 p-6 text-center space-y-2">
              <Lock className="mx-auto h-7 w-7 text-amber-300" />
              <h3 className="text-sm font-semibold text-slate-100">Admin Access Protected</h3>
              <p className="mx-auto max-w-md text-xs leading-relaxed text-slate-300">
                Release publishing is strictly restricted by Supabase Row Level Security. Run{' '}
                <code className="rounded bg-[#060D1A] px-1.5 py-0.5 font-mono text-[11px] text-sky-200">
                  supabase/migrations/003_app_updates.sql
                </code>{' '}
                and add your account UUID to{' '}
                <code className="rounded bg-[#060D1A] px-1.5 py-0.5 font-mono text-[11px] text-sky-200">
                  public.app_update_admins
                </code>
                . Private GitHub tokens and signing keys must never be entered in the browser.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Publish Release Form */}
              <form
                onSubmit={handlePublishSubmit}
                className="rounded-xl border border-sky-400/20 bg-[#0A1324]/80 p-4 space-y-3"
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-sky-200">
                  <Upload className="h-3.5 w-3.5" />
                  Publish New Release Record
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  <select
                    value={relPlatform}
                    onChange={(e) => setRelPlatform(e.target.value as ReleasePlatform)}
                    className="rounded-lg border border-sky-400/25 bg-[#060D1A] px-2.5 py-1.5 font-mono text-xs text-slate-100"
                  >
                    <option value="windows">Windows (.exe)</option>
                    <option value="android">Android (.apk)</option>
                    <option value="web">Web</option>
                  </select>
                  <select
                    value={relChannel}
                    onChange={(e) => setRelChannel(e.target.value as UpdateChannel)}
                    className="rounded-lg border border-sky-400/25 bg-[#060D1A] px-2.5 py-1.5 font-mono text-xs text-slate-100"
                  >
                    <option value="stable">Stable</option>
                    <option value="beta">Beta</option>
                  </select>
                  <input
                    type="text"
                    required
                    value={relVersion}
                    onChange={(e) => setRelVersion(e.target.value)}
                    placeholder="Version (e.g. 1.1.0)"
                    className="rounded-lg border border-sky-400/25 bg-[#060D1A] px-2.5 py-1.5 font-mono text-xs text-slate-100"
                  />
                  <input
                    type="text"
                    required
                    value={relMinVersion}
                    onChange={(e) => setRelMinVersion(e.target.value)}
                    placeholder="Min supported"
                    className="rounded-lg border border-sky-400/25 bg-[#060D1A] px-2.5 py-1.5 font-mono text-xs text-slate-100"
                  />
                </div>

                <input
                  type="url"
                  required
                  value={relUrl}
                  onChange={(e) => setRelUrl(e.target.value)}
                  placeholder="https://github.com/OWNER/REPO/releases/download/v1.1.0/..."
                  className="w-full rounded-lg border border-sky-400/25 bg-[#060D1A] px-3 py-1.5 font-mono text-xs text-slate-100"
                />

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <input
                    type="text"
                    value={relSha256}
                    onChange={(e) => setRelSha256(e.target.value)}
                    placeholder="SHA-256 hex (required for Windows/Android)"
                    className="rounded-lg border border-sky-400/25 bg-[#060D1A] px-2.5 py-1.5 font-mono text-[11px] text-slate-100"
                  />
                  {relPlatform === 'android' ? (
                    <input
                      type="number"
                      min={1}
                      value={relVersionCode}
                      onChange={(e) => setRelVersionCode(e.target.value)}
                      placeholder="Android versionCode (e.g. 110)"
                      className="rounded-lg border border-sky-400/25 bg-[#060D1A] px-2.5 py-1.5 font-mono text-xs text-slate-100"
                    />
                  ) : relPlatform === 'windows' ? (
                    <input
                      type="text"
                      value={relPublisher}
                      onChange={(e) => setRelPublisher(e.target.value)}
                      placeholder="Publisher subject (optional)"
                      className="rounded-lg border border-sky-400/25 bg-[#060D1A] px-2.5 py-1.5 font-mono text-xs text-slate-100"
                    />
                  ) : (
                    <input
                      type="number"
                      min={0}
                      value={relSizeBytes}
                      onChange={(e) => setRelSizeBytes(e.target.value)}
                      placeholder="Size bytes (optional)"
                      className="rounded-lg border border-sky-400/25 bg-[#060D1A] px-2.5 py-1.5 font-mono text-xs text-slate-100"
                    />
                  )}
                </div>

                {relPlatform === 'android' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <input
                      type="text"
                      value={relCertSha256}
                      onChange={(e) => setRelCertSha256(e.target.value)}
                      placeholder="Signing cert SHA-256 (recommended)"
                      className="rounded-lg border border-sky-400/25 bg-[#060D1A] px-2.5 py-1.5 font-mono text-[11px] text-slate-100"
                    />
                    <input
                      type="number"
                      min={0}
                      value={relSizeBytes}
                      onChange={(e) => setRelSizeBytes(e.target.value)}
                      placeholder="APK size in bytes (optional)"
                      className="rounded-lg border border-sky-400/25 bg-[#060D1A] px-2.5 py-1.5 font-mono text-xs text-slate-100"
                    />
                  </div>
                ) : null}

                <textarea
                  rows={2}
                  value={relNotes}
                  onChange={(e) => setRelNotes(e.target.value)}
                  placeholder="Release notes (changelog shown to users)..."
                  className="w-full rounded-lg border border-sky-400/25 bg-[#060D1A] px-3 py-1.5 text-xs text-slate-100"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={relMandatory}
                      onChange={(e) => setRelMandatory(e.target.checked)}
                    />
                    <span>Mandatory update</span>
                  </label>
                  <button
                    type="submit"
                    disabled={publishBusy}
                    className="rounded-xl bg-sky-400 px-4 py-1.5 text-xs font-semibold text-[#060D1A] hover:bg-sky-300 disabled:opacity-50"
                  >
                    {publishBusy ? 'Publishing...' : 'Publish Release'}
                  </button>
                </div>

                {publishFeedback ? (
                  <p
                    className={`font-mono text-[11px] ${
                      publishFeedback.ok ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {publishFeedback.text}
                  </p>
                ) : null}
              </form>

              {/* Existing Releases List */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[10.5px] uppercase text-slate-400">
                    Published Releases ({adminReleases.length})
                  </span>
                  <button
                    type="button"
                    onClick={onRefreshAdminReleases}
                    disabled={adminLoading}
                    className="font-mono text-[10.5px] text-sky-300 hover:text-sky-200"
                  >
                    {adminLoading ? 'Loading...' : 'Refresh'}
                  </button>
                </div>

                {adminReleases.length === 0 ? (
                  <div className="rounded-xl border border-slate-700/60 p-4 text-center text-xs text-slate-400">
                    No releases stored in Supabase yet.
                  </div>
                ) : (
                  adminReleases.map((rel) => (
                    <div
                      key={rel.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-sky-400/15 bg-[#0A1324]/70 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 font-mono">
                          <span className="uppercase text-[10px] text-sky-300">{rel.platform}</span>
                          <span className="font-semibold text-slate-100">v{rel.version}</span>
                          {rel.versionCode ? (
                            <span className="text-[10px] text-slate-400">#{rel.versionCode}</span>
                          ) : null}
                          <span className="text-[10px] uppercase text-slate-400">{rel.channel}</span>
                          {rel.mandatory ? (
                            <span className="text-[10px] font-semibold text-amber-300">Mandatory</span>
                          ) : null}
                          {!rel.isActive ? (
                            <span className="text-[10px] text-slate-500">Archived</span>
                          ) : null}
                        </div>
                        <div className="truncate font-mono text-[10px] text-slate-400">
                          min v{rel.minimumSupportedVersion} · {rel.downloadUrl}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onToggleReleaseFlag(rel.id, { mandatory: !rel.mandatory })}
                          className="rounded-lg border border-sky-400/20 px-2 py-1 font-mono text-[10px] text-slate-300 hover:bg-slate-800"
                        >
                          {rel.mandatory ? 'Set Optional' : 'Set Mandatory'}
                        </button>
                        <button
                          type="button"
                          onClick={() => onToggleReleaseFlag(rel.id, { isActive: !rel.isActive })}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-600/60 px-2 py-1 font-mono text-[10px] text-slate-300 hover:bg-slate-800"
                        >
                          <Archive className="h-3 w-3" />
                          {rel.isActive ? 'Archive' : 'Activate'}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
