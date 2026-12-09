import { TAG_COLORS } from "./storage";

/** Untagged sessions and deleted tags. */
export const UNGROUPED_COLOR = "#71717a";

/** Focus done without a task. Kept out of the task palette so it always means "no task". */
export const NO_TASK_COLOR = "#34d399";

/** Stands in for green when a task id hashes to it, so other tasks keep the color they already had. */
const GREEN_SUBSTITUTE = "#818cf8";

/** Stable color per task id, picked from the shared palette (never the no-task green). */
export function colorForTaskId(taskId: string): string {
  let hash = 0;
  for (let i = 0; i < taskId.length; i += 1) {
    hash = (hash * 31 + taskId.charCodeAt(i)) >>> 0;
  }
  const color = TAG_COLORS[hash % TAG_COLORS.length];
  return color === NO_TASK_COLOR ? GREEN_SUBSTITUTE : color;
}

/** Color for a task, or the no-task green when there isn't one. */
export function taskColor(taskId: string | null | undefined): string {
  return taskId ? colorForTaskId(taskId) : NO_TASK_COLOR;
}
