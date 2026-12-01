import { TAG_COLORS } from "./storage";

export const UNGROUPED_COLOR = "#71717a";

/** Stable color per task id, picked from the shared palette. */
export function colorForTaskId(taskId: string): string {
  let hash = 0;
  for (let i = 0; i < taskId.length; i += 1) {
    hash = (hash * 31 + taskId.charCodeAt(i)) >>> 0;
  }
  return TAG_COLORS[hash % TAG_COLORS.length];
}
