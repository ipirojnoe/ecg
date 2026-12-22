import { describe, expect, it } from 'vitest';
import type { CaseGradeResult } from '../../src/education/grading';
import {
  defaultProgress,
  recordSession,
  type ActiveSession,
  type CaseAnswers,
  type SessionResult,
} from '../../src/education/progress';
import {
  newSessionId,
  sessionToOpen,
  sessionTotals,
  singleCaseSession,
  solvedCase,
  unfinishedSession,
} from '../../src/education/sessionResult';

const graded = (totalScore: number, maxScore = 100) =>
  ({
    totalScore,
    maxScore,
    percentage: (totalScore / maxScore) * 100,
    passedFlag: totalScore >= 70,
  }) as CaseGradeResult;
const answers: CaseAnswers = { tasks: {}, protocol: null };
const solved = (...scores: number[]) => scores.map((score, i) => solvedCase(`c${i}`, graded(score), answers));
const session = (mode: ActiveSession['mode'], date: string, ...scores: number[]): ActiveSession => ({
  mode,
  date,
  caseIds: ['c0', 'c1', 'c2'],
  solved: solved(...scores),
});

describe('session totals', () => {
  it('adds up the points and rounds the percentage to one decimal', () => {
    expect(sessionTotals(solved(100, 50, 50))).toEqual({
      score: 200,
      maxScore: 300,
      percentage: 66.7,
      passed: false,
    });
  });

  it('passes from exactly 70% and handles an empty session', () => {
    expect(sessionTotals(solved(70, 70)).passed).toBe(true);
    expect(sessionTotals(solved(69.9)).passed).toBe(false);
    expect(sessionTotals([])).toEqual({ score: 0, maxScore: 0, percentage: 0, passed: false });
  });

  it('describes one solved case for the history', () => {
    const history = [1, 2, 3].map((n) => ({ id: `shift-2026-12-18-${n}-3` }));
    expect(singleCaseSession('review', 'case-x', '2026-12-19', history, graded(80))).toEqual({
      id: 'review-case-x-2026-12-19-4',
      mode: 'review',
      date: '2026-12-19',
      caseIds: ['case-x'],
      score: 80,
      maxScore: 100,
      percentage: 80,
      passed: true,
    });
  });
});

describe('session ids', () => {
  const entry = (id: string): SessionResult => ({
    id,
    mode: 'shift',
    date: '2026-12-01',
    caseIds: ['c0'],
    score: 80,
    maxScore: 100,
    percentage: 80,
    passed: true,
  });

  it('keep every new session in the full history of 30: two shifts on one day, one case solved twice', () => {
    let progress = defaultProgress();
    for (let i = 1; i <= 30; i++) progress = recordSession(progress, entry(`old-${i}`));
    const shift = (sessions: SessionResult[]) =>
      entry(newSessionId(sessions, (n) => `shift-2026-12-20-${n}-3`));
    const first = shift(progress.sessions);
    progress = recordSession(progress, first);
    const second = shift(progress.sessions);
    progress = recordSession(progress, second);
    const once = singleCaseSession('free', 'case-x', '2026-12-20', progress.sessions, graded(80));
    progress = recordSession(progress, once);
    const twice = singleCaseSession('free', 'case-x', '2026-12-20', progress.sessions, graded(90));
    progress = recordSession(progress, twice);

    expect(new Set([first.id, second.id, once.id, twice.id]).size).toBe(4);
    expect(progress.sessions).toHaveLength(30);
    expect(progress.sessions.slice(0, 4).map((s) => s.id)).toEqual([twice.id, once.id, second.id, first.id]);
  });

  it('numbers by the length of the history while it is not full', () => {
    expect(newSessionId([{ id: 'a' }, { id: 'b' }], (n) => `exam-${n}`)).toBe('exam-3');
  });
});

describe('saved session', () => {
  const TODAY = '2026-12-20';
  const YESTERDAY = '2026-12-19';

  it('keeps the result of a case together with the answers', () => {
    expect(solvedCase('c0', graded(80), answers)).toEqual({
      caseId: 'c0',
      score: 80,
      maxScore: 100,
      percentage: 80,
      passed: true,
      answers,
    });
  });

  it('is continued until its last case is solved', () => {
    const exam = session('exam', YESTERDAY, 100);
    expect(unfinishedSession(exam, TODAY)).toBe(exam);
    expect(sessionToOpen(exam, 'exam', TODAY)).toBe(exam);
    expect(unfinishedSession(session('exam', TODAY, 1, 2, 3), TODAY)).toBeNull();
    expect(unfinishedSession(null, TODAY)).toBeNull();
  });

  it('does not open in another mode', () => {
    expect(sessionToOpen(session('exam', TODAY, 100), 'shift', TODAY)).toBeNull();
    expect(sessionToOpen(null, 'exam', TODAY)).toBeNull();
  });

  it('gives way to the new daily set on the next day', () => {
    expect(unfinishedSession(session('daily', YESTERDAY, 100), TODAY)).toBeNull();
    expect(sessionToOpen(session('daily', YESTERDAY, 100), 'daily', TODAY)).toBeNull();
    const today = session('daily', TODAY, 100);
    expect(sessionToOpen(today, 'daily', TODAY)).toBe(today);
  });

  it('shows the result of the daily set and of the exam until the end of the day', () => {
    for (const mode of ['daily', 'exam'] as const) {
      const done = session(mode, TODAY, 1, 2, 3);
      expect(sessionToOpen(done, mode, TODAY)).toBe(done);
      expect(sessionToOpen(session(mode, YESTERDAY, 1, 2, 3), mode, TODAY)).toBeNull();
    }
    expect(sessionToOpen(session('shift', TODAY, 1, 2, 3), 'shift', TODAY)).toBeNull();
  });
});
