import { useEffect, type ButtonHTMLAttributes, type HTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";

export function Card(props: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      {...props}
      className={`rounded-xl border border-zinc-800 bg-zinc-900/70 p-6 shadow-[0_0_0_1px_rgba(255,255,255,0.02)] ${props.className ?? ""}`}
    />
  );
}

export function Button({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...props}
      className={`inline-flex items-center justify-center rounded-md border border-zinc-700 bg-zinc-800 px-4 py-2 font-medium text-zinc-100 transition hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-50 ${className ?? ""}`}
    />
  );
}

type SmallButtonTone = "default" | "danger" | "primary";

const SMALL_TONES: Record<SmallButtonTone, string> = {
  default: "border-zinc-800 text-zinc-400 hover:border-zinc-600 hover:bg-zinc-800 hover:text-zinc-100",
  danger: "border-zinc-800 text-zinc-400 hover:border-rose-800 hover:bg-rose-950/50 hover:text-rose-300",
  primary: "border-emerald-800 bg-emerald-950/50 text-emerald-300 hover:bg-emerald-900/60"
};

/**
 * The one compact button used for every row/inline action (Edit, Delete, Save, Cancel…), so actions
 * across the app share height, width, radius and type size.
 */
export function SmallButton({
  tone = "default",
  active = false,
  square = false,
  className,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { tone?: SmallButtonTone; active?: boolean; square?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      className={`inline-flex h-7 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border text-xs ${
        square ? "w-7" : "min-w-[4.5rem] px-2.5"
      } font-medium transition disabled:pointer-events-none disabled:opacity-40 ${
        active ? "border-zinc-600 bg-zinc-800 text-zinc-100" : SMALL_TONES[tone]
      } ${className ?? ""}`}
    />
  );
}

/** Square icon-only variant of SmallButton (e.g. previous/next arrows). */
export function IconButton({ className, ...props }: ButtonHTMLAttributes<HTMLButtonElement>) {
  return <SmallButton {...props} square className={className} />;
}

export function Chevron({ direction = "down", className }: { direction?: "down" | "left" | "right"; className?: string }) {
  const rotate = direction === "left" ? "rotate-90" : direction === "right" ? "-rotate-90" : "";
  return (
    <svg aria-hidden viewBox="0 0 16 16" className={`h-3.5 w-3.5 shrink-0 ${rotate} ${className ?? ""}`}>
      <path d="M4 6l4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Native select with a vertically-centered chevron, sized like SmallButton by default. */
export function Select({
  className,
  wrapperClassName,
  leading,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & { wrapperClassName?: string; leading?: ReactNode }) {
  return (
    <div className={`relative inline-flex items-center ${wrapperClassName ?? ""}`}>
      {leading ? <span className="pointer-events-none absolute left-2.5 flex items-center">{leading}</span> : null}
      <select
        {...props}
        className={`h-7 w-full cursor-pointer appearance-none rounded-md border border-zinc-800 bg-zinc-950 pr-8 text-xs text-zinc-200 outline-none transition hover:border-zinc-600 focus:border-zinc-500 [&>option]:bg-zinc-900 ${
          leading ? "pl-7" : "pl-2.5"
        } ${className ?? ""}`}
      />
      <Chevron className="pointer-events-none absolute right-2.5 text-zinc-500" />
    </div>
  );
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      {...props}
      className={`w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-zinc-100 outline-none placeholder:text-zinc-500 focus:border-zinc-500 ${className ?? ""}`}
    />
  );
}

export function Progress({ value, max = 100 }: { value: number; max?: number }) {
  const pct = Math.max(0, Math.min(100, (value / max) * 100));

  return (
    <div className="h-2 w-full overflow-hidden rounded-full bg-zinc-800">
      <div
        className="h-full rounded-full bg-emerald-400 transition-all duration-300"
        style={{ width: `${pct}%` }}
      />
    </div>
  );
}

/** Two or more mutually exclusive options shown as one pill group. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label
}: {
  value: T;
  options: ReadonlyArray<{ value: T; label: string }>;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="inline-flex h-7 rounded-md border border-zinc-800 bg-zinc-950 p-0.5 text-xs" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
          className={`rounded px-2.5 transition ${
            value === option.value ? "bg-zinc-800 text-zinc-100" : "text-zinc-500 hover:text-zinc-300"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) {
          onClose();
        }
      }}
    >
      <div role="dialog" aria-modal aria-label={title} className="w-full max-w-md rounded-xl border border-zinc-700 bg-zinc-900 p-5 shadow-2xl shadow-black">
        <h3 className="mb-4 text-sm font-semibold tracking-wide text-zinc-200">{title}</h3>
        {children}
      </div>
    </div>
  );
}
