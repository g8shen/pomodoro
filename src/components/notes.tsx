import { useEffect, useRef, useState } from "react";
import { Button } from "./ui";
import { MAX_NOTE_LENGTH } from "../lib/storage";

export function NoteEditor({
  initial,
  onSave,
  onCancel
}: {
  initial: string;
  onSave: (note: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (el) {
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }
  }, []);

  return (
    <div className="space-y-2">
      <textarea
        ref={ref}
        value={value}
        maxLength={MAX_NOTE_LENGTH}
        rows={3}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            onSave(value);
          } else if (e.key === "Escape") {
            e.preventDefault();
            onCancel();
          }
        }}
        placeholder="Write a note about this session…"
        className="w-full resize-y rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm leading-relaxed text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-zinc-500"
      />
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[11px] text-zinc-600">⌘/Ctrl+Enter to save · Esc to cancel</span>
        <div className="flex gap-2">
          <Button className="h-7 px-2 py-0 text-xs" onClick={onCancel}>
            Cancel
          </Button>
          <Button
            className="h-7 border-emerald-800 bg-emerald-950/50 px-2 py-0 text-xs text-emerald-300 hover:bg-emerald-900/60"
            onClick={() => onSave(value)}
          >
            Save
          </Button>
        </div>
      </div>
    </div>
  );
}
