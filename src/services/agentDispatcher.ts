/**
 * MIKI Voice Agent Dispatcher
 * ---------------------------
 * Routes Gemini Live `run_agent` tool calls across all 6 MIKI agents:
 *   - task     -> Live Task state (Supabase-ready, works offline from PC)
 *   - memory   -> Live Memory state (Supabase-ready, works offline from PC)
 *   - research -> Cloud Fallback Worker (Gemma 4 26B -> Gemini 3.1/3.5 Flash Lite)
 *   - coding   -> Home PC Bridge (Ollama 14B) with Cloud Fallback if PC offline
 *   - browser  -> Home PC Bridge (Python browser controller)
 *   - system   -> Home PC Bridge (Python safe allowlisted OS commands)
 */

import type { MemoryEntry, SystemTelemetry, TaskItem } from '../types/miki';
import {
  fetchLiveNewsAndTrends,
  type LiveTrendsResult,
  type TrendItem,
} from './liveTrends';

export type MikiAgentId =
  | 'coding'
  | 'research'
  | 'browser'
  | 'task'
  | 'memory'
  | 'system'
  | 'app';

export const AGENT_DISPLAY_NAMES: Record<MikiAgentId, string> = {
  coding: 'Coding Agent',
  research: 'Research Agent',
  browser: 'Browser Agent',
  task: 'Task Agent',
  memory: 'Memory Agent',
  system: 'System Agent',
  app: 'App Control',
};

export interface AgentToolCallArgs {
  agent: MikiAgentId;
  action: string;
  prompt: string;
  url?: string;
}

export interface AgentCommandWireMessage {
  type: 'agent_command';
  id: string;
  agent: MikiAgentId;
  action: string;
  prompt: string;
  url?: string;
}

export interface ParsedAgentResultMessage {
  id: string;
  ok: boolean;
  agent?: MikiAgentId;
  modelUsed?: string;
  output: string;
}

export interface AgentDispatchResult {
  ok: boolean;
  agent: MikiAgentId;
  modelUsed: string;
  summary: string;
  items?: TrendItem[];
}

export const PC_COMMAND_TIMEOUT_MS = {
  coding: 30000,
  browser: 60000,
  system: 15000,
} as const;

const KNOWN_SITE_PATTERNS: Array<{ re: RegExp; url: string; label: string }> = [
  { re: /(amar\s*desh|amardesh|আমার\s*দেশ)/i, url: 'https://www.dailyamardesh.com/', label: 'আমার দেশ (Amar Desh)' },
  { re: /(prothom\s*alo|প্রথম\s*আলো)/i, url: 'https://www.prothomalo.com/', label: 'প্রথম আলো (Prothom Alo)' },
  { re: /(daily\s*star|dailystar|ডেইলি\s*স্টার)/i, url: 'https://www.thedailystar.net/', label: 'The Daily Star' },
  { re: /(kaler\s*kantho|কালের\s*কণ্ঠ)/i, url: 'https://www.kalerkantho.com/', label: 'কালের কণ্ঠ' },
  { re: /(jugantor|যুগান্তর)/i, url: 'https://www.jugantor.com/', label: 'যুগান্তর' },
  { re: /(bdnews24|bdnews|বিডিনিউজ)/i, url: 'https://bdnews24.com/', label: 'BDNews24' },
  { re: /(samakal|সমকাল)/i, url: 'https://samakal.com/', label: 'সমকাল' },
  { re: /(ittefaq|ইত্তেফাক)/i, url: 'https://www.ittefaq.com.bd/', label: 'ইত্তেফাক' },
  { re: /(bbc\s*bangla|বিবিসি\s*বাংলা)/i, url: 'https://www.bbc.com/bengali', label: 'BBC Bangla' },
  { re: /(al\s*jazeera|আল\s*জাজিরা)/i, url: 'https://www.aljazeera.com/', label: 'Al Jazeera' },
  { re: /(the\s*guardian|গার্ডিয়ান)/i, url: 'https://www.theguardian.com/international', label: 'The Guardian' },
  { re: /(reuters|রয়টার্স)/i, url: 'https://www.reuters.com/', label: 'Reuters' },
  { re: /(nayadiganta|নয়া\s*দিগন্ত|নয়া\s*দিগন্ত)/i, url: 'https://www.dailynayadiganta.com/', label: 'নয়া দিগন্ত' },
  { re: /(inqilab|ইনকিলাব)/i, url: 'https://dailyinqilab.com/', label: 'ইনকিলাব' },
  { re: /(manabzamin|মানবজমিন)/i, url: 'https://mzamin.com/', label: 'মানবজমিন' },
  { re: /(bangla\s*tribune|বাংলা\s*ট্রিবিউন)/i, url: 'https://www.banglatribune.com/', label: 'বাংলা ট্রিবিউন' },
  { re: /(dhaka\s*post|ঢাকা\s*পোস্ট)/i, url: 'https://www.dhakapost.com/', label: 'ঢাকা পোস্ট' },
];

