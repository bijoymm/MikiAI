import {
  Bot,
  Check,
  Code2,
  Copy,
  Download,
  ExternalLink,
  Eye,
  Globe,
  Loader2,
  Newspaper,
  RefreshCw,
  Sparkles,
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
  coding: 'Coding Agent',
  research: 'Research Agent',
  browser: 'Browser Agent',
  task: 'Task Agent',
  memory: 'Memory Agent',
  system: 'System Agent',
  app: 'App Control',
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
  onOpenConversations,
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
    if (codeBlock) {
      downloadCodeSnippet(codeBlock.content, isHtml ? 'html' : codeBlock.lang, 0);
    } else if (item) {
      downloadCodeSnippet(item.content, 'txt', 0);
    }
  };

  const segments = item ? parseMessageSegments(item.content) : [];
  const isWorking = item?.status === 'working';

  return (
    <section
      data-testid="live-preview-panel"
      className="miki-panel rounded-2xl p-3.5 flex flex-col flex-1 min-h-0 overflow-hidden"
    >
      {/* Top Header */}
      <div className="mb-2 shrink-0 flex flex-wrap items-center justify-between gap-2 border-b border-sky-400/15 pb-2">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            {isWorking ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-300 shrink-0" />
            ) : (
              <Sparkles className="h-3.5 w-3.5 text-sky-300 shrink-0" />
            )}
            <h2 className="text-sm font-semibold tracking-wide text-slate-100 truncate">
              Agent Live Preview
            </h2>
            {item?.agent ? (
              <span className="rounded-md border border-sky-400/30 bg-sky-500/12 px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-sky-200 whitespace-nowrap">
                {AGENT_BADGE[item.agent]}
              </span>
            ) : null}
          </div>
          <p className="text-[10.5px] font-mono text-slate-400 truncate mt-0.5">
            {item
              ? `${item.title} · ${item.modelUsed}`
              : 'Live output for Research, Coding, Browser, Task & System agents'}
          </p>
        </div>

        {/* Actions + Quick Zero-PC Live News / Social Buttons */}
        <div className="flex items-center gap-1 shrink-0 flex-wrap">
          {onQuickFetchNews ? (
            <button
              type="button"
              onClick={onQuickFetchNews}
              title="Fetch today's BD & International newspaper headlines (no PC needed)"
              className="inline-flex items-center gap-1 rounded-md border border-emerald-400/30 bg-emerald-500/12 px-2 py-1 font-mono text-[10px] font-semibold text-emerald-200 hover:bg-emerald-500/22 transition-colors whitespace-nowrap"
            >
              <Newspaper className="h-3 w-3" />
              News
            </button>
          ) : null}
          {onQuickFetchSocial ? (
            <button
              type="button"
              onClick={onQuickFetchSocial}
              title="Fetch trending topics from FB, X, LinkedIn, TikTok & IG (no PC needed)"
              className="inline-flex items-center gap-1 rounded-md border border-sky-400/30 bg-sky-500/12 px-2 py-1 font-mono text-[10px] font-semibold text-sky-200 hover:bg-sky-500/22 transition-colors whitespace-nowrap"
            >
              <TrendingUp className="h-3 w-3" />
              Social
            </button>
          ) : null}

          {onRefreshCurrent && !isWorking ? (
            <button
              type="button"
              onClick={onRefreshCurrent}
              title="Refresh live headlines"
              className="inline-flex items-center gap-1 rounded-md border border-sky-400/25 bg-[#0A1324] px-2 py-1 font-mono text-[10px] text-sky-200 hover:bg-sky-500/20 transition-colors"
            >
              <RefreshCw className="h-3 w-3" />
            </button>
          ) : null}

          {isHtml && !isWorking ? (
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

          {item && !isWorking ? (
            <>
              <button
                type="button"
                onClick={handleCopy}
                title="Copy output"
                className="inline-flex items-center gap-1 rounded-md border border-sky-400/25 bg-[#0A1324] px-2 py-1 font-mono text-[10px] text-sky-200 hover:bg-sky-500/20 transition-colors"
              >
                {copied ? <Check className="h-3 w-3 text-emerald-300" /> : <Copy className="h-3 w-3" />}
              </button>
              <button
                type="button"
                onClick={handleDownload}
                title="Download file"
                className="inline-flex items-center gap-1 rounded-md border border-sky-400/25 bg-[#0A1324] px-2 py-1 font-mono text-[10px] text-sky-200 hover:bg-sky-500/20 transition-colors"
              >
                <Download className="h-3 w-3" />
              </button>
              {onClearPreview ? (
                <button
                  type="button"
                  onClick={onClearPreview}
                  title="Clear Agent Live Preview"
                  aria-label="Clear Agent Live Preview"
                  className="inline-flex items-center gap-1 rounded-md border border-rose-400/25 bg-[#0A1324] px-2 py-1 font-mono text-[10px] text-rose-200 hover:bg-rose-500/20 transition-colors"
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              ) : null}
            </>
          ) : null}
        </div>
      </div>

      {/* Newspaper & Social Category Quick-Fetch Chips */}
      {onQuickFetchCategory ? (
        <div className="mb-2 shrink-0 flex items-center gap-1 overflow-x-auto pb-0.5">
          {TREND_CATEGORIES.map((cat) => {
            const active = item?.category === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => onQuickFetchCategory(cat.id)}
                title={`${cat.label} (${cat.labelBn})`}
                className={`shrink-0 rounded-md border px-2 py-0.5 font-mono text-[9.5px] font-semibold transition-colors whitespace-nowrap ${
                  active
                    ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-100'
                    : 'border-sky-400/18 bg-[#0A1324]/75 text-slate-300 hover:border-sky-400/40 hover:text-sky-100'
                }`}
              >
                {cat.label}
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Recent Multi-Agent Preview History Switcher */}
      {history.length > 1 && onSelectHistoryItem ? (
        <div className="mb-2 shrink-0 flex items-center gap-1.5 overflow-x-auto pb-0.5">
          {history.slice(0, 6).map((h) => {
            const selected = item?.id === h.id;
            return (
              <button
                key={h.id}
                type="button"
                onClick={() => onSelectHistoryItem(h)}
                className={`shrink-0 inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[9.5px] transition-colors ${
                  selected
                    ? 'border-sky-400/50 bg-sky-500/20 text-sky-100'
                    : 'border-sky-400/15 bg-[#0A1324]/70 text-slate-400 hover:text-slate-200'
                }`}
              >
                <Bot className="h-2.5 w-2.5" />
                <span className="max-w-[110px] truncate">{h.title}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Main Preview Body */}
      <div className="flex-1 min-h-0 flex flex-col rounded-xl border border-sky-400/18 bg-[#060D1A]/85 overflow-hidden">
        {!item ? (
          <div className="flex-1 flex flex-col items-center justify-center p-5 text-center gap-2.5">
            <div className="h-11 w-11 rounded-xl border border-sky-400/25 bg-sky-500/10 flex items-center justify-center">
              <Eye className="h-5 w-5 text-sky-300/85" />
            </div>
            <p className="text-xs font-semibold text-slate-200">
              All Agents Stream Their Work Here
            </p>
            <p className="text-[11px] text-slate-400 max-w-[390px] leading-relaxed">
              Live BD &amp; International newspapers (Prothom Alo, Daily Star, Kaler Kantho, Jugantor, BBC, Reuters, Al Jazeera, CNN, Guardian) across Politics, Economy, Sports, Tech, Entertainment, Cyber &amp; Social Trends — plus live code previews.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2 mt-1">
              {onQuickFetchNews ? (
                <button
                  type="button"
                  onClick={onQuickFetchNews}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-3 py-1.5 font-mono text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors"
                >
                  <Newspaper className="h-3.5 w-3.5" />
                  Load BD &amp; Intl News
                </button>
              ) : null}
              {onQuickFetchSocial ? (
                <button
                  type="button"
                  onClick={onQuickFetchSocial}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-sky-400/35 bg-sky-500/15 px-3 py-1.5 font-mono text-[11px] font-semibold text-sky-200 hover:bg-sky-500/25 transition-colors"
                >
                  <TrendingUp className="h-3.5 w-3.5" />
                  Load Social Trends
                </button>
              ) : null}
              {onOpenConversations ? (
                <button
                  type="button"
                  onClick={onOpenConversations}
                  className="rounded-lg border border-sky-400/20 bg-[#0A1324] px-3 py-1.5 font-mono text-[11px] text-slate-300 hover:text-sky-200 transition-colors"
                >
                  Conversations
                </button>
              ) : null}
            </div>
          </div>
        ) : isWorking ? (
          <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
            <div className="relative flex h-12 w-12 items-center justify-center rounded-full border border-emerald-400/40 bg-emerald-500/12">
              <Loader2 className="h-6 w-6 animate-spin text-emerald-300" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-100">
                {item.agent ? `${AGENT_BADGE[item.agent]} Working...` : 'Processing...'}
              </p>
              <p className="mt-1 text-xs text-slate-400 max-w-sm">
                {item.content || item.title}
              </p>
            </div>
            <span className="font-mono text-[10px] text-sky-300/90">
              {item.modelUsed}
            </span>
          </div>
        ) : item.items && item.items.length > 0 ? (
          <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2">
            {item.items.map((trend) => (
              <a
                key={trend.id}
                href={trend.url}
                target="_blank"
                rel="noopener noreferrer"
                className="group block rounded-xl border border-sky-400/16 bg-[#0B1528]/85 p-3 hover:border-sky-400/40 transition-colors"
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <div className="flex items-center gap-1.5 flex-wrap min-w-0">
                    <span
                      className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${PLATFORM_STYLE[trend.platform]}`}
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
                    {trend.category && trend.category !== 'all' ? (
                      <span className="rounded border border-slate-500/30 bg-slate-500/10 px-1.5 py-0.5 font-mono text-[9px] uppercase text-slate-300">
                        {trend.category}
                      </span>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-400 shrink-0">
                    {trend.publishedAt ? <span>{trend.publishedAt}</span> : null}
                    <ExternalLink className="h-3 w-3 opacity-60 group-hover:opacity-100 group-hover:text-sky-300" />
                  </div>
                </div>
                <h3 className="text-xs font-semibold text-slate-100 group-hover:text-sky-200 leading-snug">
                  {trend.title}
                </h3>
                <p className="mt-1 text-[11px] text-slate-400 leading-relaxed line-clamp-2">
                  {trend.summary}
                </p>
              </a>
            ))}
          </div>
        ) : item.kind === 'browser' && item.url ? (
          <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
            <div className="shrink-0 flex items-center justify-between gap-2 border-b border-sky-400/15 bg-[#0B1528] px-3 py-2">
              <div className="flex items-center gap-2 min-w-0">
                <Globe className="h-3.5 w-3.5 text-sky-300 shrink-0" />
                <span className="font-mono text-[11px] text-slate-200 truncate">
                  {item.url}
                </span>
              </div>
              <a
                href={item.url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded border border-sky-400/30 bg-sky-500/15 px-2 py-0.5 font-mono text-[10px] text-sky-200 hover:bg-sky-500/25 shrink-0"
              >
                Open
                <ExternalLink className="h-2.5 w-2.5" />
              </a>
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
            {item.kind === 'research' && (onRefreshCurrent || onQuickFetchNews) ? (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={onRefreshCurrent ?? onQuickFetchNews}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-400/35 bg-emerald-500/15 px-3 py-1.5 font-mono text-[11px] font-semibold text-emerald-200 hover:bg-emerald-500/25 transition-colors"
                >
                  <RefreshCw className="h-3 w-3" />
                  Retry Live Headlines
                </button>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </section>
  );
}
