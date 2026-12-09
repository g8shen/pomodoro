import type { BlockType, CalendarViewMode, PlannedBlock, PomodoroCycle, PomodoroSession, PomodoroState, PomodoroTag, PomodoroTask, Repeat } from "../types";

const STORAGE_KEY = "pomodoro-data";
export const MAX_NOTE_LENGTH = 2000;
export const MAX_TAG_NAME_LENGTH = 32;
export const TAG_COLORS = ["#22d3ee", "#fb7185", "#a78bfa", "#fbbf24", "#34d399", "#60a5fa", "#f97316", "#f472b6"];
const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const TIME_OF_DAY = /^([01]\d|2[0-3]):[0-5]\d$/;
const REPEATS: Repeat[] = ["none", "daily", "weekdays", "weekly"];
export const MAX_BLOCK_TITLE_LENGTH = 60;
export const MAX_TASK_NAME_LENGTH = 80;
export const MAX_ESTIMATE_MINUTES = 100 * 60;

export const DEFAULT_BLOCK_TYPES: BlockType[] = [
  { id: "focus", name: "Focus", color: "#34d399", countsAsFocus: true },
  { id: "meeting", name: "Meeting", color: "#60a5fa", countsAsFocus: false },
  { id: "lunch", name: "Lunch", color: "#fbbf24", countsAsFocus: false },
  { id: "break", name: "Break", color: "#a78bfa", countsAsFocus: false },
  { id: "exam", name: "Exam", color: "#f87171", countsAsFocus: false }
];

/**
 * Built-in block types added after the first release, by the version that added them. Saved data older
 * than a version gets that version's types once; deleting one afterwards sticks.
 */
const ADDED_BLOCK_TYPES: Array<{ version: number; ids: string[] }> = [{ version: 2, ids: ["exam"] }];
const BLOCK_TYPES_VERSION = 2;

export const EMPTY_STATE: PomodoroState = {
  targetPerDay: 8,
  focusMinutes: 25,
  restMinutes: 5,
  autoSwitch: true,
  activeTaskId: null,
  tasks: [],
  tags: [],
  activeTagIds: [],
  sessions: [],
  draftNote: "",
  blockTypes: DEFAULT_BLOCK_TYPES,
  plannedBlocks: [],
  calendarStartHour: 7,
  calendarEndHour: 22,
  calendarDefaultView: "week",
  blockTypesVersion: BLOCK_TYPES_VERSION
};

function normalizeNote(raw: unknown): string {
  return typeof raw === "string" ? raw.trim().slice(0, MAX_NOTE_LENGTH) : "";
}

function normalizeFocusedSeconds(raw: unknown, startedAt: Date, endedAt: Date): number | null {
  const numeric = typeof raw === "number" ? raw : Number.NaN;
  if (!Number.isFinite(numeric)) {
    return null;
  }

  const focusedSeconds = Math.max(1, Math.round(numeric));
  const elapsedSeconds = Math.max(1, Math.round((endedAt.getTime() - startedAt.getTime()) / 1000));

  if (focusedSeconds === 1 && elapsedSeconds > 60) {
    return elapsedSeconds;
  }

  return focusedSeconds;
}

function normalizeTask(raw: unknown): PomodoroTask | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const maybe = raw as Partial<PomodoroTask>;
  if (typeof maybe.id !== "string" || typeof maybe.name !== "string" || typeof maybe.createdAt !== "string") {
    return null;
  }

  const createdAt = new Date(maybe.createdAt);
  if (Number.isNaN(createdAt.getTime())) {
    return null;
  }

  const name = maybe.name.trim();
  if (!name) {
    return null;
  }

  const completedAt = typeof maybe.completedAt === "string" ? new Date(maybe.completedAt) : null;
  const estimate = cleanEstimate(maybe.estimateMinutes);
  return {
    id: maybe.id,
    name,
    createdAt: createdAt.toISOString(),
    ...(completedAt && !Number.isNaN(completedAt.getTime()) ? { completedAt: completedAt.toISOString() } : {}),
    ...(Array.isArray(maybe.tagIds) ? { tagIds: maybe.tagIds as string[] } : {}),
    ...(typeof maybe.dueDate === "string" && DAY_KEY.test(maybe.dueDate) ? { dueDate: maybe.dueDate } : {}),
    ...(typeof maybe.dueDate === "string" && DAY_KEY.test(maybe.dueDate) && typeof maybe.dueTime === "string" && TIME_OF_DAY.test(maybe.dueTime)
      ? { dueTime: maybe.dueTime }
      : {}),
    ...(estimate ? { estimateMinutes: estimate } : {})
  };
}

