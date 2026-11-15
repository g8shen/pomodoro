export type Mode = "focus" | "rest";

export interface PomodoroTask {
  id: string;
  name: string;
  createdAt: string;
}

export interface PomodoroTag {
  id: string;
  name: string;
  color: string;
  createdAt: string;
}

export interface PomodoroSession {
  startedAt: string;
  endedAt: string;
  taskId: string | null;
  focusedSeconds: number;
  note?: string;
  tagIds?: string[];
}

export interface PomodoroState {
  targetPerDay: number;
  focusMinutes: number;
  restMinutes: number;
  autoSwitch: boolean;
  activeTaskId: string | null;
  tasks: PomodoroTask[];
  tags: PomodoroTag[];
  activeTagIds: string[];
  sessions: PomodoroSession[];
  draftNote: string;
}
