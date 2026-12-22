import type { CaseGradeResult } from './grading';
import type { ActiveSession, CaseAnswers, SessionResult, SolvedCase } from './progress';

const PASSING_PERCENTAGE = 70;

export function solvedCase(caseId: string, result: CaseGradeResult, answers: CaseAnswers): SolvedCase {
  const { totalScore, maxScore, percentage, passedFlag } = result;
  return { caseId, score: totalScore, maxScore, percentage, passed: passedFlag, answers };
}

/** Sum of points over the solved cases; the percentage is rounded to one decimal. */
export function sessionTotals(solved: readonly Pick<SolvedCase, 'score' | 'maxScore'>[]) {
  const score = solved.reduce((sum, item) => sum + item.score, 0);
  const maxScore = solved.reduce((sum, item) => sum + item.maxScore, 0);
  const percentage = maxScore > 0 ? Math.round((score / maxScore) * 1000) / 10 : 0;
  return { score, maxScore, percentage, passed: percentage >= PASSING_PERCENTAGE };
}

/** Sessions whose result stays open until the end of the day: the daily set, and the deferred review of an exam. */
const KEEPS_RESULT: readonly ActiveSession['mode'][] = ['daily', 'exam'];

const isComplete = ({ solved, caseIds }: ActiveSession) => solved.length >= caseIds.length;
/** The daily set belongs to its date; the other sessions wait for the user. */
const isCurrent = ({ mode, date }: ActiveSession, today: string) => mode !== 'daily' || date === today;

/** A session that was left before its end and can be continued. */
export function unfinishedSession(session: ActiveSession | null, today: string): ActiveSession | null {
  return session && !isComplete(session) && isCurrent(session, today) ? session : null;
}

/** What opens with the mode: the unfinished session, or the result of today's one. Null starts a new session. */
export function sessionToOpen(
  session: ActiveSession | null,
  mode: ActiveSession['mode'],
  today: string,
): ActiveSession | null {
  if (!session || session.mode !== mode) return null;
  if (isComplete(session)) return KEEPS_RESULT.includes(mode) && session.date === today ? session : null;
  return unfinishedSession(session, today);
}

/**
 * Id of a new history entry, made by `idFor` from a number. The history keeps only the last sessions, so its length
 * stops growing: the number goes up until the id is not taken, and a new session never replaces a kept one.
 */
export function newSessionId(
  sessions: readonly Pick<SessionResult, 'id'>[],
  idFor: (n: number) => string,
): string {
  const taken = new Set(sessions.map((s) => s.id));
  let number = sessions.length + 1;
  while (taken.has(idFor(number))) number += 1;
  return idFor(number);
}

/** History entry for one case solved outside of a multi-case session; `sessions` is the history before it. */
export function singleCaseSession(
  mode: SessionResult['mode'],
  caseId: string,
  date: string,
  sessions: readonly Pick<SessionResult, 'id'>[],
  result: CaseGradeResult,
): SessionResult {
  return {
    id: newSessionId(sessions, (n) => `${mode}-${caseId}-${date}-${n}`),
    mode,
    date,
    caseIds: [caseId],
    score: result.totalScore,
    maxScore: result.maxScore,
    percentage: result.percentage,
    passed: result.passedFlag,
  };
}