export function resolveKnownSiteUrl(prompt: string, explicitUrl?: string): { url: string; label: string } | null {
  if (explicitUrl && /^https?:\/\//i.test(explicitUrl.trim())) {
    return { url: explicitUrl.trim(), label: explicitUrl.trim() };
  }
  const urlInPrompt = prompt.match(/https?:\/\/[^\s"'<>]+/i);
  if (urlInPrompt) {
    return { url: urlInPrompt[0], label: urlInPrompt[0] };
  }
  for (const entry of KNOWN_SITE_PATTERNS) {
    if (entry.re.test(prompt)) {
      return { url: entry.url, label: entry.label };
    }
  }
  return null;
}

export function normalizeAgentId(raw: unknown): MikiAgentId | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase().replace(/\s*agent\s*/g, '');
  if (
    cleaned === 'coding' ||
    cleaned === 'code' ||
    cleaned === 'developer'
  ) {
    return 'coding';
  }
  if (cleaned === 'research' || cleaned === 'search') return 'research';
  if (cleaned === 'browser' || cleaned === 'web') return 'browser';
  if (cleaned === 'task' || cleaned === 'tasks' || cleaned === 'todo') {
    return 'task';
  }
  if (cleaned === 'memory' || cleaned === 'note' || cleaned === 'notes') {
    return 'memory';
  }
  if (cleaned === 'system' || cleaned === 'pc' || cleaned === 'os') {
    return 'system';
  }
  if (
    cleaned === 'app' ||
    cleaned === 'ui' ||
    cleaned === 'navigate' ||
    cleaned === 'control' ||
    cleaned === 'dashboard' ||
    cleaned === 'settings'
  ) {
    return 'app';
  }
  return null;
}

export function parseAgentToolCallArgs(raw: unknown): AgentToolCallArgs | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const agent = normalizeAgentId(obj.agent);
  if (!agent) return null;

  const prompt =
    typeof obj.prompt === 'string'
      ? obj.prompt.trim()
      : typeof obj.query === 'string'
        ? obj.query.trim()
        : '';
  const action =
    typeof obj.action === 'string' && obj.action.trim()
      ? obj.action.trim().toLowerCase()
      : 'run';
  const url =
    typeof obj.url === 'string' && obj.url.trim()
      ? obj.url.trim()
      : undefined;

  if (!prompt && !url && action === 'run') return null;

  return {
    agent,
    action,
    prompt: prompt || url || action,
    ...(url ? { url } : {}),
  };
}

export function buildAgentCommandMessage(
  id: string,
  args: AgentToolCallArgs
): AgentCommandWireMessage {
  return {
    type: 'agent_command',
    id,
    agent: args.agent,
    action: args.action,
    prompt: args.prompt,
    ...(args.url ? { url: args.url } : {}),
  };
}

