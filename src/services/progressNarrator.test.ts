import assert from 'node:assert/strict';
import test from 'node:test';
import { ProgressNarrator, type ProgressNarrationEvent } from './progressNarrator';

test('ProgressNarrator emits reassurance when task runs longer than threshold', async () => {
  const events: ProgressNarrationEvent[] = [];
  const narrator = new ProgressNarrator({
    firstDelayMs: 40,
    secondDelayMs: 120,
    repeatDelayMs: 80,
    cooldownMs: 10,
    maxNudgesPerTask: 2,
    onNarrate: (ev) => events.push(ev),
  });

  narrator.start('t1', '4K ভিডিও রেন্ডার');
  await new Promise((r) => setTimeout(r, 70));
  assert.equal(events.length, 1);
  assert.ok(events[0].message.includes('সাথেই থাকুন'));
  assert.ok(events[0].message.includes('একসাথে অনেক কাজ'));

  narrator.finish('t1');
  assert.equal(narrator.getActiveTasks().length, 0);
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(events.length, 1);
});

test('ProgressNarrator stays silent if task finishes quickly', async () => {
  const events: ProgressNarrationEvent[] = [];
  const narrator = new ProgressNarrator({
    firstDelayMs: 60,
    cooldownMs: 10,
    onNarrate: (ev) => events.push(ev),
  });

  narrator.start('fast', 'Quick lookup');
  await new Promise((r) => setTimeout(r, 15));
  narrator.finish('fast');
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(events.length, 0);
});

test('ProgressNarrator tracks concurrent tasks and reports count', async () => {
  const events: ProgressNarrationEvent[] = [];
  const activeSnapshots: number[] = [];
  const narrator = new ProgressNarrator({
    firstDelayMs: 40,
    cooldownMs: 200,
    maxNudgesPerTask: 1,
    onNarrate: (ev) => events.push(ev),
    onActiveChange: (list) => activeSnapshots.push(list.length),
  });

  narrator.start('a', 'Code audit');
  narrator.start('b', 'Video export');
  assert.equal(narrator.getActiveTasks().length, 2);

  await new Promise((r) => setTimeout(r, 80));
  assert.equal(events.length, 1);
  assert.equal(events[0].activeCount, 2);
  assert.ok(events[0].message.includes('2টি কাজ'));

  narrator.clear();
  assert.equal(narrator.getActiveTasks().length, 0);
  assert.ok(activeSnapshots.includes(2));
  assert.equal(activeSnapshots[activeSnapshots.length - 1], 0);
});
