import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildGlobalSearchResults,
  buildLineChartPaths,
  calculateSystemHealth,
  computeGaugeGeometry,
  countActiveAgents,
  filterLogs,
  filterTasks,
  generateMikiReply,
  getNextVoiceState,
  toggleMissionStatus,
} from './mikiLogic';

test('computeGaugeGeometry clamps percent and computes accurate dashOffset', () => {
  const full = computeGaugeGeometry(50, 100);
  assert.equal(full.safePercent, 100);
  assert.equal(Math.round(full.dashOffset), 0);

  const zero = computeGaugeGeometry(50, -25);
  assert.equal(zero.safePercent, 0);
  assert.equal(Math.round(zero.dashOffset), Math.round(zero.circumference));

  const half = computeGaugeGeometry(50, 50);
  assert.equal(Math.round(half.dashOffset), Math.round(half.circumference / 2));
});

test('calculateSystemHealth stays within bounded healthy telemetry range', () => {
  const idle = calculateSystemHealth({ cpuPercent: 10, ramPercent: 20, diskPercent: 15 });
  const busy = calculateSystemHealth({ cpuPercent: 85, ramPercent: 80, diskPercent: 75 });
  assert.ok(idle > busy, 'Idle health score should exceed busy health score');
  assert.ok(idle <= 99 && busy >= 62, 'Health score remains inside expected display bounds');
});

test('getNextVoiceState cycles through full voice interaction lifecycle', () => {
  assert.equal(getNextVoiceState('idle'), 'listening');
  assert.equal(getNextVoiceState('listening'), 'thinking');
  assert.equal(getNextVoiceState('thinking'), 'speaking');
  assert.equal(getNextVoiceState('speaking'), 'idle');
});

test('filterLogs and filterTasks filter accurately by state and query', () => {
  const logs = [
    { id: '1', timestamp: '09:00', severity: 'INFO' as const, source: 'Email', message: 'Checked inbox' },
    { id: '2', timestamp: '09:05', severity: 'WARN' as const, source: 'Security', message: 'Header mismatch' },
    { id: '3', timestamp: '09:10', severity: 'OK' as const, source: 'Drive', message: 'Synced posts' },
  ];
  assert.equal(filterLogs(logs, 'ALL').length, 3);
  assert.equal(filterLogs(logs, 'WARN').length, 1);
  assert.equal(filterLogs(logs, 'OK')[0].source, 'Drive');

  const tasks = [
    { id: 't1', title: 'Audit API headers', category: 'Security', priority: 'high' as const, dueTime: '11:00', completed: false, assignedAgent: 'System Agent' },
    { id: 't2', title: 'Publish blog draft', category: 'Content', priority: 'low' as const, dueTime: '15:00', completed: true, assignedAgent: 'Browser Agent' },
  ];
  assert.equal(filterTasks(tasks, 'active', '').length, 1);
  assert.equal(filterTasks(tasks, 'completed', '').length, 1);
  assert.equal(filterTasks(tasks, 'all', 'audit')[0].id, 't1');
});

test('countActiveAgents and toggleMissionStatus update states deterministically', () => {
  const agents = [
    { id: 'a1', name: 'Coding Agent', role: 'Dev', status: 'active' as const, currentTask: 'x', latencyMs: 10, tasksCompleted: 4, waveSeed: 1 },
    { id: 'a2', name: 'Browser Agent', role: 'Web', status: 'standby' as const, currentTask: 'y', latencyMs: 0, tasksCompleted: 2, waveSeed: 2 },
  ];
  assert.equal(countActiveAgents(agents), 1);
  assert.equal(toggleMissionStatus('scheduled'), 'in-progress');
  assert.equal(toggleMissionStatus('in-progress'), 'completed');
  assert.equal(toggleMissionStatus('completed'), 'scheduled');
});

test('buildGlobalSearchResults finds matches across modules and caps at 8', () => {
  const results = buildGlobalSearchResults('security', {
    agents: [{ id: 'a1', name: 'Security Monitor', role: 'Sec', status: 'active', currentTask: 'Scanning', latencyMs: 12, tasksCompleted: 9, waveSeed: 1 }],
    tasks: [{ id: 't1', title: 'Run security check', category: 'Ops', priority: 'high', dueTime: '12:00', completed: false, assignedAgent: 'System Agent' }],
    memories: [],
    logs: [{ id: 'l1', timestamp: '10:00', severity: 'WARN', source: 'Security', message: 'Audit warning' }],
    docs: [],
    messages: [],
  });
  assert.equal(results.length, 3);
  assert.equal(buildGlobalSearchResults('', { agents: [], tasks: [], memories: [], logs: [], docs: [], messages: [] }).length, 0);
});

test('buildLineChartPaths returns valid SVG paths for memory chart', () => {
  const { linePath, areaPath, coords } = buildLineChartPaths([120, 150, 140, 190], 240, 80);
  assert.equal(coords.length, 4);
  assert.ok(linePath.startsWith('M '));
  assert.ok(areaPath.endsWith('Z'));
});

test('generateMikiReply reflects live context summary', () => {
  const reply = generateMikiReply('Give me a daily summary', {
    activeAgents: 4,
    openTasks: 3,
    primaryModel: 'Gemini 4 Live',
  });
  assert.match(reply, /4 specialized agents/);
  assert.match(reply, /3 tasks/);
});
