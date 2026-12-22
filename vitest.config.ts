import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.test.ts', 'tests/component/**/*.test.tsx'],
    setupFiles: ['src/test/setup.ts'],
    globals: false,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary', 'html', 'lcov'],
      reportsDirectory: 'coverage',
      include: [
        'src/app/**/*.{ts,tsx}',
        'src/case/**/*.{ts,tsx}',
        'src/ecg/**/*.ts',
        'src/education/**/*.ts',
        'src/copy/format.ts',
        'src/components/ui/**/*.{ts,tsx}',
        'src/medical/schemas.ts',
      ],
      thresholds: {
        lines: 70,
        functions: 70,
        branches: 65,
        statements: 70,
        'src/ecg/transform.ts': { lines: 90, functions: 90, branches: 85, statements: 90 },
        'src/ecg/measurements.ts': { lines: 90, functions: 90, branches: 85, statements: 90 },
        'src/education/grading.ts': { lines: 90, functions: 90, branches: 85, statements: 90 },
        'src/app/**': { lines: 70 },
        'src/case/**': { lines: 70 },
        'src/components/ui/**': { lines: 80, functions: 80, branches: 75, statements: 80 },
        // The progress reducers live in progress/; migration, saving and reading are its sibling files.
        'src/education/progress/**': { lines: 80, functions: 80, branches: 75, statements: 80 },
        'src/education/progress*.ts': { lines: 80, functions: 80, branches: 75, statements: 80 },
      },
    },
  },
});