function cleanEstimate(raw: unknown): number | undefined {
  return typeof raw === "number" && Number.isFinite(raw) && raw > 0 ? Math.min(MAX_ESTIMATE_MINUTES, Math.round(raw)) : undefined;
}

function withTaskTagIds(task: PomodoroTask, tagIds: string[]): PomodoroTask {
  const { tagIds: _previous, ...rest } = task;
  return tagIds.length > 0 ? { ...rest, tagIds } : rest;
}

function normalizeTag(raw: unknown): PomodoroTag | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const maybe = raw as Partial<PomodoroTag>;
  if (typeof maybe.id !== "string" || typeof maybe.name !== "string" || typeof maybe.createdAt !== "string") {
    return null;
  }

  const createdAt = new Date(maybe.createdAt);
  const name = maybe.name.trim().slice(0, MAX_TAG_NAME_LENGTH);
  if (Number.isNaN(createdAt.getTime()) || !name) {
    return null;
  }

  const color = typeof maybe.color === "string" && HEX_COLOR.test(maybe.color) ? maybe.color.toLowerCase() : TAG_COLORS[0];
  return { id: maybe.id, name, color, createdAt: createdAt.toISOString() };
}

function normalizeTagIds(raw: unknown, validIds: Set<string>): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return [...new Set(raw.filter((id): id is string => typeof id === "string" && validIds.has(id)))];
}

function withTagIds(session: PomodoroSession, tagIds: string[]): PomodoroSession {
  const { tagIds: _previous, ...rest } = session;
  return tagIds.length > 0 ? { ...rest, tagIds } : rest;
}

function normalizeSession(raw: unknown): PomodoroSession | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }

  const maybe = raw as Partial<PomodoroSession>;
  const started = typeof maybe.startedAt === "string" ? new Date(maybe.startedAt) : null;
  const ended = typeof maybe.endedAt === "string" ? new Date(maybe.endedAt) : null;

  if (!started || !ended || Number.isNaN(started.getTime()) || Number.isNaN(ended.getTime())) {
    return null;
  }

  const focusedSeconds = normalizeFocusedSeconds(maybe.focusedSeconds, started, ended);
  if (focusedSeconds === null) {
    return null;
  }

  const note = normalizeNote(maybe.note);

  return {
    startedAt: started.toISOString(),
    endedAt: ended.toISOString(),
    taskId: typeof maybe.taskId === "string" ? maybe.taskId : null,
    focusedSeconds,
    ...(note ? { note } : {}),
    ...(Array.isArray(maybe.tagIds) ? { tagIds: maybe.tagIds as string[] } : {}),
    ...(maybe.stoppedEarly === true ? { stoppedEarly: true as const } : {})
  };
}

function normalizeBlockType(raw: unknown): BlockType | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const maybe = raw as Partial<BlockType>;
  const name = typeof maybe.name === "string" ? maybe.name.trim().slice(0, MAX_TAG_NAME_LENGTH) : "";
  if (typeof maybe.id !== "string" || !name) {
    return null;
  }
  return {
    id: maybe.id,
    name,
    color: typeof maybe.color === "string" && HEX_COLOR.test(maybe.color) ? maybe.color.toLowerCase() : TAG_COLORS[0],
    countsAsFocus: maybe.countsAsFocus === true
  };
}

function isMinute(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 24 * 60;
}

function normalizeBlock(raw: unknown, typeIds: Set<string>, taskIds: Set<string>): PlannedBlock | null {
  if (!raw || typeof raw !== "object") {
    return null;
  }
  const maybe = raw as Partial<PlannedBlock>;
  if (
    typeof maybe.id !== "string" ||
    typeof maybe.typeId !== "string" ||
    !typeIds.has(maybe.typeId) ||
    typeof maybe.date !== "string" ||
    !DAY_KEY.test(maybe.date) ||
    !isMinute(maybe.startMinute) ||
    !isMinute(maybe.endMinute) ||
    maybe.endMinute <= maybe.startMinute
  ) {
    return null;
  }
  const skipDates = Array.isArray(maybe.skipDates)
    ? [...new Set(maybe.skipDates.filter((d): d is string => typeof d === "string" && DAY_KEY.test(d)))]
    : [];
  return {
    id: maybe.id,
    typeId: maybe.typeId,
    title: typeof maybe.title === "string" ? maybe.title.trim().slice(0, MAX_BLOCK_TITLE_LENGTH) : "",
    date: maybe.date,
    startMinute: maybe.startMinute,
    endMinute: maybe.endMinute,
    repeat: REPEATS.includes(maybe.repeat as Repeat) ? (maybe.repeat as Repeat) : "none",
    ...(skipDates.length > 0 ? { skipDates } : {}),
    ...(typeof maybe.taskId === "string" && taskIds.has(maybe.taskId) ? { taskId: maybe.taskId } : {}),
    ...(isCycle(maybe.cycle) ? { cycle: { focus: maybe.cycle.focus, rest: maybe.cycle.rest } } : {})
  };
}

