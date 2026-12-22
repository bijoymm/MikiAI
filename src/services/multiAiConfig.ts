/**
 * Multi-AI Task Routing Configuration (Non-Secret Preferences Only)
 * -----------------------------------------------------------------
 * Stores ONLY which provider / model ID / optional proxy endpoint URL
 * should handle each agent role. Private API keys (OPENAI_API_KEY,
 * ANTHROPIC_API_KEY, DEEPSEEK_API_KEY, GROQ_API_KEY, OPENROUTER_API_KEY)
 * MUST be configured as server-side / Cloudflare Worker secrets — never
 * entered into browser UI or stored in localStorage.
 */

export type MultiAiProviderId =
  | 'gemini'
  | 'openai'
  | 'anthropic'
  | 'deepseek'
  | 'groq'
  | 'openrouter'
  | 'ollama';

export type MultiAiTaskRole =
  | 'general'
  | 'coding'
  | 'automation'
  | 'image'
  | 'research';

export interface MultiAiProviderMeta {
  id: MultiAiProviderId;
  label: string;
  serverEnvVar: string;
  defaultModels: Record<MultiAiTaskRole, string>;
  note: string;
}

export interface TaskRouteAssignment {
  providerId: MultiAiProviderId;
  modelId: string;
  proxyEndpoint?: string;
}

export type MultiAiRoutingMap = Record<MultiAiTaskRole, TaskRouteAssignment>;

export const MULTI_AI_STORAGE_KEY = 'miki.multiAiRouting.v1';

export const MULTI_AI_TASK_ROLES: Array<{
  id: MultiAiTaskRole;
  label: string;
  description: string;
}> = [
  {
    id: 'general',
    label: 'General Chat & Writing',
    description: 'Daily Q&A, drafts, summaries, and Download Card writing.',
  },
  {
    id: 'coding',
    label: 'Coding Agent',
    description: 'App generation, debugging, refactoring, and scripts.',
  },
  {
    id: 'automation',
    label: 'Automation Agent',
    description: 'Workflow planning, tool orchestration, and PC steps.',
  },
  {
    id: 'image',
    label: 'Image Generation Agent',
    description: 'Visual prompts, assets, and design renders via server proxy.',
  },
  {
    id: 'research',
    label: 'Research Agent',
    description: 'Live web/news synthesis and structured reports.',
  },
];

export const MULTI_AI_PROVIDERS: MultiAiProviderMeta[] = [
  {
    id: 'gemini',
    label: 'Google Gemini (Default)',
    serverEnvVar: 'GEMINI_API_KEY',
    defaultModels: {
      general: 'gemma-4-26b',
      coding: 'gemini-4-hydrogen',
      automation: 'gemini-3.1-flash-lite',
      image: 'imagen-3.0-generate-002',
      research: 'gemini-3.1-flash-lite',
    },
    note: 'Uses configured Cloud Worker proxy.',
  },
  {
    id: 'openai',
    label: 'OpenAI (GPT)',
    serverEnvVar: 'OPENAI_API_KEY',
    defaultModels: {
      general: 'gpt-4o-mini',
      coding: 'gpt-4.1',
      automation: 'gpt-4o-mini',
      image: 'gpt-image-1',
      research: 'gpt-4o',
    },
    note: 'Requires server-side OPENAI_API_KEY secret.',
  },
  {
    id: 'anthropic',
    label: 'Anthropic (Claude)',
    serverEnvVar: 'ANTHROPIC_API_KEY',
    defaultModels: {
      general: 'claude-sonnet-4-20250514',
      coding: 'claude-sonnet-4-20250514',
      automation: 'claude-3-5-haiku-latest',
      image: 'claude-sonnet-4-20250514',
      research: 'claude-sonnet-4-20250514',
    },
    note: 'Requires server-side ANTHROPIC_API_KEY secret.',
  },
  {
    id: 'deepseek',
    label: 'DeepSeek',
    serverEnvVar: 'DEEPSEEK_API_KEY',
    defaultModels: {
      general: 'deepseek-chat',
      coding: 'deepseek-coder',
      automation: 'deepseek-chat',
      image: 'deepseek-chat',
      research: 'deepseek-reasoner',
    },
    note: 'Requires server-side DEEPSEEK_API_KEY secret.',
  },
  {
    id: 'groq',
    label: 'Groq (Fast Inference)',
    serverEnvVar: 'GROQ_API_KEY',
    defaultModels: {
      general: 'llama-3.3-70b-versatile',
      coding: 'llama-3.3-70b-versatile',
      automation: 'llama-3.1-8b-instant',
      image: 'llama-3.3-70b-versatile',
      research: 'llama-3.3-70b-versatile',
    },
    note: 'Requires server-side GROQ_API_KEY secret.',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter (Multi-Model)',
    serverEnvVar: 'OPENROUTER_API_KEY',
    defaultModels: {
      general: 'openai/gpt-4o-mini',
      coding: 'anthropic/claude-sonnet-4',
      automation: 'deepseek/deepseek-chat',
      image: 'google/gemini-2.5-flash-image-preview',
      research: 'perplexity/sonar-pro',
    },
    note: 'Requires server-side OPENROUTER_API_KEY secret.',
  },
  {
    id: 'ollama',
    label: 'Ollama (Local PC)',
    serverEnvVar: 'OLLAMA_BASE_URL',
    defaultModels: {
      general: 'qwen2.5:14b',
      coding: 'qwen2.5-coder:14b',
      automation: 'qwen2.5:14b',
      image: 'llava:13b',
      research: 'qwen2.5:14b',
    },
    note: 'Runs locally on your PC via Ollama (no API key needed).',
  },
];

