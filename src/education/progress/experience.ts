import type { CaseGradeResult, QuizGradeResult } from '../grading';
import { addDays, isValidIsoDate } from './dates';
import type { ProgressState } from './model';

export function xpToNextLevel(level: number): number {
  return 100 + (level - 1) * 50;
}

export function levelFromXp(xp: number): {
  level: number;
  intoLevel: number;
  need: number;
  progress: number;
} {
  const safeXp = Math.max(0, Math.floor(Number.isFinite(xp) ? xp : 0));
  let level = 1;
  let remaining = safeXp;
  let need = xpToNextLevel(level);
  while (remaining >= need) {
    remaining -= need;
    level += 1;
    need = xpToNextLevel(level);
  }
  return { level, intoLevel: remaining, need, progress: need > 0 ? remaining / need : 0 };
}

/** Result of a case out of 100: the stepwise protocol adds points above the 100 of the tasks. */
export function casePoints({ totalScore, maxScore }: CaseGradeResult): number {
  return maxScore === 100 || maxScore <= 0 ? totalScore : Math.round((totalScore / maxScore) * 1000) / 10;
}

export function xpForCaseResult(result: CaseGradeResult, hintsUsed = 0): number {
  const base = Math.max(10, Math.round(casePoints(result) * 1.2)) + (result.passedFlag ? 20 : 5);
  if (hintsUsed > 0) {
    const multiplier = Math.max(0.5, 1 - 0.1 * hintsUsed);
    return Math.max(5, Math.round(base * multiplier));
  }
  return base;
}

export function xpForQuizResult(result: QuizGradeResult): number {
  return Math.max(5, Math.round(result.percentage * 0.8)) + (result.passed ? 25 : 5);
}

export function updateStreak(streak: ProgressState['streak'], date: string): ProgressState['streak'] {
  if (!isValidIsoDate(date)) return { ...streak };
  if (streak.lastActiveDate === date) return { ...streak };
  let current: number;
  if (
    streak.lastActiveDate &&
    isValidIsoDate(streak.lastActiveDate) &&
    addDays(streak.lastActiveDate, 1) === date
  ) {
    current = streak.current + 1;
  } else {
    current = 1;
  }
  return { current, best: Math.max(streak.best, current), lastActiveDate: date };
}