function isCycle(value: unknown): value is PomodoroCycle {
  const cycle = value as PomodoroCycle | undefined;
  return (
    !!cycle &&
    typeof cycle === "object" &&
    typeof cycle.focus === "number" &&
    typeof cycle.rest === "number" &&
    cycle.focus > 0 &&
    cycle.focus <= 180 &&
    cycle.rest > 0 &&
    cycle.rest <= 180
  );
}

function clampHour(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 24 ? value : fallback;
}

function clampMinutes(value: unknown, fallback: number): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0 || numeric > 180) {
    return fallback;
  }
  return Math.round(numeric * 1000) / 1000;
}

function byTime(a: string, b: string): number {
  return new Date(a).getTime() - new Date(b).getTime();
}

export function normalizeState(raw: unknown): PomodoroState {
  const maybe = (raw && typeof raw === "object" ? raw : {}) as Partial<PomodoroState>;

  const rawTasks = Array.isArray(maybe.tasks)
    ? maybe.tasks
        .map((task) => normalizeTask(task))
        .filter((task): task is PomodoroTask => task !== null)
        .sort((a, b) => byTime(a.createdAt, b.createdAt))
    : [];
  const taskIds = new Set(rawTasks.map((task) => task.id));

  const seenTagIds = new Set<string>();
  const tags = Array.isArray(maybe.tags)
    ? maybe.tags
        .map((tag) => normalizeTag(tag))
        .filter((tag): tag is PomodoroTag => {
          if (tag === null || seenTagIds.has(tag.id)) {
            return false;
          }
          seenTagIds.add(tag.id);
          return true;
        })
        .sort((a, b) => byTime(a.createdAt, b.createdAt))
    : [];
  const tagIds = new Set(tags.map((tag) => tag.id));
  const tasks = rawTasks.map((task) => withTaskTagIds(task, normalizeTagIds(task.tagIds, tagIds)));

  const sessions = Array.isArray(maybe.sessions)
    ? maybe.sessions
        .map((s) => normalizeSession(s))
        .filter((s): s is PomodoroSession => s !== null)
        .map((session) =>
          withTagIds(
            { ...session, taskId: session.taskId && taskIds.has(session.taskId) ? session.taskId : null },
            normalizeTagIds(session.tagIds, tagIds)
          )
        )
        .sort((a, b) => byTime(a.endedAt, b.endedAt))
    : [];

  const seenTypeIds = new Set<string>();
  const blockTypes = Array.isArray(maybe.blockTypes)
    ? maybe.blockTypes
        .map((type) => normalizeBlockType(type))
        .filter((type): type is BlockType => {
          if (type === null || seenTypeIds.has(type.id)) {
            return false;
          }
          seenTypeIds.add(type.id);
          return true;
        })
    : DEFAULT_BLOCK_TYPES.map((type) => ({ ...type }));
  const storedVersion = typeof maybe.blockTypesVersion === "number" ? maybe.blockTypesVersion : 1;
  for (const { version, ids } of ADDED_BLOCK_TYPES) {
    if (storedVersion >= version) {
      continue;
    }
    for (const id of ids) {
      const type = DEFAULT_BLOCK_TYPES.find((t) => t.id === id);
      const taken = blockTypes.some((t) => t.id === id || t.name.toLowerCase() === type?.name.toLowerCase());
      if (type && !taken) {
        blockTypes.push({ ...type });
      }
    }
  }
  const typeIds = new Set(blockTypes.map((type) => type.id));
  const plannedBlocks = Array.isArray(maybe.plannedBlocks)
    ? maybe.plannedBlocks.map((block) => normalizeBlock(block, typeIds, taskIds)).filter((block): block is PlannedBlock => block !== null)
    : [];
  let calendarStartHour = clampHour(maybe.calendarStartHour, EMPTY_STATE.calendarStartHour);
  let calendarEndHour = clampHour(maybe.calendarEndHour, EMPTY_STATE.calendarEndHour);
  if (calendarEndHour <= calendarStartHour) {
    calendarStartHour = EMPTY_STATE.calendarStartHour;
    calendarEndHour = EMPTY_STATE.calendarEndHour;
  }

  return {
    targetPerDay:
      typeof maybe.targetPerDay === "number" && maybe.targetPerDay >= 1
        ? Math.floor(maybe.targetPerDay)
        : EMPTY_STATE.targetPerDay,
    focusMinutes: clampMinutes(maybe.focusMinutes, EMPTY_STATE.focusMinutes),
    restMinutes: clampMinutes(maybe.restMinutes, EMPTY_STATE.restMinutes),
    autoSwitch: typeof maybe.autoSwitch === "boolean" ? maybe.autoSwitch : EMPTY_STATE.autoSwitch,
    activeTaskId: typeof maybe.activeTaskId === "string" && taskIds.has(maybe.activeTaskId) ? maybe.activeTaskId : null,
    tasks,
    tags,
    activeTagIds: normalizeTagIds(maybe.activeTagIds, tagIds),
    sessions,
    draftNote: typeof maybe.draftNote === "string" ? maybe.draftNote.slice(0, MAX_NOTE_LENGTH) : "",
    blockTypes,
    plannedBlocks,
    calendarStartHour,
    calendarEndHour,
    calendarDefaultView: maybe.calendarDefaultView === "day" ? "day" : "week",
    blockTypesVersion: Math.max(storedVersion, BLOCK_TYPES_VERSION)
  };
}

