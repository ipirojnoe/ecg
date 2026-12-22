import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { gradeCase, gradeProtocol } from '../../src/education/grading';
import { gradedFields, PROTOCOL_FIELD_POINTS } from '../../src/education/protocol';
import { CaseSchema, ProtocolOptionsSchema } from '../../src/medical/schemas';
import type { ClinicalCase } from '../../src/medical/schemas';

// Task T2.6: only graded protocol fields give points (decisions D-06, D-18).
const DATA = join(__dirname, '..', '..', 'public', 'data');
const readJson = (path: string): unknown => JSON.parse(readFileSync(join(DATA, path), 'utf8'));
const base = CaseSchema.parse(readJson('cases/case-ludb-1.json'));
const task = base.tasks.find((t) => t.task_id.endsWith('-diagnosis'))!;
const allCorrect = {
  [task.task_id]: { groups: Object.fromEntries(task.groups!.map((g) => [g.id, g.correct_ids])) },
};

const annotation = {
  source: 'manual_annotation' as const,
  annotation_file: 'medical/annotations/ludb-1.json',
};
const caseDoc: ClinicalCase = {
  ...base,
  protocol: {
    steps: [
      {
        step_id: 'rhythm',
        fields: [
          {
            field_id: 'rhythm',
            input: 'select',
            graded: true,
            options_ref: 'protocol_rhythms',
            reference: { source: 'physician_label', correct_ids: ['DX-003'] },
          },
        ],
      },
      {
        step_id: 'rate',
        fields: [
          {
            field_id: 'hr_bpm',
            input: 'number',
            graded: true,
            reference: { ...annotation, value: 45.4, unit: 'bpm', tolerance: 5 },
          },
        ],
      },
      {
        step_id: 'axis',
        fields: [{ field_id: 'axis_category', input: 'select', graded: false, options_ref: 'protocol_axis' }],
      },
      { step_id: 'intervals', fields: [{ field_id: 'qt_ms', input: 'number', graded: false }] },
      { step_id: 'st_t', fields: [{ field_id: 'st_t', input: 'select', graded: false }] },
      {
        step_id: 'conclusion',
        fields: [
          {
            field_id: 'findings',
            input: 'task',
            graded: true,
            task_ref: task.task_id,
            reference: { source: 'physician_label' },
          },
          { field_id: 'free_text', input: 'text', graded: false },
        ],
      },
    ],
  },
};
const fieldScore = (responses: Parameters<typeof gradeProtocol>[1], fieldId: string): number | undefined =>
  gradeProtocol(caseDoc, responses).fields.find((f) => f.fieldId === fieldId)?.score;

describe('gradeProtocol (T2.6)', () => {
  it('scores only graded fields; self-check fields and free text change nothing', () => {
    const answers = { rhythm: { selected: 'DX-003' }, hr_bpm: { numeric: 45 } };
    const result = gradeProtocol(caseDoc, answers, allCorrect);
    expect(result.fields).toEqual([
      { stepId: 'rhythm', fieldId: 'rhythm', score: 1, correct: true, inTask: false },
      { stepId: 'rate', fieldId: 'hr_bpm', score: 1, correct: true, inTask: false },
      { stepId: 'conclusion', fieldId: 'findings', score: 1, correct: true, inTask: true },
    ]);
    expect(result).toMatchObject({ score: 3, maxScore: 3, percentage: 100 });
    const extra = {
      ...answers,
      axis_category: { selected: 'AXIS_RIGHT' },
      qt_ms: { numeric: 1 },
      free_text: { text: 'Любой текст заключения' },
    };
    expect(gradeProtocol(caseDoc, extra, allCorrect)).toEqual(result);
  });

  it('accepts a number exactly at the tolerance and rejects it beyond', () => {
    expect(fieldScore({ hr_bpm: { numeric: 50.4 } }, 'hr_bpm')).toBe(1);
    expect(fieldScore({ hr_bpm: { numeric: '40,4' } }, 'hr_bpm')).toBe(1);
    expect(fieldScore({ hr_bpm: { numeric: 50.5 } }, 'hr_bpm')).toBe(0);
    expect(fieldScore({ hr_bpm: { numeric: 40.3 } }, 'hr_bpm')).toBe(0);
  });

  it('gives 0 for empty and wrong answers', () => {
    const empty = gradeProtocol(caseDoc, {});
    expect(empty).toMatchObject({ score: 0, maxScore: 3, percentage: 0 });
    expect(empty.fields.every((f) => f.score === 0 && !f.correct)).toBe(true);
    const blank = { rhythm: { selected: null }, hr_bpm: { numeric: '' } };
    expect(gradeProtocol(caseDoc, blank).score).toBe(0);
    expect(fieldScore({ rhythm: { selected: '' } }, 'rhythm')).toBe(0);
    expect(fieldScore({ rhythm: { selected: 'DX-001' } }, 'rhythm')).toBe(0);
  });

  it('takes the partial score of the linked task', () => {
    const [first, ...rest] = task.groups!;
    const partial = { groups: { [first!.id]: first!.correct_ids } };
    const result = gradeProtocol(caseDoc, {}, { [task.task_id]: partial });
    const findings = result.fields.find((f) => f.fieldId === 'findings')!;
    expect(findings.score).toBeCloseTo(1 / (rest.length + 1));
    expect(findings.correct).toBe(false);
    expect(result.percentage).toBe(8.3);
  });

  it('gives 0, not an error, for a broken reference', () => {
    const broken = structuredClone(caseDoc);
    broken.protocol.steps[0]!.fields[0]!.reference = null;
    broken.protocol.steps[1]!.fields[0]!.reference = annotation;
    broken.protocol.steps[5]!.fields[0]!.task_ref = 'missing-task';
    const answers = { rhythm: { selected: 'DX-003' }, hr_bpm: { numeric: 45 } };
    expect(gradeProtocol(broken, answers, allCorrect).score).toBe(0);
  });

  it('has no percentage when nothing is graded', () => {
    const selfCheck = structuredClone(caseDoc);
    for (const step of selfCheck.protocol.steps) for (const field of step.fields) field.graded = false;
    expect(gradeProtocol(selfCheck, {})).toEqual({ fields: [], score: 0, maxScore: 0, percentage: null });
  });
});

