export interface ActiveTaskEntry {
  id: string;
  label: string;
  startedAt: number;
  nudgesSent: number;
}

export interface ProgressNarrationEvent {
  taskId: string;
  label: string;
  elapsedSec: number;
  nudgeIndex: number;
  activeCount: number;
  message: string;
}

export interface ProgressNarratorOptions {
  /** Delay before first reassurance update (default 6000 ms). */
  firstDelayMs?: number;
  /** Delay before second update (default 18000 ms). */
  secondDelayMs?: number;
  /** Interval for subsequent updates (default 20000 ms). */
  repeatDelayMs?: number;
  /** Maximum spoken updates per single task to avoid spam (default 4). */
  maxNudgesPerTask?: number;
  /** Minimum gap between any two spoken updates across concurrent tasks (default 5500 ms). */
  cooldownMs?: number;
  /** Called whenever a long-running task should reassure the user. */
  onNarrate: (event: ProgressNarrationEvent) => void;
  /** Called whenever the active task list changes (for subtle UI status pill). */
  onActiveChange?: (tasks: Array<{ id: string; label: string; startedAt: number }>) => void;
}

function buildBengaliReassurance(
  label: string,
  elapsedSec: number,
  nudgeIndex: number,
  activeCount: number
): string {
  const shortLabel = label.trim().slice(0, 48) || 'এই কাজটা';
  const parallelHint =
    activeCount > 1
      ? ` আমি এখন একসাথে ${activeCount}টি কাজ চালাচ্ছি।`
      : ' চাইলে এর মাঝে অন্য কোনো কাজও বলতে পারেন, আমি একসাথে অনেক কাজ সামলাতে পারি।';

  if (nudgeIndex === 0) {
    return `বস, "${shortLabel}" কাজটা করছি — একটু সময় লাগছে, সাথেই থাকুন।${parallelHint}`;
  }
  if (nudgeIndex === 1) {
    return `এখনো "${shortLabel}" প্রসেস হচ্ছে (${elapsedSec} সেকেন্ড চলছে)। কাজটা শেষ হলেই জানাচ্ছি, সাথেই থাকুন।`;
  }
  if (nudgeIndex === 2) {
    return `"${shortLabel}" প্রায় মাঝপথে — একটু বড় কাজ তাই সময় নিচ্ছে। আর কোনো নির্দেশ থাকলে নির্ভয়ে বলুন।`;
  }
  return `"${shortLabel}" ব্যাকগ্রাউন্ডে চলছে (${elapsedSec} সেকেন্ড)। শেষ হওয়ামাত্র আপনাকে আপডেট দিচ্ছি বস।`;
}

/**
 * Tracks concurrent long-running tasks and emits calm, reassuring Bengali
 * status updates so the AI never stays awkwardly silent during heavy work.
 */
export class ProgressNarrator {
  private tasks = new Map<string, ActiveTaskEntry>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private lastNarratedAt = 0;
  private readonly firstDelayMs: number;
  private readonly secondDelayMs: number;
  private readonly repeatDelayMs: number;
  private readonly maxNudgesPerTask: number;
  private readonly cooldownMs: number;
  private readonly onNarrate: ProgressNarratorOptions['onNarrate'];
  private readonly onActiveChange?: ProgressNarratorOptions['onActiveChange'];

  constructor(options: ProgressNarratorOptions) {
    this.firstDelayMs = options.firstDelayMs ?? 6000;
    this.secondDelayMs = options.secondDelayMs ?? 18000;
    this.repeatDelayMs = options.repeatDelayMs ?? 20000;
    this.maxNudgesPerTask = options.maxNudgesPerTask ?? 4;
    this.cooldownMs = options.cooldownMs ?? 5500;
    this.onNarrate = options.onNarrate;
    this.onActiveChange = options.onActiveChange;
  }

  private emitActive() {
    if (!this.onActiveChange) return;
    const list = Array.from(this.tasks.values()).map((t) => ({
      id: t.id,
      label: t.label,
      startedAt: t.startedAt,
    }));
    this.onActiveChange(list);
  }

  private scheduleNext(taskId: string) {
    const existing = this.timers.get(taskId);
    if (existing) clearTimeout(existing);

    const task = this.tasks.get(taskId);
    if (!task || task.nudgesSent >= this.maxNudgesPerTask) {
      this.timers.delete(taskId);
      return;
    }

    const delay =
      task.nudgesSent === 0
        ? this.firstDelayMs
        : task.nudgesSent === 1
          ? Math.max(2000, this.secondDelayMs - this.firstDelayMs)
          : this.repeatDelayMs;

    const timer = setTimeout(() => {
      this.timers.delete(taskId);
      const current = this.tasks.get(taskId);
      if (!current) return;

      const now = Date.now();
      // Respect cross-task cooldown so concurrent tasks don't talk over each other
      if (now - this.lastNarratedAt < this.cooldownMs) {
        const retry = setTimeout(() => {
          this.scheduleNext(taskId);
        }, this.cooldownMs - (now - this.lastNarratedAt) + 250);
        this.timers.set(taskId, retry);
        return;
      }

      const elapsedSec = Math.max(1, Math.round((now - current.startedAt) / 1000));
      const nudgeIndex = current.nudgesSent;
      current.nudgesSent += 1;
      this.lastNarratedAt = now;

      const message = buildBengaliReassurance(
        current.label,
        elapsedSec,
        nudgeIndex,
        this.tasks.size
      );

      this.onNarrate({
        taskId: current.id,
        label: current.label,
        elapsedSec,
        nudgeIndex,
        activeCount: this.tasks.size,
        message,
      });

      this.scheduleNext(taskId);
    }, delay);

    this.timers.set(taskId, timer);
  }

  start(id: string, label: string) {
    if (this.tasks.has(id)) {
      const existing = this.tasks.get(id)!;
      existing.label = label;
      this.emitActive();
      return;
    }
    this.tasks.set(id, {
      id,
      label,
      startedAt: Date.now(),
      nudgesSent: 0,
    });
    this.emitActive();
    this.scheduleNext(id);
  }

  finish(id: string) {
    const timer = this.timers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
    if (this.tasks.delete(id)) {
      this.emitActive();
    }
  }

  getActiveTasks(): Array<{ id: string; label: string; startedAt: number }> {
    return Array.from(this.tasks.values()).map((t) => ({
      id: t.id,
      label: t.label,
      startedAt: t.startedAt,
    }));
  }

  clear() {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this.tasks.clear();
    this.emitActive();
  }
}
