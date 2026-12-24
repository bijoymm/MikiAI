import { Cpu, RefreshCw } from 'lucide-react';
import type { PcBridgeUrls, PcDeviceId } from '../services/mikiBridge';
import type { PcSelectionMode } from '../services/pcRegistry';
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

/**
 * Formats a raw Windows GPU string (e.g. "NVIDIA GeForce RTX 4060 Laptop GPU")
 * cleanly while preserving the actual model name of whichever PC is connected.
 */
function formatGpuLabel(rawName: string | undefined, online: boolean): string {
  const cleaned = String(rawName || '').trim();
  if (cleaned && cleaned.toLowerCase() !== 'not connected') {
    return cleaned.replace(/^NVIDIA\s+GeForce\s+/i, '').trim() || cleaned;
  }
  return online ? 'Integrated Graphics' : 'Cloud Standby';
}

export function SystemMonitor({
  telemetry,
  localPcOnline = true,
  onToggleLocalPc,
}: SystemMonitorProps) {
  const gpuLabel = formatGpuLabel(telemetry.gpuName, localPcOnline);
  const hasRealGpuName =
    Boolean(telemetry.gpuName) && telemetry.gpuName.trim().toLowerCase() !== 'not connected';

  return (
    <section className="miki-panel rounded-2xl p-4 flex flex-col shrink-0">
      {/* Clean unboxed header — zero Auto/Home/Office switcher or .py/.bat warnings */}
      <div className="mb-3 flex items-center justify-between gap-2 pb-2.5 border-b border-white/[0.06]">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-[13px] font-semibold tracking-wide text-slate-100 whitespace-nowrap">
            System Monitor
          </h2>
          <span
            className={`h-1.5 w-1.5 rounded-full shrink-0 ${
              localPcOnline
                ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.75)]'
                : 'bg-slate-500'
            }`}
            aria-hidden="true"
          />
          <span
            className={`text-[11px] font-medium ${
              localPcOnline ? 'text-emerald-300/90' : 'text-slate-400'
            }`}
          >
            {localPcOnline ? 'Live' : 'Cloud'}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {localPcOnline && telemetry.networkMbps > 0 ? (
            <span className="font-mono text-[11px] tabular-nums text-slate-400">
              {telemetry.networkMbps} Mbps
            </span>
          ) : null}
          {!localPcOnline && onToggleLocalPc ? (
            <button
              type="button"
              onClick={onToggleLocalPc}
              aria-label="Reconnect desktop telemetry"
              title="Reconnect"
              className="inline-flex items-center gap-1 text-[11px] font-medium text-sky-300/90 hover:text-sky-200 transition-colors"
            >
              <RefreshCw className="h-3 w-3" />
              Retry
            </button>
          ) : null}
        </div>
      </div>

      {/* Hardware Radial Gauges */}
      <div
        className={`grid grid-cols-3 gap-2 items-center justify-items-center py-1 transition-opacity duration-300 ${
          localPcOnline ? 'opacity-100' : 'opacity-45'
        }`}
      >
        <RadialGauge
          label="CPU"
          sublabel={localPcOnline ? 'Load' : 'Idle'}
          percent={localPcOnline ? telemetry.cpuPercent : 0}
          size={78}
          strokeWidth={5.5}
          accent={telemetry.cpuPercent > 75 ? 'amber' : 'cyan'}
        />
        <RadialGauge
          label="RAM"
          sublabel={
            localPcOnline && telemetry.ramTotalGb > 0
              ? `${telemetry.ramUsedGb}/${telemetry.ramTotalGb}G`
              : localPcOnline
                ? 'Active'
                : 'Idle'
          }
          percent={localPcOnline ? telemetry.ramPercent : 0}
          size={78}
          strokeWidth={5.5}
          accent="emerald"
        />
        <RadialGauge
          label="Disk"
          sublabel={
            localPcOnline && telemetry.diskTotalGb > 0
              ? `${telemetry.diskUsedGb}/${telemetry.diskTotalGb}G`
              : localPcOnline
                ? 'Ready'
                : 'Idle'
          }
          percent={localPcOnline ? telemetry.diskPercent : 0}
          size={78}
          strokeWidth={5.5}
          accent="cyan"
        />
      </div>

      {/* Dynamic Connected GPU Strip */}
      <div className="mt-3 pt-2.5 border-t border-white/[0.06] flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <Cpu
            className={`h-3.5 w-3.5 shrink-0 ${
              localPcOnline && hasRealGpuName ? 'text-sky-300' : 'text-slate-500'
            }`}
          />
          <span
            className="text-xs font-medium text-slate-100 truncate"
            title={telemetry.gpuName || gpuLabel}
          >
            {gpuLabel}
          </span>
        </div>

        <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums shrink-0">
          {localPcOnline && (telemetry.gpuUtilPercent > 0 || telemetry.gpuTempC > 0) ? (
            <>
              <span className="text-sky-300">{telemetry.gpuUtilPercent}%</span>
              {telemetry.gpuTempC > 0 ? (
                <>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="text-emerald-300">{telemetry.gpuTempC}°C</span>
                </>
              ) : null}
            </>
          ) : localPcOnline ? (
            <span className="text-emerald-300/80">Ready</span>
          ) : (
            <span className="text-slate-500">—</span>
          )}
        </div>
      </div>
    </section>
  );
}
