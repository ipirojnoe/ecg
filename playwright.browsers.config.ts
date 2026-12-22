// The smoke test in Firefox and WebKit; Chrome runs it with the main suite (plan task T8.6).
// One-time setup: npx playwright install --with-deps firefox webkit
// Run: npm run test:e2e:browsers
import { defineConfig } from '@playwright/test';
import main from './playwright.config';

export default defineConfig({
  ...main,
  testMatch: 'application/smoke.spec.ts',
  // Own results: they must not overwrite the reports of the main suite.
  outputDir: 'tmp/e2e/browsers',
  reporter: [['list']],
  use: { ...main.use, launchOptions: {} },
  projects: [
    { name: 'firefox', use: { browserName: 'firefox' } },
    { name: 'webkit', use: { browserName: 'webkit' } },
  ],
});
