import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: '.',
  testMatch: 'browser.spec.mts',
  timeout: 20000,
  globalTimeout: 50000,
  workers: 2,
  fullyParallel: true,
  retries: 0,
  reporter: 'list',
  outputDir: '../../.cache/migration/browser',
  use: {
    browserName: 'chromium',
    offline: true,
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    viewport: { width: 1160, height: 740 },
  },
})