describe('gradeCase with the protocol (T5.2)', () => {
  const taskPoints = caseDoc.tasks.reduce((sum, t) => sum + t.weight, 0);
  const answers = { rhythm: { selected: 'DX-003' }, hr_bpm: { numeric: 45 } };

  it('adds 10 points for every graded field that is not answered in a task', () => {
    const result = gradeCase(caseDoc, allCorrect, answers);
    expect(result.maxScore).toBe(taskPoints + 2 * PROTOCOL_FIELD_POINTS);
    expect(result.totalScore).toBe(task.weight + 2 * PROTOCOL_FIELD_POINTS);
    const half = gradeCase(caseDoc, allCorrect, { hr_bpm: { numeric: 45 } });
    expect(half.totalScore).toBe(task.weight + PROTOCOL_FIELD_POINTS);
    expect(half.maxScore).toBe(result.maxScore);
  });

  it('counts only the tasks in the quick mode', () => {
    const quick = gradeCase(caseDoc, allCorrect);
    expect(quick).toMatchObject({ protocol: null, maxScore: taskPoints, totalScore: task.weight });
  });

  it('is not changed by self-check fields and free text', () => {
    const extra = { ...answers, axis_category: { selected: 'AXIS_LEFT' }, qt_ms: { numeric: 1 } };
    const result = gradeCase(caseDoc, allCorrect, { ...extra, free_text: { text: 'Синусовый ритм' } });
    expect(result).toEqual(gradeCase(caseDoc, allCorrect, answers));
  });
});

describe('published protocols', () => {
  const options = ProtocolOptionsSchema.parse(readJson('medical/protocol_options.json'));
  const cases = readdirSync(join(DATA, 'cases'))
    .filter((f) => f.startsWith('case-'))
    .map((f) => CaseSchema.parse(readJson(`cases/${f}`)));

  it('gives full marks for the reference answers of every case', () => {
    for (const c of cases) {
      const graded = gradedFields(c.protocol);
      const answers = Object.fromEntries(
        graded.map(({ field }) => [
          field.field_id,
          { selected: field.reference?.correct_ids?.[0], numeric: field.reference?.value },
        ]),
      );
      const tasks = Object.fromEntries(
        c.tasks.map((t) => [
          t.task_id,
          {
            selected: t.correct_ids,
            groups: Object.fromEntries((t.groups ?? []).map((g) => [g.id, g.correct_ids])),
            numeric: t.answer?.value,
          },
        ]),
      );
      const result = gradeProtocol(c, answers, tasks);
      expect(result.score, c.case_id).toBeCloseTo(graded.length);
      const total = gradeCase(c, tasks, answers);
      expect(total, c.case_id).toMatchObject({ percentage: 100, maxScore: c.max_score });
    }
  });

  it('refers only to published answer lists and their options', () => {
    for (const c of cases)
      for (const field of c.protocol.steps.flatMap((s) => s.fields)) {
        if (field.input !== 'select') continue;
        const ids = options.lists[field.options_ref!]?.options.map((o) => o.id) ?? [];
        expect(ids.length, `${c.case_id}/${field.field_id}`).toBeGreaterThan(1);
        for (const id of field.reference?.correct_ids ?? []) expect(ids).toContain(id);
      }
  });

  it('keeps field ids unique, because answers are stored by field id', () => {
    for (const c of cases) {
      const ids = c.protocol.steps.flatMap((s) => s.fields.map((f) => f.field_id));
      expect(new Set(ids).size, c.case_id).toBe(ids.length);
    }
  });
});
