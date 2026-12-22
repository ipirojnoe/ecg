// [CHK-E2E-04] before submission the case UI does not reveal the diagnosis (all cases)
// [CHK-E2E-05] clinical context shows human-readable age/sex from data (all cases)
// [CHK-E2E-06] review screen names answers by label, never by internal id; shows correct answers and rationale
import { expect, test } from '@playwright/test';
import { INTERNAL_ID_PATTERNS, caseIndex, labelOf, loadCase, mainTextExcluding, openRoute } from './helpers';

const ANSWER_SCOPE = ['[data-answer-option]', '[data-answer-group]', '[data-provenance="true"]'];

for (const entry of caseIndex) {
  test(`[CHK-E2E-04] ${entry.case_id}: no diagnosis leakage before submission`, async ({ page }) => {
    const doc = loadCase(entry.case_id);
    await openRoute(page, `#/case/${entry.case_id}?mode=free`, 'page-case');
    await expect(page.getByTestId('case-review')).toHaveCount(0);
    const text = (await mainTextExcluding(page, ANSWER_SCOPE)).toLowerCase();
    const title = (await page.title()).toLowerCase();
    const names: string[] = [
      ...(doc.normalized_diagnoses ?? []).map((d) => d.name_ru),
      ...(doc.section_titles ?? []),
    ];
    for (const name of names) {
      expect(text.includes(name.toLowerCase()), `leaks «${name}»`).toBe(false);
      expect(title.includes(name.toLowerCase()), `title leaks «${name}»`).toBe(false);
    }
    await expect(page.getByTestId('case-dataset-labels')).toHaveCount(0);
  });

  test(`[CHK-E2E-05] ${entry.case_id}: clinical context is human-readable and matches data`, async ({
    page,
  }) => {
    const doc = loadCase(entry.case_id);
    await openRoute(page, `#/case/${entry.case_id}?mode=free`, 'page-case');
    const ctx = doc.clinical_context;
    if (!ctx) throw new Error(`${entry.case_id}: clinical_context missing in data (CHK-CASE-05)`);
    await expect(page.getByTestId('case-context-age')).toHaveText(ctx.age_display);
    await expect(page.getByTestId('case-context-sex')).toHaveText(ctx.sex_display);
    const contextText = await page.getByTestId('case-clinical-context').innerText();
    expect(contextText).not.toMatch(/300(\.0)?|\b\d+\.0\b|Пол\s*[01]\b|\bMale\b|\bFemale\b/);
    if ((ctx.medications ?? []).length > 0)
      await expect(page.getByTestId('case-context-medications')).toBeVisible();
    await expect(page.getByTestId('case-disclaimer')).toBeVisible();
    await expect(page.getByTestId('case-expert-status')).toBeVisible();
  });
}

const reviewSample = caseIndex.filter((_, i) => i % 7 === 0);
for (const entry of reviewSample) {
  test(`[CHK-E2E-06] ${entry.case_id}: review uses labels and explains every option`, async ({ page }) => {
    const doc = loadCase(entry.case_id);
    await openRoute(page, `#/case/${entry.case_id}?mode=free`, 'page-case');
    const choiceTasks = doc.tasks.filter((t) => t.options || t.groups);
    for (const task of choiceTasks) {
      if (task.options) await page.getByTestId(`option-${task.task_id}-${task.options[0].id}`).check();
      for (const g of task.groups ?? [])
        await page.getByTestId(`option-${task.task_id}-${g.id}-${g.options[0].id}`).check();
    }
    await page.getByTestId('submit-case').click();
    await expect(page.getByTestId('case-review')).toBeVisible();
    for (const task of choiceTasks) {
      const yours = page.getByTestId(`review-your-answer-${task.task_id}`);
      const correct = page.getByTestId(`review-correct-answer-${task.task_id}`);
      if (task.options) {
        await expect(yours).toContainText(task.options[0].label);
        for (const id of task.correct_ids ?? [])
          await expect(correct).toContainText(labelOf(task.options, id));
        for (const o of task.options)
          await expect(page.getByTestId(`review-option-rationale-${o.id}`).first()).toBeAttached();
      }
      for (const g of task.groups ?? []) {
        await expect(yours).toContainText(g.options[0].label);
        for (const id of g.correct_ids) await expect(correct).toContainText(labelOf(g.options, id));
      }
    }
    const text = await mainTextExcluding(page, ['[data-provenance="true"]']);
    const hits = INTERNAL_ID_PATTERNS.flatMap((p) =>
      p.rx.test(text) ? [`${p.id}: ${text.match(p.rx)?.[0]}`] : [],
    );
    expect(hits).toEqual([]);
    await expect(page.getByTestId('case-dataset-labels')).toBeAttached();
  });
}
