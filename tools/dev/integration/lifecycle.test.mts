import { stopStartedServices } from './services.mts'
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { readBatchSecrets, statePaths } from './batch-state.mts'
import { startBrowserProxy } from './browser-proxy.mts'
import { tempDir, testBatchSecrets, testRuntimeFixture } from './integration-test-helpers.mts'
import { buildPlatformApiEnv } from './service-env.mts'

test('旧批可读清理凭据，缺独立身份时拒绝启动', async () => {
  const { dir, cleanup } = tempDir()
  try {
    const runId = 'legacy-run'
    const secrets = testBatchSecrets(runId)
    Reflect.deleteProperty(secrets, 'workerPrivateKeys')
    writeFileSync(statePaths(dir).secrets, JSON.stringify(secrets))
    const loaded = await readBatchSecrets(dir, runId)
    expect(loaded.adminUrl).toBe(secrets.adminUrl)
    expect(loaded.workerPrivateKeys).toBeUndefined()
    const runtime = testRuntimeFixture(runId)
    expect(() =>
      buildPlatformApiEnv({
        runId,
        workspace: dir,
        databaseName: 'optisensus_test_int_legacy',
        ports: { platformApi: 4101, platformWorker: 4102, businessApi: 4103, web: 4104 },
        manifest: runtime.manifest,
        runtimeSecrets: runtime.secrets,
        secrets: loaded,
      }),
    ).toThrow(expect.objectContaining({ code: 'SECRETS_INVALID' }))
  } finally {
    cleanup()
  }
})

test('代理重复关闭清除证书并保留同级文件', async () => {
  const { dir, cleanup } = tempDir()
  try {
    writeFileSync(dir + '/keep', 'control')
    const proxy = await startBrowserProxy(dir, 'http://127.0.0.1:4101')
    expect(existsSync(proxy.certPath)).toBe(true)
    await proxy.close()
    await proxy.close()
    expect(readdirSync(dir)).toEqual(['keep'])
  } finally {
    cleanup()
  }
})

test('代理拒绝无效目标且不留下 TLS 文件', async () => {
  const { dir, cleanup } = tempDir()
  try {
    await expect(startBrowserProxy(dir, 'https://127.0.0.1:4101')).rejects.toMatchObject({
      code: 'PROXY_TARGET_INVALID',
    })
    expect(readdirSync(dir)).toEqual([])
  } finally {
    cleanup()
  }
})

test('代理和单个服务关闭失败时仍释放其他服务并保留失败记录', async () => {
  let released = false
  const service = {
    name: 'unit',
    mode: 'managed' as const,
    pid: 1,
    tail: () => '',
    stop: async () => {
      released = true
      return { pid: 1, wasRunning: true, forced: false, stopped: true }
    },
  }
  const failure = new Error('proxy close failed')
  const result = await stopStartedServices(
    {
      platformApi: service,
      web: {
        ...service,
        pid: 2,
        stop: async () => {
          throw new Error('stop failed')
        },
      },
    },
    async () => {
      throw failure
    },
  )
  expect(released).toBe(true)
  expect(result).toHaveProperty('proxyError', failure)
  expect(result.services).toHaveLength(2)
  expect(result.services).toContainEqual(expect.objectContaining({ name: 'web', stopped: false }))
  expect(result.services).toContainEqual(expect.objectContaining({ name: 'platformApi', stopped: true }))
})
