export type Mode = "focus" | "rest";

/** A to-do. Tags usually say which class/project it belongs to. */
export interface PomodoroTask {
  id: string;
  name: string;
  createdAt: string;
  /** Set when the task is checked off. */
  completedAt?: string;
  /** Inherited by every focus session run on this task. */
  tagIds?: string[];
  /** Local day (YYYY-MM-DD). */
  dueDate?: string;
  /** Local time of day (HH:MM) on dueDate; without it the task is due at the end of that day. */
  dueTime?: string;
  /** How much focus time the task should take. */
  estimateMinutes?: number;
}

export interface PomodoroTag {
  id: string;
  name: string;
  color: string;
  createdAt: string;
}

export interface PomodoroSession {
  startedAt: string;
  endedAt: string;
  taskId: string | null;
  focusedSeconds: number;
  note?: string;
  tagIds?: string[];
  /**
   * Set when focus was cut short (switched to rest or reset) instead of running out. The time still
   * counts toward focus minutes, but the session doesn't count as a completed pomodoro.
   */
  stoppedEarly?: true;
}

/** A user-defined kind of calendar block, e.g. Focus, Meeting, Lunch. */
export interface BlockType {
  id: string;
  name: string;
  color: string;
  /** Planned time of this type counts toward "planned focus" when computing % focused. */
  countsAsFocus: boolean;
}

export type Repeat = "none" | "daily" | "weekdays" | "weekly";

/** A planned block on the calendar. Times are local minutes from midnight so repeats keep their wall-clock time. */
export interface PlannedBlock {
  id: string;
  typeId: string;
  title: string;
  /** Local day (YYYY-MM-DD) of the block, or the first day of a repeating series. */
  date: string;
  startMinute: number;
  endMinute: number;
  repeat: Repeat;
  /** Days (YYYY-MM-DD) removed from a repeating series. */
  skipDates?: string[];
  /** Task this time is reserved for. */
  taskId?: string;
  /**
   * Timer lengths (minutes) when the block was created, so planned focus can allow for breaks
   * without past days changing when the timer settings do. Older blocks use the current settings.
   */
  cycle?: PomodoroCycle;
}

export type CalendarViewMode = "day" | "week";

export interface PomodoroCycle {
  focus: number;
  rest: number;
}

export interface PomodoroState {
  targetPerDay: number;
  focusMinutes: number;
  restMinutes: number;
  autoSwitch: boolean;
  activeTaskId: string | null;
  tasks: PomodoroTask[];
  tags: PomodoroTag[];
  activeTagIds: string[];
  sessions: PomodoroSession[];
  draftNote: string;
  blockTypes: BlockType[];
  plannedBlocks: PlannedBlock[];
  calendarStartHour: number;
  calendarEndHour: number;
  /** View the calendar opens in. */
  calendarDefaultView: CalendarViewMode;
  /** Which round of built-in block types has been added, so a new one shows up once and stays deleted if removed. */
  blockTypesVersion: number;
}
