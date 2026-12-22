import { expect, test, type Page } from '@playwright/test';
import { canvasDataUrl, clickCanvasLogical, getEcgState, openCase, openSheet, waitForEcg } from '../helpers';

async function gotoHash(page: Page, hash: string): Promise<void> {
  await page.goto(`./#/${hash.replace(/^#?\/?/, '')}`);
}

test.describe('Local review regression coverage', () => {
  test('lesson: navigating to next module resets quiz state', async ({ page }) => {
    await gotoHash(page, '/learn/L1-M1');
    await expect(
      page.getByRole('heading', { level: 1, name: /Электрофизиология и принципы регистрации/i }),
    ).toBeVisible();
    await page.getByTestId('quiz-submit').click();
    await expect(page.getByTestId('quiz-result')).toBeVisible();
    await page.getByTestId('lesson-next').click();
    await expect(page.getByRole('heading', { level: 1, name: /Зубцы, интервалы, ЧСС/i })).toBeVisible();
    await expect(page.getByTestId('quiz-result')).toHaveCount(0);
    const firstInput = page.getByTestId('quiz-L1-M2-Q1').locator('input').first();
    await expect(firstInput).toBeEnabled();
    await page.getByTestId('quiz-submit').click();
    await expect(page.getByTestId('quiz-result')).toBeVisible();
    await expect(page.getByTestId('quiz-result')).toContainText('для зачёта нужно не меньше 70%');
  });

  test('compare: new selection clears stale case, shows error and retries after failed cache evicted', async ({
    page,
  }) => {
    await gotoHash(page, '/compare');
    await expect(page.getByTestId('page-compare')).toBeVisible();
    await page.getByTestId('compare-select-a').selectOption('case-ludb-1');
    await expect(page.getByTestId('compare-ecg-a-wrapper')).toHaveAttribute('data-ecg-id', 'ludb-1');
    await page.route('**/data/cases/case-ptbxl-3.json', async (route) => {
      await route.fulfill({ status: 500, contentType: 'text/plain', body: 'simulated failure' });
    });
    await page.getByTestId('compare-select-a').selectOption('case-ptbxl-3');
    await expect(page.getByTestId('compare-panel-a').getByRole('alert')).toBeVisible();
    await expect(page.getByTestId('compare-panel-a').getByTestId('compare-ecg-a-wrapper')).toHaveCount(0);
    await page.unroute('**/data/cases/case-ptbxl-3.json');
    await page.getByTestId('compare-panel-a').getByRole('button', { name: 'Повторить' }).click();
    await waitForEcg(page, 'compare-ecg-a');
    await expect(page.getByTestId('compare-ecg-a-wrapper')).toHaveAttribute('data-ecg-id', 'ptbxl-3');
    // The address describes the open pair.
    expect(page.url()).toContain('a=case-ptbxl-3');
  });

  test('mode: case JSON failure shows retry instead of infinite loading', async ({ page }) => {
    await page.route('**/data/cases/case-*.json', async (route) => {
      await route.fulfill({ status: 500, contentType: 'text/plain', body: 'simulated case failure' });
    });
    await gotoHash(page, '/practice/shift');
    await expect(page.getByTestId('session-shift')).toBeVisible();
    await expect(page.getByRole('alert')).toContainText(/Не удалось загрузить|Некорректный JSON/);
    await expect(page.getByTestId('state-loading')).toHaveCount(0);
    await page.unroute('**/data/cases/case-*.json');
    await page.getByRole('button', { name: 'Повторить' }).click();
    await waitForEcg(page, 'session-shift-0-ecg');
  });

  test('annotations: failed annotation fetch shows retry and recovers without reload', async ({ page }) => {
    await page.route('**/data/ecg/annotations/ludb-1.json', async (route) => {
      await route.fulfill({ status: 500, contentType: 'text/plain', body: 'simulated annotation failure' });
    });
    await openCase(page, 'case-ludb-1');
    await page.getByTestId('annotations-toggle').click();
    await expect(page.getByTestId('annotations-error')).toBeVisible();
    await page.unroute('**/data/ecg/annotations/ludb-1.json');
    await page.getByTestId('annotations-retry').click();
    await expect
      .poll(async () => {
        const st = await getEcgState(page, 'case-ecg');
        return st.annotationsAvailable && (st.summary?.annotationMarkersDrawn ?? 0) > 0;
      })
      .toBe(true);
    await expect(page.getByTestId('annotations-error')).toHaveCount(0);
  });

  test('vfdb duplicate leads render as two numbered unnamed leads and channel 2 is independently selectable', async ({
    page,
  }) => {
    await openCase(page, 'case-vfdb-426');
    let state = await getEcgState(page, 'case-ecg');
    expect(state.layout.cells.map((c) => c.leadIndex)).toEqual([0, 1]);
    expect(state.layout.cells.map((c) => c.displayLabel)).toEqual([
      'Отведение не указано 1',
      'Отведение не указано 2',
    ]);
    const select = page.getByTestId('lead-select');
    await expect(select.locator('option')).toContainText([
      'Все отведения',
      'Отведение не указано 1',
      'Отведение не указано 2',
    ]);
    const before = await canvasDataUrl(page, 'case-ecg');
    await select.selectOption('channel:1');
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).selectedLead).toBe('channel:1');
    state = await getEcgState(page, 'case-ecg');
    expect(state.layout.mode).toBe('single-lead');
    expect(state.layout.cells[0].leadIndex).toBe(1);
    expect(state.layout.cells[0].displayLabel).toBe('Отведение не указано 2');
    const after = await canvasDataUrl(page, 'case-ecg');
    expect(after).not.toBe(before);
  });

  test('calibration wizard at 390px keeps the 400px ruler intact and applies actual width', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoHash(page, '/settings/calibration');
    await expect(page.getByTestId('screen-calibration-wizard')).toBeVisible();
    const box = await page.getByTestId('calibration-ruler').boundingBox();
    expect(box?.width).toBeGreaterThan(399);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(
      true,
    );
    await page.getByTestId('calibration-measured-mm').fill('80');
    await page.getByTestId('apply-calibration').click();
    await expect(page.getByTestId('calibration-message')).toContainText('5,00 пикселя на 1 мм');
    await expect(page.getByTestId('calibration-status')).toContainText('5,00 пикселя на 1 мм');
    const calibrated = await page.getByTestId('calibration-ruler-calibrated').boundingBox();
    expect(calibrated?.width).toBeGreaterThan(499);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(
      true,
    );
  });

  test('caliper on 12-lead rhythm strip stays in rhythm cell; retry hides revealed annotations', async ({
    page,
  }) => {
    await openSheet(page, 'case-ludb-1');
    await page.getByTestId('lead-select').selectOption('all');
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).layout.mode).toBe('12-lead');
    const state = await getEcgState(page, 'case-ecg');
    const rhythm = state.layout.cells.find((c) => c.kind === 'rhythm')!;
    await page.getByTestId('tool-ruler').click();
    const c1 = { x: rhythm.x + 1000 * state.layout.pxPerMs, y: rhythm.baselineY - 20 };
    const c2 = { x: rhythm.x + 1600 * state.layout.pxPerMs, y: rhythm.baselineY - 40 };
    await clickCanvasLogical(page, 'case-ecg', state.layout, c1.x, c1.y);
    await clickCanvasLogical(page, 'case-ecg', state.layout, c2.x, c2.y);
    await expect(page.getByTestId('measurement-result')).toContainText('Δt = 600 мс');
    const afterClicks = await getEcgState(page, 'case-ecg');
    expect(afterClicks.caliper?.points).toHaveLength(2);
    for (const pt of afterClicks.caliper?.points ?? []) {
      expect((pt as { cellId?: string }).cellId).toBe(rhythm.id);
    }
    await page.getByTestId('submit-case').click();
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).showAnnotations).toBe(true);
    await page.getByTestId('case-retry').click();
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).showAnnotations).toBe(false);
  });
});
