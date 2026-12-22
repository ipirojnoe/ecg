// [CHK-E2E-11] visual regression matrix: key screens x viewports x themes.
// Baselines are created ONLY in task T8.4 after the design review (manual approval, see plan) with
//   npx playwright test -c acceptance/ts/playwright.acceptance.config.ts visual.spec.ts --update-snapshots
// and are then pinned by SHA-256 (acceptance/ts/e2e/__screenshots__/baseline-sha256.json). Until then RED.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { FIXED_NOW, VIEWPORTS, openRoute } from './helpers';

const SCREENS: { name: string; hash: string; root: string; prepare?: 'submit' }[] = [
  { name: 'home', hash: '#/', root: 'page-home' },
  { name: 'learn', hash: '#/learn', root: 'page-learn' },
  { name: 'lesson', hash: '#/learn/L1-M1', root: 'page-lesson' },
  { name: 'practice', hash: '#/practice', root: 'page-practice' },
  { name: 'library', hash: '#/practice/library', root: 'page-library' },
  { name: 'case', hash: '#/case/case-ptbxl-3?mode=free', root: 'page-case' },
  { name: 'case-review', hash: '#/case/case-ptbxl-3?mode=free', root: 'page-case', prepare: 'submit' },
  { name: 'reference', hash: '#/reference', root: 'page-reference' },
  { name: 'topic', hash: '#/reference/DX-020', root: 'page-topic' },
  { name: 'progress', hash: '#/progress', root: 'page-progress' },
  { name: 'settings', hash: '#/settings', root: 'page-settings' },
  { name: 'calibration', hash: '#/settings/calibration', root: 'page-calibration' },
  { name: 'about', hash: '#/about', root: 'page-about' },
  { name: 'not-found', hash: '#/no-such-page', root: 'page-not-found' },
];
const VIEWS = { desktop: VIEWPORTS.desktop, tablet: VIEWPORTS.tablet, mobile: VIEWPORTS.mobile } as const;

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(FIXED_NOW);
});

for (const screen of SCREENS) {
  for (const [vp, size] of Object.entries(VIEWS)) {
    for (const theme of ['light', 'dark'] as const) {
      test(`[CHK-E2E-11] ${screen.name} ${vp} ${theme}`, async ({ page }) => {
        await page.setViewportSize(size);
        await page.emulateMedia({ colorScheme: theme, reducedMotion: 'reduce' });
        await openRoute(page, screen.hash, screen.root);
        if (screen.prepare === 'submit') {
          await page.getByTestId('submit-case').click();
          await expect(page.getByTestId('case-review')).toBeVisible();
        }
        await expect(page).toHaveScreenshot(`${screen.name}-${vp}-${theme}.png`, {
          fullPage: true,
          animations: 'disabled',
          maxDiffPixelRatio: 0.002,
        });
      });
    }
  }
}

test('[CHK-E2E-11] baseline images are pinned by SHA-256', () => {
  const dir = join(process.cwd(), 'acceptance/ts/e2e/__screenshots__');
  const pinFile = join(dir, 'baseline-sha256.json');
  expect(existsSync(pinFile), 'baseline-sha256.json exists (created in T8.4)').toBe(true);
  const pins = JSON.parse(readFileSync(pinFile, 'utf8')) as Record<string, string>;
  expect(Object.keys(pins).length).toBe(SCREENS.length * Object.keys(VIEWS).length * 2);
  for (const [rel, sha] of Object.entries(pins)) {
    const actual = createHash('sha256')
      .update(readFileSync(join(dir, rel)))
      .digest('hex');
    expect(actual, rel).toBe(sha);
  }
});
