import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  advanceJobNextRun,
  buildApSchedulerPythonScript,
  getDefaultScheduledJobs,
  getDueScheduledJobs,
} from './scheduler';

describe('scheduler', () => {
  it('returns only enabled jobs whose nextRunAtMs has passed', () => {
    const base = 1_000_000;
    const jobs = getDefaultScheduledJobs(base).map((j, idx) =>
      idx === 0 ? { ...j, enabled: true, nextRunAtMs: base + 1000 } : j
    );
    assert.equal(getDueScheduledJobs(jobs, base + 500).length, 0);
    assert.equal(getDueScheduledJobs(jobs, base + 1500).length, 1);

    const advanced = advanceJobNextRun(jobs[0], base + 1500);
    assert.equal(advanced.nextRunAtMs > base + 1500, true);
    assert.equal(typeof advanced.lastRun, 'string');
  });

  it('generates a valid Python APScheduler script containing all jobs', () => {
    const py = buildApSchedulerPythonScript(getDefaultScheduledJobs(1000));
    assert.equal(py.includes('BlockingScheduler'), true);
    assert.equal(py.includes('job-bridge-health'), true);
    assert.equal(py.includes('minutes=15'), true);
  });
});
