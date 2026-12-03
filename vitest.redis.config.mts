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
    // Deliberately no setupFiles: the default suite stubs fetch to forbid networks.
    environment: 'node',
    include: ['tests/integration/redis-real.test.ts'],
    env: { REDIS_INTEGRATION: '1' },
    testTimeout: 30_000,
    hookTimeout: 30_000,
  },
});
