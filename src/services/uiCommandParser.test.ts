import assert from 'node:assert/strict';
import test from 'node:test';
import { parseUiCommand } from './uiCommandParser';

test('parseUiCommand handles navigation across pages in EN/BN/Banglish', () => {
  assert.deepEqual(parseUiCommand('go to agents page'), {
    kind: 'navigate',
    section: 'agents',
    label: 'Agents',
  });
  assert.deepEqual(parseUiCommand('ভিডিও স্টুডিও পেজ খোলো'), {
    kind: 'navigate',
    section: 'video-studio',
    label: 'Video Studio',
  });
  assert.deepEqual(parseUiCommand('open api settings'), {
    kind: 'navigate',
    section: 'ai-core',
    label: 'AI Core',
  });
});

test('parseUiCommand handles live agent toggle, edit, and multi-AI model switch', () => {
  assert.deepEqual(parseUiCommand('coding agent active koro'), {
    kind: 'agent_toggle',
    agentNameQuery: 'coding',
    status: 'active',
  });
  assert.deepEqual(parseUiCommand('edit coding agent task to "Build landing page"'), {
    kind: 'agent_edit',
    agentNameQuery: 'coding',
    newTask: 'Build landing page',
  });
  const sw = parseUiCommand('switch coding agent model to claude');
  assert.equal(sw.kind, 'model_switch');
  if (sw.kind === 'model_switch') {
    assert.equal(sw.role, 'coding');
    assert.equal(sw.providerId, 'anthropic');
  }
});

test('parseUiCommand handles tasks, calendar, memory, and workflow CRUD', () => {
  const addTask = parseUiCommand('add high task "Ship v2 release"');
  assert.equal(addTask.kind, 'task_add');
  if (addTask.kind === 'task_add') {
    assert.equal(addTask.title, 'Ship v2 release');
    assert.equal(addTask.priority, 'high');
  }

  assert.deepEqual(parseUiCommand('edit task "Old" to "New Title"'), {
    kind: 'task_edit',
    query: 'Old',
    newTitle: 'New Title',
  });

  assert.deepEqual(parseUiCommand('delete task "Old"'), {
    kind: 'task_delete',
    query: 'Old',
  });

  const mem = parseUiCommand('remember in memory "My studio theme is Cyber Cyan"');
  assert.equal(mem.kind, 'memory_add');

  assert.deepEqual(parseUiCommand('agent page a jaw'), {
    kind: 'navigate',
    section: 'agents',
    label: 'Agents',
  });

  const banglishTask = parseUiCommand('task add koro Record intro video');
  assert.equal(banglishTask.kind, 'task_add');
  if (banglishTask.kind === 'task_add') {
    assert.equal(banglishTask.title, 'Record intro video');
  }

  const banglishMem = parseUiCommand('memory te add koro Boss prefers 4K');
  assert.equal(banglishMem.kind, 'memory_add');
});
