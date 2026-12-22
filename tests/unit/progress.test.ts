import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  ACHIEVEMENT_DEFINITIONS,
  adaptiveDifficulty,
  addDays,
  applyCaseResult,
  applyQuizResult,
  averageMastery,
  casesSolvedOn,
  dailyCasesForDate,
  defaultProgress,
  dueReviewItems,
  levelFromXp,
  markDailyComplete,
  masteryPercentage,
  recommendCases,
  recordSession,
  selectCasesForMode,
  todayIso,
  updateReviewItem,
  updateReviewOutcome,
  updateSettings,
  updateStreak,
  xpForCaseResult,
  xpForQuizResult,
  xpToNextLevel,
} from '../../src/education/progress';
import { MAX_PROGRESS_BYTES, parseProgress, serializeProgress } from '../../src/education/progressMigration';
import { progressWithoutReading } from '../../src/education/progressSave';
import {
  loadProgress,
  PROGRESS_KEY_V1,
  PROGRESS_KEY_V2,
  saveProgress,
} from '../../src/education/progressStorage';
import { gradeCase, gradeQuiz } from '../../src/education/grading';
import { CaseIndexSchema, CaseSchema, CurriculumSchema, type ClinicalCase } from '../../src/medical/schemas';

const ROOT = process.cwd();
const loadCase = (id: string): ClinicalCase =>
  CaseSchema.parse(JSON.parse(readFileSync(join(ROOT, 'public/data/cases', `${id}.json`), 'utf8')));
const caseIndex = CaseIndexSchema.parse(
  JSON.parse(readFileSync(join(ROOT, 'public/data/cases/index.json'), 'utf8')),
);
const curriculum = CurriculumSchema.parse(
  JSON.parse(readFileSync(join(ROOT, 'public/data/lessons/curriculum.json'), 'utf8')),
);

function correctResponses(caseDoc: ClinicalCase) {
  const responses: Record<string, any> = {};
  for (const t of caseDoc.tasks) {
    if (t.type === 'multi_select') responses[t.task_id] = { selected: [...(t.correct_ids ?? [])] };
    else if (t.type === 'grouped_select') {
      responses[t.task_id] = {
        groups: Object.fromEntries((t.groups ?? []).map((g) => [g.id, [...g.correct_ids]])),
      };
    } else if (t.type === 'numeric') responses[t.task_id] = { numeric: t.answer!.value };
  }
  return responses;
}

