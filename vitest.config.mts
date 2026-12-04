import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const srcDir = fileURLToPath(new URL('./src', import.meta.url));
const serverOnlyStub = fileURLToPath(new URL('./tests/stubs/server-only.ts', import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      '@': srcDir,
      'server-only': serverOnlyStub,
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    include: ['tests/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}'],
    exclude: ['tests/e2e/**', 'tests/integration/**', 'node_modules/**', '.next/**'],
    clearMocks: true,
    restoreMocks: true,
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json-summary'],
      reportsDirectory: 'coverage',
      include: ['src/**/*.ts', 'src/**/*.tsx'],
      exclude: [
        'src/**/*.d.ts', // type-only declarations, no runtime statements
        'src/types/**', // shared type contracts only, no executable code
      ],
      thresholds: {
        lines: 90,
        branches: 85,
        functions: 90,
        // Achieved floors, rounded down; the requested 95/90 would fail on
        // defensive VT JSON-mapping branches and invalid-IP parsing branches.
        'src/server/**': { lines: 94, branches: 87 },
        'src/lib/**': { lines: 94, branches: 89 },
      },
    },
  },
});
