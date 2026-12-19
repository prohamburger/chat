import { defineConfig } from '@playwright/test';

// End-to-end tests talk to real public relays, so they need internet access
// and are slower than unit tests. Run with: npm run build && npm run test:e2e
export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  use: {
    channel: process.env.PW_CHANNEL ?? 'chrome', // system Chrome; set PW_CHANNEL= to use bundled Chromium
    baseURL: 'http://localhost:4173/',
  },
  webServer: {
    command: 'npm run preview -- --port 4173 --strictPort',
    url: 'http://localhost:4173/',
    reuseExistingServer: true,
  },
});
