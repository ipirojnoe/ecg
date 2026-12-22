// Acceptance unit tests (contracts for code that does not exist yet + regression guards).
// Run from the project root:  npx vitest run -c acceptance/ts/vitest.acceptance.config.ts --reporter=json --outputFile=tmp/acceptance/vitest.json
// Kept outside the main vitest.config.ts: run with npm run acceptance:node.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    root: process.cwd(),
    environment: 'node',
    include: ['acceptance/ts/unit/**/*.test.ts'],
    globals: false,
    passWithNoTests: false,
  },
});
