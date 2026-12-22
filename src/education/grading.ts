import { displayLeadLabel } from '../ecg/layout';
import type { CaseTask, ClinicalCase, LessonModule, QuizQuestion } from '../medical/schemas';
import { accuracyKey, gradedFields, PROTOCOL_FIELD_POINTS, taskInterval } from './protocol';
import type { ProtocolField, ProtocolGradeResult, ProtocolResponse, ProtocolResponses } from './protocol';

export interface TaskResponse {
  selected?: string[];
  groups?: Record<string, string[]>;
  numeric?: number | string | null;
}

export type TaskResponses = Record<string, TaskResponse>;

export interface TaskGradeResult {
  task_id: string;
  type: CaseTask['type'];
  weight: number;
  score: number;
  maxScore: number;
  percentage: number;
  fullyCorrect: boolean;
  partiallyCorrect: boolean;
  explanation: string;
  correctIds?: string[];
  correctGroups?: Record<string, string[]>;
  answer?: { value: number; unit: string; tolerance: number };
  response: TaskResponse;
  criteriaIds: string[];
  claimIds: string[];
}

export interface CaseGradeResult {
  caseId: string;
  totalScore: number;
  maxScore: number;
  percentage: number;
  passed: number;
  passedFlag: boolean;
  taskResults: TaskGradeResult[];
  correctTaskCount: number;
  partialTaskCount: number;
  failedTaskCount: number;
  answeredTaskCount: number;
  /** Only in the stepwise mode. Its points are included in the totals. */
  protocol: ProtocolGradeResult | null;
}

export interface QuizQuestionResult {
  question_id: string;
  score: number; // 0..1
  fullyCorrect: boolean;
  selectedIds: string[];
  correctIds: string[];
  explanation: string;
  claimIds: string[];
}

export interface QuizGradeResult {
  moduleId: string;
  totalQuestions: number;
  score: number; // 0..1 weighted average
  percentage: number;
  passed: boolean;
  correctCount: number;
  results: QuizQuestionResult[];
}

const EPS = 1e-9;

function uniqueStrings(values: string[]): string[] {
  return Array.from(new Set(values));
}

/**
 * Partial-credit multi-select score in points [0, weight].
 * score = max(0, TP - FP) / |correct|, clamped to [0, 1], times weight.
 * Wrong selections reduce the score; partial correct subsets receive partial credit.
 */
export function scoreMultiSelect(
  selected: string[],
  correct: string[],
  weight = 1,
  wrongPenalty = true,
): number {
  if (!Number.isFinite(weight) || weight < 0) throw new Error('weight must be non-negative');
  const correctUnique = uniqueStrings(correct);
  if (correctUnique.length === 0) return 0;
  const selectedUnique = uniqueStrings(selected);
  const correctSet = new Set(correctUnique);
  let tp = 0;
  let fp = 0;
  for (const id of selectedUnique) {
    if (correctSet.has(id)) tp += 1;
    else fp += 1;
  }
  const raw = wrongPenalty ? tp - fp : tp;
  const fraction = Math.max(0, Math.min(1, raw / correctUnique.length));
  return fraction * weight;
}

export function parseNumericInput(input: number | string | null | undefined): number {
  if (typeof input === 'number') return Number.isFinite(input) ? input : NaN;
  if (typeof input !== 'string') return NaN;
  const normalized = input.trim().replace(',', '.');
  if (!normalized) return NaN;
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(normalized)) return NaN;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : NaN;
}

export function scoreNumeric(
  input: number | string | null | undefined,
  answer: { value: number; tolerance: number },
  weight = 1,
): number {
  if (!Number.isFinite(answer.value) || !Number.isFinite(answer.tolerance) || answer.tolerance < 0) return 0;
  const value = parseNumericInput(input);
  if (!Number.isFinite(value)) return 0;
  return Math.abs(value - answer.value) <= answer.tolerance + EPS ? weight : 0;
}

