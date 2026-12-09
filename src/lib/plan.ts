import type { BlockType, PlannedBlock, PomodoroCycle, PomodoroSession, PomodoroTask, Repeat } from "../types";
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

/** A block length for editing: "45m", "2h", "1h 30m". */
export function formatLength(minutes: number): string {
  const safe = Math.max(0, Math.round(minutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  if (h === 0) {
    return `${m}m`;
  }
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/**
 * Read a typed length in minutes. A bare number is minutes ("90"); also "1:30", "1.5h", "1h30", "1h 30m",
 * "45 min". Returns null for anything else or a length of zero.
 */
export function parseLength(value: string): number | null {
  const text = value.trim().toLowerCase();
  let minutes: number | null = null;
  const clock = /^(\d+):([0-5]?\d)$/.exec(text);
  const units = /^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*(?:m(?:in(?:ute)?s?)?)?)?$/.exec(text);
  if (/^\d+$/.test(text)) {
    minutes = Number(text);
  } else if (clock) {
    minutes = Number(clock[1]) * 60 + Number(clock[2]);
  } else if (units && (units[1] || units[2])) {
    minutes = Math.round(Number(units[1] ?? 0) * 60) + Number(units[2] ?? 0);
  }
  return minutes !== null && minutes > 0 ? minutes : null;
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

export type PlannedFocus = {
  /** Focus you can actually do in the planned time once breaks are taken out. */
  minutes: number;
  /** Full focus rounds that fit. */
  pomodoros: number;
};

/**
 * How a stretch of `length` minutes splits into focus rounds: whole focus+rest cycles, then a final
 * round that counts if a full focus fits (its break can spill past the block). 2h at 25/5 → 100 min, 4.
 * A stretch shorter than one focus round still plans one (shorter) round: 20 min at 25/5 → 20 min, 1.
 */
export function focusInStretch(length: number, cycle: PomodoroCycle): PlannedFocus {
  const period = cycle.focus + cycle.rest;
  const full = Math.floor(length / period);
  const rest = length - full * period;
  const lastRound = rest >= cycle.focus || (full === 0 && rest > 0);
  return {
    minutes: full * cycle.focus + Math.min(rest, cycle.focus),
    pomodoros: full + (lastRound ? 1 : 0)
  };
}

/** Shortest block holding `focus` minutes of focus with breaks between rounds (the inverse of focusInStretch). */
export function blockLengthForFocus(focus: number, cycle: PomodoroCycle): number {
  const rounds = Math.max(1, Math.ceil(focus / cycle.focus));
  return focus + (rounds - 1) * cycle.rest;
}

/**
 * Planned focus for a day, allowing for breaks. Overlapping focus blocks are merged so double-booking
 * isn't counted twice; a merged stretch uses the timer lengths of the block that starts it.
 */
export function plannedFocus(occurrences: Occurrence[], fallback: PomodoroCycle): PlannedFocus {
  const ranges = occurrences
    .filter((o) => o.type?.countsAsFocus)
    .map((o) => ({ start: o.start, end: o.end, cycle: o.block.cycle ?? fallback }))
    .sort((a, b) => a.start - b.start);
  const merged: typeof ranges = [];
  for (const range of ranges) {
    const last = merged[merged.length - 1];
    if (last && range.start <= last.end) {
      last.end = Math.max(last.end, range.end);
    } else {
      merged.push({ ...range });
    }
  }
  return merged.reduce<PlannedFocus>(
    (total, range) => {
      const part = focusInStretch(Math.round((range.end - range.start) / MINUTE_MS), range.cycle);
      return { minutes: total.minutes + part.minutes, pomodoros: total.pomodoros + part.pomodoros };
    },
    { minutes: 0, pomodoros: 0 }
  );
}

/** Focus sessions that ended on the given day. */
export function sessionsOn(sessions: PomodoroSession[], dayStart: number): number {
  const end = addDays(dayStart, 1);
  return sessions.filter((session) => {
    const ended = new Date(session.endedAt).getTime();
    return !session.stoppedEarly && ended >= dayStart && ended < end;
  }).length;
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

/**
 * Planned focus minutes still ahead (from `now`) for each task, looking `days` days forward.
 * Focus blocks count their focus rounds only (breaks excluded), matching how estimates are spent.
 */
export function scheduledMinutesByTask(
  blocks: PlannedBlock[],
  types: Map<string, BlockType>,
  now: number,
  fallback: PomodoroCycle,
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
        let minutes = (o.end - from) / MINUTE_MS;
        if (o.type?.countsAsFocus) {
          const cycle = o.block.cycle ?? fallback;
          const focusBy = (ms: number) => focusInStretch((ms - o.start) / MINUTE_MS, cycle).minutes;
          minutes = focusBy(o.end) - focusBy(from);
        }
        totals.set(o.block.taskId!, (totals.get(o.block.taskId!) ?? 0) + minutes);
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