describe('progress model', () => {
  it('has a default state with version and settings', () => {
    const s = defaultProgress();
    expect(s.version).toBe(2);
    expect(s.xp).toBe(0);
    expect(s.settings.theme).toBe('system');
    expect(s.settings.defaultSpeed).toBe(25);
    expect(s.settings.defaultGain).toBe(10);
    expect(ACHIEVEMENT_DEFINITIONS.length).toBeGreaterThanOrEqual(10);
  });

  it('computes levels and XP progression', () => {
    expect(levelFromXp(0)).toMatchObject({ level: 1, intoLevel: 0, need: 100 });
    expect(levelFromXp(99).level).toBe(1);
    expect(levelFromXp(100).level).toBe(2);
    expect(levelFromXp(100).intoLevel).toBe(0);
    expect(levelFromXp(249).level).toBe(2);
    expect(levelFromXp(250).level).toBe(3);
    expect(xpToNextLevel(1)).toBe(100);
    expect(xpToNextLevel(3)).toBe(200);
    expect(levelFromXp(-50).level).toBe(1);
    expect(levelFromXp(Number.NaN).level).toBe(1);
  });

  it('updates streaks across same day, consecutive day and gaps', () => {
    const base = { current: 0, best: 0, lastActiveDate: null };
    const d1 = updateStreak(base, '2026-12-16');
    expect(d1).toEqual({ current: 1, best: 1, lastActiveDate: '2026-12-16' });
    const same = updateStreak(d1, '2026-12-16');
    expect(same.current).toBe(1);
    const d2 = updateStreak(d1, '2026-12-17');
    expect(d2).toEqual({ current: 2, best: 2, lastActiveDate: '2026-12-17' });
    const gap = updateStreak(d2, '2026-12-20');
    expect(gap).toEqual({ current: 1, best: 2, lastActiveDate: '2026-12-20' });
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(() => addDays('bad', 1)).toThrow();
  });

  it('schedules spaced repetition on failure and success', () => {
    const failed = updateReviewItem(undefined, 'task-1', 'case-1', false, '2026-12-16');
    expect(failed.dueDate).toBe('2026-12-16');
    expect(failed.lapses).toBe(1);
    expect(failed.repetitions).toBe(0);
    expect(failed.ease).toBeCloseTo(2.3, 2);
    const success1 = updateReviewItem(failed, 'task-1', 'case-1', true, '2026-12-16');
    expect(success1.dueDate).toBe('2026-12-17');
    expect(success1.intervalDays).toBe(1);
    expect(success1.repetitions).toBe(1);
    const success2 = updateReviewItem(success1, 'task-1', 'case-1', true, '2026-12-17');
    expect(success2.dueDate).toBe('2026-12-20');
    expect(success2.intervalDays).toBe(3);
    const success3 = updateReviewItem(success2, 'task-1', 'case-1', true, '2026-12-20');
    expect(success3.intervalDays).toBe(7);
    let item = success3;
    for (const expected of [14, 30, 60, 60]) {
      item = updateReviewItem(item, 'task-1', 'case-1', true, item.dueDate);
      expect(item.intervalDays).toBe(expected);
    }
    const lapsed = updateReviewItem(item, 'task-1', 'case-1', false, '2027-03-01');
    expect(lapsed.lapses).toBe(2);
    expect(lapsed.repetitions).toBe(0);
    expect(lapsed.dueDate).toBe('2027-03-01');
  });

  it('records a correct case result: XP, stats, mastery, achievements, review-free', () => {
    const caseDoc = loadCase('case-ludb-1');
    const result = gradeCase(caseDoc, correctResponses(caseDoc));
    const next = applyCaseResult(defaultProgress(), { caseDoc, result, mode: 'free', date: '2026-12-16' });
    expect(next.xp).toBe(xpForCaseResult(result));
    expect(next.streak.current).toBe(1);
    expect(next.cases[caseDoc.case_id]).toMatchObject({
      attempts: 1,
      bestScore: 100,
      passed: true,
      lastMode: 'free',
    });
    expect(next.datasetsPracticed).toEqual(['ludb']);
    expect(Object.keys(next.taskStats)).toHaveLength(caseDoc.tasks.length);
    expect(Object.keys(next.review)).toHaveLength(0);
    expect(next.achievements['first-case']).toBe('2026-12-16');
    expect(next.achievements['first-pass']).toBe('2026-12-16');
    expect(next.achievements['perfect-case']).toBe('2026-12-16');
    expect(masteryPercentage(next.mastery['I'])).toBe(100);
    expect(averageMastery(next)).toBe(100);
    expect(adaptiveDifficulty(next)).toBe(3);
  });

  it('records a failed case result and creates due review items; review outcome resolves them', () => {
    const caseDoc = loadCase('case-ludb-1');
    const result = gradeCase(caseDoc, {});
    let next = applyCaseResult(defaultProgress(), { caseDoc, result, mode: 'free', date: '2026-12-16' });
    expect(next.cases[caseDoc.case_id].passed).toBe(false);
    expect(Object.keys(next.review)).toHaveLength(caseDoc.tasks.length);
    expect(dueReviewItems(next, '2026-12-16')).toHaveLength(caseDoc.tasks.length);
    expect(dueReviewItems(next, '2026-12-15')).toHaveLength(0);
    const taskId = caseDoc.tasks[0].task_id;
    const resolved = updateReviewOutcome(next, {
      taskId,
      caseId: caseDoc.case_id,
      succeeded: true,
      date: '2026-12-16',
    });
    expect(resolved.review[taskId].dueDate).toBe('2026-12-17');
    expect(resolved.xp).toBe(next.xp + 5);
    expect(dueReviewItems(resolved, '2026-12-16')).toHaveLength(caseDoc.tasks.length - 1);
    next = applyCaseResult(resolved, { caseDoc, result, mode: 'review', date: '2026-12-16' });
    expect(next.cases[caseDoc.case_id].attempts).toBe(2);
    expect(next.achievements['review-clean']).toBeUndefined();
    const passedAgain = gradeCase(caseDoc, correctResponses(caseDoc));
    const recovered = applyCaseResult(resolved, {
      caseDoc,
      result: passedAgain,
      mode: 'review',
      date: '2026-12-16',
    });
    expect(recovered.achievements['review-clean']).toBe('2026-12-16');
  });

  it('partial credit is reflected in mastery and XP; hints reduce XP', () => {
    const caseDoc = loadCase('case-ludb-83');
    const partial = gradeCase(caseDoc, {});
    expect(partial.totalScore).toBe(0);
    const full = gradeCase(caseDoc, correctResponses(caseDoc));
    expect(xpForCaseResult(full, 2)).toBeLessThan(xpForCaseResult(full, 0));
    expect(xpForCaseResult(full, 20)).toBeGreaterThanOrEqual(5);
    const next = applyCaseResult(defaultProgress(), {
      caseDoc,
      result: full,
      mode: 'detective',
      date: '2026-12-16',
      hintsUsed: 1,
    });
    expect(next.xp).toBe(xpForCaseResult(full, 1));
  });

  it('applies quiz results, module completion and XP', () => {
    const module = curriculum.modules[0];
    const answers: Record<string, string[]> = {};
    for (const q of module.quiz) answers[q.question_id] = [...q.correct_ids];
    const quiz = gradeQuiz(module, answers);
    const next = applyQuizResult(defaultProgress(), { module, result: quiz, date: '2026-12-16' });
    expect(next.xp).toBe(xpForQuizResult(quiz));
    expect(next.completedModules).toContain(module.module_id);
    expect(next.moduleQuizzes[module.module_id]).toMatchObject({
      bestPercentage: 100,
      completed: true,
      attempts: 1,
    });
    expect(next.achievements['quiz-master']).toBe('2026-12-16');
    expect(next.mastery[`learn:${module.module_id}`].maxPoints).toBe(1);
    const failedQuiz = { ...quiz, percentage: 20, score: 0.2, passed: false };
    const failed = applyQuizResult(defaultProgress(), { module, result: failedQuiz, date: '2026-12-16' });
    expect(failed.completedModules).not.toContain(module.module_id);
    expect(failed.achievements['quiz-master']).toBeUndefined();
  });

  it('handles daily completion, sessions and exam/shift achievements', () => {
    let state = defaultProgress();
    state = markDailyComplete(state, {
      date: '2026-12-16',
      score: 80,
      maxScore: 100,
      percentage: 80,
      passed: true,
    });
    expect(state.daily['2026-12-16'].completed).toBe(true);
    expect(state.xp).toBe(15);
    expect(state.streak.current).toBe(1);
    expect(state.achievements['daily-done']).toBe('2026-12-16');
    state = recordSession(state, {
      id: 'exam-1',
      mode: 'exam',
      date: '2026-12-16',
      caseIds: ['case-1'],
      score: 80,
      maxScore: 100,
      percentage: 80,
      passed: true,
    });
    expect(state.sessions).toHaveLength(1);
    expect(state.achievements['exam-pass']).toBe('2026-12-16');
    state = recordSession(state, {
      id: 'shift-1',
      mode: 'shift',
      date: '2026-12-16',
      caseIds: ['case-1'],
      score: 70,
      maxScore: 100,
      percentage: 70,
      passed: true,
    });
    expect(state.achievements['shift-complete']).toBe('2026-12-16');
    state = recordSession(state, {
      id: 'exam-1',
      mode: 'exam',
      date: '2026-12-16',
      caseIds: ['case-1'],
      score: 90,
      maxScore: 100,
      percentage: 90,
      passed: true,
    });
    expect(state.sessions.filter((s) => s.id === 'exam-1')).toHaveLength(1);
  });

  it('selects daily cases deterministically and changes with date', () => {
    const cases = caseIndex.cases;
    const a = dailyCasesForDate(cases, '2026-12-16', 3);
    const b = dailyCasesForDate(cases, '2026-12-16', 3);
    const c = dailyCasesForDate(cases, '2026-12-17', 3);
    expect(a.map((x) => x.case_id)).toEqual(b.map((x) => x.case_id));
    expect(a).toHaveLength(3);
    expect(a.map((x) => x.case_id)).not.toEqual(c.map((x) => x.case_id));
    expect(dailyCasesForDate(cases, '2026-12-16', 100).length).toBeLessThanOrEqual(cases.length);
  });

  it('selects cases for modes deterministically and respects review due items', () => {
    const cases = caseIndex.cases;
    const state = defaultProgress();
    const shift1 = selectCasesForMode('shift', cases, state, '2026-12-16', 3);
    const shift2 = selectCasesForMode('shift', cases, state, '2026-12-16', 3);
    expect(shift1.map((c) => c.case_id)).toEqual(shift2.map((c) => c.case_id));
    expect(shift1).toHaveLength(3);
    const exam = selectCasesForMode('exam', cases, state, '2026-12-16', 3);
    expect(exam).toHaveLength(3);
    expect(new Set(exam.map((c) => c.case_id)).size).toBe(3);
    expect(selectCasesForMode('review', cases, state, '2026-12-16', 3)).toEqual([]);
    const caseDoc = loadCase('case-ludb-1');
    const failed = applyCaseResult(state, {
      caseDoc,
      result: gradeCase(caseDoc, {}),
      mode: 'free',
      date: '2026-12-16',
    });
    const review = selectCasesForMode('review', cases, failed, '2026-12-16', 3);
    expect(review.map((c) => c.case_id)).toEqual([caseDoc.case_id]);
    const detective = selectCasesForMode('detective', cases, state, '2026-12-16', 3);
    expect(detective).toHaveLength(3);
    const daily = selectCasesForMode('daily', cases, state, '2026-12-16', 3);
    expect(daily).toHaveLength(3);
  });

  it('recommends weak/unseen/due cases and adapts difficulty', () => {
    const cases = caseIndex.cases;
    const state = defaultProgress();
    expect(adaptiveDifficulty(state)).toBe(1);
    const recs = recommendCases(state, cases, 3);
    expect(recs).toHaveLength(3);
    const again = recommendCases(state, cases, 3);
    expect(recs.map((r) => r.case_id)).toEqual(again.map((r) => r.case_id));
    const caseDoc = loadCase('case-ludb-1');
    const failed = applyCaseResult(state, {
      caseDoc,
      result: gradeCase(caseDoc, {}),
      mode: 'free',
      date: todayIso(),
    });
    const recsWithDue = recommendCases(failed, cases, 3);
    expect(recsWithDue[0].case_id).toBe(caseDoc.case_id);
    const full = gradeCase(caseDoc, correctResponses(caseDoc));
    const mastered = applyCaseResult(state, { caseDoc, result: full, mode: 'free', date: todayIso() });
    expect(adaptiveDifficulty(mastered)).toBe(3);
  });

  it('rejects calendar-invalid dates on import and keeps streak updates safe', () => {
    const state = defaultProgress();
    const badStreak = { ...state, streak: { ...state.streak, lastActiveDate: '2026-13-45' } };
    expect(parseProgress(JSON.stringify(badStreak)).ok).toBe(false);
    const badLeap = { ...state, streak: { ...state.streak, lastActiveDate: '2026-02-30' } };
    expect(parseProgress(JSON.stringify(badLeap)).ok).toBe(false);
    const reviewBad = {
      ...state,
      review: {
        t1: {
          taskId: 't1',
          caseId: 'case-ludb-1',
          dueDate: '2026-99-99',
          intervalDays: 1,
          ease: 2.5,
          repetitions: 1,
          lapses: 0,
          lastReviewedDate: '2026-02-30',
        },
      },
    };
    expect(parseProgress(JSON.stringify(reviewBad)).ok).toBe(false);
    const sessionBad = {
      ...state,
      sessions: [
        {
          id: 's1',
          mode: 'free',
          date: '2026-13-01',
          caseIds: [],
          score: 0,
          maxScore: 100,
          percentage: 0,
          passed: false,
        },
      ],
    };
    expect(parseProgress(JSON.stringify(sessionBad)).ok).toBe(false);
    expect(() => addDays('2026-13-45', 1)).toThrow();
    expect(addDays('2026-02-28', 1)).toBe('2026-03-01');
    // A malformed in-memory streak must not crash reducers.
    expect(() =>
      updateStreak({ current: 2, best: 2, lastActiveDate: '2026-13-45' }, '2026-12-17'),
    ).not.toThrow();
  });

  it('awards daily challenge XP only once and preserves best score on replay', () => {
    const state = defaultProgress();
    const first = markDailyComplete(state, {
      date: '2026-12-17',
      score: 60,
      maxScore: 100,
      percentage: 60,
      passed: true,
    });
    expect(first.xp).toBe(15);
    expect(first.daily['2026-12-17']).toEqual({ completed: true, score: 60, percentage: 60 });
    const replay = markDailyComplete(first, {
      date: '2026-12-17',
      score: 80,
      maxScore: 100,
      percentage: 80,
      passed: true,
    });
    expect(replay.xp).toBe(15);
    expect(replay.daily['2026-12-17']).toEqual({ completed: true, score: 80, percentage: 80 });
    const lower = markDailyComplete(replay, {
      date: '2026-12-17',
      score: 20,
      maxScore: 100,
      percentage: 20,
      passed: false,
    });
    expect(lower.xp).toBe(15);
    expect(lower.daily['2026-12-17']).toEqual({ completed: true, score: 80, percentage: 80 });
  });

  it('updates settings immutably', () => {
    const s = defaultProgress();
    const next = updateSettings(s, {
      theme: 'dark',
      defaultSpeed: 50,
      defaultGain: 20,
      reduceMotion: true,
      screenCalibrationPxPerMm: 4.5,
    });
    expect(next.settings).toMatchObject({
      theme: 'dark',
      defaultSpeed: 50,
      defaultGain: 20,
      reduceMotion: true,
      screenCalibrationPxPerMm: 4.5,
    });
    expect(s.settings.theme).toBe('system');
  });

  it('serializes and parses progress safely with strict validation', () => {
    const state = defaultProgress();
    const raw = serializeProgress(state);
    const parsed = parseProgress(raw);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(serializeProgress(parsed.progress)).toBe(raw);
    }
    expect(parseProgress('not json').ok).toBe(false);
    expect(parseProgress('{}').ok).toBe(false);
    expect(parseProgress(JSON.stringify({ ...state, version: 3 })).ok).toBe(false);
    expect(parseProgress(JSON.stringify({ ...state, extra: true })).ok).toBe(false);
    expect(parseProgress(JSON.stringify({ ...state, xp: -5 })).ok).toBe(false);
    expect(parseProgress(JSON.stringify({ ...state, xp: 1.5 })).ok).toBe(false);
    expect(
      parseProgress(JSON.stringify({ ...state, settings: { ...state.settings, defaultSpeed: 33 } })).ok,
    ).toBe(false);
    expect(parseProgress('{"__proto__":{"polluted":true}}').ok).toBe(false);
    expect(parseProgress(`{"constructor":{"prototype":{"polluted":true}}}`).ok).toBe(false);
    expect(parseProgress('x'.repeat(MAX_PROGRESS_BYTES + 1)).ok).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it('property: parse(serialize(state)) roundtrips for default state and exported snapshots', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 100000 }),
        fc.integer({ min: 0, max: 100 }),
        fc.constantFrom('light', 'dark', 'system'),
        (xp, streak, theme) => {
          const state = defaultProgress();
          state.xp = xp;
          state.streak.current = streak;
          state.streak.best = streak;
          state.settings.theme = theme;
          const raw = serializeProgress(state);
          const parsed = parseProgress(raw);
          expect(parsed.ok).toBe(true);
          if (parsed.ok) expect(serializeProgress(parsed.progress)).toBe(raw);
        },
      ),
      { numRuns: 60 },
    );
  });

  it('loads from storage safely, including corrupt storage and quota failures', () => {
    const state = defaultProgress();
    state.xp = 42;
    const memory: Record<string, string> = {};
    const storage = {
      getItem: (key: string) => memory[key] ?? null,
      setItem: (key: string, value: string) => {
        memory[key] = value;
      },
    };
    expect(saveProgress(storage, state).ok).toBe(true);
    expect(memory[PROGRESS_KEY_V2]).toBe(serializeProgress(state));
    expect(loadProgress(storage)).toMatchObject({ progress: { xp: 42 }, warnings: [] });
    memory[PROGRESS_KEY_V2] = '{bad json';
    expect(loadProgress(storage)).toMatchObject({ progress: { xp: 0 }, warnings: ['damaged'] });
    const throwingStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('quota');
      },
    };
    // The app warns the student in these cases, so both functions report them instead of hiding.
    expect(saveProgress(throwingStorage, state).ok).toBe(false);
    expect(saveProgress(null, state).ok).toBe(false);
    expect(loadProgress(throwingStorage)).toMatchObject({ progress: { xp: 0 }, warnings: ['blocked'] });
    expect(loadProgress(null)).toMatchObject({ progress: { xp: 0 }, warnings: ['blocked'] });
  });

  it('starts at once only when there is nothing to read', () => {
    const storageWith = (stored: Record<string, string>) => ({
      getItem: (key: string) => stored[key] ?? null,
    });
    expect(progressWithoutReading(storageWith({}))).toEqual({ progress: defaultProgress(), warnings: [] });
    // Stored text, even damaged or of the old version, has to go through `loadProgress`.
    expect(progressWithoutReading(storageWith({ [PROGRESS_KEY_V2]: '{bad json' }))).toBeNull();
    expect(progressWithoutReading(storageWith({ [PROGRESS_KEY_V1]: '{}' }))).toBeNull();
    expect(progressWithoutReading(null)).toMatchObject({ warnings: ['blocked'] });
    const refused = () => {
      throw new Error('blocked');
    };
    expect(progressWithoutReading({ getItem: refused })).toMatchObject({ warnings: ['blocked'] });
  });

  it('imports version 1, exports version 2 and keeps the limits for both', () => {
    const v1 = JSON.parse(readFileSync(join(ROOT, 'acceptance/ts/fixtures/progress-v1.json'), 'utf8'));
    const imported = parseProgress(JSON.stringify(v1));
    if (!imported.ok) throw new Error(imported.error);
    expect(imported.migratedFrom).toBe(1);
    expect(imported.progress.cases).toEqual(v1.cases);
    expect(imported.progress.dailyLog).toEqual({ '2026-12-14': 1, '2026-12-15': 1 });
    const again = parseProgress(serializeProgress(imported.progress));
    expect(again).toMatchObject({ ok: true, migratedFrom: 2, progress: imported.progress });

    const v2 = defaultProgress();
    const invalid = [
      { ...v1, dailyLog: {} },
      { ...v2, settings: { ...v2.settings, dailyGoal: 11 } },
      { ...v2, settings: { ...v2.settings, interpretationMode: 'fast' } },
      { ...v2, dailyLog: { '2026-02-31': 1 } },
      { ...v2, protocolStats: { pq_ms: { attempts: 1, absoluteErrorSum: -1 } } },
    ];
    for (const data of invalid) expect(parseProgress(JSON.stringify(data)).ok).toBe(false);
    const nested = JSON.stringify(v2).replace('"cases":{}', '"cases":{"__proto__":{"attempts":1}}');
    expect(parseProgress(nested)).toEqual({ ok: false, error: 'Обнаружены запрещённые ключи' });
    const huge = JSON.stringify({ ...v1, completedModules: ['x'.repeat(MAX_PROGRESS_BYTES)] });
    expect(parseProgress(huge)).toEqual({ ok: false, error: 'Файл прогресса слишком большой' });
  });

  it('counts different cases per day and sums up the measurement errors', () => {
    const caseDoc = loadCase('case-ludb-1');
    const result = gradeCase(caseDoc, {});
    const solve = (state: ReturnType<typeof defaultProgress>, date: string, absoluteError: number) =>
      applyCaseResult(state, {
        caseDoc,
        result,
        mode: 'free',
        date,
        measurements: [{ fieldId: 'pq_ms', absoluteError }],
      });
    let state = solve(defaultProgress(), '2026-12-18', 10);
    state = solve(state, '2026-12-18', 20);
    state = solve(state, '2026-12-19', 6);
    expect(state.dailyLog).toEqual({ '2026-12-18': 1, '2026-12-19': 1 });
    expect(casesSolvedOn(state, '2026-12-19')).toBe(1);
    expect(casesSolvedOn(state, '2026-12-20')).toBe(0);
    expect(state.protocolStats).toEqual({ pq_ms: { attempts: 3, absoluteErrorSum: 36 } });
  });

  it('stores the result of a stepwise case out of 100', () => {
    const caseDoc = loadCase('case-ludb-1');
    const result = { ...gradeCase(caseDoc, correctResponses(caseDoc)), totalScore: 150, maxScore: 180 };
    const next = applyCaseResult(defaultProgress(), { caseDoc, result, mode: 'free', date: '2026-12-19' });
    expect(next.cases[caseDoc.case_id].bestScore).toBe(83.3);
    expect(next.achievements['perfect-case']).toBeUndefined();
    expect(next.xp).toBe(120);
  });

  it('property: XP is monotonic and level is positive', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 100000 }), fc.integer({ min: 0, max: 10000 }), (xp, gain) => {
        const a = levelFromXp(xp);
        const b = levelFromXp(xp + gain);
        expect(a.level).toBeGreaterThanOrEqual(1);
        expect(b.level).toBeGreaterThanOrEqual(a.level);
        expect(a.progress).toBeGreaterThanOrEqual(0);
        expect(a.progress).toBeLessThanOrEqual(1);
      }),
      { numRuns: 100 },
    );
  });
});
