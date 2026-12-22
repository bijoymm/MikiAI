/**
 * MIKI Downloadable File Artifacts Service
 * ----------------------------------------
 * Converts live research, scraped headlines, reports, and generated code into
 * real downloadable artifacts (CSV, JSON, MD, TXT, HTML) stored in the
 * File Downloads Center (Supabase-synced with localStorage fallback).
 */

import type { GeneratedFile } from '../types/miki';
import type { TrendItem } from './liveTrends';
import { sanitizeFilename } from './security';

export const STORAGE_KEY_GENERATED_FILES = 'miki.generatedFiles.v1';
export const MAX_LOCAL_FILES = 30;

function computeByteSize(text: string): number {
  try {
    return new TextEncoder().encode(text).byteLength;
  } catch {
    return text.length;
  }
}

/**
 * Escapes CSV cell values and prefixes formula-like leading chars so spreadsheet
 * apps do not execute untrusted scraped content as formulas.
 */
export function escapeCsvCell(value: string): string {
  const raw = String(value ?? '');
  const safe = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  const escaped = safe.replace(/"/g, '""');
  return `"${escaped}"`;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function slugifyFilenameBase(title: string): string {
  const cleaned = title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return cleaned || 'miki-export';
}

export function createTextArtifact(params: {
  title: string;
  contentText: string;
  fileExt: 'txt' | 'md' | 'json' | 'csv' | 'html' | string;
  sourceAgent: string;
  summary?: string;
}): GeneratedFile {
  const ext = params.fileExt.replace(/^\./, '').toLowerCase() || 'txt';
  const mimeByExt: Record<string, string> = {
    csv: 'text/csv;charset=utf-8',
    json: 'application/json;charset=utf-8',
    md: 'text/markdown;charset=utf-8',
    html: 'text/html;charset=utf-8',
    htm: 'text/html;charset=utf-8',
    txt: 'text/plain;charset=utf-8',
    js: 'text/javascript;charset=utf-8',
    ts: 'text/plain;charset=utf-8',
    py: 'text/x-python;charset=utf-8',
    sql: 'text/plain;charset=utf-8',
  };
  const base = slugifyFilenameBase(params.title);
  const stamp = new Date().toISOString().slice(0, 10);
  const filename = sanitizeFilename(`${base}-${stamp}.${ext}`, `miki-export.${ext}`);
  const contentText = params.contentText ?? '';
  return {
    id: `file-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    filename,
    mimeType: mimeByExt[ext] ?? 'text/plain;charset=utf-8',
    fileExt: ext,
    sourceAgent: params.sourceAgent,
    summary: params.summary?.trim() || `${ext.toUpperCase()} export from ${params.sourceAgent}`,
    contentText,
    sizeBytes: computeByteSize(contentText),
    createdAt: new Date().toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }),
    storageBackend: 'local',
  };
}

export function buildTrendsCsv(items: TrendItem[]): string {
  const header = ['Platform', 'Edition', 'Category', 'Title', 'Summary', 'Published', 'URL']
    .map(escapeCsvCell)
    .join(',');
  const rows = items.map((item) =>
    [
      item.platform,
      item.edition ?? '',
      item.category ?? '',
      item.title,
      item.summary,
      item.publishedAt ?? '',
      item.url,
    ]
      .map(escapeCsvCell)
      .join(',')
  );
  return [header, ...rows].join('\n');
}

export function buildTrendsMarkdown(title: string, items: TrendItem[]): string {
  const lines = [`# ${title}`, '', `_Exported ${new Date().toISOString()}_`, ''];
  items.forEach((item, idx) => {
    lines.push(
      `## ${idx + 1}. ${item.title}`,
      `- **Source:** ${item.platform}${item.edition ? ` (${item.edition})` : ''}${item.publishedAt ? ` · ${item.publishedAt}` : ''}`,
      `- **Link:** ${item.url}`,
      item.summary ? `- **Summary:** ${item.summary}` : '',
      ''
    );
  });
  return lines.filter((line, idx, arr) => !(line === '' && arr[idx - 1] === '')).join('\n');
}

export function triggerArtifactDownload(file: GeneratedFile): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([file.contentText], { type: file.mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = sanitizeFilename(file.filename, `miki-export.${file.fileExt || 'txt'}`);
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function loadLocalGeneratedFiles(): GeneratedFile[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_GENERATED_FILES);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, MAX_LOCAL_FILES) as GeneratedFile[];
  } catch {
    return [];
  }
}

export function saveLocalGeneratedFiles(files: GeneratedFile[]): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY_GENERATED_FILES,
      JSON.stringify(files.slice(0, MAX_LOCAL_FILES))
    );
  } catch {
    // Ignore storage quota errors
  }
}