function load(): PomodoroState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return normalizeState(raw ? JSON.parse(raw) : {});
  } catch {
    return normalizeState({});
  }
}

function save(data: PomodoroState): PomodoroState {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    throw new Error("Failed to save data to browser storage.");
  }
  return data;
}

function update(mutate: (data: PomodoroState) => void): PomodoroState {
  const data = load();
  mutate(data);
  return save(data);
}

function makeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function findSession(data: PomodoroState, startedAt: string, endedAt: string): PomodoroSession {
  const startedIso = toIso(startedAt, "startedAt");
  const endedIso = toIso(endedAt, "endedAt");
  const session = data.sessions.find((s) => s.startedAt === startedIso && s.endedAt === endedIso);
  if (!session) {
    throw new Error("Session not found.");
  }
  return session;
}

function toggleId(ids: string[], id: string, on: boolean): string[] {
  const without = ids.filter((existing) => existing !== id);
  return on ? [...without, id] : without;
}

function nextTagColor(tags: PomodoroTag[]): string {
  const counts = new Map(TAG_COLORS.map((color) => [color, 0]));
  for (const tag of tags) {
    if (counts.has(tag.color)) {
      counts.set(tag.color, (counts.get(tag.color) ?? 0) + 1);
    }
  }
  return TAG_COLORS.reduce((best, color) => ((counts.get(color) ?? 0) < (counts.get(best) ?? 0) ? color : best));
}

function cleanTagName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, " ").slice(0, MAX_TAG_NAME_LENGTH);
  if (!trimmed) {
    throw new Error("Tag name is required.");
  }
  return trimmed;
}

function toIso(value: string, label: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`${label} must be a valid date.`);
  }
  return date.toISOString();
}

export const MIN_DURATION_MINUTES = 1;
export const MAX_DURATION_MINUTES = 180;
export const TARGET_ERROR = "Daily target must be a whole number from 1 to 100.";

/** Shared by the settings form, the click-to-edit timer and storage so every path reports the same message. */
export function durationError(label: "Focus" | "Rest", minutes: number): string | null {
  return Number.isFinite(minutes) && minutes >= MIN_DURATION_MINUTES && minutes <= MAX_DURATION_MINUTES
    ? null
    : `${label} length must be from ${MIN_DURATION_MINUTES} to ${MAX_DURATION_MINUTES} minutes.`;
}

export async function readState(): Promise<PomodoroState> {
  return load();
}

export async function updateTarget(targetPerDay: number): Promise<PomodoroState> {
  if (!Number.isInteger(targetPerDay) || targetPerDay < 1 || targetPerDay > 100) {
    throw new Error(TARGET_ERROR);
  }
  return update((data) => {
    data.targetPerDay = targetPerDay;
  });
}

export async function updateDurations(focusMinutes: number, restMinutes: number): Promise<PomodoroState> {
  const error = durationError("Focus", focusMinutes) ?? durationError("Rest", restMinutes);
  if (error) {
    throw new Error(error);
  }
  return update((data) => {
    data.focusMinutes = Math.round(focusMinutes * 1000) / 1000;
    data.restMinutes = Math.round(restMinutes * 1000) / 1000;
  });
}

