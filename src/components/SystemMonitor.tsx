import { Cloud, Cpu, Settings2, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import {
  isValidWsUrl,
  PC_DEVICE_LABELS,
  type PcBridgeUrls,
  type PcDeviceId,
} from '../services/mikiBridge';
import type { SystemTelemetry } from '../types/miki';
import { RadialGauge } from './RadialGauge';

interface SystemMonitorProps {
  telemetry: SystemTelemetry;
  localPcOnline?: boolean;
  onToggleLocalPc?: () => void;
  activePc?: PcDeviceId;
  onSelectPc?: (device: PcDeviceId) => void;
  bridgeUrls?: PcBridgeUrls;
  onSaveBridgeUrls?: (next: Partial<PcBridgeUrls>) => void;
  onResetBridgeUrls?: () => void;
}

export function SystemMonitor({
  telemetry,
  localPcOnline = true,
  onToggleLocalPc,
  activePc = 'home',
  onSelectPc,
  bridgeUrls,
  onSaveBridgeUrls,
  onResetBridgeUrls,
}: SystemMonitorProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [homeDraft, setHomeDraft] = useState('');
  const [officeDraft, setOfficeDraft] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const activeUrlConfigured = bridgeUrls ? Boolean(bridgeUrls[activePc]) : true;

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

    onSaveBridgeUrls?.({
      home: trimmedHome,
      office: trimmedOffice,
    });
    setFormError(null);
    setSettingsOpen(false);
  };

  return (
    <section className="miki-panel rounded-2xl p-4 flex flex-col justify-between h-full">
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
                    ? 'Local PC live telemetry connected'
                    : activeUrlConfigured
                      ? `Retry ${PC_DEVICE_LABELS[activePc]} bridge connection`
                      : `Configure ${PC_DEVICE_LABELS[activePc]} bridge URL`
                }
                className={`rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold leading-none transition-colors whitespace-nowrap ${
                  localPcOnline
                    ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/22'
                    : 'border-amber-400/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                }`}
              >
                {localPcOnline
                  ? 'PC Online (Live)'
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
                {localPcOnline ? 'PC Online (Live)' : 'PC Offline'}
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] tabular-nums text-slate-400 shrink-0">
            {localPcOnline ? `${telemetry.networkMbps} Mbps` : 'Cloud'}
          </span>
        </div>

        {/* Compact Multi-PC Switcher Row: Home PC | Office PC + Bridge URL Settings */}
        {onSelectPc ? (
          <div className="flex items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Select monitored PC"
              className="inline-flex items-center rounded-full border border-sky-400/25 bg-[#060D1A]/75 p-0.5"
            >
              {(['home', 'office'] as PcDeviceId[]).map((device) => {
                const isActive = activePc === device;
                return (
                  <button
                    key={device}
                    type="button"
                    onClick={() => onSelectPc(device)}
                    aria-pressed={isActive}
                    className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-semibold leading-tight transition-all whitespace-nowrap ${
                      isActive
                        ? 'bg-sky-400/20 text-sky-200 border border-sky-400/40 shadow-[0_0_10px_rgba(56,189,248,0.2)]'
                        : 'text-slate-400 border border-transparent hover:text-slate-200'
                    }`}
                  >
                    {PC_DEVICE_LABELS[device]}
                  </button>
                );
              })}
            </div>

            {onSaveBridgeUrls ? (
              <button
                type="button"
                onClick={openSettings}
                aria-label="Configure PC bridge URLs"
                title="Configure WebSocket URLs"
                className="flex h-6 w-6 items-center justify-center rounded-lg border border-sky-400/20 bg-[#0A1324]/80 text-slate-400 transition-colors hover:border-sky-400/45 hover:text-sky-200"
              >
                <Settings2 className="h-3 w-3" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Subtle PC Offline — Cloud Mode Active badge */}
      {!localPcOnline ? (
        <div
          role="status"
          className="mb-2 flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200"
        >
          <Cloud className="h-3.5 w-3.5 shrink-0 text-amber-300" />
          <span className="truncate">
            PC Offline — Cloud Mode Active
          </span>
        </div>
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

      {/* Compact WebSocket URL Settings Modal */}
      {settingsOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="miki-bridge-settings-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#020617]/75 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md miki-panel rounded-2xl border border-sky-400/30 p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between gap-2">
              <div>
                <h3
                  id="miki-bridge-settings-title"
                  className="text-sm font-semibold text-slate-100"
                >
                  PC WebSocket Bridge URLs
                </h3>
                <p className="text-[11px] text-slate-400">
                  Saved locally in your browser. Use <span className="font-mono text-sky-300">wss://</span> or <span className="font-mono text-sky-300">ws://</span>.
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

            <form onSubmit={handleSave} className="space-y-3">
              <div>
                <label
                  htmlFor="miki-home-ws-url"
                  className="mb-1 block font-mono text-[10px] uppercase tracking-wider text-slate-300"
                >
                  Home PC WebSocket URL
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
                  Office PC WebSocket URL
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

              {formError ? (
                <p role="alert" className="text-xs text-rose-300">
                  {formError}
                </p>
              ) : null}

              <div className="flex items-center justify-between gap-2 pt-2">
                {onResetBridgeUrls ? (
                  <button
                    type="button"
                    onClick={() => {
                      onResetBridgeUrls();
                      setSettingsOpen(false);
                    }}
                    className="rounded-lg px-2.5 py-1.5 text-[11px] font-medium text-slate-400 transition-colors hover:text-slate-200"
                  >
                    Reset defaults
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
        </div>
      ) : null}
    </section>
  );
}
