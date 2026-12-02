import { useEffect, useMemo, useState } from "react";
import { IconButton, Segmented, Select, SmallButton } from "./ui";
import { TagChip, TagPicker } from "./tags";
import { MAX_TASK_NAME_LENGTH, type TaskDetails } from "../lib/storage";
import { formatMinutesForDisplay } from "../lib/time";
import { DEFAULT_DUE_TIME, dayKeyToMs, formatMinuteOfDay, isTaskOverdue, startOfDay, taskDueMs, timeInputToMinute } from "../lib/plan";
import type { PomodoroTag, PomodoroTask } from "../types";

type StatusFilter = "open" | "done" | "all";
const ALL_TAGS = "__all__";
const NO_TAG = "__none__";

const field =
  "h-8 rounded-md border border-zinc-800 bg-zinc-950 px-2.5 text-sm text-zinc-200 outline-none [color-scheme:dark] placeholder:text-zinc-600 focus:border-zinc-600";

function dueLabel(task: PomodoroTask, now: number): { text: string; tone: string } {
  const done = !!task.completedAt;
  const due = dayKeyToMs(task.dueDate!);
  const days = Math.round((due - startOfDay(now)) / 86_400_000);
  const date = new Date(due);
  const day =
    days === 0
      ? "today"
      : days === 1
        ? "tomorrow"
        : days === -1
          ? "yesterday"
          : days > 1 && days < 7
            ? date.toLocaleDateString([], { weekday: "short" })
            : date.toLocaleDateString([], { month: "short", day: "numeric" });
  const minute = task.dueTime ? timeInputToMinute(task.dueTime) : null;
  const text = `Due ${day}${minute === null ? "" : `, ${formatMinuteOfDay(minute)}`}`;
  const tone = done
    ? "text-zinc-600"
    : isTaskOverdue(task, now)
      ? "text-rose-400"
      : days === 0
        ? "text-amber-400"
        : days <= 2
          ? "text-amber-300/80"
          : "text-zinc-500";
  return { text, tone };
}

/** Date + time pair. Picking a date with no time fills in 11:59 PM; clearing the date clears both. */
function DueInputs({
  date,
  time,
  onChange,
  className = ""
}: {
  date: string;
  time: string;
  onChange: (date: string, time: string) => void;
  className?: string;
}) {
  return (
    <div className={`flex min-w-0 items-center gap-1.5 ${className}`}>
      <input
        type="date"
        aria-label="Due date"
        className={`${field} min-w-0 flex-1 sm:w-[9.5rem] sm:flex-none`}
        value={date}
        onChange={(e) => onChange(e.target.value, e.target.value ? time || DEFAULT_DUE_TIME : "")}
      />
      <input
        type="time"
        aria-label="Due time"
        className={`${field} w-[7.5rem] shrink-0 disabled:opacity-40`}
        value={time}
        disabled={!date}
        onChange={(e) => onChange(date, e.target.value)}
      />
      {date ? (
        <IconButton aria-label="Clear due date" title="Clear due date" className="h-8 w-8 shrink-0" onClick={() => onChange("", "")}>
          <span aria-hidden className="text-base leading-none">×</span>
        </IconButton>
      ) : null}
    </div>
  );
}

function hoursToMinutes(value: string): number | null {
  if (value.trim() === "") {
    return null;
  }
  const hours = Number(value);
  return Number.isFinite(hours) && hours > 0 ? Math.round(hours * 60) : null;
}

