import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  DEFAULT_EXECUTOR_POOLS,
  ExecutorError,
  parseExecutorJobRequest,
  parseExecutorPools,
} from '../src/executor-policy.ts'

test('执行任务请求严格校验资源字段与队列', () => {
  const parsed = parseExecutorJobRequest({
    queue: 'render',
    heavy: true,
    resources: {
      cpuCores: 2,
      memoryBytes: 1024,
      tempDiskBytes: 2048,
      gpuSlots: 1,
      gpuMemoryBytes: 4096,
    },
  })
  assert.deepEqual(parsed, {
    queue: 'render',
    heavy: true,
    resources: {
      cpuCores: 2,
      memoryBytes: 1024,
      tempDiskBytes: 2048,
      gpuSlots: 1,
      gpuMemoryBytes: 4096,
    },
  })
  assert.deepEqual(
    parseExecutorJobRequest({
      queue: 'browser',
      resources: { cpuCores: 1, memoryBytes: 1, tempDiskBytes: 1 },
    }),
    {
      queue: 'browser',
      heavy: false,
      resources: { cpuCores: 1, memoryBytes: 1, tempDiskBytes: 1, gpuSlots: 0, gpuMemoryBytes: 0 },
    },
  )
  for (const invalid of [
    null,
    { queue: 'unknown', resources: { cpuCores: 1, memoryBytes: 1, tempDiskBytes: 1 } },
    { queue: 'render', resources: { cpuCores: 0, memoryBytes: 1, tempDiskBytes: 1 } },
    { queue: 'render', resources: { cpuCores: 1, memoryBytes: 1, tempDiskBytes: 1, extra: true } },
    { queue: 'model', resources: { cpuCores: 1, memoryBytes: 1, tempDiskBytes: 1, gpuMemoryBytes: 8 } },
    { queue: 'render', heavy: 'yes', resources: { cpuCores: 1, memoryBytes: 1, tempDiskBytes: 1 } },
  ]) {
    assert.throws(
      () => parseExecutorJobRequest(invalid),
      (error: unknown) => {
        return error instanceof ExecutorError && error.code === 'INVALID_INPUT'
      },
    )
  }
})

test('执行器资源池配置支持默认值、按队列覆盖与严格拒绝非法组合', () => {
  assert.deepEqual(parseExecutorPools(undefined), DEFAULT_EXECUTOR_POOLS)
  const custom = parseExecutorPools(
    JSON.stringify({
      render: { maxActive: 1, heavyMaxActive: 1, cpuCores: 8, tempDiskBytes: 16 },
      model: { gpuSlots: 2, gpuMemoryBytes: 12 },
    }),
  )
  assert.equal(custom.render.cpuCores, 8)
  assert.equal(custom.render.memoryBytes, DEFAULT_EXECUTOR_POOLS.render.memoryBytes)
  assert.equal(custom.browser.maxActive, DEFAULT_EXECUTOR_POOLS.browser.maxActive)
  assert.equal(custom.model.gpuSlots, 2)
  assert.equal(custom.model.gpuMemoryBytes, 12)

  assert.throws(() => parseExecutorPools('{'), /JSON/)
  assert.throws(() => parseExecutorPools(JSON.stringify({ unknown: {} })), /未知队列/)
  assert.throws(
    () => parseExecutorPools(JSON.stringify({ render: { maxActive: 1, heavyMaxActive: 2 } })),
    /heavyMaxActive/,
  )
  assert.throws(
    () => parseExecutorPools(JSON.stringify({ model: { gpuSlots: 0, gpuMemoryBytes: 8 } })),
    /gpuSlots/,
  )
})
