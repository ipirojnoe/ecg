import type { CaseGradeResult, MeasurementError, QuizGradeResult } from '../grading';
import type { ClinicalCase, LessonModule } from '../../medical/schemas';
import { refreshAchievements } from './achievements';
import { casePoints, updateStreak, xpForCaseResult, xpForQuizResult } from './experience';
import type { ActiveSession, ProgressState, SessionResult } from './model';
import { updateReviewItem } from './review';

export function masteryKeysForCase(caseDoc: ClinicalCase): string[] {
  if (caseDoc.sections.length > 0) return caseDoc.sections;
  if (caseDoc.tasks.some((t) => t.task_id.endsWith('-annotations'))) return ['EXT'];
  return ['measurement'];
}

export function applyCaseResult(
  state: ProgressState,
  args: {
    caseDoc: ClinicalCase;
    result: CaseGradeResult;
    mode: string;
    date: string;
    hintsUsed?: number;
    measurements?: MeasurementError[];
  },
): ProgressState {
  const { caseDoc, result, mode, date, hintsUsed = 0, measurements = [] } = args;
  const next: ProgressState = structuredClone(state);
  const xpGain = xpForCaseResult(result, hintsUsed);
  next.xp += xpGain;
  next.streak = updateStreak(next.streak, date);

  const existingCase = next.cases[caseDoc.case_id];
  if (existingCase?.lastAt !== date) next.dailyLog[date] = (next.dailyLog[date] ?? 0) + 1;
  for (const { fieldId, absoluteError } of measurements) {
    const stats = next.protocolStats[fieldId] ?? { attempts: 0, absoluteErrorSum: 0 };
    next.protocolStats[fieldId] = {
      attempts: stats.attempts + 1,
      absoluteErrorSum: stats.absoluteErrorSum + absoluteError,
    };
  }
  const points = casePoints(result);
  next.cases[caseDoc.case_id] = {
    attempts: (existingCase?.attempts ?? 0) + 1,
    bestScore: Math.max(existingCase?.bestScore ?? 0, points),
    lastScore: points,
    passed: Boolean(existingCase?.passed || result.passedFlag),
    lastMode: mode,
    lastAt: date,
  };
  if (!next.datasetsPracticed.includes(caseDoc.dataset_id)) {
    next.datasetsPracticed.push(caseDoc.dataset_id);
    next.datasetsPracticed.sort();
  }
  const masteryKeys = masteryKeysForCase(caseDoc);
  for (const tr of result.taskResults) {
    const prevTask = next.taskStats[tr.task_id];
    next.taskStats[tr.task_id] = {
      attempts: (prevTask?.attempts ?? 0) + 1,
      bestScore: Math.max(prevTask?.bestScore ?? 0, tr.score),
      lastScore: tr.score,
      lastAt: date,
    };
    for (const key of masteryKeys) {
      const prev = next.mastery[key] ?? { attempts: 0, weightedPoints: 0, maxPoints: 0 };
      next.mastery[key] = {
        attempts: prev.attempts + 1,
        weightedPoints: prev.weightedPoints + tr.score,
        maxPoints: prev.maxPoints + tr.weight,
      };
    }
    const succeeded = tr.percentage >= 70;
    const existingReview = next.review[tr.task_id];
    if (existingReview || !succeeded) {
      next.review[tr.task_id] = updateReviewItem(
        existingReview,
        tr.task_id,
        caseDoc.case_id,
        succeeded,
        date,
      );
    }
  }
  return refreshAchievements(next, date);
}

export function recordSession(state: ProgressState, session: SessionResult): ProgressState {
  const next = structuredClone(state);
  next.sessions = [session, ...next.sessions.filter((s) => s.id !== session.id)].slice(0, 30);
  return refreshAchievements(next, session.date);
}

export function applyQuizResult(
  state: ProgressState,
  args: { module: LessonModule; result: QuizGradeResult; date: string },
): ProgressState {
  const { module, result, date } = args;
  const next: ProgressState = structuredClone(state);
  next.xp += xpForQuizResult(result);
  next.streak = updateStreak(next.streak, date);
  const prev = next.moduleQuizzes[module.module_id];
  next.moduleQuizzes[module.module_id] = {
    bestPercentage: Math.max(prev?.bestPercentage ?? 0, result.percentage),
    lastPercentage: result.percentage,
    attempts: (prev?.attempts ?? 0) + 1,
    completed: Boolean(prev?.completed || result.passed),
    lastAt: date,
  };
  if (result.passed && !next.completedModules.includes(module.module_id)) {
    next.completedModules.push(module.module_id);
    next.completedModules.sort();
  }
  delete next.quizDrafts[module.module_id];
  const key = `learn:${module.module_id}`;
  const prevMastery = next.mastery[key] ?? { attempts: 0, weightedPoints: 0, maxPoints: 0 };
  next.mastery[key] = {
    attempts: prevMastery.attempts + 1,
    weightedPoints: prevMastery.weightedPoints + result.score,
    maxPoints: prevMastery.maxPoints + 1,
  };
  return refreshAchievements(next, date);
}

export function updateSettings(
  state: ProgressState,
  partial: Partial<ProgressState['settings']>,
): ProgressState {
  const next = structuredClone(state);
  next.settings = { ...next.settings, ...partial };
  return next;
}

export function markDailyComplete(
  state: ProgressState,
  args: { date: string; score: number; maxScore: number; percentage: number; passed: boolean },
): ProgressState {
  const next = structuredClone(state);
  const existing = next.daily[args.date];
  const wasCompleted = Boolean(existing?.completed);
  next.daily[args.date] = {
    completed: true,
    score: Math.max(existing?.score ?? 0, args.score),
    percentage: Math.max(existing?.percentage ?? 0, args.percentage),
  };
  next.streak = updateStreak(next.streak, args.date);
  if (args.passed && !wasCompleted) next.xp += 15;
  return refreshAchievements(next, args.date);
}

export function updateReviewOutcome(
  state: ProgressState,
  args: { taskId: string; caseId: string; succeeded: boolean; date: string },
): ProgressState {
  const next = structuredClone(state);
  next.review[args.taskId] = updateReviewItem(
    next.review[args.taskId],
    args.taskId,
    args.caseId,
    args.succeeded,
    args.date,
  );
  if (args.succeeded) next.xp += 5;
  return refreshAchievements(next, args.date);
}

/** Remembers where a session of several cases stopped; null when it is finished or dropped. */
export function setActiveSession(state: ProgressState, session: ActiveSession | null): ProgressState {
  return { ...state, activeSession: session };
}

/** Remembers the answers given so far; an empty draft is removed. */
export function saveQuizDraft(
  state: ProgressState,
  moduleId: string,
  answers: Record<string, string[]>,
): ProgressState {
  const { [moduleId]: _, ...others } = state.quizDrafts;
  const empty = Object.keys(answers).length === 0;
  return { ...state, quizDrafts: empty ? others : { ...others, [moduleId]: answers } };
}
