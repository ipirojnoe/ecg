import type { CaseIndexEntry } from '../../medical/schemas';
import { todayIso } from './dates';
import type { GameModeId, ProgressState } from './model';
import { dueReviewItems } from './review';
import { averageMastery, masteryPercentage } from './stats';

export function adaptiveDifficulty(state: ProgressState): 1 | 2 | 3 {
  const attempts = Object.values(state.mastery).reduce((a, m) => a + m.attempts, 0);
  if (attempts === 0) return 1;
  const avg = averageMastery(state);
  if (avg < 45) return 1;
  if (avg < 75) return 2;
  return 3;
}

function stableHash(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function sortDeterministic<T>(items: T[], seed: string, key: (item: T) => string): T[] {
  return items
    .map((item) => ({ item, score: stableHash(`${seed}:${key(item)}`) }))
    .sort((a, b) => (a.score === b.score ? key(a.item).localeCompare(key(b.item)) : a.score - b.score))
    .map((x) => x.item);
}

export function dailyCasesForDate(cases: CaseIndexEntry[], date: string, count = 3): CaseIndexEntry[] {
  return sortDeterministic(cases, `daily:${date}`, (c) => c.case_id).slice(0, Math.min(count, cases.length));
}

export function recommendCases(state: ProgressState, cases: CaseIndexEntry[], limit = 3): CaseIndexEntry[] {
  const target = adaptiveDifficulty(state);
  const scored = cases.map((c) => {
    const keys = c.sections.length > 0 ? c.sections : ['measurement'];
    const mastery = keys.reduce((acc, k) => acc + masteryPercentage(state.mastery[k]), 0) / keys.length;
    const attempted = state.cases[c.case_id]?.attempts ?? 0;
    const dueTask = Object.values(state.review).some(
      (r) => r.caseId === c.case_id && r.dueDate <= todayIso(),
    );
    const score =
      (dueTask ? 1000 : 0) +
      (100 - mastery) * 2 +
      (attempted === 0 ? 80 : -attempted * 5) -
      Math.abs(c.difficulty - target) * 30 +
      (stableHash(`recommend:${c.case_id}`) % 7);
    return { c, score };
  });
  return scored
    .sort((a, b) => (b.score === a.score ? a.c.case_id.localeCompare(b.c.case_id) : b.score - a.score))
    .slice(0, limit)
    .map((x) => x.c);
}

export function selectCasesForMode(
  mode: GameModeId,
  cases: CaseIndexEntry[],
  state: ProgressState,
  date: string,
  limit = 5,
): CaseIndexEntry[] {
  if (cases.length === 0) return [];
  if (mode === 'daily') return dailyCasesForDate(cases, date, 3);
  if (mode === 'review') {
    const due = dueReviewItems(state, date);
    const caseIds = Array.from(new Set(due.map((r) => r.caseId)));
    return caseIds
      .map((id) => cases.find((c) => c.case_id === id))
      .filter((c): c is CaseIndexEntry => Boolean(c))
      .slice(0, limit);
  }
  if (mode === 'detective') {
    const unseen = cases.filter((c) => !state.cases[c.case_id]);
    const pool = unseen.length > 0 ? unseen : cases;
    return sortDeterministic(
      pool,
      `detective:${date}:${Object.keys(state.cases).length}`,
      (c) => c.case_id,
    ).slice(0, limit);
  }
  const target = adaptiveDifficulty(state);
  const seed = `${mode}:${date}:${state.sessions.length}:${Object.keys(state.cases).length}`;
  const sorted = sortDeterministic(cases, seed, (c) => c.case_id);
  if (mode === 'exam') {
    const harder = sorted.filter((c) => c.difficulty >= 2);
    const pool =
      harder.length >= Math.min(limit, cases.length)
        ? [...harder, ...sorted.filter((c) => c.difficulty < 2)]
        : sorted;
    const seen = new Set<string>();
    const out: CaseIndexEntry[] = [];
    for (const c of pool) {
      if (!seen.has(c.case_id)) {
        seen.add(c.case_id);
        out.push(c);
      }
      if (out.length >= Math.min(limit, cases.length)) break;
    }
    return out;
  }
  // Shift: prefer close-to-adaptive difficulty and unseen/weak cases.
  return [...sorted]
    .sort((a, b) => {
      const da = Math.abs(a.difficulty - target) - (state.cases[a.case_id] ? 0 : 0.5);
      const db = Math.abs(b.difficulty - target) - (state.cases[b.case_id] ? 0 : 0.5);
      return da - db;
    })
    .slice(0, Math.min(limit, cases.length));
}
