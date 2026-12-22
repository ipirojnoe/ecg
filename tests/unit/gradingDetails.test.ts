// Plan task T8.5: results the student sees after an answer, down to flags, counters and accuracy statistics.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  getDetectiveHints,
  gradeCase,
  gradeProtocol,
  gradeQuiz,
  measurementErrors,
  parseNumericInput,
  scoreNumeric,
  scoreQuizQuestion,
  scoreTask,
} from '../../src/education/grading';
import {
  accuracyKey,
  fieldInterval,
  gradedFields,
  measuredValue,
  protocolSteps,
  taskInterval,
} from '../../src/education/protocol';
import type { MeasurementResult } from '../../src/ecg/measurements';
import { CaseSchema, type CaseTask, type LessonModule, type QuizQuestion } from '../../src/medical/schemas';

const real = CaseSchema.parse(
  JSON.parse(readFileSync(join(__dirname, '../../public/data/cases/case-ludb-1.json'), 'utf8')),
);
const common = { prompt: '', explanation: 'Почему', criteria_ids: ['CRIT'], claim_ids: ['CLM'] };
const multi = {
  ...common,
  task_id: 'x-annotation',
  type: 'multi_select',
  weight: 40,
  correct_ids: ['A', 'B'],
} as unknown as CaseTask;
const grouped = {
  ...common,
  task_id: 'x-diagnosis',
  type: 'grouped_select',
  weight: 30,
  groups: [
    { id: 'rhythm', label: 'Ритм', correct_ids: ['A'] },
    { id: 'axis', label: 'Ось', correct_ids: ['B'] },
  ],
} as unknown as CaseTask;
const measure = (kind: string, value: number) =>
  ({
    ...common,
    task_id: `x-measurement-${kind}`,
    type: 'numeric',
    weight: 30,
    answer: { value, unit: 'ms', tolerance: 20 },
    reference: { lead: 'V5' },
  }) as unknown as CaseTask;
const caseWith = (...tasks: CaseTask[]) => ({ ...real, tasks });

describe('result of one task', () => {
  it('tells a full answer from a partial, a wrong and an empty one', () => {
    const flags = (task: CaseTask, response?: Parameters<typeof scoreTask>[1]) => {
      const { score, percentage, fullyCorrect, partiallyCorrect } = scoreTask(task, response);
      return { score, percentage, fullyCorrect, partiallyCorrect };
    };
    const full = { percentage: 100, fullyCorrect: true, partiallyCorrect: false };
    const half = { percentage: 50, fullyCorrect: false, partiallyCorrect: true };
    const none = { score: 0, percentage: 0, fullyCorrect: false, partiallyCorrect: false };
    expect(flags(multi, { selected: ['A', 'B'] })).toEqual({ score: 40, ...full });
    expect(flags(multi, { selected: ['A'] })).toEqual({ score: 20, ...half });
    expect(flags(multi, { selected: ['C'] })).toEqual(none);
    expect(flags(multi)).toEqual(none);
    expect(flags(grouped, { groups: { rhythm: ['A'], axis: ['B'] } })).toEqual({ score: 30, ...full });
    expect(flags(grouped, { groups: { rhythm: ['A'] } })).toEqual({ score: 15, ...half });
    expect(flags(grouped)).toEqual(none);
    expect(flags(measure('rr', 800), { numeric: 810 })).toEqual({ score: 30, ...full });
    expect(flags(measure('rr', 800), { numeric: 900 })).toEqual(none);
  });

  it('a task can forgive wrong choices', () => {
    const answer = { selected: ['A', 'B', 'C'] };
    expect(scoreTask(multi, answer).score).toBe(20);
    const forgiving = { ...multi, scoring: { wrong_penalty: false } } as unknown as CaseTask;
    expect(scoreTask(forgiving, answer).score).toBe(40);
  });

  it('keeps the right answer for the review', () => {
    expect(scoreTask(grouped, undefined).correctGroups).toEqual({ rhythm: ['A'], axis: ['B'] });
    expect(scoreTask(multi, undefined).correctIds).toEqual(['A', 'B']);
    expect(scoreTask(measure('qt', 400), undefined).answer).toEqual({
      value: 400,
      unit: 'ms',
      tolerance: 20,
    });
  });

  it('a task without weight, options or answer gives 0 points, not an error', () => {
    const empty = { score: 0, percentage: 0 };
    expect(scoreTask({ ...multi, weight: 0 }, { selected: ['A'] })).toMatchObject(empty);
    expect(scoreTask({ ...measure('rr', 800), weight: 0 }, { numeric: 800 })).toMatchObject(empty);
    expect(scoreTask({ ...grouped, groups: [] } as CaseTask, undefined)).toMatchObject(empty);
    const broken = scoreTask({ ...measure('rr', 800), answer: undefined } as CaseTask, { numeric: 1 });
    expect(broken).toMatchObject({ ...empty, answer: { unit: 'ms', tolerance: 0 } });
  });
});

