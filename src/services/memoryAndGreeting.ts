import type { MemoryEntry } from '../types/miki';

export interface ParsedMemorySave {
  title: string;
  content: string;
  category: MemoryEntry['category'];
}

/**
 * Generates a warm, time-of-day Bengali startup greeting for Boss.
 */
export function buildStartupGreeting(operatorName?: string, now: Date = new Date()): string {
  const hour = now.getHours();
  const cleanName = (operatorName || '').trim();
  const address = cleanName && cleanName.toLowerCase() !== 'operator' ? `বস ${cleanName}` : 'বস';

  if (hour >= 5 && hour < 12) {
    return `সুপ্রভাত ${address}! আমি মিকি — আজ আপনার কোন কাজে সাহায্য করতে পারি?`;
  }
  if (hour >= 12 && hour < 17) {
    return `শুভ দুপুর ${address}! মিকি প্রস্তুত — বলুন আজ কী কাজ করব?`;
  }
  if (hour >= 17 && hour < 21) {
    return `শুভ সন্ধ্যা ${address}! আমি মিকি, আপনার কমান্ডের জন্য প্রস্তুত।`;
  }
  return `হ্যালো ${address}! রাত জেগে কাজ করছেন? মিকি সাথেই আছে, বলুন কী করতে হবে।`;
}

/**
 * Detects explicit requests to save a personal fact, website URL, preference,
 * or note into MIKI's permanent memory (Bengali, Banglish, and English).
 */
export function detectMemorySaveIntent(rawText: string): ParsedMemorySave | null {
  const text = String(rawText ?? '').trim();
  if (!text || text.length < 4) return null;

  // Don't hijack questions asking to recall something from memory
  if (
    /[?？]$/.test(text) ||
    /\b(what\s+is|tell\s+me|do\s+you\s+remember|recall|ki\s+chilo|mone\s+ache)\b|কী\s*ছিল|মনে\s*আছে|কী\s*জানো/i.test(
      text
    )
  ) {
    return null;
  }

  let extracted = '';
  let category: MemoryEntry['category'] = 'Project';
  let titleHint = '';

  const patterns: Array<{ re: RegExp; cat: MemoryEntry['category']; hint?: string }> = [
    {
      re: /^(?:মিকি[,\s]*)?(?:এটা\s*)?(?:মেমোরিতে\s*(?:সেভ|রাখো|লিখে\s*রাখো)|মনে\s*রাখো|মনে\s*রেখো|সেভ\s*করে\s*রাখো)\s*(?:যে|হলো|[:\-–])?\s*(.+)$/i,
      cat: 'Project',
    },
    {
      re: /^(?:miki[,\s]*)?(?:please\s+)?(?:remember(?:\s+that)?|save\s+(?:this\s+)?(?:to|in)\s+memory(?:\s+that)?|note\s+down(?:\s+that)?|store\s+in\s+memory(?:\s+that)?|memorize)\s*[:\-–]?\s*(.+)$/i,
      cat: 'Project',
    },
    {
      re: /^(?:miki[,\s]*)?(?:mone\s+rakho|mone\s+rekho|memory\s*te\s*(?:save|rakho))\s*(?:je|[:\-–])?\s*(.+)$/i,
      cat: 'Project',
    },
    {
      re: /(?:আমার\s*(?:ওয়েবসাইট|ওয়েবসাইট|সাইট)\s*(?:হলো|হল|নাম|ঠিকানা|লিংক|লিঙ্ক)?|my\s+website(?:\s+is|\s+url\s+is)?|amar\s+website(?:\s+holo|\s+hoilo|\s+is)?)\s*[:\-–]?\s*(.+)$/i,
      cat: 'Project',
      hint: 'Website Info',
    },
    {
      re: /(?:আমার\s*(?:নাম|কোম্পানি|এজেন্সি|ব্যবসা)\s*(?:হলো|হল)|my\s+(?:name|company|agency|business)\s+is|amar\s+(?:nam|name|company|agency)\s+(?:holo|hoilo))\s*[:\-–]?\s*(.+)$/i,
      cat: 'Contact',
      hint: 'Personal Profile',
    },
    {
      re: /(?:আমার\s*(?:পছন্দ|প্রিয়)|i\s+(?:always\s+)?prefer)\s*[:\-–]?\s*(.+)$/i,
      cat: 'Preference',
      hint: 'Preference',
    },
  ];

  for (const p of patterns) {
    const m = text.match(p.re);
    if (m && m[1]?.trim()) {
      extracted = p.hint ? text : m[1].trim();
      category = p.cat;
      titleHint = p.hint || '';
      break;
    }
  }

  if (!extracted || extracted.length < 2) return null;

  // Classify website/project facts cleanly
  if (!titleHint && /https?:\/\/|www\.|\.(?:com|net|org|io|dev|xyz|bd|co)\b|ওয়েবসাইট|ওয়েবসাইট|website|project|প্রজেক্ট/i.test(extracted)) {
    category = 'Project';
    titleHint = /https?:\/\/|www\.|ওয়েবসাইট|ওয়েবসাইট|website/i.test(extracted) ? 'Website Info' : 'Project Note';
  } else if (!titleHint && /পছন্দ|প্রিয়|prefer|favorite|favourite/i.test(extracted)) {
    category = 'Preference';
  } else if (!titleHint && /ফোন|ইমেইল|ঠিকানা|জন্মদিন|phone|email|address|birthday/i.test(extracted)) {
    category = 'Contact';
  }

  const words = extracted.split(/\s+/).slice(0, 6).join(' ');
  const title = (titleHint || words).slice(0, 48).replace(/[.,;:!?]+$/, '');

  return {
    title: title || 'Saved Memory',
    content: extracted.slice(0, 1200),
    category,
  };
}

