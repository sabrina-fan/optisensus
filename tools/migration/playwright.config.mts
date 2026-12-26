import { defineConfig } from '@playwright/test'
import { playwrightReporter } from '../dev/test-reporter.mts'

export default defineConfig({
  forbidOnly: true,
  testDir: '.',
  testMatch: 'browser.spec.mts',
  timeout: 20000,
  globalTimeout: 50000,
  workers: 2,
  fullyParallel: true,
  retries: 0,
  reporter: playwrightReporter(),
  outputDir: '../../.cache/migration/browser',
  use: {
    browserName: 'chromium',
    offline: true,
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
    viewport: { width: 1160, height: 740 },
  },
})
