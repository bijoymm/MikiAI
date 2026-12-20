import { Check, Code2, Copy, Download, Eye, Sparkles } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  downloadCodeSnippet,
  extractLatestCodeBlock,
  parseMessageSegments,
} from '../utils/codeBlocks';

export interface PreviewItem {
  id: string;
  title: string;
  modelUsed: string;
  timestamp: string;
  content: string;
  kind: 'code' | 'research' | 'agent';
}

interface LivePreviewPanelProps {
  item: PreviewItem | null;
  onOpenConversations?: () => void;
}

export function LivePreviewPanel({ item, onOpenConversations }: LivePreviewPanelProps) {
  const codeBlock = item ? extractLatestCodeBlock(item.content) : null;
  const isHtml =
    codeBlock !== null &&
    (codeBlock.lang === 'html' ||
      codeBlock.lang === 'htm' ||
      /<!doctype html|<html[\s>]/i.test(codeBlock.content));

  const [tab, setTab] = useState<'preview' | 'code'>(isHtml ? 'preview' : 'code');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setTab(isHtml ? 'preview' : 'code');
    setCopied(false);
  }, [item?.id, isHtml]);

  const handleCopy = () => {
    const textToCopy = codeBlock?.content ?? item?.content ?? '';
    if (!textToCopy) return;
    void navigator.clipboard?.writeText(textToCopy).catch(() => {});
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  const handleDownload = () => {
    if (codeBlock) {
      downloadCodeSnippet(codeBlock.content, isHtml ? 'html' : codeBlock.lang, 0);
    } else if (item) {
      downloadCodeSnippet(item.content, 'txt', 0);
    }
  };

  const segments = item ? parseMessageSegments(item.content) : [];

  return (
    <section
      data-testid="live-preview-panel"
      className="miki-panel rounded-2xl p-3.5 flex flex-col flex-1 min-h-[360px] overflow-hidden"
    >
      {/* Header */}
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/15 pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <Sparkles className="h-3.5 w-3.5 text-sky-300 shrink-0" />
            <h2 className="text-sm font-semibold tracking-wide text-slate-100 truncate">
              Live Preview
            </h2>
          </div>
          <p className="text-[10.5px] font-mono text-slate-400 truncate">
            {item ? `${item.title} · ${item.modelUsed}` : 'Code & live research output'}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {isHtml ? (
            <>
              <button
                type="button"
                onClick={() => setTab('preview')}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[10px] font-semibold transition-colors ${
                  tab === 'preview'
                    ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                    : 'border-sky-400/20 bg-[#0A1324] text-slate-400 hover:text-slate-200'
                }`}
              >
                <Eye className="h-3 w-3" />
                Preview
              </button>
              <button
                type="button"
                onClick={() => setTab('code')}
                className={`inline-flex items-center gap-1 rounded-md border px-2 py-1 font-mono text-[10px] font-semibold transition-colors ${
                  tab === 'code'
                    ? 'border-sky-400/50 bg-sky-500/20 text-sky-200'
                    : 'border-sky-400/20 bg-[#0A1324] text-slate-400 hover:text-slate-200'
                }`}
              >
                <Code2 className="h-3 w-3" />
                Code
              </button>
            </>
          ) : null}

          {item ? (
            <>
              <button
                type="button"
                onClick={handleCopy}
                title="Copy output"
                className="inline-flex items-center gap-1 rounded-md border border-sky-400/25 bg-[#0A1324] px-2 py-1 font-mono text-[10px] text-sky-200 hover:bg-sky-500/20 transition-colors"
              >
                {copied ? (
                  <Check className="h-3 w-3 text-emerald-300" />
                ) : (
                  <Copy className="h-3 w-3" />
                )}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                title="Download file"
                className="inline-flex items-center gap-1 rounded-md border border-sky-400/25 bg-[#0A1324] px-2 py-1 font-mono text-[10px] text-sky-200 hover:bg-sky-500/20 transition-colors"
              >
                <Download className="h-3 w-3" />
              </button>
            </>
          ) : null}
        </div>
      </div>

      {/* Body */}
      <div className="flex-1 min-h-0 flex flex-col rounded-xl border border-sky-400/18 bg-[#060D1A]/85 overflow-hidden">
        {!item ? (
          <div className="flex-1 flex flex-col items-center justify-center p-5 text-center gap-2">
            <div className="h-10 w-10 rounded-xl border border-sky-400/25 bg-sky-500/10 flex items-center justify-center">
              <Eye className="h-5 w-5 text-sky-300/80" />
            </div>
            <p className="text-xs font-medium text-slate-300">
              No live output yet
            </p>
            <p className="text-[11px] text-slate-500 max-w-[260px] leading-relaxed">
              Ask MIKI to build a login page or fetch today&apos;s news — HTML previews, code downloads, and research appear right here.
            </p>
            {onOpenConversations ? (
              <button
                type="button"
                onClick={onOpenConversations}
                className="mt-1 rounded-lg border border-sky-400/25 bg-[#0A1324] px-3 py-1 font-mono text-[10.5px] text-sky-300 hover:bg-sky-500/15 transition-colors"
              >
                Open Conversations
              </button>
            ) : null}
          </div>
        ) : isHtml && tab === 'preview' && codeBlock ? (
          <iframe
            title="MIKI Command Center Live Preview"
            srcDoc={codeBlock.content}
            sandbox="allow-forms allow-scripts"
            className="flex-1 w-full h-full bg-white"
          />
        ) : codeBlock ? (
          <pre className="flex-1 overflow-auto p-3 text-[11.5px] font-mono text-slate-200 leading-relaxed">
            <code>{codeBlock.content}</code>
          </pre>
        ) : (
          <div className="flex-1 overflow-y-auto p-3.5 space-y-2 text-xs text-slate-200 leading-relaxed">
            {segments.map((seg, idx) => (
              <p key={idx} className="whitespace-pre-wrap">
                {seg.content}
              </p>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