/**
 * Merges remote Supabase memories with local memories without dropping
 * locally-saved facts that haven't synced yet.
 */
export function mergeMemoriesPreserveLocal(
  local: MemoryEntry[],
  remote: MemoryEntry[]
): MemoryEntry[] {
  const byKey = new Map<string, MemoryEntry>();
  const makeKey = (m: MemoryEntry) =>
    `${m.title.trim().toLowerCase()}::${m.content.trim().toLowerCase()}`;

  for (const r of remote) {
    byKey.set(makeKey(r), r);
  }
  for (const l of local) {
    const k = makeKey(l);
    if (!byKey.has(k)) {
      byKey.set(k, l);
    }
  }
  return Array.from(byKey.values());
}

/**
 * Speaks a short Bengali/English phrase via browser Web Speech API and resolves
 * once speech finishes OR after timeoutMs (so muting/greeting never hangs).
 */
export function speakTextSafely(
  text: string,
  options?: { lang?: string; timeoutMs?: number; cancelPrevious?: boolean }
): Promise<boolean> {
  if (typeof window === 'undefined' || !('speechSynthesis' in window) || !text.trim()) {
    return Promise.resolve(false);
  }
  const timeoutMs = options?.timeoutMs ?? 2800;
  const preferredLang = options?.lang ?? (/[\u0980-\u09FF]/.test(text) ? 'bn-BD' : 'en-US');

  return new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      resolve(ok);
    };

    const timer = window.setTimeout(() => finish(false), timeoutMs);

    try {
      if (options?.cancelPrevious !== false) {
        window.speechSynthesis.cancel();
      }
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = preferredLang;
      utterance.rate = 1.02;
      utterance.pitch = 1.0;

      const voices = window.speechSynthesis.getVoices?.() ?? [];
      const exact = voices.find((v) => v.lang.toLowerCase().startsWith(preferredLang.slice(0, 2).toLowerCase()));
      if (exact) {
        utterance.voice = exact;
      }

      utterance.onend = () => finish(true);
      utterance.onerror = () => finish(false);
      window.speechSynthesis.speak(utterance);
    } catch {
      finish(false);
    }
  });
}

/**
 * Immediately cancels any browser Web Speech utterance.
 */
export function cancelSpokenSpeech(): void {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore synth cancel errors
  }
}

/**
 * Builds a concise permanent memory + knowledge vault context block to inject
 * into EVERY text chat and live voice prompt.
 */
export function buildMemoryContextBlock(
  memories: MemoryEntry[],
  docs: Array<{ title: string; projectName?: string; content?: string }>,
  maxMemories = 40,
  maxDocs = 12
): string {
  const savedMemories = memories
    .slice(0, maxMemories)
    .map((m) => `- [${m.category}] ${m.title}: ${m.content}`)
    .join('\n');
  const vaultNotes = docs
    .filter((d) => Boolean(d.content?.trim()))
    .slice(0, maxDocs)
    .map(
      (d) =>
        `- ${d.title}${d.projectName ? ` [${d.projectName}]` : ''}: ${(d.content ?? '').slice(0, 260)}`
    )
    .join('\n');

  const blocks: string[] = [];
  if (savedMemories) {
    blocks.push(
      `PERMANENT USER MEMORIES (Always use these accurately when answering questions about Boss, their website, projects, or saved facts; never forget them):\n${savedMemories}`
    );
  }
  if (vaultNotes) {
    blocks.push(`KNOWLEDGE VAULT NOTES:\n${vaultNotes}`);
  }
  return blocks.join('\n\n');
}
