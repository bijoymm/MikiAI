import { AlertTriangle, Check, Clock, ShieldAlert, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ApprovalRequest } from '../types/miki';

interface ApprovalGateModalProps {
  request: ApprovalRequest | null;
  onApprove: (id: string) => void;
  onDeny: (id: string) => void;
  onExpire: (id: string) => void;
  autoApproveSafe?: boolean;
  onToggleAutoApproveSafe?: (next: boolean) => void;
}

export function ApprovalGateModal({
  request,
  onApprove,
  onDeny,
  onExpire,
  autoApproveSafe = false,
  onToggleAutoApproveSafe,
}: ApprovalGateModalProps) {
  const [remainingSec, setRemainingSec] = useState(0);

  useEffect(() => {
    if (!request) return;
    const tick = () => {
      const leftMs = Math.max(0, request.expiresAtMs - Date.now());
      setRemainingSec(Math.ceil(leftMs / 1000));
      if (leftMs <= 0) {
        onExpire(request.id);
      }
    };
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [request, onExpire]);

  if (!request || typeof document === 'undefined') return null;

  const isHigh = request.riskLevel === 'high';

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="miki-approval-gate-title"
      className="fixed inset-0 z-[140] flex items-center justify-center bg-[#020617]/85 p-4 backdrop-blur-sm"
    >
      <div
        className={`w-full max-w-lg rounded-2xl border bg-[#081121] p-5 shadow-[0_24px_80px_rgba(0,0,0,0.9)] space-y-4 ${
          isHigh ? 'border-rose-400/50' : 'border-amber-400/45'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${
                isHigh
                  ? 'border-rose-400/40 bg-rose-500/15 text-rose-300'
                  : 'border-amber-400/40 bg-amber-500/15 text-amber-200'
              }`}
            >
              {isHigh ? <ShieldAlert className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
            </div>
            <div>
              <h2 id="miki-approval-gate-title" className="text-sm font-semibold text-slate-100">
                Operator Approval Required
              </h2>
              <p className="font-mono text-[10.5px] uppercase tracking-wider text-slate-400">
                Risk: <span className={isHigh ? 'text-rose-300' : 'text-amber-300'}>{request.riskLevel}</span> · {request.actor}
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full border border-sky-400/25 bg-[#0A1324] px-2.5 py-1 font-mono text-[11px] tabular-nums text-sky-200">
            <Clock className="h-3 w-3" />
            {remainingSec}s
          </span>
        </div>

        <div className="rounded-xl border border-sky-400/18 bg-[#060D1A]/85 p-3.5 space-y-2">
          <div className="text-xs font-medium text-slate-100">{request.summary}</div>
          <div className="flex flex-col gap-1 text-[11px]">
            <div className="font-mono text-slate-400">
              Action: <span className="text-sky-200">{request.actionType}</span>
            </div>
            <div className="font-mono text-slate-400 break-all">
              Target: <span className="text-emerald-200">{request.target || '—'}</span>
            </div>
          </div>
        </div>

        <p className="text-[11px] leading-relaxed text-slate-400">
          This action is paused until you approve. If the timer expires, it is automatically denied and logged.
        </p>

        {onToggleAutoApproveSafe ? (
          <label className="flex items-center gap-2 rounded-lg border border-sky-400/15 bg-[#0A1324]/70 px-3 py-2 text-[11px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={autoApproveSafe}
              onChange={(e) => onToggleAutoApproveSafe(e.target.checked)}
              className="rounded border-sky-400/40 bg-[#060D1A]"
            />
            <span>Auto-approve safe low-risk tasks only (medium/high risk always pause)</span>
          </label>
        ) : null}

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={() => onDeny(request.id)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-400/35 bg-rose-500/12 px-4 py-2 text-xs font-semibold text-rose-200 hover:bg-rose-500/20 transition-colors"
          >
            <X className="h-3.5 w-3.5" />
            Decline
          </button>
          <button
            type="button"
            onClick={() => onApprove(request.id)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-400 px-4 py-2 text-xs font-semibold text-[#060D1A] hover:bg-emerald-300 transition-colors"
          >
            <Check className="h-3.5 w-3.5" />
            Approve &amp; Run
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