export async function updateAutoSwitch(autoSwitch: boolean): Promise<PomodoroState> {
  return update((data) => {
    data.autoSwitch = autoSwitch;
  });
}

export type TaskDetails = {
  tagIds?: string[];
  dueDate?: string | null;
  /** HH:MM; only kept when the task has a due date. */
  dueTime?: string | null;
  estimateMinutes?: number | null;
};

function cleanTaskName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, " ").slice(0, MAX_TASK_NAME_LENGTH);
  if (!trimmed) {
    throw new Error("Task name is required.");
  }
  return trimmed;
}

/** Apply tag/due/estimate fields; `null` clears a field, `undefined` leaves it. */
function applyTaskDetails(data: PomodoroState, task: PomodoroTask, details: TaskDetails): PomodoroTask {
  let next = { ...task };
  if (details.tagIds !== undefined) {
    next = withTaskTagIds(next, normalizeTagIds(details.tagIds, new Set(data.tags.map((tag) => tag.id))));
  }
  if (details.dueDate !== undefined) {
    if (details.dueDate !== null && details.dueDate !== "" && !DAY_KEY.test(details.dueDate)) {
      throw new Error("Due date must be a valid day.");
    }
    delete next.dueDate;
    if (details.dueDate) {
      next.dueDate = details.dueDate;
    }
  }
  if (details.dueTime !== undefined) {
    if (details.dueTime !== null && details.dueTime !== "" && !TIME_OF_DAY.test(details.dueTime)) {
      throw new Error("Due time must be a valid time.");
    }
    delete next.dueTime;
    if (details.dueTime) {
      next.dueTime = details.dueTime;
    }
  }
  if (!next.dueDate) {
    delete next.dueTime;
  }
  if (details.estimateMinutes !== undefined) {
    delete next.estimateMinutes;
    const estimate = cleanEstimate(details.estimateMinutes);
    if (estimate) {
      next.estimateMinutes = estimate;
    }
  }
  return next;
}

export async function addTask(name: string, details: TaskDetails = {}): Promise<PomodoroState> {
  const cleaned = cleanTaskName(name);
  return update((data) => {
    const task = applyTaskDetails(data, { id: makeId(), name: cleaned, createdAt: new Date().toISOString() }, details);
    data.tasks.push(task);
    if (!data.activeTaskId) {
      data.activeTaskId = task.id;
    }
  });
}

export async function updateTask(taskId: string, patch: TaskDetails & { name?: string }): Promise<PomodoroState> {
  const name = patch.name === undefined ? undefined : cleanTaskName(patch.name);
  return update((data) => {
    const index = data.tasks.findIndex((task) => task.id === taskId);
    if (index === -1) {
      throw new Error("Task not found.");
    }
    const next = applyTaskDetails(data, data.tasks[index], patch);
    if (name !== undefined) {
      next.name = name;
    }
    data.tasks[index] = next;
  });
}

/** Check a task off (it stops being the active task) or reopen it. */
export async function setTaskDone(taskId: string, done: boolean): Promise<PomodoroState> {
  return update((data) => {
    const task = data.tasks.find((existing) => existing.id === taskId);
    if (!task) {
      throw new Error("Task not found.");
    }
    if (done) {
      task.completedAt = new Date().toISOString();
      if (data.activeTaskId === taskId) {
        data.activeTaskId = null;
      }
    } else {
      delete task.completedAt;
    }
  });
}

/**
 * For tasks that were really a class/project: make a tag with the task's name, put it on every
 * session recorded against the task, then delete the task.
 */
export async function convertTaskToTag(taskId: string): Promise<PomodoroState> {
  return update((data) => {
    const task = data.tasks.find((existing) => existing.id === taskId);
    if (!task) {
      throw new Error("Task not found.");
    }
    const tagName = task.name.slice(0, MAX_TAG_NAME_LENGTH);
    let tag = data.tags.find((existing) => existing.name.toLowerCase() === tagName.toLowerCase());
    if (!tag) {
      tag = { id: makeId(), name: tagName, color: nextTagColor(data.tags), createdAt: new Date().toISOString() };
      data.tags.push(tag);
    }
    const tagId = tag.id;
    data.sessions = data.sessions.map((session) =>
      session.taskId === taskId
        ? withTagIds({ ...session, taskId: null }, [...new Set([...(session.tagIds ?? []), ...(task.tagIds ?? []), tagId])])
        : session
    );
    data.tasks = data.tasks.filter((existing) => existing.id !== taskId);
    data.plannedBlocks = data.plannedBlocks.map((block) => {
      if (block.taskId !== taskId) {
        return block;
      }
      const { taskId: _dropped, ...rest } = block;
      return { ...rest, title: rest.title || task.name };
    });
    if (data.activeTaskId === taskId) {
      data.activeTaskId = null;
      data.activeTagIds = [...new Set([...data.activeTagIds, tagId])];
    }
  });
}

