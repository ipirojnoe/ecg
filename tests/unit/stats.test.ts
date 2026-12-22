import { describe, expect, it } from 'vitest';
import {
  dailyHistory,
  defaultProgress,
  measurementAccuracy,
  recommendedSections,
  sectionMastery,
  type ProgressState,
} from '../../src/education/progress';

const mastered = (percentage: number, attempts: number) => ({
  weightedPoints: percentage,
  maxPoints: 100,
  attempts,
});
const withMastery = (mastery: ProgressState['mastery']): ProgressState => ({ ...defaultProgress(), mastery });

describe('mastery by sections', () => {
  it('puts the weakest first and leaves out quizzes and sections without points', () => {
    const progress = withMastery({
      I: mastered(90, 4),
      VIII: mastered(40, 3),
      X: { weightedPoints: 0, maxPoints: 0, attempts: 0 },
      'learn:L1-M1': mastered(10, 5),
    });
    expect(sectionMastery(progress)).toEqual([
      { key: 'VIII', percentage: 40, attempts: 3, weak: true },
      { key: 'I', percentage: 90, attempts: 4, weak: false },
    ]);
  });

  it('calls a section weak at 60% or less after three attempts', () => {
    const weak = (percentage: number, attempts: number) =>
      sectionMastery(withMastery({ I: mastered(percentage, attempts) }))[0].weak;
    expect(weak(60, 3)).toBe(true);
    expect(weak(61, 3)).toBe(false);
    expect(weak(0, 2)).toBe(false);
  });
});

describe('recommended sections', () => {
  it('are three weakest ones with enough attempts', () => {
    const progress = withMastery({
      I: mastered(80, 3),
      II: mastered(20, 2),
      III: mastered(70, 3),
      IV: mastered(50, 9),
      V: mastered(65, 3),
    });
    expect(recommendedSections(progress).map(({ key }) => key)).toEqual(['IV', 'V', 'III']);
  });

  it('never include a fully mastered section and are empty at the start', () => {
    expect(recommendedSections(withMastery({ I: mastered(100, 8) }))).toEqual([]);
    expect(recommendedSections(defaultProgress())).toEqual([]);
  });
});

describe('daily history', () => {
  it('ends today and fills the days without cases with zeros', () => {
    const progress = { ...defaultProgress(), dailyLog: { '2026-12-31': 2, '2026-11-01': 5 } };
    expect(dailyHistory(progress, '2027-01-01', 3)).toEqual([
      { date: '2026-12-30', solved: 0 },
      { date: '2026-12-31', solved: 2 },
      { date: '2027-01-01', solved: 0 },
    ]);
  });
});

describe('accuracy of measurements', () => {
  it('is the average absolute error; without measurements there is none', () => {
    const progress = {
      ...defaultProgress(),
      protocolStats: { pq_ms: { attempts: 4, absoluteErrorSum: 50 } },
    };
    expect(measurementAccuracy(progress, ['pq_ms', 'qt_ms'])).toEqual([
      { fieldId: 'pq_ms', attempts: 4, averageError: 12.5 },
      { fieldId: 'qt_ms', attempts: 0, averageError: null },
    ]);
  });
});
