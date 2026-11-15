# Minimal Pomodoro

A local-first Pomodoro app with a minimal dark interface, task tracking, configurable focus/rest durations, and browser `localStorage` persistence. Fully static — deployable to Vercel or any static host.

## Features

- Focus/rest timer loop with customizable durations and optional auto-switch
- Controls for start, pause, reset, and mode switching
- Session history with per-task assignment and deletion
- Session notes: write before or during a focus session (attached when it finishes), edit anytime after; shown per task in the focus summary
- Session tags (e.g. `study`, `assignment`): create, rename, recolor and delete them; pick tags for the current focus session from the header (they stay applied to each session until removed), or tag past sessions from the history list. The picker filters as you type, creates a new tag on Enter, and Backspace removes the last tag
- Focus summary grouped by task or by tag
- Daily target management with progress and streak tracking
- Local persistence in the browser (no server, no DB, no auth)

## Project Structure

- `src/App.tsx`: UI and timer/session logic
- `src/components/ui.tsx`: lightweight shadcn-style UI primitives
- `src/components/tags.tsx`: tag chip, tag picker popover, and tag manager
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
  - `tasks: { id: string; name: string; createdAt: string }[]`
  - `tags: { id: string; name: string; color: string; createdAt: string }[]`
  - `activeTagIds: string[]` — tags applied to each focus session as it finishes
  - `sessions: { startedAt: string; endedAt: string; taskId: string | null; focusedSeconds: number; note?: string; tagIds?: string[] }[]`
  - `draftNote: string` — the note being written for the current/next focus session; attached to the session when it completes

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
