// Plan task T5.2 and T5.5: the stepwise protocol is scored by the manual annotation, the review shows its proof.
import { expect, test } from '@playwright/test';
import {
  answerAllTasksCorrect,
  answerProtocol,
  attachErrorCollector,
  getEcgState,
  loadCase,
  loadManifest,
  openCase,
  openSheet,
  percentOf,
  type CaseDoc,
} from '../helpers';

const ownNumbers = ({ protocol }: CaseDoc) =>
  protocol.steps.flatMap((s) => s.fields).filter((f) => f.graded && f.input === 'number');
/** The first record of the manifest with a manual annotation and the fullest protocol. */
const caseDoc = loadManifest()
  .selected.filter((item) => item.has_annotations)
  .map((item) => loadCase(item.case_id))
  .reduce((best, doc) => (ownNumbers(doc).length > ownNumbers(best).length ? doc : best));

test.describe('Stepwise protocol', () => {
  test(`${caseDoc.case_id}: values within the tolerance give 100 %, beyond it a part of the points`, async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    const numbers = ownNumbers(caseDoc);
    expect(numbers.length).toBeGreaterThanOrEqual(4);
    const narrowest = Math.min(...numbers.map((f) => f.reference!.tolerance!));
    const widest = Math.max(...numbers.map((f) => f.reference!.tolerance!));

    await openCase(page, caseDoc.case_id);
    await answerAllTasksCorrect(page, caseDoc);
    expect(await answerProtocol(page, caseDoc, narrowest - 1)).toBeGreaterThanOrEqual(numbers.length);
    await page.getByTestId('submit-case').click();
    await expect(page.getByTestId('result-percentage')).toHaveText('100%');
    await expect(page.getByTestId('result-status')).toHaveText('Зачтено');

    await page.getByTestId('case-retry').click();
    await answerAllTasksCorrect(page, caseDoc);
    await answerProtocol(page, caseDoc, widest + 1);
    await page.getByTestId('submit-case').click();
    await expect(page.getByTestId('results-screen')).toBeVisible();
    const tasks = caseDoc.tasks.reduce((sum, task) => sum + task.weight, 0);
    const own = caseDoc.protocol.steps
      .flatMap((s) => s.fields)
      .filter((f) => f.graded && f.input !== 'task').length;
    const max = tasks + own * 10;
    const expected = ((max - numbers.length * 10) / max) * 100;
    const percent = percentOf(await page.getByTestId('result-percentage').textContent());
    expect(Math.abs(percent - expected)).toBeLessThan(0.1);
    expect(errors).toEqual([]);
  });

  test('«Показать на ЭКГ» marks the annotated interval in its lead', async ({ page }) => {
    await openSheet(page, caseDoc.case_id);
    await page.getByTestId('submit-case').click();
    await expect(page.getByTestId('ecg-highlight-0')).toHaveCount(0);
    const qrs = ownNumbers(caseDoc).find((f) => f.field_id === 'qrs_ms')!;
    await page.getByRole('button', { name: 'Показать на ЭКГ: QRS', exact: true }).click();
    const mark = page.getByTestId('ecg-highlight-0');
    await expect(mark).toBeVisible();
    const { layout } = await getEcgState(page);
    const box = (await mark.boundingBox())!;
    const canvas = (await page.getByTestId('case-ecg').boundingBox())!;
    expect(Math.abs(box.width / layout.pxPerMs - qrs.reference!.value!)).toBeLessThanOrEqual(
      2 / layout.pxPerMs,
    );
    const cell = layout.cells.find(
      (c) =>
        Math.abs(c.y - (box.y - canvas.y)) <= 1 &&
        box.x - canvas.x >= c.x - 1 &&
        box.x - canvas.x <= c.x + c.width,
    );
    expect(cell?.lead.toLowerCase()).toBe('ii');
  });

  test('the place of the panel follows the width of the window and keeps the answers', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await openCase(page, caseDoc.case_id);
    await page.getByTestId('protocol-field-qrs_ms').fill('111');
    const checked = await page.locator('input[type="checkbox"]').first().getAttribute('data-testid');
    await page.getByTestId(checked!).check();
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(page.getByTestId('case-bottom-sheet')).toHaveAttribute('data-position', 'collapsed');
    await page.getByTestId('case-panel-toggle').click();
    await expect(page.getByTestId('protocol-field-qrs_ms')).toHaveValue('111');
    await page.setViewportSize({ width: 800, height: 1000 });
    await page.getByTestId('case-panel-toggle').click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByTestId('protocol-field-qrs_ms')).toHaveValue('111');
    await expect(page.getByTestId(checked!)).toBeChecked();
  });
});
