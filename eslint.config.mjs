import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import tseslint from 'typescript-eslint';

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  ...tseslint.configs.strictTypeChecked,
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'coverage/**',
    'playwright-report/**',
    'test-results/**',
    'tmp/**',
    'next-env.d.ts',
    'eslint.config.mjs',
    'postcss.config.mjs',
    'vitest.config.mts',
    'vitest.redis.config.mts',
    'scripts/**/*.mjs',
    'tests/e2e/capture.mjs',
    'tests/e2e/first-load.mjs',
    'tests/e2e/file-visual.mjs',
    'tests/e2e/hash-visual.mjs',
    'tests/e2e/polish-visual.mjs',
    'tests/e2e/seo-visual.mjs',
    'tests/e2e/visual-states.mjs',
  ]),
  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
  {
    // Tests assert on detached mock methods; the unbound-this warning is noise there.
    files: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    rules: {
      '@typescript-eslint/unbound-method': 'off',
    },
  },
  {
    // Only these files implement async interfaces / stub promises without awaiting.
    files: [
      'src/server/cache/in-memory-cache-store.ts',
      'src/server/rate-limit/in-memory-rate-limiter.ts',
      'src/server/container.ts',
      'tests/helpers/fetch.ts',
      'tests/unit/cache-read.test.ts',
      'tests/unit/cold-cache.test.ts',
      'tests/unit/file-upload-service.test.ts',
      'tests/unit/scan-service.test.ts',
      'tests/unit/zero-engines.test.ts',
      'tests/unit/virus-total-client.test.ts',
      'tests/unit/use-scan.test.tsx',
      'tests/e2e/file-scan.spec.ts',
    ],
    rules: {
      '@typescript-eslint/require-await': 'off',
    },
  },
]);

export default eslintConfig;
