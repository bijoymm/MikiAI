import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAgentCommandMessage,
  detectBrowserCloseIntent,
  detectDirectAppControlIntent,
  detectMemoryAction,
  detectSaveFileIntent,
  dispatchAgentCommand,
  inferArtifactSpec,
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

test('routes coding to Gemini 4 Hydrogen primary and falls back to Ollama 14B / cloud cleanly', async () => {
  let capturedPreferredModel: string | undefined;
  const primary = makeDeps({
    localPcOnline: true,
    callCloudFallback: async (_prompt, options) => {
      capturedPreferredModel = options?.preferredModel;
      return {
        reply: '```html\n<form>Login</form>\n```',
        providerUsed: 'Gemini 4 Hydrogen',
      };
    },
    sendPcCommand: async () => {
      throw new Error('Should not hit local PC when Gemini 4 Hydrogen succeeded');
    },
  });
  const hydrogenRes = await dispatchAgentCommand(
    { agent: 'coding', action: 'generate', prompt: 'Build a login page' },
    primary.deps
  );
  assert.equal(hydrogenRes.ok, true);
  assert.equal(capturedPreferredModel, 'gemini-4-hydrogen');
  assert.equal(hydrogenRes.modelUsed, 'Gemini 4 Hydrogen');

  const fallbackPc = makeDeps({
    localPcOnline: true,
    callCloudFallback: async () => {
      throw new Error('Hydrogen rate limit');
    },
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
    fallbackPc.deps
  );
  assert.equal(pcRes.ok, true);
  assert.equal(pcRes.modelUsed, 'Ollama 14B (Local)');
  assert.equal(pcRes.summary, 'Bug is on line 42.');

  const offline = makeDeps({
    localPcOnline: false,
    callCloudFallback: async (_prompt, options) => {
      if (options?.preferredModel === 'gemini-4-hydrogen') {
        throw new Error('Hydrogen unavailable');
      }
      return { reply: 'Fallback code', providerUsed: 'gemma-4-26b' };
    },
  });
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

test('research falls back to zero-PC live RSS/social trend feeds when cloud search fails', async () => {
  const depsObj = makeDeps({
    localPcOnline: false,
    callCloudFallback: async () => {
      throw new Error('Worker offline');
    },
    fetchLiveTrends: async () => ({
      intent: 'social',
      category: 'social',
      items: [
        {
          id: 't1',
          platform: 'TikTok',
          title: 'Trending AI filters today',
          summary: 'Spiking hashtag on TikTok.',
          url: 'https://example.com/tiktok',
        },
      ],
      summary: 'Live social media trends: 1. [TikTok] Trending AI filters today',
      providerUsed: 'Live News & Social Feeds (No PC Needed)',
    }),
  });
  const res = await dispatchAgentCommand(
    { agent: 'research', action: 'search', prompt: 'What is trending on TikTok and Facebook?' },
    depsObj.deps
  );
  assert.equal(res.ok, true);
  assert.equal(res.modelUsed, 'Live News & Social Feeds (No PC Needed)');
  assert.equal(res.items?.length, 1);
  assert.equal(res.items?.[0].platform, 'TikTok');
});

test('routes specific BD newspaper research requests like আমার দেশ directly to PC Browser Agent when online', async () => {
  let capturedUrl = '';
  let capturedAgent = '';
  const depsObj = makeDeps({
    localPcOnline: true,
    sendPcCommand: async (args) => {
      capturedAgent = args.agent;
      capturedUrl = args.url || '';
      return {
        id: 'b-1',
        ok: true,
        agent: 'browser',
        modelUsed: 'Playwright (Office PC)',
        output: 'Live headlines from আমার দেশ: 1. আজকের প্রধান শিরোনাম',
      };
    },
    callCloudFallback: async () => ({
      reply: 'বস, আমার দেশ পত্রিকার আজকের প্রধান শিরোনাম হলো...',
      providerUsed: 'gemini-3.1-flash-lite',
    }),
  });

  const res = await dispatchAgentCommand(
    { agent: 'research', action: 'search', prompt: 'আমার দেশ পত্রিকার আজকের খবর পড়ো' },
    depsObj.deps
  );
  assert.equal(res.ok, true);
  assert.equal(capturedAgent, 'browser');
  assert.equal(capturedUrl, 'https://www.dailyamardesh.com/');
  assert.ok(res.modelUsed.includes('Playwright'));
  assert.ok(res.summary.includes('আমার দেশ'));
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

test('supports optional Antigravity fallback and app UI navigation control', async () => {
  assert.equal(normalizeAgentId('app'), 'app');
  assert.equal(normalizeAgentId('navigate'), 'app');

  const agFallback = makeDeps({
    localPcOnline: true,
    callCloudFallback: async () => {
      throw new Error('Hydrogen quota reached');
    },
    callAntigravity: async () => ({
      reply: '```html\n<h1>Hello</h1>\n```',
      providerUsed: 'Antigravity',
    }),
  });
  const agRes = await dispatchAgentCommand(
    { agent: 'coding', action: 'generate', prompt: 'Build a login page' },
    agFallback.deps
  );
  assert.equal(agRes.ok, true);
  assert.equal(agRes.modelUsed, 'Antigravity');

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

test('detects Bengali and English male/female voice switching and clear preview without word-boundary bugs', () => {
  assert.deepEqual(detectDirectAppControlIntent('ছেলে ভয়েস করো'), { type: 'voice_gender', gender: 'male' });
  assert.deepEqual(detectDirectAppControlIntent('পুরুষ কণ্ঠ দাও'), { type: 'voice_gender', gender: 'male' });
  assert.deepEqual(detectDirectAppControlIntent('switch to male voice'), { type: 'voice_gender', gender: 'male' });
  assert.deepEqual(detectDirectAppControlIntent('মেয়ে ভয়েস করো'), { type: 'voice_gender', gender: 'female' });
  assert.deepEqual(detectDirectAppControlIntent('মেয়ে ভয়েস দাও'), { type: 'voice_gender', gender: 'female' });
  assert.deepEqual(detectDirectAppControlIntent('নারীর কণ্ঠ অন করো'), { type: 'voice_gender', gender: 'female' });
  assert.deepEqual(detectDirectAppControlIntent('female voice please'), { type: 'voice_gender', gender: 'female' });

  assert.deepEqual(detectDirectAppControlIntent('Agent Live Preview clean করো'), { type: 'clear_preview' });
  assert.deepEqual(detectDirectAppControlIntent('স্ক্রিন পরিষ্কার করো'), { type: 'clear_preview' });
  assert.deepEqual(detectDirectAppControlIntent('প্রিভিউ খালি করো'), { type: 'clear_preview' });
  assert.deepEqual(detectDirectAppControlIntent('clear live preview'), { type: 'clear_preview' });

  assert.equal(detectDirectAppControlIntent('আজকের খবর বলো'), null);
});

test('saves Bengali memory notes even when action is run and recalls saved items reliably', async () => {
  assert.equal(detectMemoryAction('run', 'আমার নাম মুন্না মনে রাখো'), 'save');
  assert.equal(detectMemoryAction('run', 'মনে রেখো আমি ঢাকায় থাকি'), 'save');
  assert.equal(detectMemoryAction('run', 'আমার নাম কী মনে আছে?'), 'recall');

  const { memories, deps } = makeDeps();
  const saved = await dispatchAgentCommand(
    { agent: 'memory', action: 'run', prompt: 'আমার নাম মুন্না মনে রাখো' },
    deps
  );
  assert.equal(saved.ok, true);
  assert.ok(memories[0].content.includes('মুন্না'));

  const recalled = await dispatchAgentCommand(
    { agent: 'memory', action: 'run', prompt: 'আমার নাম কী মনে আছে?' },
    deps
  );
  assert.equal(recalled.ok, true);
  assert.ok(recalled.summary.includes('মুন্না'));
});

test('uses live person lookup instead of unrelated RSS feeds when cloud search fails', async () => {
  const depsObj = makeDeps({
    localPcOnline: false,
    callCloudFallback: async (_p, opts) => {
      if (opts?.useSearch) throw new Error('HTTP 429');
      return { reply: 'বস, উইকিপিডিয়া অনুযায়ী ড. মুহাম্মদ ইউনূস একজন নোবেল বিজয়ী অর্থনীতিবিদ।', providerUsed: 'gemini-3.1-flash-lite' };
    },
    lookupEntity: async () => ({
      found: true,
      query: 'মুহাম্মদ ইউনূস',
      title: 'মুহাম্মদ ইউনূস',
      description: 'বাংলাদেশি অর্থনীতিবিদ',
      extract: 'মুহাম্মদ ইউনূস একজন নোবেল বিজয়ী বাংলাদেশি অর্থনীতিবিদ।',
      url: 'https://bn.wikipedia.org/wiki/মুহাম্মদ_ইউনূস',
      source: 'Wikipedia (BN)',
      alternatives: [],
    }),
    fetchLiveTrends: async () => {
      throw new Error('Should NOT dump generic RSS trends for a person lookup!');
    },
  });

  const res = await dispatchAgentCommand(
    { agent: 'research', action: 'search', prompt: 'মুহাম্মদ ইউনূস সম্পর্কে বলো' },
    depsObj.deps
  );
  assert.equal(res.ok, true);
  assert.ok(res.modelUsed.includes('Wikipedia (BN)'));
  assert.ok(res.summary.includes('ইউনূস'));
});

test('reports honest error instead of unrelated news when a specific newspaper fails on PC bridge', async () => {
  const depsObj = makeDeps({
    localPcOnline: true,
    sendPcCommand: async () => ({
      id: 'b-fail',
      ok: false,
      agent: 'browser',
      modelUsed: 'Playwright v2.1',
      output: 'No clean article headlines extracted.',
    }),
    fetchLiveTrends: async () => {
      throw new Error('Must NOT substitute unrelated BBC/Al Jazeera feeds!');
    },
  });

  const res = await dispatchAgentCommand(
    { agent: 'research', action: 'search', prompt: 'আমার দেশ পত্রিকার খবর বলো' },
    depsObj.deps
  );
  assert.equal(res.ok, false);
  assert.ok(res.summary.includes('আমার দেশ'));
  assert.ok(res.summary.includes('miki_bridge.py'));
});

test('normalizes browser close commands in Bengali and English', async () => {
  assert.equal(detectBrowserCloseIntent('run', 'ব্রাউজার বন্ধ করো'), true);
  assert.equal(detectBrowserCloseIntent('run', 'close chrome browser'), true);
  assert.equal(detectBrowserCloseIntent('open', 'https://example.com'), false);

  let sentAction = '';
  const depsObj = makeDeps({
    localPcOnline: true,
    sendPcCommand: async (args) => {
      sentAction = args.action;
      return { id: 'c-1', ok: true, agent: 'browser', modelUsed: 'PC Bridge', output: 'Closed browser(s): chrome.' };
    },
  });

  const res = await dispatchAgentCommand(
    { agent: 'browser', action: 'run', prompt: 'ব্রাউজার বন্ধ করো' },
    depsObj.deps
  );
  assert.equal(res.ok, true);
  assert.equal(sentAction, 'close');
});

test('memory agent searches Agency/Project Knowledge Vault entries during recall', async () => {
  const depsObj = makeDeps({
    getKnowledgeDocs: () => [
      {
        id: 'vault-1',
        title: 'Mavxon Retainer Pricing',
        projectName: 'Mavxon Agency',
        source: 'Project',
        tags: ['pricing', 'agency'],
        content: 'Starter SEO & Web package is $1200/month.',
        chunks: 1,
        lastIndexed: 'Now',
        status: 'indexed',
      },
    ],
  });
  const res = await dispatchAgentCommand(
    { agent: 'memory', action: 'recall', prompt: 'Mavxon pricing কত?' },
    depsObj.deps
  );
  assert.equal(res.ok, true);
  assert.ok(res.summary.includes('Mavxon Retainer Pricing'));
  assert.ok(res.summary.includes('$1200/month'));
});

test('handles voice_gender underscore action and Banglish male/female transitions', () => {
  assert.deepEqual(detectDirectAppControlIntent('voice_gender female'), {
    type: 'voice_gender',
    gender: 'female',
  });
  assert.deepEqual(detectDirectAppControlIntent('voice_gender male'), {
    type: 'voice_gender',
    gender: 'male',
  });
  assert.deepEqual(detectDirectAppControlIntent('male theke female e jao'), {
    type: 'voice_gender',
    gender: 'female',
  });
  assert.deepEqual(detectDirectAppControlIntent('female theke male koro'), {
    type: 'voice_gender',
    gender: 'male',
  });
  assert.deepEqual(detectDirectAppControlIntent('meye voice dao'), {
    type: 'voice_gender',
    gender: 'female',
  });
  assert.deepEqual(detectDirectAppControlIntent('chele koro'), {
    type: 'voice_gender',
    gender: 'male',
  });
  assert.deepEqual(detectDirectAppControlIntent('ছেলে থেকে মেয়ে করো'), {
    type: 'voice_gender',
    gender: 'female',
  });
});

test('detects Download Card save requests and saves generated content via saveFileArtifact', async () => {
  assert.equal(detectSaveFileIntent('ekta report likhe download card a rakho'), true);
  assert.equal(detectSaveFileIntent('একটা নোট লিখে ডাউনলোড কার্ডে রাখো'), true);
  assert.equal(detectSaveFileIntent('save as file in downloads'), true);
  assert.equal(detectSaveFileIntent('আজকের আবহাওয়া কেমন'), false);

  const htmlSpec = inferArtifactSpec('write landing page html download card', '```html\n<h1>Hi</h1>\n```');
  assert.equal(htmlSpec.fileExt, 'html');

  const savedFiles: Array<{ title: string; contentText: string; fileExt: string }> = [];
  const depsObj = makeDeps({
    callCloudFallback: async () => ({
      reply: '# Weekly Report\nAll systems ready.',
      providerUsed: 'Gemini Test',
    }),
    saveFileArtifact: (input) => {
      savedFiles.push({
        title: input.title,
        contentText: input.contentText,
        fileExt: input.fileExt,
      });
      return { id: 'file-1', filename: 'weekly-report.md' };
    },
  });

  const res = await dispatchAgentCommand(
    { agent: 'app', action: 'save_file', prompt: 'write a weekly report and save to download card' },
    depsObj.deps
  );
  assert.equal(res.ok, true);
  assert.equal(savedFiles.length, 1);
  assert.ok(savedFiles[0].contentText.includes('# Weekly Report'));
  assert.ok(res.summary.includes('weekly-report.md'));
});

