// Viewer features of plan phase 4: size of the sheet, recommended lead, mouse handles, keyboard help,
// full screen and the dark theme of the canvas.
import { expect, test, type Page } from '@playwright/test';
import {
  attachErrorCollector,
  clickCanvasLogical,
  getEcgState,
  openCase,
  openSheet,
  PAPER_RGB,
  plain,
  TRACE_RGB,
  showFullSheet,
  type EcgState,
} from '../helpers';

const PHONE = { width: 390, height: 844 };

/** Number of canvas pixels close to a colour. */
async function pixelsOf(page: Page, rgb: readonly [number, number, number]): Promise<number> {
  return page.getByTestId('case-ecg').evaluate((el, target) => {
    const canvas = el as HTMLCanvasElement;
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4)
      if (Math.hypot(data[i] - target[0], data[i + 1] - target[1], data[i + 2] - target[2]) < 12) count += 1;
    return count;
  }, rgb);
}

/** RR of 800 ms on the rhythm strip, placed with the mouse. */
async function measureRr(page: Page): Promise<EcgState> {
  const { layout } = await getEcgState(page);
  const strip = layout.cells.find((c) => c.kind === 'rhythm')!;
  await page.getByTestId('tool-rr').click();
  await clickCanvasLogical(page, 'case-ecg', layout, strip.x + 100, strip.baselineY);
  await clickCanvasLogical(page, 'case-ecg', layout, strip.x + 180, strip.baselineY);
  await expect(page.getByTestId('measurement-result')).toContainText('RR');
  return getEcgState(page);
}

