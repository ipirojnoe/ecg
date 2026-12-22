import type { IntervalKind } from '../ecg/evidence';
import type { MeasurementResult } from '../ecg/measurements';
import type { CaseTask, ClinicalCase, Protocol } from '../medical/schemas';

export type ProtocolStepId = Protocol['steps'][number]['step_id'];
export type ProtocolField = Protocol['steps'][number]['fields'][number];

/** Points of a graded field that is not answered in a task. The same number is in scripts/medical/build_protocol.py. */
export const PROTOCOL_FIELD_POINTS = 10;

/** Answer to one protocol field; fields with `input: "task"` are answered in the linked task. */
export interface ProtocolResponse {
  selected?: string | null;
  numeric?: number | string | null;
  text?: string;
}

/** Keyed by `field_id`, which is unique within a protocol. */
export type ProtocolResponses = Record<string, ProtocolResponse>;

export interface ProtocolFieldGrade {
  stepId: ProtocolStepId;
  fieldId: string;
  /** Share of the field score, 0..1. */
  score: number;
  correct: boolean;
  /** Answered in a task of the case, which gives the points. */
  inTask: boolean;
}

export interface ProtocolGradeResult {
  /** Graded fields only: self-check fields and free text never appear here (decisions D-06, D-18). */
  fields: ProtocolFieldGrade[];
  score: number;
  maxScore: number;
  /** null when the case has no graded field: there is nothing to score. */
  percentage: number | null;
}

/** Fields that give points, with the step they belong to, in the order of the protocol. */
export function gradedFields(protocol: Protocol): { stepId: ProtocolStepId; field: ProtocolField }[] {
  return protocol.steps.flatMap((step) =>
    step.fields.filter((field) => field.graded).map((field) => ({ stepId: step.step_id, field })),
  );
}

/** Interval that a measurement task asks for; null for tasks with a choice of answers. */
export function taskInterval(task: CaseTask): IntervalKind | null {
  const match = /-measurement-(rr|pr|qrs|qt)$/.exec(task.task_id);
  return match ? (match[1] as IntervalKind) : null;
}

const FIELD_INTERVALS: Record<string, IntervalKind> = {
  hr_bpm: 'rr',
  pq_ms: 'pr',
  qrs_ms: 'qrs',
  qt_ms: 'qt',
};
const INTERVAL_FIELDS: Record<IntervalKind, string> = {
  rr: 'rr_ms',
  pr: 'pq_ms',
  qrs: 'qrs_ms',
  qt: 'qt_ms',
};

/** Interval that gives the value of a protocol field. Calculated fields such as QTc have none. */
export function fieldInterval(fieldId: string): IntervalKind | null {
  return FIELD_INTERVALS[fieldId] ?? null;
}

export interface StepContent {
  stepId: ProtocolStepId;
  tasks: CaseTask[];
  /** Fields with their own input: the answers of the linked tasks are not asked twice. */
  graded: ProtocolField[];
  selfCheck: ProtocolField[];
}

/** Every step of the protocol with the tasks of the case that belong to it. */
export function protocolSteps({ protocol, tasks }: ClinicalCase): StepContent[] {
  const stepOf = (task: CaseTask): ProtocolStepId => {
    const interval = taskInterval(task);
    if (interval === null) return 'conclusion';
    return interval === 'rr' ? 'rate' : 'intervals';
  };
  return protocol.steps.map((step) => {
    const own = step.fields.filter((field) => field.input !== 'task');
    return {
      stepId: step.step_id,
      tasks: tasks.filter((task) => stepOf(task) === step.step_id),
      graded: own.filter((field) => field.graded),
      selfCheck: own.filter((field) => !field.graded),
    };
  });
}

/** Whole number that the measurement on the ECG gives to an answer field; null when it measures something else. */
export function measuredValue(
  kind: IntervalKind | null,
  unit: 'ms' | 'bpm',
  measurement: MeasurementResult | null,
): number | null {
  if (!kind || !measurement?.deltaMs) return null;
  if (measurement.tool !== kind && measurement.tool !== 'ruler') return null;
  return Math.round(unit === 'bpm' ? 60_000 / measurement.deltaMs : measurement.deltaMs);
}

/** Key of the accuracy statistics for a measurement task. */
export const accuracyKey = (kind: IntervalKind): string => INTERVAL_FIELDS[kind];
