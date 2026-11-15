import type { PomodoroSession, PomodoroState, PomodoroTag, PomodoroTask } from "../types";

const STORAGE_KEY = "pomodoro-data";
export const MAX_NOTE_LENGTH = 2000;
export const MAX_TAG_NAME_LENGTH = 32;
export const TAG_COLORS = ["#22d3ee", "#fb7185", "#a78bfa", "#fbbf24", "#34d399", "#60a5fa", "#f97316", "#f472b6"];
const HEX_COLOR = /^#[0-9a-f]{6}$/i;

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
  draftNote: ""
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

  return { id: maybe.id, name, createdAt: createdAt.toISOString() };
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
    ...(Array.isArray(maybe.tagIds) ? { tagIds: maybe.tagIds as string[] } : {})
  };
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

  const tasks = Array.isArray(maybe.tasks)
    ? maybe.tasks
        .map((task) => normalizeTask(task))
        .filter((task): task is PomodoroTask => task !== null)
        .sort((a, b) => byTime(a.createdAt, b.createdAt))
    : [];
  const taskIds = new Set(tasks.map((task) => task.id));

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
    draftNote: typeof maybe.draftNote === "string" ? maybe.draftNote.slice(0, MAX_NOTE_LENGTH) : ""
  };
}

function load(): PomodoroState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? normalizeState(JSON.parse(raw)) : { ...EMPTY_STATE };
  } catch {
    return { ...EMPTY_STATE };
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

export async function readState(): Promise<PomodoroState> {
  return load();
}

export async function updateTarget(targetPerDay: number): Promise<PomodoroState> {
  if (!Number.isInteger(targetPerDay) || targetPerDay < 1 || targetPerDay > 100) {
    throw new Error("targetPerDay must be an integer between 1 and 100.");
  }
  return update((data) => {
    data.targetPerDay = targetPerDay;
  });
}

export async function updateDurations(focusMinutes: number, restMinutes: number): Promise<PomodoroState> {
  if (!Number.isFinite(focusMinutes) || focusMinutes <= 0 || focusMinutes > 180) {
    throw new Error("focusMinutes must be a number between 0 and 180.");
  }
  if (!Number.isFinite(restMinutes) || restMinutes <= 0 || restMinutes > 180) {
    throw new Error("restMinutes must be a number between 0 and 180.");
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

export async function addTask(name: string): Promise<PomodoroState> {
  const trimmed = name.trim();
  if (!trimmed) {
    throw new Error("Task name is required.");
  }
  return update((data) => {
    const task: PomodoroTask = {
      id: makeId(),
      name: trimmed.slice(0, 80),
      createdAt: new Date().toISOString()
    };
    data.tasks.push(task);
    if (!data.activeTaskId) {
      data.activeTaskId = task.id;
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
  });
}

export async function addSession(
  startedAt: string,
  endedAt: string,
  taskId: string | null,
  focusedSeconds: number,
  note = "",
  tagIds: string[] = []
): Promise<PomodoroState> {
  const startedIso = toIso(startedAt, "startedAt");
  const endedIso = toIso(endedAt, "endedAt");
  const normalizedNote = normalizeNote(note);

  return update((data) => {
    const normalizedTaskId = taskId && data.tasks.some((task) => task.id === taskId) ? taskId : null;
    const normalizedTagIds = normalizeTagIds(tagIds, new Set(data.tags.map((tag) => tag.id)));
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
      ...(normalizedTagIds.length > 0 ? { tagIds: normalizedTagIds } : {})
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

export async function updateSessionTask(startedAt: string, endedAt: string, taskId: string | null): Promise<PomodoroState> {
  const startedIso = toIso(startedAt, "startedAt");
  const endedIso = toIso(endedAt, "endedAt");

  return update((data) => {
    const session = data.sessions.find((s) => s.startedAt === startedIso && s.endedAt === endedIso);
    if (!session) {
      throw new Error("Session not found.");
    }
    session.taskId = taskId && data.tasks.some((task) => task.id === taskId) ? taskId : null;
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

export async function setSessionTag(startedAt: string, endedAt: string, tagId: string, on: boolean): Promise<PomodoroState> {
  return update((data) => {
    if (on && !data.tags.some((tag) => tag.id === tagId)) {
      throw new Error("Tag not found.");
    }
    const session = findSession(data, startedAt, endedAt);
    const index = data.sessions.indexOf(session);
    data.sessions[index] = withTagIds(session, toggleId(session.tagIds ?? [], tagId, on));
  });
}

export async function updateDraftNote(note: string): Promise<PomodoroState> {
  return update((data) => {
    data.draftNote = note.slice(0, MAX_NOTE_LENGTH);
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
