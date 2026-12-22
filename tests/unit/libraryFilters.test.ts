import { describe, expect, it } from 'vitest';
import { defaultProgress, type ProgressState } from '../../src/education/progress';
import type { CaseIndexEntry, LessonModule } from '../../src/medical/schemas';
import { filtersQuery, findCases, readFilters } from '../../src/pages/library/filters';

const entry = (number: number, over: Partial<CaseIndexEntry> = {}) =>
  ({
    case_id: `c${number}`,
    title: `ЭКГ № ${String(number).padStart(3, '0')}`,
    display_number: number,
    difficulty: 1,
    n_leads: 12,
    has_measurements: false,
    sections: ['I'],
    normalized_taxonomy_ids: ['DX-001'],
    ...over,
  }) as CaseIndexEntry;
const CASES = [
  entry(42, {
    difficulty: 3,
    has_measurements: true,
    sections: ['VIII'],
    normalized_taxonomy_ids: ['DX-070'],
  }),
  entry(7, { difficulty: 2, n_leads: 2 }),
  entry(142, { sections: [] }),
];
const solvedCase = (passed: boolean) => ({
  attempts: 1,
  bestScore: 50,
  lastScore: 50,
  passed,
  lastMode: 'free' as const,
  lastAt: '2026-12-20',
});
const progress: ProgressState = {
  ...defaultProgress(),
  cases: { c42: solvedCase(true), c7: solvedCase(false) },
};
const find = (query: string, module?: LessonModule) =>
  findCases(CASES, readFilters(new URLSearchParams(query)), progress, module).map((c) => c.display_number);

describe('filters of the library', () => {
  it.each([
    ['', [7, 42, 142]],
    ['q=42', [42, 142]],
    ['q=042', [42]],
    ['q=ЭКГ № 007', [7]],
    ['q=инфаркт', []],
    ['difficulty=3', [42]],
    ['leads=12', [42, 142]],
    ['leads=1-2', [7]],
    ['measurements=1', [42]],
    ['status=new', [142]],
    ['status=errors', [7]],
    ['status=solved', [42]],
    ['section=VIII', [42]],
    ['section=measurement', [142]],
    ['topic=DX-070', [42]],
    ['leads=12&status=new', [142]],
  ])('%s', (query, expected) => {
    expect(find(query)).toEqual(expected);
  });

  it('sort by number, difficulty or with the unsolved first', () => {
    expect(find('sort=number')).toEqual([7, 42, 142]);
    expect(find('sort=difficulty')).toEqual([142, 7, 42]);
    expect(find('sort=new')).toEqual([142, 7, 42]);
  });

  it('keep the records of a module: its practice and its examples', () => {
    const module = { practice_case_ids: ['c7'], examples: [{ case_id: 'c142' }] } as unknown as LessonModule;
    expect(find('module=L1-M1', module)).toEqual([7, 142]);
  });

  it('ignore unknown values and write only the chosen ones to the address', () => {
    expect(find('difficulty=9&leads=x&status=?&sort=title')).toEqual([7, 42, 142]);
    const query = { difficulty: '2', q: '7' };
    expect(filtersQuery(readFilters(new URLSearchParams(query)))).toEqual(query);
  });
});