describe('numbers', () => {
  it('reads signs, several decimals and a leading point, refuses the rest', () => {
    expect(['+7', '-7', '1,25', '.25', '5.'].map(parseNumericInput)).toEqual([7, -7, 1.25, 0.25, 5]);
    for (const text of ['*7', '.x', '1.2.3', '   ']) expect(parseNumericInput(text)).toBeNaN();
  });

  it('a tolerance of 0 asks for the exact value; a broken reference never gives points', () => {
    expect(scoreNumeric(5, { value: 5, tolerance: 0 })).toBe(1);
    expect(scoreNumeric(5, { value: 5, tolerance: -1 })).toBe(0);
    expect(scoreNumeric(5, { value: 5, tolerance: Infinity })).toBe(0);
    expect(scoreNumeric(Number.MAX_VALUE, { value: NaN, tolerance: 1 })).toBe(0);
  });
});

describe('result of a case', () => {
  const doc = { ...caseWith(multi, grouped, measure('rr', 800)), passing_score: 70 };

  it('counts right, partial, wrong and answered tasks', () => {
    const responses = {
      [multi.task_id]: { selected: ['A', 'B'] },
      [grouped.task_id]: { groups: { rhythm: ['A'], axis: [] } },
      'x-measurement-rr': { numeric: ' ' },
    };
    expect(gradeCase(doc, responses)).toMatchObject({
      totalScore: 55,
      maxScore: 100,
      percentage: 55,
      passedFlag: false,
      correctTaskCount: 1,
      partialTaskCount: 1,
      failedTaskCount: 1,
      answeredTaskCount: 2,
    });
    const blank = { [multi.task_id]: { selected: [] }, 'x-measurement-rr': { numeric: null } };
    expect(gradeCase(doc, blank).answeredTaskCount).toBe(0);
    expect(gradeCase(doc, { 'x-measurement-rr': { numeric: 0 } }).answeredTaskCount).toBe(1);
  });

  it('exactly the pass mark is a pass', () => {
    const seventy = {
      [multi.task_id]: { selected: ['A', 'B'] },
      [grouped.task_id]: { groups: { rhythm: ['A'], axis: ['B'] } },
    };
    expect(gradeCase(doc, seventy)).toMatchObject({ percentage: 70, passedFlag: true });
    expect(gradeCase({ ...doc, passing_score: 70.1 }, seventy).passedFlag).toBe(false);
  });

  it('a case without tasks has 0 %', () => {
    expect(gradeCase(caseWith(), {})).toMatchObject({ percentage: 0, maxScore: 0 });
  });
});

