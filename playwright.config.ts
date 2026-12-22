import { defineConfig } from '@playwright/test';

const baseURL = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:4173/medical_ecg/';
const chromePath = process.env.CHROME_PATH || '/usr/bin/google-chrome';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: Number(process.env.PLAYWRIGHT_WORKERS || 2),
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000, toHaveScreenshot: { maxDiffPixelRatio: 0.002, animations: 'disabled' } },
  reporter: [
    ['list'],
    [
      'json',
      { outputFile: process.env.PLAYWRIGHT_JSON_OUTPUT_FILE || 'test-results/playwright-results.json' },
    ],
    [
      'junit',
      { outputFile: process.env.PLAYWRIGHT_JUNIT_OUTPUT_FILE || 'test-results/playwright-junit.xml' },
    ],
    ['html', { outputFolder: process.env.PLAYWRIGHT_HTML_REPORT || 'playwright-report', open: 'never' }],
  ],
  use: {
    baseURL,
    headless: true,
    viewport: { width: 1280, height: 900 },
    trace: 'off',
    screenshot: 'only-on-failure',
    video: 'off',
    launchOptions: { executablePath: chromePath, args: ['--no-sandbox', '--disable-dev-shm-usage'] },
    locale: 'ru-RU',
    timezoneId: 'UTC',
  },
  webServer: {
    // Own directory: the build with the test hook must never replace the production dist/ (CHK-UI-07).
    command:
      'npm run build -- --outDir tmp/e2e/dist --emptyOutDir && ' +
      'npm run preview -- --outDir tmp/e2e/dist --host 127.0.0.1 --port 4173',
    url: baseURL,
    reuseExistingServer: false,
    timeout: 180_000,
    env: { VITE_BASE_PATH: '/medical_ecg/', VITE_E2E: '1' },
  },
});
