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

import type { MemoryEntry, TaskItem } from '../types/miki';

export type MikiAgentId =
  | 'coding'
  | 'research'
  | 'browser'
  | 'task'
  | 'memory'
  | 'system';

export const AGENT_DISPLAY_NAMES: Record<MikiAgentId, string> = {
  coding: 'Coding Agent',
  research: 'Research Agent',
  browser: 'Browser Agent',
  task: 'Task Agent',
  memory: 'Memory Agent',
  system: 'System Agent',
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
}

export const PC_COMMAND_TIMEOUT_MS = {
  coding: 30000,
  browser: 15000,
  system: 12000,
} as const;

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
  getTasks: () => TaskItem[];
  addTask: (title: string) => TaskItem;
  completeTask: (query: string) => TaskItem | null;
  getMemories: () => MemoryEntry[];
  addMemory: (content: string) => MemoryEntry;
  callCloudFallback: (
    prompt: string
  ) => Promise<{ reply: string; providerUsed: string }>;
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
    if (
      action === 'add' ||
      action === 'create' ||
      action === 'new' ||
      action === 'remind'
    ) {
      const created = deps.addTask(args.prompt);
      deps.onAgentActivity?.('task', `Added task: ${created.title}`);
      return {
        ok: true,
        agent: 'task',
        modelUsed: 'Gemini 4 Live + Task Store',
        summary: `Added task: "${created.title}".`,
      };
    }
    if (action === 'complete' || action === 'done' || action === 'finish') {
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

  // 3. RESEARCH AGENT (Cloud Fallback Worker: Gemma 4 26B -> Gemini 3.1/3.5 Flash Lite)
  if (args.agent === 'research') {
    try {
      const cloud = await deps.callCloudFallback(
        `You are MIKI's Research Agent. Answer concisely in 2-3 clear sentences so it sounds natural when read aloud:\n\n${args.prompt}`
      );
      deps.onAgentActivity?.('research', `Research via ${cloud.providerUsed}`);
      return {
        ok: true,
        agent: 'research',
        modelUsed: cloud.providerUsed,
        summary: cloud.reply,
      };
    } catch (err) {
      return {
        ok: false,
        agent: 'research',
        modelUsed: 'Cloud Fallback',
        summary: `Research failed: ${err instanceof Error ? err.message : 'cloud unavailable'}.`,
      };
    }
  }

  // 4. CODING AGENT (Prefer Home PC Ollama 14B via bridge; fallback to Cloud Worker if offline)
  if (args.agent === 'coding') {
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

    try {
      const cloud = await deps.callCloudFallback(
        `You are MIKI's Coding Agent (local PC Ollama 14B is offline). Give a concise, practical answer:\n\n${args.prompt}`
      );
      deps.onAgentActivity?.('coding', `Cloud fallback (${cloud.providerUsed})`);
      return {
        ok: true,
        agent: 'coding',
        modelUsed: `${cloud.providerUsed} (PC Offline)`,
        summary: cloud.reply,
      };
    } catch (err) {
      return {
        ok: false,
        agent: 'coding',
        modelUsed: 'Unavailable',
        summary: `Coding Agent could not reach ${deps.pcLabel} or cloud fallback: ${err instanceof Error ? err.message : 'unknown error'}.`,
      };
    }
  }

  // 5. BROWSER & SYSTEM AGENTS (Require active PC Python WebSocket Bridge)
  if (!deps.localPcOnline || !deps.sendPcCommand) {
    return {
      ok: false,
      agent: args.agent,
      modelUsed: `${deps.pcLabel} (Offline)`,
      summary: `${AGENT_DISPLAY_NAMES[args.agent]} needs ${deps.pcLabel} online, and the WebSocket bridge is currently disconnected.`,
    };
  }

  try {
    const timeoutMs =
      args.agent === 'browser'
        ? PC_COMMAND_TIMEOUT_MS.browser
        : PC_COMMAND_TIMEOUT_MS.system;
    const res = await deps.sendPcCommand(args, timeoutMs);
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
