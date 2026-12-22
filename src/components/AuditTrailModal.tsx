import { Download, ShieldCheck, X } from 'lucide-react';
import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { SyncState } from '../services/supabaseStore';
import type { AuditLogEntry } from '../types/miki';

interface AuditTrailModalProps {
  open: boolean;
  entries: AuditLogEntry[];
  syncState: SyncState;
  onClose: () => void;
  onExportCsv: () => void;
  onClearLocal: () => void;
  autoApproveSafe?: boolean;
  onToggleAutoApproveSafe?: (next: boolean) => void;
  platformLabel?: string;
}

export function AuditTrailModal({
  open,
  entries,
  syncState,
  onClose,
  onExportCsv,
  onClearLocal,
  autoApproveSafe = false,
  onToggleAutoApproveSafe,
  platformLabel,
}: AuditTrailModalProps) {
  const [filter, setFilter] = useState<'all' | 'high' | 'medium' | 'low'>('all');

  if (!open || typeof document === 'undefined') return null;

  const visible =
    filter === 'all' ? entries : entries.filter((item) => item.riskLevel === filter);

  const syncLabel =
    syncState === 'synced'
      ? 'Supabase Synced'
      : syncState === 'migration-needed'
        ? 'Local only · Run SQL migration'
        : 'Local Browser Log';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="miki-audit-trail-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-[#020617]/80 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-3xl max-h-[88vh] flex flex-col rounded-2xl border border-sky-400/35 bg-[#081121] shadow-[0_24px_80px_rgba(0,0,0,0.88)] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/18 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="h-4.5 w-4.5 text-sky-300" />
            <div>
              <h2 id="miki-audit-trail-title" className="text-sm font-semibold text-slate-100">
                Action Audit Trail
              </h2>
              <p className="font-mono text-[10px] text-slate-400">
                {syncLabel}
                {platformLabel ? ` · ${platformLabel}` : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={entries.length === 0}
              onClick={onExportCsv}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/30 bg-sky-500/12 px-2.5 py-1.5 font-mono text-[11px] font-medium text-sky-200 hover:bg-sky-500/20 disabled:opacity-40"
            >
              <Download className="h-3.5 w-3.5" />
              Save CSV
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close audit trail"
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-sky-400/20 text-slate-400 hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/12 px-5 py-2.5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="inline-flex items-center gap-1 rounded-xl border border-sky-400/18 bg-[#060D1A] p-0.5">
              {(['all', 'high', 'medium', 'low'] as const).map((level) => (
                <button
                  key={level}
                  type="button"
                  onClick={() => setFilter(level)}
                  className={`rounded-lg px-2.5 py-1 font-mono text-[10.5px] capitalize transition-colors ${
                    filter === level
                      ? 'bg-sky-400/20 text-sky-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {level}
                </button>
              ))}
            </div>
            {onToggleAutoApproveSafe ? (
              <label className="inline-flex items-center gap-1.5 font-mono text-[10.5px] text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoApproveSafe}
                  onChange={(e) => onToggleAutoApproveSafe(e.target.checked)}
                />
                Auto-approve safe tasks
              </label>
            ) : null}
          </div>
          {entries.length > 0 ? (
            <button
              type="button"
              onClick={onClearLocal}
              className="font-mono text-[10.5px] text-slate-400 hover:text-rose-300 transition-colors"
            >
              Clear local view
            </button>
          ) : null}
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {visible.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              No recorded actions yet. Bridge calls, approvals, workflow runs, and tool checks appear here.
            </div>
          ) : (
            <div className="space-y-2">
              {visible.map((entry) => (
                <div
                  key={entry.id}
                  className="rounded-xl border border-sky-400/15 bg-[#0A1324]/75 p-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase ${
                          entry.riskLevel === 'high'
                            ? 'bg-rose-500/20 text-rose-200'
                            : entry.riskLevel === 'medium'
                              ? 'bg-amber-500/20 text-amber-200'
                              : 'bg-sky-500/15 text-sky-200'
                        }`}
                      >
                        {entry.riskLevel}
                      </span>
                      <span className="font-semibold text-slate-100">{entry.actionType}</span>
                      <span className="font-mono text-[10px] text-slate-400">
                        by {entry.actor}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 font-mono text-[10px]">
                      <span
                        className={
                          entry.approvalStatus === 'approved'
                            ? 'text-emerald-300'
                            : entry.approvalStatus === 'denied' || entry.approvalStatus === 'expired'
                              ? 'text-rose-300'
                              : 'text-slate-400'
                        }
                      >
                        {entry.approvalStatus}
                      </span>
                      <span className="text-slate-500">·</span>
                      <span className="tabular-nums text-slate-400">{entry.createdAt}</span>
                    </div>
                  </div>
                  <div className="font-mono text-[11px] text-slate-300 break-all">
                    {entry.target}
                  </div>
                  {entry.modelUsed ? (
                    <div className="mt-1 font-mono text-[10px] text-sky-300/80">
                      Model: {entry.modelUsed}
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