export function scoreTask(task: CaseTask, response: TaskResponse | undefined): TaskGradeResult {
  const resp = response ?? {};
  if (task.type === 'multi_select') {
    const selected = resp.selected ?? [];
    const correct = task.correct_ids ?? [];
    const score = scoreMultiSelect(selected, correct, task.weight, task.scoring?.wrong_penalty !== false);
    const fully = Math.abs(score - task.weight) < 0.001;
    return {
      task_id: task.task_id,
      type: task.type,
      weight: task.weight,
      score,
      maxScore: task.weight,
      percentage: task.weight > 0 ? (score / task.weight) * 100 : 0,
      fullyCorrect: fully,
      partiallyCorrect: score > 0.001 && !fully,
      explanation: task.explanation,
      correctIds: correct,
      response: resp,
      criteriaIds: task.criteria_ids,
      claimIds: task.claim_ids,
    };
  }
  if (task.type === 'grouped_select') {
    const groups = task.groups ?? [];
    const groupResponses = resp.groups ?? {};
    let groupScoreSum = 0;
    const correctGroups: Record<string, string[]> = {};
    for (const g of groups) {
      correctGroups[g.id] = g.correct_ids;
      const selected = groupResponses[g.id] ?? [];
      groupScoreSum += scoreMultiSelect(selected, g.correct_ids, 1, true);
    }
    const fraction = groups.length > 0 ? groupScoreSum / groups.length : 0;
    const score = fraction * task.weight;
    const fully = Math.abs(score - task.weight) < 0.001;
    return {
      task_id: task.task_id,
      type: task.type,
      weight: task.weight,
      score,
      maxScore: task.weight,
      percentage: fraction * 100,
      fullyCorrect: fully,
      partiallyCorrect: score > 0.001 && !fully,
      explanation: task.explanation,
      correctGroups,
      response: resp,
      criteriaIds: task.criteria_ids,
      claimIds: task.claim_ids,
    };
  }
  const answer = task.answer ?? { value: NaN, unit: 'ms', tolerance: 0 };
  const score = scoreNumeric(resp.numeric, answer, task.weight);
  const fully = Math.abs(score - task.weight) < 0.001;
  return {
    task_id: task.task_id,
    type: task.type,
    weight: task.weight,
    score,
    maxScore: task.weight,
    percentage: task.weight > 0 ? (score / task.weight) * 100 : 0,
    fullyCorrect: fully,
    partiallyCorrect: false,
    explanation: task.explanation,
    answer: { value: answer.value, unit: answer.unit, tolerance: answer.tolerance },
    response: resp,
    criteriaIds: task.criteria_ids,
    claimIds: task.claim_ids,
  };
}

function hasResponse(response: TaskResponse | undefined): boolean {
  if (!response) return false;
  if (response.selected && response.selected.length > 0) return true;
  if (response.groups && Object.values(response.groups).some((v) => v.length > 0)) return true;
  if (response.numeric !== undefined && response.numeric !== null && String(response.numeric).trim() !== '')
    return true;
  return false;
}

/**
 * Result of a case. The tasks give 100 points; the stepwise protocol adds 10 for every graded field that is not
 * answered in a task. Without `protocolResponses` (quick mode) only the tasks count. The pass mark is a percentage.
 */
export function gradeCase(
  caseDoc: ClinicalCase,
  responses: TaskResponses,
  protocolResponses: ProtocolResponses | null = null,
): CaseGradeResult {
  const protocol = protocolResponses && gradeProtocol(caseDoc, protocolResponses, responses);
  const protocolPoints = protocol?.fields.filter((f) => !f.inTask) ?? [];
  const taskResults = caseDoc.tasks.map((task) => scoreTask(task, responses[task.task_id]));
  const totalScoreRaw =
    taskResults.reduce((acc, t) => acc + t.score, 0) +
    protocolPoints.reduce((acc, f) => acc + f.score * PROTOCOL_FIELD_POINTS, 0);
  const maxScore =
    caseDoc.tasks.reduce((acc, t) => acc + t.weight, 0) + protocolPoints.length * PROTOCOL_FIELD_POINTS;
  const totalScore = Math.round(totalScoreRaw * 10) / 10;
  const percentage = maxScore > 0 ? Math.max(0, Math.min(100, (totalScoreRaw / maxScore) * 100)) : 0;
  return {
    caseId: caseDoc.case_id,
    totalScore,
    maxScore,
    percentage: Math.round(percentage * 10) / 10,
    passed: caseDoc.passing_score,
    passedFlag: percentage >= caseDoc.passing_score - EPS,
    taskResults,
    correctTaskCount: taskResults.filter((t) => t.fullyCorrect).length,
    partialTaskCount: taskResults.filter((t) => t.partiallyCorrect).length,
    failedTaskCount: taskResults.filter((t) => t.score <= 0.001).length,
    answeredTaskCount: caseDoc.tasks.filter((t) => hasResponse(responses[t.task_id])).length,
    protocol,
  };
}

function scoreProtocolField(
  field: ProtocolField,
  response: ProtocolResponse | undefined,
  caseDoc: ClinicalCase,
  taskResponses: TaskResponses,
): number {
  if (field.input === 'task') {
    const task = caseDoc.tasks.find((t) => t.task_id === field.task_ref);
    return task ? scoreTask(task, taskResponses[task.task_id]).percentage / 100 : 0;
  }
  const reference = field.reference;
  if (!reference) return 0;
  if (field.input === 'number') {
    if (reference.value == null || reference.tolerance == null) return 0;
    return scoreNumeric(response?.numeric, { value: reference.value, tolerance: reference.tolerance });
  }
  const selected = response?.selected;
  return selected && reference.correct_ids?.includes(selected) ? 1 : 0;
}

