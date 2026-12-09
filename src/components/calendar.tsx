import { Fragment, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { Chevron, IconButton, Segmented, SmallButton } from "./ui";
import { PlannerSettings, type BlockDraft } from "./planner";
import { formatMinutesForDisplay, localDayKey } from "../lib/time";
import {
  DAY_MINUTES,
  addDays,
  focusedMinutesOn,
  formatMinuteOfDay,
  occurrencesOn,
  percent,
  plannedFocus,
  sessionsOn,
  startOfDay,
  startOfWeek,
  timeInputToMinute,
  type Occurrence
} from "../lib/plan";
import type { BlockType, CalendarViewMode, PlannedBlock, PomodoroCycle, PomodoroSession, PomodoroTask } from "../types";

const HOUR_PX = 48;
const HOUR_MS = 3_600_000;
const SNAP_MINUTES = 15;
const CLICK_BLOCK_MINUTES = 60;

type View = CalendarViewMode;

export type PlannerActions = {
  setDefaultView: (view: View) => Promise<string | null>;
  createType: (name: string) => Promise<string | null>;
  updateType: (typeId: string, patch: { name?: string; color?: string; countsAsFocus?: boolean }) => Promise<string | null>;
  deleteType: (type: BlockType) => Promise<string | null>;
  setHours: (start: number, end: number) => Promise<string | null>;
};

type Placed<T> = { item: T; start: number; end: number; lane: number; lanes: number };

/** Items that overlap in time share their lane's width side by side. */
function layout<T>(items: Array<{ item: T; start: number; end: number }>): Array<Placed<T>> {
  const sorted = items.filter((i) => i.end > i.start).sort((a, b) => a.start - b.start || a.end - b.end);
  const placed: Array<Placed<T>> = [];
  let cluster: Array<Placed<T>> = [];
  let laneEnds: number[] = [];
  let clusterEnd = Number.NEGATIVE_INFINITY;
  const close = () => {
    cluster.forEach((p) => (p.lanes = laneEnds.length));
    cluster = [];
    laneEnds = [];
  };
  for (const entry of sorted) {
    if (entry.start >= clusterEnd) {
      close();
    }
    let lane = laneEnds.findIndex((end) => end <= entry.start);
    if (lane === -1) {
      lane = laneEnds.length;
      laneEnds.push(entry.end);
    } else {
      laneEnds[lane] = entry.end;
    }
    const p = { ...entry, lane, lanes: 1 };
    cluster.push(p);
    placed.push(p);
    clusterEnd = Math.max(clusterEnd, entry.end);
  }
  close();
  return placed;
}

/** Tight duration for narrow day headers: 45m, 3h, 1h15. */
function compact(minutes: number): string {
  const m = Math.max(0, Math.round(minutes));
  if (m < 60) {
    return `${m}m`;
  }
  return m % 60 === 0 ? `${m / 60}h` : `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}`;
}

function clock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

function hourLabel(hour: number): string {
  return new Date(2000, 0, 1, hour % 24).toLocaleTimeString([], { hour: "numeric" });
}

/** Breaks shorter than this aren't labeled (a session that ended and the next started right away). */
const MIN_BREAK_MS = 60_000;

/** Dark halo so a break label stays readable where it overlaps the sessions around a short gap. */
const BREAK_LABEL_OUTLINE = "0 0 2px #09090b, 0 0 2px #09090b, 0 0 3px #09090b, 0 0 4px #09090b";

/** Gaps between one focus session ending and the next starting on the same day. */
function breaksBetween(sessions: Array<{ start: number; end: number }>): Array<{ start: number; end: number }> {
  const sorted = [...sessions].sort((a, b) => a.start - b.start);
  const result: Array<{ start: number; end: number }> = [];
  let cursor = sorted[0]?.end ?? 0;
  for (const s of sorted.slice(1)) {
    if (s.start - cursor >= MIN_BREAK_MS) {
      result.push({ start: cursor, end: s.start });
    }
    cursor = Math.max(cursor, s.end);
  }
  return result;
}

type Drag = { dayStart: number; anchor: number; current: number; pointerType: string; y0: number; moved: boolean };

export function CalendarView({
  sessions,
  taskById,
  colorFor,
  blockTypes,
  plannedBlocks,
  startHour,
  endHour,
  defaultView,
  actions,
  onOpenDraft,
  jumpTo,
  cycle
}: {
  /** View the calendar opens in. */
  defaultView: View;
  sessions: PomodoroSession[];
  taskById: Map<string, PomodoroTask>;
  colorFor: (session: PomodoroSession) => string;
  blockTypes: BlockType[];
  plannedBlocks: PlannedBlock[];
  startHour: number;
  endHour: number;
  actions: PlannerActions;
  /** Open the block editor (owned by the parent so tasks can schedule time too). */
  onOpenDraft: (draft: BlockDraft) => void;
  /** Change to show this day (e.g. where a task was just scheduled). */
  jumpTo?: { dayStart: number; nonce: number } | null;
  /** Current timer lengths, for blocks saved before they remembered their own. */
  cycle: PomodoroCycle;
}) {
  const [now, setNow] = useState(() => Date.now());
  const today = startOfDay(now);
  const [view, setView] = useState<View>(defaultView);
  const [anchor, setAnchor] = useState(today);
  const [showSettings, setShowSettings] = useState(false);
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);

  // Saved settings load after the first render; follow them (and any later change to the setting).
  useEffect(() => {
    setView(defaultView);
  }, [defaultView]);

  useEffect(() => {
    if (jumpTo) {
      setAnchor(jumpTo.dayStart);
    }
  }, [jumpTo]);

  const dueByDay = useMemo(() => {
    const map = new Map<string, PomodoroTask[]>();
    for (const task of taskById.values()) {
      if (task.dueDate && !task.completedAt) {
        map.set(task.dueDate, [...(map.get(task.dueDate) ?? []), task]);
      }
    }
    return map;
  }, [taskById]);

  const typeById = useMemo(() => new Map(blockTypes.map((type) => [type.id, type])), [blockTypes]);
  const days = useMemo(() => {
    const first = view === "week" ? startOfWeek(anchor) : anchor;
    return Array.from({ length: view === "week" ? 7 : 1 }, (_, i) => addDays(first, i));
  }, [view, anchor]);

  const columns = useMemo(
    () =>
      days.map((dayStart) => {
        const dayEnd = addDays(dayStart, 1);
        const occurrences = occurrencesOn(plannedBlocks, typeById, dayStart);
        const daySessions = sessions
          .map((session) => ({
            item: session,
            start: Math.max(dayStart, new Date(session.startedAt).getTime()),
            end: Math.min(dayEnd, new Date(session.endedAt).getTime())
          }))
          .filter((s) => s.end > s.start);
        const focused = focusedMinutesOn(sessions, dayStart);
        const target = plannedFocus(occurrences, cycle);
        return {
          dayStart,
          plan: layout(occurrences.map((o) => ({ item: o, start: o.start, end: o.end }))),
          actual: layout(daySessions),
          breaks: breaksBetween(daySessions),
          focused,
          planned: target.minutes,
          sessionCount: sessionsOn(sessions, dayStart),
          plannedPomodoros: target.pomodoros
        };
      }),
    [days, plannedBlocks, typeById, sessions, cycle]
  );

  // Show the configured hours, stretched to include anything scheduled or recorded outside them.
  const { fromHour, toHour } = useMemo(() => {
    let from = startHour;
    let to = endHour;
    for (const col of columns) {
      for (const p of [...col.plan, ...col.actual]) {
        from = Math.min(from, Math.floor((p.start - col.dayStart) / HOUR_MS));
        to = Math.max(to, Math.ceil((p.end - col.dayStart) / HOUR_MS));
      }
    }
    return { fromHour: Math.max(0, from), toHour: Math.min(24, Math.max(to, from + 1)) };
  }, [columns, startHour, endHour]);

  const totals = useMemo(() => {
    const byType = new Map<string, number>();
    for (const col of columns) {
      for (const { item: o } of col.plan) {
        byType.set(o.block.typeId, (byType.get(o.block.typeId) ?? 0) + (o.end - o.start) / 60_000);
      }
    }
    return {
      focused: columns.reduce((sum, c) => sum + c.focused, 0),
      planned: columns.reduce((sum, c) => sum + c.planned, 0),
      sessionCount: columns.reduce((sum, c) => sum + c.sessionCount, 0),
      plannedPomodoros: columns.reduce((sum, c) => sum + c.plannedPomodoros, 0),
      byType: blockTypes.filter((t) => (byType.get(t.id) ?? 0) > 0).map((t) => ({ type: t, minutes: byType.get(t.id)! }))
    };
  }, [columns, blockTypes]);

  const y = (dayStart: number, ms: number) => ((ms - dayStart) / HOUR_MS - fromHour) * HOUR_PX;
  const height = (toHour - fromHour) * HOUR_PX;
  const showsToday = days.includes(today);
  const isWeek = view === "week";

  function minuteAt(e: ReactPointerEvent<HTMLDivElement>, round: (n: number) => number): number {
    const rect = e.currentTarget.getBoundingClientRect();
    const minute = fromHour * 60 + ((e.clientY - rect.top) / HOUR_PX) * 60;
    return Math.max(0, Math.min(DAY_MINUTES, round(minute / SNAP_MINUTES) * SNAP_MINUTES));
  }

  function setDragState(next: Drag | null) {
    dragRef.current = next;
    setDrag(next);
  }

  function openNew(dayStart: number, startMinute: number, endMinute: number) {
    const defaultType = blockTypes.find((t) => t.countsAsFocus) ?? blockTypes[0];
    if (!defaultType) {
      setShowSettings(true);
      return;
    }
    onOpenDraft({
      typeId: defaultType.id,
      title: "",
      date: localDayKey(new Date(dayStart)),
      startMinute,
      endMinute: Math.min(DAY_MINUTES, endMinute),
      repeat: "none"
    });
  }

  function openExisting(o: Occurrence) {
    const { block } = o;
    onOpenDraft({ ...block, occurrenceDay: o.day });
  }

  function onPointerDown(e: ReactPointerEvent<HTMLDivElement>, dayStart: number) {
    if (e.button !== 0 || e.target !== e.currentTarget) {
      return;
    }
    const minute = minuteAt(e, Math.floor);
    if (e.pointerType !== "touch") {
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    setDragState({ dayStart, anchor: minute, current: minute, pointerType: e.pointerType, y0: e.clientY, moved: false });
  }

  function onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    if (!d || d.pointerType === "touch") {
      return;
    }
    const current = minuteAt(e, Math.round);
    const moved = d.moved || Math.abs(e.clientY - d.y0) > 4;
    if (current !== d.current || moved !== d.moved) {
      setDragState({ ...d, current, moved });
    }
  }

  function onPointerUp(e: ReactPointerEvent<HTMLDivElement>) {
    const d = dragRef.current;
    setDragState(null);
    if (!d) {
      return;
    }
    if (d.pointerType === "touch" && Math.abs(e.clientY - d.y0) > 8) {
      return; // that was a scroll, not a tap
    }
    const start = Math.min(d.anchor, d.current);
    const end = Math.max(d.anchor, d.current);
    if (d.moved && end - start >= SNAP_MINUTES) {
      openNew(d.dayStart, start, end);
    } else {
      openNew(d.dayStart, d.anchor, d.anchor + CLICK_BLOCK_MINUTES);
    }
  }

  const step = isWeek ? 7 : 1;
  const rangeLabel = isWeek
    ? `${new Date(days[0]).toLocaleDateString([], { month: "short", day: "numeric" })} – ${new Date(days[6]).toLocaleDateString([], {
        month: "short",
        day: "numeric",
        year: "numeric"
      })}`
    : new Date(days[0]).toLocaleDateString([], { weekday: "long", month: "short", day: "numeric" });
  const pct = percent(totals.focused, totals.planned);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold tracking-wide text-zinc-300">Calendar</h2>
          <p className="text-xs text-zinc-500">{rangeLabel}</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Segmented<View>
            label="Calendar view"
            value={view}
            onChange={setView}
            options={[
              { value: "day", label: "Day" },
              { value: "week", label: "Week" }
            ]}
          />
          <IconButton aria-label={isWeek ? "Previous week" : "Previous day"} onClick={() => setAnchor(addDays(anchor, -step))}>
            <Chevron direction="left" />
          </IconButton>
          <SmallButton disabled={days.includes(today) && (isWeek || anchor === today)} onClick={() => setAnchor(today)}>
            Today
          </SmallButton>
          <IconButton aria-label={isWeek ? "Next week" : "Next day"} onClick={() => setAnchor(addDays(anchor, step))}>
            <Chevron direction="right" />
          </IconButton>
          <SmallButton active={showSettings} onClick={() => setShowSettings(!showSettings)}>
            Customize
          </SmallButton>
          <SmallButton
            tone="primary"
            onClick={() => {
              const nowDate = new Date(now);
              const nextSlot = Math.ceil((nowDate.getHours() * 60 + nowDate.getMinutes()) / SNAP_MINUTES) * SNAP_MINUTES;
              const start = showsToday ? Math.min(DAY_MINUTES - CLICK_BLOCK_MINUTES, nextSlot) : startHour * 60;
              openNew(showsToday ? today : days[0], start, start + CLICK_BLOCK_MINUTES);
            }}
          >
            + Plan
          </SmallButton>
        </div>
      </div>

      {showSettings ? (
        <PlannerSettings
          types={blockTypes}
          blocks={plannedBlocks}
          startHour={startHour}
          endHour={endHour}
          defaultView={defaultView}
          onDefaultView={actions.setDefaultView}
          onCreate={actions.createType}
          onUpdate={actions.updateType}
          onDelete={actions.deleteType}
          onHours={actions.setHours}
        />
      ) : null}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-md border border-zinc-800 bg-zinc-950/60 px-3 py-2 text-xs text-zinc-400">
        <span>
          <span className="font-mono text-zinc-100">{formatMinutesForDisplay(totals.focused)}</span> focused
          {totals.planned > 0 ? (
            <>
              {" "}
              of <span className="font-mono text-zinc-200">{formatMinutesForDisplay(totals.planned)}</span> planned
              <span className={`ml-2 font-mono ${pct !== null && pct >= 100 ? "text-emerald-400" : "text-zinc-200"}`}>{pct}%</span>
            </>
          ) : null}
        </span>
        {totals.plannedPomodoros > 0 || totals.sessionCount > 0 ? (
          <span>
            <span className="font-mono text-zinc-100">{totals.sessionCount}</span>
            {totals.plannedPomodoros > 0 ? (
              <>
                /<span className="font-mono text-zinc-200">{totals.plannedPomodoros}</span>
              </>
            ) : null}{" "}
            sessions
          </span>
        ) : null}
        {totals.byType.map(({ type, minutes }) => (
          <span key={type.id} className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: type.color }} />
            {type.name} <span className="font-mono text-zinc-300">{formatMinutesForDisplay(minutes)}</span>
          </span>
        ))}
        {totals.byType.length === 0 ? (
          <span className="text-zinc-600">Nothing planned. Drag on the calendar to add a block.</span>
        ) : null}
      </div>

      <div className="overflow-x-auto rounded-md border border-zinc-800 bg-zinc-950/60">
        <div className={isWeek ? "min-w-[40rem]" : ""}>
          {/* Day headers */}
          <div className="sticky top-0 z-20 flex border-b border-zinc-800 bg-zinc-950">
            <div className="w-12 shrink-0" />
            {columns.map((col) => {
              const isToday = col.dayStart === today;
              const colPct = percent(col.focused, col.planned);
              const date = new Date(col.dayStart);
              const due = dueByDay.get(localDayKey(date)) ?? [];
              return (
                <button
                  key={col.dayStart}
                  type="button"
                  disabled={!isWeek}
                  title={isWeek ? "Open this day" : undefined}
                  onClick={() => {
                    setAnchor(col.dayStart);
                    setView("day");
                  }}
                  className="min-w-0 flex-1 border-l border-zinc-800/80 px-2 py-2 text-left transition enabled:hover:bg-zinc-900"
                >
                  <div className="flex items-baseline gap-1.5">
                    <span className={`text-[11px] uppercase tracking-wide ${isToday ? "text-rose-400" : "text-zinc-500"}`}>
                      {date.toLocaleDateString([], { weekday: "short" })}
                    </span>
                    <span className={`font-mono text-sm ${isToday ? "text-rose-300" : "text-zinc-200"}`}>{date.getDate()}</span>
                  </div>
                  <div className="truncate font-mono text-[10px] text-zinc-500">
                    {col.planned > 0
                      ? `${compact(col.focused)}/${compact(col.planned)} · ${colPct}%`
                      : col.focused > 0
                        ? `${compact(col.focused)} focused`
                        : " "}
                  </div>
                  <div className="flex min-w-0 items-baseline gap-2 text-[10px]">
                    <span
                      className={`shrink-0 font-mono ${col.plannedPomodoros > 0 || col.sessionCount > 0 ? "text-zinc-500" : "invisible"}`}
                      title="Focus sessions done / planned (breaks taken out)"
                    >
                      <span className={`mr-1 inline-block h-1.5 w-1.5 rounded-full ${col.plannedPomodoros > 0 && col.sessionCount >= col.plannedPomodoros ? "bg-emerald-400" : "bg-rose-400/80"}`} />
                      {col.sessionCount}
                      {col.plannedPomodoros > 0 ? `/${col.plannedPomodoros}` : ""}
                    </span>
                  <div
                    className={`min-w-0 truncate ${due.length > 0 ? "text-amber-400" : "invisible"}`}
                    title={due
                      .map((task) => `Due${task.dueTime ? ` ${formatMinuteOfDay(timeInputToMinute(task.dueTime) ?? 0)}` : ""}: ${task.name}`)
                      .join("\n")}
                  >
                    {due.length > 0 ? (isWeek ? `${due.length} due` : `Due: ${due.map((task) => task.name).join(", ")}`) : "\u00a0"}
                  </div>
                  </div>
                </button>
              );
            })}
          </div>

          {!isWeek ? (
            <div className="flex border-b border-zinc-800/60 text-[10px] uppercase tracking-wide text-zinc-600">
              <div className="w-12 shrink-0" />
              <div className="flex-1 border-l border-zinc-800/80 px-2 py-1">Plan</div>
              <div className="flex-1 px-2 py-1">Actual focus</div>
            </div>
          ) : null}

          <div className="max-h-[36rem] overflow-y-auto">
            <div className="relative flex" style={{ height }}>
              {/* Hour gutter + grid lines */}
              <div className="relative w-12 shrink-0">
                {Array.from({ length: toHour - fromHour }, (_, i) => (
                  <span key={i} className="absolute right-2 text-[10px] tabular-nums text-zinc-600" style={{ top: i * HOUR_PX - 6 }}>
                    {i === 0 ? "" : hourLabel(fromHour + i)}
                  </span>
                ))}
              </div>
              <div className="pointer-events-none absolute inset-y-0 left-12 right-0">
                {Array.from({ length: toHour - fromHour }, (_, i) => (
                  <div key={i} className="absolute inset-x-0 border-t border-zinc-800/70" style={{ top: i * HOUR_PX }} />
                ))}
              </div>

              {columns.map((col) => {
                const isToday = col.dayStart === today;
                const preview =
                  drag && drag.dayStart === col.dayStart && drag.moved
                    ? { start: Math.min(drag.anchor, drag.current), end: Math.max(drag.anchor, drag.current) }
                    : null;
                const planWidth = isWeek ? 62 : 50;
                return (
                  <div
                    key={col.dayStart}
                    className={`relative min-w-0 flex-1 cursor-crosshair select-none border-l border-zinc-800/80 ${isToday ? "bg-rose-500/[0.03]" : ""}`}
                    onPointerDown={(e) => onPointerDown(e, col.dayStart)}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={() => setDragState(null)}
                  >
                    {!isWeek ? <div className="pointer-events-none absolute inset-y-0 left-1/2 border-l border-dashed border-zinc-800/70" /> : null}

                    {col.plan.map((p) => {
                      const o = p.item;
                      const color = o.type?.color ?? "#71717a";
                      const top = y(col.dayStart, p.start);
                      const h = Math.max(10, y(col.dayStart, p.end) - top - 2);
                      const linkedTask = o.block.taskId ? taskById.get(o.block.taskId) : undefined;
                      const name = o.block.title || linkedTask?.name || o.type?.name || "Block";
                      const laneWidth = planWidth / p.lanes;
                      return (
                        <button
                          key={`${o.block.id}-${o.day}`}
                          type="button"
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={() => openExisting(o)}
                          title={`${name} (${o.type?.name ?? "?"})\n${clock(p.start)} – ${clock(p.end)}${o.block.repeat !== "none" ? "\nRepeats" : ""}`}
                          className="absolute z-[1] overflow-hidden rounded-md border border-dashed px-1.5 text-left text-[11px] leading-4 transition hover:brightness-125"
                          style={{
                            top: top + 1,
                            height: h,
                            left: `calc(${p.lane * laneWidth}% + 2px)`,
                            width: `calc(${laneWidth}% - 4px)`,
                            borderColor: `${color}99`,
                            backgroundColor: `${color}1f`,
                            color
                          }}
                        >
                          {h >= 16 ? (
                            <span className="block truncate pt-0.5 font-medium">
                              {o.block.repeat !== "none" ? "↻ " : ""}
                              {name}
                            </span>
                          ) : null}
                          {h >= 34 ? (
                            <span className="block truncate tabular-nums text-zinc-400">
                              {clock(p.start)}
                              {isWeek ? "" : ` – ${clock(p.end)}`}
                            </span>
                          ) : null}
                        </button>
                      );
                    })}

                    {col.actual.map((p) => {
                      const session = p.item;
                      const task = session.taskId ? taskById.get(session.taskId) ?? null : null;
                      const color = colorFor(session);
                      const top = y(col.dayStart, p.start);
                      const h = Math.max(6, y(col.dayStart, p.end) - top - 2);
                      const minutes = formatMinutesForDisplay(session.focusedSeconds / 60);
                      const laneWidth = (100 - planWidth) / p.lanes;
                      return (
                        <div
                          key={`${session.startedAt}|${session.endedAt}`}
                          onPointerDown={(e) => e.stopPropagation()}
                          title={[`${task ? task.name : "Unassigned"} · ${minutes}`, `${clock(p.start)} – ${clock(p.end)}`, session.note]
                            .filter(Boolean)
                            .join("\n")}
                          className="absolute z-[2] cursor-default overflow-hidden rounded-md border-l-[3px] px-1.5 text-[11px] leading-4"
                          style={{
                            top: top + 1,
                            height: h,
                            left: `calc(${planWidth + p.lane * laneWidth}% + 2px)`,
                            width: `calc(${laneWidth}% - 4px)`,
                            borderColor: color,
                            backgroundColor: `${color}33`,
                            color
                          }}
                        >
                          {h >= 16 ? (
                            <span className="block truncate pt-0.5 font-medium">{isWeek ? minutes : task ? task.name : "Unassigned"}</span>
                          ) : null}
                          {!isWeek && h >= 34 ? (
                            <span className="block truncate tabular-nums text-zinc-400">
                              {clock(p.start)} – {clock(p.end)} · {minutes}
                            </span>
                          ) : null}
                        </div>
                      );
                    })}

                    {col.breaks.map((gap) => {
                      const top = y(col.dayStart, gap.start);
                      const h = y(col.dayStart, gap.end) - top;
                      const minutes = (gap.end - gap.start) / 60_000;
                      const label = isWeek ? compact(minutes) : `${formatMinutesForDisplay(minutes)} break`;
                      const column = { left: `calc(${planWidth}% + 2px)`, width: `calc(${100 - planWidth}% - 4px)` };
                      return (
                        <Fragment key={`break-${gap.start}`}>
                          <div
                            onPointerDown={(e) => e.stopPropagation()}
                            title={`Break · ${formatMinutesForDisplay(minutes)}\n${clock(gap.start)} – ${clock(gap.end)}`}
                            className="absolute z-[1] cursor-default rounded-sm"
                            style={{
                              top,
                              height: h,
                              ...column,
                              backgroundColor: "rgba(113, 113, 122, 0.08)",
                              backgroundImage: "repeating-linear-gradient(135deg, rgba(113, 113, 122, 0.18) 0 3px, transparent 3px 7px)"
                            }}
                          />
                          {/* Every break gets the same label, centered on the gap; short gaps let it overlap the session edges. */}
                          <div className="pointer-events-none absolute z-[3] flex h-3 justify-center" style={{ top: top + h / 2 - 6, ...column }}>
                            <span className="max-w-full truncate text-[10px] leading-3 text-zinc-400" style={{ textShadow: BREAK_LABEL_OUTLINE }}>
                              {label}
                            </span>
                          </div>
                        </Fragment>
                      );
                    })}

                    {preview ? (
                      <div
                        className="pointer-events-none absolute left-0.5 right-0.5 z-[3] rounded-md border border-emerald-400/70 bg-emerald-400/15 px-1.5 text-[11px] text-emerald-300"
                        style={{ top: (preview.start / 60 - fromHour) * HOUR_PX, height: ((preview.end - preview.start) / 60) * HOUR_PX }}
                      >
                        {formatMinutesForDisplay(preview.end - preview.start)}
                      </div>
                    ) : null}

                    {isToday && now >= col.dayStart + fromHour * HOUR_MS && now <= col.dayStart + toHour * HOUR_MS ? (
                      <div className="pointer-events-none absolute inset-x-0 z-10" style={{ top: y(col.dayStart, now) }}>
                        <div className="absolute -left-1 -top-1 h-2 w-2 rounded-full bg-rose-500" />
                        <div className="border-t border-rose-500/70" />
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-zinc-500">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-sm border border-dashed border-zinc-500 bg-zinc-500/10" />
          Planned
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-3.5 rounded-sm border-l-2 border-zinc-400 bg-zinc-400/30" />
          Focused
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span
            className="h-2.5 w-3.5 rounded-sm"
            style={{ backgroundImage: "repeating-linear-gradient(135deg, rgba(113, 113, 122, 0.45) 0 2px, transparent 2px 4px)" }}
          />
          Break
        </span>
        <span>% = focused ÷ planned focus, breaks excluded</span>
      </div>
    </div>
  );
}
