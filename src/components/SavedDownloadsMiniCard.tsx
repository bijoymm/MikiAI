import { Download, FileText, FolderDown } from 'lucide-react';
import type { GeneratedFile } from '../types/miki';

interface SavedDownloadsMiniCardProps {
  files: GeneratedFile[];
  onDownloadFile: (file: GeneratedFile) => void;
  onOpenAll: () => void;
}

export function SavedDownloadsMiniCard({
  files,
  onDownloadFile,
  onOpenAll,
}: SavedDownloadsMiniCardProps) {
  return (
    <section
      data-testid="saved-downloads-mini-card"
      className="miki-panel rounded-2xl p-3 flex flex-col flex-1 min-h-[112px] overflow-hidden"
    >
      <div className="mb-2 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-1.5 min-w-0">
          <FolderDown className="h-3.5 w-3.5 text-sky-300 shrink-0" />
          <h2 className="text-sm font-semibold tracking-wide text-slate-100 truncate">
            Saved Files
          </h2>
          <span className="font-mono text-[10px] tabular-nums text-sky-300/90 shrink-0">
            ({files.length})
          </span>
        </div>
        <button
          type="button"
          onClick={onOpenAll}
          className="text-[11px] font-medium text-sky-300 hover:text-sky-200 transition-colors whitespace-nowrap shrink-0"
        >
          Open All
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto space-y-1.5 pr-0.5">
        {files.length === 0 ? (
          <div className="h-full min-h-[60px] flex flex-col items-center justify-center rounded-xl border border-dashed border-sky-400/18 bg-[#060D1A]/55 px-3 py-3 text-center">
            <FileText className="h-4 w-4 text-slate-500 mb-1" />
            <p className="text-[11px] text-slate-400">
              No saved files yet. Ask MIKI to write &amp; save to Download Card.
            </p>
          </div>
        ) : (
          files.slice(0, 6).map((file) => (
            <div
              key={file.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-sky-400/14 bg-[#0A1324]/75 px-2.5 py-1.5 hover:border-sky-400/35 transition-colors"
            >
              <div className="min-w-0">
                <div className="text-[11.5px] font-medium text-slate-100 truncate">
                  {file.filename}
                </div>
                <div className="font-mono text-[9.5px] text-slate-400 truncate">
                  {file.sourceAgent} · {file.fileExt.toUpperCase()}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onDownloadFile(file)}
                title={`Download ${file.filename}`}
                aria-label={`Download ${file.filename}`}
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-emerald-400/30 bg-emerald-500/12 text-emerald-200 hover:bg-emerald-500/22 transition-colors"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
            </div>
          ))
        )}
      </div>
    </section>
  );
}
