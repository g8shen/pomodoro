import { useEffect, useRef, useState } from "react";
import { Select, SmallButton } from "./ui";
import { TagChip, TagPicker } from "./tags";
import { MAX_NOTE_LENGTH } from "../lib/storage";
import { UNGROUPED_COLOR, colorForTaskId } from "../lib/colors";
import type { PomodoroSession, PomodoroTag, PomodoroTask } from "../types";

export type SessionPatch = { taskId: string | null; tagIds: string[]; note: string };

export function sessionKey(session: PomodoroSession): string {
  return `${session.startedAt}|${session.endedAt}`;
}

function formatRange(startIso: string, endIso: string): { day: string; times: string } {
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

function TaskLabel({ task }: { task: PomodoroTask | null }) {
  const color = task ? colorForTaskId(task.id) : UNGROUPED_COLOR;
  return (
    <span className={`inline-flex min-w-0 items-center gap-1.5 text-xs ${task ? "text-zinc-300" : "text-zinc-500"}`}>
      <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: color }} />
      <span className="truncate">{task ? task.name : "Unassigned"}</span>
    </span>
  );
}

/** Task, tags and note edited together and saved with one button. */
function SessionEditor({
  session,
  tasks,
  tags,
  tagById,
  onCreateTag,
  onSave,
  onCancel
}: {
  session: PomodoroSession;
  tasks: PomodoroTask[];
  tags: PomodoroTag[];
  tagById: Map<string, PomodoroTag>;
  onCreateTag: (name: string) => Promise<PomodoroTag | null>;
  onSave: (patch: SessionPatch) => void;
  onCancel: () => void;
}) {
  const [taskId, setTaskId] = useState<string | null>(session.taskId);
  const [tagIds, setTagIds] = useState<string[]>(session.tagIds ?? []);
  const [note, setNote] = useState(session.note ?? "");
  const noteRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    noteRef.current?.focus();
  }, []);

  const save = () => onSave({ taskId, tagIds, note });
  const setTag = (id: string, on: boolean) => setTagIds((prev) => (on ? [...prev.filter((x) => x !== id), id] : prev.filter((x) => x !== id)));
  const selectedTags = tagIds.map((id) => tagById.get(id)).filter((tag): tag is PomodoroTag => !!tag);
  const label = "pt-1.5 text-[11px] uppercase tracking-wide text-zinc-500";

  return (
    <div className="mt-3 grid grid-cols-[3.25rem_1fr] items-start gap-x-3 gap-y-3 rounded-md border border-zinc-800 bg-zinc-900/60 p-3">
      <span className={label}>Task</span>
      <Select
        aria-label="Session task"
        wrapperClassName="w-full sm:w-64"
        value={taskId ?? ""}
        onChange={(e) => setTaskId(e.target.value || null)}
        leading={
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: taskId ? colorForTaskId(taskId) : UNGROUPED_COLOR }} />
        }
      >
        <option value="">Unassigned</option>
        {tasks.map((task) => (
          <option key={task.id} value={task.id}>
            {task.name}
          </option>
        ))}
      </Select>

      <span className={label}>Tags</span>
      <div className="flex min-h-7 flex-wrap items-center gap-1.5">
        {selectedTags.map((tag) => (
          <TagChip key={tag.id} tag={tag} onRemove={() => setTag(tag.id, false)} />
        ))}
        <TagPicker
          tags={tags}
          selectedIds={tagIds}
          onSetTag={setTag}
          onCreate={(name) =>
            void onCreateTag(name).then((tag) => {
              if (tag) {
                setTag(tag.id, true);
              }
            })
          }
          label={selectedTags.length > 0 ? "tag" : "add tag"}
        />
      </div>

      <span className={label}>Note</span>
      <textarea
        ref={noteRef}
        value={note}
        maxLength={MAX_NOTE_LENGTH}
        rows={3}
        onChange={(e) => setNote(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            save();
          } else if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
        placeholder="Add a note"
        className="w-full resize-y rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 text-sm leading-relaxed text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-zinc-600"
      />

      <div className="col-span-2 flex items-center justify-between gap-2 border-t border-zinc-800 pt-3">
        <span className="hidden font-mono text-[11px] text-zinc-600 sm:inline">⌘/Ctrl+Enter to save · Esc to cancel</span>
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

export function RecentSessions({
  sessions,
  tasks,
  taskById,
  tags,
  tagById,
  onSave,
  onDelete,
  onDeleteMany,
  onCreateTag
}: {
  sessions: PomodoroSession[];
  tasks: PomodoroTask[];
  taskById: Map<string, PomodoroTask>;
  tags: PomodoroTag[];
  tagById: Map<string, PomodoroTag>;
  onSave: (session: PomodoroSession, patch: SessionPatch) => Promise<boolean>;
  onDelete: (session: PomodoroSession) => void;
  onDeleteMany: (sessions: PomodoroSession[]) => Promise<boolean>;
  onCreateTag: (name: string) => Promise<PomodoroTag | null>;
}) {
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());

  const selectedSessions = sessions.filter((session) => selected.has(sessionKey(session)));
  const allSelected = sessions.length > 0 && selectedSessions.length === sessions.length;

  function toggle(session: PomodoroSession) {
    const key = sessionKey(session);
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold tracking-wide text-zinc-300">Previous Focus Sessions</h2>
        <span className="text-xs text-zinc-500">latest {sessions.length}</span>
      </div>

      {sessions.length === 0 ? (
        <p className="text-sm text-zinc-500">No sessions yet.</p>
      ) : (
        <>
          <div className="flex h-9 items-center justify-between rounded-md border border-zinc-800/70 px-3 text-xs text-zinc-400">
            <label className="inline-flex cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                className="h-4 w-4 accent-rose-500"
                checked={allSelected}
                onChange={() => setSelected(allSelected ? new Set() : new Set(sessions.map(sessionKey)))}
              />
              {selectedSessions.length > 0 ? `${selectedSessions.length} selected` : "Select all"}
            </label>
            <SmallButton
              tone="danger"
              disabled={selectedSessions.length === 0}
              onClick={() =>
                void onDeleteMany(selectedSessions).then((ok) => {
                  if (ok) {
                    setSelected(new Set());
                  }
                })
              }
            >
              Delete selected
            </SmallButton>
          </div>

          <ul className="space-y-2">
            {sessions.map((session) => {
              const key = sessionKey(session);
              const task = session.taskId ? taskById.get(session.taskId) ?? null : null;
              const sessionTags = (session.tagIds ?? []).map((id) => tagById.get(id)).filter((tag): tag is PomodoroTag => !!tag);
              const isEditing = editingKey === key;
              const range = formatRange(session.startedAt, session.endedAt);
              const duration = `${session.focusedSeconds > 0 && session.focusedSeconds < 30 ? "<1" : Math.max(0, Math.round(session.focusedSeconds / 60))}m${
                session.stoppedEarly ? " · stopped early" : ""
              }`;
              return (
                <li
                  key={key}
                  className={`rounded-md border bg-zinc-950/60 px-3 py-2.5 text-sm transition ${
                    isEditing ? "border-zinc-600" : "border-zinc-800"
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      aria-label="Select session"
                      className="h-4 w-4 shrink-0 cursor-pointer accent-rose-500"
                      checked={selected.has(key)}
                      onChange={() => toggle(session)}
                    />
                    {/* Stacked on phones (date · duration over times), one line from sm up. */}
                    <div className="flex min-w-0 flex-1 flex-col sm:flex-row sm:items-baseline sm:gap-x-2">
                      <span className="text-xs text-zinc-500">
                        {range.day}
                        <span className="font-mono tabular-nums sm:hidden"> · {duration}</span>
                      </span>
                      <span className="tabular-nums text-zinc-200">{range.times}</span>
                      <span className="ml-auto hidden shrink-0 pl-2 font-mono text-xs tabular-nums text-zinc-400 sm:inline">{duration}</span>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <SmallButton active={isEditing} onClick={() => setEditingKey(isEditing ? null : key)}>
                        Edit
                      </SmallButton>
                      <SmallButton tone="danger" onClick={() => onDelete(session)}>
                        Delete
                      </SmallButton>
                    </div>
                  </div>

                  {isEditing ? (
                    <SessionEditor
                      session={session}
                      tasks={tasks}
                      tags={tags}
                      tagById={tagById}
                      onCreateTag={onCreateTag}
                      onCancel={() => setEditingKey(null)}
                      onSave={(patch) =>
                        void onSave(session, patch).then((ok) => {
                          if (ok) {
                            setEditingKey(null);
                          }
                        })
                      }
                    />
                  ) : (
                    <div className="ml-7 mt-1.5 space-y-1.5">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                        <TaskLabel task={task} />
                        {sessionTags.length > 0 ? (
                          <span className="flex flex-wrap items-center gap-1">
                            {sessionTags.map((tag) => (
                              <TagChip key={tag.id} tag={tag} />
                            ))}
                          </span>
                        ) : null}
                      </div>
                      {session.note ? (
                        <p
                          className="line-clamp-2 whitespace-pre-wrap break-words border-l-2 pl-3 text-[13px] leading-relaxed text-zinc-400"
                          style={{ borderColor: `${task ? colorForTaskId(task.id) : UNGROUPED_COLOR}80` }}
                        >
                          {session.note}
                        </p>
                      ) : null}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
