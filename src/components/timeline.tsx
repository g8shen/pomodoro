import { useEffect, useMemo, useState } from "react";
import { formatMinutesForDisplay } from "../lib/time";
import type { PomodoroSession, PomodoroTask } from "../types";

const HOUR_PX = 72;
const MIN_SPAN_HOURS = 4;
const HOUR_MS = 3_600_000;
const MIN_GAP_LABEL_MS = 60_000;

type Block = {
  session: PomodoroSession;
  start: number;
  end: number;
  lane: number;
  lanes: number;
};

function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function addDays(dayStart: number, days: number): number {
  const d = new Date(dayStart);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function hourLabel(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric" });
}

/** Sessions shouldn't overlap, but bad data can; overlapping runs share the row width side by side. */
function layoutBlocks(sessions: PomodoroSession[], dayStart: number, dayEnd: number): Block[] {
  const items = sessions
    .map((session) => ({
      session,
      start: Math.max(dayStart, new Date(session.startedAt).getTime()),
      end: Math.min(dayEnd, new Date(session.endedAt).getTime())
    }))
    .filter((item) => item.end > item.start)
    .sort((a, b) => a.start - b.start || a.end - b.end);

  const blocks: Block[] = [];
  let cluster: Block[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = Number.NEGATIVE_INFINITY;

  const closeCluster = () => {
    for (const block of cluster) {
      block.lanes = laneEnds.length;
    }
    cluster = [];
    laneEnds = [];
  };

  for (const item of items) {
    if (item.start >= clusterEnd) {
      closeCluster();
    }
    let lane = laneEnds.findIndex((end) => end <= item.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(item.end);
    } else {
      laneEnds[lane] = item.end;
    }
    const block: Block = { ...item, lane, lanes: 1 };
    cluster.push(block);
    blocks.push(block);
    clusterEnd = Math.max(clusterEnd, item.end);
  }
  closeCluster();
  return blocks;
}

export function DayTimeline({
  sessions,
  taskById,
  colorFor
}: {
  sessions: PomodoroSession[];
  taskById: Map<string, PomodoroTask>;
  colorFor: (session: PomodoroSession) => string;
}) {
  const [now, setNow] = useState(() => Date.now());
  const today = startOfDay(now);
  const [dayStart, setDayStart] = useState(today);
  const dayEnd = addDays(dayStart, 1);
  const isToday = dayStart === today;

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  const blocks = useMemo(() => layoutBlocks(sessions, dayStart, dayEnd), [sessions, dayStart, dayEnd]);

  const totalMinutes = useMemo(
    () => blocks.reduce((sum, b) => sum + Math.max(0, Math.round(b.session.focusedSeconds / 60)), 0),
    [blocks]
  );

  // Fit the visible window to the day's sessions (plus "now" on today), padded to whole hours.
  const range = useMemo(() => {
    if (blocks.length === 0) {
      return null;
    }
    let first = Math.min(...blocks.map((b) => b.start));
    let last = Math.max(...blocks.map((b) => b.end));
    if (isToday) {
      first = Math.min(first, now);
      last = Math.max(last, now);
    }
    let from = Math.floor((first - dayStart) / HOUR_MS);
    let to = Math.ceil((last - dayStart) / HOUR_MS);
    if (to - from < MIN_SPAN_HOURS) {
      const pad = MIN_SPAN_HOURS - (to - from);
      from = Math.max(0, from - Math.floor(pad / 2));
      to = Math.min(24, from + MIN_SPAN_HOURS);
      from = Math.max(0, to - MIN_SPAN_HOURS);
    }
    return { from: dayStart + from * HOUR_MS, hours: to - from };
  }, [blocks, isToday, now, dayStart]);

  const gaps = useMemo(() => {
    const sorted = [...blocks].sort((a, b) => a.start - b.start);
    const result: Array<{ start: number; end: number }> = [];
    let cursor = sorted[0]?.end ?? 0;
    for (const block of sorted.slice(1)) {
      if (block.start - cursor >= MIN_GAP_LABEL_MS) {
        result.push({ start: cursor, end: block.start });
      }
      cursor = Math.max(cursor, block.end);
    }
    return result;
  }, [blocks]);

  const y = (ms: number) => ((ms - (range?.from ?? 0)) / HOUR_MS) * HOUR_PX;
  const dayLabel = new Date(dayStart).toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
  const navButton =
    "inline-flex h-7 items-center justify-center rounded-md border border-zinc-800 px-2.5 text-xs font-medium text-zinc-400 transition hover:border-zinc-600 hover:bg-zinc-800 hover:text-zinc-100 disabled:pointer-events-none disabled:opacity-40";

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold tracking-wide text-zinc-300">Day Timeline</h2>
          <p className="text-xs text-zinc-500">
            {dayLabel}
            {blocks.length > 0 ? (
              <>
                {" · "}
                {blocks.length} session{blocks.length === 1 ? "" : "s"} · {formatMinutesForDisplay(totalMinutes)} focused
              </>
            ) : null}
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" aria-label="Previous day" className={navButton} onClick={() => setDayStart(addDays(dayStart, -1))}>
            ‹
          </button>
          <button type="button" className={navButton} disabled={isToday} onClick={() => setDayStart(today)}>
            Today
          </button>
          <button
            type="button"
            aria-label="Next day"
            className={navButton}
            disabled={dayStart >= today}
            onClick={() => setDayStart(addDays(dayStart, 1))}
          >
            ›
          </button>
        </div>
      </div>

      {range === null ? (
        <p className="rounded-md border border-dashed border-zinc-800 px-3 py-6 text-center text-sm text-zinc-500">
          No focus sessions {isToday ? "yet today" : "on this day"}.
        </p>
      ) : (
        <div className="max-h-[36rem] overflow-y-auto rounded-md border border-zinc-800 bg-zinc-950/60 py-3 pr-3">
          <div className="relative ml-14" style={{ height: range.hours * HOUR_PX }}>
            {Array.from({ length: range.hours + 1 }, (_, i) => {
              const at = range.from + i * HOUR_MS;
              return (
                <div key={i} className="absolute inset-x-0" style={{ top: i * HOUR_PX }}>
                  <span className="absolute -left-14 -top-2 w-12 text-right text-[11px] tabular-nums text-zinc-600">
                    {hourLabel(at)}
                  </span>
                  <div className="border-t border-zinc-800/80" />
                </div>
              );
            })}

            {gaps.map((gap) => {
              const height = y(gap.end) - y(gap.start);
              if (height < 14) {
                return null;
              }
              return (
                <div
                  key={`gap-${gap.start}`}
                  className="absolute inset-x-0 flex items-center justify-center"
                  style={{ top: y(gap.start), height }}
                >
                  <span className="rounded-full bg-zinc-950 px-2 text-[10px] text-zinc-600">
                    {formatMinutesForDisplay((gap.end - gap.start) / 60_000)} break
                  </span>
                </div>
              );
            })}

            {blocks.map((block) => {
              const { session } = block;
              const task = session.taskId ? taskById.get(session.taskId) ?? null : null;
              const color = colorFor(session);
              const top = y(block.start);
              const height = Math.max(6, y(block.end) - top - 2);
              const name = task ? task.name : "Unassigned";
              const minutes = formatMinutesForDisplay(session.focusedSeconds / 60);
              const times = `${clock(block.start)} – ${clock(block.end)}`;
              const roomy = height >= 34;
              return (
                <div
                  key={`${session.startedAt}|${session.endedAt}`}
                  title={[`${name} · ${minutes}`, times, session.note].filter(Boolean).join("\n")}
                  className="absolute overflow-hidden rounded-md border-l-[3px] px-2 text-[11px] leading-4"
                  style={{
                    top: top + 1,
                    height,
                    left: `calc(${(block.lane / block.lanes) * 100}% + 0.5rem)`,
                    width: `calc(${100 / block.lanes}% - 0.5rem - 2px)`,
                    borderColor: color,
                    backgroundColor: `${color}26`,
                    color
                  }}
                >
                  <div className={`flex min-w-0 items-baseline gap-2 ${roomy ? "pt-1" : height >= 16 ? "" : "hidden"}`}>
                    <span className="truncate font-medium">{name}</span>
                    {!roomy ? <span className="shrink-0 tabular-nums opacity-70">{minutes}</span> : null}
                  </div>
                  {roomy ? (
                    <div className="truncate tabular-nums text-zinc-400">
                      {times} · {minutes}
                    </div>
                  ) : null}
                </div>
              );
            })}

            {isToday && now >= range.from && now <= range.from + range.hours * HOUR_MS ? (
              <div className="pointer-events-none absolute inset-x-0 z-10" style={{ top: y(now) }}>
                <div className="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-rose-500" />
                <div className="border-t border-rose-500/70" />
              </div>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
