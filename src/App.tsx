import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Card, Input, Progress, Segmented, Select, SmallButton } from "./components/ui";
import { NoteEditor } from "./components/notes";
import { CalendarView, type PlannerActions } from "./components/calendar";
import { RecentSessions, sessionKey, type SessionPatch } from "./components/sessions";
import { TaskList } from "./components/tasks";
import { BlockEditor, type BlockDraft } from "./components/planner";
import { TagChip, TagManager, TagPicker } from "./components/tags";
import { calculateStreak, formatMinutesForDisplay, formatTime, isSessionToday, localDayKey, minutesToSeconds } from "./lib/time";
import { NO_TASK_COLOR, UNGROUPED_COLOR, colorForTaskId, taskColor } from "./lib/colors";
import {
  blockLengthForFocus,
  DAY_MINUTES,
  findFreeSlot,
  occurrencesOn,
  percent,
  plannedFocus,
  scheduledMinutesByTask,
  spentMinutesByTask,
  startOfDay,
  isTaskDueNow
} from "./lib/plan";
import {
  EMPTY_STATE,
  MAX_NOTE_LENGTH,
  addSession,
  addTask,
  convertTaskToTag,
  createBlockType,
  createTag,
  deleteBlock,
  deleteSession,
  deleteSessions,
  exportData,
  importData,
  readState,
  removeBlockType,
  removeTag,
  removeTask,
  saveBlock,
  setActiveTag,
  setActiveTask,
  setTaskDone,
  skipBlockOccurrence,
  updateAutoSwitch,
  updateBlockType,
  updateCalendarDefaultView,
  updateCalendarHours,
  updateDraftNote,
  updateDurations,
  updateSession,
  updateSessionNote,
  updateTag,
  updateTarget,
  updateTask,
  durationError,
  MAX_DURATION_MINUTES,
  MAX_TASK_NAME_LENGTH,
  MIN_DURATION_MINUTES,
  TARGET_ERROR,
  type BlockInput,
  type TaskDetails
} from "./lib/storage";
import type { Mode, PomodoroSession, PomodoroState, PomodoroTag, PomodoroTask } from "./types";

type SummaryRange = "day" | "week" | "month" | "all";
type SummaryGroup = "task" | "tag";

const UNGROUPED_KEY = "__none__";

type Tab = "focus" | "tasks" | "calendar" | "history" | "settings";
const TABS: ReadonlyArray<{ id: Tab; label: string }> = [
  { id: "focus", label: "Focus" },
  { id: "tasks", label: "Tasks" },
  { id: "calendar", label: "Calendar" },
  { id: "history", label: "History" },
  { id: "settings", label: "Settings" }
];

function tabFromHash(): Tab {
  const hash = window.location.hash.slice(1);
  return TABS.some((t) => t.id === hash) ? (hash as Tab) : "focus";
}

const SUMMARY_NOTES_PREVIEW = 3;
const DRAFT_SAVE_DELAY_MS = 400;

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

function focusedMinutes(session: PomodoroSession): number {
  return Math.max(0, Math.round(session.focusedSeconds / 60));
}