function TaskEditor({
  task,
  tags,
  tagById,
  onCreateTag,
  onSave,
  onCancel,
  onDelete,
  onConvert
}: {
  task: PomodoroTask;
  tags: PomodoroTag[];
  tagById: Map<string, PomodoroTag>;
  onCreateTag: (name: string) => Promise<PomodoroTag | null>;
  onSave: (patch: TaskDetails & { name: string }) => void;
  onCancel: () => void;
  onDelete: () => void;
  onConvert: () => void;
}) {
  const [name, setName] = useState(task.name);
  const [tagIds, setTagIds] = useState<string[]>(task.tagIds ?? []);
  const [dueDate, setDueDate] = useState(task.dueDate ?? "");
  const [dueTime, setDueTime] = useState(task.dueTime ?? "");
  const [estimate, setEstimate] = useState(task.estimateMinutes ? String(Math.round((task.estimateMinutes / 60) * 100) / 100) : "");
  const setTag = (id: string, on: boolean) => setTagIds((prev) => (on ? [...prev.filter((x) => x !== id), id] : prev.filter((x) => x !== id)));
  const selected = tagIds.map((id) => tagById.get(id)).filter((tag): tag is PomodoroTag => !!tag);
  const save = () =>
    onSave({ name, tagIds, dueDate: dueDate || null, dueTime: dueDate ? dueTime || null : null, estimateMinutes: hoursToMinutes(estimate) });
  const label = "pt-1.5 text-[11px] uppercase tracking-wide text-zinc-500";

  return (
    <div className="mt-3 grid grid-cols-[3.75rem_1fr] items-start gap-x-3 gap-y-3 rounded-md border border-zinc-800 bg-zinc-900/60 p-3">
      <span className={label}>Name</span>
      <input
        autoFocus
        className={`${field} w-full`}
        value={name}
        maxLength={MAX_TASK_NAME_LENGTH}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            save();
          } else if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
      />

      <span className={label}>Tags</span>
      <div className="flex min-h-7 flex-wrap items-center gap-1.5">
        {selected.map((tag) => (
          <TagChip key={tag.id} tag={tag} onRemove={() => setTag(tag.id, false)} />
        ))}
        <TagPicker
          tags={tags}
          selectedIds={tagIds}
          onSetTag={setTag}
          onCreate={(tagName) =>
            void onCreateTag(tagName).then((tag) => {
              if (tag) {
                setTag(tag.id, true);
              }
            })
          }
          label={selected.length > 0 ? "tag" : "add tag"}
        />
      </div>

      <span className={label}>Due</span>
      <DueInputs
        date={dueDate}
        time={dueTime}
        onChange={(date, time) => {
          setDueDate(date);
          setDueTime(time);
        }}
      />

      <span className={label}>Estimate</span>
      <div className="flex flex-wrap items-center gap-1.5">
        <input
          type="number"
          min={0.25}
          step={0.25}
          placeholder="0"
          className={`${field} w-20`}
          value={estimate}
          onChange={(e) => setEstimate(e.target.value)}
        />
        <span className="text-xs text-zinc-500">hours</span>
        {[0.5, 1, 2, 4].map((h) => (
          <SmallButton key={h} className="min-w-0" active={hoursToMinutes(estimate) === h * 60} onClick={() => setEstimate(String(h))}>
            {h < 1 ? `${h * 60}m` : `${h}h`}
          </SmallButton>
        ))}
      </div>

      <div className="col-span-2 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-3">
        <div className="flex gap-1.5">
          <SmallButton tone="danger" onClick={onDelete}>
            Delete
          </SmallButton>
          <SmallButton onClick={onConvert} title="For tasks that are really a class/project: becomes a tag on all of its sessions">
            Turn into tag
          </SmallButton>
        </div>
        <div className="ml-auto flex gap-1.5">
          <SmallButton onClick={onCancel}>Cancel</SmallButton>
          <SmallButton tone="primary" onClick={save}>
            Save
          </SmallButton>
        </div>
      </div>
    </div>
  );
}

