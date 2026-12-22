// Acceptance E2E: route matrix, a11y, spoilers, keyboard calipers, mobile, resilience, performance, visual.
// Run from the project root (Node >= 22):
//   npx playwright test -c acceptance/ts/playwright.acceptance.config.ts
// Builds with VITE_E2E=1 into tmp/acceptance/dist-e2e (never into dist/) and previews it on port 4174.
// Test titles carry [CHK-…] ids that acceptance/run_acceptance.py maps onto acceptance/status.json.
import { resolve } from 'node:path';
import { defineConfig } from '@playwright/test';

const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:4174/medical_ecg/';
const chromePath = process.env.CHROME_PATH || '/usr/bin/google-chrome';

export default defineConfig({
  testDir: './e2e',
  // Own output directory: the main suite's test-results/ (release evidence of e2e-full) must survive this run.
  outputDir: '../../tmp/acceptance/test-results',
  snapshotPathTemplate: '{testDir}/__screenshots__/{arg}{ext}',
  fullyParallel: true,
  workers: Number(process.env.PLAYWRIGHT_WORKERS || 4),
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [
    ['list'],
    // Absolute: Playwright resolves a relative outputFile against the directory of this config, not the project root.
    [
      'json',
      {
        outputFile: resolve(
          import.meta.dirname,
          '../..',
          process.env.ACCEPTANCE_PW_JSON || 'tmp/acceptance/playwright.json',
        ),
      },
    ],
  ],
  use: {
    baseURL,
    headless: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    launchOptions: { executablePath: chromePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] },
  },
  webServer: {
    // The E2E build goes to its own directory so it never replaces the production dist/ (CHK-UI-07).
    command:
      'npm run build -- --outDir tmp/acceptance/dist-e2e --emptyOutDir && ' +
      'npm run preview -- --outDir tmp/acceptance/dist-e2e --host 127.0.0.1 --port 4174 --strictPort',
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 240_000,
    // VITE_E2E=1 enables window.__ECG_TEST_APIS__; production builds must not expose it (task T4.6).
    env: { VITE_BASE_PATH: '/medical_ecg/', VITE_E2E: '1' },
  },
});
