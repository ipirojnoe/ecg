// [CHK-E2E-08] Touch on a phone: loupe, caliper points, handles, pinch zoom.
import { expect, test, type CDPSession, type Page } from '@playwright/test';
import { getEcgState, openCase } from '../helpers';

test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 3 });

interface Finger {
  x: number;
  y: number;
}

const session = (page: Page) => page.context().newCDPSession(page);
const send = (cdp: CDPSession, type: 'touchStart' | 'touchMove' | 'touchEnd', fingers: Finger[]) =>
  cdp.send('Input.dispatchTouchEvent', { type, touchPoints: fingers.map((f, id) => ({ ...f, id })) });

/** Whole CSS pixels of the screen over two moments of the rhythm strip: a mouse reaches them exactly too. */
async function stripPoints(page: Page): Promise<[Finger, Finger]> {
  const canvas = page.getByTestId('case-ecg');
  await canvas.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  const box = (await canvas.boundingBox())!;
  const strip = (await getEcgState(page)).layout.cells.find((c) => c.kind === 'rhythm')!;
  const y = Math.round(box.y + strip.baselineY);
  const at = (share: number) => ({ x: Math.round(box.x + strip.x + share * strip.width), y });
  return [at(0.3), at(0.6)];
}

const deltaMs = async (page: Page) => (await getEcgState(page)).caliper?.result?.deltaMs ?? NaN;

test.describe('[CHK-E2E-08] touch on a phone', () => {
  test('two touches measure the same RR as the mouse at the same points; the loupe is shown meanwhile', async ({
    page,
  }) => {
    await openCase(page, 'case-ptbxl-3');
    await page.getByTestId('tool-rr').tap();
    const [a, b] = await stripPoints(page);
    const cdp = await session(page);
    const loupe = page.getByTestId('ecg-loupe');

    await send(cdp, 'touchStart', [a]);
    await expect(loupe).toBeVisible();
    const lens = (await loupe.boundingBox())!;
    expect(lens.y + lens.height).toBeLessThan(a.y);
    expect((await getEcgState(page)).caliper).toBeNull();
    await send(cdp, 'touchEnd', []);
    await expect(loupe).toHaveCount(0);
    await expect.poll(async () => (await getEcgState(page)).caliper?.points.length).toBe(1);

    // The point is placed where the finger leaves the screen, not where it landed.
    await send(cdp, 'touchStart', [{ x: b.x - 30, y: b.y }]);
    await send(cdp, 'touchMove', [b]);
    await expect(loupe).toBeVisible();
    await send(cdp, 'touchEnd', []);
    await expect(page.getByTestId('measurement-result')).toBeVisible();
    const touched = await deltaMs(page);

    await page.getByTestId('tool-pan').tap();
    await page.getByTestId('tool-rr').tap();
    const [c, d] = await stripPoints(page);
    expect(d.x - c.x).toBe(b.x - a.x);
    await page.mouse.click(c.x, c.y);
    await page.mouse.click(d.x, d.y);
    await expect(page.getByTestId('measurement-result')).toBeVisible();
    expect(Math.abs(touched - (await deltaMs(page)))).toBeLessThanOrEqual(1);
  });

  test('a handle is dragged with the loupe and changes the result', async ({ page }) => {
    await openCase(page, 'case-ptbxl-3');
    await page.getByTestId('tool-rr').tap();
    const [a, b] = await stripPoints(page);
    await page.touchscreen.tap(a.x, a.y);
    await page.touchscreen.tap(b.x, b.y);
    await expect(page.getByTestId('ecg-caliper-handle-1')).toBeVisible();
    const before = await getEcgState(page);
    const cdp = await session(page);
    await send(cdp, 'touchStart', [b]);
    await send(cdp, 'touchMove', [{ x: b.x - 20, y: b.y }]);
    await expect(page.getByTestId('ecg-loupe')).toBeVisible();
    await send(cdp, 'touchEnd', []);
    const after = await getEcgState(page);
    expect(after.caliper?.points).toHaveLength(2);
    const expected = before.caliper!.result!.deltaMs! - 20 / before.layout.pxPerMs;
    expect(Math.abs(after.caliper!.result!.deltaMs! - expected)).toBeLessThanOrEqual(1);
  });

  test('a pinch zooms around the point between the fingers and places no caliper point', async ({ page }) => {
    await openCase(page, 'case-mitbih-200');
    await page.getByTestId('tool-rr').tap();
    const canvas = page.getByTestId('case-ecg');
    await canvas.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const box = (await canvas.boundingBox())!;
    const before = await getEcgState(page);
    const center = { x: Math.round(box.x + box.width * 0.6), y: Math.round(box.y + box.height / 2) };
    const spread = (gap: number) => [
      { x: center.x - gap, y: center.y },
      { x: center.x + gap, y: center.y },
    ];
    const timeAt = (s: typeof before) =>
      s.layout.viewStartMs + (center.x - box.x - s.layout.plotX) / s.layout.pxPerMs;

    const cdp = await session(page);
    await send(cdp, 'touchStart', spread(30));
    await expect(page.getByTestId('ecg-loupe')).toHaveCount(0);
    await send(cdp, 'touchMove', spread(45));
    await send(cdp, 'touchMove', spread(60));
    await send(cdp, 'touchEnd', []);
    await expect.poll(async () => (await getEcgState(page)).zoom).toBeCloseTo(2, 1);
    const after = await getEcgState(page);
    expect(Math.abs(timeAt(after) - timeAt(before))).toBeLessThan(5);
    expect(after.caliper).toBeNull();
  });

  test('dragging in the pan tool moves the window; the page does not scroll', async ({ page }) => {
    await openCase(page, 'case-mitbih-200');
    const canvas = page.getByTestId('case-ecg');
    await canvas.evaluate((el) => el.scrollIntoView({ block: 'center' }));
    const box = (await canvas.boundingBox())!;
    const before = await getEcgState(page);
    const scrollY = await page.evaluate(() => window.scrollY);
    const at = { x: Math.round(box.x + box.width * 0.7), y: Math.round(box.y + box.height / 2) };
    const cdp = await session(page);
    await send(cdp, 'touchStart', [at]);
    await send(cdp, 'touchMove', [{ x: at.x - 60, y: at.y - 40 }]);
    await send(cdp, 'touchMove', [{ x: at.x - 100, y: at.y - 80 }]);
    await send(cdp, 'touchEnd', []);
    const after = await getEcgState(page);
    expect(after.layout.viewStartMs - before.layout.viewStartMs).toBeCloseTo(100 / before.layout.pxPerMs, 0);
    expect(await page.evaluate(() => window.scrollY)).toBe(scrollY);
  });
});
