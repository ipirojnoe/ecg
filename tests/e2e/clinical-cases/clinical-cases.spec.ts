import { expect, test, type Page } from '@playwright/test';
import {
  answerAllTasksCorrect,
  attachErrorCollector,
  chooseQuickMode,
  formatMs,
  getEcgState,
  loadCase,
  openCase,
  plain,
  waitForEcg,
} from '../helpers';

async function gotoHash(page: Page, hash: string): Promise<void> {
  await page.goto(`./#/${hash.replace(/^#?\/?/, '')}`);
}

test.describe('Clinical cases — partial scoring, annotation tasks and provenance', () => {
  test('grouped_select partial scoring on canonical groups yields 50% and full error review', async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    const caseDoc = loadCase('case-ptbxl-3');
    const task = caseDoc.tasks[0];
    expect(task.type).toBe('grouped_select');
    // Canonical groups (T1.4): rhythm/conduction, morphology, ischemia/repolarization, other.
    expect(task.groups!.map((g) => g.id)).toEqual([
      'rhythm_conduction',
      'morphology',
      'ischemia_repolarization',
      'other',
    ]);
    await openCase(page, 'case-ptbxl-3');
    await chooseQuickMode(page);
    // Answer two of four groups correctly; the other two stay empty -> exactly half of the grouped task credit.
    for (const group of task.groups!.slice(0, 2)) {
      for (const id of group.correct_ids) {
        await page.getByTestId(`option-${task.task_id}-${group.id}-${id}`).check();
      }
    }
    await page.getByTestId('submit-case').click();
    await expect(page.getByTestId('results-screen')).toBeVisible();
    await expect(page.getByTestId('result-percentage')).toHaveText('50%');
    await expect(page.getByTestId('result-status')).toHaveText('Не зачтено');
    const feedback = page.getByTestId(`review-task-${task.task_id}`);
    await expect(feedback.getByTestId('result-task-score')).toContainText('50 из 100');
    // Answers are named, not coded; identifiers stay in the source data of the record.
    const yours = page.getByTestId(`review-your-answer-${task.task_id}`);
    const correct = page.getByTestId(`review-correct-answer-${task.task_id}`);
    await expect(yours).toContainText('Синусовый ритм');
    await expect(yours).not.toContainText('Нормальная ЭКГ');
    await expect(correct).toContainText('Синусовый ритм');
    await expect(correct).toContainText('Нормальная ЭКГ');
    await expect(feedback).not.toContainText('EXT-18');
    await expect(page.getByTestId('case-dataset-labels')).toContainText('Критерии заданий:');
    await expect(page.getByTestId('case-dataset-labels')).toContainText('DX-001');
    await expect(page.getByTestId('case-dataset-labels')).toContainText('EXT-18');
    await expect(page.getByTestId('case-dataset-labels')).toContainText(caseDoc.source_labels_note);
    expect(errors).toEqual([]);
  });

  test('MIT-BIH annotation multi-select + numeric RR: wrong selections penalized, correct answer 100%, overlay shown', async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    const caseDoc = loadCase('case-mitbih-200');
    const annotationTask = caseDoc.tasks.find((t) => t.task_id.endsWith('-annotations'))!;
    const numericTask = caseDoc.tasks.find((t) => t.type === 'numeric')!;
    expect(annotationTask.type).toBe('multi_select');
    await openCase(page, 'case-mitbih-200');
    await chooseQuickMode(page);
    // Wrong-selection penalty: all 4 correct + 1 wrong -> 3/4 * 60 = 45; numeric 0 -> 45%.
    for (const id of annotationTask.correct_ids!) {
      await page.getByTestId(`option-${annotationTask.task_id}-${id}`).check();
    }
    await page.getByTestId(`option-${annotationTask.task_id}-Q`).check();
    await page.getByTestId('submit-case').click();
    await expect(page.getByTestId('results-screen')).toBeVisible();
    await expect(page.getByTestId('result-percentage')).toHaveText('45%');
    await expect(
      page.getByTestId(`result-task-${annotationTask.task_id}`).getByTestId('result-task-score'),
    ).toContainText('45 из 60');
    await expect(page.getByTestId(`result-task-${annotationTask.task_id}`)).toHaveAttribute(
      'data-status',
      'partial',
    );
    // Retry with fully correct answers.
    await page.getByTestId('case-retry').click();
    await answerAllTasksCorrect(page, caseDoc);
    await page.getByTestId('submit-case').click();
    await expect(page.getByTestId('results-screen')).toBeVisible();
    await expect(page.getByTestId('result-percentage')).toHaveText('100%');
    await expect(page.getByTestId('result-status')).toHaveText('Зачтено');
    const measured = plain(await page.getByTestId(`review-measurement-${numericTask.task_id}`).textContent());
    expect(measured).toContain(`Эталон${formatMs(numericTask.answer!.value)}`);
    // Answer reveal loads record-level annotations on both 2-lead cells.
    await expect
      .poll(async () => {
        const st = await getEcgState(page, 'case-ecg');
        return st.showAnnotations && st.annotationsAvailable && (st.summary?.annotationMarkersDrawn ?? 0) > 0;
      })
      .toBe(true);
    const state = await getEcgState(page, 'case-ecg');
    expect(state.layout.cells).toHaveLength(2);
    expect(state.layout.selectedLead).toBe('all');
    const labels = page.getByTestId('case-dataset-labels');
    await expect(labels).toContainText('EXT-19');
    await expect(labels).toContainText('MIT-BIH');
    await expect(labels).toContainText(caseDoc.normalized_diagnoses[0].source_label);
    expect(errors).toEqual([]);
  });

  test('source-derived provenance, raw labels, limitations and citations are inspectable on a real case', async ({
    page,
  }) => {
    const caseDoc = loadCase('case-ludb-1');
    await openCase(page, 'case-ludb-1');
    const provenance = page.getByTestId('case-provenance');
    await expect(provenance).toHaveCount(0);
    await page.getByRole('button', { name: 'Происхождение записи' }).click();
    await expect(provenance).toContainText(`Набор данных: LUDB (ludb), версия ${caseDoc.dataset_version}`);
    await expect(provenance).toContainText('DOI: 10.13026/eegm-h675');
    await expect(provenance).toContainText('Лицензия: ODC-By-1.0');
    await expect(provenance).toContainText('Контрольная сумма сигнала (SHA-256):');
    await expect(provenance.locator('a')).toHaveAttribute('href', /physionet\.org/);
    await page.getByTestId('submit-case').click();
    await expect(page.getByTestId('case-explanation')).toBeVisible();
    const rawDetails = page.getByTestId('case-dataset-labels');
    await rawDetails.locator('summary').click();
    await expect(rawDetails.locator('pre')).toContainText('"axis"');
    const limits = page.getByTestId('case-limitations');
    await limits.locator('summary').click();
    await expect(limits.locator('li').first()).toBeVisible();
    await expect(page.getByTestId('case-clinical-context')).toContainText(caseDoc.clinical_context.note);
    const citations = page.getByTestId('claim-citations');
    await citations.locator('summary').first().click();
    await expect(citations).toContainText('не проверено врачом');
    expect(caseDoc.provenance).toHaveProperty('prepared_signal_sha256');
  });

  test('review link and compare link work after finishing a case', async ({ page }) => {
    await openCase(page, 'case-ptbxl-3');
    await chooseQuickMode(page);
    const diagnosis = loadCase('case-ptbxl-3').tasks[0];
    for (const group of diagnosis.groups!) {
      for (const id of group.correct_ids) {
        await page.getByTestId(`option-${diagnosis.task_id}-${group.id}-${id}`).check();
      }
    }
    await page.getByTestId('submit-case').click();
    await expect(page.getByTestId('results-screen')).toBeVisible();
    await expect(page.getByTestId('result-percentage')).toHaveText('100%');
    await page.getByRole('link', { name: 'Сравнить ЭКГ' }).click();
    await expect(page.getByTestId('page-compare')).toBeVisible();
    await waitForEcg(page, 'compare-ecg-a');
    await waitForEcg(page, 'compare-ecg-b');
    // Navigate to resulting history via hash and confirm persisted session.
    await gotoHash(page, '/progress/history');
    await expect(page.getByTestId('page-history')).toContainText('ЭКГ № 060');
  });
});
