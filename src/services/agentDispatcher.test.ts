import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAgentCommandMessage,
  dispatchAgentCommand,
  normalizeAgentId,
  parseAgentResultMessage,
  parseAgentToolCallArgs,
} from './agentDispatcher';
import type { MemoryEntry, TaskItem } from '../types/miki';

function makeDeps(overrides: Partial<Parameters<typeof dispatchAgentCommand>[1]> = {}) {
  const tasks: TaskItem[] = [
    {
      id: 't1',
      title: 'Review API logs',
      category: 'Operations',
      priority: 'high',
      completed: false,
      dueTime: 'Today',
      assignedAgent: 'Task Agent',
    },
  ];
  const memories: MemoryEntry[] = [
    {
      id: 'm1',
      title: 'Server Port',
      content: 'Local Python bridge listens on port 8765.',
      category: 'System',
      updatedAt: 'Today',
      relevance: 99,
    },
  ];

  return {
    tasks,
    memories,
    deps: {
      localPcOnline: false,
      pcLabel: 'Home PC',
      getTasks: () => tasks,
      addTask: (title: string) => {
        const created: TaskItem = {
          id: `t-${tasks.length + 1}`,
          title,
          category: 'Voice',
          priority: 'medium',
          completed: false,
          dueTime: 'Today',
          assignedAgent: 'Task Agent',
        };
        tasks.unshift(created);
        return created;
      },
      completeTask: (query: string) => {
        const match = tasks.find(
          (t) => !t.completed && t.title.toLowerCase().includes(query.toLowerCase())
        );
        if (!match) return null;
        match.completed = true;
        return match;
      },
      getMemories: () => memories,
      addMemory: (content: string) => {
        const entry: MemoryEntry = {
          id: `m-${memories.length + 1}`,
          title: 'Voice Note',
          content,
          category: 'Preference',
          updatedAt: 'Just now',
          relevance: 98,
        };
        memories.unshift(entry);
        return entry;
      },
      callCloudFallback: async (prompt: string) => ({
        reply: `Cloud answer for: ${prompt.slice(0, 20)}`,
        providerUsed: 'gemma-4-26b',
      }),
      ...overrides,
    },
  };
}

test('normalizes agent names and builds/parses wire messages cleanly', () => {
  assert.equal(normalizeAgentId('Coding Agent'), 'coding');
  assert.equal(normalizeAgentId('research'), 'research');
  assert.equal(normalizeAgentId('web'), 'browser');
  assert.equal(normalizeAgentId('tasks'), 'task');
  assert.equal(normalizeAgentId('note'), 'memory');
  assert.equal(normalizeAgentId('pc'), 'system');
  assert.equal(normalizeAgentId('unknown'), null);

  const args = parseAgentToolCallArgs({
    agent: 'Browser Agent',
    action: 'open',
    prompt: 'Open YouTube',
    url: 'https://youtube.com',
  });
  assert.deepEqual(args, {
    agent: 'browser',
    action: 'open',
    prompt: 'Open YouTube',
    url: 'https://youtube.com',
  });

  const wire = buildAgentCommandMessage('cmd-1', args!);
  assert.equal(wire.type, 'agent_command');
  assert.equal(wire.id, 'cmd-1');

  const parsed = parseAgentResultMessage(
    JSON.stringify({
      type: 'agent_result',
      id: 'cmd-1',
      ok: true,
      agent: 'browser',
      modelUsed: 'Home PC Python Bridge',
      output: 'Opened YouTube.',
    })
  );
  assert.deepEqual(parsed, {
    id: 'cmd-1',
    ok: true,
    agent: 'browser',
    modelUsed: 'Home PC Python Bridge',
    output: 'Opened YouTube.',
  });
  assert.equal(parseAgentResultMessage({ type: 'telemetry' }), null);
});

test('dispatches task and memory agents offline from PC', async () => {
  const { tasks, memories, deps } = makeDeps();

  const addTaskRes = await dispatchAgentCommand(
    { agent: 'task', action: 'add', prompt: 'Client meeting at 10am' },
    deps
  );
  assert.equal(addTaskRes.ok, true);
  assert.equal(tasks.length, 2);

  const doneRes = await dispatchAgentCommand(
    { agent: 'task', action: 'complete', prompt: 'API logs' },
    deps
  );
  assert.equal(doneRes.ok, true);
  assert.equal(tasks.find((t) => t.id === 't1')?.completed, true);

  const saveMemRes = await dispatchAgentCommand(
    { agent: 'memory', action: 'save', prompt: 'Favorite editor is VS Code' },
    deps
  );
  assert.equal(saveMemRes.ok, true);
  assert.equal(memories.length, 2);

  const recallRes = await dispatchAgentCommand(
    { agent: 'memory', action: 'recall', prompt: 'python bridge port' },
    deps
  );
  assert.equal(recallRes.ok, true);
  assert.ok(recallRes.summary.includes('8765'));
});

test('routes coding to Ollama 14B via PC bridge when online and falls back to cloud when offline', async () => {
  const online = makeDeps({
    localPcOnline: true,
    sendPcCommand: async (args) => ({
      id: 'cmd-99',
      ok: true,
      agent: args.agent,
      modelUsed: 'Ollama 14B (Local)',
      output: 'Bug is on line 42.',
    }),
  });
  const pcRes = await dispatchAgentCommand(
    { agent: 'coding', action: 'analyze', prompt: 'Check login bug' },
    online.deps
  );
  assert.equal(pcRes.ok, true);
  assert.equal(pcRes.modelUsed, 'Ollama 14B (Local)');
  assert.equal(pcRes.summary, 'Bug is on line 42.');

  const offline = makeDeps({ localPcOnline: false });
  const cloudRes = await dispatchAgentCommand(
    { agent: 'coding', action: 'analyze', prompt: 'Check login bug' },
    offline.deps
  );
  assert.equal(cloudRes.ok, true);
  assert.ok(cloudRes.modelUsed.includes('gemma-4-26b'));
});

