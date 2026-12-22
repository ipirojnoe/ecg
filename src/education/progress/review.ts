import { addDays } from './dates';
import type { ProgressState, ReviewItem } from './model';

export function updateReviewItem(
  existing: ReviewItem | undefined,
  taskId: string,
  caseId: string,
  succeeded: boolean,
  date: string,
): ReviewItem {
  const base: ReviewItem = existing ?? {
    taskId,
    caseId,
    dueDate: date,
    intervalDays: 0,
    ease: 2.5,
    repetitions: 0,
    lapses: 0,
    lastReviewedDate: null,
  };
  if (!succeeded) {
    return {
      ...base,
      dueDate: date,
      intervalDays: 0,
      ease: Math.max(1.3, Number((base.ease - 0.2).toFixed(2))),
      repetitions: 0,
      lapses: base.lapses + 1,
      lastReviewedDate: date,
    };
  }
  const repetitions = base.repetitions + 1;
  const schedule = [1, 3, 7, 14, 30, 60];
  const intervalDays = schedule[Math.min(repetitions - 1, schedule.length - 1)];
  return {
    ...base,
    dueDate: addDays(date, intervalDays),
    intervalDays,
    repetitions,
    lastReviewedDate: date,
  };
}

export function dueReviewItems(state: ProgressState, date: string): ReviewItem[] {
  return Object.values(state.review)
    .filter((item) => item.dueDate <= date)
    .sort((a, b) =>
      a.dueDate === b.dueDate ? a.taskId.localeCompare(b.taskId) : a.dueDate.localeCompare(b.dueDate),
    );
}
