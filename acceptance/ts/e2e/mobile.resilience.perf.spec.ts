// [CHK-E2E-08] phone: bottom navigation, whole 12-lead ECG visible, protocol in a bottom sheet, case solvable
// [CHK-E2E-09] storage failures degrade gracefully (warning, app keeps working)
// [CHK-E2E-10] performance budgets: LCP, CLS, ECG interaction latency
import { expect, test } from '@playwright/test';
import { VIEWPORTS, ecgApi, hasHorizontalOverflow, openRoute, routesSpec } from './helpers';

test('[CHK-E2E-08] phone shows bottom navigation with the primary sections', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.mobile);
  await openRoute(page, '#/', 'page-home');
  await expect(page.getByTestId('nav-mobile')).toBeVisible();
  for (const id of routesSpec.primary_nav)
    await expect(page.getByTestId(`nav-mobile-item-${id}`)).toBeVisible();
  await expect(page.getByTestId('nav-primary')).toBeHidden();
});

test('[CHK-E2E-08] phone: 12-lead ECG fits the screen and the case can be solved', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.mobile);
  await openRoute(page, '#/case/case-ptbxl-3?mode=free', 'page-case');
  const box = await page.getByTestId('case-ecg').boundingBox();
  expect(box).not.toBeNull();
  expect((box?.x ?? 0) + (box?.width ?? 9999)).toBeLessThanOrEqual(VIEWPORTS.mobile.width);
  const state = await ecgApi<{ layout: { mode: string } }>(page, 'case-ecg', 'getState');
  expect(state.layout.mode).toBe('12-lead');
  expect(await hasHorizontalOverflow(page)).toBe(false);
  await page.getByTestId('case-panel-toggle').click();
  await expect(page.getByTestId('case-bottom-sheet')).toBeVisible();
  await page.getByTestId('submit-case').click();
  await expect(page.getByTestId('case-review')).toBeVisible();
});

test('[CHK-E2E-08] touch targets on phone are at least 44x44 CSS px', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.mobile);
  await openRoute(page, '#/case/case-ptbxl-3?mode=free', 'page-case');
  const small = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('button, a[href], input, select, [role="button"]'))
      .filter((el) => el.offsetParent !== null)
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.width > 0 && (r.width < 44 || r.height < 44))
      .map(({ el }) => el.getAttribute('data-testid') || el.textContent?.trim().slice(0, 30) || el.tagName),
  );
  expect(small).toEqual([]);
});

test('[CHK-E2E-09] localStorage write failures show a warning and do not break solving a case', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Storage.prototype.setItem = () => {
      throw new DOMException('QuotaExceededError', 'QuotaExceededError');
    };
  });
  await page.setViewportSize(VIEWPORTS.desktop);
  await openRoute(page, '#/case/case-ptbxl-3?mode=free', 'page-case');
  await page.getByTestId('submit-case').click();
  await expect(page.getByTestId('case-review')).toBeVisible();
  await expect(page.getByTestId('storage-warning')).toBeVisible();
});

test('[CHK-E2E-09] localStorage read failure still renders the app', async ({ page }) => {
  await page.addInitScript(() => {
    Storage.prototype.getItem = () => {
      throw new DOMException('SecurityError', 'SecurityError');
    };
  });
  await openRoute(page, '#/', 'page-home');
  await expect(page.getByTestId('storage-warning')).toBeVisible();
});

for (const [hash, root] of [
  ['#/', 'page-home'],
  ['#/case/case-ptbxl-3?mode=free', 'page-case'],
] as const) {
  test(`[CHK-E2E-10] ${hash}: LCP < 2500 ms and CLS < 0.1`, async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.desktop);
    await openRoute(page, hash, root);
    const metrics = await page.evaluate(
      () =>
        new Promise<{ lcp: number; cls: number }>((resolve) => {
          let lcp = 0;
          let cls = 0;
          new PerformanceObserver((list) => {
            for (const e of list.getEntries()) lcp = Math.max(lcp, e.startTime);
          }).observe({ type: 'largest-contentful-paint', buffered: true });
          new PerformanceObserver((list) => {
            for (const e of list.getEntries() as (PerformanceEntry & {
              value: number;
              hadRecentInput: boolean;
            })[])
              if (!e.hadRecentInput) cls += e.value;
          }).observe({ type: 'layout-shift', buffered: true });
          setTimeout(() => resolve({ lcp, cls }), 1500);
        }),
    );
    expect(metrics.lcp).toBeLessThan(2500);
    expect(metrics.cls).toBeLessThan(0.1);
  });
}

test('[CHK-E2E-10] zoom/pan on a 30-minute record update within 200 ms', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.desktop);
  await openRoute(page, '#/case/case-mitbih-124?mode=free', 'page-case');
  for (const control of ['zoom-in', 'pan-right', 'zoom-out', 'pan-left']) {
    const elapsed = await page.evaluate(async (tid) => {
      const w = window as unknown as {
        __ECG_TEST_APIS__: Record<string, { getState: () => Record<string, unknown> }>;
      };
      const before = JSON.stringify([
        w.__ECG_TEST_APIS__['case-ecg'].getState().zoom,
        w.__ECG_TEST_APIS__['case-ecg'].getState().viewStartMs,
      ]);
      const t0 = performance.now();
      (document.querySelector(`[data-testid="${tid}"]`) as HTMLButtonElement).click();
      for (;;) {
        await new Promise((r) => requestAnimationFrame(() => r(null)));
        const s = w.__ECG_TEST_APIS__['case-ecg'].getState();
        if (JSON.stringify([s.zoom, s.viewStartMs]) !== before) return performance.now() - t0;
        if (performance.now() - t0 > 2000) return 99999;
      }
    }, control);
    expect(elapsed, control).toBeLessThan(200);
  }
});
