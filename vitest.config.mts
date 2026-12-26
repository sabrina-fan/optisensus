import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tools/dev/**/*.test.mts', 'contracts/**/*.test.mts', 'apps/api/test/**/*.unit.mts'],
    exclude: ['references/**', '**/node_modules/**', '.cache/**'],
    testTimeout: 10000,
    hookTimeout: 15000,
    environment: 'node',
    maxConcurrency: 6,
    maxWorkers: 4,
  },
})
