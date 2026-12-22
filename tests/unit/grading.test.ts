import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import {
  getDetectiveHints,
  gradeCase,
  gradeQuiz,
  parseNumericInput,
  scoreMultiSelect,
  scoreNumeric,
  scoreQuizQuestion,
  scoreTask,
} from '../../src/education/grading';
import {
  CaseSchema,
  CurriculumSchema,
  type ClinicalCase,
  type LessonModule,
} from '../../src/medical/schemas';

const ROOT = process.cwd();
const loadCase = (id: string): ClinicalCase =>
  CaseSchema.parse(JSON.parse(readFileSync(join(ROOT, 'public/data/cases', `${id}.json`), 'utf8')));
const curriculum = CurriculumSchema.parse(
  JSON.parse(readFileSync(join(ROOT, 'public/data/lessons/curriculum.json'), 'utf8')),
);

function correctResponses(caseDoc: ClinicalCase) {
  const responses: Record<string, any> = {};
  for (const t of caseDoc.tasks) {
    if (t.type === 'multi_select') responses[t.task_id] = { selected: [...(t.correct_ids ?? [])] };
    else if (t.type === 'grouped_select') {
      responses[t.task_id] = {
        groups: Object.fromEntries((t.groups ?? []).map((g) => [g.id, [...g.correct_ids]])),
      };
    } else if (t.type === 'numeric') responses[t.task_id] = { numeric: t.answer!.value };
  }
  return responses;
}

