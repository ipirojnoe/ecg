import type { ProgressState } from '../../education/progress';
import type { CaseIndexEntry, LessonModule } from '../../medical/schemas';

/** Filters of the library. Every value stands in the address, so a link or «Back» restores the same list. */
export const FILTER_KEYS = [
  'q',
  'difficulty',
  'leads',
  'measurements',
  'status',
  'section',
  'topic',
  'module',
  'sort',
] as const;
export type FilterKey = (typeof FILTER_KEYS)[number];
/** An empty string means «any». */
export type Filters = Record<FilterKey, string>;

export const CASE_STATUSES = ['new', 'errors', 'solved'] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];
export const SORTS = ['number', 'difficulty', 'new'] as const;

const ALLOWED: Partial<Record<FilterKey, readonly string[]>> = {
  difficulty: ['1', '2', '3'],
  leads: ['12', '1-2'],
  measurements: ['1'],
  status: CASE_STATUSES,
  sort: SORTS,
};

/** Unknown values of a wrong or old link are ignored. */
export function readFilters(query: URLSearchParams): Filters {
  const entries = FILTER_KEYS.map((key) => {
    const value = query.get(key) ?? '';
    const allowed = ALLOWED[key];
    return [key, !allowed || allowed.includes(value) ? value : ''];
  });
  return Object.fromEntries(entries) as Filters;
}

/** Only the chosen filters: the address of the whole library stays short. */
export const filtersQuery = (filters: Filters): Record<string, string> =>
  Object.fromEntries(Object.entries(filters).filter(([, value]) => value !== ''));

export function caseStatus(progress: ProgressState, caseId: string): CaseStatus {
  const result = progress.cases[caseId];
  if (!result) return 'new';
  return result.passed ? 'solved' : 'errors';
}

/** A case without a section of the classifier counts as «measurement», like in the mastery statistics. */
export const caseSections = (c: CaseIndexEntry) => (c.sections.length > 0 ? c.sections : ['measurement']);

const digits = (text: string) => text.replace(/\D/g, '');

/** «42», «042» and «ЭКГ № 042» find the same record; a part of the number finds all that contain it. */
function matchesNumber(c: CaseIndexEntry, query: string): boolean {
  const wanted = digits(query);
  if (query.trim() === '') return true;
  if (wanted === '') return false;
  return digits(c.title).includes(wanted);
}

export function findCases(
  cases: CaseIndexEntry[],
  filters: Filters,
  progress: ProgressState,
  module: LessonModule | undefined,
): CaseIndexEntry[] {
  const { difficulty, leads, measurements, status, section, topic, sort } = filters;
  const ofModule = module && [...module.practice_case_ids, ...module.examples.map((e) => e.case_id)];
  const found = cases.filter(
    (c) =>
      matchesNumber(c, filters.q) &&
      (!difficulty || c.difficulty === Number(difficulty)) &&
      (!leads || (leads === '12') === (c.n_leads === 12)) &&
      (!measurements || c.has_measurements) &&
      (!status || caseStatus(progress, c.case_id) === status) &&
      (!section || caseSections(c).includes(section)) &&
      (!topic || c.normalized_taxonomy_ids.includes(topic)) &&
      (!ofModule || ofModule.includes(c.case_id)),
  );
  const rank = (c: CaseIndexEntry) =>
    sort === 'difficulty' ? c.difficulty : sort === 'new' ? Number(c.case_id in progress.cases) : 0;
  return found.sort((a, b) => rank(a) - rank(b) || a.display_number - b.display_number);
}
