import { CheckCircle2, Circle, Clock3 } from 'lucide-react';
import type { MissionItem } from '../types/miki';

interface MissionTimelineProps {
  missions: MissionItem[];
  onToggleMission: (id: string) => void;
}

export function MissionTimeline({
  missions,
  onToggleMission,
}: MissionTimelineProps) {
  const completedCount = missions.filter((m) => m.status === 'completed').length;

  return (
    <section className="miki-panel rounded-2xl p-3.5 flex flex-col shrink-0">
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <h2 className="text-sm font-semibold tracking-wide text-slate-100">
          Mission Timeline
        </h2>
        <span className="font-mono text-[11px] tabular-nums text-slate-400">
          {completedCount}/{missions.length} done
        </span>
      </div>

      {missions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-sky-400/18 bg-[#060D1A]/55 px-3 py-5 text-center text-[11px] text-slate-400">
          No scheduled missions yet.
        </div>
      ) : (
      <ol className="relative space-y-1 flex flex-col">
        {missions.map((mission, idx) => {
          const isCompleted = mission.status === 'completed';
          const isInProgress = mission.status === 'in-progress';
          const isLast = idx === missions.length - 1;

          return (
            <li key={mission.id} className="relative pl-6">
              {!isLast ? (
                <span
                  aria-hidden="true"
                  className="absolute left-[7px] top-4 h-full w-px bg-sky-400/18"
                />
              ) : null}

              <button
                type="button"
                onClick={() => onToggleMission(mission.id)}
                aria-label={`${mission.title} (${mission.status}). Click to advance status.`}
                className="group flex w-full items-start justify-between gap-3 rounded-xl px-2 py-1 text-left transition-colors hover:bg-sky-400/8 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-sky-400/60"
              >
                <span className="absolute left-0 top-1.5 flex h-4 w-4 items-center justify-center rounded-full bg-[#0A1324]">
                  {isCompleted ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                  ) : isInProgress ? (
                    <Clock3 className="h-4 w-4 text-sky-300" />
                  ) : (
                    <Circle className="h-3.5 w-3.5 text-slate-500 group-hover:text-sky-300" />
                  )}
                </span>

                <div className="min-w-0">
                  <div
                    className={`text-xs font-medium truncate ${
                      isCompleted ? 'text-slate-400 line-through' : 'text-slate-100'
                    }`}
                  >
                    {mission.title}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {mission.agent}
                    <span className="mx-1.5" aria-hidden="true">·</span>
                    <span
                      className={
                        isCompleted
                          ? 'text-emerald-400'
                          : isInProgress
                          ? 'text-sky-300'
                          : 'text-slate-400'
                      }
                    >
                      {mission.status === 'in-progress'
                        ? 'In progress'
                        : mission.status === 'completed'
                        ? 'Completed'
                        : 'Scheduled'}
                    </span>
                  </div>
                </div>
                <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-400">
                  {mission.time}
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      )}
    </section>
  );
}
