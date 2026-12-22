import { addDays } from './dates';
import type { ProgressState } from './model';

/** Fewer attempts say nothing about the mastery of a section yet. */
const MIN_ATTEMPTS = 3;
const WEAK_PERCENTAGE = 60;

export function masteryPercentage(entry: { weightedPoints: number; maxPoints: number } | undefined): number {
  if (!entry || entry.maxPoints <= 0) return 0;
  return Math.round(Math.min(100, Math.max(0, (entry.weightedPoints / entry.maxPoints) * 100)));
}

export function averageMastery(state: ProgressState): number {
  const entries = Object.values(state.mastery).filter((m) => m.maxPoints > 0);
  if (entries.length === 0) return 0;
  const sum = entries.reduce((acc, m) => acc + masteryPercentage(m), 0);
  return Math.round(sum / entries.length);
}

/** Different cases solved on the given day. */
export function casesSolvedOn(progress: ProgressState, date: string): number {
  return progress.dailyLog[date] ?? 0;
}

export interface SectionMastery {
  /** Section of the classifier, or `measurement`. */
  key: string;
  percentage: number;
  attempts: number;
  /** At most 60 % after at least three attempts. */
  weak: boolean;
}

/** Mastery of every practised section, the weakest first. Quizzes of lessons are not a section. */
export function sectionMastery(progress: ProgressState): SectionMastery[] {
  return Object.entries(progress.mastery)
    .filter(([key, entry]) => !key.startsWith('learn:') && entry.maxPoints > 0)
    .map(([key, entry]) => {
      const percentage = masteryPercentage(entry);
      const weak = entry.attempts >= MIN_ATTEMPTS && percentage <= WEAK_PERCENTAGE;
      return { key, percentage, attempts: entry.attempts, weak };
    })
    .sort((a, b) => a.percentage - b.percentage || a.key.localeCompare(b.key));
}

/** Sections to practise next: the lowest mastery after enough attempts. A fully mastered section is not advised. */
export function recommendedSections(progress: ProgressState, limit = 3): SectionMastery[] {
  return sectionMastery(progress)
    .filter(({ attempts, percentage }) => attempts >= MIN_ATTEMPTS && percentage < 100)
    .slice(0, limit);
}

/** Solved cases of the last `count` days, the oldest first, today last. */
export function dailyHistory(
  progress: ProgressState,
  today: string,
  count: number,
): { date: string; solved: number }[] {
  return Array.from({ length: count }, (_, i) => {
    const date = addDays(today, i - count + 1);
    return { date, solved: casesSolvedOn(progress, date) };
  });
}

/** Average absolute error of the own measurements by protocol field, in the unit of the field. */
export function measurementAccuracy(
  progress: ProgressState,
  fieldIds: readonly string[],
): { fieldId: string; attempts: number; averageError: number | null }[] {
  return fieldIds.map((fieldId) => {
    const { attempts, absoluteErrorSum } = progress.protocolStats[fieldId] ?? {
      attempts: 0,
      absoluteErrorSum: 0,
    };
    return { fieldId, attempts, averageError: attempts > 0 ? absoluteErrorSum / attempts : null };
  });
}
