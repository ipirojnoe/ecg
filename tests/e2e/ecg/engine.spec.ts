import { expect, test, type Page } from '@playwright/test';
import {
  attachErrorCollector,
  canvasDataUrl,
  clickCanvasLogical,
  getEcgState,
  openSheet,
  PAPER_RGB,
  selectLead,
  TRACE_RGB,
  waitForEcg,
} from '../helpers';

async function gotoHash(page: Page, hash: string): Promise<void> {
  await page.goto(`./#/${hash.replace(/^#?\/?/, '')}`);
}

async function signalPixelCount(
  page: Page,
  testId: string,
): Promise<{ signal: number; nonBackground: number; total: number }> {
  const theme = (await getEcgState(page, testId)).themeName;
  return page.evaluate(
    ({ id, target, bg }) => {
      const canvas = document.querySelector(`canvas[data-testid="${id}"]`) as HTMLCanvasElement | null;
      if (!canvas) return { signal: 0, nonBackground: 0, total: 0 };
      const ctx = canvas.getContext('2d')!;
      const img = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let signal = 0;
      let nonBackground = 0;
      const total = canvas.width * canvas.height;
      for (let i = 0; i < img.length; i += 4) {
        const dr = img[i] - target[0];
        const dg = img[i + 1] - target[1];
        const db = img[i + 2] - target[2];
        if (Math.sqrt(dr * dr + dg * dg + db * db) < 90) signal++;
        if (
          Math.abs(img[i] - bg[0]) > 8 ||
          Math.abs(img[i + 1] - bg[1]) > 8 ||
          Math.abs(img[i + 2] - bg[2]) > 8
        ) {
          nonBackground++;
        }
      }
      return { signal, nonBackground, total };
    },
    { id: testId, target: TRACE_RGB[theme], bg: PAPER_RGB[theme] },
  );
}

