import { useEffect, useMemo, useRef, useState, type ButtonHTMLAttributes } from "react";
import { Button, Card, Input, Progress } from "./components/ui";
import { NoteEditor } from "./components/notes";
import { DayTimeline } from "./components/timeline";
import { TagChip, TagManager, TagPicker } from "./components/tags";
import { calculateStreak, formatMinutesForDisplay, formatTime, isSessionToday, minutesToSeconds } from "./lib/time";
import {
  EMPTY_STATE,
  MAX_NOTE_LENGTH,
  addSession,
  addTask,
  createTag,
  deleteSession,
  deleteSessions,
  exportData,
  importData,
  readState,
  removeTag,
  removeTask,
  setActiveTag,
  setActiveTask,
  setSessionTag,
  updateAutoSwitch,
  updateDraftNote,
  updateDurations,
  updateSessionNote,
  updateSessionTask,
  updateTag,
  updateTarget
} from "./lib/storage";
import type { Mode, PomodoroSession, PomodoroState, PomodoroTag, PomodoroTask } from "./types";

type SummaryRange = "day" | "week" | "month" | "all";
type SummaryGroup = "task" | "tag";

const UNGROUPED_KEY = "__none__";
const UNGROUPED_COLOR = "#71717a";

const SUMMARY_NOTES_PREVIEW = 3;
const DRAFT_SAVE_DELAY_MS = 400;

function sessionKey(session: PomodoroSession): string {
  return `${session.startedAt}|${session.endedAt}`;
}

function durationFor(mode: Mode, appState: PomodoroState): number {
  return mode === "focus" ? minutesToSeconds(appState.focusMinutes) : minutesToSeconds(appState.restMinutes);
}

function formatSessionStamp(iso: string): string {
  const date = new Date(iso);
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatSessionRange(startIso: string, endIso: string): { day: string; times: string } {
  const start = new Date(startIso);
  const end = new Date(endIso);
  const time = (d: Date) => d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const date = (d: Date) => d.toLocaleDateString([], { month: "short", day: "numeric" });
  const sameDay = start.toDateString() === end.toDateString();
  return {
    day: date(start),
    times: sameDay ? `${time(start)} – ${time(end)}` : `${time(start)} – ${date(end)} ${time(end)}`
  };
}

function focusedMinutes(session: PomodoroSession): number {
  return Math.max(0, Math.round(session.focusedSeconds / 60));
}

function formatSessionDuration(session: PomodoroSession): string {
  return `${focusedMinutes(session)}m`;
}

function colorForTaskId(taskId: string): string {
  const palette = [
    "#22d3ee",
    "#fb7185",
    "#a78bfa",
    "#fbbf24",
    "#34d399",
    "#60a5fa",
    "#f97316",
    "#f472b6"
  ];

  let hash = 0;
  for (let i = 0; i < taskId.length; i += 1) {
    hash = (hash * 31 + taskId.charCodeAt(i)) >>> 0;
  }

  return palette[hash % palette.length];
}

function rangeStart(range: SummaryRange): number {
  if (range === "all") {
    return Number.NEGATIVE_INFINITY;
  }

  const now = new Date();
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);

  if (range === "week") {
    const day = start.getDay();
    const offset = (day + 6) % 7;
    start.setDate(start.getDate() - offset);
  }

  if (range === "month") {
    start.setDate(1);
  }

  return start.getTime();
}

