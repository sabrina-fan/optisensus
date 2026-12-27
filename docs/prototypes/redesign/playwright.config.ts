import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  timeout: 30_000,
  expect: { timeout: 4_000 },
  fullyParallel: true,
  workers: 4,
  reporter: [['list']],
  outputDir: './test-results',
  use: {
    browserName: 'chromium',
    headless: true,
    offline: true,
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'no-preference',
  },
})