test('returns clear message for system/browser when PC offline and executes when online', async () => {
  const offline = makeDeps({ localPcOnline: false });
  const sysOff = await dispatchAgentCommand(
    { agent: 'system', action: 'open_app', prompt: 'vscode' },
    offline.deps
  );
  assert.equal(sysOff.ok, false);
  assert.ok(sysOff.summary.includes('disconnected'));

  const online = makeDeps({
    localPcOnline: true,
    sendPcCommand: async () => ({
      id: 'cmd-2',
      ok: true,
      agent: 'system',
      modelUsed: 'Home PC Python Bridge',
      output: 'Launched VS Code.',
    }),
  });
  const sysOn = await dispatchAgentCommand(
    { agent: 'system', action: 'open_app', prompt: 'vscode' },
    online.deps
  );
  assert.equal(sysOn.ok, true);
  assert.equal(sysOn.summary, 'Launched VS Code.');

  let capturedPrompt = '';
  let capturedUseSearch = false;
  const researchDeps = makeDeps({
    localPcOnline: false,
    callCloudFallback: async (prompt, options) => {
      capturedPrompt = prompt;
      capturedUseSearch = Boolean(options?.useSearch);
      return {
        reply: 'Top live news headlines for today.',
        providerUsed: 'gemini-3.1-flash-lite (Google Search)',
      };
    },
  });
  const research = await dispatchAgentCommand(
    { agent: 'research', action: 'search', prompt: 'Today news headlines' },
    researchDeps.deps
  );
  assert.equal(research.ok, true);
  assert.equal(capturedUseSearch, true);
  assert.ok(capturedPrompt.includes(new Date().toISOString().slice(0, 10)));
  assert.equal(research.modelUsed, 'gemini-3.1-flash-lite (Google Search)');
});

test('supports task delete via voice and instant system telemetry monitoring readout', async () => {
  const { tasks, deps } = makeDeps({
    localPcOnline: true,
    getTelemetry: () => ({
      cpuPercent: 34,
      ramPercent: 58,
      ramUsedGb: 18.6,
      ramTotalGb: 32,
      diskPercent: 61,
      diskUsedGb: 610,
      diskTotalGb: 1000,
      gpuName: 'RTX 4060',
      gpuTempC: 52,
      gpuUtilPercent: 27,
      networkMbps: 120,
    }),
    deleteTask: (query: string) => {
      const idx = tasks.findIndex((t) =>
        t.title.toLowerCase().includes(query.toLowerCase())
      );
      if (idx === -1) return null;
      return tasks.splice(idx, 1)[0];
    },
  });

  const statsRes = await dispatchAgentCommand(
    { agent: 'system', action: 'run', prompt: 'Give me PC monitoring CPU and GPU temp' },
    deps
  );
  assert.equal(statsRes.ok, true);
  assert.ok(statsRes.summary.includes('34%'));
  assert.ok(statsRes.summary.includes('52°C'));

  const delRes = await dispatchAgentCommand(
    { agent: 'task', action: 'delete', prompt: 'API logs' },
    deps
  );
  assert.equal(delRes.ok, true);
  assert.equal(tasks.length, 0);
});

test('prefers Antigravity for coding when configured and falls back cleanly to Ollama 14B', async () => {
  assert.equal(normalizeAgentId('app'), 'app');
  assert.equal(normalizeAgentId('navigate'), 'app');

  const agPrimary = makeDeps({
    localPcOnline: true,
    callAntigravity: async () => ({
      reply: '```html\n<h1>Hello</h1>\n```',
      providerUsed: 'Antigravity',
    }),
    sendPcCommand: async () => {
      throw new Error('should not call PC when Antigravity succeeded');
    },
  });
  const agRes = await dispatchAgentCommand(
    { agent: 'coding', action: 'generate', prompt: 'Build a login page' },
    agPrimary.deps
  );
  assert.equal(agRes.ok, true);
  assert.equal(agRes.modelUsed, 'Antigravity');

  const agFallback = makeDeps({
    localPcOnline: true,
    callAntigravity: async () => {
      throw new Error('quota exceeded');
    },
    sendPcCommand: async (args) => ({
      id: 'cmd-fb',
      ok: true,
      agent: args.agent,
      modelUsed: 'Ollama 14B (Local)',
      output: 'Served from Ollama 14B fallback.',
    }),
  });
  const fbRes = await dispatchAgentCommand(
    { agent: 'coding', action: 'generate', prompt: 'Build a login page' },
    agFallback.deps
  );
  assert.equal(fbRes.ok, true);
  assert.equal(fbRes.modelUsed, 'Ollama 14B (Local)');
  assert.equal(fbRes.summary, 'Served from Ollama 14B fallback.');

  const uiDeps = makeDeps({
    onAppControl: (action, prompt) => ({
      ok: true,
      summary: `Executed ${action}: ${prompt}`,
    }),
  });
  const appRes = await dispatchAgentCommand(
    { agent: 'app', action: 'navigate', prompt: 'tasks' },
    uiDeps.deps
  );
  assert.equal(appRes.ok, true);
  assert.equal(appRes.summary, 'Executed navigate: tasks');
});

