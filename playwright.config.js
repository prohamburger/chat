import { defineConfig } from '@playwright/test';

// End-to-end tests run the real worker locally (wrangler dev: Durable Objects,
// SQLite storage, static assets). Run with: npm run test:e2e
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  fullyParallel: false,
  workers: 1,
  use: {
    channel: process.env.PW_CHANNEL ?? 'chrome', // system Chrome; set PW_CHANNEL= to use bundled Chromium
    baseURL: 'http://localhost:8787/',
  },
  webServer: {
    command: 'npm run preview',
    url: 'http://localhost:8787/api/health',
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