export async function setActiveTask(activeTaskId: string | null): Promise<PomodoroState> {
  return update((data) => {
    if (activeTaskId !== null && !data.tasks.some((task) => task.id === activeTaskId)) {
      throw new Error("Task not found.");
    }
    data.activeTaskId = activeTaskId;
  });
}

export async function removeTask(taskId: string): Promise<PomodoroState> {
  return update((data) => {
    data.tasks = data.tasks.filter((task) => task.id !== taskId);
    if (data.activeTaskId === taskId) {
      data.activeTaskId = null;
    }
    data.sessions = data.sessions.map((session) => (session.taskId === taskId ? { ...session, taskId: null } : session));
    data.plannedBlocks = data.plannedBlocks.map((block) => {
      if (block.taskId !== taskId) {
        return block;
      }
      const { taskId: _dropped, ...rest } = block;
      return rest;
    });
  });
}

export async function addSession(
  startedAt: string,
  endedAt: string,
  taskId: string | null,
  focusedSeconds: number,
  note = "",
  tagIds: string[] = [],
  stoppedEarly = false
): Promise<PomodoroState> {
  const startedIso = toIso(startedAt, "startedAt");
  const endedIso = toIso(endedAt, "endedAt");
  const normalizedNote = normalizeNote(note);

  return update((data) => {
    const task = taskId ? data.tasks.find((existing) => existing.id === taskId) : undefined;
    const normalizedTaskId = task ? task.id : null;
    // A session picks up its task's tags (e.g. the class) on top of the tags chosen for the session.
    const normalizedTagIds = normalizeTagIds([...tagIds, ...(task?.tagIds ?? [])], new Set(data.tags.map((tag) => tag.id)));
    const key = `${startedIso}|${endedIso}|${normalizedTaskId ?? "none"}`;
    if (data.sessions.some((s) => `${s.startedAt}|${s.endedAt}|${s.taskId ?? "none"}` === key)) {
      return;
    }

    data.sessions.push({
      startedAt: startedIso,
      endedAt: endedIso,
      taskId: normalizedTaskId,
      focusedSeconds:
        Number.isFinite(focusedSeconds) && focusedSeconds > 0
          ? Math.max(1, Math.round(focusedSeconds))
          : Math.max(1, Math.round((new Date(endedIso).getTime() - new Date(startedIso).getTime()) / 1000)),
      ...(normalizedNote ? { note: normalizedNote } : {}),
      ...(normalizedTagIds.length > 0 ? { tagIds: normalizedTagIds } : {}),
      ...(stoppedEarly ? { stoppedEarly: true as const } : {})
    });
    data.draftNote = "";
    data.sessions.sort((a, b) => byTime(a.endedAt, b.endedAt));
  });
}

export async function deleteSession(startedAt: string, endedAt: string): Promise<PomodoroState> {
  return deleteSessions([{ startedAt, endedAt }]);
}

export async function deleteSessions(sessions: Array<{ startedAt: string; endedAt: string }>): Promise<PomodoroState> {
  const keys = new Set(sessions.map((s) => `${toIso(s.startedAt, "startedAt")}|${toIso(s.endedAt, "endedAt")}`));
  return update((data) => {
    data.sessions = data.sessions.filter((session) => !keys.has(`${session.startedAt}|${session.endedAt}`));
  });
}

/** Replace a session's task, tags and note in one write (used by the session editor). */
export async function updateSession(
  startedAt: string,
  endedAt: string,
  patch: { taskId: string | null; tagIds: string[]; note: string }
): Promise<PomodoroState> {
  const note = normalizeNote(patch.note);
  return update((data) => {
    const session = findSession(data, startedAt, endedAt);
    const index = data.sessions.indexOf(session);
    const { note: _previous, ...rest } = session;
    data.sessions[index] = withTagIds(
      {
        ...rest,
        taskId: patch.taskId && data.tasks.some((task) => task.id === patch.taskId) ? patch.taskId : null,
        ...(note ? { note } : {})
      },
      normalizeTagIds(patch.tagIds, new Set(data.tags.map((tag) => tag.id)))
    );
  });
}

