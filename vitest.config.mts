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
    include: ['tests/**/*.test.{ts,tsx}', 'src/**/*.test.{ts,tsx}', 'scripts/**/*.test.{ts,mjs}'],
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
        // Vendored React Bits canvas wordmark; covered in a real browser by tests/e2e/footer.spec.ts.
        'src/components/tech-text.tsx',
      ],
      thresholds: {
        statements: 91,
        lines: 91,
        branches: 86,
        functions: 93,
        // Achieved values rounded down with about one point of headroom.
        // Server branches cannot reach 90 honestly because of defensive
        // upstream-JSON mapping; lib lines cannot reach 95 because of
        // invalid-IP parsing branches.
        'src/server/**': { lines: 95, branches: 86 },
        'src/lib/**': { lines: 93, branches: 88 },
      },
    },
  },
});
