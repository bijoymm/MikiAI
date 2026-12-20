import { Cloud, Cpu } from 'lucide-react';
import type { SystemTelemetry } from '../types/miki';
import { RadialGauge } from './RadialGauge';

interface SystemMonitorProps {
  telemetry: SystemTelemetry;
  localPcOnline?: boolean;
  onToggleLocalPc?: () => void;
}

export function SystemMonitor({
  telemetry,
  localPcOnline = true,
  onToggleLocalPc,
}: SystemMonitorProps) {
  return (
    <section className="miki-panel rounded-2xl p-4 flex flex-col justify-between h-full">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <h2 className="text-sm font-semibold tracking-wide text-slate-100 whitespace-nowrap">
            System Monitor
          </h2>
          {onToggleLocalPc ? (
            <button
              type="button"
              onClick={onToggleLocalPc}
              aria-pressed={!localPcOnline}
              aria-label={localPcOnline ? 'Simulate Local PC offline' : 'Reconnect Local PC bridge'}
              className={`rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold leading-none transition-colors whitespace-nowrap ${
                localPcOnline
                  ? 'border-emerald-400/30 bg-emerald-500/12 text-emerald-300 hover:bg-emerald-500/20'
                  : 'border-amber-400/40 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
              }`}
            >
              {localPcOnline ? 'PC Online' : 'Reconnect'}
            </button>
          ) : null}
        </div>
        <span className="font-mono text-[11px] tabular-nums text-slate-400 shrink-0">
          {localPcOnline ? `${telemetry.networkMbps} Mbps` : 'Cloud'}
        </span>
      </div>

      {/* Subtle PC Offline — Cloud Mode Active badge */}
      {!localPcOnline ? (
        <div
          role="status"
          className="mb-2 flex items-center gap-1.5 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-200"
        >
          <Cloud className="h-3.5 w-3.5 shrink-0 text-amber-300" />
          <span className="truncate">PC Offline — Cloud Mode Active</span>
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
    </section>
  );
}