test.describe('ECG viewer', () => {
  test('the sheet is fitted when its place is narrower; without «По ширине» it has its full size', async ({
    page,
  }) => {
    await openCase(page, 'case-ptbxl-3');
    const legend = page.getByTestId('ecg-scale-legend');
    await expect(legend).toContainText('условные');
    await expect(page.getByTestId('ecg-fit-mode')).toHaveAttribute('aria-pressed', 'true');
    expect((await showFullSheet(page)).layout.viewDurationMs).toBeCloseTo(10_000, 3);
    const frame = page.getByTestId('ecg-scroll');
    const overflow = () => frame.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(await overflow()).toBeGreaterThan(0);

    const fit = page.getByTestId('ecg-fit-mode');
    await fit.click();
    await expect(fit).toHaveAttribute('aria-pressed', 'true');
    const width = () => frame.evaluate((el) => el.clientWidth);
    await expect.poll(async () => (await getEcgState(page)).layout.width).toBe(await width());
    expect(await overflow()).toBe(0);
    expect((await getEcgState(page)).layout.viewDurationMs).toBeCloseTo(10_000, 3);

    const before = await width();
    await page.setViewportSize({ width: 1600, height: 900 });
    await expect.poll(width).toBeGreaterThan(before);
    await expect.poll(async () => (await getEcgState(page)).layout.width).toBe(await width());
    expect(await overflow()).toBe(0);
  });

  test('the drawing never lags behind its frame: no stretched ECG while the size changes', async ({
    page,
  }) => {
    await openCase(page, 'case-ptbxl-3');
    await page.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('canvas[data-ecg-canvas]');
      const lags: string[] = [];
      (window as unknown as { __lags: string[] }).__lags = lags;
      if (!canvas) throw new Error('no ECG canvas');
      new MutationObserver(() => {
        const drawn = canvas.width / window.devicePixelRatio;
        const shown = parseFloat(canvas.style.width);
        if (Math.abs(drawn - shown) > 1) lags.push(`drawn ${drawn}, shown ${shown}`);
      }).observe(canvas, { attributeFilter: ['style'] });
    });
    const layoutWidth = async () => (await getEcgState(page)).layout.width;
    let before = await layoutWidth();
    for (const width of [1600, 900, 390]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(layoutWidth).not.toBe(before);
      before = await layoutWidth();
    }
    expect(await page.evaluate(() => (window as unknown as { __lags: string[] }).__lags)).toEqual([]);
  });

  test('phone opens all 12 leads in the width of the screen, sharp on a dense display', async ({
    browser,
  }) => {
    const context = await browser.newContext({ viewport: PHONE, deviceScaleFactor: 3 });
    const page = await context.newPage();
    await openCase(page, 'case-ptbxl-3');
    const state = await getEcgState(page);
    expect(state.layout.mode).toBe('12-lead');
    expect(state.layout.width).toBeLessThan(PHONE.width);
    expect(state.canvasWidth).toBe(state.layout.width * 3);
    await expect(page.getByTestId('ecg-fit-mode')).toHaveAttribute('aria-pressed', 'true');
    expect(state.summary?.calibrationPulseDrawn).toBe(true);
    await context.close();
  });

  test('a numeric task keeps 12 leads and frames the recommended one; «Одно отведение» opens it', async ({
    page,
  }) => {
    await openCase(page, 'case-ludb-7');
    expect((await getEcgState(page)).layout.mode).toBe('12-lead');
    await expect(page.getByTestId('ecg-recommended-lead')).toContainText('отведение II');
    await page.getByTestId('ecg-layout-select').selectOption('single');
    await expect.poll(async () => (await getEcgState(page)).selectedLead).toBe('ii');
    await expect(page.getByTestId('lead-select')).toHaveValue('ii');
    await page.getByTestId('ecg-layout-select').selectOption('all');
    await expect.poll(async () => (await getEcgState(page)).layout.mode).toBe('12-lead');
  });

  test('a handle of a finished measurement is dragged with the mouse', async ({ page }) => {
    await openSheet(page, 'case-ptbxl-3');
    const state = await measureRr(page);
    expect(state.caliper?.result?.deltaMs).toBeCloseTo(800, 0);
    const handle = page.getByTestId('ecg-caliper-handle-1');
    const box = (await handle.boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 20, y, { steps: 5 });
    await page.mouse.up();
    const moved = await getEcgState(page);
    expect(moved.caliper?.points).toHaveLength(2);
    expect(Math.abs(moved.caliper!.result!.deltaMs! - 1_000)).toBeLessThanOrEqual(10);
    await expect(page.getByTestId('ecg-loupe')).toHaveCount(0);
    // The measurement belongs to the record: another speed moves the handle, not the result.
    await page.getByTestId('speed-50').click();
    expect((await getEcgState(page)).caliper?.result?.deltaMs).toBe(moved.caliper?.result?.deltaMs);
  });

  test('keyboard: leads with arrows, amplitude on the trace, help with «?»', async ({ page }) => {
    await openCase(page, 'case-ptbxl-3');
    const canvas = page.getByTestId('case-ecg');
    const announcer = page.getByTestId('ecg-announcer');
    await page.getByTestId('tool-amplitude').click();
    await canvas.focus();
    await page.keyboard.press('ArrowRight');
    await expect(announcer).toHaveText(/^Отведение II, 1,04\sс$/);
    await page.keyboard.press('ArrowUp');
    await expect(announcer).toContainText('Отведение V6');
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Space');
    const { caliper } = await getEcgState(page);
    expect(caliper?.result?.deltaMv).toBeGreaterThan(0);
    await expect(announcer).toHaveText(caliper!.result!.text);
    await expect(canvas).toHaveAttribute('role', 'application');
    const described = await canvas.getAttribute('aria-describedby');
    await expect(page.locator(`[id="${described}"]`)).toContainText('Инструмент: Амплитуда');

    await page.keyboard.press('?');
    await expect(page.getByTestId('ecg-keyboard-help')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('ecg-keyboard-help')).toHaveCount(0);
    await expect(page.getByTestId('measurement-result')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('measurement-result')).toHaveCount(0);
  });

  test('keyboard: the window follows the cursor; the pan tool moves it by 1 and 5 s', async ({ page }) => {
    await openCase(page, 'case-mitbih-200');
    const canvas = page.getByTestId('case-ecg');
    await canvas.focus();
    const start = (await getEcgState(page)).layout.viewStartMs;
    await page.keyboard.press('ArrowRight');
    expect((await getEcgState(page)).layout.viewStartMs).toBeCloseTo(start + 1_000, 3);
    await page.keyboard.press('Shift+ArrowRight');
    expect((await getEcgState(page)).layout.viewStartMs).toBeCloseTo(start + 6_000, 3);
    await page.getByTestId('tool-ruler').click();
    await canvas.focus();
    for (let i = 0; i < 50; i += 1) await page.keyboard.press('Shift+ArrowRight');
    // 10 % of the window + 50 steps of 200 ms: one second past the right edge.
    expect((await getEcgState(page)).layout.viewStartMs).toBeCloseTo(start + 7_000, 3);
  });

  test('full screen opens and closes', async ({ page }) => {
    await openCase(page, 'case-ptbxl-3');
    const button = page.getByTestId('ecg-fullscreen');
    await button.click();
    await expect(button).toHaveText('Свернуть');
    expect(await page.evaluate(() => document.fullscreenElement?.getAttribute('data-testid'))).toBe(
      'case-ecg-wrapper',
    );
    await button.click();
    await expect(button).toHaveText('На весь экран');
  });

  test('the calibrated sheet has physical millimetres until it is fitted or zoomed', async ({ page }) => {
    await page.goto('./#/settings/calibration');
    await page.getByTestId('calibration-measured-mm').fill('80');
    await page.getByTestId('apply-calibration').click();
    await openCase(page, 'case-ptbxl-3');
    const legend = page.getByTestId('ecg-scale-legend');
    const { width, pxPerMs } = (await getEcgState(page)).layout;
    expect(pxPerMs).toBeCloseTo(0.1, 6);
    expect(plain(await legend.textContent())).toContain('1 мм = 40 мс и 0,10 мВ');
    await expect(legend).toContainText('откалиброван');
    expect((await page.getByTestId('case-ecg').boundingBox())!.width).toBeCloseTo(width * 1.25, 0);
    await page.getByTestId('zoom-in').click();
    await expect(legend).toContainText('условные');
    await page.getByTestId('zoom-out').click();
    await expect(legend).toContainText('откалиброван');
    await page.getByTestId('ecg-fit-mode').click();
    await expect(legend).toContainText('условные');
  });

  test('the canvas follows a change of the theme without a reload', async ({ page }) => {
    const errors = attachErrorCollector(page);
    await page.emulateMedia({ colorScheme: 'light' });
    await openSheet(page, 'case-ludb-1');
    await measureRr(page);
    expect(await pixelsOf(page, PAPER_RGB.light)).toBeGreaterThan(50_000);
    await page.getByTestId('theme-toggle').click();
    await expect.poll(async () => (await getEcgState(page)).themeName).toBe('dark');
    expect(await pixelsOf(page, PAPER_RGB.light)).toBe(0);
    expect(await pixelsOf(page, PAPER_RGB.dark)).toBeGreaterThan(50_000);
    expect(await pixelsOf(page, TRACE_RGB.dark)).toBeGreaterThan(1_000);
    // --ecg-caliper and --ecg-highlight of the dark theme.
    expect(await pixelsOf(page, [135, 208, 245])).toBeGreaterThan(40);
    expect(await pixelsOf(page, [251, 191, 36])).toBeGreaterThan(400);
    expect(errors).toEqual([]);
  });
});