function formatSessionDuration(session: PomodoroSession): string {
  return `${focusedMinutes(session)}m`;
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

export default function App() {
  const [state, setState] = useState<PomodoroState>(EMPTY_STATE);
  const [mode, setMode] = useState<Mode>("focus");
  const [remainingSeconds, setRemainingSeconds] = useState(minutesToSeconds(EMPTY_STATE.focusMinutes));
  const [isRunning, setIsRunning] = useState(false);
  const [targetInput, setTargetInput] = useState("8");
  const [focusInput, setFocusInput] = useState("25");
  const [restInput, setRestInput] = useState("5");
  const [taskError, setTaskError] = useState<string | null>(null);
  const [blockDraft, setBlockDraft] = useState<BlockDraft | null>(null);
  const [calendarJump, setCalendarJump] = useState<{ dayStart: number; nonce: number } | null>(null);
  const [summaryRange, setSummaryRange] = useState<SummaryRange>("week");
  const [summaryGroup, setSummaryGroup] = useState<SummaryGroup>("task");
  const [error, setError] = useState<string | null>(null);
  const [backupMessage, setBackupMessage] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState("");
  const [editingNoteKey, setEditingNoteKey] = useState<string | null>(null);
  const [expandedSummaryRows, setExpandedSummaryRows] = useState<Set<string>>(() => new Set());
  const [durationDraft, setDurationDraft] = useState<string | null>(null);
  /** Inline "new task" field on the Focus tab; null while closed. */
  const [newTaskDraft, setNewTaskDraft] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>(tabFromHash);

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

  /** Start recording a focus session that will run for `seconds`. */
  function beginFocusTracking(seconds: number, taskId: string | null) {
    focusStartedAtRef.current = new Date().toISOString();
    sessionTaskIdRef.current = taskId;
    sessionFocusedSecondsRef.current = Math.max(1, seconds);
  }

  /**
   * Save the focus done so far when a focus session is cut short (stop, switch to rest), then stop
   * tracking it. Any amount counts; nothing is saved if no time was focused.
   */
  function endFocusEarly() {
    const startedAt = focusStartedAtRef.current;
    const plannedSeconds = sessionFocusedSecondsRef.current;
    const taskId = sessionTaskIdRef.current;
    clearFocusSession();
    if (mode !== "focus" || !startedAt || plannedSeconds === null) {
      return;
    }

    const now = Date.now();
    const remaining = isRunning && deadlineRef.current !== null ? Math.max(0, (deadlineRef.current - now) / 1000) : remainingSeconds;
    const focusedSeconds = Math.round(plannedSeconds - remaining);
    if (focusedSeconds <= 0) {
      return;
    }
    // There's no pause, so a session runs without gaps: its span on the calendar matches its focus time.
    const endedAt = new Date(now).toISOString();
    const note = draftNoteRef.current;
    cancelDraftSave();
    setDraftNote("");
    draftNoteRef.current = "";
    addSession(startedAt, endedAt, taskId, focusedSeconds, note, state.activeTagIds, true)
      .then(setState)
      .catch((err: Error) => setError(err.message));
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

    // Mode changes made while running (auto-switch, manual switch) set the new deadline themselves.
    deadlineRef.current ??= Date.now() + remainingSeconds * 1000;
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
    // The deadline is anchored when a run starts; mid-run mode changes anchor it where they happen.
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
    // Detach the finished countdown right away. Saving the session is async, and a tick from the old
    // deadline landing after the next phase was set would zero it out (rest got skipped instantly).
    const finishedDeadline = deadlineRef.current;
    deadlineRef.current = null;

    const runCompletion = async () => {
      try {
        if (mode === "focus") {
          const endedAt = new Date(Math.min(finishedDeadline ?? Date.now(), Date.now())).toISOString();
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
          // Queue up the next phase (following whatever mode just finished, including one picked by hand)
          // but leave it stopped: the user presses Start when ready. Start begins focus tracking.
          const nextMode: Mode = mode === "focus" ? "rest" : "focus";
          setIsRunning(false);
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
  const spentByTask = useMemo(() => spentMinutesByTask(state.sessions), [state.sessions]);
  const timerCycle = useMemo(() => ({ focus: state.focusMinutes, rest: state.restMinutes }), [state.focusMinutes, state.restMinutes]);
  const scheduledByTask = useMemo(
    () => scheduledMinutesByTask(state.plannedBlocks, new Map(state.blockTypes.map((type) => [type.id, type])), Date.now(), timerCycle),
    // Sessions changing is a good-enough signal that time has moved on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [state.plannedBlocks, state.blockTypes, state.sessions, timerCycle]
  );
  const tagById = useMemo(() => new Map(state.tags.map((tag) => [tag.id, tag])), [state.tags]);
  // The active task's own tags first, then any extra per-session tags; edits go to the task (see setFocusTag).
  const focusTags = [...new Set([...(activeTask?.tagIds ?? []), ...state.activeTagIds])]
    .map((id) => tagById.get(id))
    .filter((tag): tag is PomodoroTag => !!tag);
  const tagUsage = useMemo(() => {
    const counts = new Map<string, number>();
    for (const session of state.sessions) {
      for (const id of session.tagIds ?? []) {
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
    }
    return counts;
  }, [state.sessions]);

  const todaySessions = useMemo(() => state.sessions.filter(isSessionToday), [state.sessions]);
  // Pomodoros that ran out; focus cut short still counts toward "Focus today" minutes, not this.
  const completedToday = todaySessions.filter((session) => !session.stoppedEarly).length;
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

  const focusedTodayMinutes = useMemo(() => {
    return todaySessions.reduce((sum, session) => sum + focusedMinutes(session), 0);
  }, [todaySessions]);

  const plannedFocusToday = useMemo(() => {
    const types = new Map(state.blockTypes.map((type) => [type.id, type]));
    return plannedFocus(occurrencesOn(state.plannedBlocks, types, startOfDay(Date.now())), timerCycle).minutes;
    // Recomputed when sessions change too, which covers crossing midnight during normal use.
  }, [state.blockTypes, state.plannedBlocks, todaySessions, timerCycle]);
  const focusedTodayPct = percent(focusedTodayMinutes, plannedFocusToday);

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
          return { ...base, name: summaryGroup === "task" ? "Unassigned" : "Untagged", color: summaryGroup === "task" ? NO_TASK_COLOR : UNGROUPED_COLOR };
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
      beginFocusTracking(nextRemainingSeconds, state.activeTaskId);
    }

    setIsRunning(true);
  }

  /**
   * End the current run. There's no pause: a pause left a gap inside the session, so its block on the
   * calendar ran longer than the focus it held. Focus done so far is saved (cut short) and the timer
   * goes back to the full length for the next Start.
   */
  function stop() {
    endFocusEarly();
    setIsRunning(false);
    setRemainingSeconds(durationFor(mode, state));
  }

  /**
   * Switch focus/rest. A running timer keeps running in the new mode; an idle timer waits for Start.
   */
  function toggleMode() {
    const nextMode: Mode = mode === "focus" ? "rest" : "focus";
    const seconds = durationFor(nextMode, state);
    endFocusEarly();
    if (isRunning) {
      // Mode changes while running anchor their own deadline; the countdown effect keeps it.
      deadlineRef.current = Date.now() + seconds * 1000;
      if (nextMode === "focus") {
        beginFocusTracking(seconds, state.activeTaskId);
      }
    }
    setDurationDraft(null);
    setMode(nextMode);
    setRemainingSeconds(seconds);
  }

  /**
   * Save new durations. If the current mode's length changed, the running or waiting countdown keeps the
   * time already elapsed and just moves its end (e.g. 10 min into a 25 min focus, switching to 50 leaves 40).
   */
  async function applyDurations(focusMinutes: number, restMinutes: number): Promise<boolean> {
    setError(null);
    const invalid = durationError("Focus", focusMinutes) ?? durationError("Rest", restMinutes);
    if (invalid) {
      setError(invalid);
      return false;
    }

    let next: PomodoroState;
    try {
      next = await updateDurations(focusMinutes, restMinutes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save durations.");
      return false;
    }

    const delta = durationFor(mode, next) - durationFor(mode, state);
    setState(next);
    setFocusInput(String(next.focusMinutes));
    setRestInput(String(next.restMinutes));
    if (delta === 0) {
      return true;
    }

    if (isRunning) {
      if (deadlineRef.current !== null) {
        deadlineRef.current += delta * 1000;
      }
      setRemainingSeconds((prev) => Math.max(0, prev + delta));
    } else if (remainingSeconds <= 0 || remainingSeconds + delta <= 0) {
      clearFocusSession();
      setRemainingSeconds(durationFor(mode, next));
      return true;
    } else {
      setRemainingSeconds(remainingSeconds + delta);
    }
    if (mode === "focus" && sessionFocusedSecondsRef.current !== null) {
      sessionFocusedSecondsRef.current = Math.max(1, sessionFocusedSecondsRef.current + delta);
    }
    return true;
  }

  function openDurationEditor() {
    setDurationDraft(String(mode === "focus" ? state.focusMinutes : state.restMinutes));
  }

  async function commitDurationDraft() {
    if (durationDraft === null) {
      return;
    }
    const minutes = durationDraft.trim() === "" ? NaN : Number(durationDraft);
    const ok = await applyDurations(
      mode === "focus" ? minutes : state.focusMinutes,
      mode === "rest" ? minutes : state.restMinutes
    );
    if (ok) {
      setDurationDraft(null);
    }
  }

  async function saveTarget() {
    setError(null);
    const parsed = Number(targetInput);

    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 100) {
      setError(TARGET_ERROR);
      return;
    }

    try {
      const next = await updateTarget(parsed);
      setState(next);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save target.");
    }
  }

  function saveDurations() {
    const parse = (value: string) => (value.trim() === "" ? NaN : Number(value));
    void applyDurations(parse(focusInput), parse(restInput));
  }

  /** Run a task-list action; errors show in the Tasks card. */
  async function taskAction(action: () => Promise<PomodoroState>): Promise<boolean> {
    setTaskError(null);
    try {
      setState(await action());
      return true;
    } catch (err) {
      setTaskError(err instanceof Error ? err.message : "Something went wrong.");
      return false;
    }
  }

  function convertTask(task: PomodoroTask) {
    const count = state.sessions.filter((session) => session.taskId === task.id).length;
    if (
      !window.confirm(
        `Turn "${task.name}" into a tag?\n\nIts ${count} session${count === 1 ? "" : "s"} will be tagged #${task.name} and the task will be removed.`
      )
    ) {
      return;
    }
    void taskAction(() => convertTaskToTag(task.id));
  }

  /** Open the block editor with a focus block for `task` in the next free slot. */
  function scheduleTask(task: PomodoroTask) {
    const focusType = state.blockTypes.find((type) => type.countsAsFocus) ?? state.blockTypes[0];
    if (!focusType) {
      setTaskError("Add a block type under Calendar → Customize first.");
      return;
    }
    const remaining = (task.estimateMinutes ?? 0) - (spentByTask.get(task.id) ?? 0) - (scheduledByTask.get(task.id) ?? 0);
    // Size the block for the focus still needed (one round up to 2h), plus the breaks between rounds.
    const focusNeeded = remaining > 0 ? Math.min(120, Math.max(state.focusMinutes, remaining)) : 60;
    const duration = Math.min(DAY_MINUTES - 15, Math.ceil(blockLengthForFocus(focusNeeded, timerCycle) / 5) * 5);
    const types = new Map(state.blockTypes.map((type) => [type.id, type]));
    const slot = findFreeSlot(state.plannedBlocks, types, Date.now(), duration, state.calendarStartHour, state.calendarEndHour);
    setBlockDraft({
      typeId: focusType.id,
      title: "",
      taskId: task.id,
      date: localDayKey(new Date(slot.dayStart)),
      startMinute: slot.startMinute,
      endMinute: slot.startMinute + duration,
      repeat: "none"
    });
  }

  /** Create a task from the Focus tab and make it the current one. */
  async function createFocusTask() {
    const name = newTaskDraft?.trim();
    if (!name) {
      setNewTaskDraft(null);
      return;
    }
    setError(null);
    try {
      const known = new Set(state.tasks.map((task) => task.id));
      const added = await addTask(name);
      const created = added.tasks.find((task) => !known.has(task.id));
      setState(created ? await setActiveTask(created.id) : added);
      setNewTaskDraft(null);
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

  async function removeSelectedSessions(targets: PomodoroSession[]): Promise<boolean> {
    setError(null);
    if (targets.length === 0 || !window.confirm(`Delete ${targets.length} session${targets.length === 1 ? "" : "s"}?`)) {
      return false;
    }
    try {
      setState(await deleteSessions(targets.map(({ startedAt, endedAt }) => ({ startedAt, endedAt }))));
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete sessions.");
      return false;
    }
  }

  async function saveSessionEdits(session: PomodoroSession, patch: SessionPatch): Promise<boolean> {
    setError(null);
    try {
      setState(await updateSession(session.startedAt, session.endedAt, patch));
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update session.");
      return false;
    }
  }

  async function createTagForSession(name: string): Promise<PomodoroTag | null> {
    setError(null);
    try {
      const { state: next, tag } = await createTag(name);
      setState(next);
      return tag;
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to create tag.");
      return null;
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

  /**
   * Tags on the Focus tab. With a task active they belong to the task itself (so the Tasks tab and every
   * later session see the change); with no task they're per-session tags.
   */
  async function setFocusTag(tagId: string, on: boolean): Promise<PomodoroState> {
    const task = state.activeTaskId ? state.tasks.find((t) => t.id === state.activeTaskId) : undefined;
    if (!task) {
      return setActiveTag(tagId, on);
    }
    const current = task.tagIds ?? [];
    let next = await updateTask(task.id, {
      tagIds: on ? [...current.filter((id) => id !== tagId), tagId] : current.filter((id) => id !== tagId)
    });
    if (!on && next.activeTagIds.includes(tagId)) {
      next = await setActiveTag(tagId, false);
    }
    return next;
  }

  function toggleActiveTag(tagId: string, on: boolean) {
    void commit(() => setFocusTag(tagId, on));
  }

  function createActiveTag(name: string) {
    void commit(async () => {
      const { tag } = await createTag(name);
      return setFocusTag(tag.id, true);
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

  async function saveBlockAndShow(block: BlockInput): Promise<string | null> {
    const message = await attempt(() => saveBlock(block));
    if (!message) {
      const [y, m, d] = block.date.split("-").map(Number);
      setCalendarJump({ dayStart: new Date(y, m - 1, d).getTime(), nonce: Date.now() });
    }
    return message;
  }

  useEffect(() => {
    const onHash = () => setTab(tabFromHash());
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  function openTab(next: Tab) {
    setTab(next);
    window.history.replaceState(null, "", `#${next}`);
    window.scrollTo({ top: 0 });
  }

  const pageWidth = tab === "calendar" ? "max-w-5xl" : "max-w-3xl";
  const showMiniTimer = tab !== "focus" && (isRunning || remainingSeconds !== durationFor(mode, state));
  const miniTimerTone = isRestMode
    ? "border-sky-800 bg-sky-950/40 text-sky-300 hover:bg-sky-900/40"
    : "border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800";
  const dueNowCount = state.tasks.filter((task) => isTaskDueNow(task, Date.now())).length;

  const plannerActions: PlannerActions = {
    createType: (name) => attempt(() => createBlockType(name)),
    updateType: (typeId, patch) => attempt(() => updateBlockType(typeId, patch)),
    deleteType: async (type) => {
      const count = state.plannedBlocks.filter((block) => block.typeId === type.id).length;
      const detail = count > 0 ? ` This also deletes ${count} planned block${count === 1 ? "" : "s"}.` : "";
      if (!window.confirm(`Delete block type "${type.name}"?${detail}`)) {
        return null;
      }
      return attempt(() => removeBlockType(type.id));
    },
    setHours: (start, end) => attempt(() => updateCalendarHours(start, end)),
    setDefaultView: (view) => attempt(() => updateCalendarDefaultView(view))
  };

  return (
    <main className="min-h-screen bg-gradient-to-b from-zinc-950 to-black text-zinc-100">
      <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-zinc-950/90 backdrop-blur">
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-x-6 px-4 sm:flex-nowrap">
          <div className="flex h-12 flex-1 items-center justify-between gap-3 sm:flex-none">
            <span className="text-sm font-semibold tracking-wide text-zinc-100">Minimal Pomodoro</span>
            {showMiniTimer ? (
              <button
                type="button"
                onClick={() => openTab("focus")}
                title="Back to the timer"
                className={`inline-flex h-7 items-center gap-2 rounded-md border px-2.5 font-mono text-xs transition sm:hidden ${miniTimerTone}`}
              >
                <span className={`h-1.5 w-1.5 rounded-full bg-current ${isRunning ? "animate-pulse" : "opacity-50"}`} />
                {formatTime(remainingSeconds)}
              </button>
            ) : null}
          </div>
          <nav role="tablist" aria-label="Sections" className="-mx-3 flex basis-full overflow-x-auto sm:mx-0 sm:flex-1 sm:basis-auto">
            {TABS.map(({ id, label }) => {
              const selected = tab === id;
              const badge = id === "tasks" && dueNowCount > 0 ? dueNowCount : null;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => openTab(id)}
                  className={`relative inline-flex h-11 shrink-0 items-center gap-1.5 px-3 text-sm transition sm:h-12 ${
                    selected ? "text-zinc-100" : "text-zinc-500 hover:text-zinc-300"
                  }`}
                >
                  {label}
                  {badge ? (
                    <span
                      title={`${badge} task${badge === 1 ? "" : "s"} due today or overdue`}
                      className="rounded-full bg-amber-500/15 px-1.5 font-mono text-[10px] leading-4 text-amber-300"
                    >
                      {badge}
                    </span>
                  ) : null}
                  {selected ? <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-zinc-100" /> : null}
                </button>
              );
            })}
          </nav>
          {showMiniTimer ? (
            <button
              type="button"
              onClick={() => openTab("focus")}
              title="Back to the timer"
              className={`hidden h-7 shrink-0 items-center gap-2 rounded-md border px-2.5 font-mono text-xs transition sm:inline-flex ${miniTimerTone}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full bg-current ${isRunning ? "animate-pulse" : "opacity-50"}`} />
              {isRestMode ? "Rest" : "Focus"} {formatTime(remainingSeconds)}
            </button>
          ) : null}
        </div>
      </header>

      <div className={`mx-auto flex w-full flex-col gap-6 px-4 py-8 ${pageWidth}`}>
        {error ? (
          <div role="alert" className="flex items-start justify-between gap-3 rounded-md border border-rose-900/70 bg-rose-950/40 px-3 py-2 text-sm text-rose-300">
            <span>{error}</span>
            <button type="button" className="shrink-0 text-xs text-rose-400 hover:text-rose-200" onClick={() => setError(null)}>
              Dismiss
            </button>
          </div>
        ) : null}

        <section role="tabpanel" aria-label="Focus" hidden={tab !== "focus"} className={tab === "focus" ? "flex flex-col gap-6" : "hidden"}>
        <Card className={`space-y-5 ${isRestMode ? "border-sky-700/60 bg-sky-950/20" : ""}`}>
          <div className="flex items-center justify-between gap-3">
            <span
              className={`rounded-full border px-3 py-1 text-xs tracking-wide ${
                isRestMode ? "border-sky-600 text-sky-300" : "border-zinc-700 text-zinc-300"
              }`}
            >
              {modeLabel}
            </span>
            <span className="text-xs text-zinc-500">
              {formatMinutesForDisplay(state.focusMinutes)} focus · {formatMinutesForDisplay(state.restMinutes)} rest
              {state.autoSwitch ? " · auto-switch" : ""}
            </span>
          </div>

          <div className="space-y-4 text-center">
          {durationDraft === null ? (
            <button
              type="button"
              onClick={openDurationEditor}
              title={`Click to change the ${isRestMode ? "rest" : "focus"} length`}
              className={`group mx-auto block rounded-lg px-3 font-mono text-7xl tracking-widest transition hover:bg-white/[0.03] ${
                isRestMode ? "text-sky-300" : ""
              }`}
            >
              {formatTime(remainingSeconds)}
              <span className="block font-sans text-[11px] tracking-normal text-zinc-600 opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
                click to change {isRestMode ? "rest" : "focus"} length
              </span>
            </button>
          ) : (
            <form
              noValidate
              className="mx-auto flex flex-col items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                void commitDurationDraft();
              }}
            >
              <div className={`flex items-baseline justify-center gap-3 font-mono ${isRestMode ? "text-sky-300" : ""}`}>
                <input
                  autoFocus
                  type="number"
                  min={MIN_DURATION_MINUTES}
                  max={MAX_DURATION_MINUTES}
                  step="any"
                  aria-label={`${isRestMode ? "Rest" : "Focus"} length in minutes`}
                  value={durationDraft}
                  onChange={(e) => setDurationDraft(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setDurationDraft(null);
                    }
                  }}
                  className="w-48 rounded-lg border border-zinc-700 bg-zinc-950 text-center text-7xl tracking-widest outline-none [appearance:textfield] focus:border-zinc-500 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
                />
                <span className="text-xl text-zinc-500">min</span>
              </div>
              <div className="flex items-center gap-1.5">
                <span className="mr-1 text-[11px] text-zinc-500">{isRestMode ? "Rest" : "Focus"} length</span>
                <SmallButton onClick={() => setDurationDraft(null)}>Cancel</SmallButton>
                <SmallButton tone="primary" type="submit">
                  Set
                </SmallButton>
              </div>
            </form>
          )}
          <div className="flex flex-wrap items-center justify-center gap-3">
            <Button onClick={isRunning ? stop : start} title={isRunning ? "End this session and save the focus done so far" : undefined}>
              {isRunning ? "Stop" : "Start"}
            </Button>
            <Button
              className={isRestMode ? "border-sky-700 bg-sky-900/50 hover:bg-sky-800/60" : ""}
              onClick={toggleMode}
            >
              {modeToggleLabel}
            </Button>
          </div>
          </div>

          <div className="grid grid-cols-[3.25rem_1fr] items-center gap-x-3 gap-y-3 border-t border-zinc-800 pt-4">
            <span className="text-[11px] uppercase tracking-wide text-zinc-500">Task</span>
            <div className="flex min-w-0 items-center gap-2">
            {newTaskDraft === null ? (
              <>
                <Select
                  aria-label="Current task"
                  wrapperClassName="min-w-0 flex-1 sm:w-72 sm:flex-none"
                  value={state.activeTaskId ?? ""}
                  onChange={(e) => void selectActiveTask(e.target.value || null)}
                  leading={
                    <span
                      className="h-2 w-2 rounded-full"
                      style={{ backgroundColor: taskColor(activeTask?.id) }}
                    />
                  }
                >
                  <option value="">No task</option>
                  {state.tasks
                    .filter((task) => !task.completedAt || task.id === state.activeTaskId)
                    .map((task) => (
                      <option key={task.id} value={task.id}>
                        {task.name}
                      </option>
                    ))}
                </Select>
                <button
                  type="button"
                  onClick={() => setNewTaskDraft("")}
                  className="shrink-0 rounded-full border border-dashed border-zinc-700 px-2 py-0.5 text-[11px] leading-4 text-zinc-500 transition hover:border-zinc-500 hover:text-zinc-300"
                >
                  + new task
                </button>
              </>
            ) : (
              <form
                className="flex w-full min-w-0 items-center gap-1.5 sm:w-auto"
                onSubmit={(e) => {
                  e.preventDefault();
                  void createFocusTask();
                }}
              >
                <input
                  autoFocus
                  aria-label="New task name"
                  placeholder="New task"
                  maxLength={MAX_TASK_NAME_LENGTH}
                  value={newTaskDraft}
                  onChange={(e) => setNewTaskDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.preventDefault();
                      setNewTaskDraft(null);
                    }
                  }}
                  className="h-7 min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-2.5 text-xs text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-zinc-500 sm:w-60 sm:flex-none"
                />
                <SmallButton type="submit" tone="primary" disabled={!newTaskDraft.trim()}>
                  Add
                </SmallButton>
                <SmallButton onClick={() => setNewTaskDraft(null)}>Cancel</SmallButton>
              </form>
            )}
            </div>
            <span className="text-[11px] uppercase tracking-wide text-zinc-500">Tags</span>
            <div className="flex min-h-7 flex-wrap items-center gap-1.5">
            {focusTags.map((tag) => (
              <TagChip key={tag.id} tag={tag} onRemove={() => toggleActiveTag(tag.id, false)} />
            ))}
            <TagPicker
              tags={state.tags}
              selectedIds={focusTags.map((tag) => tag.id)}
              onSetTag={toggleActiveTag}
              onCreate={createActiveTag}
              label={focusTags.length > 0 ? "tag" : "add tag"}
            />
          </div>
          </div>

          <div>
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
              placeholder="Add a note"
              className={`w-full resize-y rounded-md border bg-zinc-950/60 px-3 py-2 text-sm leading-relaxed text-zinc-200 outline-none placeholder:text-zinc-600 ${
                isRestMode ? "border-sky-900/70 focus:border-sky-700" : "border-zinc-800 focus:border-zinc-600"
              }`}
            />
            <p className="mt-1 text-[11px] text-zinc-600">
              {isRestMode
                ? "Saved with your next focus session."
                : "Saved with this session when it completes."}
            </p>
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-zinc-800 pt-4 sm:grid-cols-3">
            <div className="rounded-md border border-zinc-800 bg-zinc-950/60 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-zinc-500">Sessions today</p>
              <p className="mt-1 font-mono text-xl text-zinc-100">
                {completedToday}
                <span className="text-sm text-zinc-500"> / {state.targetPerDay}</span>
              </p>
              <div className="mt-2">
                <Progress value={progressRatio * 100} />
              </div>
            </div>
            <div className="rounded-md border border-zinc-800 bg-zinc-950/60 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-zinc-500">Focus today</p>
              <p className="mt-1 font-mono text-xl text-zinc-100">{formatMinutesForDisplay(focusedTodayMinutes)}</p>
              <p className="mt-1 text-xs text-zinc-500">
                {plannedFocusToday > 0 ? `${focusedTodayPct}% of ${formatMinutesForDisplay(plannedFocusToday)} planned` : "No focus time planned"}
              </p>
            </div>
            <div className="rounded-md border border-zinc-800 bg-zinc-950/60 px-3 py-2">
              <p className="text-[11px] uppercase tracking-wide text-zinc-500">Streak</p>
              <p className="mt-1 font-mono text-xl text-zinc-100">
                {streak}
                <span className="text-sm text-zinc-500"> day{streak === 1 ? "" : "s"}</span>
              </p>
              <p className="mt-1 text-xs text-zinc-500">Days meeting the daily target</p>
            </div>
          </div>
        </Card>
        </section>

        <section role="tabpanel" aria-label="Tasks" hidden={tab !== "tasks"} className={tab === "tasks" ? "flex flex-col gap-6" : "hidden"}>
        <Card className="space-y-3">
          <TaskList
            tasks={state.tasks}
            tags={state.tags}
            tagById={tagById}
            activeTaskId={state.activeTaskId}
            spent={spentByTask}
            scheduled={scheduledByTask}
            onAdd={(name: string, details: TaskDetails) => taskAction(() => addTask(name, details))}
            onUpdate={(taskId, patch) => taskAction(() => updateTask(taskId, patch))}
            onSetDone={(taskId, done) => void taskAction(() => setTaskDone(taskId, done))}
            onSetActive={(taskId) => void selectActiveTask(taskId)}
            onSchedule={scheduleTask}
            onDelete={(task) => void deleteTaskItem(task)}
            onConvert={convertTask}
            onCreateTag={createTagForSession}
          />
          {taskError ? <p className="text-sm text-rose-400">{taskError}</p> : null}
        </Card>

        </section>

        <section role="tabpanel" aria-label="Calendar" hidden={tab !== "calendar"} className={tab === "calendar" ? "flex flex-col gap-6" : "hidden"}>
        <Card>
          <CalendarView
            sessions={state.sessions}
            taskById={taskById}
            colorFor={(session) => taskColor(session.taskId)}
            blockTypes={state.blockTypes}
            plannedBlocks={state.plannedBlocks}
            startHour={state.calendarStartHour}
            endHour={state.calendarEndHour}
            defaultView={state.calendarDefaultView}
            actions={plannerActions}
            onOpenDraft={setBlockDraft}
            jumpTo={calendarJump}
            cycle={timerCycle}
          />
        </Card>

        </section>

        <section role="tabpanel" aria-label="History" hidden={tab !== "history"} className={tab === "history" ? "flex flex-col gap-6" : "hidden"}>
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold tracking-wide text-zinc-300">Focus Summary</h2>
            <div className="flex items-center gap-2">
              <Segmented<SummaryGroup>
                label="Group summary by"
                value={summaryGroup}
                onChange={setSummaryGroup}
                options={[
                  { value: "task", label: "By task" },
                  { value: "tag", label: "By tag" }
                ]}
              />
              <Select aria-label="Summary range" value={summaryRange} onChange={(e) => setSummaryRange(e.target.value as SummaryRange)}>
                <option value="day">Today</option>
                <option value="week">This Week</option>
                <option value="month">This Month</option>
                <option value="all">All Time</option>
              </Select>
            </div>
          </div>
          {summaryGroup === "tag" && summaryRows.length > 0 ? (
            <p className="-mt-2 text-[11px] text-zinc-600">Sessions with multiple tags count toward each tag.</p>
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
                                  <SmallButton className="ml-auto" onClick={() => setEditingNoteKey(editKey)}>
                                    Edit
                                  </SmallButton>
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
          <RecentSessions
            sessions={recentSessions}
            tasks={state.tasks}
            taskById={taskById}
            tags={state.tags}
            tagById={tagById}
            onSave={saveSessionEdits}
            onDelete={(session) => void removeSession(session)}
            onDeleteMany={removeSelectedSessions}
            onCreateTag={createTagForSession}
          />
        </Card>

        </section>

        <section role="tabpanel" aria-label="Settings" hidden={tab !== "settings"} className={tab === "settings" ? "flex flex-col gap-6" : "hidden"}>
        <Card className="space-y-4">
          <h2 className="text-sm font-semibold tracking-wide text-zinc-300">Timer</h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_1fr_auto] md:items-end">
            <div>
              <label className="mb-1 block text-sm text-zinc-400">Focus minutes</label>
              <Input type="number" min={MIN_DURATION_MINUTES} max={MAX_DURATION_MINUTES} step="any" value={focusInput} onChange={(e) => setFocusInput(e.target.value)} />
            </div>
            <div>
              <label className="mb-1 block text-sm text-zinc-400">Rest minutes</label>
              <Input type="number" min={MIN_DURATION_MINUTES} max={MAX_DURATION_MINUTES} step="any" value={restInput} onChange={(e) => setRestInput(e.target.value)} />
            </div>
            <Button onClick={saveDurations}>Save Durations</Button>
          </div>

          <div className="flex items-end gap-3">
            <div className="flex-1">
              <label className="mb-1 block text-sm text-zinc-400">Target pomodoros per day</label>
              <Input type="number" min={1} max={100} value={targetInput} onChange={(e) => setTargetInput(e.target.value)} />
            </div>
            <Button onClick={() => void saveTarget()}>Save Target</Button>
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
        </section>
      </div>
      {blockDraft ? (
        <BlockEditor
          key={`${blockDraft.id ?? "new"}-${blockDraft.date}-${blockDraft.startMinute}-${blockDraft.taskId ?? ""}`}
          draft={blockDraft}
          types={state.blockTypes}
          tasks={state.tasks}
          onSave={saveBlockAndShow}
          onDelete={(blockId) => attempt(() => deleteBlock(blockId))}
          onSkip={(blockId, day) => attempt(() => skipBlockOccurrence(blockId, day))}
          onClose={() => setBlockDraft(null)}
        />
      ) : null}
    </main>
  );
}