export function TaskList({
  tasks,
  tags,
  tagById,
  activeTaskId,
  spent,
  scheduled,
  onAdd,
  onUpdate,
  onSetDone,
  onSetActive,
  onSchedule,
  onDelete,
  onConvert,
  onCreateTag
}: {
  tasks: PomodoroTask[];
  tags: PomodoroTag[];
  tagById: Map<string, PomodoroTag>;
  activeTaskId: string | null;
  spent: Map<string, number>;
  scheduled: Map<string, number>;
  onAdd: (name: string, details: TaskDetails) => Promise<boolean>;
  onUpdate: (taskId: string, patch: TaskDetails & { name: string }) => Promise<boolean>;
  onSetDone: (taskId: string, done: boolean) => void;
  onSetActive: (taskId: string | null) => void;
  onSchedule: (task: PomodoroTask) => void;
  onDelete: (task: PomodoroTask) => void;
  onConvert: (task: PomodoroTask) => void;
  onCreateTag: (name: string) => Promise<PomodoroTag | null>;
}) {
  const [status, setStatus] = useState<StatusFilter>("open");
  const [tagFilter, setTagFilter] = useState(ALL_TAGS);
  const [name, setName] = useState("");
  const [due, setDue] = useState("");
  const [dueTime, setDueTime] = useState("");
  const [newTagIds, setNewTagIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);

  const filterTag = tagFilter !== ALL_TAGS && tagFilter !== NO_TAG ? tagById.get(tagFilter) : undefined;
  const effectiveFilter = tagFilter === ALL_TAGS || tagFilter === NO_TAG || filterTag ? tagFilter : ALL_TAGS;
  const now = Date.now();

  // Filtering by a tag pre-selects it for new tasks, so they show up in the list being looked at.
  useEffect(() => {
    if (filterTag) {
      setNewTagIds((prev) => (prev.includes(filterTag.id) ? prev : [...prev, filterTag.id]));
    }
  }, [filterTag]);

  const setNewTag = (id: string, on: boolean) =>
    setNewTagIds((prev) => (on ? [...prev.filter((x) => x !== id), id] : prev.filter((x) => x !== id)));
  const newTags = newTagIds.map((id) => tagById.get(id)).filter((tag): tag is PomodoroTag => !!tag);

  const visible = useMemo(() => {
    const list = tasks.filter((task) => {
      if (status === "open" && task.completedAt) return false;
      if (status === "done" && !task.completedAt) return false;
      if (effectiveFilter === NO_TAG) return !task.tagIds?.length;
      if (effectiveFilter !== ALL_TAGS) return task.tagIds?.includes(effectiveFilter) ?? false;
      return true;
    });
    // Open first, by due date (undated last); done ones most recently finished first.
    return list.sort((a, b) => {
      if (!!a.completedAt !== !!b.completedAt) return a.completedAt ? 1 : -1;
      if (a.completedAt && b.completedAt) return b.completedAt.localeCompare(a.completedAt);
      const aDue = taskDueMs(a);
      const bDue = taskDueMs(b);
      if (aDue !== bDue) return aDue === null ? 1 : bDue === null ? -1 : aDue - bDue;
      return a.createdAt.localeCompare(b.createdAt);
    });
  }, [tasks, status, effectiveFilter]);

  const openCount = tasks.filter((task) => !task.completedAt).length;
  const overdue = tasks.filter((task) => isTaskOverdue(task, now)).length;

  async function add() {
    if (!name.trim()) {
      return;
    }
    const ok = await onAdd(name, { dueDate: due || null, dueTime: due ? dueTime || null : null, tagIds: newTagIds });
    if (ok) {
      setName("");
      setDue("");
      setDueTime("");
      setNewTagIds(filterTag ? [filterTag.id] : []);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold tracking-wide text-zinc-300">Tasks</h2>
          <p className="text-xs text-zinc-500">
            {openCount} open{overdue > 0 ? <span className="text-rose-400"> · {overdue} overdue</span> : null}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Select aria-label="Filter by tag" value={effectiveFilter} onChange={(e) => setTagFilter(e.target.value)}>
            <option value={ALL_TAGS}>All tags</option>
            {tags.map((tag) => (
              <option key={tag.id} value={tag.id}>
                #{tag.name}
              </option>
            ))}
            <option value={NO_TAG}>No tag</option>
          </Select>
          <Segmented<StatusFilter>
            label="Show tasks"
            value={status}
            onChange={setStatus}
            options={[
              { value: "open", label: "To do" },
              { value: "done", label: "Done" },
              { value: "all", label: "All" }
            ]}
          />
        </div>
      </div>

      <form
        className="space-y-2 rounded-md border border-zinc-800/70 p-2.5"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <div className="flex gap-2">
          <input
            className={`${field} h-9 min-w-0 flex-1`}
            value={name}
            maxLength={MAX_TASK_NAME_LENGTH}
            onChange={(e) => setName(e.target.value)}
            placeholder="New task"
            aria-label="New task name"
          />
          <SmallButton type="submit" tone="primary" className="h-9" disabled={!name.trim()}>
            Add
          </SmallButton>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="flex w-full min-w-0 flex-col gap-1 sm:w-auto sm:flex-row sm:items-center sm:gap-2">
            <span className="text-[11px] uppercase tracking-wide text-zinc-500">Due</span>
            <DueInputs
              className="w-full sm:w-auto"
              date={due}
              time={dueTime}
              onChange={(date, time) => {
                setDue(date);
                setDueTime(time);
              }}
            />
          </div>
          <div className="flex min-h-7 flex-wrap items-center gap-1.5">
            <span className="mr-0.5 text-[11px] uppercase tracking-wide text-zinc-500">Tags</span>
            {newTags.map((tag) => (
              <TagChip key={tag.id} tag={tag} onRemove={() => setNewTag(tag.id, false)} />
            ))}
            <TagPicker
              tags={tags}
              selectedIds={newTagIds}
              onSetTag={setNewTag}
              onCreate={(tagName) =>
                void onCreateTag(tagName).then((tag) => {
                  if (tag) {
                    setNewTag(tag.id, true);
                  }
                })
              }
              label={newTags.length > 0 ? "tag" : "add tag"}
            />
          </div>
        </div>
      </form>

      {visible.length === 0 ? (
        <p className="text-sm text-zinc-500">
          {tasks.length === 0
            ? "No tasks yet."
            : status === "done"
              ? "No completed tasks."
              : "No open tasks."}
        </p>
      ) : (
        <ul className="space-y-2">
          {visible.map((task) => {
            const done = !!task.completedAt;
            const isActive = activeTaskId === task.id;
            const isEditing = editingId === task.id;
            const taskTags = (task.tagIds ?? []).map((id) => tagById.get(id)).filter((tag): tag is PomodoroTag => !!tag);
            const spentMin = spent.get(task.id) ?? 0;
            const scheduledMin = scheduled.get(task.id) ?? 0;
            const estimate = task.estimateMinutes ?? 0;
            const due = task.dueDate ? dueLabel(task, now) : null;
            const ratio = estimate > 0 ? Math.min(1, spentMin / estimate) : 0;
            return (
              <li
                key={task.id}
                className={`rounded-md border bg-zinc-950/60 px-3 py-2.5 text-sm transition ${
                  isEditing ? "border-zinc-600" : isActive ? "border-emerald-800/80" : "border-zinc-800"
                }`}
              >
                <div className="flex items-start gap-3">
                  <input
                    type="checkbox"
                    aria-label={done ? `Mark "${task.name}" as not done` : `Mark "${task.name}" as done`}
                    className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-emerald-400"
                    checked={done}
                    onChange={(e) => onSetDone(task.id, e.target.checked)}
                  />
                  <div className="min-w-0 flex-1">
                    <p className={`break-words ${done ? "text-zinc-500 line-through" : "text-zinc-200"}`}>{task.name}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                      {taskTags.length > 0 ? (
                        <span className="flex flex-wrap gap-1">
                          {taskTags.map((tag) => (
                            <TagChip key={tag.id} tag={tag} />
                          ))}
                        </span>
                      ) : null}
                      {due ? <span className={due.tone}>{due.text}</span> : null}
                      {estimate > 0 ? (
                        <span className="inline-flex items-center gap-1.5 text-zinc-500" title="Focused / estimated">
                          <span className="font-mono text-zinc-300">{formatMinutesForDisplay(spentMin)}</span>/ {formatMinutesForDisplay(estimate)}
                          <span className="h-1 w-14 overflow-hidden rounded-full bg-zinc-800">
                            <span
                              className={`block h-full rounded-full ${ratio >= 1 ? "bg-emerald-400" : "bg-zinc-400"}`}
                              style={{ width: `${ratio * 100}%` }}
                            />
                          </span>
                        </span>
                      ) : spentMin >= 1 ? (
                        <span className="font-mono text-zinc-500">{formatMinutesForDisplay(spentMin)} focused</span>
                      ) : null}
                      {scheduledMin >= 1 && !done ? (
                        <span className="text-emerald-400/80">{formatMinutesForDisplay(scheduledMin)} scheduled</span>
                      ) : null}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-col gap-1.5 sm:flex-row">
                    {!done ? (
                      <>
                        <SmallButton active={isActive} onClick={() => onSetActive(isActive ? null : task.id)} title={isActive ? "Click to clear" : "Focus sessions will be recorded against this task"}>
                          {isActive ? "Active" : "Set Active"}
                        </SmallButton>
                        <SmallButton onClick={() => onSchedule(task)} title="Reserve focus time for this task on the calendar">
                          Schedule
                        </SmallButton>
                      </>
                    ) : null}
                    <SmallButton active={isEditing} onClick={() => setEditingId(isEditing ? null : task.id)}>
                      Edit
                    </SmallButton>
                  </div>
                </div>
                {isEditing ? (
                  <TaskEditor
                    task={task}
                    tags={tags}
                    tagById={tagById}
                    onCreateTag={onCreateTag}
                    onCancel={() => setEditingId(null)}
                    onDelete={() => onDelete(task)}
                    onConvert={() => onConvert(task)}
                    onSave={(patch) =>
                      void onUpdate(task.id, patch).then((ok) => {
                        if (ok) {
                          setEditingId(null);
                        }
                      })
                    }
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
