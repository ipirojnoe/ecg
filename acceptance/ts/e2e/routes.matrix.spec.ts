// [CHK-E2E-01] every route renders in every viewport and theme without errors/overflow
// [CHK-E2E-02] axe (WCAG 2.2 AA) has zero violations on every route, light and dark, desktop and mobile
// [CHK-E2E-03] no internal identifiers / jargon in visible text on any route
// [CHK-E2E-12] legacy hashes redirect; unknown routes and missing entities show explicit not-found states
import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import {
  FIXED_NOW,
  INTERNAL_ID_PATTERNS,
  VIEWPORTS,
  collectConsoleErrors,
  hasHorizontalOverflow,
  mainTextExcluding,
  openRoute,
  routesSpec,
} from './helpers';

const THEMES = ['light', 'dark'] as const;

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(FIXED_NOW);
});

for (const route of routesSpec.routes) {
  for (const [vpName, viewport] of Object.entries(VIEWPORTS)) {
    for (const theme of THEMES) {
      test(`[CHK-E2E-01] ${route.id} renders (${vpName}, ${theme})`, async ({ page }) => {
        await page.setViewportSize(viewport);
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
        const errors = collectConsoleErrors(page);
        await openRoute(page, route.example, route.root_testid);
        await expect(page.locator('h1')).toHaveCount(1);
        await expect(page.locator('h1')).not.toBeEmpty();
        expect(await page.title()).toMatch(/\S+ — ЭКГ-Тренажёр$/);
        expect(await hasHorizontalOverflow(page), 'horizontal overflow').toBe(false);
        expect(await page.locator('html').getAttribute('data-theme')).toBe(theme);
        expect(errors, errors.join('\n')).toEqual([]);
      });
    }
  }

  for (const theme of THEMES) {
    for (const vpName of ['desktop', 'mobile'] as const) {
      test(`[CHK-E2E-02] ${route.id} has no axe violations (${vpName}, ${theme})`, async ({ page }) => {
        await page.setViewportSize(VIEWPORTS[vpName]);
        await page.emulateMedia({ colorScheme: theme });
        await openRoute(page, route.example, route.root_testid);
        const results = await new AxeBuilder({ page })
          .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
          .analyze();
        expect(results.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
      });
    }
  }

  test(`[CHK-E2E-03] ${route.id} shows no internal identifiers`, async ({ page }) => {
    await page.setViewportSize(VIEWPORTS.desktop);
    await openRoute(page, route.example, route.root_testid);
    const text = await mainTextExcluding(page, ['[data-provenance="true"]', 'code.citation-locator']);
    const hits = INTERNAL_ID_PATTERNS.flatMap((p) =>
      p.rx.test(text) ? [`${p.id}: ${text.match(p.rx)?.[0]}`] : [],
    );
    expect(hits).toEqual([]);
  });
}

test('[CHK-E2E-01] primary navigation has exactly the target sections', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.desktop);
  await openRoute(page, '#/', 'page-home');
  const nav = page.getByTestId('nav-primary');
  for (const id of routesSpec.primary_nav) await expect(nav.getByTestId(`nav-item-${id}`)).toBeVisible();
  await expect(nav.locator('[data-testid^="nav-item-"]')).toHaveCount(routesSpec.primary_nav.length);
});

test('[CHK-E2E-01] skip link becomes visible on focus and moves focus to main', async ({ page }) => {
  await page.setViewportSize(VIEWPORTS.desktop);
  await openRoute(page, '#/', 'page-home');
  await page.keyboard.press('Tab');
  const skip = page.getByTestId('skip-link');
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press('Enter');
  expect(await page.evaluate(() => document.activeElement?.closest('main') !== null)).toBe(true);
});

for (const r of routesSpec.redirects) {
  test(`[CHK-E2E-12] ${r.from} redirects to ${r.to}`, async ({ page }) => {
    await page.goto(`./${r.from}`);
    await expect.poll(() => page.evaluate(() => window.location.hash.split('?')[0])).toBe(r.to);
  });
}

for (const [hash, testId] of Object.entries(routesSpec.unknown_expectations)) {
  test(`[CHK-E2E-12] ${hash} shows ${testId}`, async ({ page }) => {
    await page.goto(`./${hash}`);
    await expect(page.getByTestId(testId)).toBeVisible();
    await expect(page.getByTestId('page-home')).toHaveCount(0);
  });
}
