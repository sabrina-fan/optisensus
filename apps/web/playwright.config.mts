import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: './test',
  testMatch: '**/*.spec.mts',
  timeout: 180000,
  globalTimeout: 600000,
  workers: 1,
  retries: 0,
  reporter: 'list',
  outputDir: '../../.cache/base-001/playwright',
  snapshotPathTemplate: '{testDir}/visual-baselines/ui-001/{platform}/{arg}.png',
  expect: {
    toHaveScreenshot: {
      animations: 'disabled',
      caret: 'hide',
      scale: 'css',
      maxDiffPixels: 0,
    },
  },
  use: {
    browserName: 'chromium',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    viewport: { width: 1180, height: 760 },
  },
})
