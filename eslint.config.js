import js from '@eslint/js';
import globals from 'globals';
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';

export default tseslint.config(
  {
    ignores: [
      'dist',
      'node_modules',
      'coverage',
      // Local review packs hold a snapshot of the sources with its own tsconfig.
      'scripts/local_reviews',
      'playwright-report',
      'test-results',
      '.venv',
      '.cache',
      'public',
      'tmp',
      // Sandbox of an interrupted mutation run: a copy of the project with its own tsconfig.
      '.stryker-tmp',
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}', '*.config.ts'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.browser, ...globals.node },
    },
    plugins: { 'react-hooks': reactHooks },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-console': 'error',
    },
  },
  {
    // Test ids live in one registry: components use `tid()` from src/testing/testIds.ts.
    files: ['src/**/*.tsx'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector: "JSXAttribute[name.name='data-testid'] > Literal",
          message: 'Use tid() from src/testing/testIds.ts instead of a string literal.',
        },
        {
          selector:
            "JSXAttribute[name.name='data-testid'] > JSXExpressionContainer > :matches(Literal, TemplateLiteral)",
          message: 'Use tid() from src/testing/testIds.ts instead of a string literal.',
        },
      ],
    },
  },
  {
    files: ['**/*.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node },
    },
    rules: {
      'no-console': 'off',
    },
  },
);
