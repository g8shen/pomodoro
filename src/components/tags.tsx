import { useEffect, useMemo, useRef, useState } from "react";
import { Button, Input } from "./ui";
import { MAX_TAG_NAME_LENGTH, TAG_COLORS } from "../lib/storage";
import type { PomodoroTag } from "../types";

export function TagChip({ tag, onRemove }: { tag: PomodoroTag; onRemove?: () => void }) {
  return (
    <span
      className="inline-flex max-w-full items-center gap-0.5 rounded-full border px-2 py-0.5 text-[11px] font-medium leading-4"
      style={{ borderColor: `${tag.color}66`, backgroundColor: `${tag.color}1a`, color: tag.color }}
    >
      <span className="opacity-50">#</span>
      <span className="truncate">{tag.name}</span>
      {onRemove ? (
        <button
          type="button"
          aria-label={`Remove tag ${tag.name}`}
          title="Remove tag"
          onClick={onRemove}
          className="-mr-1 ml-0.5 rounded-full px-1 opacity-50 transition hover:opacity-100"
        >
          ×
        </button>
      ) : null}
    </span>
  );
}

/**
 * Combobox-style popover: type to filter, Enter toggles the highlighted tag or creates a new one,
 * Backspace on an empty query removes the most recently applied tag.
 */
