import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { getEcgState, openCase } from '../helpers';

async function gotoHash(page: Page, hash: string): Promise<void> {
  await page.goto(`./#/${hash.replace(/^#?\/?/, '')}`);
}

async function expectNoAxeViolations(page: Page, label: string): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();
  expect(
    results.violations.map((v) => ({
      id: v.id,
      impact: v.impact,
      nodes: v.nodes.map((n) => n.target.join(' ')).slice(0, 3),
    })),
    `axe violations on ${label}`,
  ).toEqual([]);
}

test.describe('Accessibility, keyboard and responsive layout', () => {
  test('[a11y] axe scan passes on dashboard, reference card, case workspace and settings', async ({
    page,
  }) => {
    await gotoHash(page, '/');
    await expect(page.getByTestId('page-home')).toBeVisible();
    await expect(page.locator('[data-testid^="recommended-case-"]').first()).toBeVisible();
    await expectNoAxeViolations(page, 'dashboard');

    await gotoHash(page, '/reference/DX-020');
    await expect(page.getByRole('heading', { level: 1, name: 'Фибрилляция предсердий' })).toBeVisible();
    await page.getByTestId('claim-citations').locator('summary').first().click();
    await expectNoAxeViolations(page, 'reference card');

    await openCase(page, 'case-ptbxl-3');
    await expect(page.getByTestId('case-workstation')).toBeVisible();
    await expectNoAxeViolations(page, 'case workspace');

    await gotoHash(page, '/settings');
    await expect(page.getByTestId('page-settings')).toBeVisible();
    await expectNoAxeViolations(page, 'settings');
  });

  test('[a11y] keyboard navigation, canvas pan/zoom and visible focus work', async ({ page }) => {
    await gotoHash(page, '/');
    await expect(page.getByTestId('page-home')).toBeVisible();
    await page.keyboard.press('Tab');
    const skip = page.getByRole('link', { name: 'Перейти к содержимому' });
    await expect(skip).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
    // Switch to dark theme and check themed semantic tokens still computed.
    await gotoHash(page, '/settings');
    await page.getByTestId('theme-select').selectOption('dark');
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expectNoAxeViolations(page, 'settings dark');

    await openCase(page, 'case-mitbih-200');
    const canvas = page.getByTestId('case-ecg');
    await canvas.focus();
    await expect(canvas).toBeFocused();
    const before = await getEcgState(page, 'case-ecg');
    expect(before.layout.cells.length).toBeGreaterThanOrEqual(1);
    await page.keyboard.press('ArrowRight');
    await expect
      .poll(async () => (await getEcgState(page, 'case-ecg')).layout.viewStartMs)
      .toBeGreaterThan(before.layout.viewStartMs);
    await page.keyboard.press('+');
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).zoom).toBeGreaterThan(1);
    const zoomed = await getEcgState(page, 'case-ecg');
    await page.keyboard.press('-');
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).zoom).toBeLessThan(zoomed.zoom);
  });

  test('[responsive] mobile dashboard, navigation and reference adapt without page overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoHash(page, '/');
    await expect(page.getByTestId('page-home')).toBeVisible();
    await expect(page.locator('[data-testid^="recommended-case-"]').first()).toBeVisible();
    const overflowHome = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
    }));
    expect(overflowHome.scrollWidth).toBeLessThanOrEqual(overflowHome.innerWidth + 1);
    const nav = page.getByRole('navigation', { name: 'Основная навигация' });
    await expect(nav).toBeVisible();
    await nav.getByRole('link', { name: 'Справочник', exact: true }).click();
    await expect(page.getByTestId('page-reference')).toBeVisible();
    const overflowRef = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    );
    expect(overflowRef).toBe(true);
    await page.getByTestId('reference-item-DX-020').click();
    await expect(page.getByRole('heading', { level: 1, name: 'Фибрилляция предсердий' })).toBeVisible();
    const overflowCard = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    );
    expect(overflowCard).toBe(true);
  });

  test('[responsive] mobile and tablet ECG workbench keeps canvas central and contained', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openCase(page, 'case-ptbxl-3');
    await expect(page.getByTestId('case-workstation')).toBeVisible();
    await expect(page.getByTestId('case-ecg-wrapper')).toBeVisible();
    const mobile = await page.evaluate(() => {
      const canvas = document.querySelector('canvas[data-testid="case-ecg"]') as HTMLCanvasElement | null;
      const rect = canvas?.getBoundingClientRect();
      return {
        pageNoOverflow: document.documentElement.scrollWidth <= window.innerWidth + 1,
        canvasWidth: rect?.width ?? 0,
        canvasHeight: rect?.height ?? 0,
        scrollableParent: Boolean(canvas?.closest('[data-testid="ecg-scroll"]')),
        canvasFocusable: canvas?.tabIndex === 0,
      };
    });
    expect(mobile.pageNoOverflow).toBe(true);
    expect(mobile.canvasWidth).toBeGreaterThan(300);
    expect(mobile.canvasHeight).toBeGreaterThan(200);
    expect(mobile.scrollableParent).toBe(true);
    expect(mobile.canvasFocusable).toBe(true);
    // Controls remain usable on mobile.
    await page.getByTestId('zoom-in').click();
    await expect.poll(async () => (await getEcgState(page, 'case-ecg')).zoom).toBeGreaterThan(1);
    await page.setViewportSize({ width: 768, height: 1024 });
    const tabletOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth + 1,
    );
    expect(tabletOverflow).toBe(true);
  });
});
