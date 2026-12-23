import type { NavSection } from '../types/miki';
import type { MultiAiProviderId, MultiAiTaskRole } from './multiAiConfig';

export type UiCommandAction =
  | { kind: 'navigate'; section: NavSection; label: string }
  | { kind: 'agent_toggle'; agentNameQuery: string; status: 'active' | 'standby' | 'toggle' }
  | { kind: 'agent_edit'; agentNameQuery: string; newTask: string }
  | { kind: 'task_add'; title: string; priority?: 'high' | 'medium' | 'low'; category?: string }
  | { kind: 'task_toggle'; query: string; completed?: boolean }
  | { kind: 'task_edit'; query: string; newTitle: string }
  | { kind: 'task_delete'; query: string }
  | { kind: 'calendar_add'; title: string; time?: string; day?: string; eventType?: 'meeting' | 'automation' | 'focus' | 'reminder' }
  | { kind: 'calendar_delete'; query: string }
  | { kind: 'memory_add'; title: string; content: string; category?: 'Preference' | 'Project' | 'Contact' | 'System' | 'Research' }
  | { kind: 'memory_delete'; query: string }
  | { kind: 'knowledge_add'; title: string; content: string }
  | { kind: 'knowledge_delete'; query: string }
  | { kind: 'tool_toggle'; query: string; enabled?: boolean }
  | { kind: 'workflow_toggle'; query: string; active?: boolean }
  | { kind: 'workflow_run'; query: string }
  | { kind: 'model_switch'; role: MultiAiTaskRole; providerId: MultiAiProviderId; modelId?: string }
  | { kind: 'none' };

const NAV_RULES: Array<{ section: NavSection; label: string; re: RegExp }> = [
  { section: 'video-studio', label: 'Video Studio', re: /\b(video\s*studio|video\s*page|remotion|ffmpeg)\b|ভিডিও\s*(স্টুডিও|পেজ)/i },
  { section: 'agents', label: 'Agents', re: /\bagents?\s*(page|tab|section)?\b|এজেন্ট\s*(পেজ|সেকশন)?/i },
  { section: 'ai-core', label: 'AI Core', re: /\b(ai\s*core|model\s*settings?|api\s*settings?)\b|এআই\s*কোর|এপিআই\s*সেটিং/i },
  { section: 'tasks', label: 'Tasks', re: /\btasks?\s*(page|tab|list)?\b|todo|টাস্ক\s*(পেজ)?/i },
  { section: 'calendar', label: 'Calendar', re: /\bcalendar\b|schedule\s*page|ক্যালেন্ডার/i },
  { section: 'memory', label: 'Memory', re: /\bmemor(y|ies)\s*(page|tab)?\b|মেমোরি/i },
  { section: 'conversations', label: 'Conversations', re: /\b(conversations?|chat\s*(page|history)?)\b|কথা|চ্যাট\s*পেজ/i },
  { section: 'knowledge-base', label: 'Knowledge Base', re: /\b(knowledge\s*base|vault|docs?\s*page)\b|নলেজ\s*বেস/i },
  { section: 'tools-skills', label: 'Tools & Skills', re: /\b(tools?\s*(and|&)?\s*skills?|tools?\s*page)\b|টুলস/i },
  { section: 'workflows', label: 'Workflows', re: /\b(workflows?|pipelines?)\b|ওয়ার্কফ্লো/i },
  { section: 'command-center', label: 'Command Center', re: /\b(command\s*center|dashboard|home\s*page|main\s*(page|window))\b|হোম\s*পেজ|ড্যাশবোর্ড/i },
];

const PROVIDER_PATTERNS: Array<{ id: MultiAiProviderId; re: RegExp }> = [
  { id: 'openai', re: /\b(openai|gpt(?:-?4(?:\.1|o(?:-mini)?)?)?|chatgpt)\b/i },
  { id: 'anthropic', re: /\b(anthropic|claude(?:\s*sonnet|\s*haiku|\s*opus)?)\b/i },
  { id: 'deepseek', re: /\b(deepseek(?:-coder|-chat|-reasoner)?)\b/i },
  { id: 'groq', re: /\b(groq|llama)\b/i },
  { id: 'openrouter', re: /\b(openrouter)\b/i },
  { id: 'ollama', re: /\b(ollama|local\s*model)\b/i },
  { id: 'gemini', re: /\b(gemini|gemma|imagen)\b/i },
];

