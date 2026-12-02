import type { BlockType, PlannedBlock, PomodoroSession, PomodoroTask, Repeat } from "../types";
import { localDayKey } from "./time";

export const MINUTE_MS = 60_000;
export const DAY_MINUTES = 24 * 60;

export const REPEAT_LABELS: Record<Repeat, string> = {
  none: "Does not repeat",
  daily: "Every day",
  weekdays: "Every weekday (Mon–Fri)",
  weekly: "Every week"
};

export type Occurrence = {
  block: PlannedBlock;
  type: BlockType | undefined;
  day: string;
  start: number;
  end: number;
};

export function startOfDay(ms: number): number {
  const d = new Date(ms);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

export function addDays(dayStart: number, days: number): number {
  const d = new Date(dayStart);
  d.setDate(d.getDate() + days);
  return d.getTime();
}

/** Monday of the week containing `ms`. */
export function startOfWeek(ms: number): number {
  const day = startOfDay(ms);
  return addDays(day, -((new Date(day).getDay() + 6) % 7));
}

export function dayKeyToMs(key: string): number {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).getTime();
}

/** Local wall-clock time on `dayStart`; uses setHours so DST days still line up. */
export function atMinute(dayStart: number, minute: number): number {
  const d = new Date(dayStart);
  d.setHours(0, minute, 0, 0);
  return d.getTime();
}

export function minuteToTimeInput(minute: number): string {
  const clamped = Math.max(0, Math.min(DAY_MINUTES - 1, minute));
  return `${String(Math.floor(clamped / 60)).padStart(2, "0")}:${String(clamped % 60).padStart(2, "0")}`;
}

export function timeInputToMinute(value: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  return match ? Number(match[1]) * 60 + Number(match[2]) : null;
}

export function formatMinuteOfDay(minute: number): string {
  return new Date(atMinute(startOfDay(Date.now()), minute)).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** Default time offered when a due date is picked: the usual "due by midnight" deadline. */
export const DEFAULT_DUE_TIME = "23:59";

/** When a task is due: its date at dueTime, or the end of that day when no time is set. Null if undated. */
export function taskDueMs(task: Pick<PomodoroTask, "dueDate" | "dueTime">): number | null {
  if (!task.dueDate) {
    return null;
  }
  const minute = task.dueTime ? timeInputToMinute(task.dueTime) : null;
  const dayStart = dayKeyToMs(task.dueDate);
  return minute === null ? addDays(dayStart, 1) - 1 : atMinute(dayStart, minute);
}

export function isTaskOverdue(task: PomodoroTask, now: number): boolean {
  const due = taskDueMs(task);
  return !task.completedAt && due !== null && due < now;
}

/** Open tasks that are overdue or due before the end of today. */
export function isTaskDueNow(task: PomodoroTask, now: number): boolean {
  const due = taskDueMs(task);
  return !task.completedAt && due !== null && due < addDays(startOfDay(now), 1);
}

function occursOn(block: PlannedBlock, day: string, weekday: number): boolean {
  if (day < block.date || block.skipDates?.includes(day)) {
    return false;
  }
  switch (block.repeat) {
    case "none":
      return day === block.date;
    case "daily":
      return true;
    case "weekdays":
      return weekday >= 1 && weekday <= 5;
    case "weekly":
      return weekday === new Date(dayKeyToMs(block.date)).getDay();
  }
}

/** Every planned block occurring on the given local day, sorted by start time. */
export function occurrencesOn(blocks: PlannedBlock[], types: Map<string, BlockType>, dayStart: number): Occurrence[] {
  const day = localDayKey(new Date(dayStart));
  const weekday = new Date(dayStart).getDay();
  return blocks
    .filter((block) => occursOn(block, day, weekday))
    .map((block) => ({
      block,
      type: types.get(block.typeId),
      day,
      start: atMinute(dayStart, block.startMinute),
      end: atMinute(dayStart, block.endMinute)
    }))
    .sort((a, b) => a.start - b.start || a.end - b.end);
}

/** Planned focus minutes, with overlapping focus blocks merged so double-booking isn't counted twice. */
export function plannedFocusMinutes(occurrences: Occurrence[]): number {
  const ranges = occurrences
    .filter((o) => o.type?.countsAsFocus)
    .map((o) => [o.start, o.end] as const)
    .sort((a, b) => a[0] - b[0]);
  let total = 0;
  let cursor = Number.NEGATIVE_INFINITY;
  for (const [start, end] of ranges) {
    const from = Math.max(start, cursor);
    if (end > from) {
      total += end - from;
    }
    cursor = Math.max(cursor, end);
  }
  return Math.round(total / MINUTE_MS);
}

/** Focused minutes from sessions that ended on the given day (matches "Today's focus"). */
export function focusedMinutesOn(sessions: PomodoroSession[], dayStart: number): number {
  const end = addDays(dayStart, 1);
  return sessions.reduce((sum, session) => {
    const ended = new Date(session.endedAt).getTime();
    return ended >= dayStart && ended < end ? sum + Math.max(0, Math.round(session.focusedSeconds / 60)) : sum;
  }, 0);
}

export function percent(part: number, whole: number): number | null {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

/** Focus minutes recorded against each task. */
export function spentMinutesByTask(sessions: PomodoroSession[]): Map<string, number> {
  const totals = new Map<string, number>();
  for (const session of sessions) {
    if (session.taskId) {
      totals.set(session.taskId, (totals.get(session.taskId) ?? 0) + session.focusedSeconds / 60);
    }
  }
  return totals;
}

/** Planned minutes still ahead (from `now`) for each task, looking `days` days forward. */
export function scheduledMinutesByTask(
  blocks: PlannedBlock[],
  types: Map<string, BlockType>,
  now: number,
  days = 28
): Map<string, number> {
  const totals = new Map<string, number>();
  if (!blocks.some((block) => block.taskId)) {
    return totals;
  }
  const linked = blocks.filter((block) => block.taskId);
  const today = startOfDay(now);
  for (let i = 0; i < days; i += 1) {
    for (const o of occurrencesOn(linked, types, addDays(today, i))) {
      const from = Math.max(o.start, now);
      if (o.end > from) {
        totals.set(o.block.taskId!, (totals.get(o.block.taskId!) ?? 0) + (o.end - from) / MINUTE_MS);
      }
    }
  }
  return totals;
}

/**
 * Earliest gap of `duration` minutes that doesn't overlap a planned block, starting at `fromMs`,
 * searching the calendar's working hours over the next week. Falls back to `fromMs` rounded up.
 */
export function findFreeSlot(
  blocks: PlannedBlock[],
  types: Map<string, BlockType>,
  fromMs: number,
  duration: number,
  startHour: number,
  endHour: number
): { dayStart: number; startMinute: number } {
  const step = 15;
  const firstDay = startOfDay(fromMs);
  const nowMinute = Math.ceil((fromMs - firstDay) / MINUTE_MS / step) * step;
  for (let i = 0; i < 7; i += 1) {
    const dayStart = addDays(firstDay, i);
    const busy = occurrencesOn(blocks, types, dayStart).map((o) => [o.block.startMinute, o.block.endMinute] as const);
    const earliest = Math.max(startHour * 60, i === 0 ? nowMinute : 0);
    for (let start = earliest; start + duration <= endHour * 60; start += step) {
      if (!busy.some(([s, e]) => start < e && start + duration > s)) {
        return { dayStart, startMinute: start };
      }
    }
  }
  return { dayStart: firstDay, startMinute: Math.min(DAY_MINUTES - duration, nowMinute) };
}