describe('grading', () => {
  it('scores multi-select with partial credit and wrong-selection penalty', () => {
    expect(scoreMultiSelect(['A', 'B'], ['A', 'B'], 60)).toBe(60);
    expect(scoreMultiSelect(['A'], ['A', 'B'], 60)).toBe(30);
    expect(scoreMultiSelect(['A', 'B', 'C'], ['A', 'B'], 60)).toBe(30);
    expect(scoreMultiSelect(['C'], ['A', 'B'], 60)).toBe(0);
    expect(scoreMultiSelect([], ['A', 'B'], 60)).toBe(0);
    expect(scoreMultiSelect(['A', 'A'], ['A', 'B'], 60)).toBe(30);
    expect(scoreMultiSelect(['A', 'C'], ['A', 'B'], 60, false)).toBe(30);
    expect(scoreMultiSelect(['A', 'B'], [], 60)).toBe(0);
    expect(() => scoreMultiSelect([], ['A'], -1)).toThrow();
  });

  it('property: multi-select score stays within bounds and wrong answers never increase it', () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.constantFrom('A', 'B', 'C', 'D', 'E'), { maxLength: 5 }),
        fc.uniqueArray(fc.constantFrom('A', 'B', 'C', 'D', 'E'), { maxLength: 5 }),
        fc.double({ min: 0, max: 100, noNaN: true }),
        fc.constantFrom('X', 'Y', 'Z'),
        (selected, correct, weight, extraWrong) => {
          if (correct.length === 0) return;
          const base = scoreMultiSelect(selected, correct, weight);
          expect(base).toBeGreaterThanOrEqual(0);
          expect(base).toBeLessThanOrEqual(weight + 1e-9);
          const withWrong = scoreMultiSelect([...selected, extraWrong], correct, weight);
          expect(withWrong).toBeLessThanOrEqual(base + 1e-9);
          const exact = scoreMultiSelect(correct, correct, weight);
          expect(exact).toBeCloseTo(weight, 9);
        },
      ),
      { numRuns: 150 },
    );
  });

  it('parses and scores numeric answers within tolerance', () => {
    expect(parseNumericInput('120')).toBe(120);
    expect(parseNumericInput(' 120,5 ')).toBe(120.5);
    expect(parseNumericInput('12e2')).toBeNaN();
    expect(parseNumericInput('abc')).toBeNaN();
    expect(parseNumericInput('')).toBeNaN();
    expect(parseNumericInput(null)).toBeNaN();
    expect(parseNumericInput(Number.POSITIVE_INFINITY)).toBeNaN();
    const answer = { value: 800, tolerance: 20 };
    expect(scoreNumeric(800, answer, 40)).toBe(40);
    expect(scoreNumeric(780, answer, 40)).toBe(40);
    expect(scoreNumeric(820, answer, 40)).toBe(40);
    expect(scoreNumeric(779.9, answer, 40)).toBe(0);
    expect(scoreNumeric('800,0', answer, 40)).toBe(40);
    expect(scoreNumeric('abc', answer, 40)).toBe(0);
    expect(scoreNumeric(800, { value: Number.NaN, tolerance: 20 }, 40)).toBe(0);
    expect(scoreNumeric(800, { value: 800, tolerance: -1 }, 40)).toBe(0);
  });

  it('scores real multi-select, grouped-select and numeric case tasks', () => {
    const caseDoc = loadCase('case-ludb-83');
    expect(caseDoc.tasks.map((t) => t.type)).toEqual(['grouped_select', 'numeric']);
    const responses = correctResponses(caseDoc);
    const graded = gradeCase(caseDoc, responses);
    expect(graded.totalScore).toBe(100);
    expect(graded.percentage).toBe(100);
    expect(graded.passedFlag).toBe(true);
    expect(graded.correctTaskCount).toBe(2);

    const empty = gradeCase(caseDoc, {});
    expect(empty.totalScore).toBe(0);
    expect(empty.passedFlag).toBe(false);
    expect(empty.answeredTaskCount).toBe(0);

    const groupedTask = caseDoc.tasks[0];
    const firstGroup = groupedTask.groups![0];
    const partialResponses = {
      [groupedTask.task_id]: {
        groups: { [firstGroup.id]: firstGroup.correct_ids.slice(0, 1) },
      },
    };
    const partialGrouped = scoreTask(groupedTask, partialResponses[groupedTask.task_id]);
    expect(partialGrouped.score).toBeGreaterThan(0);
    expect(partialGrouped.score).toBeLessThan(groupedTask.weight);
    expect(partialGrouped.partiallyCorrect).toBe(true);

    const numericTask = caseDoc.tasks[1];
    const partialNumeric = gradeCase(caseDoc, {
      ...responses,
      [numericTask.task_id]: { numeric: numericTask.answer!.value + numericTask.answer!.tolerance + 1 },
    });
    expect(partialNumeric.totalScore).toBe(60);
    expect(partialNumeric.failedTaskCount).toBe(1);
  });

  it('scores real annotation multi-select and case with only one task', () => {
    const mit = loadCase('case-mitbih-200');
    const graded = gradeCase(mit, correctResponses(mit));
    expect(graded.totalScore).toBe(100);
    const partial = gradeCase(mit, {
      [mit.tasks[0].task_id]: { selected: [(mit.tasks[0].correct_ids ?? [])[0]] },
    });
    expect(partial.totalScore).toBeGreaterThan(0);
    expect(partial.totalScore).toBeLessThan(100);

    // A one-task PTB-XL case (grouped by canonical sections since T1.4): picking a wrong option in every
    // section scores zero, while the response still counts as answered.
    const ptb = loadCase('case-ptbxl-3');
    expect(ptb.tasks.map((t) => t.type)).toEqual(['grouped_select']);
    const ptbTask = ptb.tasks[0];
    const wrongGroups = Object.fromEntries(
      (ptbTask.groups ?? []).map((g) => [g.id, [g.options.find((o) => !g.correct_ids.includes(o.id))!.id]]),
    );
    const wrong = gradeCase(ptb, { [ptbTask.task_id]: { groups: wrongGroups } });
    expect(wrong.totalScore).toBe(0);
    expect(wrong.failedTaskCount).toBe(1);
    expect(wrong.answeredTaskCount).toBe(1);
    expect(gradeCase(ptb, correctResponses(ptb)).totalScore).toBe(100);

    // Empty selections are not answers.
    const blank = gradeCase(mit, {
      [mit.tasks[0].task_id]: { selected: [] },
      [mit.tasks[1].task_id]: { numeric: '  ' },
    });
    expect(blank.answeredTaskCount).toBe(0);
    expect(
      gradeCase(ptb, { [ptbTask.task_id]: { groups: { [ptbTask.groups![0].id]: [] } } }).answeredTaskCount,
    ).toBe(0);
  });

  it('grades quiz questions and whole modules with partial multi-choice credit', () => {
    const module: LessonModule = curriculum.modules[0];
    const single = module.quiz.find((q) => q.type === 'single_choice')!;
    expect(scoreQuizQuestion(single, single.correct_ids).fullyCorrect).toBe(true);
    expect(scoreQuizQuestion(single, []).score).toBe(0);
    expect(scoreQuizQuestion(single, ['wrong']).score).toBe(0);
    const multi = module.quiz.find((q) => q.type === 'multi_choice')!;
    const multiPartial = scoreQuizQuestion(multi, [multi.correct_ids[0]]);
    expect(multiPartial.score).toBeGreaterThan(0);
    expect(multiPartial.score).toBeLessThan(1);

    const correctAnswers: Record<string, string[]> = {};
    for (const q of module.quiz) correctAnswers[q.question_id] = [...q.correct_ids];
    const full = gradeQuiz(module, correctAnswers);
    expect(full.percentage).toBe(100);
    expect(full.passed).toBe(true);
    const blank = gradeQuiz(module, {});
    expect(blank.score).toBe(0);
    expect(blank.passed).toBe(false);
    const wrongAnswers: Record<string, string[]> = {};
    for (const q of module.quiz) wrongAnswers[q.question_id] = ['definitely-wrong'];
    const wrong = gradeQuiz(module, wrongAnswers);
    expect(wrong.score).toBe(0);
    expect(wrong.passed).toBe(false);
  });

  it('generates detective hints without giving away exact answers', () => {
    const caseDoc = loadCase('case-ludb-83');
    const hints = getDetectiveHints(caseDoc);
    expect(hints.length).toBeGreaterThan(0);
    for (const h of hints) {
      expect(h.length).toBeGreaterThan(10);
      expect(h).not.toContain('DX-020');
    }
    const mit = loadCase('case-mitbih-200');
    expect(mit.tasks[0].type).toBe('multi_select');
    const mitHints = getDetectiveHints(mit);
    expect(mitHints).toContain('Проверьте по записи каждый вариант. Верных вариантов может быть несколько.');
    // Neither the number of correct variants nor any of them may be named.
    const { options, correct_ids: correct } = mit.tasks[0];
    for (const { id, label } of options!.filter((o) => correct!.includes(o.id)))
      for (const hint of mitHints) {
        expect(hint).not.toContain(id);
        expect(hint).not.toContain(label);
      }
  });
});