test.describe('ECG rendering engine', () => {
  test('real 12-lead ECG loads lazily, renders pixels/calibration and responds to controls', async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    const binRequests: string[] = [];
    page.on('request', (req) => {
      if (req.url().endsWith('.bin')) binRequests.push(req.url());
    });
    await gotoHash(page, '/');
    await expect(page.getByTestId('page-home')).toBeVisible();
    await expect(page.locator('[data-testid^="recommended-case-"]').first()).toBeVisible();
    expect(binRequests).toEqual([]);
    await openSheet(page, 'case-ptbxl-3');
    expect(binRequests.length).toBeGreaterThan(0);
    expect(binRequests.every((u) => u.endsWith('/data/ecg/signals/ptbxl-3.bin'))).toBe(true);
    let state = await getEcgState(page, 'case-ecg');
    expect(state.error).toBeNull();
    expect(state.signalLoaded).toBe(true);
    expect(state.layout.mode).toBe('12-lead');
    expect(state.layout.cells).toHaveLength(13);
    expect(state.layout.leadsDisplayed).toHaveLength(12);
    expect(state.summary?.cellsDrawn).toBe(13);
    expect(state.summary?.leadsDrawn.map((l) => l.toLowerCase())).toContain('ii');
    expect(state.summary?.signalPointsDrawn).toBeGreaterThan(1000);
    expect(state.summary?.calibrationPulseDrawn).toBe(true);
    expect(state.canvasWidth).toBeGreaterThan(1000);
    expect(state.canvasHeight).toBeGreaterThan(350);
    await expect(page.getByTestId('case-ecg-wrapper')).toHaveAttribute('data-ecg-id', 'ptbxl-3');
    const viewStatus = page.getByTestId('view-status');
    await expect(viewStatus).toContainText('12 отведений');
    await expect(viewStatus).toContainText('25 мм/с, 10 мм/мВ');

    const pixels = await signalPixelCount(page, 'case-ecg');
    expect(pixels.signal).toBeGreaterThan(1200);
    expect(pixels.nonBackground).toBeGreaterThan(pixels.signal);
    const beforeUrl = await canvasDataUrl(page, 'case-ecg');

    // Lead selection -> single lead layout.
    state = await (async () => {
      await page.getByTestId('lead-select').selectOption('II');
      await page.waitForFunction(() => {
        const w = window as unknown as {
          __ECG_TEST_APIS__?: Record<string, { getState: () => { selectedLead: string } }>;
        };
        return w.__ECG_TEST_APIS__?.['case-ecg']?.getState().selectedLead === 'II';
      });
      return getEcgState(page, 'case-ecg');
    })();
    expect(state.layout.mode).toBe('single-lead');
    expect(state.layout.cells).toHaveLength(1);
    expect(state.summary?.leadsDrawn).toEqual(['II']);
    await expect(page.getByTestId('case-ecg-wrapper')).toHaveAttribute('data-mode', 'single-lead');
    const singleLeadUrl = await canvasDataUrl(page, 'case-ecg');
    expect(singleLeadUrl).not.toBe(beforeUrl);
    await page.getByTestId('lead-select').selectOption('all');
    await page.waitForFunction(() => {
      const w = window as unknown as {
        __ECG_TEST_APIS__?: Record<string, { getState: () => { layout: { mode: string } } }>;
      };
      return w.__ECG_TEST_APIS__?.['case-ecg']?.getState().layout.mode === '12-lead';
    });

    // Speed 50 mm/s doubles horizontal scale, halves window duration; gain changes vertical scale.
    const base = await getEcgState(page, 'case-ecg');
    await page.getByTestId('speed-50').click();
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).speedMmPerSec).toBe(50);
    state = await getEcgState(page, 'case-ecg');
    expect(state.layout.pxPerMs).toBeCloseTo(base.layout.pxPerMs * 2, 8);
    expect(state.layout.viewDurationMs).toBeCloseTo(base.layout.viewDurationMs / 2, 4);
    await expect(page.getByTestId('speed-50')).toHaveAttribute('aria-pressed', 'true');
    const speedUrl = await canvasDataUrl(page, 'case-ecg');
    expect(speedUrl).not.toBe(beforeUrl);
    await page.getByTestId('gain-20').click();
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).gainMmPerMv).toBe(20);
    state = await getEcgState(page, 'case-ecg');
    expect(state.layout.pxPerMv).toBeCloseTo(base.layout.pxPerMv * 2, 8);
    await page.getByTestId('gain-5').click();
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).gainMmPerMv).toBe(5);
    state = await getEcgState(page, 'case-ecg');
    expect(state.layout.pxPerMv).toBeCloseTo(base.layout.pxPerMv / 2, 8);
    // Zoom controls.
    await page.getByTestId('zoom-in').click();
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).zoom).toBeCloseTo(1.5, 5);
    await expect(page.getByTestId('view-status')).toContainText('масштаб 1,50×');
    await page.getByTestId('zoom-out').click();
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).zoom).toBeCloseTo(1, 5);
    // At 50 mm/s the 10 s record is 2000 px wide, so "fit whole record" yields zoom 0.5.
    await page.getByTestId('zoom-fit').click();
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).zoom).toBeCloseTo(0.5, 5);
    // Annotations toggle for labels-only dataset (explicitly unavailable, no fabricated markers).
    await page.getByTestId('annotations-toggle').click();
    await expect(page.getByTestId('annotations-toggle')).toHaveAttribute('aria-pressed', 'true');
    await expect
      .poll(async () => {
        const st = await getEcgState(page, 'case-ecg');
        return (
          st.showAnnotations && st.annotationsAvailable === false && st.summary?.annotationMarkersDrawn === 0
        );
      })
      .toBe(true);
    expect(errors).toEqual([]);
  });

  test('annotation overlay draws real manual annotations on LUDB and reveals on answer submission', async ({
    page,
  }) => {
    await openSheet(page, 'case-ludb-1');
    const before = await canvasDataUrl(page, 'case-ecg');
    await page.getByTestId('annotations-toggle').click();
    await expect
      .poll(async () => {
        const st = await getEcgState(page, 'case-ecg');
        return st.showAnnotations && st.annotationsAvailable && (st.summary?.annotationMarkersDrawn ?? 0) > 0;
      })
      .toBe(true);
    const annotated = await getEcgState(page, 'case-ecg');
    expect(annotated.summary?.annotationMarkersDrawn).toBeGreaterThan(2);
    expect(await canvasDataUrl(page, 'case-ecg')).not.toBe(before);
    // Hide overlay, then submit -> revealAnswers turns it back on automatically.
    await page.getByTestId('annotations-toggle').click();
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).showAnnotations).toBe(false);
    await page.getByTestId('submit-case').click();
    await expect(page.getByTestId('results-screen')).toBeVisible();
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).showAnnotations).toBe(true);
    expect((await getEcgState(page, 'case-ecg')).summary?.annotationMarkersDrawn).toBeGreaterThan(0);
  });

  test('markers: add two points, delete one, clear all', async ({ page }) => {
    await openSheet(page, 'case-ludb-1');
    await selectLead(page, 'ii');
    await page.getByTestId('tool-marker').click();
    await expect(page.getByTestId('marker-list').locator('li')).toHaveCount(0);
    let state = await getEcgState(page, 'case-ecg');
    const cell = state.layout.cells[0];
    await clickCanvasLogical(page, 'case-ecg', state.layout, cell.x + cell.width * 0.2, cell.baselineY - 10);
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).markers.length).toBe(1);
    state = await getEcgState(page, 'case-ecg');
    await clickCanvasLogical(page, 'case-ecg', state.layout, cell.x + cell.width * 0.5, cell.baselineY + 15);
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).markers.length).toBe(2);
    await expect(page.getByTestId('marker-item')).toHaveCount(2);
    await expect(page.getByTestId('marker-list')).toContainText('II');
    state = await getEcgState(page, 'case-ecg');
    const firstId = state.markers[0].id;
    const secondId = state.markers[1].id;
    await page.getByTestId(`delete-marker-${firstId}`).click();
    await expect(page.getByTestId('marker-item')).toHaveCount(1);
    expect((await getEcgState(page, 'case-ecg')).markers[0].id).toBe(secondId);
    await page.getByTestId('clear-markers').click();
    await expect(page.getByTestId('marker-item')).toHaveCount(0);
  });

  test('long record: scrubber, pan buttons, pointer drag, zoom fit and keyboard pan', async ({ page }) => {
    const errors = attachErrorCollector(page);
    await openSheet(page, 'case-mitbih-200');
    await page.getByTestId('lead-select').selectOption('all');
    await page.waitForFunction(() => {
      const w = window as unknown as {
        __ECG_TEST_APIS__?: Record<string, { getState: () => { layout: { mode: string } } }>;
      };
      return w.__ECG_TEST_APIS__?.['case-ecg']?.getState().layout.mode === 'two-lead-all';
    });
    let state = await getEcgState(page, 'case-ecg');
    expect(state.layout.cells).toHaveLength(2);
    expect(state.layout.mode).toBe('two-lead-all');
    expect(state.layout.viewDurationMs).toBeLessThan(1_805_000);
    await expect(page.getByTestId('time-scrubber')).toBeVisible();
    await expect(page.getByTestId('pan-right')).toBeEnabled();
    const start0 = state.layout.viewStartMs;
    await page.getByTestId('pan-right').click();
    await expect
      .poll(async () => (await getEcgState(page, 'case-ecg')).layout.viewStartMs)
      .toBeGreaterThan(start0);
    const afterPanRight = (await getEcgState(page, 'case-ecg')).layout.viewStartMs;
    await page.getByTestId('pan-left').click();
    await expect
      .poll(async () => (await getEcgState(page, 'case-ecg')).layout.viewStartMs)
      .toBeLessThan(afterPanRight);
    // Scrubber change.
    const scrubber = page.getByTestId('time-scrubber');
    const target = Math.round(Number(await scrubber.getAttribute('max')) * 0.5);
    await scrubber.evaluate((el, value) => {
      const input = el as HTMLInputElement;
      input.value = String(value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }, target);
    await expect
      .poll(async () => (await getEcgState(page, 'case-ecg')).layout.viewStartMs)
      .toBeGreaterThanOrEqual(target - 2);
    // Pointer drag pan.
    state = await getEcgState(page, 'case-ecg');
    const canvas = page.getByTestId('case-ecg');
    await canvas.scrollIntoViewIfNeeded();
    const box = (await canvas.boundingBox())!;
    const viewBeforeDrag = state.layout.viewStartMs;
    const y = box.y + box.height * 0.3;
    await page.mouse.move(box.x + box.width * 0.6, y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6 - 120, y, { steps: 6 });
    await page.mouse.up();
    await expect
      .poll(async () => (await getEcgState(page, 'case-ecg')).layout.viewStartMs)
      .toBeGreaterThan(viewBeforeDrag);
    // Zoom changes horizontal scale and fit shows whole 30-minute record.
    await page.getByTestId('zoom-in').click();
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).zoom).toBeCloseTo(1.5, 5);
    state = await getEcgState(page, 'case-ecg');
    expect(state.layout.pxPerMs).toBeCloseTo(0.1 * 1.5, 6);
    await page.getByTestId('zoom-fit').click();
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).layout.viewStartMs).toBe(0);
    state = await getEcgState(page, 'case-ecg');
    expect(state.layout.viewDurationMs).toBeGreaterThanOrEqual(1_805_000);
    expect(state.zoom).toBeLessThan(0.01);
    // Whole strip still renders finite pixels.
    const pixels = await signalPixelCount(page, 'case-ecg');
    expect(pixels.signal).toBeGreaterThan(200);
    expect(errors).toEqual([]);
  });

  test('compare view loads two real ECGs on the same paper: the speed and the gain are common', async ({
    page,
  }) => {
    const errors = attachErrorCollector(page);
    await gotoHash(page, '/compare');
    await expect(page.getByTestId('page-compare')).toBeVisible();
    await waitForEcg(page, 'compare-ecg-a');
    await waitForEcg(page, 'compare-ecg-b');
    const a0 = await getEcgState(page, 'compare-ecg-a');
    const b0 = await getEcgState(page, 'compare-ecg-b');
    expect(a0.signalLoaded && b0.signalLoaded).toBe(true);
    const idA = await page.getByTestId('compare-ecg-a-wrapper').getAttribute('data-ecg-id');
    const idB = await page.getByTestId('compare-ecg-b-wrapper').getAttribute('data-ecg-id');
    expect(idA).not.toBe(idB);
    // Choose a known different record for side B.
    await page.getByTestId('compare-select-b').selectOption('case-ludb-1');
    await expect(page.getByTestId('compare-ecg-b-wrapper')).toHaveAttribute('data-ecg-id', 'ludb-1');
    await waitForEcg(page, 'compare-ecg-b');
    const panelA = page.getByTestId('compare-panel-a');
    const panelB = page.getByTestId('compare-panel-b');
    await panelA.getByTestId('speed-50').click();
    await panelB.getByTestId('gain-20').click();
    await expect.poll(async () => (await getEcgState(page, 'compare-ecg-a')).speedMmPerSec).toBe(50);
    await expect.poll(async () => (await getEcgState(page, 'compare-ecg-b')).gainMmPerMv).toBe(20);
    expect((await getEcgState(page, 'compare-ecg-b')).speedMmPerSec).toBe(50);
    expect((await getEcgState(page, 'compare-ecg-a')).gainMmPerMv).toBe(20);
    // The zoom stays own: it moves the window of one record.
    const zoomB = (await getEcgState(page, 'compare-ecg-b')).zoom;
    await panelA.getByTestId('zoom-in').click();
    await expect.poll(async () => (await getEcgState(page, 'compare-ecg-a')).zoom).toBeGreaterThan(zoomB);
    expect((await getEcgState(page, 'compare-ecg-b')).zoom).toBe(zoomB);
    // Compact mode hides measurement palette.
    await expect(panelA.getByTestId('tool-pan')).toHaveCount(0);
    await expect(panelB.getByTestId('compare-ecg-b-wrapper')).toHaveAttribute('data-loaded', 'true');
    expect(errors).toEqual([]);
  });

  test('pixel-level independent check: rendered trace lies in each expected cell region', async ({
    page,
  }) => {
    await openSheet(page, 'case-ludb-1');
    const state = await selectLead(page, 'ii');
    expect(state.themeName).toBe('light');
    const trace = TRACE_RGB.light;
    const { width } = state.layout;
    const result = await page.evaluate(
      ({ trace, width }) => {
        const canvas = document.querySelector('canvas[data-testid="case-ecg"]') as HTMLCanvasElement;
        const ctx = canvas.getContext('2d')!;
        const ratio = canvas.width / width;
        const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const api = (
          window as unknown as {
            __ECG_TEST_APIS__: Record<
              string,
              {
                getState: () => {
                  layout: { cells: { x: number; y: number; width: number; height: number }[] };
                };
              }
            >;
          }
        ).__ECG_TEST_APIS__['case-ecg'];
        const cells = api.getState().layout.cells;
        const counts = cells.map((cell) => {
          let n = 0;
          const x0 = Math.max(0, Math.floor(cell.x * ratio));
          const y0 = Math.max(0, Math.floor(cell.y * ratio));
          const x1 = Math.min(canvas.width, Math.ceil((cell.x + cell.width) * ratio));
          const y1 = Math.min(canvas.height, Math.ceil((cell.y + cell.height) * ratio));
          for (let y = y0; y < y1; y++) {
            for (let x = x0; x < x1; x++) {
              const i = (y * canvas.width + x) * 4;
              const d = Math.hypot(
                img.data[i] - trace[0],
                img.data[i + 1] - trace[1],
                img.data[i + 2] - trace[2],
              );
              if (d < 90) n++;
            }
          }
          return n;
        });
        // Calibration pulse region near layout.calibration (first cell baseline, left margin).
        const cal = api.getState().layout.cells[0];
        return { counts, firstCellX: cal.x, ratio };
      },
      { trace, width },
    );
    expect(result.counts.length).toBe(1);
    expect(result.counts[0]).toBeGreaterThan(500);
    // Check calibration pulse color exists to the left of plot area.
    const calPixels = await page.evaluate(
      ({ trace, width }) => {
        const canvas = document.querySelector('canvas[data-testid="case-ecg"]') as HTMLCanvasElement;
        const ctx = canvas.getContext('2d')!;
        const ratio = canvas.width / width;
        const img = ctx.getImageData(0, 0, Math.floor(80 * ratio), canvas.height);
        let n = 0;
        for (let i = 0; i < img.data.length; i += 4) {
          const d = Math.hypot(
            img.data[i] - trace[0],
            img.data[i + 1] - trace[1],
            img.data[i + 2] - trace[2],
          );
          if (d < 90) n++;
        }
        return n;
      },
      { trace, width },
    );
    expect(calPixels).toBeGreaterThan(50);
  });
});

test.describe('Touch / pointer input', () => {
  test.use({ hasTouch: true, viewport: { width: 1024, height: 900 } });
  test('touch tap places a marker on the canvas', async ({ page }) => {
    await openSheet(page, 'case-ludb-1');
    await selectLead(page, 'ii');
    await page.getByTestId('tool-marker').click();
    const state = await getEcgState(page, 'case-ecg');
    const cell = state.layout.cells[0];
    const box = (await page.getByTestId('case-ecg').boundingBox())!;
    const x = box.x + ((cell.x + cell.width * 0.4) / state.layout.width) * box.width;
    const y = box.y + (cell.baselineY / state.layout.height) * box.height;
    await page.touchscreen.tap(x, y);
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).markers.length).toBe(1);
    await expect(page.getByTestId('marker-list')).toContainText('II');
  });
});