const ROLE_PATTERNS: Array<{ role: MultiAiTaskRole; re: RegExp }> = [
  { role: 'coding', re: /\b(coding|code|dev|coder)\b|কোডিং/i },
  { role: 'automation', re: /\b(automation|workflow|pc\s*control)\b|অটোমেশন/i },
  { role: 'image', re: /\b(image|photo|design|art|picture)\b|ইমেজ|ছবি/i },
  { role: 'research', re: /\b(research|search|news)\b|রিসার্চ/i },
  { role: 'general', re: /\b(general|chat|writing)\b/i },
];

function extractQuotedOrAfter(text: string, fallbackRe: RegExp): string {
  const quoted = text.match(/["'“”]([^"'“”]{2,120})["'“”]/);
  if (quoted) return quoted[1].trim();
  const match = text.match(fallbackRe);
  if (match && match[1]) return match[1].trim();
  return '';
}

/**
 * Pure natural-language parser for controlling EVERY page and resource inside
 * the MIKI AI Command Center interface (English, Banglish & Bengali).
 */
export function parseUiCommand(rawText: string): UiCommandAction {
  const text = String(rawText ?? '').trim();
  if (!text) return { kind: 'none' };
  const lower = text.toLowerCase();

  // 1. Live Multi-AI model hot-swap via voice/text
  const hasModelSwapVerb =
    /\b(switch|change|set|use|assign|replace|route)\b|পরিবর্তন|চেঞ্জ|বসাও|দাও|করে\s*দাও/i.test(text);
  const mentionsModelOrApi =
    /\b(model|provider|api|llm)\b|মডেল|এপিআই/i.test(text) ||
    PROVIDER_PATTERNS.some((p) => p.re.test(text));
  if (hasModelSwapVerb && mentionsModelOrApi && /\b(agent|coding|automation|image|research|general|model)\b|এজেন্ট|কোডিং/i.test(text)) {
    const providerMatch = PROVIDER_PATTERNS.find((p) => p.re.test(text));
    const roleMatch = ROLE_PATTERNS.find((r) => r.re.test(text));
    if (providerMatch && roleMatch) {
      const explicitModel = text.match(/\b((?:gpt|claude|deepseek|gemini|gemma|llama|qwen)[a-z0-9._:/-]{1,40})\b/i);
      return {
        kind: 'model_switch',
        role: roleMatch.role,
        providerId: providerMatch.id,
        modelId: explicitModel ? explicitModel[1] : undefined,
      };
    }
  }

  // 2. Agent edit / toggle
  if (/\bagents?\b|এজেন্ট/i.test(text)) {
    const agentTypes = ['coding', 'research', 'browser', 'task', 'memory', 'system'];
    const foundType = agentTypes.find((t) => lower.includes(t));

    // Edit agent currentTask / role
    if (/\b(edit|update|set|change|rename)\b|এডিট|বদলাও|আপডেট|সেট/i.test(text) && /\btask|role|label|কাজ\b/i.test(text)) {
      const newTask = extractQuotedOrAfter(text, /(?:to|as|:|সেট\s*করো|হবে)\s+(.+)$/i);
      if (foundType && newTask) {
        return { kind: 'agent_edit', agentNameQuery: foundType, newTask };
      }
    }

    // Toggle agent active/standby
    if (foundType && /\b(active|activate|enable|start|on|standby|pause|stop|disable|off|toggle)\b|চালু|বন্ধ|স্ট্যান্ডবাই|এক্টিভ/i.test(text)) {
      const wantsOff = /\b(standby|pause|stop|disable|off)\b|বন্ধ|স্ট্যান্ডবাই/i.test(text);
      const wantsToggle = /\btoggle\b/i.test(text);
      return {
        kind: 'agent_toggle',
        agentNameQuery: foundType,
        status: wantsToggle ? 'toggle' : wantsOff ? 'standby' : 'active',
      };
    }
  }

  // 3. Tasks CRUD
  if (/\btasks?\b|todo|টাস্ক/i.test(text)) {
    if (/\b(delete|remove|erase)\b|ডিলিট|মুছে|বাদ/i.test(text)) {
      const query = extractQuotedOrAfter(text, /(?:delete|remove|task)\s+(.+)$/i);
      if (query) return { kind: 'task_delete', query };
    }
    if (/\b(edit|rename|update|change)\b|এডিট|পরিবর্তন|রিনেম/i.test(text)) {
      const quotedAll = [...text.matchAll(/["'“”]([^"'“”]{1,100})["'“”]/g)].map((m) => m[1]);
      if (quotedAll.length >= 2) {
        return { kind: 'task_edit', query: quotedAll[0], newTitle: quotedAll[1] };
      }
      const m = text.match(/(?:task\s+(\d+|[a-z0-9\s]+?))\s+(?:to|as|rename\s+to|এডিট\s*করে)\s+(.+)$/i);
      if (m) return { kind: 'task_edit', query: m[1].trim(), newTitle: m[2].trim() };
    }
    if (/\b(complete|done|finish|mark|check)\b|শেষ|কমপ্লিট|ডান/i.test(text)) {
      const query = extractQuotedOrAfter(text, /(?:complete|done|finish|mark|task)\s+(.+)$/i);
      if (query) return { kind: 'task_toggle', query, completed: true };
    }
    if (/\b(add|create|new|make|jog|rakho)\b|যোগ|অ্যাড|বানাও|রাখো/i.test(text)) {
      const title =
        extractQuotedOrAfter(text, /(?:add|create|new)\s+(?:a\s+)?(?:high\s+|low\s+|medium\s+)?task\s*(?:to|:)?\s+(.+)$/i)
        || extractQuotedOrAfter(text, /task\s+(?:add|create|new)\s*(?:koro|kor|dao|daw|karo|:)?\s+(.+)$/i)
        || extractQuotedOrAfter(text, /টাস্ক\s*(?:যোগ|অ্যাড)\s*(?:করো|:)?\s+(.+)$/i);
      if (title) {
        const priority = /\bhigh|urgent|জরুরি\b/i.test(text)
          ? 'high'
          : /\blow\b/i.test(text)
            ? 'low'
            : 'medium';
        return { kind: 'task_add', title, priority };
      }
    }
  }

  // 4. Calendar CRUD
  if (/\b(calendar|meeting|event|reminder)\b|ক্যালেন্ডার|মিটিং|রিমাইন্ডার/i.test(text)) {
    if (/\b(delete|remove|cancel)\b|ডিলিট|বাতিল/i.test(text)) {
      const query = extractQuotedOrAfter(text, /(?:delete|remove|cancel)\s+(?:meeting|event|reminder)?\s*(.+)$/i);
      if (query) return { kind: 'calendar_delete', query };
    }
    if (/\b(add|create|schedule|book|set)\b|যোগ|অ্যাড|সেট|রাখো/i.test(text)) {
      const title = extractQuotedOrAfter(text, /(?:add|schedule|create)\s+(?:a\s+)?(?:meeting|event|reminder)\s*(?:called|named|:)?\s+(.+)$/i)
        || extractQuotedOrAfter(text, /মিটিং\s*(?:যোগ|সেট)\s*(?:করো)?\s+(.+)$/i);
      if (title) {
        const timeMatch = text.match(/\b(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\b/i);
        const eventType = /reminder|রিমাইন্ডার/i.test(text)
          ? 'reminder'
          : /focus/i.test(text)
            ? 'focus'
            : /automation/i.test(text)
              ? 'automation'
              : 'meeting';
        return {
          kind: 'calendar_add',
          title,
          time: timeMatch ? timeMatch[1].toUpperCase() : undefined,
          day: /\btomorrow\b|আগামীকাল/i.test(text) ? 'Tomorrow' : 'Today',
          eventType,
        };
      }
    }
  }

  // 5. Memory CRUD
  if (/\bmemor(y|ies)\b|মেমোরি/i.test(text)) {
    if (/\b(delete|remove|forget)\b|ডিলিট|মুছে|ভুলে/i.test(text)) {
      const query = extractQuotedOrAfter(text, /(?:delete|remove|forget)\s+(?:memory)?\s*(.+)$/i);
      if (query) return { kind: 'memory_delete', query };
    }
    if (/\b(add|save|remember|store|create|rakho)\b|সেভ|মনে\s*রাখো|যোগ/i.test(text)) {
      const content =
        extractQuotedOrAfter(text, /(?:save|remember|add)\s+(?:in\s+memory|memory|that)?\s*[:\-]?\s*(.+)$/i)
        || extractQuotedOrAfter(text, /memory\s*(?:te|e|a)?\s*(?:add|save|rakho|store)\s*(?:koro|kor|dao|daw|:)?\s+(.+)$/i);
      if (content) {
        return {
          kind: 'memory_add',
          title: content.slice(0, 42),
          content,
          category: 'Preference',
        };
      }
    }
  }

  // 6. Knowledge Base CRUD
  if (/\b(knowledge|vault|note|doc)\b|নলেজ|নোট/i.test(text)) {
    if (/\b(delete|remove)\b|ডিলিট|মুছে/i.test(text)) {
      const query = extractQuotedOrAfter(text, /(?:delete|remove)\s+(?:note|doc|document)?\s*(.+)$/i);
      if (query) return { kind: 'knowledge_delete', query };
    }
    if (/\b(add|save|create)\b|সেভ|যোগ/i.test(text)) {
      const content = extractQuotedOrAfter(text, /(?:add|save|create)\s+(?:note|doc|to\s+knowledge\s+base)?\s*[:\-]?\s*(.+)$/i);
      if (content) {
        return { kind: 'knowledge_add', title: content.slice(0, 44), content };
      }
    }
  }

  // 7. Tools & Workflows
  if (/\bworkflow\b|ওয়ার্কফ্লো/i.test(text)) {
    if (/\b(run|start|execute)\b|চালাও|রান/i.test(text)) {
      const query = extractQuotedOrAfter(text, /(?:run|start|execute)\s+(?:workflow)?\s*(.+)$/i);
      if (query) return { kind: 'workflow_run', query };
    }
    if (/\b(enable|disable|toggle|on|off|active|pause)\b|চালু|বন্ধ/i.test(text)) {
      const query = extractQuotedOrAfter(text, /(?:enable|disable|toggle)\s+(?:workflow)?\s*(.+)$/i);
      if (query) {
        const active = !/\b(disable|off|pause)\b|বন্ধ/i.test(text);
        return { kind: 'workflow_toggle', query, active };
      }
    }
  }

  if (/\btool|skill\b|টুল/i.test(text) && /\b(enable|disable|toggle|on|off)\b|চালু|বন্ধ/i.test(text)) {
    const query = extractQuotedOrAfter(text, /(?:enable|disable|toggle)\s+(?:tool|skill)?\s*(.+)$/i);
    if (query) {
      const enabled = !/\b(disable|off)\b|বন্ধ/i.test(text);
      return { kind: 'tool_toggle', query, enabled };
    }
  }

  // 8. Navigation intent (EN, Banglish, Bengali: go/open/show/switch/jaw/jao/kholo/dekhao/যাও/খোলো/দেখাও)
  const navVerb =
    /\b(go\s+to|open|show|switch\s+to|navigate\s+to|view|jao|jaw|jau|cholo|kholo|khule\s*dao|dekhao|dekhaw|e\s+jao|e\s+jaw|a\s+jao|a\s+jaw|te\s+jao|te\s+jaw)\b|যাও|খোলো|দেখাও|ওপেন|চল/i.test(
      text
    );
  if (navVerb) {
    const match = NAV_RULES.find((r) => r.re.test(text));
    if (match) {
      return { kind: 'navigate', section: match.section, label: match.label };
    }
  }

  return { kind: 'none' };
}