describe('steps of the protocol', () => {
  it('puts every task into its step', () => {
    const tasks = [multi, grouped, measure('rr', 800), measure('qt', 400)];
    const steps = protocolSteps(caseWith(...tasks));
    const idsOf = (stepId: string) =>
      steps.find((step) => step.stepId === stepId)!.tasks.map((task) => task.task_id);
    expect(steps.map((step) => step.stepId)).toEqual(real.protocol.steps.map((step) => step.step_id));
    expect(idsOf('rate')).toEqual(['x-measurement-rr']);
    expect(idsOf('intervals')).toEqual(['x-measurement-qt']);
    expect(idsOf('conclusion')).toEqual([multi.task_id, grouped.task_id]);
    expect(idsOf('rhythm')).toEqual([]);
  });

  it('separates graded fields from self-check and leaves out the fields answered in tasks', () => {
    const steps = protocolSteps(real);
    const all = real.protocol.steps.flatMap((step) => step.fields);
    const ids = (fields: { field_id: string }[]) => fields.map((field) => field.field_id);
    const own = all.filter((field) => field.input !== 'task');
    expect(own.length).toBeLessThan(all.length);
    expect(ids(steps.flatMap((step) => step.graded))).toEqual(ids(own.filter((field) => field.graded)));
    expect(ids(steps.flatMap((step) => step.selfCheck))).toEqual(ids(own.filter((field) => !field.graded)));
  });

  it('knows which interval a task and a field ask for', () => {
    expect(['rr', 'pr', 'qrs', 'qt'].map((kind) => taskInterval(measure(kind, 1)))).toEqual([
      'rr',
      'pr',
      'qrs',
      'qt',
    ]);
    expect(taskInterval(multi)).toBeNull();
    expect(taskInterval({ ...multi, task_id: 'x-measurement-rr-note' })).toBeNull();
    const fields = ['hr_bpm', 'pq_ms', 'qrs_ms', 'qt_ms', 'qtc_bazett_ms'];
    expect(fields.map(fieldInterval)).toEqual(['rr', 'pr', 'qrs', 'qt', null]);
    expect((['rr', 'pr', 'qrs', 'qt'] as const).map(accuracyKey)).toEqual([
      'rr_ms',
      'pq_ms',
      'qrs_ms',
      'qt_ms',
    ]);
  });

  it('a measurement fills only the field of its own interval', () => {
    const result = (tool: string, deltaMs?: number) => ({ tool, deltaMs, text: '' }) as MeasurementResult;
    expect(measuredValue('rr', 'bpm', result('rr', 800))).toBe(75);
    expect(measuredValue('qt', 'ms', result('qt', 399.6))).toBe(400);
    expect(measuredValue('qt', 'ms', result('ruler', 380))).toBe(380);
    expect(measuredValue('qt', 'ms', result('rr', 800))).toBeNull();
    expect(measuredValue('qt', 'ms', result('amplitude'))).toBeNull();
    expect(measuredValue('rr', 'bpm', result('rr', 0))).toBeNull();
    expect(measuredValue(null, 'ms', result('qt', 400))).toBeNull();
    expect(measuredValue('qt', 'ms', null)).toBeNull();
  });
});

describe('errors of measurements', () => {
  const numbers = gradedFields(real.protocol)
    .map(({ field }) => field)
    .filter((field) => field.input === 'number');

  it('compares the answers of the tasks and of the protocol with the reference', () => {
    expect(numbers.length).toBeGreaterThan(0);
    const doc = caseWith(multi, measure('rr', 800), measure('qt', 400));
    const answers = { 'x-measurement-rr': { numeric: '790' }, 'x-measurement-qt': { numeric: 'нет' } };
    expect(measurementErrors(doc, answers, null)).toEqual([{ fieldId: 'rr_ms', absoluteError: 10 }]);
    const [field] = numbers;
    const typed = { [field.field_id]: { numeric: field.reference!.value! + 7 } };
    const errors = measurementErrors(doc, answers, typed);
    expect(errors).toHaveLength(2);
    expect(errors[1].fieldId).toBe(field.field_id);
    expect(errors[1].absoluteError).toBeCloseTo(7, 6);
  });

  it('is empty without answers and without a reference', () => {
    expect(measurementErrors(caseWith(multi, measure('rr', 800)), {}, {})).toEqual([]);
    const noAnswer = { ...measure('rr', 800), answer: undefined } as CaseTask;
    expect(measurementErrors(caseWith(noAnswer), { 'x-measurement-rr': { numeric: 1 } }, null)).toEqual([]);
  });

  it('a graded number without its tolerance gives no points', () => {
    const [field] = numbers;
    const steps = real.protocol.steps.map((step) => ({
      ...step,
      fields: step.fields.map((item) =>
        item.field_id === field.field_id
          ? { ...item, reference: { ...item.reference!, tolerance: undefined } }
          : item,
      ),
    }));
    const doc = { ...real, protocol: { ...real.protocol, steps } };
    const graded = gradeProtocol(doc, { [field.field_id]: { numeric: field.reference!.value! } });
    expect(graded.fields.find((item) => item.fieldId === field.field_id)).toMatchObject({ score: 0 });
  });
});

