/**
 * MIKI Session Automation Scheduler & APScheduler Export (Phase 7)
 * ----------------------------------------------------------------
 * Runs lightweight scheduled checks honestly while the Command Center tab is
 * open, and exports a real Python APScheduler starter script for 24/7 PC runs.
 */

import type { ScheduledJob } from '../types/miki';

export const STORAGE_KEY_SCHEDULED_JOBS = 'miki.scheduledJobs.v1';

export function getDefaultScheduledJobs(nowMs: number = Date.now()): ScheduledJob[] {
  return [
    {
      id: 'job-bridge-health',
      name: 'PC Bridge Health Check',
      intervalMinutes: 15,
      action: 'bridge-health',
      enabled: false,
      nextRunAtMs: nowMs + 15 * 60_000,
    },
    {
      id: 'job-live-trends',
      name: 'Live News Brief Refresh',
      intervalMinutes: 60,
      action: 'live-trends-brief',
      enabled: false,
      nextRunAtMs: nowMs + 60 * 60_000,
    },
    {
      id: 'job-vault-audit',
      name: 'Vault Summary Snapshot',
      intervalMinutes: 180,
      action: 'vault-audit',
      enabled: false,
      nextRunAtMs: nowMs + 180 * 60_000,
    },
  ];
}

export function getDueScheduledJobs(jobs: ScheduledJob[], nowMs: number = Date.now()): ScheduledJob[] {
  return jobs.filter((j) => j.enabled && nowMs >= j.nextRunAtMs);
}

export function advanceJobNextRun(job: ScheduledJob, nowMs: number = Date.now()): ScheduledJob {
  const safeMinutes = Math.max(1, Math.min(1440, job.intervalMinutes));
  return {
    ...job,
    lastRun: new Date(nowMs).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }),
    nextRunAtMs: nowMs + safeMinutes * 60_000,
  };
}

export function loadLocalScheduledJobs(): ScheduledJob[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY_SCHEDULED_JOBS);
    if (!raw) return getDefaultScheduledJobs();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0
      ? (parsed as ScheduledJob[])
      : getDefaultScheduledJobs();
  } catch {
    return getDefaultScheduledJobs();
  }
}

export function saveLocalScheduledJobs(jobs: ScheduledJob[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY_SCHEDULED_JOBS, JSON.stringify(jobs));
  } catch {
    // Ignore storage quota errors
  }
}

export function buildApSchedulerPythonScript(jobs: ScheduledJob[]): string {
  const lines = [
    '"""',
    'MIKI AI — 24/7 Local Automation Scheduler (APScheduler)',
    'Install: pip install apscheduler',
    'Run:     python miki_scheduler.py',
    '"""',
    'import datetime',
    'import logging',
    'from apscheduler.schedulers.blocking import BlockingScheduler',
    '',
    'logging.basicConfig(level=logging.INFO, format="%(asctime)s %(message)s")',
    'scheduler = BlockingScheduler()',
    '',
  ];

  for (const job of jobs) {
    const fnName = `job_${job.id.replace(/[^a-zA-Z0-9_]/g, '_')}`;
    const mins = Math.max(1, Math.round(job.intervalMinutes));
    lines.push(
      `@scheduler.scheduled_job("interval", minutes=${mins}, id="${job.id}")`,
      `def ${fnName}():`,
      `    logging.info("Triggering MIKI job: ${job.name.replace(/"/g, "'")} (${job.action}) at %s", datetime.datetime.now().isoformat())`,
      '    # TODO: Connect to your authenticated local miki_bridge.py HTTP/WS endpoint',
      ''
    );
  }

  lines.push(
    'if __name__ == "__main__":',
    '    logging.info("MIKI APScheduler started with %d jobs", len(scheduler.get_jobs()))',
    '    scheduler.start()',
    ''
  );

  return lines.join('\n');
}
