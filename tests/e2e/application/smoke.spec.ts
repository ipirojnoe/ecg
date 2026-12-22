// Plan task T8.6: the shortest way through a case. Chrome runs it with the main suite,
// Firefox and WebKit with playwright.browsers.config.ts.
import { expect, test } from '@playwright/test';
import { answerAllTasksCorrect, attachErrorCollector, getEcgState, loadCase, openCase } from '../helpers';

const CASE_ID = 'case-ptbxl-3';
const STEPS = 20;

test('[smoke] a case is opened, measured with the keyboard, answered and reviewed', async ({ page }) => {
  const errors = attachErrorCollector(page);
  await openCase(page, CASE_ID);
  // Twelve leads; the rhythm strip repeats one of them.
  expect(new Set((await getEcgState(page)).summary?.leadsDrawn).size).toBe(12);

  await page.getByTestId('tool-rr').click();
  await page.getByTestId('case-ecg').focus();
  await page.keyboard.press('Enter');
  for (let i = 0; i < STEPS; i += 1) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  // One step is one millimetre of paper: 40 ms at 25 mm/s.
  await expect(page.getByTestId('measurement-result')).toContainText(/RR.*800\sмс/);
  expect((await getEcgState(page)).caliper?.result?.deltaMs).toBeCloseTo(STEPS * 40, 0);

  await answerAllTasksCorrect(page, loadCase(CASE_ID));
  await page.getByTestId('submit-case').click();
  await expect(page.getByTestId('results-screen')).toBeVisible();
  await expect(page.getByTestId('result-percentage')).toHaveText(/^\d+(,\d)?%$/);
  expect(errors).toEqual([]);
});