export function parseAgentResultMessage(
  raw: unknown
): ParsedAgentResultMessage | null {
  let payload: unknown = raw;
  if (typeof raw === 'string') {
    try {
      payload = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!payload || typeof payload !== 'object') return null;

  const msg = payload as Record<string, unknown>;
  if (msg.type !== 'agent_result') return null;
  if (typeof msg.id !== 'string' || !msg.id.trim()) return null;

  const ok = typeof msg.ok === 'boolean' ? msg.ok : true;
  const agent = normalizeAgentId(msg.agent) ?? undefined;
  const modelUsed =
    typeof msg.modelUsed === 'string' && msg.modelUsed.trim()
      ? msg.modelUsed.trim()
      : undefined;
  const output =
    typeof msg.output === 'string'
      ? msg.output.trim()
      : typeof msg.error === 'string'
        ? msg.error.trim()
        : '';

  return {
    id: msg.id,
    ok,
    agent,
    modelUsed,
    output: output || (ok ? 'Command completed.' : 'Command failed.'),
  };
}

export interface AgentDispatchDeps {
  localPcOnline: boolean;
  pcLabel: string;
  getTelemetry?: () => SystemTelemetry;
  getTasks: () => TaskItem[];
  addTask: (title: string) => TaskItem;
  completeTask: (query: string) => TaskItem | null;
  deleteTask?: (query: string) => TaskItem | null;
  getMemories: () => MemoryEntry[];
  addMemory: (content: string) => MemoryEntry;
  callCloudFallback: (
    prompt: string,
    options?: { useSearch?: boolean; useUrlContext?: boolean; preferredModel?: string }
  ) => Promise<{ reply: string; providerUsed: string }>;
  fetchLiveTrends?: (prompt: string) => Promise<LiveTrendsResult>;
  callAntigravity?: (
    prompt: string
  ) => Promise<{ reply: string; providerUsed: string }>;
  onAppControl?: (
    action: string,
    prompt: string
  ) => { ok: boolean; summary: string };
  sendPcCommand?: (
    args: AgentToolCallArgs,
    timeoutMs: number
  ) => Promise<ParsedAgentResultMessage>;
  onAgentActivity?: (agent: MikiAgentId, detail: string) => void;
}

function searchMemories(entries: MemoryEntry[], query: string): MemoryEntry[] {
  const words = query
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
  if (words.length === 0) return entries.slice(0, 3);

  return entries
    .map((entry) => {
      const hay = `${entry.title} ${entry.content} ${entry.category}`.toLowerCase();
      const score = words.reduce((acc, w) => acc + (hay.includes(w) ? 1 : 0), 0);
      return { entry, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map((item) => item.entry);
}

function detectTaskAction(action: string, prompt: string): 'add' | 'delete' | 'complete' | 'list' {
  const a = action.toLowerCase();
  const p = prompt.toLowerCase();
  if (a === 'delete' || a === 'remove' || a === 'cancel' || a === 'clear' || a === 'drop') {
    return 'delete';
  }
  if (a === 'complete' || a === 'done' || a === 'finish' || a === 'check') {
    return 'complete';
  }
  if (a === 'add' || a === 'create' || a === 'new' || a === 'remind') {
    return 'add';
  }
  if (a === 'list' || a === 'show' || a === 'read' || a === 'summary') {
    return 'list';
  }
  if (/\b(delete|remove|cancel|drop|clear|bad dao|dilit|মুছে|ডিলিট|বাদ দাও)\b/.test(p)) {
    return 'delete';
  }
  if (/\b(complete|done|finish|mark done|শেষ|কমপ্লিট)\b/.test(p)) {
    return 'complete';
  }
  if (/\b(list|show|what are|remaining|open tasks|বাকি|তালিকা|কী কী)\b/.test(p)) {
    return 'list';
  }
  if (/\b(add|create|new|remind|যোগ|অ্যাড|লিখে রাখো)\b/.test(p)) {
    return 'add';
  }
  return 'list';
}

function isMonitoringQuery(action: string, prompt: string): boolean {
  const a = action.toLowerCase();
  const p = prompt.toLowerCase();
  if (
    a === 'stats' ||
    a === 'status' ||
    a === 'monitor' ||
    a === 'monitoring' ||
    a === 'telemetry' ||
    a === 'health'
  ) {
    return true;
  }
  return /\b(monitor|monitoring|stats|status|telemetry|cpu|ram|memory|disk|storage|gpu|temp|temperature|rtx|health|মনিটর|টেম্প|র‍্যাম|সিপিইউ|জিপিইউ)\b/.test(
    p
  );
}

/**
 * Executes a validated `run_agent` command and returns a concise, spoken-friendly
 * summary along with the exact model/provider used.
 */
export async function dispatchAgentCommand(
  args: AgentToolCallArgs,
  deps: AgentDispatchDeps
): Promise<AgentDispatchResult> {
  const action = args.action.toLowerCase();

  // 1. TASK AGENT (works everywhere — no PC required)
  if (args.agent === 'task') {
    const taskIntent = detectTaskAction(action, args.prompt);
    if (taskIntent === 'add') {
      const cleanedTitle = args.prompt
        .replace(/^(add|create|new|remind(?:\s+me)?(?:\s+to)?)\s+(?:a\s+)?(?:task\s+)?/i, '')
        .trim();
      const created = deps.addTask(cleanedTitle || args.prompt);
      deps.onAgentActivity?.('task', `Added task: ${created.title}`);
      return {
        ok: true,
        agent: 'task',
        modelUsed: 'Gemini 4 Live + Task Store',
        summary: `Added task: "${created.title}".`,
      };
    }
    if (taskIntent === 'delete') {
      const deleted = deps.deleteTask?.(args.prompt) ?? null;
      if (deleted) {
        deps.onAgentActivity?.('task', `Deleted task: ${deleted.title}`);
        return {
          ok: true,
          agent: 'task',
          modelUsed: 'Gemini 4 Live + Task Store',
          summary: `Deleted task "${deleted.title}".`,
        };
      }
      return {
        ok: false,
        agent: 'task',
        modelUsed: 'Gemini 4 Live + Task Store',
        summary: `No matching task found to delete for "${args.prompt}".`,
      };
    }
    if (taskIntent === 'complete') {
      const updated = deps.completeTask(args.prompt);
      if (updated) {
        deps.onAgentActivity?.('task', `Completed task: ${updated.title}`);
        return {
          ok: true,
          agent: 'task',
          modelUsed: 'Gemini 4 Live + Task Store',
          summary: `Marked task "${updated.title}" as completed.`,
        };
      }
      return {
        ok: false,
        agent: 'task',
        modelUsed: 'Gemini 4 Live + Task Store',
        summary: `No matching open task found for "${args.prompt}".`,
      };
    }

    const openTasks = deps.getTasks().filter((t) => !t.completed);
    deps.onAgentActivity?.('task', `Listed ${openTasks.length} open tasks.`);
    if (openTasks.length === 0) {
      return {
        ok: true,
        agent: 'task',
        modelUsed: 'Gemini 4 Live + Task Store',
        summary: 'You have no open tasks right now.',
      };
    }
    const preview = openTasks
      .slice(0, 5)
      .map((t, i) => `${i + 1}. ${t.title}`)
      .join('; ');
    return {
      ok: true,
      agent: 'task',
      modelUsed: 'Gemini 4 Live + Task Store',
      summary: `You have ${openTasks.length} open tasks: ${preview}.`,
    };
  }

  // 2. MEMORY AGENT (works everywhere — no PC required)
  if (args.agent === 'memory') {
    if (
      action === 'save' ||
      action === 'remember' ||
      action === 'store' ||
      action === 'add'
    ) {
      const saved = deps.addMemory(args.prompt);
      deps.onAgentActivity?.('memory', `Saved memory: ${saved.title}`);
      return {
        ok: true,
        agent: 'memory',
        modelUsed: 'Gemini 4 Live + Memory Store',
        summary: `Saved to memory: "${saved.content}".`,
      };
    }

    const matches = searchMemories(deps.getMemories(), args.prompt);
    deps.onAgentActivity?.(
      'memory',
      `Recalled ${matches.length} matching memory entries.`
    );
    if (matches.length === 0) {
      return {
        ok: true,
        agent: 'memory',
        modelUsed: 'Gemini 4 Live + Memory Store',
        summary: `I could not find any saved memory matching "${args.prompt}".`,
      };
    }
    const preview = matches
      .map((m) => `${m.title}: ${m.content}`)
      .join(' | ');
    return {
      ok: true,
      agent: 'memory',
      modelUsed: 'Gemini 4 Live + Memory Store',
      summary: `Here is what I remember: ${preview}`,
    };
  }

  // 3. RESEARCH AGENT (Specific site via PC Browser -> Live Google Search -> Live RSS + Gemini Synthesis fallback)
  if (args.agent === 'research') {
    const todayIso = new Date().toISOString().slice(0, 10);
    const liveTrendsFetcher = deps.fetchLiveTrends ?? fetchLiveNewsAndTrends;
    const targetSite = resolveKnownSiteUrl(args.prompt, args.url);

    // If user asked for a specific newspaper/website (e.g. "আমার দেশ") and PC bridge is online,
    // actually OPEN & READ that site via PC Browser Agent instead of dumping unrelated international feeds!
    if (targetSite && deps.localPcOnline && deps.sendPcCommand) {
      try {
        deps.onAgentActivity?.('browser', `Opening ${targetSite.label} on ${deps.pcLabel}...`);
        const pcRes = await deps.sendPcCommand(
          {
            agent: 'browser',
            action: 'read',
            prompt: args.prompt,
            url: targetSite.url,
          },
          PC_COMMAND_TIMEOUT_MS.browser
        );
        if (pcRes.ok && pcRes.output.trim()) {
          let finalSummary = pcRes.output.trim();
          let usedModel = pcRes.modelUsed || `${deps.pcLabel} Browser Reader`;
          try {
            const synth = await deps.callCloudFallback(
              `Today's date is ${todayIso}. CRITICAL: Rely ONLY on the LIVE page text just read directly from ${targetSite.label} (${targetSite.url}) by the user's PC browser below. Present the top fresh headlines in clear, natural Bengali (calling the user "বস" occasionally). Do NOT invent unrelated foreign news.\n\nUser request: ${args.prompt}\n\nLive Page Text from ${targetSite.url}:\n${finalSummary.slice(0, 3500)}`,
              { useSearch: false, useUrlContext: false }
            );
            if (synth.reply?.trim()) {
              finalSummary = synth.reply.trim();
              usedModel = `${usedModel} + ${synth.providerUsed}`;
            }
          } catch {
            // Keep raw live headlines scraped from the browser if synthesis fails
          }
          return {
            ok: true,
            agent: 'browser',
            modelUsed: usedModel,
            summary: finalSummary,
          };
        }
      } catch {
        // Fall through to cloud/RSS fallback if browser scrape failed
      }
    }

    let cloudError = '';
    try {
      const cloud = await deps.callCloudFallback(
        `Today's date is ${todayIso}. You are MIKI's live Research Agent. Use Google Search and URL Context to read live pages and answer accurately with verified real-time facts from today — never guess from old memory. Occasionally call the user "বস" (Boss) naturally with a warm human touch. For news/headlines, cover popular Bangladeshi (Prothom Alo, The Daily Star, Kaler Kantho, Jugantor, BDNews24) and International (BBC, Reuters, Al Jazeera, CNN, The Guardian) newspapers across politics, economy, entertainment, sports, tech, cybersecurity/banking, and social media (Facebook, X/Twitter, LinkedIn, TikTok, Instagram). Share 6–10 crisp headlines instead of stopping at 1–2, then briefly ask if they want International papers or another specific newspaper/category next:\n\n${args.prompt}`,
        { useSearch: true, useUrlContext: true }
      );
      const reply = cloud.reply.trim();
      const seemsOldOrRefusal =
        /cannot (connect|access|browse)|no internet|ei muhurte|কানেক্ট করতে পারছি না/i.test(reply);
      if (reply && !seemsOldOrRefusal) {
        deps.onAgentActivity?.('research', `Live research via ${cloud.providerUsed}`);
        return {
          ok: true,
          agent: 'research',
          modelUsed: cloud.providerUsed,
          summary: reply,
        };
      }
      cloudError = seemsOldOrRefusal ? 'Cloud search returned offline refusal' : 'Empty cloud response';
    } catch (err) {
      cloudError = err instanceof Error ? err.message : 'cloud unavailable';
    }

    // Zero-429 fallback: direct live dated Google News RSS (BD + Intl) -> Gemini Synthesis (no search tool quota!)
    try {
      const live = await liveTrendsFetcher(args.prompt);
      let finalSummary = live.summary;
      let usedModel = live.providerUsed;

      if (live.items.length > 0 && live.intent !== 'social') {
        try {
          const contextLines = live.items
            .slice(0, 10)
            .map(
              (item, i) =>
                `${i + 1}. [${item.publishedAt || todayIso} | ${item.platform}] ${item.title}${item.summary ? ` — ${item.summary}` : ''}`
            )
            .join('\n');
          const synth = await deps.callCloudFallback(
            `Today's date is ${todayIso}. CRITICAL: Rely ONLY on the verified LIVE news headlines fetched RIGHT NOW below (do NOT use outdated pre-2026 memory!). Answer the user's question in natural Bengali (calling the user "বস" occasionally with a warm human touch). If the headlines directly reveal a newer officeholder/fact (for example, who is currently Prime Minister or what happened with banks), state that clearly with the headline date. If asked for general headlines, share 6–10 crisp items and ask whether to read International newspapers or another category next.\n\nUser Question: ${args.prompt}\n\nVerified Live Headlines:\n${contextLines}`,
            { useSearch: false, useUrlContext: false }
          );
          if (synth.reply?.trim()) {
            finalSummary = synth.reply.trim();
            usedModel = `${synth.providerUsed} + Live RSS`;
          }
        } catch {
          // Keep raw live RSS headlines summary if synthesis call fails
        }
      }

      deps.onAgentActivity?.(
        'research',
        `Live news (${live.items.length} items) — ${cloudError ? 'RSS+AI synthesis' : 'ready'}`
      );
      return {
        ok: live.items.length > 0,
        agent: 'research',
        modelUsed: usedModel,
        summary: finalSummary,
        items: live.items,
      };
    } catch (err) {
      return {
        ok: false,
        agent: 'research',
        modelUsed: 'Research Unavailable',
        summary: `Research could not fetch live feeds right now (${cloudError || (err instanceof Error ? err.message : 'network error')}).`,
      };
    }
  }

  // 0. APP CONTROL (navigate views, focus mode, male/female voice, switch PC)
  if (args.agent === 'app') {
    if (!deps.onAppControl) {
      return {
        ok: false,
        agent: 'app',
        modelUsed: 'MIKI UI Controller',
        summary: 'App control handler is not connected in this context.',
      };
    }
    const controlled = deps.onAppControl(action, args.prompt);
    deps.onAgentActivity?.('app', controlled.summary);
    return {
      ok: controlled.ok,
      agent: 'app',
      modelUsed: 'MIKI UI Controller',
      summary: controlled.summary,
    };
  }

  // 4. CODING AGENT (Gemini 4 Hydrogen primary -> Ollama 14B local -> Gemma 4 26B / Flash Lite -> optional Antigravity)
  if (args.agent === 'coding') {
    const codingPrompt = `You are MIKI's Coding Agent. Return complete, working code inside a fenced markdown code block (for single-page UI/login pages, prefer a single self-contained \`\`\`html block with CSS/JS included so it can be previewed and downloaded directly):\n\n${args.prompt}`;

    // Primary: Gemini 4 Hydrogen (via Cloud Worker preferredModel)
    try {
      const hydrogen = await deps.callCloudFallback(codingPrompt, {
        preferredModel: 'gemini-4-hydrogen',
      });
      deps.onAgentActivity?.('coding', `Gemini 4 Hydrogen: ${args.prompt.slice(0, 56)}`);
      return {
        ok: true,
        agent: 'coding',
        modelUsed: hydrogen.providerUsed.toLowerCase().includes('hydrogen')
          ? hydrogen.providerUsed
          : `Gemini 4 Hydrogen (${hydrogen.providerUsed})`,
        summary: hydrogen.reply,
      };
    } catch (err) {
      deps.onAgentActivity?.(
        'coding',
        `Gemini 4 Hydrogen unavailable (${err instanceof Error ? err.message : 'fallback'}), trying fallback models.`
      );
    }

    // Fallback 1: Optional Antigravity if explicitly configured
    if (deps.callAntigravity) {
      try {
        const agRes = await deps.callAntigravity(args.prompt);
        const model = agRes.providerUsed || 'Antigravity';
        deps.onAgentActivity?.('coding', `${model}: ${args.prompt.slice(0, 60)}`);
        return {
          ok: true,
          agent: 'coding',
          modelUsed: model,
          summary: agRes.reply,
        };
      } catch (err) {
        deps.onAgentActivity?.(
          'coding',
          `Antigravity unavailable (${err instanceof Error ? err.message : 'fallback'}), switching to Ollama 14B / Cloud.`
        );
      }
    }

    // Fallback 2: Home PC Ollama 14B via bridge when online
    if (deps.localPcOnline && deps.sendPcCommand) {
      try {
        const res = await deps.sendPcCommand(args, PC_COMMAND_TIMEOUT_MS.coding);
        const model = res.modelUsed || 'Ollama 14B (Local)';
        deps.onAgentActivity?.('coding', `${model}: ${args.prompt.slice(0, 60)}`);
        return {
          ok: res.ok,
          agent: 'coding',
          modelUsed: model,
          summary: res.output,
        };
      } catch (err) {
        deps.onAgentActivity?.(
          'coding',
          `Local PC bridge timeout (${err instanceof Error ? err.message : 'error'}), using cloud fallback.`
        );
      }
    }

    // Fallback 3: Standard Cloud Fallback (Gemma 4 26B -> Gemini 3.1/3.5 Flash Lite)
    try {
      const cloud = await deps.callCloudFallback(codingPrompt);
      deps.onAgentActivity?.('coding', `Cloud fallback (${cloud.providerUsed})`);
      return {
        ok: true,
        agent: 'coding',
        modelUsed: `${cloud.providerUsed} (Fallback)`,
        summary: cloud.reply,
      };
    } catch (err) {
      return {
        ok: false,
        agent: 'coding',
        modelUsed: 'Unavailable',
        summary: `Coding Agent could not reach Gemini 4 Hydrogen, ${deps.pcLabel}, or cloud fallback: ${err instanceof Error ? err.message : 'unknown error'}.`,
      };
    }
  }

  // 5. SYSTEM MONITORING QUERY (answers instantly from live dashboard telemetry)
  if (args.agent === 'system' && deps.getTelemetry && isMonitoringQuery(action, args.prompt)) {
    const t = deps.getTelemetry();
    const statusLabel = deps.localPcOnline ? 'Online (Live)' : 'Offline (Last cached / fallback)';
    deps.onAgentActivity?.(
      'system',
      `Telemetry: CPU ${t.cpuPercent}%, RAM ${t.ramPercent}%, GPU ${t.gpuTempC}°C`
    );
    return {
      ok: deps.localPcOnline,
      agent: 'system',
      modelUsed: `${deps.pcLabel} Telemetry (${statusLabel})`,
      summary: deps.localPcOnline
        ? `${deps.pcLabel} is live: CPU ${t.cpuPercent}%, RAM ${t.ramPercent}% (${t.ramUsedGb}/${t.ramTotalGb} GB), Disk ${t.diskPercent}% (${t.diskUsedGb}/${t.diskTotalGb} GB), GPU ${t.gpuUtilPercent}% at ${t.gpuTempC}°C.`
        : `${deps.pcLabel} bridge on port 8765 is currently offline, so live monitoring is unavailable. Last displayed snapshot: CPU ${t.cpuPercent}%, RAM ${t.ramPercent}%, Disk ${t.diskPercent}%, GPU ${t.gpuTempC}°C. Please start miki_bridge.py on port 8765.`,
    };
  }

  // 6. BROWSER & SYSTEM AGENTS (Require active PC Python WebSocket Bridge)
  if (!deps.localPcOnline || !deps.sendPcCommand) {
    return {
      ok: false,
      agent: args.agent,
      modelUsed: `${deps.pcLabel} (Offline)`,
      summary: `${AGENT_DISPLAY_NAMES[args.agent]} needs ${deps.pcLabel} online, and the WebSocket bridge on port 8765 is currently disconnected.`,
    };
  }

  try {
    const resolvedSite =
      args.agent === 'browser' ? resolveKnownSiteUrl(args.prompt, args.url) : null;
    const outboundArgs: AgentToolCallArgs =
      resolvedSite && !args.url ? { ...args, url: resolvedSite.url } : args;
    const timeoutMs =
      args.agent === 'browser'
        ? PC_COMMAND_TIMEOUT_MS.browser
        : PC_COMMAND_TIMEOUT_MS.system;
    const res = await deps.sendPcCommand(outboundArgs, timeoutMs);
    const model = res.modelUsed || `${deps.pcLabel} Python Bridge`;
    deps.onAgentActivity?.(
      args.agent,
      `${args.action}: ${args.prompt.slice(0, 60)}`
    );
    return {
      ok: res.ok,
      agent: args.agent,
      modelUsed: model,
      summary: res.output,
    };
  } catch (err) {
    return {
      ok: false,
      agent: args.agent,
      modelUsed: `${deps.pcLabel} Python Bridge`,
      summary: `${AGENT_DISPLAY_NAMES[args.agent]} command failed: ${err instanceof Error ? err.message : 'bridge error'}.`,
    };
  }
}