describe('quiz and hints', () => {
  const question = (id: string, type: string, correct_ids: string[]) =>
    ({ question_id: id, type, correct_ids, explanation: '', claim_ids: [] }) as unknown as QuizQuestion;
  const quiz = (count: number) =>
    ({
      module_id: 'M',
      quiz: Array.from({ length: count }, (_, i) => question(`q${i}`, 'single_choice', ['A'])),
    }) as unknown as LessonModule;

  it('one choice: two marked options are not an answer', () => {
    const single = question('q', 'single_choice', ['A']);
    expect(scoreQuizQuestion(single, ['A'])).toMatchObject({ score: 1, fullyCorrect: true });
    expect(scoreQuizQuestion(single, ['A', 'B'])).toMatchObject({ score: 0, fullyCorrect: false });
    expect(scoreQuizQuestion(single, ['B']).score).toBe(0);
    expect(scoreQuizQuestion(question('q', 'single_choice', ['A', 'B']), ['A']).score).toBe(0);
    const several = question('q', 'multiple_choice', ['A', 'B']);
    expect(scoreQuizQuestion(several, ['A'])).toMatchObject({ score: 0.5, fullyCorrect: false });
    expect(scoreQuizQuestion(several, ['A', 'B', 'C']).score).toBe(0.5);
  });

  it('a module is passed with exactly 70 %', () => {
    const answers = (right: number) =>
      Object.fromEntries(Array.from({ length: right }, (_, i) => [`q${i}`, ['A']]));
    expect(gradeQuiz(quiz(10), answers(7))).toMatchObject({ percentage: 70, passed: true, correctCount: 7 });
    expect(gradeQuiz(quiz(10), answers(6))).toMatchObject({ passed: false, correctCount: 6 });
    expect(gradeQuiz(quiz(0), {})).toMatchObject({ score: 0, percentage: 0, passed: false });
  });

  it('hints name the parts of the task and the lead, one for every task', () => {
    const noLead = { ...measure('qt', 400), reference: {} } as CaseTask;
    const doc = caseWith(grouped, multi, measure('rr', 800), noLead);
    const hints = getDetectiveHints({ ...doc, focus: { ...doc.focus!, lead: 'V2' } });
    expect(hints).toHaveLength(4);
    expect(hints[0]).toContain('Ритм, Ось');
    expect(hints[1]).toContain('каждый вариант');
    expect(hints[2]).toContain('в отведении V5 ');
    expect(hints[3]).toContain('в отведении V2 ');
    // The records name the lead «ii»; the student sees «II».
    expect(getDetectiveHints(real).at(-1)).toContain('в отведении II ');
    expect(getDetectiveHints({ ...doc, focus: undefined } as typeof doc)[3]).toContain('в отведении II ');
    expect(getDetectiveHints(caseWith({ ...measure('rr', 800), reference: undefined } as CaseTask))).toEqual(
      [],
    );
  });
});
