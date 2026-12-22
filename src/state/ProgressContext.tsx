import {
  createContext,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { CaseGradeResult, MeasurementError, QuizGradeResult } from '../education/grading';
import type { ClinicalCase, LessonModule } from '../medical/schemas';
import {
  applyCaseResult,
  applyQuizResult,
  defaultProgress,
  markDailyComplete,
  recordSession,
  saveQuizDraft,
  setActiveSession,
  updateReviewOutcome,
  updateSettings,
  type ActiveSession,
  type ProgressState,
  type SessionResult,
} from '../education/progress';
import {
  progressWithoutReading,
  saveProgress,
  serializeProgress,
  type LoadedProgress,
  type StorageProblem,
} from '../education/progressSave';

interface ProgressActions {
  recordCaseResult: (args: {
    caseDoc: ClinicalCase;
    result: CaseGradeResult;
    mode: string;
    date: string;
    hintsUsed?: number;
    measurements?: MeasurementError[];
  }) => void;
  recordQuizResult: (args: { module: LessonModule; result: QuizGradeResult; date: string }) => void;
  recordSession: (session: SessionResult) => void;
  markDaily: (args: {
    date: string;
    score: number;
    maxScore: number;
    percentage: number;
    passed: boolean;
  }) => void;
  recordReviewOutcome: (args: { taskId: string; caseId: string; succeeded: boolean; date: string }) => void;
  setActiveSession: (session: ActiveSession | null) => void;
  saveQuizDraft: (moduleId: string, answers: Record<string, string[]>) => void;
  setSettings: (partial: Partial<ProgressState['settings']>) => void;
  resetProgress: () => void;
  importProgress: (raw: string) => Promise<{ ok: boolean; error?: string }>;
  exportProgress: () => string;
}

interface ProgressContextValue {
  progress: ProgressState;
  actions: ProgressActions;
  /** `blocked`: the progress lives only until the tab is closed. `damaged`: the stored one could not be used. */
  storageProblem: StorageProblem | null;
}

const ProgressContext = createContext<ProgressContextValue | null>(null);

function safeStorage(): Storage | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

/** The schema that checks stored progress is a separate download. */
function readStoredProgress(): Promise<LoadedProgress> {
  return import('../education/progressStorage').then(
    ({ loadProgress }) => loadProgress(safeStorage()),
    // Not downloaded: the stored progress stays untouched, and the student is told that nothing is saved.
    () => ({ progress: defaultProgress(), warnings: ['blocked'] }),
  );
}

/** A new student starts at once; with stored progress the application waits until it is read. */
export function ProgressProvider({ children }: { children: ReactNode }) {
  const [initial, setInitial] = useState(() => progressWithoutReading(safeStorage()));
  useEffect(() => {
    if (!initial) void readStoredProgress().then(setInitial);
  }, [initial]);
  return initial && <ProgressStore initial={initial}>{children}</ProgressStore>;
}

function ProgressStore({ initial, children }: { initial: LoadedProgress; children: ReactNode }) {
  const [progress, setProgress] = useState<ProgressState>(initial.progress);
  const [writeFailed, setWriteFailed] = useState(false);
  const unreadable = initial.warnings.includes('blocked');
  // Stored progress that could not be read or used is not written over until the user resets or imports one.
  const [keepStored, setKeepStored] = useState(initial.warnings.length > 0);
  const problem = writeFailed || unreadable ? 'blocked' : keepStored ? 'damaged' : null;

  // Layout effect: saved in the same step that updates the screen, so a result the user sees is already stored.
  useLayoutEffect(() => {
    if (!keepStored) setWriteFailed(!saveProgress(safeStorage(), progress).ok);
  }, [keepStored, progress]);

  const actions = useMemo<ProgressActions>(() => {
    const replaceStored = (next: ProgressState) => {
      setProgress(next);
      // Text the browser did not let read stays untouched: the user has not seen what would be lost.
      if (!unreadable) setKeepStored(false);
    };
    return {
      recordCaseResult: (args) => setProgress((s) => applyCaseResult(s, args)),
      recordQuizResult: (args) => setProgress((s) => applyQuizResult(s, args)),
      recordSession: (session) => setProgress((s) => recordSession(s, session)),
      markDaily: (args) => setProgress((s) => markDailyComplete(s, args)),
      recordReviewOutcome: (args) => setProgress((s) => updateReviewOutcome(s, args)),
      setActiveSession: (session) => setProgress((s) => setActiveSession(s, session)),
      saveQuizDraft: (moduleId, answers) => setProgress((s) => saveQuizDraft(s, moduleId, answers)),
      setSettings: (partial) => setProgress((s) => updateSettings(s, partial)),
      resetProgress: () => replaceStored(defaultProgress()),
      importProgress: async (raw) => {
        const { parseProgress } = await import('../education/progressMigration');
        const parsed = parseProgress(raw);
        if (!parsed.ok) return { ok: false, error: parsed.error };
        replaceStored(parsed.progress);
        return { ok: true };
      },
      exportProgress: () => serializeProgress(progress),
    };
  }, [progress, unreadable]);

  const value = useMemo<ProgressContextValue>(
    () => ({ progress, actions, storageProblem: problem }),
    [progress, actions, problem],
  );

  return <ProgressContext.Provider value={value}>{children}</ProgressContext.Provider>;
}

export function useProgress(): ProgressContextValue {
  const ctx = useContext(ProgressContext);
  if (!ctx) throw new Error('useProgress must be used within ProgressProvider');
  return ctx;
}
