// Vitest for StrykerJS: the unit tests only. They cover the mutated pure modules,
// and the component tests would run for minutes on every mutant.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts'],
    setupFiles: ['src/test/setup.ts'],
    globals: false,
  },
});
