import { defineConfig } from 'vitest/config'
export default defineConfig({
  test: { include: ['tools/dev/cycles.test.mts'], maxWorkers: 1, testTimeout: 5000 },
})