/**
 * Score of the stepwise protocol: every graded field weighs the same, an empty field scores 0.
 * Self-check fields and free text have no influence on the score (decisions D-06, D-18).
 */
export function gradeProtocol(
  caseDoc: ClinicalCase,
  responses: ProtocolResponses,
  taskResponses: TaskResponses = {},
): ProtocolGradeResult {
  const fields = gradedFields(caseDoc.protocol).map(({ stepId, field }) => {
    const score = scoreProtocolField(field, responses[field.field_id], caseDoc, taskResponses);
    return {
      stepId,
      fieldId: field.field_id,
      score,
      correct: score >= 1 - EPS,
      inTask: field.input === 'task',
    };
  });
  const score = fields.reduce((sum, f) => sum + f.score, 0);
  return {
    fields,
    score,
    maxScore: fields.length,
    percentage: fields.length > 0 ? Math.round((score / fields.length) * 1000) / 10 : null,
  };
}

/** Difference between a measured value and the reference, in the unit of the protocol field. */
export interface MeasurementError {
  fieldId: string;
  absoluteError: number;
}

/** How far every given number is from its reference; empty answers are left out. */
export function measurementErrors(
  caseDoc: ClinicalCase,
  responses: TaskResponses,
  protocolResponses: ProtocolResponses | null,
): MeasurementError[] {
  const errors: MeasurementError[] = [];
  const add = (fieldId: string, input: ProtocolResponse['numeric'], reference: number) => {
    const value = parseNumericInput(input);
    if (Number.isFinite(value)) errors.push({ fieldId, absoluteError: Math.abs(value - reference) });
  };
  for (const task of caseDoc.tasks) {
    const kind = taskInterval(task);
    if (kind && task.answer) add(accuracyKey(kind), responses[task.task_id]?.numeric, task.answer.value);
  }
  for (const { field } of protocolResponses ? gradedFields(caseDoc.protocol) : [])
    if (field.input === 'number' && field.reference?.value != null)
      add(field.field_id, protocolResponses?.[field.field_id]?.numeric, field.reference.value);
  return errors;
}

export function scoreQuizQuestion(question: QuizQuestion, selected: string[]): QuizQuestionResult {
  const selectedUnique = uniqueStrings(selected);
  const correctUnique = uniqueStrings(question.correct_ids);
  let score: number;
  if (question.type === 'single_choice') {
    score =
      selectedUnique.length === 1 && correctUnique.length === 1 && selectedUnique[0] === correctUnique[0]
        ? 1
        : 0;
  } else {
    score = scoreMultiSelect(selectedUnique, correctUnique, 1, true);
  }
  return {
    question_id: question.question_id,
    score,
    fullyCorrect: score >= 1 - EPS,
    selectedIds: selectedUnique,
    correctIds: correctUnique,
    explanation: question.explanation,
    claimIds: question.claim_ids,
  };
}

export function gradeQuiz(module: LessonModule, answers: Record<string, string[]>): QuizGradeResult {
  const results = module.quiz.map((q) => scoreQuizQuestion(q, answers[q.question_id] ?? []));
  const score = results.length > 0 ? results.reduce((a, r) => a + r.score, 0) / results.length : 0;
  const percentage = Math.round(score * 1000) / 10;
  return {
    moduleId: module.module_id,
    totalQuestions: results.length,
    score,
    percentage,
    passed: score >= 0.7 - EPS,
    correctCount: results.filter((r) => r.fullyCorrect).length,
    results,
  };
}

export function getDetectiveHints(caseDoc: ClinicalCase): string[] {
  const hints: string[] = [];
  for (const t of caseDoc.tasks) {
    if (t.type === 'grouped_select' && t.groups) {
      hints.push(`Разделы для анализа: ${t.groups.map((g) => g.label).join(', ')}.`);
    } else if (t.type === 'multi_select') {
      hints.push('Проверьте по записи каждый вариант. Верных вариантов может быть несколько.');
    } else if (t.type === 'numeric' && t.reference && typeof t.reference === 'object') {
      const ref = t.reference as Record<string, unknown>;
      const lead = typeof ref.lead === 'string' ? ref.lead : (caseDoc.focus?.lead ?? 'II');
      hints.push(`Измеряйте в отведении ${displayLeadLabel(lead)} инструментом «Измерения», а не на глаз.`);
    }
  }
  return hints;
}