export function TagPicker({
  tags,
  selectedIds,
  onSetTag,
  onCreate,
  label = "tag"
}: {
  tags: PomodoroTag[];
  selectedIds: string[];
  onSetTag: (tagId: string, on: boolean) => void;
  onCreate: (name: string) => void;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const trimmed = query.trim();
  const filtered = useMemo(() => {
    const q = trimmed.toLowerCase();
    return q ? tags.filter((tag) => tag.name.toLowerCase().includes(q)) : tags;
  }, [tags, trimmed]);
  const canCreate = trimmed.length > 0 && !tags.some((tag) => tag.name.toLowerCase() === trimmed.toLowerCase());
  const optionCount = filtered.length + (canCreate ? 1 : 0);
  const active = Math.min(highlight, Math.max(0, optionCount - 1));

  function close() {
    setOpen(false);
    setQuery("");
    setHighlight(0);
  }

  useEffect(() => {
    if (!open) {
      return;
    }
    inputRef.current?.focus();
    const onPointerDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) {
        close();
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  function choose(index: number) {
    if (index < filtered.length) {
      const tag = filtered[index];
      onSetTag(tag.id, !selectedIds.includes(tag.id));
    } else if (canCreate) {
      onCreate(trimmed);
    } else {
      return;
    }
    setQuery("");
    setHighlight(0);
    inputRef.current?.focus();
  }

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className={`inline-flex items-center gap-1 rounded-full border border-dashed px-2 py-0.5 text-[11px] leading-4 transition ${
          open ? "border-zinc-400 text-zinc-200" : "border-zinc-700 text-zinc-500 hover:border-zinc-500 hover:text-zinc-300"
        }`}
      >
        + {label}
      </button>
      {open ? (
        <div className="absolute left-0 z-30 mt-1.5 w-60 rounded-lg border border-zinc-700 bg-zinc-900 p-1.5 text-left shadow-xl shadow-black/60">
          <input
            ref={inputRef}
            value={query}
            maxLength={MAX_TAG_NAME_LENGTH}
            onChange={(e) => {
              setQuery(e.target.value);
              setHighlight(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown" && optionCount > 0) {
                e.preventDefault();
                setHighlight((active + 1) % optionCount);
              } else if (e.key === "ArrowUp" && optionCount > 0) {
                e.preventDefault();
                setHighlight((active - 1 + optionCount) % optionCount);
              } else if (e.key === "Enter") {
                e.preventDefault();
                choose(active);
              } else if (e.key === "Escape") {
                e.preventDefault();
                close();
              } else if (e.key === "Backspace" && query === "" && selectedIds.length > 0) {
                onSetTag(selectedIds[selectedIds.length - 1], false);
              }
            }}
            placeholder={tags.length > 0 ? "Find or create a tag…" : "Name your first tag…"}
            role="combobox"
            aria-expanded
            aria-autocomplete="list"
            className="w-full rounded-md border border-zinc-800 bg-zinc-950 px-2 py-1.5 text-xs text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-zinc-600"
          />
          <ul role="listbox" aria-multiselectable className="mt-1 max-h-56 overflow-y-auto">
            {filtered.map((tag, index) => {
              const selected = selectedIds.includes(tag.id);
              return (
                <li
                  key={tag.id}
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setHighlight(index)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(index)}
                  className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs ${
                    active === index ? "bg-zinc-800" : ""
                  }`}
                >
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: tag.color }} />
                  <span className={`flex-1 truncate ${selected ? "text-zinc-100" : "text-zinc-300"}`}>{tag.name}</span>
                  <span className={`text-emerald-400 ${selected ? "" : "invisible"}`}>✓</span>
                </li>
              );
            })}
            {canCreate ? (
              <li
                role="option"
                aria-selected={false}
                onMouseEnter={() => setHighlight(filtered.length)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => choose(filtered.length)}
                className={`flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-xs text-zinc-400 ${
                  active === filtered.length ? "bg-zinc-800" : ""
                }`}
              >
                <span className="w-2.5 text-center text-zinc-500">+</span>
                <span className="truncate">
                  Create <span className="text-zinc-100">&ldquo;{trimmed}&rdquo;</span>
                </span>
              </li>
            ) : null}
            {optionCount === 0 ? (
              <li className="px-2 py-1.5 text-xs text-zinc-600">
                {tags.length === 0 ? "Type a name, e.g. study or assignment" : "No matching tags"}
              </li>
            ) : null}
          </ul>
          <p className="mt-1 border-t border-zinc-800 px-2 pt-1.5 font-mono text-[10px] text-zinc-600">
            ↑↓ move · Enter toggle · Esc close
          </p>
        </div>
      ) : null}
    </div>
  );
}

export function TagManager({
  tags,
  usage,
  onCreate,
  onUpdate,
  onDelete
}: {
  tags: PomodoroTag[];
  usage: Map<string, number>;
  onCreate: (name: string) => Promise<string | null>;
  onUpdate: (tagId: string, patch: { name?: string; color?: string }) => Promise<string | null>;
  onDelete: (tag: PomodoroTag) => void;
}) {
  const [input, setInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [colorOpenId, setColorOpenId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  async function create() {
    if (!input.trim()) {
      setError("Tag name is required.");
      return;
    }
    const err = await onCreate(input);
    setError(err);
    if (!err) {
      setInput("");
    }
  }

  function startRename(tag: PomodoroTag) {
    setError(null);
    setColorOpenId(null);
    setRenamingId(tag.id);
    setRenameValue(tag.name);
  }

  async function saveRename(tag: PomodoroTag) {
    if (renameValue.trim() === tag.name) {
      setRenamingId(null);
      return;
    }
    const err = await onUpdate(tag.id, { name: renameValue });
    setError(err);
    if (!err) {
      setRenamingId(null);
    }
  }

  async function recolor(tag: PomodoroTag, color: string) {
    const err = await onUpdate(tag.id, { color });
    setError(err);
    setColorOpenId(null);
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 md:grid-cols-[1fr_auto]">
        <Input
          className="h-10"
          value={input}
          maxLength={MAX_TAG_NAME_LENGTH}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              void create();
            }
          }}
          placeholder="New tag, e.g. assignment, study, reading"
        />
        <Button className="h-10 px-4 text-sm" onClick={() => void create()}>
          Add Tag
        </Button>
      </div>
      {error ? <p className="text-sm text-rose-400">{error}</p> : null}
      {tags.length === 0 ? (
        <p className="text-sm text-zinc-500">No tags yet. Tags label what kind of work a session was, across tasks.</p>
      ) : (
        <div className="space-y-2">
          {tags.map((tag) => {
            const count = usage.get(tag.id) ?? 0;
            const colorOpen = colorOpenId === tag.id;
            const renaming = renamingId === tag.id;
            return (
              <div key={tag.id} className="rounded-md border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-sm">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex min-w-0 flex-1 items-center gap-2">
                    <button
                      type="button"
                      title="Change color"
                      aria-label={`Change color of ${tag.name}`}
                      aria-expanded={colorOpen}
                      onClick={() => setColorOpenId(colorOpen ? null : tag.id)}
                      className={`h-4 w-4 shrink-0 rounded-full ring-zinc-400 ring-offset-2 ring-offset-zinc-950 transition hover:ring-2 ${
                        colorOpen ? "ring-2" : ""
                      }`}
                      style={{ backgroundColor: tag.color }}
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
                            void saveRename(tag);
                          } else if (e.key === "Escape") {
                            e.preventDefault();
                            setRenamingId(null);
                          }
                        }}
                        className="h-7 min-w-0 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-2 text-sm text-zinc-100 outline-none focus:border-zinc-500"
                      />
                    ) : (
                      <TagChip tag={tag} />
                    )}
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="hidden font-mono text-[11px] text-zinc-600 sm:inline">
                      {count} session{count === 1 ? "" : "s"}
                    </span>
                    {renaming ? (
                      <>
                        <Button className="h-8 px-2 py-1 text-xs" onClick={() => setRenamingId(null)}>
                          Cancel
                        </Button>
                        <Button
                          className="h-8 border-emerald-800 bg-emerald-950/50 px-2 py-1 text-xs text-emerald-300 hover:bg-emerald-900/60"
                          onClick={() => void saveRename(tag)}
                        >
                          Save
                        </Button>
                      </>
                    ) : (
                      <>
                        <Button className="h-8 px-2 py-1 text-xs" onClick={() => startRename(tag)}>
                          Rename
                        </Button>
                        <Button
                          className="h-8 border-rose-800 bg-rose-950/50 px-2 py-1 text-xs text-rose-300 hover:bg-rose-900/60"
                          onClick={() => onDelete(tag)}
                        >
                          Delete
                        </Button>
                      </>
                    )}
                  </div>
                </div>
                {colorOpen ? (
                  <div className="mt-2 flex flex-wrap gap-2 pl-6">
                    {TAG_COLORS.map((color) => (
                      <button
                        key={color}
                        type="button"
                        aria-label={`Use color ${color}`}
                        onClick={() => void recolor(tag, color)}
                        className={`h-5 w-5 rounded-full ring-zinc-200 ring-offset-2 ring-offset-zinc-950 transition hover:scale-110 ${
                          color === tag.color ? "ring-2" : ""
                        }`}
                        style={{ backgroundColor: color }}
                      />
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
