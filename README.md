# Website

Site is live at: https://minimal-pomodoro-psi.vercel.app/

# Minimal Pomodoro

A local-first Pomodoro app with a minimal dark interface, task tracking, configurable focus/rest durations, and browser `localStorage` persistence. Fully static — deployable to Vercel or any static host.

## Features

The app is organized into tabs (the selected tab is kept in the URL hash, e.g. `#calendar`):

- **Focus**: timer, current task and tags (with **+ new task**, which creates a task and makes it current, and **+ add tag**, which picks or creates a tag), session note, today's sessions / focus / streak
- **Tasks**: to-do list (the tab shows a badge for tasks due today or overdue)
- **Calendar**: day/week planner, shown wider
- **History**: focus summary and previous sessions
- **Settings**: timer durations, daily target, auto-switch, tags, backup

While the timer runs, a live mini timer in the top bar shows it from any other tab.


- Focus/rest timer loop with customizable durations and optional auto-switch
- **Tasks as a to-do list**: check tasks off, give them tags (e.g. the class, `#cs101`), a due date and time (defaults to 11:59 PM), and a focus-time estimate
  - Tags can be picked right in the new-task form (filtering by a tag pre-selects it)
  - Filter by tag and by To do / Done / All; open tasks sort by due date and time, and turn red once the due time has passed
  - Each task shows focused time vs. its estimate and how much focus time is scheduled ahead (breaks inside focus blocks don't count)
  - **Schedule** reserves a focus block for the task in the next free calendar slot (long enough for the remaining estimate plus the breaks between rounds, e.g. 2h of focus at 25/5 → a 2h20 block); you adjust it before adding
  - Focus sessions run on a task automatically get that task's tags
  - **Turn into tag** (in a task's Edit panel) converts a class-style task into a tag: its sessions get the tag and the task is removed
- Click the big timer to change the length of whatever mode it's on (focus or rest). Time already elapsed is kept, so going from 25 to 50 minutes ten minutes in leaves 40 minutes. Focus and rest lengths are 1–180 minutes
- Controls for start, pause, reset, and mode switching. Switching modes while the timer runs keeps it running in the new mode, and auto-switch continues from there (every auto-started focus round is recorded). With auto-switch on, switching modes also starts an idle or paused timer
- Previous focus sessions: one **Edit** panel per session to change its task, tags, and note together (one Save), plus Delete and bulk delete
- **Calendar (Day / Week)**: plan your day like a calendar and compare it with what you actually did
  - Drag on the calendar (or tap, or use **+ Plan**) to add a block: focus time, meetings, lunch, breaks…
  - Blocks can repeat every day, every weekday, or every week; delete a single day or the whole series
  - Dashed blocks are the plan; solid blocks are the focus sessions you completed
  - **% focused** = focused minutes ÷ planned focus minutes, shown per day, for the visible week/day, and on the timer card for today
  - Planned focus allows for breaks: a 2h focus block at 25/5 counts as 100 min (4 sessions), so following the plan exactly reads 100%. Each block remembers the timer lengths it was created with, so changing the timer later doesn't rewrite past days; blocks from before this feature use the current lengths
  - Day headers also show focus sessions done / planned
  - The actual-focus column shows the breaks between sessions as striped blocks spanning the whole gap, labeled with their length (hover for the times)
  - Days with tasks due show "N due" in the calendar header; blocks can be linked to a task
  - **Customize**: add, rename, recolor, and delete block types (e.g. Gym, Class), choose which types count as focus, and set the hours the calendar shows
- Session notes: write before or during a focus session (attached when it finishes), edit anytime after; shown per task in the focus summary
- Session tags (e.g. `study`, `assignment`): create, rename, recolor and delete them; pick tags on the Focus tab: with a task active they are added to or removed from that task itself; with no task they apply to each session until removed, or tag past sessions from the history list. The picker filters as you type, creates a new tag on Enter, and Backspace removes the last tag
- Focus summary grouped by task or by tag
- Daily target management with progress and streak tracking
- Local persistence in the browser (no server, no DB, no auth)

## Project Structure

- `src/App.tsx`: UI and timer/session logic
- `src/components/ui.tsx`: lightweight shadcn-style UI primitives
- `src/components/tags.tsx`: tag chip, tag picker popover, and tag manager
- `src/components/tasks.tsx`: to-do list (filters, due dates, estimates, task editor)
- `src/components/sessions.tsx`: previous focus sessions list and the per-session editor
- `src/components/calendar.tsx`: day/week calendar with plan vs. actual lanes and drag-to-plan
- `src/components/planner.tsx`: planned-block editor dialog and block-type/hours customization
- `src/lib/plan.ts`: repeating-block expansion and plan/focus statistics
- `src/lib/colors.ts`: task color helper
- `src/lib/time.ts`: time formatting and streak/day helpers
- `src/lib/storage.ts`: reads/writes app state to `localStorage`

## Data

- Stored in `localStorage` under the key `pomodoro-data` (per browser, per domain)
- Shape:
  - `targetPerDay: number`
  - `focusMinutes: number`
  - `restMinutes: number`
  - `autoSwitch: boolean`
  - `activeTaskId: string | null`
  - `tasks: { id: string; name: string; createdAt: string; completedAt?: string; tagIds?: string[]; dueDate?: "YYYY-MM-DD"; dueTime?: "HH:MM"; estimateMinutes?: number }[]`
  - `tags: { id: string; name: string; color: string; createdAt: string }[]`
  - `activeTagIds: string[]` — tags applied to each focus session as it finishes
  - `sessions: { startedAt: string; endedAt: string; taskId: string | null; focusedSeconds: number; note?: string; tagIds?: string[] }[]`
  - `draftNote: string` — the note being written for the current/next focus session; attached to the session when it completes
  - `blockTypes: { id: string; name: string; color: string; countsAsFocus: boolean }[]` — defaults to Focus, Meeting, Lunch, Break
  - `plannedBlocks: { id: string; typeId: string; title: string; date: "YYYY-MM-DD"; startMinute: number; endMinute: number; repeat: "none" | "daily" | "weekdays" | "weekly"; skipDates?: string[]; taskId?: string; cycle?: { focus: number; rest: number } }[]` — times are local minutes from midnight; `date` is the first day of a repeating series
  - `calendarStartHour: number`, `calendarEndHour: number` — hours shown on the calendar (it stretches to fit anything outside them)

## Run Locally

1. Install dependencies:

```bash
npm install
```

2. Start the dev server:

```bash
npm run dev
```

3. Open:

- `http://localhost:5173`

## Build

```bash
npm run build
npm run preview
```

## Deploy (Vercel)

```bash
npm i -g vercel
vercel        # preview
vercel --prod # production
```

## Reset Data

In the browser devtools console:

```js
localStorage.removeItem("pomodoro-data")
```
