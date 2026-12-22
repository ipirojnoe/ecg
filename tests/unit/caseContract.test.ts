import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CaseSchema } from '../../src/medical/schemas';

// Task T1.1: the browser contract rejects the same invalid cases as the Pydantic model
// (Python twins: tests/medical/test_case_contract.py).
const ROOT = join(__dirname, '..', '..');
const base = JSON.parse(readFileSync(join(ROOT, 'public/data/cases/case-ludb-1.json'), 'utf8')) as Record<
  string,
  unknown
>;
// ludb-1 may itself be disputed by the answer-key cross-check (T1.9); the contract tests
// start from a neutral copy so that "disputed without a note" really has no note.
base.expert_review_status = 'not_expert_reviewed';
delete base.review_note;
const clone = (): Record<string, unknown> => structuredClone(base);

const gradedSelect = {
  field_id: 'rhythm',
  input: 'select',
  graded: true,
  options_ref: 'rhythm',
  reference: { source: 'physician_label', correct_ids: ['DX-001'] },
};
const protocol = (field: Record<string, unknown>) => ({
  steps: ['rhythm', 'rate', 'axis', 'intervals', 'st_t', 'conclusion'].map((step_id) => ({
    step_id,
    fields: [{ ...field, field_id: step_id }],
  })),
});
const messages = (data: unknown): string =>
  CaseSchema.safeParse(data)
    .error?.issues.map((i) => `${i.path.join('.')}: ${i.message}`)
    .join('\n') ?? '';

describe('case contract (T1.1)', () => {
  it('accepts the published case and a rebuilt protocol', () => {
    expect(CaseSchema.safeParse(base).success).toBe(true);
    expect(CaseSchema.safeParse({ ...clone(), protocol: protocol(gradedSelect) }).success).toBe(true);
  });

  it('rejects a case without clinical_context', () => {
    const c = clone();
    delete c.clinical_context;
    expect(messages(c)).toContain('clinical_context');
  });

  it('rejects a disputed case without a Russian review_note of at least 40 characters', () => {
    expect(messages({ ...clone(), expert_review_status: 'disputed' })).toMatch(/review_note/);
    expect(
      messages({
        ...clone(),
        expert_review_status: 'disputed',
        review_note: 'Check the rhythm label of this ECG please.',
      }),
    ).toMatch(/review_note/);
    expect(
      CaseSchema.safeParse({
        ...clone(),
        expert_review_status: 'disputed',
        review_note: 'Требует проверки экспертом. Тип АВ-блокады II степени в метке не указан.',
      }).success,
    ).toBe(true);
  });

  it('rejects a case without a protocol and an option without a rationale', () => {
    const c = clone();
    delete c.protocol;
    expect(messages(c)).toContain('protocol');
    const d = clone();
    const tasks = d.tasks as { groups?: { options: Record<string, unknown>[] }[] }[];
    delete tasks.find((t) => t.groups?.length)!.groups![0].options[0].rationale;
    expect(messages(d)).toContain('rationale');
  });

  it('rejects a graded protocol field without a reference', () => {
    const { reference: _omitted, ...withoutReference } = gradedSelect;
    expect(messages({ ...clone(), protocol: protocol(withoutReference) })).toMatch(/reference/);
    expect(
      CaseSchema.safeParse({ ...clone(), protocol: protocol({ ...withoutReference, graded: false }) })
        .success,
    ).toBe(true);
  });

  it('rejects a title that is not «ЭКГ № NNN» for the display number', () => {
    expect(messages({ ...clone(), title: 'Учебная запись LUDB #1' })).toMatch(/title/);
    expect(messages({ ...clone(), display_number: (base.display_number as number) + 1 })).toMatch(/title/);
  });

  it('rejects unknown keys (strict contract)', () => {
    expect(messages({ ...clone(), anamnesis: 'Выдуманный анамнез' })).toMatch(/anamnesis|Unrecognized/);
  });
});
