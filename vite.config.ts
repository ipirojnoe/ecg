import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const NOT_WATCHED = [
  'tmp',
  '.cache',
  '.venv',
  '.hypothesis',
  'coverage',
  'reports',
  'medical',
  'playwright-report',
  'test-results',
];

// Production/preview default matches the GitHub Pages project path.
// Dev server uses root; VITE_BASE_PATH overrides explicitly.
export default defineConfig(({ mode }) => {
  const base = process.env.VITE_BASE_PATH || (mode === 'development' ? '/' : '/medical_ecg/');
  return {
    base,
    plugins: [react()],
    // Always defined, so that a build without VITE_E2E=1 drops the test hook of the ECG viewer (D-22, CHK-UI-07).
    define: { 'import.meta.env.VITE_E2E': JSON.stringify(process.env.VITE_E2E ?? '') },
    server: {
      port: 5173,
      host: '127.0.0.1',
      // Not part of the app. `tmp/` can hold looped links of old check runs: following them hangs the dev server.
      watch: { ignored: NOT_WATCHED.map((folder) => `${import.meta.dirname}/${folder}/**`) },
    },
    // By default Vite also looks for dependencies in every HTML report of the checks.
    optimizeDeps: { entries: ['index.html'] },
    preview: { port: 4173, host: '127.0.0.1', strictPort: true },
    build: {
      target: 'es2022',
      sourcemap: false,
      outDir: 'dist',
      emptyOutDir: true,
    },
  };
});
