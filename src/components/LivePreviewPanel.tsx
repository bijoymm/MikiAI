import {
  Bot,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  FolderDown,
  Globe,
  Loader2,
  Newspaper,
  RefreshCw,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import type { MikiAgentId } from '../services/agentDispatcher';
import {
  TREND_CATEGORIES,
  type TrendCategory,
  type TrendEdition,
  type TrendItem,
  type TrendPlatform,
} from '../services/liveTrends';
import { sanitizeExternalUrl } from '../services/security';
import {
  downloadCodeSnippet,
  extractLatestCodeBlock,
  parseMessageSegments,
} from '../utils/codeBlocks';

export interface PreviewItem {
  id: string;
  title: string;
  agent?: MikiAgentId;
  modelUsed: string;
  timestamp: string;
  content: string;
  kind: 'code' | 'research' | 'browser' | 'agent';
  status?: 'working' | 'done' | 'error';
  url?: string;
  items?: TrendItem[];
  category?: TrendCategory;
}

interface LivePreviewPanelProps {
  item: PreviewItem | null;
  history?: PreviewItem[];
  onSelectHistoryItem?: (item: PreviewItem) => void;
  onQuickFetchNews?: () => void;
  onQuickFetchSocial?: () => void;
  onQuickFetchCategory?: (category: TrendCategory) => void;
  onRefreshCurrent?: () => void;
  onClearPreview?: () => void;
  onOpenConversations?: () => void;
  onSaveToFiles?: (item: PreviewItem, format: 'csv' | 'md' | 'txt' | 'html' | 'json') => void;
  onOpenDownloads?: () => void;
  downloadCount?: number;
}

const PLATFORM_STYLE: Record<TrendPlatform, string> = {
  Facebook: 'border-blue-400/35 bg-blue-500/15 text-blue-200',
  'X / Twitter': 'border-slate-300/35 bg-slate-500/20 text-slate-100',
  LinkedIn: 'border-sky-400/35 bg-sky-500/15 text-sky-200',
  TikTok: 'border-pink-400/35 bg-pink-500/15 text-pink-200',
  Instagram: 'border-fuchsia-400/35 bg-fuchsia-500/15 text-fuchsia-200',
  'Google News': 'border-emerald-400/35 bg-emerald-500/15 text-emerald-200',
  'Prothom Alo': 'border-rose-400/35 bg-rose-500/15 text-rose-200',
  'The Daily Star': 'border-cyan-400/35 bg-cyan-500/15 text-cyan-200',
  'Kaler Kantho': 'border-orange-400/35 bg-orange-500/15 text-orange-200',
  Jugantor: 'border-amber-400/35 bg-amber-500/15 text-amber-200',
  BDNews24: 'border-teal-400/35 bg-teal-500/15 text-teal-200',
  BBC: 'border-red-400/35 bg-red-500/15 text-red-200',
  Reuters: 'border-amber-300/35 bg-amber-500/15 text-amber-100',
  'Al Jazeera': 'border-yellow-400/35 bg-yellow-500/15 text-yellow-200',
  CNN: 'border-rose-500/35 bg-rose-600/15 text-rose-100',
  'The Guardian': 'border-indigo-400/35 bg-indigo-500/15 text-indigo-200',
  BleepingComputer: 'border-red-400/35 bg-red-500/15 text-red-200',
  'The Hacker News': 'border-amber-400/35 bg-amber-500/15 text-amber-200',
  KrebsOnSecurity: 'border-purple-400/35 bg-purple-500/15 text-purple-200',
  'Hacker News': 'border-amber-400/35 bg-amber-500/15 text-amber-200',
  Web: 'border-cyan-400/35 bg-cyan-500/15 text-cyan-200',
};

const EDITION_STYLE: Record<TrendEdition, string> = {
  BD: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-200',
  International: 'border-sky-400/30 bg-sky-500/10 text-sky-200',
  Social: 'border-fuchsia-400/30 bg-fuchsia-500/10 text-fuchsia-200',
};

const AGENT_BADGE: Record<MikiAgentId, string> = {
  coding: 'CODING',
  research: 'RESEARCH',
  browser: 'BROWSER',
  task: 'TASK',
  memory: 'MEMORY',
  system: 'SYSTEM',
  app: 'APP',
};

export function LivePreviewPanel({
  item,
  history = [],
  onSelectHistoryItem,
  onQuickFetchNews,
  onQuickFetchSocial,
  onQuickFetchCategory,
  onRefreshCurrent,
  onClearPreview,
  onSaveToFiles,
  onOpenDownloads,
  downloadCount = 0,
}: LivePreviewPanelProps) {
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
    if (!item) return;
    if (onSaveToFiles) {
      if (item.items && item.items.length > 0) {
        onSaveToFiles(item, 'csv');
      } else if (isHtml) {
        onSaveToFiles(item, 'html');
      } else {
        onSaveToFiles(item, 'md');
      }
      return;
    }
    if (codeBlock) {
      downloadCodeSnippet(codeBlock.content, isHtml ? 'html' : codeBlock.lang, 0);
    } else {
      downloadCodeSnippet(item.content, 'txt', 0);
    }
  };

  const segments = item ? parseMessageSegments(item.content) : [];
  const isWorking = item?.status === 'working';
  const hasTrends = Boolean(item?.items && item.items.length > 0);

  return (
    <section
      data-testid="live-preview-panel"
      className="miki-panel rounded-2xl p-3 flex flex-col flex-1 min-h-0 overflow-hidden"
    >
      {/* Minimal Jarvis HUD Header */}
      <div className="mb-2 shrink-0 flex items-center justify-between gap-2 border-b border-sky-400/15 pb-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`h-2 w-2 rounded-full shrink-0 ${
              isWorking
                ? 'bg-emerald-400 animate-pulse'
                : item
                  ? 'bg-sky-400 shadow-[0_0_8px_rgba(56,189,248,0.8)]'
                  : 'bg-sky-400/35'
            }`}
          />
          <h2 className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-sky-200 truncate">
            {item?.agent ? AGENT_BADGE[item.agent] : 'LIVE PREVIEW'}
          </h2>
          {item ? (
            <span className="hidden sm:inline text-[11px] text-slate-400 truncate max-w-[200px]">
              {item.title}
            </span>
          ) : null}
        </div>

        {/* Compact Action Controls */}
        <div className="flex items-center gap-1 shrink-0">
          {onQuickFetchNews ? (
            <button
              type="button"
              onClick={onQuickFetchNews}
              title="Live News"
              className="inline-flex items-center gap-1 rounded-md border border-emerald-400/25 bg-emerald-500/10 px-2 py-1 font-mono text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/20 transition-colors"
            >
              <Newspaper className="h-3 w-3" />
              News
            </button>
          ) : null}
          {onQuickFetchSocial ? (
            <button
              type="button"
              onClick={onQuickFetchSocial}
              title="Social Trends"
              className="inline-flex items-center gap-1 rounded-md border border-sky-400/25 bg-sky-500/10 px-2 py-1 font-mono text-[10px] font-semibold text-sky-200 hover:bg-sky-500/20 transition-colors"
            >
              <TrendingUp className="h-3 w-3" />
              Social
            </button>
          ) : null}

          {onOpenDownloads ? (
            <button
              type="button"
              onClick={onOpenDownloads}
              title="Open File Downloads Card"
              className="inline-flex items-center gap-1 rounded-md border border-sky-400/25 bg-[#0A1324] px-2 py-1 font-mono text-[10px] text-sky-200 hover:bg-sky-500/20 transition-colors"
            >
              <FolderDown className="h-3 w-3" />
              <span>{downloadCount}</span>
            </button>
          ) : null}

          {isHtml && !isWorking ? (
            <button
              type="button"
              onClick={() => setTab((t) => (t === 'preview' ? 'code' : 'preview'))}
              title={tab === 'preview' ? 'Show code' : 'Show HTML preview'}
              className="inline-flex items-center gap-1 rounded-md border border-sky-400/25 bg-[#0A1324] px-2 py-1 font-mono text-[10px] text-sky-200 hover:bg-sky-500/20"
            >
              {tab === 'preview' ? <Code2 className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
            </button>
          ) : null}

          {item && !isWorking ? (
            <>
              {onRefreshCurrent && hasTrends ? (
                <button
                  type="button"
                  onClick={onRefreshCurrent}
                  title="Refresh"
                  className="inline-flex items-center rounded-md border border-sky-400/20 bg-[#0A1324] p-1 text-slate-300 hover:text-sky-200 hover:bg-sky-500/15"
                >
                  <RefreshCw className="h-3 w-3" />
                </button>
              ) : null}
              <button
                type="button"
                onClick={handleCopy}
                title="Copy"
                className="inline-flex items-center rounded-md border border-sky-400/20 bg-[#0A1324] p-1 text-slate-300 hover:text-sky-200 hover:bg-sky-500/15"
              >
                {copied ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                title={hasTrends ? 'Save CSV to Files & Download' : 'Save to Files & Download'}
                className="inline-flex items-center gap-1 rounded-md border border-emerald-400/30 bg-emerald-500/12 px-1.5 py-1 font-mono text-[10px] text-emerald-200 hover:bg-emerald-500/22"
              >
                <Download className="h-3 w-3" />
                <span className="hidden sm:inline">{hasTrends ? 'CSV' : 'Save'}</span>
              </button>
              {onClearPreview ? (
                <button
                  type="button"
                  onClick={onClearPreview}
                  title="Clear preview"
                  aria-label="Clear Agent Live Preview"
                  className="inline-flex items-center rounded-md border border-rose-400/25 bg-[#0A1324] p-1 text-rose-200 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      {/* Category Chips (shown only when actively browsing trends/news) */}
      {item && hasTrends && onQuickFetchCategory ? (
        <div className="mb-2 shrink-0 flex items-center gap-1 overflow-x-auto pb-0.5">
          {TREND_CATEGORIES.map((cat) => {
            const active = item?.category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onQuickFetchCategory(cat.id)}
                className={`shrink-0 rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-100'
                    : 'border-sky-400/15 bg-[#0A1324]/70 text-slate-400 hover:text-sky-100'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Compact History Tabs (only when multiple outputs exist) */}
      {history.length > 1 && onSelectHistoryItem ? (
        <div className="mb-2 shrink-0 flex items-center gap-1 overflow-x-auto pb-0.5">
          {history.slice(0, 5).map((h) => (
            <button
              key={h.id}
              type="button"
              onClick={() => onSelectHistoryItem(h)}
              className={`shrink-0 inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9px] transition-colors ${
                item?.id === h.id
                  ? 'border-sky-400/50 bg-sky-500/20 text-sky-100'
                  : 'border-sky-400/12 bg-[#0A1324]/60 text-slate-400 hover:text-slate-200'
              }`}
            >
              <Bot className="h-2.5 w-2.5" />
              <span className="max-w-[96px] truncate">{h.title}</span>
            </button>
          ))}
        </div>
      ) : null}

      {/* Main Clean Jarvis Viewport */}
      <div className="relative flex-1 min-h-0 flex flex-col rounded-xl border border-sky-400/18 bg-[#050B16]/90 overflow-hidden">
        {/* Subtle Corner HUD Brackets */}
        <span aria-hidden="true" className="pointer-events-none absolute top-1.5 left-1.5 h-2.5 w-2.5 border-t border-l border-sky-400/45 z-10" />
        <span aria-hidden="true" className="pointer-events-none absolute top-1.5 right-1.5 h-2.5 w-2.5 border-t border-r border-sky-400/45 z-10" />
        <span aria-hidden="true" className="pointer-events-none absolute bottom-1.5 left-1.5 h-2.5 w-2.5 border-b border-l border-sky-400/45 z-10" />
        <span aria-hidden="true" className="pointer-events-none absolute bottom-1.5 right-1.5 h-2.5 w-2.5 border-b border-r border-sky-400/45 z-10" />

        {!item ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3">
            <div className="relative flex h-12 w-12 items-center justify-center rounded-full border border-sky-400/30 bg-sky-500/8">
              <span className="h-3 w-3 rounded-full bg-sky-400/75 shadow-[0_0_16px_rgba(56,189,248,0.85)]" />
              <span className="absolute inset-0 rounded-full border border-dashed border-sky-400/30 animate-miki-spin" />
            </div>
            <div className="font-mono text-[11px] uppercase tracking-[0.26em] text-sky-300/80">
              Standby
            </div>
          </div>
        ) : isWorking ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <Loader2 className="h-7 w-7 animate-spin text-emerald-300" />
            <div className="font-mono text-[11px] uppercase tracking-[0.2em] text-emerald-200">
              {item.agent ? `${AGENT_BADGE[item.agent]} · ACTIVE` : 'PROCESSING'}
            </div>
          </div>
        ) : item.items && item.items.length > 0 ? (
          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
            {item.items.map((trend) => {
              const safeHref = sanitizeExternalUrl(trend.url);
              if (!safeHref) return null;
              return (
              <a
                key={trend.id}
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="group block rounded-lg border border-sky-400/14 bg-[#0A1324]/80 p-2.5 hover:border-sky-400/40 transition-colors"
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${PLATFORM_STYLE[trend.platform]}`}
                    >
                      {trend.platform}
                    </span>
                    {trend.edition ? (
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${EDITION_STYLE[trend.edition]}`}
                      >
                        {trend.edition === 'International' ? 'INTL' : trend.edition.toUpperCase()}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1 text-[10px] font-mono text-slate-400 shrink-0">
                    {trend.publishedAt ? <span>{trend.publishedAt}</span> : null}
                    <ExternalLink className="h-3 w-3 opacity-60 group-hover:opacity-100 group-hover:text-sky-300" />
                  </div>
                </div>
                <h3 className="text-xs font-semibold text-slate-100 group-hover:text-sky-200 leading-snug">
                  {trend.title}
                </h3>
              </a>
              );
            })}
          </div>
        ) : item.kind === 'browser' && item.url ? (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="shrink-0 flex items-center justify-between gap-2 border-b border-sky-400/15 bg-[#0B1528] px-3 py-1.5">
              <div className="flex items-center gap-2 min-w-0">
                <Globe className="h-3.5 w-3.5 text-sky-300 shrink-0" />
                <span className="font-mono text-[10.5px] text-slate-200 truncate">
                  {item.url}
                </span>
              </div>
              {sanitizeExternalUrl(item.url) ? (
                <a
                  href={sanitizeExternalUrl(item.url)!}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded border border-sky-400/30 bg-sky-500/15 px-2 py-0.5 font-mono text-[10px] text-sky-200 hover:bg-sky-500/25 shrink-0"
                >
                  Open
                  <ExternalLink className="h-2.5 w-2.5" />
                </a>
              ) : null}
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 text-xs text-slate-200 leading-relaxed whitespace-pre-wrap">
              {item.content}
            </div>
          </div>
        ) : isHtml && tab === 'preview' && codeBlock ? (
          <iframe
            title="MIKI Command Center Live Preview"
            srcDoc={codeBlock.content}
            sandbox="allow-forms allow-scripts"
            className="flex-1 min-h-0 w-full h-full bg-white"
          />
        ) : codeBlock ? (
          <pre className="flex-1 min-h-0 overflow-auto p-3 text-[11.5px] font-mono text-slate-200 leading-relaxed">
            <code>{codeBlock.content}</code>
          </pre>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto p-3.5 space-y-2 text-xs text-slate-200 leading-relaxed">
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
