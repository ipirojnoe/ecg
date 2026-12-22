import { expect, test } from '@playwright/test';
import { openCase } from '../helpers';

const FIXED_TIME = new Date('2026-01-15T10:00:00Z');

test.describe('Visual regression baselines and production subpath', () => {
  test.beforeEach(async ({ page }) => {
    await page.clock.setFixedTime(FIXED_TIME);
  });

  test('[visual] home desktop baseline', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('./');
    await expect(page.getByTestId('page-home')).toBeVisible();
    await expect(page.locator('[data-testid^="recommended-case-"]').first()).toBeVisible();
    await expect(page.locator('[data-testid="page-home"]')).toHaveScreenshot('dashboard-desktop.png', {
      animations: 'disabled',
    });
  });

  test('[visual] sourced reference card baseline', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('./#/reference/DX-020');
    await expect(page.getByRole('heading', { level: 1, name: 'Фибрилляция предсердий' })).toBeVisible();
    await expect(page.getByTestId('reference-card')).toHaveScreenshot('reference-card-dx020.png', {
      animations: 'disabled',
    });
  });

  test('[visual] real ECG workbench baseline', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await openCase(page, 'case-ptbxl-3');
    await expect(page.getByTestId('case-workstation')).toBeVisible();
    await expect(page.getByTestId('case-ecg-wrapper')).toBeVisible();
    await expect(page.getByTestId('case-ecg-wrapper')).toHaveScreenshot('workbench-12lead.png', {
      animations: 'disabled',
    });
  });

  test('[visual] mobile home baseline', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('./');
    await expect(page.getByTestId('page-home')).toBeVisible();
    await expect(page.locator('[data-testid^="recommended-case-"]').first()).toBeVisible();
    await expect(page).toHaveScreenshot('dashboard-mobile.png', {
      animations: 'disabled',
      fullPage: true,
    });
  });

  test('[subpath] production build serves all assets under /medical_ecg/ with no external requests', async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });
    const requests: string[] = [];
    page.on('request', (req) => requests.push(req.url()));
    const failed: string[] = [];
    page.on('response', (res) => {
      if (res.status() >= 400) failed.push(`${res.status()} ${res.url()}`);
    });
    await page.goto('./');
    await expect(page.getByTestId('page-home')).toBeVisible();
    await expect(page.locator('[data-testid^="recommended-case-"]').first()).toBeVisible();
    expect(new URL(page.url()).pathname).toBe('/medical_ecg/');
    for (const url of requests) {
      expect(new URL(url).origin, `request origin for ${url}`).toBe(new URL(page.url()).origin);
      expect(new URL(url).pathname.startsWith('/medical_ecg/'), `request under subpath: ${url}`).toBe(true);
    }
    expect(requests.some((u) => /\/medical_ecg\/assets\/.*\.js$/.test(u))).toBe(true);
    expect(failed).toEqual([]);
    expect(errors).toEqual([]);
  });
});