export const DEFAULT_MULTI_AI_ROUTING: MultiAiRoutingMap = {
  general: { providerId: 'gemini', modelId: 'gemma-4-26b' },
  coding: { providerId: 'gemini', modelId: 'gemini-4-hydrogen' },
  automation: { providerId: 'gemini', modelId: 'gemini-3.1-flash-lite' },
  image: { providerId: 'gemini', modelId: 'imagen-3.0-generate-002' },
  research: { providerId: 'gemini', modelId: 'gemini-3.1-flash-lite' },
};

const VALID_PROVIDERS = new Set<MultiAiProviderId>(MULTI_AI_PROVIDERS.map((p) => p.id));

export function sanitizeProxyEndpoint(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return parsed.toString();
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return parsed.toString();
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function getProviderMeta(providerId: MultiAiProviderId): MultiAiProviderMeta {
  return (
    MULTI_AI_PROVIDERS.find((p) => p.id === providerId) ?? MULTI_AI_PROVIDERS[0]
  );
}

export function normalizeRoutingMap(raw: unknown): MultiAiRoutingMap {
  const result: MultiAiRoutingMap = {
    general: { ...DEFAULT_MULTI_AI_ROUTING.general },
    coding: { ...DEFAULT_MULTI_AI_ROUTING.coding },
    automation: { ...DEFAULT_MULTI_AI_ROUTING.automation },
    image: { ...DEFAULT_MULTI_AI_ROUTING.image },
    research: { ...DEFAULT_MULTI_AI_ROUTING.research },
  };
  if (!raw || typeof raw !== 'object') return result;
  const rec = raw as Record<string, unknown>;
  for (const roleMeta of MULTI_AI_TASK_ROLES) {
    const role = roleMeta.id;
    const entry = rec[role];
    if (!entry || typeof entry !== 'object') continue;
    const obj = entry as Record<string, unknown>;
    const prov =
      typeof obj.providerId === 'string' && VALID_PROVIDERS.has(obj.providerId as MultiAiProviderId)
        ? (obj.providerId as MultiAiProviderId)
        : result[role].providerId;
    const model =
      typeof obj.modelId === 'string' && obj.modelId.trim()
        ? obj.modelId.trim().slice(0, 100)
        : getProviderMeta(prov).defaultModels[role];
    const proxyEndpoint =
      typeof obj.proxyEndpoint === 'string'
        ? sanitizeProxyEndpoint(obj.proxyEndpoint)
        : undefined;
    result[role] = {
      providerId: prov,
      modelId: model,
      ...(proxyEndpoint ? { proxyEndpoint } : {}),
    };
  }
  return result;
}

export function loadMultiAiRouting(): MultiAiRoutingMap {
  if (typeof window === 'undefined') return normalizeRoutingMap(null);
  try {
    const saved = window.localStorage.getItem(MULTI_AI_STORAGE_KEY);
    if (!saved) return normalizeRoutingMap(null);
    return normalizeRoutingMap(JSON.parse(saved));
  } catch {
    return normalizeRoutingMap(null);
  }
}

export function saveMultiAiRouting(map: MultiAiRoutingMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      MULTI_AI_STORAGE_KEY,
      JSON.stringify(normalizeRoutingMap(map))
    );
  } catch {
    // Ignore storage quota errors
  }
}

export function getRouteForRole(
  map: MultiAiRoutingMap,
  role: MultiAiTaskRole
): TaskRouteAssignment {
  return map[role] ?? DEFAULT_MULTI_AI_ROUTING[role];
}
