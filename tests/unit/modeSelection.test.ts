import { describe, expect, it } from 'vitest';
import type { CaseIndexEntry } from '../../src/medical/schemas';
import { defaultProgress, selectCasesForMode, type GameModeId } from '../../src/education/progress';

const DATE = '2026-12-19';
const SECTIONS = ['I', 'II', 'VII', 'IX'];

/** Only the fields the rules of the modes look at; not medical data. */
const cases = Array.from({ length: 40 }, (_, i) => ({
  case_id: `case-${String(i + 1).padStart(2, '0')}`,
  difficulty: (i % 3) + 1,
  sections: i % 5 === 0 ? [] : [SECTIONS[i % 4]],
})) as unknown as CaseIndexEntry[];

function practised() {
  const progress = defaultProgress();
  for (const n of ['02', '05', '09', '14'])
    progress.cases[`case-${n}`] = {
      attempts: 1,
      bestScore: 60,
      lastScore: 60,
      passed: false,
      lastMode: 'free',
      lastAt: '2026-12-18',
    };
  progress.mastery = {
    I: { attempts: 4, weightedPoints: 200, maxPoints: 400 },
    IX: { attempts: 2, weightedPoints: 180, maxPoints: 200 },
  };
  const review = (caseId: string, dueDate: string) => ({
    taskId: `${caseId}-diagnosis`,
    caseId,
    dueDate,
    intervalDays: 1,
    ease: 2.3,
    repetitions: 1,
    lapses: 1,
    lastReviewedDate: '2026-12-18',
  });
  progress.review = {
    a: review('case-09', '2026-12-19'),
    b: review('case-02', '2026-12-18'),
    c: review('case-05', '2026-12-25'),
  };
  return progress;
}

const ids = (mode: GameModeId, limit?: number) =>
  selectCasesForMode(mode, cases, practised(), DATE, limit).map((c) => c.case_id);

// The expected lists were produced by src/education/progress.ts before it was split into modules (T7.3):
// the rules PF-12…PF-18 of the modes must not change.
describe('choice of cases by mode', () => {
  it.each<[GameModeId, number, string[]]>([
    ['daily', 3, ['case-03', 'case-01', 'case-15']],
    ['review', 3, ['case-02', 'case-09']],
    ['shift', 3, ['case-17', 'case-11', 'case-38']],
    ['exam', 3, ['case-24', 'case-26', 'case-27']],
    ['detective', 5, ['case-03', 'case-01', 'case-06', 'case-07', 'case-04']],
    ['free', 5, ['case-08', 'case-11', 'case-38', 'case-17', 'case-35']],
  ])('%s', (mode, limit, expected) => {
    expect(ids(mode, limit)).toEqual(expected);
  });

  it('has nothing to choose from an empty library', () => {
    expect(selectCasesForMode('shift', [], practised(), DATE)).toEqual([]);
  });
});
