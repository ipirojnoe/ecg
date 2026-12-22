import { useState } from 'react';
import type { CaseGradeResult } from '../../education/grading';
import {
  selectCasesForMode,
  type ActiveSession,
  type CaseAnswers,
  type SolvedCase,
} from '../../education/progress';
import { newSessionId, sessionToOpen, sessionTotals, solvedCase } from '../../education/sessionResult';
import type { CaseIndexEntry } from '../../medical/schemas';
import { useProgress } from '../../state/ProgressContext';

export type RunnerMode = ActiveSession['mode'];

const CASES_PER_SESSION = 3;

interface SessionState {
  queue: CaseIndexEntry[];
  solved: SolvedCase[];
  /** Case on the screen; it stays on an answered case until the user goes on. */
  position: number;
  endedEarly: boolean;
}

const byIds = (cases: CaseIndexEntry[], ids: string[]) =>
  ids.flatMap((id) => cases.find((c) => c.case_id === id) ?? []);

/**
 * A session of several cases. Every answer is saved at once, so a closed tab loses nothing: the session continues
 * with the next case. The result goes to the history together with the last answer.
 */
export function useSession(mode: RunnerMode, cases: CaseIndexEntry[], date: string) {
  const { progress, actions } = useProgress();
  // Fixed for the session: recorded answers change the progress the choice is based on.
  const [state, setState] = useState<SessionState>(() => {
    const saved = sessionToOpen(progress.activeSession, mode, date);
    const queue = saved && byIds(cases, saved.caseIds);
    if (saved && queue?.length === saved.caseIds.length)
      return { queue, solved: saved.solved, position: saved.solved.length, endedEarly: false };
    const chosen = selectCasesForMode(mode, cases, progress, date, CASES_PER_SESSION);
    return { queue: chosen, solved: [], position: 0, endedEarly: false };
  });
  const { queue, solved, position } = state;

  const answer = (result: CaseGradeResult, answers: CaseAnswers) => {
    const all = [...solved, solvedCase(queue[position].case_id, result, answers)];
    const caseIds = queue.map((c) => c.case_id);
    setState({ ...state, solved: all });
    actions.setActiveSession({ mode, date, caseIds, solved: all });
    if (all.length < queue.length) return;
    const totals = sessionTotals(all);
    const id = newSessionId(progress.sessions, (n) => `${mode}-${date}-${n}-${queue.length}`);
    actions.recordSession({ id, mode, date, caseIds, ...totals });
    if (mode === 'daily') actions.markDaily({ date, ...totals });
  };

  return {
    ...state,
    finished: queue.length > 0 && (state.endedEarly || position >= queue.length),
    answer,
    next: () => setState({ ...state, position: position + 1 }),
    /** Ends the session now: the answered cases keep their results, the history gets no session. */
    end: () => {
      actions.setActiveSession(null);
      setState({ ...state, endedEarly: true });
    },
    /** Forgets the session; the caller mounts a new one. */
    forget: () => actions.setActiveSession(null),
  };
}