/** Compact, equal-width ghost button used for every per-session action so the row reads as one set. */
function RowAction({
  danger = false,
  active = false,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { danger?: boolean; active?: boolean }) {
  const tone = danger
    ? "text-zinc-400 hover:border-rose-800 hover:bg-rose-950/50 hover:text-rose-300"
    : active
      ? "border-zinc-600 bg-zinc-800 text-zinc-100"
      : "text-zinc-400 hover:border-zinc-600 hover:bg-zinc-800 hover:text-zinc-100";
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex h-7 min-w-[4.75rem] items-center justify-center whitespace-nowrap rounded-md border border-zinc-800 px-2.5 text-xs font-medium transition disabled:pointer-events-none disabled:opacity-40 ${tone} ${className ?? ""}`}
    />
  );
}

/** The session's task shown as a chip that is itself the picker, sized to sit in line with tag chips. */
function TaskSelectChip({
  task,
  tasks,
  onChange
}: {
  task: PomodoroTask | null;
  tasks: PomodoroTask[];
  onChange: (taskId: string | null) => void;
}) {
  const color = task ? colorForTaskId(task.id) : UNGROUPED_COLOR;
  return (
    <label
      className="relative inline-flex max-w-full cursor-pointer items-center gap-1.5 rounded-full border py-0.5 pl-2 pr-1.5 text-[11px] font-medium leading-4 transition focus-within:ring-1 focus-within:ring-zinc-500 hover:brightness-125"
      style={{ borderColor: `${color}66`, backgroundColor: `${color}1a`, color }}
      title="Change task"
    >
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      <span className="max-w-[12rem] truncate pr-3.5">{task ? task.name : "Unassigned"}</span>
      {/* Invisible native select over the chip: keeps the OS picker and keyboard support while the chip sizes to its label. */}
      <select
        aria-label="Session task"
        className="absolute inset-0 cursor-pointer appearance-none opacity-0 [&>option]:bg-zinc-900 [&>option]:text-zinc-200"
        value={task?.id ?? ""}
        onChange={(e) => onChange(e.target.value === "" ? null : e.target.value)}
      >
        <option value="">Unassigned</option>
        {tasks.map((t) => (
          <option key={t.id} value={t.id}>
            {t.name}
          </option>
        ))}
      </select>
      <svg aria-hidden viewBox="0 0 10 6" className="pointer-events-none absolute right-1.5 h-1.5 w-2.5 opacity-70">
        <path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </label>
  );
}

export default function App() {
  const [state, setState] = useState<PomodoroState>(EMPTY_STATE);
  const [mode, setMode] = useState<Mode>("focus");
  const [remainingSeconds, setRemainingSeconds] = useState(minutesToSeconds(EMPTY_STATE.focusMinutes));
  const [isRunning, setIsRunning] = useState(false);
  const [targetInput, setTargetInput] = useState("8");
  const [focusInput, setFocusInput] = useState("25");
  const [restInput, setRestInput] = useState("5");
  const [taskInput, setTaskInput] = useState("");
  const [summaryRange, setSummaryRange] = useState<SummaryRange>("week");
  const [summaryGroup, setSummaryGroup] = useState<SummaryGroup>("task");
  const [error, setError] = useState<string | null>(null);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState("");
  const [editingNoteKey, setEditingNoteKey] = useState<string | null>(null);
  const [expandedSummaryRows, setExpandedSummaryRows] = useState<Set<string>>(() => new Set());

  const completingRef = useRef(false);
  const importInputRef = useRef<HTMLInputElement>(null);
  const focusStartedAtRef = useRef<string | null>(null);
  const sessionTaskIdRef = useRef<string | null>(null);
  const sessionFocusedSecondsRef = useRef<number | null>(null);
  const draftNoteRef = useRef("");
  const draftSaveTimerRef = useRef<number | null>(null);
  const deadlineRef = useRef<number | null>(null);

  function clearFocusSession() {
    focusStartedAtRef.current = null;
    sessionTaskIdRef.current = null;
    sessionFocusedSecondsRef.current = null;
  }

  useEffect(() => {
    readState()
      .then((data) => {
        setState(data);
        setTargetInput(String(data.targetPerDay));
        setFocusInput(String(data.focusMinutes));
        setRestInput(String(data.restMinutes));
        setRemainingSeconds(durationFor("focus", data));
        setDraftNote(data.draftNote);
        draftNoteRef.current = data.draftNote;
      })
      .catch((err: Error) => setError(err.message));
  }, []);

  useEffect(() => {
    const flush = () => {
      if (draftSaveTimerRef.current !== null) {
        window.clearTimeout(draftSaveTimerRef.current);
        draftSaveTimerRef.current = null;
        void updateDraftNote(draftNoteRef.current).catch(() => undefined);
      }
    };
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, []);

  // Count down against a wall-clock deadline rather than decrementing once per tick: browsers throttle
  // timers in background tabs (down to once a minute), which made a "15 minute" session run far longer.
  useEffect(() => {
    if (!isRunning) {
      deadlineRef.current = null;
      return;
    }

    deadlineRef.current = Date.now() + remainingSeconds * 1000;
    const tick = () => {
      const deadline = deadlineRef.current;
      if (deadline !== null) {
        setRemainingSeconds(Math.max(0, Math.ceil((deadline - Date.now()) / 1000)));
      }
    };

    const id = window.setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
    };
    // The deadline is anchored only when a run starts or auto-switch flips the mode mid-run.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRunning, mode]);

  useEffect(() => {
    document.title = formatTime(remainingSeconds);
    return () => {
      document.title = "Minimal Pomodoro";
    };
  }, [remainingSeconds]);

  useEffect(() => {
    if (!isRunning || remainingSeconds > 0 || completingRef.current) {
      return;
    }

    completingRef.current = true;

    const runCompletion = async () => {
      try {
        if (mode === "focus") {
          const endedAt = new Date(Math.min(deadlineRef.current ?? Date.now(), Date.now())).toISOString();
          const startedAt = focusStartedAtRef.current;
          const taskId = sessionTaskIdRef.current;
          const focusedSeconds = sessionFocusedSecondsRef.current ?? durationFor("focus", state);
          // Consume the session immediately. Previously the refs survived an auto-switch into rest, so
          // starting the next focus reused the old start time (two sessions both "starting" at 01:37).
          clearFocusSession();
          if (startedAt) {
            cancelDraftSave();
            const next = await addSession(
              startedAt,
              endedAt,
              taskId,
              focusedSeconds,
              draftNoteRef.current,
              state.activeTagIds
            );
            setState(next);
            setDraftNote("");
            draftNoteRef.current = "";
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "Failed to complete timer.");
      } finally {
        if (state.autoSwitch) {
          const nextMode: Mode = mode === "focus" ? "rest" : "focus";
          setMode(nextMode);
          setRemainingSeconds(durationFor(nextMode, state));
        } else {
          setIsRunning(false);
          setRemainingSeconds(0);
        }
        completingRef.current = false;
      }
    };

    void runCompletion();
  }, [isRunning, mode, remainingSeconds, state]);

  const taskById = useMemo(() => new Map(state.tasks.map((task) => [task.id, task])), [state.tasks]);
  const activeTask = state.activeTaskId ? taskById.get(state.activeTaskId) ?? null : null;
  const tagById = useMemo(() => new Map(state.tags.map((tag) => [tag.id, tag])), [state.tags]);
  const activeTags = state.activeTagIds.map((id) => tagById.get(id)).filter((tag): tag is PomodoroTag => !!tag);
  const tagUsage = useMemo(() => {
    const counts = new Map<string, number>();
    for (const session of state.sessions) {
      for (const id of session.tagIds ?? []) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    return counts;
  }, [state.sessions]);

  function tagsFor(session: PomodoroSession): PomodoroTag[] {
    return (session.tagIds ?? []).map((id) => tagById.get(id)).filter((tag): tag is PomodoroTag => !!tag);
  }

  const todaySessions = useMemo(() => state.sessions.filter(isSessionToday), [state.sessions]);
  const completedToday = todaySessions.length;
  const progressRatio = useMemo(() => {
    if (state.targetPerDay < 1) {
      return 0;
    }
    return Math.min(1, completedToday / state.targetPerDay);
  }, [completedToday, state.targetPerDay]);

  const streak = useMemo(() => calculateStreak(state.sessions, state.targetPerDay), [state.sessions, state.targetPerDay]);
  const modeLabel = mode === "focus" ? "FOCUS" : "REST";
  const isRestMode = mode === "rest";
  const modeToggleLabel = isRestMode ? "Switch to Focus" : "Switch to Rest";

  const recentSessions = useMemo(
    () => [...state.sessions].sort((a, b) => new Date(b.endedAt).getTime() - new Date(a.endedAt).getTime()).slice(0, 12),
    [state.sessions]
  );
  const [selectedSessionKeys, setSelectedSessionKeys] = useState<Set<string>>(() => new Set());
  const selectedRecentCount = recentSessions.filter((session) => selectedSessionKeys.has(sessionKey(session))).length;
  const allRecentSelected = recentSessions.length > 0 && selectedRecentCount === recentSessions.length;

  const focusedTodayMinutes = useMemo(() => {
    return todaySessions.reduce((sum, session) => sum + focusedMinutes(session), 0);
  }, [todaySessions]);

  const summaryRows = useMemo(() => {
    const start = rangeStart(summaryRange);
    const totals = new Map<string, { minutes: number; notes: PomodoroSession[] }>();

    for (const session of state.sessions) {
      const ended = new Date(session.endedAt).getTime();
      if (!Number.isFinite(ended) || ended < start) {
        continue;
      }

      const keys =
        summaryGroup === "task"
          ? [session.taskId ?? UNGROUPED_KEY]
          : session.tagIds?.length
            ? session.tagIds
            : [UNGROUPED_KEY];
      for (const key of keys) {
        const entry = totals.get(key) ?? { minutes: 0, notes: [] };
        entry.minutes += focusedMinutes(session);
        if (session.note) {
          entry.notes.push(session);
        }
        totals.set(key, entry);
      }
    }

    return [...totals.entries()]
      .map(([key, { minutes, notes }]) => {
        const base = { id: `${summaryGroup}:${key}`, minutes, notes: notes.reverse() };
        if (key === UNGROUPED_KEY) {
          return { ...base, name: summaryGroup === "task" ? "Unassigned" : "Untagged", color: UNGROUPED_COLOR };
        }
        if (summaryGroup === "tag") {
          const tag = tagById.get(key);
          return { ...base, name: tag ? `#${tag.name}` : "Deleted Tag", color: tag?.color ?? UNGROUPED_COLOR };
        }
        const task = taskById.get(key);
        return { ...base, name: task ? task.name : "Deleted Task", color: colorForTaskId(key) };
      })
      .sort((a, b) => b.minutes - a.minutes);
  }, [state.sessions, summaryRange, summaryGroup, taskById, tagById]);

  function cancelDraftSave() {
    if (draftSaveTimerRef.current !== null) {
      window.clearTimeout(draftSaveTimerRef.current);
      draftSaveTimerRef.current = null;
    }
  }

  function changeDraftNote(value: string) {
    setDraftNote(value);
    draftNoteRef.current = value;
    cancelDraftSave();
    draftSaveTimerRef.current = window.setTimeout(() => {
      draftSaveTimerRef.current = null;
      updateDraftNote(draftNoteRef.current).catch((err: Error) => setError(err.message));
    }, DRAFT_SAVE_DELAY_MS);
  }

  async function saveSessionNote(session: PomodoroSession, note: string) {
    setError(null);
    try {
      const next = await updateSessionNote(session.startedAt, session.endedAt, note);
      setState(next);
      setEditingNoteKey(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save note.");
    }
  }

  function toggleSummaryRowExpanded(id: string) {
    setExpandedSummaryRows((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  }

  function start() {
    setError(null);
    const nextRemainingSeconds =
      !Number.isFinite(remainingSeconds) || remainingSeconds <= 0 ? durationFor(mode, state) : remainingSeconds;

    if (nextRemainingSeconds !== remainingSeconds) {
      setRemainingSeconds(nextRemainingSeconds);
    }

    if (mode === "focus" && !focusStartedAtRef.current) {
      focusStartedAtRef.current = new Date().toISOString();
      sessionTaskIdRef.current = state.activeTaskId;
      sessionFocusedSecondsRef.current = Math.max(1, nextRemainingSeconds);
    }

    setIsRunning(true);
  }

  function pause() {
    setIsRunning(false);
  }

  function reset() {
    setIsRunning(false);
    setRemainingSeconds(durationFor(mode, state));
    clearFocusSession();
  }

  function toggleMode() {
    setIsRunning(false);
    const nextMode: Mode = mode === "focus" ? "rest" : "focus";
    setMode(nextMode);
    setRemainingSeconds(durationFor(nextMode, state));
    clearFocusSession();
  }

  async function saveTarget() {
    setError(null);
    const parsed = Number(targetInput);

    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
      setError("Target must be an integer between 1 and 100.");
      return;
    }

    try {
      const next = await updateTarget(parsed);
      setState(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save target.");
    }
  }

  async function saveDurations() {
    setError(null);
    const focusMinutes = Number(focusInput);
    const restMinutes = Number(restInput);

    if (!Number.isFinite(focusMinutes) || focusMinutes <= 0 || focusMinutes > 180) {
      setError("Focus duration must be a number between 0 and 180.");
      return;
    }

    if (!Number.isFinite(restMinutes) || restMinutes <= 0 || restMinutes > 180) {
      setError("Rest duration must be a number between 0 and 180.");
      return;
    }

    try {
      const next = await updateDurations(focusMinutes, restMinutes);
      setState(next);
      setIsRunning(false);
      setRemainingSeconds(durationFor(mode, next));
      clearFocusSession();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save durations.");
    }
  }

  async function createTask() {
    setError(null);
    const name = taskInput.trim();
    if (!name) {
      setError("Task name is required.");
      return;
    }

    try {
      const next = await addTask(name);
      setState(next);
      setTaskInput("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add task.");
    }
  }

  async function selectActiveTask(taskId: string | null) {
    setError(null);
    try {
      const next = await setActiveTask(taskId);
      setState(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to set active task.");
    }
  }

  async function deleteTaskItem(task: PomodoroTask) {
    setError(null);
    if (!window.confirm(`Delete task \"${task.name}\"?`)) {
      return;
    }

    try {
      const next = await removeTask(task.id);
      setState(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete task.");
    }
  }

  async function removeSession(session: PomodoroSession) {
    setError(null);
    const confirmed = window.confirm("Delete this session?");
    if (!confirmed) {
      return;
    }

    try {
      const next = await deleteSession(session.startedAt, session.endedAt);
      setState(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete session.");
    }
  }

  function toggleSessionSelected(session: PomodoroSession) {
    const key = sessionKey(session);
    setSelectedSessionKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  function toggleSelectAllSessions() {
    setSelectedSessionKeys(allRecentSelected ? new Set() : new Set(recentSessions.map(sessionKey)));
  }

  async function removeSelectedSessions() {
    setError(null);
    const targets = recentSessions.filter((session) => selectedSessionKeys.has(sessionKey(session)));
    if (targets.length === 0) {
      return;
    }

    const confirmed = window.confirm(`Delete ${targets.length} session${targets.length === 1 ? "" : "s"}?`);
    if (!confirmed) {
      return;
    }

    try {
      const next = await deleteSessions(targets.map(({ startedAt, endedAt }) => ({ startedAt, endedAt })));
      setState(next);
      setSelectedSessionKeys(new Set());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete sessions.");
    }
  }

  async function editSessionTask(session: PomodoroSession, taskId: string | null) {
    setError(null);
    try {
      const next = await updateSessionTask(session.startedAt, session.endedAt, taskId);
      setState(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update session task.");
    }
  }

  async function attempt(action: () => Promise<PomodoroState>): Promise<string | null> {
    try {
      setState(await action());
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : "Something went wrong.";
    }
  }

  async function commit(action: () => Promise<PomodoroState>) {
    setError(null);
    const message = await attempt(action);
    if (message) {
      setError(message);
    }
  }

  function toggleActiveTag(tagId: string, on: boolean) {
    void commit(() => setActiveTag(tagId, on));
  }

  function createActiveTag(name: string) {
    void commit(async () => {
      const { tag } = await createTag(name);
      return setActiveTag(tag.id, true);
    });
  }

  function toggleSessionTag(session: PomodoroSession, tagId: string, on: boolean) {
    void commit(() => setSessionTag(session.startedAt, session.endedAt, tagId, on));
  }

  function createSessionTag(session: PomodoroSession, name: string) {
    void commit(async () => {
      const { tag } = await createTag(name);
      return setSessionTag(session.startedAt, session.endedAt, tag.id, true);
    });
  }

  function deleteTagItem(tag: PomodoroTag) {
    const count = tagUsage.get(tag.id) ?? 0;
    const detail = count > 0 ? ` It will be removed from ${count} session${count === 1 ? "" : "s"}.` : "";
    if (!window.confirm(`Delete tag "${tag.name}"?${detail}`)) {
      return;
    }
    void commit(() => removeTag(tag.id));
  }

  async function toggleAutoSwitch(nextValue: boolean) {
    setError(null);
    try {
      const next = await updateAutoSwitch(nextValue);
      setState(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update auto-switch setting.");
    }
  }

  function downloadBackup() {
    setBackupMessage(null);
    const blob = new Blob([exportData()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `pomodoro-backup-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function restoreBackup(file: File) {
    setBackupMessage(null);
    const confirmed = window.confirm(
      "Importing replaces all tasks, sessions, and settings in this browser. Continue?"
    );
    if (!confirmed) {
      return;
    }

    try {
      const next = await importData(await file.text());
      setIsRunning(false);
      setMode("focus");
      clearFocusSession();
      setSelectedSessionKeys(new Set());
      setState(next);
      setTargetInput(String(next.targetPerDay));
      setFocusInput(String(next.focusMinutes));
      setRestInput(String(next.restMinutes));
      setRemainingSeconds(durationFor("focus", next));
      cancelDraftSave();
      setDraftNote(next.draftNote);
      draftNoteRef.current = next.draftNote;
      setEditingNoteKey(null);
      setBackupMessage(`Imported ${next.tasks.length} task(s) and ${next.sessions.length} session(s).`);
    } catch (err) {
      setBackupMessage(err instanceof Error ? err.message : "Failed to import backup.");
    }
  }

  return (
    <main className="min-h-screen bg-gradient-to-b from-zinc-950 to-black px-4 py-10 text-zinc-100">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
        <Card className={`space-y-4 ${isRestMode ? "border-sky-700/60 bg-sky-950/20" : ""}`}>
          <div className="flex items-center justify-between">
            <h1 className="text-xl font-semibold tracking-wide">Minimal Pomodoro</h1>
            <span className={`rounded-full border px-3 py-1 text-xs ${isRestMode ? "border-sky-600 text-sky-300" : "border-zinc-700 text-zinc-300"}`}>{modeLabel}</span>
          </div>
          <p className="text-sm text-zinc-400">
            {formatTime(minutesToSeconds(state.focusMinutes))} focus / {formatTime(minutesToSeconds(state.restMinutes))} rest
          </p>
          <div className="flex items-center gap-2 text-sm text-zinc-300">
            <span>Current task:</span>
            {activeTask ? (
              <span className="inline-flex items-center gap-2 rounded-full border border-zinc-700 px-2 py-1">
                <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colorForTaskId(activeTask.id) }} />
                {activeTask.name}
              </span>
            ) : (
              <span className="text-zinc-500">Unassigned</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm text-zinc-300">
            <span>Tags:</span>
            {activeTags.map((tag) => (
              <TagChip key={tag.id} tag={tag} onRemove={() => toggleActiveTag(tag.id, false)} />
            ))}
            <TagPicker
              tags={state.tags}
              selectedIds={state.activeTagIds}
              onSetTag={toggleActiveTag}
              onCreate={createActiveTag}
              label={activeTags.length > 0 ? "tag" : "add tag"}
            />
            <span className="hidden text-[11px] text-zinc-600 sm:inline">applied to each focus session as it finishes</span>
          </div>
        </Card>

        <Card className={`space-y-4 text-center ${isRestMode ? "border-sky-700/60 bg-sky-950/20" : ""}`}>
          <p className={`font-mono text-7xl tracking-widest ${isRestMode ? "text-sky-300" : ""}`}>{formatTime(remainingSeconds)}</p>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button onClick={isRunning ? pause : start}>
              {isRunning ? "Pause" : "Start"}
            </Button>
            <Button onClick={reset}>Reset</Button>
            <Button
              className={isRestMode ? "border-sky-700 bg-sky-900/50 hover:bg-sky-800/60" : ""}
              onClick={toggleMode}
            >
              {modeToggleLabel}
            </Button>
          </div>
          <div className="border-t border-zinc-800 pt-4 text-left">
            <div className="mb-2 flex items-baseline justify-between gap-2">
              <label htmlFor="session-note" className="text-xs uppercase tracking-wide text-zinc-500">
                {isRestMode ? "Note for next focus" : "Session note"}
              </label>
              <span className="font-mono text-[11px] text-zinc-600">
                {draftNote.length > MAX_NOTE_LENGTH * 0.8 ? `${draftNote.length}/${MAX_NOTE_LENGTH}` : ""}
              </span>
            </div>
            <textarea
              id="session-note"
              value={draftNote}
              maxLength={MAX_NOTE_LENGTH}
              rows={2}
              onChange={(e) => changeDraftNote(e.target.value)}
              placeholder="Intentions, blockers, what you got done…"
              className={`w-full resize-y rounded-md border bg-zinc-950/60 px-3 py-2 text-sm leading-relaxed text-zinc-200 outline-none placeholder:text-zinc-600 ${
                isRestMode ? "border-sky-900/70 focus:border-sky-700" : "border-zinc-800 focus:border-zinc-600"
              }`}
            />
            <p className="mt-1 text-[11px] text-zinc-600">
              {isRestMode
                ? "Attaches to your next focus session when it finishes."
                : "Attaches to this focus session when the timer finishes. Edit it anytime after, too."}
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 border-t border-zinc-800 pt-4 text-left sm:grid-cols-2">
            <div className="rounded-md border border-zinc-800 bg-zinc-950/60 px-3 py-2">
              <p className="text-xs uppercase tracking-wide text-zinc-500">Today&apos;s sessions</p>
              <p className="mt-1 font-mono text-xl text-zinc-100">{completedToday}</p>
            </div>
            <div className="rounded-md border border-zinc-800 bg-zinc-950/60 px-3 py-2">
              <p className="text-xs uppercase tracking-wide text-zinc-500">Today&apos;s focus</p>
              <p className="mt-1 font-mono text-xl text-zinc-100">{formatMinutesForDisplay(focusedTodayMinutes)}</p>
            </div>
          </div>
        </Card>

        <Card className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
            <div>
              <label className="mb-1 block text-sm text-zinc-400">Focus minutes</label>
              <Input type="number" min={0.016} step={0.001} max={180} value={focusInput} onChange={(e) => setFocusInput(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-sm text-zinc-400">Rest minutes</label>
              <Input type="number" min={0.016} step={0.001} max={180} value={restInput} onChange={(e) => setRestInput(e.target.value)} />
            </div>
            <Button onClick={() => void saveDurations()}>Save Durations</Button>
          </div>

          <div className="flex items-end gap-3">
            <div className="flex-1">
              <label className="mb-1 block text-sm text-zinc-400">Target pomodoros per day</label>
              <Input type="number" min={1} max={100} value={targetInput} onChange={(e) => setTargetInput(e.target.value)} />
            </div>
            <Button onClick={() => void saveTarget()}>Save Target</Button>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-zinc-300">Progress today</span>
              <span className="font-medium">{completedToday} / {state.targetPerDay}</span>
            </div>
            <Progress value={progressRatio * 100} />
          </div>

          <div className="flex items-center justify-between text-sm text-zinc-400">
            <span>Streak</span>
            <span>{streak} day(s)</span>
          </div>

          <label className="flex items-center gap-2 text-sm text-zinc-300">
            <input
              type="checkbox"
              className="h-4 w-4 accent-emerald-400"
              checked={state.autoSwitch}
              onChange={(e) => void toggleAutoSwitch(e.target.checked)}
            />
            Auto-switch focus/rest
          </label>

          {error ? <p className="text-sm text-rose-400">{error}</p> : null}
        </Card>

        <Card className="space-y-4">
          <h2 className="text-sm font-semibold tracking-wide text-zinc-300">Tasks</h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto]">
            <Input
              className="h-10"
              value={taskInput}
              onChange={(e) => setTaskInput(e.target.value)}
              placeholder="Add a task"
              maxLength={80}
            />
            <Button className="h-10 px-4 text-sm" onClick={() => void createTask()}>
              Add Task
            </Button>
          </div>
          {state.tasks.length === 0 ? (
            <p className="text-sm text-zinc-500">No tasks yet.</p>
          ) : (
            <div className="space-y-2">
              <div className="flex items-center justify-between rounded-md border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-sm">
                <div className="flex items-center gap-2 text-zinc-300">
                  <span className="h-2.5 w-2.5 rounded-full bg-zinc-500" />
                  Unassigned
                </div>
                <Button className="h-8 px-2 py-1 text-xs" onClick={() => void selectActiveTask(null)}>
                  {state.activeTaskId === null ? "Active" : "Set Active"}
                </Button>
              </div>
              {state.tasks.map((task) => (
                <div key={task.id} className="flex items-center justify-between rounded-md border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-sm">
                  <div className="flex items-center gap-2 text-zinc-300">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: colorForTaskId(task.id) }} />
                    {task.name}
                  </div>
                  <div className="flex items-center gap-2">
                    <Button className="h-8 px-2 py-1 text-xs" onClick={() => void selectActiveTask(task.id)}>
                      {state.activeTaskId === task.id ? "Active" : "Set Active"}
                    </Button>
                    <Button
                      className="h-8 border-rose-800 bg-rose-950/50 px-2 py-1 text-xs text-rose-300 hover:bg-rose-900/60"
                      onClick={() => void deleteTaskItem(task)}
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="space-y-4">
          <h2 className="text-sm font-semibold tracking-wide text-zinc-300">Tags</h2>
          <TagManager
            tags={state.tags}
            usage={tagUsage}
            onCreate={(name) => attempt(async () => (await createTag(name)).state)}
            onUpdate={(tagId, patch) => attempt(() => updateTag(tagId, patch))}
            onDelete={deleteTagItem}
          />
        </Card>

        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold tracking-wide text-zinc-300">Focus Summary</h2>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-md border border-zinc-700 bg-zinc-950 p-0.5 text-xs" role="group" aria-label="Group summary by">
                {(["task", "tag"] as const).map((group) => (
                  <button
                    key={group}
                    type="button"
                    aria-pressed={summaryGroup === group}
                    onClick={() => setSummaryGroup(group)}
                    className={`rounded px-2.5 py-1 transition ${
                      summaryGroup === group ? "bg-zinc-800 text-zinc-100" : "text-zinc-500 hover:text-zinc-300"
                    }`}
                  >
                    By {group}
                  </button>
                ))}
              </div>
              <select
                className="rounded-md border border-zinc-700 bg-zinc-950 px-3 py-1 text-sm text-zinc-200"
                value={summaryRange}
                onChange={(e) => setSummaryRange(e.target.value as SummaryRange)}
              >
                <option value="day">Today</option>
                <option value="week">This Week</option>
                <option value="month">This Month</option>
                <option value="all">All Time</option>
              </select>
            </div>
          </div>
          {summaryGroup === "tag" && summaryRows.length > 0 ? (
            <p className="-mt-2 text-[11px] text-zinc-600">Sessions with several tags count toward each of them.</p>
          ) : null}
          {summaryRows.length === 0 ? (
            <p className="text-sm text-zinc-500">No focused time in this range.</p>
          ) : (
            <div className="space-y-2">
              {summaryRows.map((row) => {
                const expanded = expandedSummaryRows.has(row.id);
                const visibleNotes = expanded ? row.notes : row.notes.slice(0, SUMMARY_NOTES_PREVIEW);
                const hiddenCount = row.notes.length - visibleNotes.length;
                return (
                  <div key={row.id} className="rounded-md border border-zinc-800 bg-zinc-950/60 text-sm">
                    <div className="flex items-center justify-between px-3 py-2">
                      <div className="flex items-center gap-2 text-zinc-300">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: row.color }} />
                        {row.name}
                        {row.notes.length > 0 ? (
                          <span className="font-mono text-[11px] text-zinc-600">
                            · {row.notes.length} note{row.notes.length === 1 ? "" : "s"}
                          </span>
                        ) : null}
                      </div>
                      <span className="font-mono text-zinc-300">{formatMinutesForDisplay(row.minutes)}</span>
                    </div>
                    {row.notes.length > 0 ? (
                      <div className="space-y-3 border-t border-zinc-800/70 px-3 pb-3 pt-3">
                        {visibleNotes.map((session) => {
                          const editKey = `summary:${sessionKey(session)}`;
                          const isEditing = editingNoteKey === editKey;
                          return (
                            <figure
                              key={sessionKey(session)}
                              className="relative ml-1 border-l-2 pl-3"
                              style={{ borderColor: `${row.color}80` }}
                            >
                              <figcaption className="mb-1 flex items-center gap-2 font-mono text-[11px] tracking-wide text-zinc-500">
                                <span>{formatSessionStamp(session.startedAt)}</span>
                                <span className="text-zinc-700">·</span>
                                <span>{formatSessionDuration(session)}</span>
                                {!isEditing ? (
                                  <button
                                    type="button"
                                    className="ml-auto text-zinc-600 transition hover:text-zinc-300"
                                    onClick={() => setEditingNoteKey(editKey)}
                                  >
                                    edit
                                  </button>
                                ) : null}
                              </figcaption>
                              {isEditing ? (
                                <NoteEditor
                                  initial={session.note ?? ""}
                                  onSave={(note) => void saveSessionNote(session, note)}
                                  onCancel={() => setEditingNoteKey(null)}
                                />
                              ) : (
                                <blockquote className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-zinc-300">
                                  {session.note}
                                </blockquote>
                              )}
                            </figure>
                          );
                        })}
                        {row.notes.length > SUMMARY_NOTES_PREVIEW ? (
                          <button
                            type="button"
                            className="ml-1 font-mono text-[11px] text-zinc-500 transition hover:text-zinc-300"
                            onClick={() => toggleSummaryRowExpanded(row.id)}
                          >
                            {expanded ? "show fewer" : `+ ${hiddenCount} more note${hiddenCount === 1 ? "" : "s"}`}
                          </button>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card>
          <DayTimeline
            sessions={state.sessions}
            taskById={taskById}
            colorFor={(session) => (session.taskId ? colorForTaskId(session.taskId) : UNGROUPED_COLOR)}
          />
        </Card>

        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold tracking-wide text-zinc-300">Previous Focus Sessions</h2>
            <span className="text-xs text-zinc-500">latest {recentSessions.length}</span>
          </div>

          {recentSessions.length > 0 && (
            <div className="flex items-center justify-between text-xs text-zinc-400">
              <label className="inline-flex cursor-pointer items-center gap-2">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-rose-500"
                  checked={allRecentSelected}
                  onChange={toggleSelectAllSessions}
                />
                Select all
              </label>
              <RowAction danger disabled={selectedRecentCount === 0} onClick={() => void removeSelectedSessions()}>
                Delete selected ({selectedRecentCount})
              </RowAction>
            </div>
          )}

          {recentSessions.length === 0 ? (
            <p className="text-sm text-zinc-500">No sessions yet.</p>
          ) : (
            <div className="space-y-2">
              {recentSessions.map((session, idx) => {
                const task = session.taskId ? taskById.get(session.taskId) ?? null : null;
                const editKey = `recent:${sessionKey(session)}`;
                const isEditing = editingNoteKey === editKey;
                const range = formatSessionRange(session.startedAt, session.endedAt);
                return (
                  <div key={`${session.startedAt}-${session.endedAt}-${idx}`} className="rounded-md border border-zinc-800 bg-zinc-950/60 px-3 py-2.5 text-sm">
                    <div className="flex items-center gap-3">
                      <input
                        type="checkbox"
                        aria-label="Select session"
                        className="h-4 w-4 shrink-0 cursor-pointer accent-rose-500"
                        checked={selectedSessionKeys.has(sessionKey(session))}
                        onChange={() => toggleSessionSelected(session)}
                      />
                      <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2">
                        <span className="text-xs text-zinc-500">{range.day}</span>
                        <span className="whitespace-nowrap tabular-nums text-zinc-200">{range.times}</span>
                      </div>
                      <span className="shrink-0 font-mono text-xs tabular-nums text-zinc-400">{formatSessionDuration(session)}</span>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <RowAction active={isEditing} onClick={() => setEditingNoteKey(isEditing ? null : editKey)}>
                          {session.note ? "Edit note" : "Add note"}
                        </RowAction>
                        <RowAction danger onClick={() => void removeSession(session)}>
                          Delete
                        </RowAction>
                      </div>
                    </div>
                    <div className="ml-7 mt-2 flex flex-wrap items-center gap-1.5">
                      <TaskSelectChip
                        task={task}
                        tasks={state.tasks}
                        onChange={(taskId) => void editSessionTask(session, taskId)}
                      />
                      {tagsFor(session).map((tag) => (
                        <TagChip key={tag.id} tag={tag} onRemove={() => toggleSessionTag(session, tag.id, false)} />
                      ))}
                      <TagPicker
                        tags={state.tags}
                        selectedIds={session.tagIds ?? []}
                        onSetTag={(tagId, on) => toggleSessionTag(session, tagId, on)}
                        onCreate={(name) => createSessionTag(session, name)}
                      />
                    </div>
                    {isEditing ? (
                      <div className="mt-2 pl-7">
                        <NoteEditor
                          initial={session.note ?? ""}
                          onSave={(note) => void saveSessionNote(session, note)}
                          onCancel={() => setEditingNoteKey(null)}
                        />
                      </div>
                    ) : session.note ? (
                      <p
                        className="ml-7 mt-2 line-clamp-2 whitespace-pre-wrap break-words border-l-2 pl-3 text-[13px] leading-relaxed text-zinc-400"
                        style={{ borderColor: task ? `${colorForTaskId(task.id)}80` : "#71717a80" }}
                      >
                        {session.note}
                      </p>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <Card className="space-y-3">
          <h2 className="text-sm font-semibold tracking-wide text-zinc-300">Backup</h2>
          <p className="text-sm text-zinc-500">
            Data is saved in this browser only. Export a backup to keep it safe or move it to another device.
          </p>
          <div className="flex flex-wrap gap-3">
            <Button className="text-sm" onClick={downloadBackup}>
              Export
            </Button>
            <Button className="text-sm" onClick={() => importInputRef.current?.click()}>
              Import
            </Button>
            <input
              ref={importInputRef}
              type="file"
              accept="application/json,.json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) {
                  void restoreBackup(file);
                }
              }}
            />
          </div>
          {backupMessage ? <p className="text-sm text-zinc-400">{backupMessage}</p> : null}
        </Card>
      </div>
    </main>
  );
}
