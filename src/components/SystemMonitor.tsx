import { Cloud, Cpu, Download, RefreshCw, Settings2, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  hasBridgeAuthToken,
  isValidWsUrl,
  PC_DEVICE_LABELS,
  type PcBridgeUrls,
  type PcDeviceId,
  setBridgeAuthToken,
} from '../services/mikiBridge';
import {
  buildMikiBridgePythonScript,
  buildWindowsLauncherBat,
  type PcSelectionMode,
  triggerTextDownload,
} from '../services/pcRegistry';
import type { SystemTelemetry } from '../types/miki';
import { RadialGauge } from './RadialGauge';

interface SystemMonitorProps {
  telemetry: SystemTelemetry;
  localPcOnline?: boolean;
  onToggleLocalPc?: () => void;
  activePc?: PcDeviceId;
  pcMode?: PcSelectionMode;
  onSelectPc?: (device: PcDeviceId) => void;
  onSelectPcMode?: (mode: PcSelectionMode) => void;
  bridgeUrls?: PcBridgeUrls;
  onSaveBridgeUrls?: (next: Partial<PcBridgeUrls>) => void;
  onResetBridgeUrls?: () => void;
  onSyncRemoteUrls?: () => void;
  bridgeVersion?: string;
}

export function SystemMonitor({
  telemetry,
  localPcOnline = true,
  onToggleLocalPc,
  activePc = 'home',
  pcMode = 'auto',
  onSelectPc,
  onSelectPcMode,
  bridgeUrls,
  onSaveBridgeUrls,
  onResetBridgeUrls,
  onSyncRemoteUrls,
  bridgeVersion,
}: SystemMonitorProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [homeDraft, setHomeDraft] = useState('');
  const [officeDraft, setOfficeDraft] = useState('');
  const [authTokenDraft, setAuthTokenDraft] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const activeUrlConfigured = bridgeUrls
    ? pcMode === 'auto'
      ? Boolean(bridgeUrls.home || bridgeUrls.office)
      : Boolean(bridgeUrls[activePc])
    : true;

  const openSettings = () => {
    setHomeDraft(bridgeUrls?.home ?? '');
    setOfficeDraft(bridgeUrls?.office ?? '');
    setFormError(null);
    setSettingsOpen(true);
  };

  const normalizeInputUrl = (raw: string): string => {
    const trimmed = raw.trim().replace(/\/+$/, '');
    if (trimmed.startsWith('https://')) return `wss://${trimmed.slice(8)}`;
    if (trimmed.startsWith('http://')) return `ws://${trimmed.slice(7)}`;
    return trimmed;
  };

  const handleSave = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const trimmedHome = normalizeInputUrl(homeDraft);
    const trimmedOffice = normalizeInputUrl(officeDraft);

    if (trimmedHome && !isValidWsUrl(trimmedHome)) {
      setFormError('Home PC URL must start with ws://, wss://, or https://');
      return;
    }
    if (trimmedOffice && !isValidWsUrl(trimmedOffice)) {
      setFormError('Office PC URL must start with ws://, wss://, or https://');
      return;
    }

    if (authTokenDraft.trim()) {
      setBridgeAuthToken(authTokenDraft.trim());
    } else if (authTokenDraft === '') {
      // Keep existing memory token untouched unless explicitly cleared by button
    }
    onSaveBridgeUrls?.({
      home: trimmedHome,
      office: trimmedOffice,
    });
    setAuthTokenDraft('');
    setFormError(null);
    setSettingsOpen(false);
  };

  const handleModeClick = (mode: PcSelectionMode) => {
    if (onSelectPcMode) {
      onSelectPcMode(mode);
    } else if (mode !== 'auto') {
      onSelectPc?.(mode);
    }
  };

  return (
    <section className="miki-panel rounded-2xl p-3.5 flex flex-col shrink-0">
      <div className="mb-2 space-y-2">
        {/* Top Header Row: Title + Live Status Badge + Speed */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h2 className="text-sm font-semibold tracking-wide text-slate-100 whitespace-nowrap">
              System Monitor
            </h2>
            {onToggleLocalPc ? (
              <button
                type="button"
                onClick={activeUrlConfigured ? onToggleLocalPc : openSettings}
                aria-pressed={!localPcOnline}
                aria-label={
                  localPcOnline
                    ? `${PC_DEVICE_LABELS[activePc]} live telemetry connected`
                    : activeUrlConfigured
                      ? `Retry ${PC_DEVICE_LABELS[activePc]} bridge connection`
                      : `Configure PC bridge URLs`
                }
                className={`rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold leading-none transition-colors whitespace-nowrap ${
                  localPcOnline
                    ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/22'
                    : 'border-amber-400/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                }`}
              >
                {localPcOnline
                  ? `${activePc === 'office' ? 'Office' : 'Home'} Live`
                  : activeUrlConfigured
                    ? 'Retry'
                    : 'Set URL'}
              </button>
            ) : (
              <span
                className={`rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold leading-none whitespace-nowrap ${
                  localPcOnline
                    ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
                    : 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                }`}
              >
                {localPcOnline ? `${activePc === 'office' ? 'Office' : 'Home'} Live` : 'PC Offline'}
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] tabular-nums text-slate-400 shrink-0">
            {localPcOnline ? `${telemetry.networkMbps} Mbps` : 'Cloud'}
          </span>
        </div>

        {/* Multi-PC Switcher Row: Auto | Home | Office + Launcher & URL Settings */}
        {onSelectPc || onSelectPcMode ? (
          <div className="flex items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Select monitored PC mode"
              className="inline-flex items-center rounded-full border border-sky-400/25 bg-[#060D1A]/75 p-0.5"
            >
              {(['auto', 'home', 'office'] as PcSelectionMode[]).map((mode) => {
                const isActive = (onSelectPcMode ? pcMode : activePc) === mode;
                const label = mode === 'auto' ? 'Auto' : mode === 'home' ? 'Home' : 'Office';
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => handleModeClick(mode)}
                    aria-pressed={isActive}
                    className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold leading-tight transition-all whitespace-nowrap ${
                      isActive
                        ? 'bg-sky-400/20 text-sky-200 border border-sky-400/40 shadow-[0_0_10px_rgba(56,189,248,0.2)]'
                        : 'text-slate-400 border border-transparent hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                );
              })}
            </div>

            {onSaveBridgeUrls ? (
              <button
                type="button"
                onClick={openSettings}
                aria-label="PC Auto-Launcher and WebSocket Settings"
                title="Double-click launchers & bridge URLs"
                className="flex h-6 w-6 items-center justify-center rounded-lg border border-sky-400/20 bg-[#0A1324]/80 text-slate-400 transition-colors hover:border-sky-400/45 hover:text-sky-200"
              >
                <Settings2 className="h-3 w-3" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Subtle PC Offline / Outdated Bridge Notice */}
      {!localPcOnline ? (
        <div
          role="status"
          className="mb-2 flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200"
        >
          <Cloud className="h-3.5 w-3.5 shrink-0 text-amber-300" />
          <span className="truncate">
            {pcMode === 'auto'
              ? 'Auto-scanning Home & Office PC'
              : `${PC_DEVICE_LABELS[activePc]} Offline — Cloud Mode`}
          </span>
        </div>
      ) : bridgeVersion !== '2.1' ? (
        <button
          type="button"
          onClick={openSettings}
          className="mb-2 w-full flex items-center justify-between gap-2 rounded-lg border border-amber-400/35 bg-amber-500/12 px-2.5 py-1 text-left text-[10.5px] font-medium text-amber-200 hover:bg-amber-500/20 transition-colors"
        >
          <span className="truncate">
            Old miki_bridge.py ({bridgeVersion || 'v1'}) — update to v2.1 for full PC control
          </span>
          <Download className="h-3 w-3 shrink-0" />
        </button>
      ) : null}

      <div
        className={`grid grid-cols-3 gap-2 items-center justify-items-center py-0.5 transition-opacity ${
          localPcOnline ? 'opacity-100' : 'opacity-50'
        }`}
      >
        <RadialGauge
          label="CPU"
          sublabel={localPcOnline ? 'Load' : 'Offline'}
          percent={localPcOnline ? telemetry.cpuPercent : 0}
          size={76}
          strokeWidth={6}
          accent={telemetry.cpuPercent > 70 ? 'amber' : 'cyan'}
        />
        <RadialGauge
          label="RAM"
          sublabel={localPcOnline ? `${telemetry.ramUsedGb}/${telemetry.ramTotalGb}GB` : 'Offline'}
          percent={localPcOnline ? telemetry.ramPercent : 0}
          size={76}
          strokeWidth={6}
          accent="emerald"
        />
        <RadialGauge
          label="Disk"
          sublabel={localPcOnline ? `${telemetry.diskUsedGb}/${telemetry.diskTotalGb}GB NVMe` : 'Offline'}
          percent={localPcOnline ? telemetry.diskPercent : 0}
          size={76}
          strokeWidth={6}
          accent="cyan"
        />
      </div>

      {/* GPU Indicator */}
      <div className="mt-2.5 flex items-center justify-between gap-3 rounded-xl border border-sky-400/18 bg-[#0A1324]/75 px-3 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <Cpu
            className={`h-3.5 w-3.5 shrink-0 ${
              localPcOnline ? 'text-emerald-300' : 'text-slate-500'
            }`}
          />
          <span className="text-xs font-semibold text-slate-100 whitespace-nowrap">
            {telemetry.gpuName}
          </span>
          <span className="text-[11px] text-slate-400 hidden sm:inline">GPU</span>
        </div>
        <div className="flex items-center gap-2.5 font-mono text-xs tabular-nums shrink-0">
          {localPcOnline ? (
            <>
              <span className="text-sky-300">{telemetry.gpuUtilPercent}%</span>
              <span className="text-slate-600" aria-hidden="true">|</span>
              <span className="text-emerald-300">{telemetry.gpuTempC}°C</span>
            </>
          ) : (
            <span className="text-amber-200/90 text-[11px]">Standby</span>
          )}
        </div>
      </div>

      {/* Bridge URLs & One-Click Double-Click Launcher Kit Modal (portaled above all cards) */}
      {settingsOpen && typeof document !== 'undefined'
        ? createPortal(
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="miki-bridge-settings-title"
              onClick={(e) => {
                if (e.target === e.currentTarget) setSettingsOpen(false);
              }}
              className="fixed inset-0 z-[120] flex items-center justify-center bg-[#020617]/80 p-4 backdrop-blur-sm"
            >
              <div className="w-full max-w-xl max-h-[90vh] overflow-y-auto rounded-2xl border border-sky-400/40 bg-[#081121] p-5 shadow-[0_24px_80px_rgba(0,0,0,0.85)] space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3
                  id="miki-bridge-settings-title"
                  className="text-sm font-semibold text-slate-100"
                >
                  Home &amp; Office PC Auto-Connect Setup
                </h3>
                <p className="text-[11px] text-slate-400">
                  Download once, drop into a folder on each PC, and double-click — URL auto-syncs to MIKI!
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSettingsOpen(false)}
                aria-label="Close bridge settings"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-sky-400/20 text-slate-400 hover:text-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Download Double-Click Launcher Kit */}
            <div className="rounded-xl border border-emerald-400/25 bg-emerald-500/8 p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10.5px] font-semibold uppercase tracking-wider text-emerald-200">
                  Double-Click Launcher Kit (Browser Use + Ollama)
                </span>
                {onSyncRemoteUrls ? (
                  <button
                    type="button"
                    onClick={onSyncRemoteUrls}
                    className="shrink-0 inline-flex items-center gap-1 rounded-md border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-1 font-mono text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/25 whitespace-nowrap"
                  >
                    <RefreshCw className="h-2.5 w-2.5" />
                    Sync Now
                  </button>
                ) : null}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => triggerTextDownload('miki_bridge.py', buildMikiBridgePythonScript())}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-sky-400/35 bg-[#0A1324] px-3 py-2 font-mono text-[11px] font-semibold text-sky-200 hover:bg-sky-500/20 transition-colors whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  miki_bridge.py
                </button>
                <button
                  type="button"
                  onClick={() => triggerTextDownload('START_MIKI_HOME.bat', buildWindowsLauncherBat('home'))}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-emerald-400/35 bg-[#0A1324] px-3 py-2 font-mono text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/20 transition-colors whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  Home .bat
                </button>
                <button
                  type="button"
                  onClick={() => triggerTextDownload('START_MIKI_OFFICE.bat', buildWindowsLauncherBat('office'))}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-amber-400/35 bg-[#0A1324] px-3 py-2 font-mono text-[11px] font-semibold text-amber-200 hover:bg-amber-500/20 transition-colors whitespace-nowrap"
                >
                  <Download className="h-3.5 w-3.5 shrink-0" />
                  Office .bat
                </button>
              </div>
              <p className="text-[10.5px] text-slate-400 leading-relaxed">
                Keep <span className="font-mono text-slate-200">miki_bridge.py</span> in the same folder as the <span className="font-mono text-slate-200">.bat</span> file. When you double-click, it starts Ollama, the Python bridge, Browser Use support, and auto-registers the live URL with MIKI.
              </p>
            </div>

            <form onSubmit={handleSave} className="space-y-3">
              <div>
                <label
                  htmlFor="miki-home-ws-url"
                  className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-slate-300"
                >
                  Home PC WebSocket URL (optional manual override)
                </label>
                <input
                  id="miki-home-ws-url"
                  type="text"
                  value={homeDraft}
                  onChange={(e) => setHomeDraft(e.target.value)}
                  placeholder="wss://your-home-tunnel.trycloudflare.com"
                  className="w-full rounded-xl border border-sky-400/25 bg-[#060D1A]/80 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/70 focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="miki-office-ws-url"
                  className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-slate-300"
                >
                  Office PC WebSocket URL (optional manual override)
                </label>
                <input
                  id="miki-office-ws-url"
                  type="text"
                  value={officeDraft}
                  onChange={(e) => setOfficeDraft(e.target.value)}
                  placeholder="wss://your-office-tunnel.trycloudflare.com"
                  className="w-full rounded-xl border border-sky-400/25 bg-[#060D1A]/80 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/70 focus:outline-none"
                />
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <label
                    htmlFor="miki-bridge-auth-token"
                    className="block font-mono text-[10px] uppercase tracking-wider text-slate-300"
                  >
                    Bridge v3 Device Auth Token (Session Memory Only)
                  </label>
                  <span className="font-mono text-[9.5px] text-emerald-300/90">
                    {hasBridgeAuthToken() ? 'Token Active' : 'Not Set'}
                  </span>
                </div>
                <input
                  id="miki-bridge-auth-token"
                  type="password"
                  autoComplete="off"
                  value={authTokenDraft}
                  onChange={(e) => setAuthTokenDraft(e.target.value)}
                  placeholder="Paste short-lived PC bridge token (never saved to storage)"
                  className="w-full rounded-xl border border-sky-400/25 bg-[#060D1A]/80 px-3 py-2 font-mono text-xs text-slate-100 placeholder:text-slate-500 focus:border-sky-400/70 focus:outline-none"
                />
                {hasBridgeAuthToken() ? (
                  <button
                    type="button"
                    onClick={() => {
                      setBridgeAuthToken('');
                      setAuthTokenDraft('');
                    }}
                    className="mt-1 font-mono text-[10px] text-amber-300 hover:text-amber-200"
                  >
                    Clear session token
                  </button>
                ) : null}
              </div>

              {bridgeUrls ? (
                <div className="rounded-lg border border-sky-400/18 bg-[#060D1A]/80 px-3 py-2 font-mono text-[10px] text-slate-300 space-y-0.5 break-all">
                  <div>
                    <span className="text-slate-500">Active Home:</span>{' '}
                    <span className="text-sky-200">{bridgeUrls.home || 'Not set'}</span>
                  </div>
                  <div>
                    <span className="text-slate-500">Active Office:</span>{' '}
                    <span className="text-emerald-200">{bridgeUrls.office || 'Not set'}</span>
                  </div>
                </div>
              ) : null}

              {formError ? (
                <p role="alert" className="text-xs text-rose-300">
                  {formError}
                </p>
              ) : null}

              <div className="flex items-center justify-between gap-2 pt-1">
                {onResetBridgeUrls ? (
                  <button
                    type="button"
                    onClick={() => {
                      onResetBridgeUrls();
                      setSettingsOpen(false);
                    }}
                    className="rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-slate-400 transition-colors hover:text-slate-200"
                  >
                    Clear overrides
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSettingsOpen(false)}
                    className="rounded-lg border border-slate-700 px-3 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800/70"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg border border-sky-300/45 bg-sky-400/20 px-3.5 py-1.5 text-xs font-semibold text-sky-100 hover:bg-sky-400/30"
                  >
                    Save
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>,
            document.body
          )
        : null}
    </section>
  );
}
