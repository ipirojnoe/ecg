// [CHK-E2E-07] ECG viewer: keyboard-only calipers, 12-lead default for diagnostic cases, fit-to-width
// keeps physical measurements invariant.
import { expect, test } from '@playwright/test';
import { VIEWPORTS, ecgApi, loadCase, openRoute } from './helpers';

interface MeasurementLike {
  deltaMs?: number;
}
interface StateLike {
  layout: { mode: string; cells: { lead: string }[] };
  speedMmPerSec: number;
}

test('[CHK-E2E-07] keyboard caliper: 25 x ArrowRight at 25 mm/s measures 1000 ms', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.desktop);
  await openRoute(page, '#/case/case-ptbxl-3?mode=free', 'page-case');
  await page.getByTestId('speed-25').click();
  await page.getByTestId('tool-rr').click();
  const canvas = page.getByTestId('case-ecg');
  await canvas.focus();
  await page.keyboard.press('Enter');
  for (let i = 0; i < 25; i += 1) await page.keyboard.press('ArrowRight');
  await page.keyboard.press('Enter');
  const m = await ecgApi<MeasurementLike>(page, 'case-ecg', 'getMeasurement');
  expect(m?.deltaMs).toBeCloseTo(1000, 0);
  await expect(page.getByTestId('measurement-result')).toBeVisible();
  await page.keyboard.press('Escape');
  expect(await ecgApi<MeasurementLike | null>(page, 'case-ecg', 'getMeasurement')).toBeNull();
});

test('[CHK-E2E-07] Shift+Arrow moves the keyboard cursor by one big cell (5 mm)', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.desktop);
  await openRoute(page, '#/case/case-ptbxl-3?mode=free', 'page-case');
  await page.getByTestId('speed-25').click();
  await page.getByTestId('tool-ruler').click();
  await page.getByTestId('case-ecg').focus();
  await page.keyboard.press('Enter');
  for (let i = 0; i < 4; i += 1) await page.keyboard.press('Shift+ArrowRight');
  await page.keyboard.press('Enter');
  const m = await ecgApi<MeasurementLike>(page, 'case-ecg', 'getMeasurement');
  expect(m?.deltaMs).toBeCloseTo(800, 0);
});

test('[CHK-E2E-07] diagnostic 12-lead cases open in the 12-lead layout even when a numeric task exists', async ({
  page,
}) => {
  const doc = loadCase('case-ludb-7');
  expect(doc.ecg_summary.n_leads).toBe(12);
  await page.setViewportSize(VIEWPORTS.desktop);
  await openRoute(page, '#/case/case-ludb-7?mode=free', 'page-case');
  await expect
    .poll(async () => (await ecgApi<StateLike>(page, 'case-ecg', 'getState'))?.layout?.mode)
    .toBe('12-lead');
});

test('[CHK-E2E-07] fit-to-width does not change physical measurements', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.tablet);
  await openRoute(page, '#/case/case-ptbxl-3?mode=free', 'page-case');
  await page.getByTestId('speed-25').click();
  const measure = async () => {
    await page.getByTestId('tool-rr').click();
    await page.getByTestId('case-ecg').focus();
    await page.keyboard.press('Enter');
    for (let i = 0; i < 10; i += 1) await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Enter');
    return (await ecgApi<MeasurementLike>(page, 'case-ecg', 'getMeasurement'))?.deltaMs;
  };
  const before = await measure();
  await page.getByTestId('ecg-fit-mode').click();
  const after = await measure();
  expect(before).toBeCloseTo(400, 0);
  expect(after).toBeCloseTo(400, 0);
});
