import { defineConfig, devices } from '@playwright/test';

const baseURL = 'http://127.0.0.1:3107';
const production = process.env.PLAYWRIGHT_PRODUCTION !== '0';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  retries: 0,
  reporter: 'list',
  use: {
    baseURL,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: production ? 'npm run start -- --port 3107' : 'npm run dev -- --port 3107',
    url: baseURL,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      ...process.env,
      VT_API_KEY: '',
      UPSTASH_REDIS_REST_URL: '',
      UPSTASH_REDIS_REST_TOKEN: '',
      KV_REST_API_URL: '',
      KV_REST_API_TOKEN: '',
      VERCEL_ENV: process.env.VERCEL_ENV ?? 'production',
      SITE_URL: process.env.SITE_URL ?? 'https://clearscan.example',
    },
  },
});
