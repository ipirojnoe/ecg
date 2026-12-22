import { expect, test } from '@playwright/test';
import { getEcgState, openCase, waitForEcg } from '../helpers';

test.describe('Performance and lazy loading', () => {
  test('[perf] initial page and non-viewer screens never fetch signal binaries; viewer mount loads only its own signal', async ({
    page,
  }) => {
    const binRequests: string[] = [];
    const knowledgeRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().endsWith('.bin')) binRequests.push(req.url());
      if (/\/data\/medical\/[^/]+\.json$/.test(req.url())) knowledgeRequests.push(req.url());
    });
    await page.goto('./');
    await expect(page.getByTestId('page-home')).toBeVisible();
    await expect(page.locator('[data-testid^="recommended-case-"]').first()).toBeVisible();
    await page.waitForTimeout(250);
    expect(binRequests).toEqual([]);
    expect(knowledgeRequests).toEqual([]);
    await page
      .getByRole('navigation', { name: 'Основная навигация' })
      .getByRole('link', { name: 'Справочник', exact: true })
      .click();
    await expect(page.getByTestId('page-reference')).toBeVisible();
    await expect(page.getByTestId('reference-item-DX-020')).toBeVisible();
    await expect.poll(() => knowledgeRequests.length).toBeGreaterThan(0);
    expect(binRequests).toEqual([]);
    // Mount one case viewer via hash navigation (same document, no reload).
    await page.evaluate(() => {
      window.location.hash = '#/case/case-ptbxl-3?mode=free';
    });
    await waitForEcg(page, 'case-ecg');
    expect(binRequests.length).toBeGreaterThan(0);
    expect(binRequests.every((u) => u.endsWith('/data/ecg/signals/ptbxl-3.bin'))).toBe(true);
    const countAfterMount = binRequests.length;
    // Unmount viewer by navigating away; no more signal fetches occur.
    await page
      .getByRole('navigation', { name: 'Основная навигация' })
      .getByRole('link', { name: 'Главная', exact: true })
      .click();
    await expect(page.getByTestId('page-home')).toBeVisible();
    await page.waitForTimeout(250);
    expect(binRequests.length).toBe(countAfterMount);
  });

  test('[perf] long 30-minute ECG loads fast, zooms/pans responsively and bounds heap growth', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const t0 = Date.now();
    await openCase(page, 'case-mitbih-200');
    const loadMs = Date.now() - t0;
    expect(loadMs).toBeLessThan(8000);
    const state = await getEcgState(page, 'case-ecg');
    expect(state.layout.cells.length).toBeGreaterThanOrEqual(1);
    expect(state.layout.viewDurationMs).toBeLessThan(1_805_000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Performance.enable');
    // Collect garbage first: otherwise the difference depends on when the browser last did it.
    const heap = async (): Promise<number> => {
      await cdp.send('HeapProfiler.collectGarbage');
      const { metrics } = await cdp.send('Performance.getMetrics');
      const metric = metrics.find((m: { name: string; value: number }) => m.name === 'JSHeapUsedSize');
      return metric ? Number(metric.value) : 0;
    };
    // Warm up one frame, then measure interaction latency over repeated zoom/pan cycles.
    const heapStart = await heap();
    expect(heapStart, 'CDP JSHeapUsedSize must be available').toBeGreaterThan(0);
    const interactionTimes: number[] = [];
    for (let i = 0; i < 5; i++) {
      const t = Date.now();
      await page.getByTestId('zoom-in').click();
      await expect.poll(async () => (await getEcgState(page, 'case-ecg')).zoom).toBeGreaterThan(1);
      await page.getByTestId('pan-right').click();
      await page.waitForFunction(() => {
        const w = window as unknown as {
          __ECG_TEST_APIS__?: Record<string, { getState: () => { zoom: number } }>;
        };
        return (w.__ECG_TEST_APIS__?.['case-ecg']?.getState().zoom ?? 0) > 1;
      });
      await page.getByTestId('pan-left').click();
      await page.getByTestId('zoom-out').click();
      await expect.poll(async () => (await getEcgState(page, 'case-ecg')).zoom).toBeCloseTo(1, 4);
      interactionTimes.push(Date.now() - t);
    }
    for (const ms of interactionTimes) expect(ms).toBeLessThan(3000);
    const heapEnd = await heap();
    expect(heapEnd, 'CDP JSHeapUsedSize must be available after interactions').toBeGreaterThan(0);
    const heapDelta = heapEnd - heapStart;
    test.info().annotations.push({ type: 'heap_delta_bytes', description: String(heapDelta) });
    test.info().annotations.push({
      type: 'heap_measurement_method',
      description: 'CDP Performance.getMetrics JSHeapUsedSize after HeapProfiler.collectGarbage',
    });
    expect(heapDelta).toBeLessThan(80 * 1024 * 1024);
    expect(errors).toEqual([]);
  });
});