export async function updateSessionNote(startedAt: string, endedAt: string, note: string): Promise<PomodoroState> {
  const startedIso = toIso(startedAt, "startedAt");
  const endedIso = toIso(endedAt, "endedAt");
  const normalizedNote = normalizeNote(note);

  return update((data) => {
    const session = data.sessions.find((s) => s.startedAt === startedIso && s.endedAt === endedIso);
    if (!session) {
      throw new Error("Session not found.");
    }
    if (normalizedNote) {
      session.note = normalizedNote;
    } else {
      delete session.note;
    }
  });
}

export async function createTag(name: string): Promise<{ state: PomodoroState; tag: PomodoroTag }> {
  const cleaned = cleanTagName(name);
  let tag: PomodoroTag | undefined;
  const state = update((data) => {
    tag = data.tags.find((existing) => existing.name.toLowerCase() === cleaned.toLowerCase());
    if (!tag) {
      tag = { id: makeId(), name: cleaned, color: nextTagColor(data.tags), createdAt: new Date().toISOString() };
      data.tags.push(tag);
    }
  });
  return { state, tag: tag! };
}

export async function updateTag(tagId: string, patch: { name?: string; color?: string }): Promise<PomodoroState> {
  const name = patch.name === undefined ? undefined : cleanTagName(patch.name);
  if (patch.color !== undefined && !HEX_COLOR.test(patch.color)) {
    throw new Error("Tag color must be a hex color.");
  }
  return update((data) => {
    const tag = data.tags.find((existing) => existing.id === tagId);
    if (!tag) {
      throw new Error("Tag not found.");
    }
    if (name !== undefined) {
      if (data.tags.some((other) => other.id !== tagId && other.name.toLowerCase() === name.toLowerCase())) {
        throw new Error(`A tag named "${name}" already exists.`);
      }
      tag.name = name;
    }
    if (patch.color !== undefined) {
      tag.color = patch.color.toLowerCase();
    }
  });
}

export async function removeTag(tagId: string): Promise<PomodoroState> {
  return update((data) => {
    data.tags = data.tags.filter((tag) => tag.id !== tagId);
    data.activeTagIds = data.activeTagIds.filter((id) => id !== tagId);
    data.sessions = data.sessions.map((session) =>
      session.tagIds?.includes(tagId) ? withTagIds(session, session.tagIds.filter((id) => id !== tagId)) : session
    );
    data.tasks = data.tasks.map((task) =>
      task.tagIds?.includes(tagId) ? withTaskTagIds(task, task.tagIds.filter((id) => id !== tagId)) : task
    );
  });
}

export async function setActiveTag(tagId: string, on: boolean): Promise<PomodoroState> {
  return update((data) => {
    if (on && !data.tags.some((tag) => tag.id === tagId)) {
      throw new Error("Tag not found.");
    }
    data.activeTagIds = toggleId(data.activeTagIds, tagId, on);
  });
}

export async function updateDraftNote(note: string): Promise<PomodoroState> {
  return update((data) => {
    data.draftNote = note.slice(0, MAX_NOTE_LENGTH);
  });
}

export async function updateCalendarHours(startHour: number, endHour: number): Promise<PomodoroState> {
  if (!Number.isInteger(startHour) || !Number.isInteger(endHour) || startHour < 0 || endHour > 24 || endHour <= startHour) {
    throw new Error("Calendar hours must be whole hours with the end after the start.");
  }
  return update((data) => {
    data.calendarStartHour = startHour;
    data.calendarEndHour = endHour;
  });
}

export async function updateCalendarDefaultView(view: CalendarViewMode): Promise<PomodoroState> {
  if (view !== "day" && view !== "week") {
    throw new Error("Calendar view must be day or week.");
  }
  return update((data) => {
    data.calendarDefaultView = view;
  });
}

export type BlockInput = Omit<PlannedBlock, "id" | "skipDates" | "cycle"> & { id?: string };

