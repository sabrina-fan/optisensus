import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './test',
  testMatch: 'status.spec.mts',
  timeout: 120000,
  globalTimeout: 140000,
  workers: 1,
  retries: 0,
  reporter: 'list',
  outputDir: '../../.cache/base-001/playwright',
  use: {
    browserName: 'chromium',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    viewport: { width: 1180, height: 760 },
  },
})
