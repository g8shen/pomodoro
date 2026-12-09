import { useState } from "react";
import { Input, Modal, Segmented, Select, SmallButton } from "./ui";
import { MAX_BLOCK_TITLE_LENGTH, MAX_TAG_NAME_LENGTH, TAG_COLORS, type BlockInput } from "../lib/storage";
import { DAY_MINUTES, REPEAT_LABELS, formatLength, minuteToTimeInput, parseLength, timeInputToMinute } from "../lib/plan";
import type { BlockType, CalendarViewMode, PlannedBlock, PomodoroTask, Repeat } from "../types";

export type BlockDraft = BlockInput & { occurrenceDay?: string };

/** Blocks end at most at midnight, which the time input shows as 23:59. */
function endToTimeInput(endMinute: number): string {
  return endMinute >= DAY_MINUTES ? "23:59" : minuteToTimeInput(endMinute);
}

function timeInputFromEnd(value: string): number | null {
  const minute = timeInputToMinute(value);
  return minute === DAY_MINUTES - 1 ? DAY_MINUTES : minute;
}

/** Create or edit a planned block. Edits to a repeating block apply to the whole series. */
export function BlockEditor({
  draft,
  types,
  tasks,
  onSave,
  onDelete,
  onSkip,
  onClose
}: {
  draft: BlockDraft;
  types: BlockType[];
  tasks: PomodoroTask[];
  onSave: (block: BlockInput) => Promise<string | null>;
  onDelete: (blockId: string) => Promise<string | null>;
  onSkip: (blockId: string, day: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [typeId, setTypeId] = useState(types.some((t) => t.id === draft.typeId) ? draft.typeId : types[0]?.id ?? "");
  const [title, setTitle] = useState(draft.title);
  const [date, setDate] = useState(draft.date);
  const [start, setStart] = useState(minuteToTimeInput(draft.startMinute));
  const [end, setEnd] = useState(endToTimeInput(draft.endMinute));
  const [length, setLength] = useState(formatLength(draft.endMinute - draft.startMinute));
  const [repeat, setRepeat] = useState<Repeat>(draft.repeat);
  const [taskId, setTaskId] = useState(draft.taskId ?? "");
  const taskOptions = tasks.filter((task) => !task.completedAt || task.id === draft.taskId);
  const [error, setError] = useState<string | null>(null);
  const isNew = !draft.id;
  const isSeries = !isNew && draft.repeat !== "none";
  const label = "mb-1 block text-[11px] uppercase tracking-wide text-zinc-500";
  const field =
    "h-9 w-full rounded-md border border-zinc-800 bg-zinc-950 px-2.5 text-sm text-zinc-200 outline-none [color-scheme:dark] placeholder:text-zinc-600 focus:border-zinc-600";

  async function run(action: () => Promise<string | null>) {
    const message = await action();
    if (message) {
      setError(message);
    } else {
      onClose();
    }
  }

  // From and Length set the end; changing From keeps the length and moves the end with it.
  function changeStart(value: string) {
    setStart(value);
    const startMinute = timeInputToMinute(value);
    const minutes = parseLength(length);
    if (startMinute !== null && minutes !== null) {
      setEnd(endToTimeInput(startMinute + minutes));
    }
  }

  function changeLength(value: string) {
    setLength(value);
    const startMinute = timeInputToMinute(start);
    const minutes = parseLength(value);
    if (startMinute !== null && minutes !== null) {
      setEnd(endToTimeInput(startMinute + minutes));
    }
  }

  // Picking an end time directly works too; the length follows it.
  function changeEnd(value: string) {
    setEnd(value);
    const startMinute = timeInputToMinute(start);
    const endMinute = timeInputFromEnd(value);
    if (startMinute !== null && endMinute !== null && endMinute > startMinute) {
      setLength(formatLength(endMinute - startMinute));
    }
  }

  function save() {
    const startMinute = timeInputToMinute(start);
    const endMinute = timeInputFromEnd(end);
    if (startMinute === null || endMinute === null) {
      setError("Enter a start and end time.");
      return;
    }
    if (parseLength(length) === null) {
      setError("Enter a length like 90, 1:30 or 1h 30m.");
      return;
    }
    void run(() => onSave({ id: draft.id, typeId, title, date, startMinute, endMinute, repeat, ...(taskId ? { taskId } : {}) }));
  }

  return (
    <Modal title={isNew ? "Plan a block" : "Edit block"} onClose={onClose}>
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div>
          <span className={label}>Type</span>
          <div className="flex flex-wrap gap-1.5">
            {types.map((type) => {
              const on = type.id === typeId;
              return (
                <button
                  key={type.id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setTypeId(type.id)}
                  className="inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition"
                  style={
                    on
                      ? { borderColor: type.color, backgroundColor: `${type.color}26`, color: type.color }
                      : { borderColor: "#27272a", color: "#a1a1aa" }
                  }
                >
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: type.color }} />
                  {type.name}
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className={label} htmlFor="block-title">
            Title <span className="normal-case tracking-normal text-zinc-600">(optional)</span>
          </label>
          <input
            id="block-title"
            className={field}
            value={title}
            maxLength={MAX_BLOCK_TITLE_LENGTH}
            placeholder={tasks.find((t) => t.id === taskId)?.name ?? types.find((t) => t.id === typeId)?.name ?? ""}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>

        {taskOptions.length > 0 ? (
          <div>
            <label className={label} htmlFor="block-task">
              Task <span className="normal-case tracking-normal text-zinc-600">(optional)</span>
            </label>
            <Select id="block-task" wrapperClassName="w-full" className="h-9 text-sm" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
              <option value="">No task</option>
              {taskOptions.map((task) => (
                <option key={task.id} value={task.id}>
                  {task.name}
                </option>
              ))}
            </Select>
          </div>
        ) : null}

        <div>
          <label className={label} htmlFor="block-date">
            {repeat === "none" ? "Day" : "Starting"}
          </label>
          <input id="block-date" type="date" className={field} value={date} onChange={(e) => setDate(e.target.value)} required />
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div>
            <label className={label} htmlFor="block-start">
              From
            </label>
            <input id="block-start" type="time" step={300} className={field} value={start} onChange={(e) => changeStart(e.target.value)} required />
          </div>
          <div>
            <label className={label} htmlFor="block-length">
              Length
            </label>
            <input
              id="block-length"
              className={field}
              value={length}
              placeholder="1h 30m"
              title="Minutes (90), h:mm (1:30), or 1h 30m"
              onChange={(e) => changeLength(e.target.value)}
              onBlur={() => {
                // Tidy what was typed, and show the real length if it ran past midnight and got cut.
                const minutes = parseLength(length);
                const startMinute = timeInputToMinute(start);
                if (minutes !== null) {
                  setLength(formatLength(startMinute === null ? minutes : Math.min(minutes, DAY_MINUTES - startMinute)));
                }
              }}
              required
            />
          </div>
          <div>
            <label className={label} htmlFor="block-end">
              To
            </label>
            <input id="block-end" type="time" step={300} className={field} value={end} onChange={(e) => changeEnd(e.target.value)} required />
          </div>
        </div>

        <div>
          <label className={label} htmlFor="block-repeat">
            Repeat
          </label>
          <Select id="block-repeat" wrapperClassName="w-full" className="h-9 text-sm" value={repeat} onChange={(e) => setRepeat(e.target.value as Repeat)}>
            {(Object.keys(REPEAT_LABELS) as Repeat[]).map((option) => (
              <option key={option} value={option}>
                {REPEAT_LABELS[option]}
              </option>
            ))}
          </Select>
          {isSeries ? <p className="mt-1 text-[11px] text-zinc-600">Changes apply to every day in this series.</p> : null}
        </div>

        {error ? <p className="text-sm text-rose-400">{error}</p> : null}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-800 pt-4">
          <div className="flex gap-1.5">
            {draft.id && isSeries && draft.occurrenceDay ? (
              <SmallButton tone="danger" onClick={() => void run(() => onSkip(draft.id!, draft.occurrenceDay!))}>
                Delete this day
              </SmallButton>
            ) : null}
            {draft.id ? (
              <SmallButton tone="danger" onClick={() => void run(() => onDelete(draft.id!))}>
                {isSeries ? "Delete series" : "Delete"}
              </SmallButton>
            ) : null}
          </div>
          <div className="ml-auto flex gap-1.5">
            <SmallButton onClick={onClose}>Cancel</SmallButton>
            <SmallButton tone="primary" type="submit">
              {isNew ? "Add" : "Save"}
            </SmallButton>
          </div>
        </div>
      </form>
    </Modal>
  );
}

/** Customize block types (name, color, whether they count as focus) and the calendar's visible hours. */
export function PlannerSettings({
  types,
  blocks,
  startHour,
  endHour,
  defaultView,
  onDefaultView,
  onCreate,
  onUpdate,
  onDelete,
  onHours
}: {
  types: BlockType[];
  blocks: PlannedBlock[];
  startHour: number;
  endHour: number;
  defaultView: CalendarViewMode;
  onDefaultView: (view: CalendarViewMode) => Promise<string | null>;
  onCreate: (name: string) => Promise<string | null>;
  onUpdate: (typeId: string, patch: { name?: string; color?: string; countsAsFocus?: boolean }) => Promise<string | null>;
  onDelete: (type: BlockType) => Promise<string | null>;
  onHours: (start: number, end: number) => Promise<string | null>;
}) {
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [colorOpenId, setColorOpenId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  async function create() {
    if (!input.trim()) {
      setError("Block type name is required.");
      return;
    }
    const message = await onCreate(input);
    setError(message);
    if (!message) {
      setInput("");
    }
  }

  async function saveRename(type: BlockType) {
    const message = renameValue.trim() === type.name ? null : await onUpdate(type.id, { name: renameValue });
    setError(message);
    if (!message) {
      setRenamingId(null);
    }
  }

  const hourLabel = (h: number) =>
    h === 24 ? "Midnight" : new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: "numeric" });

  return (
    <div className="space-y-4 rounded-md border border-zinc-800 bg-zinc-950/60 p-4">
      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
        <span className="text-[11px] uppercase tracking-wide text-zinc-500">Open in</span>
        <Segmented<CalendarViewMode>
          label="Calendar opens in"
          value={defaultView}
          onChange={(view) => void onDefaultView(view).then(setError)}
          options={[
            { value: "day", label: "Day" },
            { value: "week", label: "Week" }
          ]}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
        <span className="text-[11px] uppercase tracking-wide text-zinc-500">Show hours</span>
        <Select
          aria-label="Calendar start hour"
          value={startHour}
          onChange={(e) => void onHours(Number(e.target.value), endHour).then(setError)}
        >
          {Array.from({ length: 24 }, (_, h) => h)
            .filter((h) => h < endHour)
            .map((h) => (
              <option key={h} value={h}>
                {hourLabel(h)}
              </option>
            ))}
        </Select>
        <span>to</span>
        <Select
          aria-label="Calendar end hour"
          value={endHour}
          onChange={(e) => void onHours(startHour, Number(e.target.value)).then(setError)}
        >
          {Array.from({ length: 24 }, (_, i) => i + 1)
            .filter((h) => h > startHour)
            .map((h) => (
              <option key={h} value={h}>
                {hourLabel(h)}
              </option>
            ))}
        </Select>
      </div>

      <div className="space-y-2">
        <p className="text-[11px] uppercase tracking-wide text-zinc-500">Block types</p>
        {types.map((type) => {
          const count = blocks.filter((b) => b.typeId === type.id).length;
          const colorOpen = colorOpenId === type.id;
          const renaming = renamingId === type.id;
          return (
            <div key={type.id} className="rounded-md border border-zinc-800 px-3 py-2 text-sm">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  title="Change color"
                  aria-label={`Change color of ${type.name}`}
                  aria-expanded={colorOpen}
                  onClick={() => setColorOpenId(colorOpen ? null : type.id)}
                  className={`h-4 w-4 shrink-0 rounded-full ring-zinc-400 ring-offset-2 ring-offset-zinc-950 transition hover:ring-2 ${colorOpen ? "ring-2" : ""}`}
                  style={{ backgroundColor: type.color }}
                />
                {renaming ? (
                  <input
                    autoFocus
                    value={renameValue}
                    maxLength={MAX_TAG_NAME_LENGTH}
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        void saveRename(type);
                      } else if (e.key === "Escape") {
                        e.preventDefault();
                        setRenamingId(null);
                      }
                    }}
                    className="h-7 min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 outline-none focus:border-zinc-500"
                  />
                ) : (
                  <span className="min-w-0 flex-1 truncate text-zinc-200">{type.name}</span>
                )}
                <label className="hidden shrink-0 cursor-pointer items-center gap-1.5 text-xs text-zinc-400 sm:inline-flex" title="Planned time of this type counts as planned focus">
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 accent-emerald-400"
                    checked={type.countsAsFocus}
                    onChange={(e) => void onUpdate(type.id, { countsAsFocus: e.target.checked }).then(setError)}
                  />
                  Counts as focus
                </label>
                <div className="flex shrink-0 gap-1.5">
                  {renaming ? (
                    <>
                      <SmallButton onClick={() => setRenamingId(null)}>Cancel</SmallButton>
                      <SmallButton tone="primary" onClick={() => void saveRename(type)}>
                        Save
                      </SmallButton>
                    </>
                  ) : (
                    <>
                      <SmallButton
                        onClick={() => {
                          setColorOpenId(null);
                          setRenamingId(type.id);
                          setRenameValue(type.name);
                        }}
                      >
                        Rename
                      </SmallButton>
                      <SmallButton
                        tone="danger"
                        disabled={types.length <= 1}
                        title={count > 0 ? `Also deletes ${count} planned block${count === 1 ? "" : "s"}` : undefined}
                        onClick={() => void onDelete(type).then(setError)}
                      >
                        Delete
                      </SmallButton>
                    </>
                  )}
                </div>
              </div>
              <label className="mt-2 inline-flex cursor-pointer items-center gap-1.5 pl-7 text-xs text-zinc-400 sm:hidden">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 accent-emerald-400"
                  checked={type.countsAsFocus}
                  onChange={(e) => void onUpdate(type.id, { countsAsFocus: e.target.checked }).then(setError)}
                />
                Counts as focus
              </label>
              {colorOpen ? (
                <div className="mt-2 flex flex-wrap gap-2 pl-7">
                  {TAG_COLORS.map((color) => (
                    <button
                      key={color}
                      type="button"
                      aria-label={`Use color ${color}`}
                      onClick={() => {
                        setColorOpenId(null);
                        void onUpdate(type.id, { color }).then(setError);
                      }}
                      className={`h-5 w-5 rounded-full ring-zinc-200 ring-offset-2 ring-offset-zinc-950 transition hover:scale-110 ${color === type.color ? "ring-2" : ""}`}
                      style={{ backgroundColor: color }}
                    />
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}
        <div className="flex gap-2 pt-1">
          <Input
            className="h-8 text-sm"
            value={input}
            maxLength={MAX_TAG_NAME_LENGTH}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                void create();
              }
            }}
            placeholder="New block type"
          />
          <SmallButton className="h-8" onClick={() => void create()}>
            Add type
          </SmallButton>
        </div>
      </div>
      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
    </div>
  );
}