export async function saveBlock(input: BlockInput): Promise<PomodoroState> {
  const title = input.title.trim().slice(0, MAX_BLOCK_TITLE_LENGTH);
  if (!DAY_KEY.test(input.date)) {
    throw new Error("Pick a valid day.");
  }
  if (!isMinute(input.startMinute) || !isMinute(input.endMinute) || input.endMinute <= input.startMinute) {
    throw new Error("The block must end after it starts (on the same day).");
  }
  if (!REPEATS.includes(input.repeat)) {
    throw new Error("Unknown repeat option.");
  }
  return update((data) => {
    if (!data.blockTypes.some((type) => type.id === input.typeId)) {
      throw new Error("Pick a block type.");
    }
    const fields = {
      typeId: input.typeId,
      title,
      date: input.date,
      startMinute: input.startMinute,
      endMinute: input.endMinute,
      repeat: input.repeat
    };
    const taskId = input.taskId && data.tasks.some((task) => task.id === input.taskId) ? input.taskId : undefined;
    const existing = input.id ? data.plannedBlocks.find((block) => block.id === input.id) : undefined;
    if (input.id && !existing) {
      throw new Error("Block not found.");
    }
    if (existing) {
      // Skipped days only make sense for the same repeating series.
      const keepSkips = existing.repeat !== "none" && input.repeat !== "none" && existing.skipDates;
      Object.assign(existing, fields);
      if (!keepSkips) {
        delete existing.skipDates;
      }
      delete existing.taskId;
      if (taskId) {
        existing.taskId = taskId;
      }
    } else {
      data.plannedBlocks.push({
        id: makeId(),
        ...fields,
        ...(taskId ? { taskId } : {}),
        cycle: { focus: data.focusMinutes, rest: data.restMinutes }
      });
    }
  });
}

export async function deleteBlock(blockId: string): Promise<PomodoroState> {
  return update((data) => {
    data.plannedBlocks = data.plannedBlocks.filter((block) => block.id !== blockId);
  });
}

/** Remove one day from a repeating block without touching the rest of the series. */
export async function skipBlockOccurrence(blockId: string, day: string): Promise<PomodoroState> {
  return update((data) => {
    const block = data.plannedBlocks.find((existing) => existing.id === blockId);
    if (!block) {
      throw new Error("Block not found.");
    }
    block.skipDates = [...new Set([...(block.skipDates ?? []), day])];
  });
}

export async function createBlockType(name: string): Promise<PomodoroState> {
  const cleaned = cleanTagName(name);
  return update((data) => {
    if (data.blockTypes.some((type) => type.name.toLowerCase() === cleaned.toLowerCase())) {
      throw new Error(`A block type named "${cleaned}" already exists.`);
    }
    const used = new Set(data.blockTypes.map((type) => type.color));
    const color = TAG_COLORS.find((c) => !used.has(c)) ?? TAG_COLORS[data.blockTypes.length % TAG_COLORS.length];
    data.blockTypes.push({ id: makeId(), name: cleaned, color, countsAsFocus: false });
  });
}

export async function updateBlockType(
  typeId: string,
  patch: { name?: string; color?: string; countsAsFocus?: boolean }
): Promise<PomodoroState> {
  const name = patch.name === undefined ? undefined : cleanTagName(patch.name);
  if (patch.color !== undefined && !HEX_COLOR.test(patch.color)) {
    throw new Error("Color must be a hex color.");
  }
  return update((data) => {
    const type = data.blockTypes.find((existing) => existing.id === typeId);
    if (!type) {
      throw new Error("Block type not found.");
    }
    if (name !== undefined) {
      if (data.blockTypes.some((other) => other.id !== typeId && other.name.toLowerCase() === name.toLowerCase())) {
        throw new Error(`A block type named "${name}" already exists.`);
      }
      type.name = name;
    }
    if (patch.color !== undefined) {
      type.color = patch.color.toLowerCase();
    }
    if (patch.countsAsFocus !== undefined) {
      type.countsAsFocus = patch.countsAsFocus;
    }
  });
}

/** Deleting a type also deletes the planned blocks that use it. */
export async function removeBlockType(typeId: string): Promise<PomodoroState> {
  return update((data) => {
    if (data.blockTypes.length <= 1) {
      throw new Error("Keep at least one block type.");
    }
    data.blockTypes = data.blockTypes.filter((type) => type.id !== typeId);
    data.plannedBlocks = data.plannedBlocks.filter((block) => block.typeId !== typeId);
  });
}

export function exportData(): string {
  return JSON.stringify(load(), null, 2);
}

export async function importData(text: string): Promise<PomodoroState> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("That file isn't valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("That file doesn't look like a Pomodoro backup.");
  }
  const raw = parsed as Partial<PomodoroState>;
  if (!Array.isArray(raw.tasks) && !Array.isArray(raw.sessions)) {
    throw new Error("That file doesn't look like a Pomodoro backup.");
  }
  return save(normalizeState(parsed));
}
