import { Download, FileCode2, FileSpreadsheet, FileText, FolderDown, Trash2, X } from 'lucide-react';
import { createPortal } from 'react-dom';
import { formatBytes, triggerArtifactDownload } from '../services/fileArtifacts';
import type { SyncState } from '../services/supabaseStore';
import type { GeneratedFile } from '../types/miki';

interface FileDownloadsCardProps {
  open: boolean;
  files: GeneratedFile[];
  syncState: SyncState;
  onClose: () => void;
  onDeleteFile: (id: string) => void;
}

function fileIcon(ext: string) {
  if (ext === 'csv' || ext === 'json') return FileSpreadsheet;
  if (ext === 'html' || ext === 'htm' || ext === 'js' || ext === 'ts' || ext === 'py') {
    return FileCode2;
  }
  return FileText;
}

export function FileDownloadsCard({
  open,
  files,
  syncState,
  onClose,
  onDeleteFile,
}: FileDownloadsCardProps) {
  if (!open || typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-[#020617]/80 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="file-downloads-title"
    >
      <div className="miki-panel flex max-h-[84vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-sky-400/35 shadow-[0_24px_80px_rgba(2,8,23,0.9)]">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-sky-400/18 px-5 py-3.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-sky-400/35 bg-sky-400/12 text-sky-300">
              <FolderDown className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <h2 id="file-downloads-title" className="text-sm font-semibold text-slate-100 truncate">
                Generated Files & Downloads
              </h2>
              <p className="text-[11px] font-mono text-slate-400 truncate">
                {files.length} file{files.length === 1 ? '' : 's'} ·{' '}
                {syncState === 'synced' ? 'Supabase Synced' : 'Local Browser Vault'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close File Downloads"
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-sky-400/20 text-slate-300 hover:bg-slate-800 hover:text-sky-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
          {files.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-12 text-center">
              <FolderDown className="h-9 w-9 text-sky-400/45 mb-3" />
              <p className="text-sm font-medium text-slate-200">No downloadable files yet</p>
              <p className="mt-1 max-w-sm text-xs text-slate-400 leading-relaxed">
                Fetch live news, scrape a page, or generate a report/code block, then save it as CSV, JSON, MD, TXT, or HTML to download anytime from here.
              </p>
            </div>
          ) : (
            files.map((file) => {
              const Icon = fileIcon(file.fileExt);
              return (
                <article
                  key={file.id}
                  className="flex items-center justify-between gap-3 rounded-xl border border-sky-400/18 bg-[#0A1324]/85 px-4 py-3 hover:border-sky-400/40 transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-sky-400/25 bg-[#060D1A] text-sky-300">
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="truncate text-xs font-semibold text-slate-100">
                          {file.filename}
                        </span>
                        <span className="shrink-0 font-mono text-[9.5px] uppercase text-sky-300">
                          {file.fileExt}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-slate-400">
                        {file.summary}
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 font-mono text-[10px] text-slate-500">
                        <span>{formatBytes(file.sizeBytes)}</span>
                        <span>· {file.sourceAgent}</span>
                        <span>· {file.createdAt}</span>
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => triggerArtifactDownload(file)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-500/15 px-3 py-1.5 font-mono text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteFile(file.id)}
                      aria-label={`Delete ${file.filename}`}
                      className="rounded-lg border border-rose-400/20 p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-200 transition-colors"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </article>
              );
            })
          )}
        </div>
      </div>
    </div>,
    document.body
  );
}
