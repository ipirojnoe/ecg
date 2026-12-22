import { useRef, useState } from 'react';
import type { MeasurementResult } from '../ecg/measurements';
import {
  getDetectiveHints,
  gradeCase,
  measurementErrors,
  type CaseGradeResult,
  type TaskResponse,
  type TaskResponses,
} from '../education/grading';
import { todayIso, type CaseAnswers } from '../education/progress';
import type { ProtocolResponse, ProtocolResponses } from '../education/protocol';
import type { ClinicalCase } from '../medical/schemas';
import { useProgress } from '../state/ProgressContext';

export type AnswerMode = 'stepwise' | 'quick';

interface CaseSessionOptions {
  caseDoc: ClinicalCase;
  /** Mode of the practice, for the history. */
  mode: string;
  hintsEnabled: boolean;
  /** Answers given before: the case opens with its review and is not recorded again. */
  answers?: CaseAnswers;
  onCompleted?: (result: CaseGradeResult, answers: CaseAnswers) => void;
}

/**
 * Answers and result of one open case. It lives above the layout: folding the panel, turning the phone or changing
 * the size of the window keeps everything that was entered.
 */
export function useCaseSession({ caseDoc, mode, hintsEnabled, answers, onCompleted }: CaseSessionOptions) {
  const { progress, actions } = useProgress();
  const [tasks, setTasks] = useState<TaskResponses>(answers?.tasks ?? {});
  const [protocol, setProtocol] = useState<ProtocolResponses>(answers?.protocol ?? {});
  const [answerMode, setAnswerMode] = useState<AnswerMode>(
    answers ? (answers.protocol ? 'stepwise' : 'quick') : progress.settings.interpretationMode,
  );
  const [result, setResult] = useState<CaseGradeResult | null>(() =>
    answers ? gradeCase(caseDoc, answers.tasks, answers.protocol) : null,
  );
  const [measurement, setMeasurement] = useState<MeasurementResult | null>(null);
  const [hintsUsed, setHintsUsed] = useState(0);
  const [startedAt, setStartedAt] = useState(() => Date.now());
  const [seconds, setSeconds] = useState<number | null>(null);
  const submitted = useRef(result !== null);

  const submit = () => {
    if (submitted.current) return;
    submitted.current = true;
    const given: CaseAnswers = { tasks, protocol: answerMode === 'stepwise' ? protocol : null };
    const graded = gradeCase(caseDoc, given.tasks, given.protocol);
    setSeconds(Math.round((Date.now() - startedAt) / 1000));
    setResult(graded);
    const measurements = measurementErrors(caseDoc, given.tasks, given.protocol);
    actions.recordCaseResult({ caseDoc, result: graded, mode, date: todayIso(), hintsUsed, measurements });
    onCompleted?.(graded, given);
  };

  const retry = () => {
    submitted.current = false;
    setTasks({});
    setProtocol({});
    setResult(null);
    setHintsUsed(0);
    setSeconds(null);
    setStartedAt(Date.now());
  };

  return {
    tasks,
    protocol,
    answerMode,
    result,
    measurement,
    /** Time from the opening of the case to the answer; unknown for an answer given before. */
    seconds,
    hints: hintsEnabled ? getDetectiveHints(caseDoc) : [],
    hintsUsed,
    setAnswerMode,
    setMeasurement,
    answerTask: (taskId: string, response: TaskResponse) =>
      setTasks((all) => ({ ...all, [taskId]: { ...all[taskId], ...response } })),
    answerField: (fieldId: string, response: ProtocolResponse) =>
      setProtocol((all) => ({ ...all, [fieldId]: { ...all[fieldId], ...response } })),
    takeHint: () => setHintsUsed((n) => n + 1),
    submit,
    retry,
  };
}

export type CaseSession = ReturnType<typeof useCaseSession>;
