export interface MessageSegment {
  type: 'text' | 'code';
  lang?: string;
  content: string;
}

export const CODE_EXT_BY_LANG: Record<string, string> = {
  html: 'html',
  htm: 'html',
  css: 'css',
  js: 'js',
  javascript: 'js',
  ts: 'ts',
  typescript: 'ts',
  tsx: 'tsx',
  jsx: 'jsx',
  py: 'py',
  python: 'py',
  json: 'json',
  sql: 'sql',
  sh: 'sh',
  bash: 'sh',
};

export function parseMessageSegments(text: string): MessageSegment[] {
  const regex = /```([a-zA-Z0-9_-]*)\n([\s\S]*?)```/g;
  const segments: MessageSegment[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      const leading = text.slice(lastIndex, match.index).trim();
      if (leading) segments.push({ type: 'text', content: leading });
    }
    segments.push({
      type: 'code',
      lang: (match[1] || 'txt').toLowerCase(),
      content: match[2].trimEnd(),
    });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < text.length) {
    const trailing = text.slice(lastIndex).trim();
    if (trailing) segments.push({ type: 'text', content: trailing });
  }

  return segments.length > 0 ? segments : [{ type: 'text', content: text }];
}

export function extractLatestCodeBlock(
  text: string
): { lang: string; content: string } | null {
  const segments = parseMessageSegments(text);
  for (let i = segments.length - 1; i >= 0; i -= 1) {
    if (segments[i].type === 'code') {
      return {
        lang: segments[i].lang || 'txt',
        content: segments[i].content,
      };
    }
  }
  return null;
}

export function downloadCodeSnippet(code: string, lang: string, index: number = 0) {
  const ext = CODE_EXT_BY_LANG[lang] ?? 'txt';
  const fileName = `miki-generated-${index + 1}.${ext}`;
  const blob = new Blob([code], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
